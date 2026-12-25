import { afterEach, expect, it } from 'vitest';
import type { GameState, Hero } from '../../packages/shared-core/src/index';
import { abilityRings } from './abilityRings';
import { effectText } from './fleetGauge';
import { auraEffect, aurasAt, auraStatus, clearAuraCasts, noteAuraCast } from './heroAura';
import { paintAuraHull, paintAuraIcon, paintAuraRing } from './heroAuraArt';

const buff = { radius: 42, bonus: 0.13, until: 11_000 };
const hero = {
  id: 'hero',
  owner: 'p',
  archetype: 'commander',
  alive: true,
  location: 'a',
  fleetId: 'ship',
  cooldowns: {},
  activeAuras: [buff],
} as Hero;
const state = {
  time: 1000,
  heroes: { hero },
  fleets: { ship: { id: 'ship', owner: 'p' } },
} as unknown as GameState;
const status = auraStatus(hero, buff)!;
const cast = { type: 'hero.aura', payload: { ...buff, owner: 'p', heroId: 'hero' } };
const center = { x: 7, y: 9 };
const ring = { ...center, radius: 42, kind: 'aura' as const };
const read = (now: number, motion = true) => auraEffect(status, 'p', state.time, now, motion);
afterEach(clearAuraCasts);

it('uses the pinned bonus and remaining game time, even without a cast event', () => {
  const steady = read(1800);
  expect(steady.age).toBeUndefined();
  expect(effectText(steady)).toContain('+13%');
  expect(effectText(steady)).toContain('0:00:10');
  const defense = auraStatus(hero, { ...buff, bonus: 0.18, defensive: true })!;
  expect(defense.skill).toBe('bulwark');
  const effect = auraEffect(defense, 'p', 10_400, 1800, true);
  expect(effectText(effect)).toContain('+18%');
  expect(effectText(effect)).toContain('0:00:01');
});

it('matches a moving world position, includes the exact edge and keeps overlapping sources', () => {
  const effect = read(0);
  const fields = [
    { ring, effect },
    { ring, effect: { ...effect, heroId: 'second' } },
  ];
  expect(aurasAt(fields, { x: 49, y: 9 })?.map((a) => a.heroId)).toEqual(['hero', 'second']);
  expect(aurasAt(fields, { x: 49.001, y: 9 })).toBeUndefined();
  expect(aurasAt(fields, center)).toHaveLength(2);
  expect(aurasAt(fields, { x: 7, y: 52 })).toBeUndefined();
});

it('keeps the existing Hive Call circle without labelling it Rally', () => {
  const hive = { ...hero, archetype: 'leviathan', activeAuras: [{ ...buff, radius: 220 }] };
  const rings = abilityRings({ heroes: { hive } }, 'p', 1000, {
    hero: () => center,
    node: () => null,
  });
  expect(rings).toHaveLength(1);
  expect(rings[0]?.radius).toBe(220);
  expect(rings[0]?.aura).toBeUndefined();
});

it('starts once for a confirmed cast, ignores repeats and clears on match switch', () => {
  noteAuraCast(state, 'p', cast, 100, true);
  noteAuraCast(state, 'p', cast, 500, true);
  expect(read(550).age).toBe(450);
  expect(read(1450).age).toBeUndefined();
  noteAuraCast(state, 'p', cast, 1600, true);
  expect(read(1610).age).toBeUndefined();
  clearAuraCasts();
  noteAuraCast(state, 'p', cast, 1700, true);
  expect(read(1700).age).toBe(0);
  clearAuraCasts();
  expect(read(1710).age).toBeUndefined();
});

it.each([
  { owner: 'other' },
  { heroId: 'missing' },
  { unobservedBy: 'p' },
  { until: 800 },
  { until: 18_000 },
])('ignores hidden and stale casts %o', (patch) => {
  noteAuraCast(state, 'p', { ...cast, payload: { ...cast.payload, ...patch } }, 100, true);
  expect(read(200).age).toBeUndefined();
});

it('does not resume a pulse after reducing motion', () => {
  noteAuraCast(state, 'p', cast, 100, true);
  expect(read(150, false).age).toBeUndefined();
  expect(read(160).age).toBeUndefined();
  clearAuraCasts();
  noteAuraCast(state, 'p', cast, 200, false);
  expect(read(250).age).toBeUndefined();
});

it.each(['rally', 'bulwark'] as const)(
  'renders %s with no glow and a static cheap badge after the pulse',
  (skill) => {
    const calls: string[] = [];
    const ctx = new Proxy(
      { globalAlpha: 1 },
      {
        get: (o, k) => Reflect.get(o, k) ?? (() => calls.push(String(k))),
      },
    ) as unknown as CanvasRenderingContext2D;
    const effect = { ...read(0), skill };
    const pulse = { ...effect, age: 520 };
    paintAuraRing(ctx, center, 42, pulse, false);
    paintAuraHull(ctx, center, pulse, false);
    paintAuraIcon(ctx, 10, 10, pulse, false);
    expect(calls).not.toContain('createRadialGradient');
    expect(calls.filter((k) => k === 'save')).toHaveLength(
      calls.filter((k) => k === 'restore').length,
    );
    calls.length = 0;
    paintAuraHull(ctx, center, effect, true);
    expect(calls).toEqual([]);
    paintAuraIcon(ctx, 10, 10, effect, true);
    expect(calls).toContain('roundRect');
    expect(calls).not.toContain('save');
    expect(calls).not.toContain('createRadialGradient');
  },
);
