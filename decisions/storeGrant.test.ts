import { expect, it } from 'vitest';
import { shippedGameData } from '../data/bundle';
import { freshSectorZeroProgress, parseSectorZeroProgress } from './sectorZeroProgress';
import { applyStoreGrant } from './storeGrant';

it('stores the grant with its original invoice across restarts without mutating the previous save', () => {
  const game = shippedGameData();
  const old = freshSectorZeroProgress(game);
  const invoice = '9007199254740993';
  const updated = applyStoreGrant(old, invoice, 17)!;
  expect(old.storeInvoices).toBeUndefined();
  expect(updated.sovereigns).toBe(old.sovereigns + 17);
  const loaded = parseSectorZeroProgress(JSON.stringify(updated), game);
  expect(loaded.storeInvoices).toEqual([invoice]);
  expect(applyStoreGrant(loaded, invoice, 37)).toBe(loaded);
  expect(applyStoreGrant(loaded, '9007199254740992', 1)?.sovereigns).toBe(updated.sovereigns + 1);
});

it('rejects invalid invoice IDs, fractional grants and balance overflow', () => {
  const old = freshSectorZeroProgress(shippedGameData());
  for (const id of ['', '0', '013', '14.3', 'x']) expect(applyStoreGrant(old, id, 1)).toBeNull();
  for (const n of [NaN, Infinity, 0, -1, 0.5]) expect(applyStoreGrant(old, '1', n)).toBeNull();
  expect(applyStoreGrant({ ...old, sovereigns: Number.MAX_SAFE_INTEGER }, '1', 1)).toBeNull();
});
