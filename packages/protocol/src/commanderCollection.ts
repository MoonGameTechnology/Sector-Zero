/** Account inventory. Copies are personal and indexed by star rank, starting at one. */
export interface HeroCollectionEntry {
  stars: number;
  shards: number;
  copies: Record<number, number>;
}

export const HERO_COPY_SHARDS = 100;

export const scientistThresholds: Readonly<Record<string, number>> = {
  overseer: 100,
  bastion_marshal: 100,
  industrial_architect: 200,
  wing_commodore: 200,
  void_admiral: 300,
  ordnance_savant: 300,
  polymath: 400,
  viceroy: 400,
};

export function grantHeroCopies(entry: HeroCollectionEntry, copies: number): HeroCollectionEntry {
  if (!Number.isSafeInteger(copies) || copies < 0) throw new RangeError('E_COLLECTION_AMOUNT');
  if (copies === 0) return entry;
  const open = entry.stars === 0 ? 1 : 0;
  const total = (entry.copies[1] ?? 0) + copies - open;
  if (!Number.isSafeInteger(total)) throw new RangeError('E_COLLECTION_AMOUNT');
  return { ...entry, stars: entry.stars || 1, copies: { ...entry.copies, 1: total } };
}

export function grantHeroShards(entry: HeroCollectionEntry, amount: number): HeroCollectionEntry {
  const shards = entry.shards + amount;
  if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isSafeInteger(shards))
    throw new RangeError('E_COLLECTION_AMOUNT');
  return grantHeroCopies(
    { ...entry, shards: shards % HERO_COPY_SHARDS },
    Math.floor(shards / HERO_COPY_SHARDS),
  );
}

/** The active copy survives. Build missing same-rank duplicates from lower ranks atomically. */
export function mergeHeroCopies(
  entry: HeroCollectionEntry,
  from: number,
  ceiling: number,
): HeroCollectionEntry | null {
  if (!Number.isInteger(from) || from !== entry.stars || from < 1 || from >= Math.min(ceiling, 4))
    return null;
  const copies = { ...entry.copies };
  let required = from + 1;
  for (let rank = from; rank >= 1; rank--) {
    const used = Math.min(copies[rank] ?? 0, required);
    copies[rank] = (copies[rank] ?? 0) - used;
    required = (required - used) * (rank + 1);
  }
  return required === 0 ? { ...entry, stars: from + 1, copies } : null;
}

/** Assembly from shards — a scientist or a flagship hull (HPR-1.7.3). Completion is permanent;
 *  a full or duplicate delivery adds nothing, so nothing accumulates past the threshold. */
export function grantAssemblyShards(progress: number, amount: number, threshold: number): number {
  if (
    ![progress, amount, threshold].every(Number.isSafeInteger) ||
    progress < 0 ||
    amount < 0 ||
    threshold < 1
  )
    throw new RangeError('E_COLLECTION_AMOUNT');
  return progress >= threshold ? threshold : progress + Math.min(amount, threshold - progress);
}
