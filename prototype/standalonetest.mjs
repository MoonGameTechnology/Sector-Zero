/* global document */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { launchBrowser, waitForApp, withDiagnostics } from './harnessKit.mjs';

// Exercise actual inline release artifacts with no server and no MoonGame checkout.
const browser = await launchBrowser();
try {
  for (const [file, width, height] of [
    ['sector-zero.html', 1280, 800],
    ['sector-zero.html', 390, 844],
    ['sector-zero-dev.html', 1280, 800],
  ]) {
    const context = await browser.newContext({ viewport: { width, height }, locale: 'ru-RU' });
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
      assert.equal(await page.locator('#hub').isVisible(), false);
      assert.equal(await page.locator('#connect').isVisible(), false);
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
      assert.deepEqual(errors, [], 'inline game must boot without console errors');
      assert.deepEqual(requests, [], 'inline game must need no network requests');
    });
    await context.close();
    console.log(`Standalone ${file} ${width}×${height}: passed`);
  }
} finally {
  await browser.close();
}
