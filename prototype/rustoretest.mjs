/* global localStorage, window, document */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { builtPage, launchBrowser, waitForApp } from './harnessKit.mjs';

const html = execFileSync('unzip', ['-p', process.argv[2], 'assets/sector-zero.html'], { maxBuffer: 40_000_000 });
assert.ok(html.equals(builtPage('sector-zero.html')), 'APK has stale assets');
const url = 'https://appassets.androidplatform.net/assets/sector-zero.html';
const browser = await launchBrowser();
try {
  for (const profile of ['offline', 'preview', 'test']) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU', hasTouch: true });
    const page = await ctx.newPage();
    const errors = [];
    page.setDefaultTimeout(12000);
    page.on('pageerror', err => errors.push(err.message));
    await page.route('**/*', r => r.request().url() === url
      ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }) : r.abort());
    // Only the native transport is simulated, in the test process. Never in the APK.
    await page.addInitScript((mode) => {
      if (mode === 'offline') return;
      const sku = mode === 'test' ? 'fixture' : '';
      window.calls = [];
      window.SectorZeroStore = {
        postMessage(text) {
          const { id, op } = JSON.parse(text);
          window.calls.push(op);
          const response = { id, status: 'ok', sku };
          if (op === 'capabilities') response.ads = true;
          if (op === 'offer') Object.assign(response, { price: 'TEST', amount: 17 });
          if (op === 'ad' || op === 'buy' || op === 'ack' || op === 'restore') {
            response.status = window[op] || 'unavailable';
            if (op === 'buy' || op === 'restore') Object.assign(response, { amount: 17, receipt: '9007199254740993' });
          }
          setTimeout(() => {
            for (let i = 0; i < 2; i++) this.onmessage({ data: JSON.stringify(response) });
          }, 25);
        },
      };
    }, profile);
    await page.goto(url);
    await waitForApp(page);
    const click = (selector) => page.locator(selector).tap();
    const prep = async () => {
      await click('#sz-prep');
      await click('[data-prep="tab"][data-id="shop"]');
    };
    const ad = '[data-prep="ad-sovereigns"]';
    const buy = '[data-prep="store-buy"]';
    const check = '[data-prep="store-restore"]';
    const progress = () => page.evaluate(() => JSON.parse(localStorage.getItem('sector-zero.progress.v1')) || {});
    const balance = async () => (await progress()).sovereigns ?? 0;
    if (profile === 'offline') {
      await click('#sz-new');
      await page.locator('#comic').waitFor({ state: 'visible' });
      await page.keyboard.press('Escape');
      await page.locator('#top').waitFor({ state: 'visible' });
      await page.locator('#maploading').waitFor({ state: 'hidden' });
      await page.evaluate(() => window.dispatchEvent(new window.Event('pagehide')));
      await page.reload();
      await waitForApp(page);
      await click('#sz-continue');
      await page.locator('#top').waitFor({ state: 'visible' });
    } else {
      await prep();
      const before = await balance();
      if (profile === 'preview') {
        assert.equal(await page.locator(buy).count(), 0);
        for (const status of ['unavailable','cancelled','ok','ok','ok']) {
          const count = await page.evaluate(value => {
            window.ad = value;
            const button = document.querySelector('[data-prep="ad-sovereigns"]');
            const n = window.calls.length;
            button.click();
            button.click();
            return n;
          }, status);
          await page.waitForTimeout(200);
          assert.equal(await page.evaluate(() => window.calls.length), count + 1);
          if (status !== 'ok') assert.equal(await balance(), before);
        }
        assert.equal(await balance(), before + 6);
        assert.equal((await progress()).adSovereignsToday, 3);
        assert.equal(await page.locator(ad + ':enabled').count(), 0);
        await page.reload();
        await waitForApp(page);
        await prep();
        assert.equal(await balance(), before + 6);
        assert.equal(await page.locator(ad + ':enabled').count(), 0);
      } else {
        for (const status of ['unavailable','cancelled','ok']) {
          await page.evaluate(value => { window.buy = value; }, status);
          await click(buy);
          await page.locator(buy).filter({ hasText: 'TEST' }).waitFor();
          await click(buy);
          await page.locator(buy + ':enabled').waitFor();
          assert.equal(await balance(), before + (status === 'ok' ? 17 : 0));
        }
        assert.equal(await page.evaluate(() => window.calls.filter(x => x === 'ack').length), 1);
        await page.reload();
        await waitForApp(page);
        await prep();
        await page.evaluate(() => { window.restore = 'ok'; window.ack = 'ok'; });
        await click(check);
        await page.locator(check + ':enabled').waitFor();
        assert.equal(await page.evaluate(() => window.calls.at(-1)), 'ack');
        assert.equal(await balance(), before + 17);
        assert.deepEqual((await progress()).storeInvoices, ['9007199254740993']);
      }
    }
    assert.deepEqual(errors, []);
    await ctx.close();
    console.log('APK player passed', profile);
  }
} finally {
  await browser.close();
}
