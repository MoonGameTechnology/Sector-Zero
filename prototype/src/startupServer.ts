import { httpBase } from '../../decisions/matchQuery';
import { matchIdFrom } from '../../decisions/matchAddress';
import { defaultServerField, resolveBase } from '../../decisions/serverAddress';
import { t } from '../../localization/runtime';
import { readLocal, writeLocal } from './localStore';
const bakedServer = (): string | null => null;

// Keep the selection for this boot even when browser storage refuses writes.
let selectedDefault: string | undefined;
export function initialServerField(): string {
  return selectedDefault ?? defaultServerField(readLocal('void.server'), bakedServer(), location);
}

async function serverReady(base: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(`${httpBase(base)}/ready`, {
      signal: controller.signal,
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
    });
    return response.ok && (await response.json())?.ready === true;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

// One pending retry. Returning to the app or regaining connectivity wakes it early.
function waitToRetry(delay: number, switchServer: HTMLButtonElement): Promise<void> {
  return new Promise((resolve) => {
    function wake() {
      if (document.hidden) return;
      window.clearTimeout(timer);
      switchServer.removeEventListener('click', wake);
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', wake);
      resolve();
    }
    const timer = window.setTimeout(wake, delay);
    switchServer.addEventListener('click', wake);
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);
  });
}

export async function waitForStartupServer(): Promise<void> {
  const baked = bakedServer();
  // The APK/site names its server. A page actually served by the game host is
  // marked even on a first visit. Standalone file exports can still run locally.
  if (!baked && !document.querySelector('meta[name="void-game-server"]')) return;
  if (document.body.dataset.entry === 'sector-zero') {
    const params = new URLSearchParams(location.search);
    if (!params.get('reset')?.trim() && !matchIdFrom(location.pathname, params)) return;
  }
  const https = location.protocol === 'https:';
  const server = resolveBase(initialServerField(), https);
  if (server.kind !== 'ok') return; // leave editable address validation to the entry UI

  const panel = document.getElementById('server-wait')!;
  const title = panel.querySelector('h1')!;
  const hint = panel.querySelector('p')!;
  const switchServer = panel.querySelector('button')!;
  const primary = resolveBase(defaultServerField(null, baked, location), https);
  let base = server.base;
  let delay = 2000;
  function usePrimary() {
    if (primary.kind !== 'ok') return;
    base = primary.base;
    selectedDefault = base;
    writeLocal('void.server', base);
    switchServer.hidden = true;
    hint.hidden = true;
    title.textContent = t('startup.server.connecting');
    delay = 2000;
  }
  switchServer.addEventListener('click', usePrimary);
  panel.hidden = false;
  document.body.classList.add('server-pending');
  try {
    for (;;) {
      const target = base;
      const ready = await serverReady(target);
      if (target !== base) continue; // switched while the old request was in flight
      if (ready) break;
      switchServer.hidden = primary.kind !== 'ok' || primary.base === base;
      title.textContent = t('startup.server.unavailable');
      hint.hidden = false;
      await waitToRetry(delay, switchServer);
      if (base === target) delay = Math.min(delay * 2, 30_000);
    }
  } finally {
    switchServer.removeEventListener('click', usePrimary);
    panel.hidden = true;
    document.body.classList.remove('server-pending');
  }
}
