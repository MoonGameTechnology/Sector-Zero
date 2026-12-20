/* global localStorage, document */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { builtPage, launchBrowser, serve, waitForApp } from './harnessKit.mjs';

// Supply the previous inline player HTML to test a real upgrade, or exercise a
// normal cold restart. Only the player creates saves, via normal menu actions.
const current = builtPage('sector-zero.html');
const previous = process.argv[2] ? readFileSync(process.argv[2]) : current;
const server = await serve({ '/previous': previous, '/current': current });
const browser = await launchBrowser();
try {
  for (let mission = 0; mission < 6; mission++) {
    const phone = mission % 2 === 0;
    const [width, height] = phone ? [360, 800] : [1280, 800];
    const locale = phone ? 'ru-RU' : 'en-US';
    const context = await browser.newContext({ viewport: { width, height }, locale, hasTouch: width < 600 });
    const errors = [];
    context.on('weberror', err => errors.push(err.error().message));
    const open = async path => {
      const page = await context.newPage();
      await page.goto(server.url + path);
      await waitForApp(page);
      return page;
    };
    const game = await open('/previous');
    // The standalone client starts in English regardless of the browser locale.
    // Exercise the language picker, including its reload and persisted choice.
    if (phone) {
      await game.locator('#sz-lang').tap();
      await Promise.all([game.waitForEvent('load'), game.locator('.lm-item[data-locale="ru"]').tap()]);
      await waitForApp(game);
    }
    await game.locator('#sz-mission-' + mission).click();
    await game.locator('#sz-new').click();
    await game.locator('#comic').waitFor({ state: 'visible' });
    if (!process.argv[2]) {
      await game.locator('#comic-caption').waitFor({ state: 'visible' });
      await game.waitForFunction(() => document.getElementById('comic-img').naturalWidth > 0);
    }
    if (phone) await game.locator('#comic-skip').tap();
    else await game.keyboard.press('Escape');
    await game.locator('.dl-wave').first().waitFor({ state: 'visible' });
    await game.locator('#maploading').waitFor({ state: 'hidden' });
    await game.waitForFunction(() => JSON.parse(localStorage.getItem('void.run.v1'))?.state.time > 10000);
    const read = page => page.evaluate(() => JSON.parse(localStorage.getItem('void.run.v1')));
    const old = await read(game);
    assert.equal(old.sectorZeroMission, mission);
    assert.ok(old.sectorZeroAttempt > 0 && old.profileSeed && old.seal);
    await game.close();
    const next = await open('/current');
    if (phone) assert.equal(await next.evaluate(() => localStorage.getItem('vd.locale')), 'ru');
    await next.locator('#sz-continue').click();
    await next.locator('.dl-wave').first().waitFor({ state: 'visible' });
    await next.locator('#maploading').waitFor({ state: 'hidden' });
    await next.waitForFunction(time => JSON.parse(localStorage.getItem('void.run.v1'))?.state.time > time, old.state.time);
    const resumed = await read(next);
    for (const field of ['profileSeed', 'sectorZeroAttempt', 'sectorZeroMission', 'difficulty', 'mode'])
      assert.equal(resumed[field], old[field], field);
    assert.equal(resumed.state.seed, old.state.seed);
    assert.deepEqual(resumed.state.fleets['sector-zero:flagship'].units, old.state.fleets['sector-zero:flagship'].units);
    if (phone) {
      await next.setViewportSize({ width: 320, height: 568 });
      await next.waitForFunction(() => {
        const timer = document.querySelector('#devline .dl-wave .dl-short');
        const bounds = timer?.getBoundingClientRect();
        return bounds && bounds.width > 0 && bounds.left >= 0 && bounds.right <= 320 - 14;
      });
    }
    assert.deepEqual(errors, []);
    console.log('Resume passed', mission + 1, width, locale, old.state.time, resumed.state.time);
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
