import type { ArsenalItem } from '../data/arsenalSchema';
import { RARITIES, type Rarity } from '../data/schemas';

/** Warrant reserve for one hub auction lot; a promoted copy keeps its higher tier. */
export function auctionStartFloor(
  item: Pick<ArsenalItem, 'kind' | 'rarity'>,
  base: Rarity = 'simple',
): number {
  const tier = item.kind === 'module'
    ? Math.max(RARITIES.indexOf(base), RARITIES.indexOf(item.rarity ?? base))
    : 0;
  return 300 + 30 * tier;
}
