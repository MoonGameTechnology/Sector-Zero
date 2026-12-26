/* global document, localStorage, Request, Response */
// Real hosted client + Worker handlers + ephemeral local D1. Mail never leaves this test.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { launchBrowser, waitForApp, withDiagnostics } from './harnessKit.mjs';
const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions } = createRequire(require.resolve('wrangler/package.json'))('miniflare');
mkdirSync('.wrangler', { recursive: true });
await build({ entryPoints: ['cloudflare/worker.ts'], outfile: '.wrangler/test-worker.mjs', platform: 'node', format: 'esm', bundle: true, external: ['nodemailer'] });
const worker = (await import(pathToFileURL(resolve('.wrangler/test-worker.mjs')).href)).default;
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {fetch(){return new Response("ok")}}', compatibilityDate: '2026-10-06', d1Databases: { DB: 'browser-test' } }));
const db = await mf.getD1Database('DB');
const migration = readFileSync('cloudflare/migrations/0001_accounts.sql', 'utf8').replace(/^--.*$/gm, '');
await db.batch(migration.split(/(?=^CREATE |^INSERT )/m).filter(s => s.trim()).map(s => db.prepare(s)));
let outbox = [];
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  if (String(input) === 'https://api.resend.com/emails') { outbox.push(JSON.parse(init.body)); return Response.json({ id: 'test-mail' }); }
  throw new Error('Unexpected external request in local auth test');
};
const html = readFileSync('prototype/dist/cloudflare/index.html');
const env = { DB: db, ASSETS: { fetch: async request => {
 const path=new URL(request.url).pathname;
 if(/^\/assets\/[\w.-]+\.webp$/.test(path))return new Response(readFileSync('prototype/dist/cloudflare'+path),{headers:{'Content-Type':'image/webp'}});
 return new Response(html,{headers:{'Content-Type':'text/html'}});
} }, MAIL_FROM: 'Test <test@example.test>', RESEND_API_KEY: 'test-mail-key-no-external-access', REGISTRATION_SECRET: 'local-browser-test-only-secret-12345' };
const server = createServer(async (req, res) => {
  try {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const response = await worker.fetch(new Request(`http://localhost:${server.address().port}${req.url}`, { method: req.method, headers: req.headers, ...(body.length ? { body, duplex: 'half' } : {}) }), env);
    res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) { console.error(error); res.writeHead(500); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://localhost:${server.address().port}`;
const browser = await launchBrowser();
const errors = [];
try {
  const a = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ru-RU' });
  const p = await a.newPage(); p.on('pageerror', error => errors.push(error.message));
  await withDiagnostics(p, 'cloudflare-accounts', async () => {
    await p.goto(origin); await waitForApp(p);
    // Guest gameplay must survive registration and a later device login.
    await p.locator('#sz-new').click(); await p.locator('#comic').waitFor({ state: 'visible' }); await p.keyboard.press('Escape');
    await p.locator('#sector-zero').waitFor({ state: 'hidden' });
    await p.waitForFunction(() => !!localStorage.getItem('void.run.v1'));
    const guestRun = await p.evaluate(() => localStorage.getItem('void.run.v1'));
    assert.ok(guestRun);
    await p.reload(); await waitForApp(p);
    await p.locator('#sz-signin').click();
    const dialog = p.locator('.cf-account-dialog');
    await dialog.locator('[data-toggle]').click();
    await dialog.locator('[name=login]').fill('browser_player'); await dialog.locator('[name=password]').fill('browser-test-password-123'); await dialog.locator('[name=email]').fill('browser@example.test');
    await dialog.locator('[type=submit]').click(); await dialog.locator('[name=code]').waitFor({ state: 'visible' });
    assert.equal(await db.prepare('SELECT count(*) n FROM accounts').first('n'), 0);
    const code = /\b\d{6}\b/.exec(outbox.at(-1).text)[0];
    await dialog.locator('[name=code]').fill(code); await dialog.locator('[type=submit]').click();
    await p.waitForFunction(() => document.querySelector('#sz-account-name')?.textContent === 'browser_player');
    await waitForApp(p);
    await p.waitForFunction(() => !document.querySelector('#sz-signout').hidden);
    for (let n = 0; n < 100 && !(await db.prepare('SELECT snapshot FROM saves').first('snapshot')); n++) await new Promise(resolve => setTimeout(resolve, 100));
    const saved = await db.prepare('SELECT snapshot FROM saves').first('snapshot'); assert.ok(saved, 'registered guest progress must reach D1');
    assert.ok(JSON.parse(saved).state, 'full guest run must reach D1');
    const second = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU' });
    const q = await second.newPage(); q.on('pageerror', error => errors.push(error.message));
    await q.goto(origin); await waitForApp(q); await q.locator('#sz-signin').click();
    await q.locator('[name=login]').fill('BROWSER_PLAYER'); await q.locator('[name=password]').fill('browser-test-password-123'); await q.locator('.cf-account-dialog [type=submit]').click();
    await q.waitForFunction(() => document.querySelector('#sz-account-name')?.textContent === 'browser_player'); await waitForApp(q);
    await q.waitForFunction(() => !!localStorage.getItem('void.run.v1'));
    assert.equal(await q.evaluate(() => localStorage.getItem('void.run.v1')), JSON.parse(saved).state, 'new device must receive the exact saved run');
    assert.ok(await q.locator('#sz-continue').isVisible(), 'cloud run must be resumable');
    // signOut reloads the document. Wait for the new DOM before checking the guest UI.
    await Promise.all([
      q.waitForEvent('domcontentloaded'),
      q.locator('#sz-signout').click(),
    ]);
    await waitForApp(q);
    await q.locator('#sz-signin-row').waitFor({ state: 'visible' });
    assert.equal(await q.evaluate(() => localStorage.getItem('void.run.v1')), null, 'logout restores a separate guest slot');
    await second.close();
    assert.deepEqual(errors, []);
  });
  await a.close(); console.log('Cloudflare registration → email → D1 save → second device → logout: passed');
} finally {
  await browser.close(); await new Promise(resolve => server.close(resolve)); await mf.dispose(); globalThis.fetch = originalFetch;
}
