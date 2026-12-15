import { describe, expect, it } from 'vitest';
import {
  grantHeroCopies,
  grantHeroShards,
  grantAssemblyShards,
  mergeHeroCopies,
} from './commanderCollection';

describe('personal commander collection', () => {
  const empty = { stars: 0, copies: {}, shards: 0 };
  it('unlocks with the first full copy or 100 named shards, keeping overflow', () => {
    expect(grantHeroShards(empty, 99).stars).toBe(0);
    expect(grantHeroShards(empty, 315)).toEqual({ stars: 1, shards: 15, copies: { 1: 2 } });
    expect(grantHeroCopies(empty, 1)).toEqual(grantHeroShards(empty, 100));
  });
  it('consumes two, three and four same-rank duplicates with an unchanged active hero on refusal', () => {
    let owned = grantHeroCopies(empty, 60);
    for (const rank of [1, 2, 3]) {
      expect(mergeHeroCopies(owned, rank, rank)).toBeNull();
      owned = mergeHeroCopies(owned, rank, 4)!;
      expect(owned.stars).toBe(rank + 1);
      expect(mergeHeroCopies(owned, rank, 4)).toBeNull();
    }
    expect(owned.copies[1]).toBe(0);
    const mixed = { stars: 2, shards: 40, copies: { 2: 2, 1: 2 } };
    expect(mergeHeroCopies(mixed, 2, 4)).toBeNull();
    expect(mixed.copies).toEqual({ 2: 2, 1: 2 });
    expect(mergeHeroCopies(grantHeroCopies(mixed, 1), 2, 4)?.stars).toBe(3);
  });
  it('assembles once across partial, excess and subsequent grants', () => {
    for (const cost of [100, 200, 300, 400]) {
      expect(grantAssemblyShards(cost - 5, 3, cost)).toBe(cost - 2);
      expect(grantAssemblyShards(cost - 5, 10, cost)).toBe(cost);
      expect(grantAssemblyShards(cost, 50, cost)).toBe(cost);
    }
  });
});
