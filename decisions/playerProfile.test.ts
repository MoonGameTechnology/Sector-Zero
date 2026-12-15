import { describe, expect, it } from 'vitest';
import {
  defaultAppearance,
  medalGrade,
  parseAppearance,
} from '../packages/protocol/src/playerProfile';
import { parsePlayerProfile, placeProfileMedal, tunicFit } from './playerProfile';

describe('profile customization decisions', () => {
  it('keeps the premium frame only when the server says exactly true', () => {
    const base = { ...defaultAppearance(), login: 'Alice', xp: 0, progress: {} };
    expect(parsePlayerProfile({ ...base, premium: true })?.premium).toBe(true);
    for (const premium of [false, 'true', 1, undefined])
      expect(parsePlayerProfile({ ...base, premium })).not.toHaveProperty('premium');
  });
  it('reads season looks and medals; a malformed season field drops itself, not the card', () => {
    const base = { ...defaultAppearance(), login: 'Alice', xp: 0, progress: {} };
    const read = parsePlayerProfile({
      ...base,
      look: { frame: 'frontier_portrait_frame' },
      ownedLooks: ['frontier_portrait_frame', 'livery', 7],
      seasonMedals: [{ seasonId: 'frontier_fleet_2026', grade: 1 }, { seasonId: 'X!', grade: 1 }, { grade: 4 }],
    });
    expect(read?.look).toEqual({ frame: 'frontier_portrait_frame' });
    expect(read?.ownedLooks).toEqual(['frontier_portrait_frame']);
    expect(read?.seasonMedals).toEqual([{ seasonId: 'frontier_fleet_2026', grade: 1 }]);
    const broken = parsePlayerProfile({ ...base, look: { frame: 'nope' }, seasonMedals: 'x' });
    expect(broken?.login).toBe('Alice');
    expect(broken).not.toHaveProperty('look');
    expect(broken).not.toHaveProperty('seasonMedals');
  });
  it('packs legacy gaps, moves instead of overwriting and closes a removed position', () => {
    const original = defaultAppearance();
    original.slots[1] = 'first';
    original.slots[14] = 'service';
    const moved = placeProfileMedal(original, 7, 'first');
    expect(moved.slots.slice(0, 3)).toEqual(['service', 'first', null]);
    expect(original.slots[1]).toBe('first');
    const inserted = placeProfileMedal(moved, 1, 'rescue');
    expect(inserted.slots.slice(0, 3)).toEqual(['service', 'rescue', 'first']);
    const removed = placeProfileMedal(inserted, 1, null);
    expect(removed).toEqual(moved);
    expect(placeProfileMedal(removed, 0, 'first').slots.slice(0, 2)).toEqual(['first', 'service']);
    expect(placeProfileMedal(original, -1, null)).toBe(original);
    expect(placeProfileMedal(original, 15, 'first')).toBe(original);
  });
  it('replaces every lower grade automatically at the exact thresholds', () => {
    expect([0, 1, 9, 10, 49, 50, 100].map((wins) => medalGrade('first', { wins }))).toEqual([
      null,
      3,
      3,
      2,
      2,
      1,
      1,
    ]);
  });
  it('bounds every asset index, sanitizes network slots and refuses invalid counters', () => {
    for (let portrait = 1; portrait <= 40; portrait++) {
      expect(parseAppearance({ ...defaultAppearance(), portrait })?.portrait).toBe(portrait);
      expect(tunicFit(portrait)).not.toMatch(/undefined|NaN/);
    }
    const look = defaultAppearance();
    look.slots[0] = 'first';
    const raw = { ...look, login: '<img onerror=alert(1)>', xp: 0, progress: {} };
    expect(parsePlayerProfile(raw)?.slots[0]).toBeNull();
    expect(parsePlayerProfile({ ...raw, progress: { wins: -1 } })).toBeNull();
    expect(parseAppearance({ ...look, portrait: '../evil' })).toBeNull();
  });
  it('fits a full parade row between the tunic closure and sleeve on all portraits', () => {
    for (let portrait = 1; portrait <= 40; portrait++) {
      const fit = /--rack-x:([\d.]+)%;--rack-y:([\d.]+)%;--rack-width:([\d.]+)%/.exec(tunicFit(portrait))!;
      const [left, top, width] = [Number(fit[1]), Number(fit[2]), Number(fit[3])];
      expect(width).toBeGreaterThanOrEqual(22);
      expect(left).toBeGreaterThanOrEqual([2, 4, 6, 9, 10, 29].includes(portrait) ? 53 : 47);
      expect(left + width).toBeLessThanOrEqual(77);
      expect(top).toBeGreaterThanOrEqual(60);
      expect(top).toBeLessThanOrEqual(61);
    }
  });
  it('keeps the seasonal rack below the gold bars and inside the coat', () => {
    const fit = /--rack-x:([\d.]+)%;--rack-y:([\d.]+)%;--rack-width:([\d.]+)%/.exec(tunicFit(0))!;
    const [left, top, width] = [Number(fit[1]), Number(fit[2]), Number(fit[3])];
    expect(top * 6.4).toBeGreaterThan(466);
    expect(left).toBeGreaterThan(50);
    expect(left + width).toBeLessThan(75);
  });
  it('retains the bot marker and only public fields of completed-match history', () => {
    const match = {
      matchId: 'm-finished',
      mapId: 'nexus',
      endedAt: 1_800_000_000_000,
      outcome: 'win',
      xp: 245,
      place: 1,
    };
    const raw = {
      ...defaultAppearance(),
      login: '~Orion',
      kind: 'bot',
      xp: 245,
      progress: { matches: 1, wins: 1 },
      recentMatches: [{ ...match, botId: 'bot-001', playerId: 'p3' }],
    };
    expect(parsePlayerProfile(raw)).toEqual({ ...raw, recentMatches: [match] });
    expect(parsePlayerProfile({ ...raw, recentMatches: [] })?.recentMatches).toEqual([]);
    expect(parsePlayerProfile({ ...raw, recentMatches: undefined })?.kind).toBe('bot');
    expect(
      parsePlayerProfile({ ...raw, kind: undefined, recentMatches: undefined }),
    ).not.toHaveProperty('kind');
  });
  it('accepts a simulated subtotal only within a bot’s total matches', () => {
    const profile = { ...defaultAppearance(), login: 'roster', xp: 150, progress: { matches: 3 } };
    for (const startingMatches of [-1, 1.5, 4, '2'])
      expect(parsePlayerProfile({ ...profile, kind: 'bot', startingMatches })).toBeNull();
    expect(parsePlayerProfile({ ...profile, startingMatches: 2 })).toBeNull();
    expect(parsePlayerProfile({ ...profile, kind: 'bot', startingMatches: 2 })?.startingMatches).toBe(2);
  });

  it('rejects malformed, unbounded or URL-based bot history', () => {
    const match = {
      matchId: 'm-finished',
      mapId: 'nexus',
      endedAt: 1_800_000_000_000,
      outcome: 'win',
      xp: 245,
      place: 1,
    };
    const raw = {
      ...defaultAppearance(),
      login: '~Orion',
      kind: 'bot',
      xp: 245,
      progress: { matches: 1, wins: 1 },
      recentMatches: [match],
    };
    for (const patch of [
      { kind: 'human' },
      { kind: undefined },
      { xp: 1.5 },
      { recentMatches: {} },
      { recentMatches: Array.from({ length: 11 }, (_, i) => ({ ...match, matchId: `m-${i}` })) },
      ...[
        { matchId: '' },
        { matchId: 'x'.repeat(129) },
        { matchId: 'https://evil.test/match' },
        { mapId: '../nexus' },
        { endedAt: -1 },
        { endedAt: Number.MAX_SAFE_INTEGER },
        { xp: -1 },
        { xp: 1.5 },
        { place: 0 },
        { place: 1.5 },
        { outcome: 'ongoing' },
      ].map((bad) => ({ recentMatches: [{ ...match, ...bad }] })),
    ])
      expect(parsePlayerProfile({ ...raw, ...patch })).toBeNull();
    expect(
      parsePlayerProfile({ ...raw, recentMatches: [{ ...match, outcome: 'draw', place: null }] })
        ?.recentMatches?.[0]?.place,
    ).toBeNull();
    expect(
      parsePlayerProfile({
        ...raw,
        recentMatches: Array.from({ length: 10 }, (_, i) => ({ ...match, matchId: `m-${i}` })),
      })?.recentMatches,
    ).toHaveLength(10);
  });
});
