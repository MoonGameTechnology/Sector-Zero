import type { D1Database } from '@cloudflare/workers-types';
import { mailReady, sendRegistrationCode, type MailEnv } from './mail';
import { sealRegistration, openRegistration } from './registration';
import { androidDownload, type AndroidEnv } from './android';

export interface Env extends MailEnv, AndroidEnv {
  DB: D1Database;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const SESSION_SECONDS = 30 * 24 * 60 * 60;
export const MAX_SAVE_BYTES = 512 * 1024;
const encoder = new TextEncoder();
const guest = { id: 'web:guest', authenticated: false };
const json = (value: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  });
const error = (code: string, status: number) => json({ error: code }, status);
const hex = (bytes: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
const randomToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const digest = async (value: string) => hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));

async function passwordHash(password: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  // Workers Web Crypto supports at most 100,000 PBKDF2 iterations.
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(salt), iterations: 100_000 }, key, 256));
}
function equalHash(a: string, b: string): boolean {
  let difference = a.length ^ b.length;
  for (let i = 0; i < 64; i++) difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return difference === 0;
}
function cookieName(url: URL): string {
  return url.protocol === 'https:' ? '__Host-sector_session' : 'sector_session_local';
}
function sessionCookie(url: URL, token: string, maxAge = SESSION_SECONDS): string {
  return `${cookieName(url)}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${url.protocol === 'https:' ? '; Secure' : ''}`;
}
function sessionToken(request: Request): string | null {
  const name = cookieName(new URL(request.url));
  const tokens = (request.headers.get('Cookie') ?? '').split(';').map(c => c.trim()).filter(c => c.startsWith(name + '='));
  if (tokens.length !== 1) return null;
  const token = tokens[0]!.slice(name.length + 1);
  return /^[a-f0-9]{64}$/.test(token) ? token : null;
}
async function accountOf(request: Request, db: D1Database, now: number) {
  const token = sessionToken(request);
  if (!token) return null;
  return db.prepare('SELECT a.id, a.display_name FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ? AND s.expires_at > ?')
    .bind(await digest(token), now).first<{ id: string; display_name: string }>();
}
async function bodyOf(request: Request, maxBytes: number): Promise<Record<string, unknown> | null> {
  if (request.headers.get('Content-Type')?.split(';')[0]?.trim() !== 'application/json') return null;
  if (Number(request.headers.get('Content-Length') ?? 0) > maxBytes) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = []; let size = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > maxBytes) { await reader.cancel(); return null; }
    chunks.push(chunk.value);
  }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { return null; }
}
async function limit(db: D1Database, scope: string, value: string, now: number, maximum: number): Promise<boolean> {
  const bucket = Math.floor(now / 300);
  const key = `${scope}:${bucket}:${await digest(value)}`;
  const row = await db.prepare('INSERT INTO auth_limits(key, count, expires_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = count + 1 RETURNING count')
    .bind(key, (bucket + 2) * 300).first<{ count: number }>();
  return row !== null && row.count <= maximum;
}
function validSnapshot(snapshot: unknown): snapshot is string {
  if (typeof snapshot !== 'string' || encoder.encode(snapshot).byteLength > MAX_SAVE_BYTES) return false;
  try {
    const value = JSON.parse(snapshot) as Record<string, unknown>;
    return value !== null && !Array.isArray(value) && value.v === 1 && typeof value.seed === 'string' && value.seed.length <= 256 &&
      Number.isSafeInteger(value.rev) && Number(value.rev) >= 0 && typeof value.progress === 'string' &&
      (value.state === undefined || typeof value.state === 'string') && (value.run === undefined || typeof value.run === 'string');
  } catch { return false; }
}

async function api(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const now = Math.floor(Date.now() / 1000);
  if (!env.DB) return error('E_SERVICE_UNAVAILABLE', 503);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !local) return error('E_HTTPS_REQUIRED', 400);
  if (!['GET', 'POST', 'PUT'].includes(request.method)) return error('E_METHOD', 405);
  if (request.method !== 'GET' && (request.headers.get('Origin') !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site')) return error('E_ORIGIN', 403);

  if (path === '/api/account' && request.method === 'GET') {
    const account = await accountOf(request, env.DB, now);
    return json({ player: account ? { id: `cf:${account.id}`, displayName: account.display_name, authenticated: true } : guest });
  }
  if (['/api/account/register', '/api/account/login', '/api/account/verify'].includes(path) && request.method === 'POST') {
    const body = await bodyOf(request, 2048);
    if (!body) return error('E_CREDENTIAL_FORMAT', 400);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
      env.DB.prepare('DELETE FROM auth_limits WHERE expires_at <= ?').bind(now),
    ]);
    if (!(await limit(env.DB, 'global', 'authentication', now, 500))) return error('E_RATE_LIMIT', 429);
    if (!(await limit(env.DB, 'ip', request.headers.get('CF-Connecting-IP') ?? 'local', now, 30))) return error('E_RATE_LIMIT', 429);
    const challenge = path.endsWith('/verify') && typeof body.challenge === 'string' ? await openRegistration(body.challenge, env, now) : null;
    if (path.endsWith('/verify') && (!challenge || typeof body.code !== 'string' || !/^\d{6}$/.test(body.code))) return error('E_VERIFICATION', 400);
    if (!challenge && (typeof body.login !== 'string' || !/^[A-Za-z0-9_]{3,24}$/.test(body.login) || typeof body.password !== 'string' || body.password.length < 10 || body.password.length > 128)) return error('E_CREDENTIAL_FORMAT', 400);
    const login = challenge?.login ?? (body.login as string).toLowerCase();
    const limits = await Promise.all([
      limit(env.DB, 'login', login, now, 12),
      ...(challenge ? [limit(env.DB, 'verify', challenge.email, now, 6)] : []),
    ]);
    if (limits.includes(false)) return json({ error: 'E_RATE_LIMIT' }, 429, { 'Retry-After': String(300 - now % 300) });
    if (path.endsWith('/register')) {
      if (!mailReady(env)) return error('E_MAIL_UNAVAILABLE', 503);
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return error('E_EMAIL_FORMAT', 400);
      if (!(await limit(env.DB, 'email', email, now, 3)) || !(await limit(env.DB, 'global-mail', 'mail', now, 50))) return error('E_RATE_LIMIT', 429);
      const found = await env.DB.prepare('SELECT id FROM accounts WHERE login = ? OR email = ?').bind(login, email).first();
      if (found) return error('E_LOGIN_TAKEN', 409);
      const salt = randomToken();
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, '0');
      const challenge = await sealRegistration({ email, login, displayName: body.login as string, salt, passwordHash: await passwordHash(body.password as string, salt), codeHash: await digest(code), expiresAt: now + 600 }, env);
      await sendRegistrationCode(env, email, code, body.lang === 'ru' ? 'ru' : 'en');
      // No pending account, password or verification code is stored in D1.
      return json({ challenge, expiresIn: 600 });
    }
    const token = randomToken();
    let id: string; let displayName: string;
    if (challenge) {
      if (!equalHash(await digest(body.code as string), challenge.codeHash)) return error('E_VERIFICATION', 400);
      id = crypto.randomUUID(); displayName = challenge.displayName;
      // INSERT OR IGNORE handles simultaneous registrations of one canonical login.
      const result = await env.DB.prepare('INSERT OR IGNORE INTO accounts(id, login, email, display_name, password_salt, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(id, login, challenge.email, displayName, challenge.salt, challenge.passwordHash, now).run();
      if (result.meta.changes !== 1) return error('E_LOGIN_TAKEN', 409);
    } else {
      const found = await env.DB.prepare('SELECT id, display_name, password_salt, password_hash FROM accounts WHERE login = ?')
        .bind(login).first<{ id: string; display_name: string; password_salt: string; password_hash: string }>();
      const hashed = await passwordHash(body.password as string, found?.password_salt ?? 'sector-zero-missing-account');
      if (!found || !equalHash(hashed, found.password_hash)) return error('E_CREDENTIALS', 401);
      id = found.id; displayName = found.display_name;
    }
    // Rotate the existing browser session on successful authentication.
    const previous = sessionToken(request);
    const statements = [env.DB.prepare('INSERT INTO sessions(token_hash, account_id, expires_at) VALUES (?, ?, ?)').bind(await digest(token), id, now + SESSION_SECONDS)];
    if (previous) statements.push(env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await digest(previous)));
    await env.DB.batch(statements);
    await env.DB.prepare('DELETE FROM sessions WHERE account_id = ? AND token_hash NOT IN (SELECT token_hash FROM sessions WHERE account_id = ? ORDER BY rowid DESC LIMIT 10)').bind(id, id).run();
    return json({ player: { id: `cf:${id}`, displayName, authenticated: true } }, 200, { 'Set-Cookie': sessionCookie(url, token) });
  }
  if (path === '/api/account/logout' && request.method === 'POST') {
    const token = sessionToken(request);
    if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await digest(token)).run();
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(url, '', 0) });
  }
  if (path === '/api/save') {
    const account = await accountOf(request, env.DB, now);
    if (!account) return error('E_AUTH_REQUIRED', 401);
    if (request.method === 'GET') {
      const save = await env.DB.prepare('SELECT snapshot, version, updated_at FROM saves WHERE account_id = ?').bind(account.id)
        .first<{ snapshot: string; version: number; updated_at: number }>();
      return json(save ?? { snapshot: null, version: 0, updated_at: null });
    }
    if (request.method === 'PUT') {
      const body = await bodyOf(request, MAX_SAVE_BYTES * 2 + 4096);
      if (!body || !Number.isSafeInteger(body.version) || Number(body.version) < 0 || !validSnapshot(body.snapshot)) return error('E_SAVE_FORMAT', 400);
      // An old tab must not write the previous account's snapshot after cookies change.
      if (body.playerId !== `cf:${account.id}`) return error('E_ACCOUNT_CHANGED', 409);
      const version = Number(body.version);
      const result = version === 0
        ? await env.DB.prepare('INSERT OR IGNORE INTO saves(account_id, snapshot, version, updated_at) VALUES (?, ?, 1, ?) RETURNING version').bind(account.id, body.snapshot, now).first<{ version: number }>()
        : await env.DB.prepare('UPDATE saves SET snapshot = ?, version = version + 1, updated_at = ? WHERE account_id = ? AND version = ? RETURNING version').bind(body.snapshot, now, account.id, version).first<{ version: number }>();
      if (!result) return error('E_SAVE_CONFLICT', 409);
      return json({ version: version + 1 });
    }
    return error('E_METHOD', 405);
  }
  return error('E_NOT_FOUND', 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (['/android/version.json', '/downloads/sector-zero.apk'].includes(new URL(request.url).pathname)) {
      try { return await androidDownload(request, env); }
      catch { return error('E_ANDROID_UNAVAILABLE', 503); }
    }
    if (new URL(request.url).pathname.startsWith('/api/')) {
      try { return await api(request, env); }
      catch { return error('E_SERVICE_UNAVAILABLE', 503); }
    }
    return env.ASSETS.fetch(request);
  },
};
