import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { D1Database } from '@cloudflare/workers-types';
import worker, { type Env, MAX_SAVE_BYTES } from '../cloudflare/worker';

interface Emulator { getD1Database(name: string): Promise<D1Database>; dispose(): Promise<void> }
const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions } = createRequire(require.resolve('wrangler/package.json'))('miniflare') as { Miniflare: new (options: object) => Emulator; convertV4MiniflareOptions: (options: object) => object };
let emulator: Emulator;
let db: D1Database;
let env: Env;
let outbox: Array<{ to: string[]; text: string }> = [];
const PASSWORD = 'not-a-real-password-1234';
const originalFetch = globalThis.fetch;
async function api(path: string, method = 'GET', body?: object, cookie = '', origin = 'http://localhost') {
  return worker.fetch(new Request(origin + path, {
    method, headers: { Origin: origin, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), env);
}
async function begin(login = 'player_one', email = 'player@example.test') {
  const response = await api('/api/account/register', 'POST', { login, email, password: PASSWORD, lang: 'en' });
  expect(response.status).toBe(200);
  const challenge = (await response.json() as { challenge: string }).challenge;
  const code = /\b\d{6}\b/.exec(outbox.at(-1)!.text)![0];
  return { challenge, code };
}
async function register(login = 'player_one', email = 'player@example.test') {
  const registration = await begin(login, email);
  const response = await api('/api/account/verify', 'POST', registration);
  expect(response.status).toBe(200);
  return { player: (await response.json() as { player: { id: string } }).player, cookie: response.headers.get('Set-Cookie')!.split(';')[0]! };
}
const snapshot = (rev = 1, extra = '') => JSON.stringify({ v: 1, seed: 'same-seed', rev, progress: '{}', ...(extra ? { state: extra } : {}) });

beforeAll(async () => {
  emulator = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {fetch(){return new Response("ok")}}', compatibilityDate: '2026-10-06', d1Databases: { DB: 'sector-zero-test' } }));
  db = await emulator.getD1Database('DB');
  const migration = readFileSync('cloudflare/migrations/0001_accounts.sql', 'utf8').replace(/^--.*$/gm, '');
  await db.batch(migration.split(/(?=^CREATE |^INSERT )/m).filter(sql => sql.trim()).map(sql => db.prepare(sql)));
  env = { DB: db, ASSETS: { fetch: async () => new Response('asset') }, MAIL_FROM: 'Sector Zero <test@example.test>', RESEND_API_KEY: 'unit-test-key-with-no-real-access', REGISTRATION_SECRET: 'unit-test-encryption-secret-not-a-real-secret' };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (String(input) === 'https://api.resend.com/emails') { outbox.push(JSON.parse(String(init?.body))); return new Response('{"id":"test-mail"}', { status: 200 }); }
    return originalFetch(input, init);
  });
}, 30_000);
beforeEach(async () => {
  outbox = [];
  await db.batch(['DELETE FROM sessions', 'DELETE FROM saves', 'DELETE FROM accounts', 'DELETE FROM auth_limits', 'UPDATE storage_budget SET max_bytes = 104857600, used_bytes = 0'].map(sql => db.prepare(sql)));
});
afterAll(async () => { vi.restoreAllMocks(); await emulator?.dispose(); });

describe('Cloudflare accounts and saves on real local D1', () => {
  it('stores no account or pending registration until the email code is confirmed', async () => {
    const registration = await begin();
    expect(await db.prepare('SELECT count(*) AS n FROM accounts').first('n')).toBe(0);
    expect((await api('/api/account')).status).toBe(200);
    expect((await api('/api/account/verify', 'POST', { ...registration, code: registration.code === '000000' ? '000001' : '000000' })).status).toBe(400);
    expect(await db.prepare('SELECT count(*) AS n FROM accounts').first('n')).toBe(0);
    const response = await api('/api/account/verify', 'POST', registration);
    expect(response.status).toBe(200);
    const account = await db.prepare('SELECT * FROM accounts').first<Record<string, unknown>>();
    expect(account!.email).toBe('player@example.test');
    expect(account!.password_hash).not.toBe(PASSWORD);
    expect(JSON.stringify(account)).not.toContain(PASSWORD);
    expect(response.headers.get('Set-Cookie')).toContain('HttpOnly; SameSite=Lax');
    const rawToken = response.headers.get('Set-Cookie')!.split(';')[0]!.split('=')[1];
    expect(await db.prepare('SELECT token_hash FROM sessions').first('token_hash')).not.toBe(rawToken);
  });
  it('rejects changed, expired and replayed email challenges', async () => {
    const registration = await begin();
    expect((await api('/api/account/verify', 'POST', { ...registration, challenge: 'bad-token' })).status).toBe(400);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 601_000);
    expect((await api('/api/account/verify', 'POST', registration)).status).toBe(400);
    clock.mockRestore();
    expect((await api('/api/account/verify', 'POST', registration)).status).toBe(200);
    expect((await api('/api/account/verify', 'POST', registration)).status).toBe(409);
  });
  it('logs in case-insensitively, rejects the wrong password, and revokes logout', async () => {
    const account = await register();
    expect((await api('/api/account/login', 'POST', { login: 'PLAYER_ONE', password: 'wrong-password-here' })).status).toBe(401);
    const login = await api('/api/account/login', 'POST', { login: 'PLAYER_ONE', password: PASSWORD }, account.cookie);
    expect(login.status).toBe(200);
    const cookie = login.headers.get('Set-Cookie')!.split(';')[0]!;
    expect((await api('/api/account', 'GET', undefined, account.cookie)).status).toBe(200);
    expect((await (await api('/api/account', 'GET', undefined, account.cookie)).json() as { player: { authenticated: boolean } }).player.authenticated).toBe(false);
    expect((await api('/api/save', 'GET', undefined, cookie)).status).toBe(200);
    await api('/api/account/logout', 'POST', undefined, cookie);
    expect((await api('/api/save', 'GET', undefined, cookie)).status).toBe(401);
  });
  it('keeps the newly issued session when trimming older devices', async () => {
    const account = await register();
    const id = account.player.id.slice(3);
    await db.batch(Array.from({ length: 15 }, (_, i) => db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').bind(`old-session-${i}`, id, Math.floor(Date.now() / 1000) + 10_000_000)));
    const response = await api('/api/account/login', 'POST', { login: 'player_one', password: PASSWORD });
    expect(response.status).toBe(200);
    const cookie = response.headers.get('Set-Cookie')!.split(';')[0]!;
    expect((await api('/api/save', 'GET', undefined, cookie)).status).toBe(200);
    expect(await db.prepare('SELECT count(*) n FROM sessions WHERE account_id = ?').bind(id).first('n')).toBe(10);
  });
  it('blocks further code guesses after six attempts without creating an account', async () => {
    const registration = await begin();
    const wrong = registration.code === '000000' ? '000001' : '000000';
    for (let i = 0; i < 6; i++) expect((await api('/api/account/verify', 'POST', { ...registration, code: wrong })).status).toBe(400);
    expect((await api('/api/account/verify', 'POST', registration)).status).toBe(429);
    expect(await db.prepare('SELECT count(*) n FROM accounts').first('n')).toBe(0);
  });
  it('uses secure host-only cookies on HTTPS and refuses cross-site mutations', async () => {
    await register();
    const response = await api('/api/account/login', 'POST', { login: 'player_one', password: PASSWORD }, '', 'https://game.example.test');
    const cookie = response.headers.get('Set-Cookie')!;
    expect(cookie).toMatch(/^__Host-sector_session=/);
    expect(cookie).toContain('; Secure'); expect(cookie).not.toContain('Domain=');
    const foreign = await worker.fetch(new Request('https://game.example.test/api/account/logout', { method: 'POST', headers: { Origin: 'https://foreign.test' } }), env);
    expect(foreign.status).toBe(403);
  });
  it('keeps accounts separate and rejects stale writes from another device or account', async () => {
    const a = await register();
    const first = await api('/api/save', 'PUT', { playerId: a.player.id, snapshot: snapshot(), version: 0 }, a.cookie);
    expect(first.status).toBe(200);
    expect((await api('/api/save', 'PUT', { playerId: a.player.id, snapshot: snapshot(2), version: 0 }, a.cookie)).status).toBe(409);
    const b = await register('player_two', 'two@example.test');
    const untouched = await (await api('/api/save', 'GET', undefined, b.cookie)).json() as { snapshot: string | null };
    expect(untouched.snapshot).toBeNull();
    expect((await api('/api/save', 'PUT', { playerId: a.player.id, snapshot: snapshot(3), version: 0 }, b.cookie)).status).toBe(409);
    expect((await api('/api/save', 'GET')).status).toBe(401);
    const saved = await (await api('/api/save', 'GET', undefined, a.cookie)).json() as { snapshot: string; version: number };
    expect(saved.snapshot).toBe(snapshot()); expect(saved.version).toBe(1);
  });
  it('enforces per-save size and the transactional storage budget without replacing the old save', async () => {
    const account = await register();
    await api('/api/save', 'PUT', { playerId: account.player.id, snapshot: snapshot(), version: 0 }, account.cookie);
    const before = await db.prepare('SELECT used_bytes FROM storage_budget').first<number>('used_bytes');
    await db.prepare('UPDATE storage_budget SET max_bytes = ?').bind(before! + 10).run();
    expect((await api('/api/save', 'PUT', { playerId: account.player.id, snapshot: snapshot(2, 'x'.repeat(1000)), version: 1 }, account.cookie)).status).toBe(503);
    expect((await api('/api/save', 'PUT', { playerId: account.player.id, snapshot: snapshot(2, 'x'.repeat(MAX_SAVE_BYTES)), version: 1 }, account.cookie)).status).toBe(400);
    expect(await db.prepare('SELECT snapshot FROM saves').first('snapshot')).toBe(snapshot());
    expect(await db.prepare('SELECT used_bytes FROM storage_budget').first('used_bytes')).toBe(before);
  });
  it('limits repeated mail requests and never creates accounts without a configured mailer', async () => {
    const key = env.RESEND_API_KEY; delete env.RESEND_API_KEY;
    expect((await api('/api/account/register', 'POST', { login: 'player_one', email: 'one@example.test', password: PASSWORD })).status).toBe(503);
    env.RESEND_API_KEY = key;
    for (let i = 0; i < 3; i++) await begin();
    expect((await api('/api/account/register', 'POST', { login: 'player_one', email: 'player@example.test', password: PASSWORD })).status).toBe(429);
    expect(outbox).toHaveLength(3);
    expect(await db.prepare('SELECT count(*) AS n FROM accounts').first('n')).toBe(0);
  });
});
