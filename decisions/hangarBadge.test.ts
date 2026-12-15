import { describe, expect, it } from 'vitest';
import { shippedGameData } from '../data/bundle';
import { badgeAt, badgeTap, hangarBadges, parkedState } from './hangarBadge';

const data = shippedGameData();
const sq = (id: string, unit: string, readyAt?: number) => ({
  id,
  readyAt,
  units: [{ unit, count: 2 }],
});

describe('hangarBadges', () => {
  it('only shows occupied groups and keeps each group in hangar order', () => {
    expect(hangarBadges([], 'empty', 0, data)).toEqual([]);
    for (const unit of ['cruise_missile', 'shard_missile', 'nuclear_missile']) {
      const salvo = sq('m', unit, 90);
      expect(hangarBadges([salvo], null, 0, data)).toEqual([
        { kind: 'missile', squadronIds: ['m'], ready: true },
      ]);
      const mixed = [salvo, sq('a', 'interceptor', 90), sq('n', unit), sq('b', 'bomber', 90)];
      expect(hangarBadges(mixed, null, 0, data)).toEqual([
        { kind: 'aircraft', squadronIds: ['a', 'b'], ready: false },
        { kind: 'missile', squadronIds: ['m', 'n'], ready: true },
      ]);
      expect(hangarBadges(mixed, 'busy', 100, data).every((b) => !b.ready)).toBe(true);
    }
  });
  it('lights the aircraft badge as soon as one wing is ready', () => {
    expect(
      hangarBadges([sq('a', 'interceptor', 90), sq('b', 'interceptor')], null, 0, data),
    ).toEqual([{ kind: 'aircraft', squadronIds: ['a', 'b'], ready: true }]);
  });
});

describe('parkedState', () => {
  it('names the reason in its own word, refuel with its deadline', () => {
    expect(parkedState(null, undefined, 100)).toEqual({ kind: 'ready' });
    expect(parkedState(null, 100, 100)).toEqual({ kind: 'ready' }); // срок вышел ровно сейчас
    expect(parkedState(null, 160, 100)).toEqual({ kind: 'refueling', readyAt: 160 });
  });

  it('a carrier in battle outranks the refuel: it still blocks after the tank is full', () => {
    expect(parkedState('busy', 160, 100)).toEqual({ kind: 'busy' });
  });
});

describe('badgeAt', () => {
  const hits = [
    { x: 100, y: 100, halfW: 22, halfH: 22, squadronIds: ['a'] },
    { x: 130, y: 100, halfW: 22, halfH: 22, squadronIds: ['b'] },
  ];
  it('takes the nearest badge whose target covers the tap', () => {
    expect(badgeAt(hits, 104, 100)?.squadronIds).toEqual(['a']);
    expect(badgeAt(hits, 126, 100)?.squadronIds).toEqual(['b']);
  });
  it('misses outside every target', () => {
    expect(badgeAt(hits, 100, 140)).toBeNull();
  });
});

describe('badgeTap', () => {
  it('a single squadron is picked at once', () => {
    expect(badgeTap(['a'], null, true)).toEqual({ pick: 'a' });
    expect(badgeTap(['a'], 'a', false)).toEqual({ pick: 'a' });
  });
  it('phone: several open a list', () => {
    expect(badgeTap(['a', 'b'], null, true)).toEqual({ list: ['a', 'b'] });
  });
  it('PC: repeat tap cycles, a fresh tap starts from the first', () => {
    expect(badgeTap(['a', 'b', 'c'], null, false)).toEqual({ pick: 'a' });
    expect(badgeTap(['a', 'b', 'c'], 'a', false)).toEqual({ pick: 'b' });
    expect(badgeTap(['a', 'b', 'c'], 'c', false)).toEqual({ pick: 'a' });
    expect(badgeTap(['a', 'b', 'c'], 'zzz', false)).toEqual({ pick: 'a' });
  });
  it('nothing under the badge → nothing', () => {
    expect(badgeTap([], null, false)).toBeNull();
  });
});
