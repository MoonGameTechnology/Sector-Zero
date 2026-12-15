import type { MetaSession } from './metaEconomyClient';

/** An account can field a scientist when the server's shard target is reached. */
export interface ScientistStock {
  shards: Record<string, number>;
  thresholds: Record<string, number>;
}
export type ScientistShelf = ScientistStock | 'loading' | 'guest' | 'failed';

export function scientistProgress(stock: ScientistStock, id: string) {
  const cost = stock.thresholds[id];
  const have = stock.shards[id] ?? 0;
  if (!cost) return undefined;
  return { cost, have, unlocked: have >= cost };
}

function counts(value: unknown, min: number): value is Record<string, number> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.values(value).every(n => Number.isSafeInteger(n) && n >= min);
}

export async function fetchScientistStock(auth: MetaSession): Promise<ScientistStock> {
  const res = await fetch(auth.base + '/arsenal/scientists', {
    headers: { authorization: 'Bearer ' + auth.token },
  });
  if (!res.ok) throw new Error('E_SCIENTISTS');
  const raw = await res.json() as Partial<ScientistStock> | null;
  if (!raw || !counts(raw.shards, 0) || !counts(raw.thresholds, 1) ||
      !Object.keys(raw.thresholds).length) throw new Error('E_SCIENTISTS');
  return { shards: raw.shards, thresholds: raw.thresholds };
}

/** Never reuse a previous account's council, even if its response arrives last. */
export function createScientistClient(
  key: () => string,
  session: () => Promise<MetaSession | null>,
  paint: () => void,
) {
  let revision = 0;
  let owner: string | undefined;
  let shelf: ScientistShelf = 'loading';
  const refresh = async () => {
    const actor = key();
    const turn = ++revision;
    const current = () => turn === revision && actor === key();
    if (actor !== owner || typeof shelf === 'string') shelf = 'loading';
    owner = actor;
    let next: ScientistShelf;
    try {
      const auth = await session();
      if (!current()) return;
      next = auth ? await fetchScientistStock(auth) : 'guest';
    } catch {
      next = 'failed';
    }
    if (!current()) return;
    shelf = next;
    paint();
  };
  return {
    refresh,
    state: (): ScientistShelf => owner === key() ? shelf : 'loading',
    forget() { revision++; owner = undefined; shelf = 'loading'; },
  };
}
