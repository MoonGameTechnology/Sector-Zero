import { detach } from '../detach';
import { t, LOCALE } from '../../../localization/runtime';
import type { GamePlatform, PlatformPlayer, PlatformSignIn, PlatformOutcome, CloudSaveStatus } from './types';
import { createCloudWriter } from './cloudWriter';
import { switchLocalAccount } from './accountStorage';

const MAX_SAVE_BYTES = 512 * 1024;
const GUEST: PlatformPlayer = { id: 'web:guest', authenticated: false };
const ERROR_KEYS: Record<string, string> = {
  E_CREDENTIALS: 'cf.account.credentials', E_CREDENTIAL_FORMAT: 'cf.account.format',
  E_LOGIN_TAKEN: 'cf.account.taken', E_RATE_LIMIT: 'cf.account.rate',
  E_EMAIL_FORMAT: 'cf.account.email-format', E_VERIFICATION: 'cf.account.bad-code', E_MAIL_UNAVAILABLE: 'cf.account.mail-unavailable',
};
const isPlayer = (value: unknown): value is PlatformPlayer => {
  if (!value || typeof value !== 'object') return false;
  const p = value as PlatformPlayer;
  return p.authenticated === false || (p.authenticated === true && /^cf:[a-f0-9-]{36}$/.test(p.id) && typeof p.displayName === 'string');
};

/** Hosted Workers build only; inline and Yandex builds never import this adapter. */
export async function createCloudflarePlatform(base: GamePlatform): Promise<GamePlatform> {
  let player = GUEST;
  let version: number | null = null;
  let status: CloudSaveStatus = 'offline';
  let blocked = false;
  let latest: string | null = null;
  const listeners = new Set<() => void>();
  const setStatus = (next: CloudSaveStatus) => { status = next; for (const listener of listeners) listener(); };
  async function request(path: string, init: RequestInit = {}): Promise<Response> {
    return fetch(path, { ...init, credentials: 'same-origin', cache: 'no-store', signal: init.signal ?? AbortSignal.timeout(3500) });
  }
  try {
    const response = await request('/api/account');
    if (response.ok) {
      const data = await response.json() as { player?: unknown };
      if (isPlayer(data.player)) player = data.player;
    }
  } catch { /* offline still starts from the local checkpoint */ }
  if (player.authenticated) {
    // This runs before main.ts reads any progress into memory.
    const storage = globalThis.localStorage;
    switchLocalAccount(storage, player.id);
  }

  async function load(): Promise<string | null> {
    if (!player.authenticated) return null;
    const response = await request('/api/save');
    if (!response.ok) { setStatus(response.status === 401 ? 'expired' : 'offline'); throw new Error('E_CLOUD_LOAD'); }
    const save = await response.json() as { snapshot: unknown; version: unknown };
    if (!Number.isSafeInteger(save.version) || Number(save.version) < 0 || (save.snapshot !== null && typeof save.snapshot !== 'string')) throw new Error('E_CLOUD_LOAD');
    version = Number(save.version);
    blocked = false;
    setStatus('synced');
    return save.snapshot;
  }
  const writer = createCloudWriter({
    async send(snapshot, flush) {
      if (blocked || !player.authenticated || version === null) return;
      setStatus('saving');
      const body = JSON.stringify({ snapshot, version, playerId: player.id });
      try {
        const response = await request('/api/save', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body,
          keepalive: flush && new TextEncoder().encode(body).byteLength < 60_000,
        });
        if (response.status === 409 || response.status === 401) {
          blocked = true;
          setStatus(response.status === 401 ? 'expired' : 'conflict');
          return; // no blind retries over the other device/account
        }
        if (!response.ok) throw new Error('E_CLOUD_SAVE');
        const result = await response.json() as { version?: unknown };
        if (!Number.isSafeInteger(result.version) || Number(result.version) !== version + 1) throw new Error('E_CLOUD_SAVE');
        version = Number(result.version);
        setStatus('synced');
      } catch { setStatus('offline'); throw new Error('E_CLOUD_SAVE'); }
    },
  });
  const platform: GamePlatform = {
    ...base,
    capabilities: { ...base.capabilities, auth: true, cloudSave: true },
    auth: {
      canSignIn: true,
      player: () => Promise.resolve(player),
      current: () => player.authenticated ? player : null,
      signIn: () => accountDialog(),
      async signOut(): Promise<PlatformOutcome> {
        if (latest && !blocked) await writer.save(latest, true);
        let response: Response;
        try { response = await request('/api/account/logout', { method: 'POST' }); }
        catch { setStatus('offline'); return 'unavailable'; }
        if (!response.ok) { setStatus('offline'); return 'unavailable'; }
        blocked = true;
        // Checkpoint the departing account, then restore the separate guest slot.
        switchLocalAccount(localStorage, 'guest');
        player = GUEST;
        location.reload();
        return 'ok';
      },
    },
    save: {
      load,
      save(snapshot, options) { latest = snapshot; return writer.save(snapshot, options?.flush); },
      fits: snapshot => new TextEncoder().encode(snapshot).byteLength <= MAX_SAVE_BYTES,
      status: () => status,
      subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    },
  };
  let signingIn: Promise<PlatformSignIn> | null = null;
  function accountDialog(): Promise<PlatformSignIn> {
    if (signingIn) return signingIn;
    signingIn = new Promise<PlatformSignIn>(resolve => {
      const dialog = document.createElement('dialog');
      dialog.className = 'cf-account-dialog';
      // Text is assigned through textContent; translations never become account HTML.
      dialog.innerHTML = '<form><h2></h2><p class="cf-account-benefit"></p><label><span></span><input name="login" autocomplete="username" required minlength="3" maxlength="24" pattern="[A-Za-z0-9_]{3,24}"></label><label><span></span><input name="password" type="password" autocomplete="current-password" required minlength="10" maxlength="128"></label><label data-email hidden><span></span><input name="email" type="email" autocomplete="email" maxlength="254"></label><label data-code hidden><span></span><input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6"></label><p class="cf-account-hint"></p><p class="cf-account-error" role="alert"></p><div><button type="submit" class="sz-action sz-primary"></button><button type="button" data-toggle class="sz-action"></button><button type="button" data-close class="sz-action"></button></div></form>';
      const form = dialog.querySelector('form')!;
      const login = form.elements.namedItem('login') as HTMLInputElement;
      const password = form.elements.namedItem('password') as HTMLInputElement;
      const email = form.elements.namedItem('email') as HTMLInputElement;
      const code = form.elements.namedItem('code') as HTMLInputElement;
      let challenge: string | null = null;
      const submit = form.querySelector<HTMLButtonElement>('[type=submit]')!;
      const toggle = form.querySelector<HTMLButtonElement>('[data-toggle]')!;
      const close = form.querySelector<HTMLButtonElement>('[data-close]')!;
      const message = form.querySelector<HTMLElement>('[role=alert]')!;
      let register = false; let busy = false;
      const label = () => {
        form.querySelector('h2')!.textContent = t(challenge ? 'cf.account.verify' : register ? 'cf.account.register' : 'cf.account.login');
        form.querySelector('.cf-account-benefit')!.textContent = challenge ? t('cf.account.sent', { email: email.value }) : t('cf.account.benefit');
        const labels = form.querySelectorAll('label span');
        labels[0]!.textContent = t('cf.account.username'); labels[1]!.textContent = t('cf.account.password');
        form.querySelector('.cf-account-hint')!.textContent = t('cf.account.hint');
        submit.textContent = t(challenge ? 'cf.account.verify' : register ? 'cf.account.register' : 'cf.account.login');
        toggle.textContent = t(challenge ? 'cf.account.resend' : register ? 'cf.account.existing' : 'cf.account.new');
        close.textContent = t('cf.account.cancel');
        form.querySelector('[data-email] span')!.textContent = t('cf.account.email');
        form.querySelector('[data-code] span')!.textContent = t('cf.account.code');
        (form.querySelector('[data-email]') as HTMLElement).hidden = !register || !!challenge;
        (form.querySelector('[data-code]') as HTMLElement).hidden = !challenge;
        login.closest('label')!.hidden = password.closest('label')!.hidden = !!challenge;
        email.required = register && !challenge; code.required = !!challenge;
        login.required = password.required = !challenge;
        password.autocomplete = register ? 'new-password' : 'current-password';
      };
      const finish = (result: PlatformSignIn) => { dialog.remove(); signingIn = null; resolve(result); };
      toggle.onclick = () => { if (challenge) challenge = null; else register = !register; message.textContent = ''; label(); };
      close.onclick = () => { if (!busy) finish({ status: 'cancelled', player }); };
      dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); else finish({ status: 'cancelled', player }); });
      form.addEventListener('submit', event => {
        event.preventDefault(); if (busy) return;
        busy = true; submit.disabled = toggle.disabled = close.disabled = true; message.textContent = '';
        detach('Cloudflare account', (async () => {
          try {
            const response = await request(challenge ? '/api/account/verify' : register ? '/api/account/register' : '/api/account/login', {
              method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(challenge ? { challenge, code: code.value } : { login: login.value, password: password.value, ...(register ? { email: email.value, lang: LOCALE } : {}) }), signal: AbortSignal.timeout(12000),
            });
            const result = await response.json() as { error?: string; player?: unknown; challenge?: unknown };
            if (response.ok && typeof result.challenge === 'string') { challenge = result.challenge; code.value = ''; label(); code.focus(); return; }
            if (!response.ok || !isPlayer(result.player) || !result.player.authenticated) {
              message.textContent = t(ERROR_KEYS[result.error ?? ''] ?? 'cf.account.unavailable'); return;
            }
            // Reload before changing the in-memory player or cloud writer. Boot first
            // checkpoints/isolate accounts, then the usual profile reconciler runs.
            blocked = true;
            location.reload();
            finish({ status: 'ok', player: result.player });
          } catch { message.textContent = t('cf.account.unavailable'); }
          finally { busy = false; submit.disabled = toggle.disabled = close.disabled = false; password.value = ''; }
        })());
      });
      label(); document.body.append(dialog); dialog.showModal(); login.focus();
    });
    return signingIn;
  }
  return platform;
}
