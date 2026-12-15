import { describe, expect, it } from 'vitest';
import { woundedAfterGroundBattle, type WoundedWorld } from './woundedAfterBattle';

const ground = (location: string) => ({ type: 'battle.resolved', payload: { phase: 'ground', location } });

const world = (): {
  planets: Record<string, { owner: string | null; garrison: { count: number; hp?: number }[]; beachheads?: { owner: string; units: { count: number; hp?: number }[] }[] }>;
  fleets: Record<string, { owner: string | null; location: string | null; landing?: { count: number; hp?: number }[] }>;
} => ({
  planets: { w: { owner: 'me', garrison: [{ count: 3 }] }, far: { owner: 'me', garrison: [{ count: 2, hp: 5 }] } },
  fleets: {},
});

describe('раненый наземный отряд после боя — миг для вставки о госпитале', () => {
  it('целый гарнизон после боя — ещё не повод: бой его не задел (правило 1)', () => {
    expect(woundedAfterGroundBattle([ground('w')], world(), 'me')).toBe(false);
  });

  it('раненый свой гарнизон на мире боя — повод', () => {
    const s = world();
    s.planets.w!.garrison = [{ count: 3, hp: 12 }];
    expect(woundedAfterGroundBattle([ground('w')], s, 'me')).toBe(true);
    expect(woundedAfterGroundBattle([ground('w')], s, 'rival')).toBe(false);
  });

  it('смотрит только миры, где кончился наземный бой (правило 2)', () => {
    const s = world(); // раненые стоят на far, а бой кончился на w
    expect(woundedAfterGroundBattle([ground('w')], s, 'me')).toBe(false);
    expect(woundedAfterGroundBattle([{ type: 'battle.resolved', payload: { phase: 'orbit', location: 'far' } }], s, 'me')).toBe(false);
    expect(woundedAfterGroundBattle([{ type: 'battle.started', payload: { phase: 'ground', location: 'far' } }], s, 'me')).toBe(false);
    expect(woundedAfterGroundBattle([ground('far')], s, 'me')).toBe(true);
  });

  it('свой плацдарм и десант своих флотов на орбите — тоже свои отряды (правило 3)', () => {
    const beach = world();
    beach.planets.w = { owner: 'rival', garrison: [{ count: 1, hp: 1 }], beachheads: [{ owner: 'me', units: [{ count: 2, hp: 3 }] }] };
    expect(woundedAfterGroundBattle([ground('w')], beach, 'me')).toBe(true);
    const landing = world();
    landing.fleets.f = { owner: 'me', location: 'w', landing: [{ count: 4, hp: 9 }] };
    landing.fleets.g = { owner: 'me', location: 'far', landing: [{ count: 4, hp: 9 }] };
    expect(woundedAfterGroundBattle([ground('w')], landing, 'me')).toBe(true);
    landing.fleets.f.location = 'elsewhere';
    expect(woundedAfterGroundBattle([ground('w')], landing, 'me')).toBe(false);
  });

  it('павший стек ранеными не считается, а мир без записи не роняет решение', () => {
    const s: WoundedWorld = { planets: { w: { owner: 'me', garrison: [{ count: 0, hp: 1 }] } }, fleets: {} };
    expect(woundedAfterGroundBattle([ground('w'), ground('gone')], s, 'me')).toBe(false);
  });
});
