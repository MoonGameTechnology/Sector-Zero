/* global document, window */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { launchBrowser, waitForApp, withDiagnostics } from './harnessKit.mjs';

// Android asks the foreground document to consume Back before offering to quit.
const back = page => page.evaluate(() =>
  window.dispatchEvent(new window.Event('sector-zero-back', { cancelable: true })));

async function checkMenu(page) {
  assert.equal(await back(page), true, 'only a bare home screen can offer exit');
  await page.locator('#sz-settings').click();
  await page.locator('#settings.show').waitFor();
  assert.equal(await back(page), false);
  assert.equal(await page.locator('#settings').isVisible(), false);
  await page.locator('#sz-mission-1').click();
  await page.locator('#sz-map-panel').waitFor();
  assert.equal(await back(page), false);
  assert.equal(await page.locator('#sz-map-panel').isVisible(), false);
  await page.locator('#sz-prep').click();
  await page.locator('#sz-lang').click();
  if (page.viewportSize().width === 360) {
    await page.setViewportSize({ width: 695, height: 320 });
    await page.waitForFunction(() => {
      const list = document.querySelector('.locmenu');
      return list.getBoundingClientRect().bottom <= window.innerHeight &&
        list.scrollHeight > list.clientHeight && window.getComputedStyle(list).overflowY === 'auto';
    });
    const last = page.locator('.locmenu button').last();
    await last.scrollIntoViewIfNeeded();
    assert.ok(await last.evaluate(el => el.getBoundingClientRect().bottom <= window.innerHeight));
    await page.setViewportSize({ width: 360, height: 740 });
  }
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.locmenu').count(), 0);
  assert.ok(await page.locator('#sz-workshop').isVisible());
  for (const selector of ['[data-prep=hull][data-id=cruiser]', '[data-prep=bay][data-slot=utility]', '[data-info=cargo_bay]']) {
    await page.locator(selector).click();
  }
  await page.locator('dialog.sz-detail[open]').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('dialog.sz-detail[open]').count(), 0);
  assert.ok(await page.locator('#sz-workshop').isVisible());
  assert.equal(await back(page), false);
  await page.locator('#sz-home').waitFor();
  assert.equal(await back(page), true);
}

async function checkTech(page) {
  await page.locator('#phone-nav [data-phone-tab=science]').tap();
  await page.locator('#intro .in-ok').tap();
  for (const [width, height] of [[360, 740], [320, 568], [695, 320]]) {
    await page.setViewportSize({ width, height });
    const scroll = page.locator('#tech .tt-scroll');
    assert.ok(await scroll.evaluate(el => el.clientHeight >= 80), 'tree needs room for a tappable node');
    const clipped = await page.locator('#tech .tt-tab, #tech .tt-item').evaluateAll(tiles =>
      tiles.flatMap(tile => [...tile.querySelectorAll('b,.tt-ist,.tt-tname')].filter(el => {
        const outer = tile.getBoundingClientRect();
        const inner = el.getBoundingClientRect();
        return inner.left < outer.left - 1 || inner.right > outer.right + 1 ||
          el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
      }).map(el => el.innerText)));
    assert.deepEqual(clipped, [], `technology labels at ${width}×${height}`);
  }
  await page.locator('#tech .tt-item').first().tap();
  await page.locator('#tech .tt-mwin').waitFor();
  assert.equal(await back(page), false);
  await page.locator('#tech .tt-mwin').waitFor({ state: 'hidden' });
  assert.ok(await page.locator('#tech').isVisible());
  await page.locator('#tech [data-sheet=queue]').tap();
  await page.locator('#tech .tt-side.sheet-queue').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#tech .tt-side.sheet-queue').count(), 0);
  assert.ok(await page.locator('#tech').isVisible());
  assert.equal(await back(page), false);
  assert.equal(await page.locator('#tech').isVisible(), false);
}

// Exercise actual inline release artifacts with no server and no MoonGame checkout.
const browser = await launchBrowser();
try {
  for (const [file, width, height] of [
    ['sector-zero.html', 1280, 800],
    ['sector-zero.html', 390, 844],
    ['sector-zero-offline.html', 360, 740],
    ['sector-zero-dev.html', 1280, 800],
  ]) {
    const context = await browser.newContext({ viewport: { width, height }, locale: 'ru-RU', hasTouch: width === 360 });
    const page = await context.newPage();
    const errors = [];
    const requests = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('request', (r) => { if (/^https?:/.test(r.url())) requests.push(r.url()); });
    await withDiagnostics(page, `standalone-${file}-${width}`, async () => {
      await page.goto(pathToFileURL(resolve('prototype/dist', file)).href + '?join=foreign&reset=foreign');
      await waitForApp(page);
      assert.equal(await page.locator('#sz-new').isVisible(), true);
      assert.equal(await page.locator('#sz-trials').isVisible(), false);
      assert.equal(await page.locator('#hub').isVisible(), false);
      assert.equal(await page.locator('#connect').isVisible(), false);
      if (width === 360 || file === 'sector-zero.html' && width === 1280) await checkMenu(page);
      await page.locator('#sz-new').click();
      await page.locator('#comic').waitFor({ state: 'visible' });
      await page.waitForFunction(() => {
        const img = document.querySelector('#comic img');
        return img?.complete && img.naturalWidth > 0;
      });
      await page.keyboard.press('Escape');
      await page.locator('#sector-zero').waitFor({ state: 'hidden' });
      await page.locator('#top').waitFor({ state: 'visible' });
      await page.locator('#maploading').waitFor({ state: 'hidden' });
      if (width === 360) {
        await page.locator('#devline .dl-missions').tap();
        await page.locator('#missionpanel .mp-signal').waitFor();
        await page.locator('#missionpanel .mp-close').tap();
        await checkTech(page);
      }
      assert.deepEqual(errors, [], 'inline game must boot without console errors');
      assert.deepEqual(requests, [], 'inline game must need no network requests');
    });
    await context.close();
    console.log(`Standalone ${file} ${width}×${height}: passed`);
  }
} finally {
  await browser.close();
}
