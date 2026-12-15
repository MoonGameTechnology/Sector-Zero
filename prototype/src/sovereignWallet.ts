import type { MetaSession } from './metaEconomyClient';
import { detach } from './detach';
import { readLocal, writeLocal } from './localStore';

export interface WalletSession extends MetaSession {
  login: string;
}

const amount = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

/** Only the last confirmed number is cached. The session token never enters the cache key. */
export function createSovereignWallet(session: () => WalletSession | null, changed: () => void) {
  let key: string | null = null;
  let balance: number | null = null;
  let token: string | null = null;
  let generation = 0;
  let loading = false;
  const select = (auth: WalletSession | null): void => {
    const next = auth ? 'vd.sovereigns.' + JSON.stringify([auth.base, auth.login.toLowerCase()]) : null;
    const nextToken = auth?.token ?? null;
    if (key === next && token === nextToken) return;
    token = nextToken;
    generation++;
    loading = false;
    if (key === next) return;
    key = next;
    const raw = key && readLocal(key);
    balance = raw && /^\d+$/.test(raw) && amount(Number(raw)) ? Number(raw) : null;
    changed();
  };
  const save = (n: number): void => {
    if (!key || balance === n) return;
    balance = n;
    writeLocal(key, String(n));
    changed();
  };
  const current = (auth: MetaSession): boolean => {
    const now = session();
    select(now);
    return now?.base === auth.base && now.token === auth.token;
  };
  const refresh = async (): Promise<void> => {
    const auth = session();
    select(auth);
    if (!auth || loading) return;
    const gen = ++generation;
    loading = true;
    try {
      const options = { headers: { authorization: 'Bearer ' + auth.token }, signal: AbortSignal.timeout(10000) };
      let res = await fetch(auth.base + '/meta-economy/wallet', options);
      const legacy = res.status === 404;
      if (legacy && current(auth) && gen === generation)
        res = await fetch(auth.base + '/meta-economy/me', options);
      if (!res.ok) return;
      const data = await res.json();
      const n = legacy ? data?.sovereigns : data?.balance;
      if (current(auth) && gen === generation && amount(n)) save(n);
    } catch { /* Offline: keep the last confirmed balance until the next sync. */ }
    finally { if (gen === generation) loading = false; }
  };
  const settled = (auth: MetaSession, n: unknown): void => {
    if (!current(auth)) return;
    generation++;
    loading = false;
    if (amount(n)) save(n);
    else detach('кошелёк: сверка остатка', refresh());
  };
  return { value: () => balance, refresh, settled };
}
