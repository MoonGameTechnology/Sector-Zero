import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  uncontrolledPlanets,
  type GameState,
  type Planet,
} from '../packages/shared-core/src/index';
import { shippedGameData } from '../data/bundle';
import { controlCounter } from './controlCounter';
import { controlRoster } from './controlRoster';

const data = shippedGameData();

const world = (id: string, x: number, owner: string | null, kind?: string): Planet =>
  ({
    id,
    owner,
    ...(kind ? { kind } : {}),
    position: { x, y: 0 },
    resources: {},
    buildings: [],
    garrison: [],
    traits: [],
    links: [],
  }) as unknown as Planet;

/** Место p1: столица C, цепочка C–P1–…–P(n-1) по лейнам, астероид p1 и планета соперника. */
function match(n: number): GameState {
  const s = createInitialState({ seed: 'roster', version: { data: 'test', manifest: 'test' } });
  s.modeId = 'standard';
  const planets: Planet[] = [world('C', 0, 'p1')];
  for (let i = 1; i < n; i++) planets.push(world(`P${i}`, i * 10, 'p1'));
  planets.push(world('rock', 5, 'p1', 'asteroid'), world('E', 500, 'p2'));
  for (let i = 1; i < planets.length; i++) {
    planets[i - 1]!.links = [...(planets[i - 1]!.links ?? []), planets[i]!.id];
    planets[i]!.links = [...(planets[i]!.links ?? []), planets[i - 1]!.id];
  }
  s.planets = Object.fromEntries(planets.map((p) => [p.id, p]));
  s.capital = { p1: 'C', p2: 'E' };
  return s;
}

describe('список планет лимита управления (BAL-19)', () => {
  it('одна столица — одна строка', () => {
    expect(controlRoster(match(1), data, 'p1', 5)).toEqual([
      { id: 'C', capital: true, controlled: true },
    ]);
  });

  it('порядок управления: столица, потом ближние по прыжкам; астероид и чужой мир не в списке', () => {
    const rows = controlRoster(match(4), data, 'p1', 5)!;
    expect(rows.map((r) => r.id)).toEqual(['C', 'P1', 'P2', 'P3']);
    expect(rows.every((r) => r.controlled)).toBe(true);
  });

  it('за лимитом — дальние планеты, ровно те, что видит правило ядра', () => {
    for (const n of [5, 6, 9])
      for (const limit of [3, 5, 8]) {
        const s = match(n);
        const rows = controlRoster(s, data, 'p1', limit)!;
        const out = uncontrolledPlanets(s, data, 'p1', s.modeId, limit);
        expect(rows.filter((r) => !r.controlled).map((r) => r.id).sort()).toEqual([...out].sort());
        expect(rows.length).toBe(controlCounter(s, data, 'p1', limit)!.planets);
      }
  });

  it('нет столицы или PvE — списка нет, как и чипа', () => {
    const noCapital = match(3);
    noCapital.capital = { p2: 'E' };
    expect(controlRoster(noCapital, data, 'p1', 5)).toBeNull();
    const pve = { ...match(3), modeId: 'pve_waves' } as GameState;
    expect(controlRoster(pve, data, 'p1', 5)).toBeNull();
  });
});
