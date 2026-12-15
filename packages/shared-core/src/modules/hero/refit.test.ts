import { describe, expect, it } from 'vitest';
import { createKernel } from '../../kernel/kernel';
import { heroModule } from '../hero';
import { movementModule } from '../movement';
import { createInitialState } from '../../state/gameState';
import type { Fleet, GameState, Hero, Planet } from '../../state/gameState';
import { parseGameData } from '../../data/schemas';
import type { Action, ApplyResult, Context } from '../../action/types';
import { fleetIdle } from '../../state/chain';
import { visibleState } from '../../state/visibility';
import { heroRefitMode, heroWithPendingKit } from '../../state/heroRefit';

const HOUR = 3_600_000;
const data = parseGameData({
  version: '0.1.0',
  resources: ['metal'],
  units: {
    hero: { faction: 'x', stats: { attack: 0, defense: 0, speed: 5, hp: 120 }, traits: ['hero'], slots: { weapon: 1, defense: 1, utility: 1 } },
    hero_raider: { faction: 'x', stats: { attack: 9, defense: 0, speed: 9, hp: 90 }, traits: ['hero', 'flagship'], slots: { weapon: 1, defense: 0, utility: 2 } },
  },
  modules: {
    gun: { name: 'Gun', slot: 'weapon', tag: 'vertical', effects: { stats: { attack: 4 } }, cost: { metal: 60 } },
    plate: { name: 'Plate', slot: 'defense', tag: 'vertical', effects: { stats: { hp: 12 } }, cost: { metal: 50 } },
  },
  factions: {},
  buildings: {},
  events: {},
  sectorKinds: { planet: { scoreValue: 50, capturable: true, buildable: true, orbit: true } },
  planetTypes: { terran: { productionBonus: 0, defenseBonus: 0 } },
  heroAbilities: { warp: { name: 'Warp', type: 'temp_lane', cooldownHours: 1 } },
  heroGrades: { rare: { name: 'Rare', skillSlots: 2, refit: { cost: { metal: 100 }, hours: 2 } } },
});
const kernel = createKernel([heroModule, movementModule]);
const ctx = (now: number): Context => ({ now, data });

function planet(id: string, x: number, links: string[]): Planet {
  return { id, owner: 'p1', position: { x, y: 0 }, links, kind: 'planet', planetType: 'terran', resources: {}, buildings: [], garrison: [], traits: [] };
}
function act(type: string, payload: unknown, seq = 1): Action {
  return { id: `s:p1:${seq}`, type, playerId: 'p1', payload, issuedAt: 0 };
}
function ok(r: ApplyResult) {
  if (!r.ok) throw new Error(`apply failed: ${r.code}`);
  return r;
}
function code(r: ApplyResult): string {
  if (r.ok) throw new Error('expected rejection');
  return r.code;
}

/** p1's rare hero, its ship at the capital A; B is one lane away. */
function world(over: Partial<Hero> = {}, at = 'A'): GameState {
  const s = createInitialState({ seed: 'refit', version: { data: '0.1.0', manifest: '1' } });
  const ship: Fleet = { id: 'HF', owner: 'p1', location: at, movement: null, traits: [], units: [{ unit: 'hero', count: 1, heroId: 'h1', hp: 40 }] };
  return {
    ...s,
    players: { p1: { id: 'p1', name: 'p1', faction: 'x', status: 'active', resources: { metal: 250 }, arsenal: { hulls: ['hero_raider'], modules: ['gun', 'plate'] } } },
    planets: { A: planet('A', 0, ['B']), B: planet('B', 30, ['A']) },
    capital: { p1: 'A' },
    fleets: { HF: ship },
    heroes: { h1: { id: 'h1', owner: 'p1', location: at, home: 'A', grade: 'rare', cooldowns: {}, alive: true, fleetId: 'HF', abilities: ['warp'], equipped: [], ...over } },
  };
}
const install = (moduleId: string, seq = 1) => act('hero.install', { heroId: 'h1', moduleId }, seq);

describe('переоснащение героя (HPR-1.6.1)', () => {
  it('резерв — бесплатно и сразу', () => {
    const st = world({ fleetId: undefined, alive: undefined });
    delete st.fleets.HF;
    const r = ok(kernel.applyAction(st, install('gun'), ctx(0)));
    expect(r.state.heroes!.h1!.modules).toEqual(['gun']);
    expect(r.state.players.p1!.resources.metal).toBe(250);
  });

  it('мёртвый — где угодно, за ресурсы, один раз за гибель', () => {
    const st = world({ fleetId: undefined, alive: false, cooldowns: { respawn: 24 * HOUR } });
    delete st.fleets.HF;
    const one = ok(kernel.applyAction(st, install('gun'), ctx(0))).state;
    expect(one.heroes!.h1!.modules).toEqual(['gun']);
    expect(one.players.p1!.resources.metal).toBe(150);
    const two = ok(kernel.applyAction(one, install('plate', 2), ctx(0))).state;
    expect(two.players.p1!.resources.metal).toBe(150);
  });

  it('живой вне столицы — отказ; в бою — отказ; без ресурсов — отказ', () => {
    expect(code(kernel.applyAction(world({}, 'B'), install('gun'), ctx(0)))).toBe('E_NOT_AT_CAPITAL');
    const fighting = world();
    fighting.fleets.HF!.battleId = 'b1';
    expect(code(kernel.applyAction(fighting, install('gun'), ctx(0)))).toBe('E_IN_BATTLE');
    const poor = world();
    poor.players.p1!.resources.metal = 10;
    expect(code(kernel.applyAction(poor, install('gun'), ctx(0)))).toBe('E_INSUFFICIENT');
  });

  it('в столице — за ресурсы и время; всё заказанное вступает разом в конце', () => {
    const started = ok(kernel.applyAction(world(), install('gun'), ctx(0)));
    let st = started.state;
    expect(started.events.map((e) => e.type)).toContain('hero.refit.started');
    expect(st.players.p1!.resources.metal).toBe(150);
    expect(st.heroes!.h1!.modules).toBeUndefined(); // ещё не вступило
    expect(st.fleets.HF!.refit).toMatchObject({ heroId: 'h1', doneAt: 2 * HOUR, kit: { modules: ['gun'] } });
    expect(fleetIdle(st.fleets.HF!)).toBe(false);
    // Правки во время срока — в ту же заявку, бесплатно, срок не двигают.
    st = ok(kernel.applyAction(st, install('plate', 2), ctx(HOUR))).state;
    st = ok(kernel.applyAction(st, act('hero.equip', { heroId: 'h1', abilityId: 'warp' }, 3), ctx(HOUR))).state;
    st = ok(kernel.applyAction(st, act('hero.flagship', { heroId: 'h1', unit: 'hero_raider', modules: ['gun'] }, 4), ctx(HOUR))).state;
    expect(st.players.p1!.resources.metal).toBe(150);
    expect(st.fleets.HF!.refit!.doneAt).toBe(2 * HOUR);
    expect(st.heroes!.h1!.equipped).toEqual([]);

    const done = kernel.advanceTo(st, ctx(2 * HOUR));
    if (!done.ok) throw new Error(done.code);
    const hero = done.state.heroes!.h1!;
    expect(hero).toMatchObject({ flagship: 'hero_raider', modules: ['gun'], equipped: ['warp'] });
    expect(done.state.fleets.HF!.refit).toBeUndefined();
    // Корабль перештампован под новый корпус и модули, из дока — целым.
    expect(done.state.fleets.HF!.units).toEqual([{ unit: 'hero_raider', count: 1, heroId: 'h1', modules: ['gun'] }]);
    expect(done.events.map((e) => e.type)).toContain('hero.refitted');
  });

  it('вылет до конца снимает заявку и возвращает цену', () => {
    const st = ok(kernel.applyAction(world(), install('gun'), ctx(0))).state;
    const left = ok(kernel.applyAction(st, act('fleet.move', { fleetId: 'HF', to: 'B' }, 2), ctx(HOUR)));
    expect(left.state.fleets.HF!.refit).toBeUndefined();
    expect(left.state.players.p1!.resources.metal).toBe(250);
    expect(left.events.map((e) => e.type)).toContain('hero.refit.cancelled');
    const later = kernel.advanceTo(left.state, ctx(3 * HOUR));
    if (!later.ok) throw new Error(later.code);
    expect(later.state.heroes!.h1!.modules).toBeUndefined(); // срок отработал вхолостую
  });

  it('чужой не видит заказанного снаряжения', () => {
    const st = ok(kernel.applyAction(world(), install('gun'), ctx(0))).state;
    st.players.p2 = { id: 'p2', name: 'p2', faction: 'x', status: 'active', resources: {} };
    expect(visibleState(st, 'p2', data).fleets.HF?.refit).toBeUndefined();
    expect(visibleState(st, 'p1', data).fleets.HF?.refit).toBeDefined();
  });

  it('экран читает то же правило: режим и заказанное снаряжение', () => {
    expect(heroRefitMode(world({}, 'B'), world().heroes!.h1!, data)).toEqual({ kind: 'blocked', code: 'E_NOT_AT_CAPITAL' });
    expect(heroRefitMode(world(), world().heroes!.h1!, data)).toEqual({ kind: 'dock', cost: { metal: 100 }, hours: 2 });
    const st = ok(kernel.applyAction(world(), install('gun'), ctx(0))).state;
    expect(heroRefitMode(st, st.heroes!.h1!, data)).toEqual({ kind: 'refitting', doneAt: 2 * HOUR });
    expect(heroWithPendingKit(st, st.heroes!.h1!).modules).toEqual(['gun']);
  });
});
