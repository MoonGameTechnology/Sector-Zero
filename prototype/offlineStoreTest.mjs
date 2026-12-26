/* global document, localStorage, window */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { builtPage, launchBrowser, waitForApp } from './harnessKit.mjs';

const apk = process.argv[2];
const aapt = join(process.env.ANDROID_HOME, 'build-tools/35.0.0/aapt');
const manifest = execFileSync(aapt, ['dump', 'badging', apk], { encoding: 'utf8' });
assert.match(manifest, /^package: name='com\.moongametechnology\.sectorzero'/m);
assert.doesNotMatch(manifest, /^(application-debuggable|uses-permission)/m);
const extract = (name) => execFileSync('unzip', ['-p', apk, name], { maxBuffer: 40_000_000 });
assert.doesNotMatch(extract('classes*.dex').toString('latin1'), /Lcom\/yandex\/mobile\/ads\/|Lru\/rustore\/sdk\//);
const html = extract('assets/sector-zero.html');
assert.ok(html.equals(builtPage('sector-zero-offline.html')), 'APK has stale or online assets');

const url = 'https://appassets.androidplatform.net/assets/sector-zero.html';
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'ru-RU', hasTouch: true });
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  page.setDefaultTimeout(20000);
  await page.route('**/*', route => route.request().url() === url
    ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }) : route.abort());
  const tap = selector => page.locator(selector).tap();
  const language = async code => {
    await tap('#sz-lang');
    await Promise.all([page.waitForEvent('load'), tap('.lm-item[data-locale="' + code + '"]')]);
    await waitForApp(page);
    assert.equal(await page.evaluate(() => localStorage.getItem('vd.locale')), code);
  };
  await page.goto(url);
  await waitForApp(page);
  assert.equal(await page.locator('#dev-notice, #dev-badge').count(), 0);
  assert.equal(await page.locator('#sz-data summary').innerText(), 'Сохранения и данные');
  await tap('#sz-data summary');
  await page.locator('#sz-data p').first().waitFor({ state: 'visible' });
  await language('en');
  assert.match(await page.locator('#sz-data summary').innerText(), /data/i);
  await language('ru');
  await tap('#sz-prep');
  await tap('[data-prep=hull][data-id=cruiser]');
  await tap('[data-prep=bay][data-slot=utility]');
  await tap('[data-info=cargo_bay]');
  await tap('dialog.sz-detail[open] button');
  assert.equal(await page.locator('dialog.sz-detail[open]').count(), 0);
  await tap('[data-prep=tab][data-id=heroes]');
  await tap('[data-prep=tab][data-id=shop]');
  assert.equal(await page.locator('[data-prep=store-buy], [data-prep=store-restore], [data-prep=ad-sovereigns]').count(), 0);
  await tap('[data-prep=back]');
  await tap('#sz-mission-1');
  await tap('#sz-new');
  await page.waitForFunction(() => document.getElementById('comic-img').naturalWidth > 0);
  await tap('#comic-skip');
  const map = async () => {
    await page.locator('.dl-wave').first().waitFor({ state: 'visible' });
    await page.locator('#maploading').waitFor({ state: 'hidden' });
  };
  await map();
  const save = () => page.evaluate(() => {
    window.dispatchEvent(new window.Event('pagehide'));
    const { sectorZeroMission, sectorZeroAttempt, profileSeed, state } = JSON.parse(localStorage.getItem('void.run.v1'));
    return [sectorZeroMission, sectorZeroAttempt, profileSeed, state.seed];
  });
  const first = await save();
  assert.equal(first[0], 1);
  await page.reload();
  await waitForApp(page);
  await tap('#sz-continue');
  await map();
  assert.deepEqual(await save(), first);
  const back = () => page.evaluate(() => window.dispatchEvent(new window.Event('sector-zero-back')));
  await back();
  assert.ok(await page.locator('#top').isVisible());
  await back();
  await page.locator('#sz-continue').waitFor({ state: 'visible' });
  assert.deepEqual(errors, []);
  console.log('Offline store APK: manifest, SDKs, language, storage notice, shop, campaign, resume and Back passed');
} finally {
  await browser.close();
}
