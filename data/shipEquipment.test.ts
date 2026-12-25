import { describe, expect, it, vi } from 'vitest';
import { shippedGameData } from './bundle';
import {
  createInitialState, createKernel, GAME_MODULES, moduleValueKey,
  type GameState, type HandlerContext, type UnitStack,
} from '../packages/shared-core/src/index';
import { isValidActionPayload } from '../packages/shared-core/src/actions/payloadSchemas';
import { absorbIntoStrike } from '../packages/shared-core/src/modules/shuttle/kit';
import { hullShare } from '../packages/shared-core/src/state/shuttle';
import { hookedDamage } from '../packages/shared-core/src/util/combat';
import { shipCardModel } from '../decisions/shipCard';
import { createLoadoutEditor } from '../packages/client/src/loadoutEditor';
import { fleetRadarRange } from '../packages/shared-core/src/state/visibility';
import { squadronHullPercent } from '../decisions/squadronHull';
import { createSplitModel, resolveSplit } from '../packages/client/src/matchHud';

const data = shippedGameData();
const kernel = createKernel(GAME_MODULES);

function world(): GameState {
  const state = createInitialState({ seed: 'equipment', version: { data: data.version, manifest: '1' } });
  state.match.flagshipModules = false;
  state.players.p1 = {
    id: 'p1', name: 'p1', faction: 'vanguard', status: 'active',
    resources: Object.fromEntries(data.resources.map(r => [r, 99000])),
    arsenal: { hulls: Object.keys(data.units), modules: Object.keys(data.modules) },
    technologies: { completed: Object.keys(data.technologies) },
  };
  state.planets.A = {
    id: 'A', owner: 'p1', kind: 'planet', position: { x: 0, y: 0 }, resources: {},
    buildings: ['shipyard', 'spaceport'].map(type => ({ type, level: 3, hp: 100 })),
    garrison: [], traits: [],
  };
  return state;
}

function order(state: GameState, type: string, payload: Record<string, unknown>) {
  expect(isValidActionPayload(type, payload)).toBe(true);
  return kernel.applyAction(state, { id: 'p1:' + type, playerId: 'p1', issuedAt: 0, type, payload }, { now: 0, data });
}

function fly(state: GameState) {
  const launched = order(state, 'shuttle.patrol', { planetId: 'A', squadronId: 'a', at: { x: 30, y: 0 } });
  if (!launched.ok) throw new Error(launched.code);
  return launched.state;
}

describe('shipyard and hero deployment', () => {
  it.each(['hero', 'hero_assault', 'hero_bastion', 'hero_raider'])('excludes unlocked %s from normal production', unit => {
    const state = world();
    for (const modules of [[], [unit === 'hero_raider' ? 'salvage_rig' : 'ablative_plating']]) {
      const result = order(state, 'unit.build', { planetId: 'A', unit, count: 1, modules });
      expect(result).toMatchObject({ ok: false, code: 'E_NOT_BUILDABLE' });
    }
    expect(order(state, 'unit.build', { planetId: 'A', unit: 'frigate', count: 1 }).ok).toBe(true);
  });
});

describe('squadron equipment and damage', () => {
  const fitted = {
    unit: 'interceptor', count: 2, modules: ['intercept_turret'],
    moduleStars: { intercept_turret: 2 }, moduleRarity: { intercept_turret: 'mythic' },
  };

  it.each([false, true])('preserves both loadouts and damage when splitting (aloft=%s)', aloft => {
    const state = world();
    state.planets.A!.hangar = [{ id: 'a', units: [fitted], damage: 6 }];
    const start = aloft ? fly(state) : state;
    const target = aloft ? { strikeId: start.strikes![0]!.id } : { planetId: 'A', squadronId: 'a' };
    const result = order(start, 'shuttle.split', { ...target, units: [{ unit: 'interceptor', count: 1 }] });
    if (!result.ok) throw new Error(result.code);
    const halves = aloft ? result.state.strikes! : result.state.planets.A!.hangar!;
    expect(halves).toHaveLength(2);
    for (const half of halves) {
      expect(half.units).toEqual([{ ...fitted, count: 1 }]);
      expect(half.damage).toBe(3);
    }
  });

  it('splits accumulated damage by the actual durability of each group', () => {
    const state = world();
    state.planets.A!.hangar = [{ id: 'a', units: [
      { unit: 'interceptor', count: 1 }, { unit: 'heavy_striker', count: 1 },
    ], damage: 8 }];
    const result = order(state, 'shuttle.split', {
      planetId: 'A', squadronId: 'a', units: [{ unit: 'interceptor', count: 1 }],
    });
    if (!result.ok) throw new Error(result.code);
    const halves = result.state.planets.A!.hangar!;
    expect(halves.map(part => part.damage)).toEqual([6, 2]);
    for (const part of halves) expect(hullShare(part.units, part.damage, data)).toBeCloseTo(0.8);
  });

  function sortie(units: UnitStack[]) {
    const start = world();
    start.planets.A!.hangar = [{ id: 'a', units }];
    const state = fly(start);
    const strike = structuredClone(state.strikes![0]!);
    const emit = vi.fn();
    const h = { state, emit, hook: (_name: string, amount: number) => amount } as unknown as HandlerContext;
    const hit = (n: number) => absorbIntoStrike(strike, hookedDamage(h, n, {
      phase: 'interception', location: 'A', attacker: 'p2', defender: 'p1',
    }), data, h, 'p2');
    return { strike, hit, emit };
  }

  it.each([
    ['intercept_turret', 12], ['targeting_array', 15], ['corp_cascade', 14], ['corp_orion', 13],
  ] as const)('uses the actual durability from %s for consecutive hits', (module, total) => {
    const { strike, hit, emit } = sortie([{
      unit: 'interceptor', count: 1, modules: [module], moduleRarity: { [module]: 'mythic' },
    }]);
    expect(hit(10)).toBe(0);
    expect(hullShare(strike.units, strike.damage, data)).toBeCloseTo(1 - 10 / total);
    expect(squadronHullPercent(strike, data)).toBe(Math.round(100 * (1 - 10 / total)));
    expect(hit(total - 10)).toBe(1);
    expect(strike.units).toEqual([]);
    expect(emit).toHaveBeenCalledWith('career.casualty', expect.objectContaining({ unit: 'interceptor', count: 1 }));
  });

  it.each([false, true])('uses the same loss order after either merge (reverse=%s)', reverse => {
    const light = { unit: 'interceptor', count: 1 };
    const heavy = { unit: 'heavy_striker', count: 1 };
    const { hit, strike } = sortie(reverse ? [heavy, light] : [light, heavy]);
    expect(hit(5)).toBe(0);
    expect(squadronHullPercent(strike, data)).toBe(50);
    expect(hit(15)).toBe(1);
    expect(squadronHullPercent(strike, data)).toBe(67);
    expect(strike.units).toEqual([heavy]);
    expect(strike.damage).toBe(10);
    expect(hit(20)).toBe(1);
  });
});

describe('selecting fitted ships by their actual equipment', () => {
  const plain = { unit: 'frigate', count: 1, modules: ['cargo_bay'] };
  const raised = { ...plain, moduleStars: { cargo_bay: 3 } };
  const rare = { ...plain, moduleRarity: { cargo_bay: 'legendary' } };

  function fleet(units: UnitStack[], cargo: number) {
    const state = world();
    state.fleets.f = {
      id: 'f', owner: 'p1', location: 'A', movement: null, units, traits: [], battleId: null,
      landing: [{ unit: 'militia', count: cargo }],
    };
    return state;
  }

  it.each([[plain, 7], [raised, 8], [rare, 10]] as const)('matches capacity for %o', (ship, places) => {
    const state = fleet([rare, plain, raised], places);
    const { landing } = state.fleets.f!;
    const start = createSplitModel(state, 'f', 'p1', {}, data);
    if (!start.ok) throw new Error(start.code);
    expect(start.rows).toHaveLength(4);
    const selected = start.rows.find(slot => moduleValueKey(slot) === moduleValueKey(ship))!;
    const take = { [selected.key]: 1, [start.rows[3]!.key]: places };
    const plan = createSplitModel(state, 'f', 'p1', take, data);
    if (!plan.ok) throw new Error(plan.code);
    expect(plan.cargo).toMatchObject({ takenCapacity: places, keptCapacity: 25 - places, fits: true });
    const intent = resolveSplit(plan);
    if (!intent.ok) throw new Error(intent.code);
    const action = intent.steps[0]!;
    const result = order(state, action.type, action.payload);
    if (!result.ok) throw new Error(result.code);
    const moved = Object.values(result.state.fleets).find(f => f.id !== 'f')!;
    expect(moved.units).toEqual([ship]);
    expect(moved.landing).toEqual(landing);
  });

  it('keeps old orders working, refuses overloads and never creates a missing grade', () => {
    const split = (units: UnitStack[], count: number, moduleKey?: string) =>
      order(fleet(units, count), 'fleet.split', {
        fleetId: 'f', take: [{ ...plain, moduleKey }], takeLanding: [{ unit: 'militia', count }],
      });
    expect(split([raised, plain], 8).ok).toBe(true);
    expect(split([plain, raised], 8, moduleValueKey(plain))).toMatchObject({ code: 'E_NO_CAPACITY' });
    expect(split([plain, raised], 8, moduleValueKey(rare))).toMatchObject({ code: 'E_NOT_ENOUGH' });
  });
});

it.each([
  ['scout', 'compact_radar', 105, 175],
  ['picket_frigate', 'radar_module', 120, 300],
  ['frigate', 'corp_echo', 60, 66],
] as const)('shows full %s radar at the yard and on the ship, with only the delta in the bay', (unit, id, base, effective) => {
  const stack = { unit, count: 1, modules: [id] };
  const model = createLoadoutEditor(unit, data, {}, { modules: stack.modules });
  if (!model.ok) throw new Error(model.code);
  const card = shipCardModel(stack, data)!;
  const radar = { stat: 'radarRange', base, effective, delta: effective - base };
  expect(model.preview).toContainEqual(expect.objectContaining(radar));
  expect(card.stats).toContainEqual(radar);
  expect(card.bays.find(b => b.module === id)?.effect.radarRange).toBe(effective - base);
  expect(fleetRadarRange({ units: [stack] }, data)).toBe(effective);
});
