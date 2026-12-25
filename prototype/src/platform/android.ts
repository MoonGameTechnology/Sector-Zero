import { AD_PLACEMENTS } from '../../../decisions/adPlacements';
import type { GamePlatform, PlatformOutcome, PlatformPurchase, StoreOffer } from './types';

export interface NativePort {
  postMessage(text: string): void;
  onmessage: ((e: { data: string }) => void) | null;
}
type Reply = Record<string, unknown>;
type Listener = (paused: boolean) => void;
const failed = { status: 'unavailable' } as const;
function status(reply: Reply): PlatformOutcome {
  return reply.status === 'ok' || reply.status === 'cancelled' ? reply.status : 'unavailable';
}

// AndroidX WebKit exposes this port to the embedded player only. No injected scripts,
// arbitrary URL actions or remotely loaded content. One modal operation per player.
export async function androidPlatform(base: GamePlatform, port: NativePort): Promise<GamePlatform> {
  const listeners = new Set<Listener>();
  let seq = 0;
  let pending: { id: number; finish(value: Reply): void } | undefined;
  const call = (op: string, arg = '', timeout = 30_000): Promise<Reply> => {
    if (pending) return Promise.resolve(failed);
    const id = ++seq;
    return new Promise((resolve) => {
      const modal = op === 'ad' || op === 'buy';
      const finish = (value: Reply): void => {
        if (pending?.id !== id) return;
        pending = undefined;
        clearTimeout(deadline);
        if (modal) listeners.forEach((f) => f(false));
        resolve(value);
      };
      const deadline = setTimeout(() => finish(failed), timeout);
      pending = { id, finish };
      if (modal) listeners.forEach((f) => f(true));
      try { port.postMessage(JSON.stringify({ id, op, arg })); }
      catch { finish(failed); }
    });
  };
  port.onmessage = (e) => {
    try {
      const r = JSON.parse(e.data) as Reply;
      if (pending && r.id === pending.id) pending.finish(r);
    } catch { /* Never grant on a malformed message. */ }
  };
  const flags = await call('capabilities', '', 1200);
  if (status(flags) !== 'ok') return base;
  const sku = typeof flags.sku === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(flags.sku) ? flags.sku : '';
  const ads = flags.ads === true;
  const offer = async (): Promise<StoreOffer | null> => {
    if (!sku) return null;
    const reply = await call('offer');
    if (status(reply) !== 'ok' || reply.sku !== sku || typeof reply.price !== 'string' ||
        !reply.price.trim() || reply.price.length > 64 || !validAmount(reply.amount)) return null;
    return { productId: sku, price: reply.price, amount: reply.amount };
  };
  const transaction = async (op: 'buy' | 'restore'): Promise<PlatformPurchase> => {
    if (!sku) return failed;
    const r = await call(op, sku, op === 'buy' ? 300_000 : 45_000);
    if (status(r) === 'cancelled') return { status: 'cancelled' };
    if (status(r) !== 'ok' || r.sku !== sku || typeof r.receipt !== 'string' ||
        !/^[1-9][0-9]{0,18}$/.test(r.receipt) || !validAmount(r.amount)) return failed;
    return { status: 'ok', productId: sku, receipt: r.receipt, amount: r.amount };
  };
  const platform = {
    ...base,
    capabilities: { ...base.capabilities, rewardedAds: ads, iap: !!sku },
    onPlatformPause(listener: Listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    ads: {
      ...base.ads,
      async showRewardedAd({ placement }: { placement: string }) {
        if (!ads || !AD_PLACEMENTS.some((p) => p === placement)) return failed;
        const reply = await call('ad', placement, 180_000);
        return { status: status(reply) };
      },
    },
    iap: {
      offer,
      catalog: async () => (await offer()) ? [sku] : [],
      purchase: (id: string) => sku && id === sku ? transaction('buy') : Promise.resolve(failed),
      restore: async () => [await transaction('restore')],
      acknowledge: async (receipt: string) => status(await call('ack', receipt)) === 'ok',
    },
  };
  return platform;
}

function validAmount(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
}

export function embeddedPlayer(base: GamePlatform): GamePlatform | Promise<GamePlatform> {
  if (location.origin !== 'https://appassets.androidplatform.net' || location.pathname !== '/assets/sector-zero.html' ||
      window !== window.top) return base;
  const port = (window as Window & { SectorZeroStore?: NativePort }).SectorZeroStore;
  return port ? androidPlatform(base, port).catch(() => base) : base;
}
