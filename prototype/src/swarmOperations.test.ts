import { afterEach, describe, expect, it } from 'vitest';
import { pveModeId, pveState } from '../../packages/client/src/gameData';
import { act, bombardFleet, engageFleet } from '../../decisions/actions';
import { freshSectorZeroProgress, prepareSectorZeroRun } from '../../decisions/sectorZeroProgress';
import { runAiSeats } from '../../decisions/runAiSeats';
import { type Action, type GameState } from '../../packages/shared-core/src/index';
import { heavyContacts, broodReserve } from '../../packages/shared-core/src/util/swarmColony';
import { targetedVolley } from '../../packages/shared-core/src/util/groundTargets';
import { data } from './gameData';
import { advance, order, setMatchMode, setMatchPveBoss, setMatchTravelSpeed } from './protoKernel';
import { initSoloDrivers } from './soloDrivers';
import { aiOrders } from './ai';
import { HOUR } from './time';

function start(mission = 0, strong = true) {
  setMatchMode(pveModeId(mission));
  setMatchPveBoss(strong);
  setMatchTravelSpeed(5);
  return advance(
    prepareSectorZeroRun(
      pveState(data, mission, strong ? 'strong' : 'weak'),
      freshSectorZeroProgress(data, 'swarm-operations'),
      data,
    ),
    1,
  ).state;
}
afterEach(() => {
  setMatchMode(undefined);
  setMatchTravelSpeed(1);
  setMatchPveBoss(false);
});
const restore = (s: GameState): GameState => JSON.parse(JSON.stringify(s));

function solo(before: GameState) {
  let s = before;
  const accepted: Action[] = [];
  const apply = (action: Action) => {
    const r = order(s, action, s.time);
    expect(r.error, action.type).toBeUndefined();
    s = r.state;
    accepted.push(action);
  };
  const host = initSoloDrivers({
    state: () => s,
    me: () => 'p1',
    aiSeats: () => runAiSeats(s, 'p1', 'strong'),
    applyLocal: apply,
    playerOrder: apply,
    autoAssault: () => false,
  });
  return {
    accepted,
    step: (hour: number) => {
      s = advance(s, hour * HOUR).state;
      host.autoEngage();
      host.runAI();
      host.autoEngage();
      return s;
    },
  };
}

describe('Swarm operations through the campaign driver', () => {
  it('chooses a known world, escorts the boss and completes an interruptible siege after restore', () => {
    const s = advance(start(), 60 * HOUR).state;
    const hero = s.pve!.boss!.heroId;
    // Give the last cohort a visible, undefended enemy world near the nursery.
    // No boss relocation, bombardment flag, movement order or siege is injected.
    const target = 'ridge';
    const p = s.planets[target]!;
    p.owner = 'p1';
    p.kind = 'planet';
    p.garrison = [{ unit: 'militia', count: 2 }];
    p.buildings = [];
    s.fleets = {
      'pve:boss': s.fleets['pve:boss']!,
      'pve:wave:10': s.fleets['pve:wave:10']!,
      observer: {
        id: 'observer',
        owner: 'p3',
        location: target,
        movement: null,
        traits: [],
        units: [{ unit: 'swarm_hunter', count: 1 }],
      },
    };
    const game = solo(s);
    let at = s;
    for (let h = 60; h <= 68 && !at.heroes![hero]!.siege; h++) at = game.step(h);
    const boss = at.heroes![hero]!;
    expect(boss.fleetId).toBe('pve:wave:10');
    expect(boss.siege?.target).toBe(target);
    expect(game.accepted.map((a) => a.type)).toEqual(
      expect.arrayContaining(['fleet.merge', 'fleet.move', 'fleet.bombard', 'hero.ability']),
    );
    const end = boss.siege!.until;
    const loaded = solo(restore(at));
    expect(loaded.step(end / HOUR - 1).planets[target]!.kind).toBe('planet');
    expect(loaded.step(end / HOUR).planets[target]!.kind).toBe('dead_world');
    const interrupted = order(at, bombardFleet('p3', boss.fleetId!, false), at.time);
    expect(interrupted.error).toBeUndefined();
    expect(advance(interrupted.state, end).state.planets[target]!.kind).toBe('planet');
  });

  it('ages heavy reports after four ordinary contacts and ignores a lone player hero', () => {
    let s = start(0, false);
    for (const [i, unit] of [
      'hero',
      'heavy_cruiser',
      'heavy_cruiser',
      'cruiser',
      'cruiser',
      'cruiser',
      'cruiser',
    ].entries()) {
      const id = 'foe' + i;
      s.fleets[id] = {
        id,
        owner: 'p1',
        location: 'hive',
        movement: null,
        traits: [],
        orbit: 'near',
        units: [{ unit, count: 1 }],
      };
      s.fleets.p3_1!.units = [{ unit: 'swarm_brood_mother', count: 8 }];
      const fight = order(s, engageFleet('p1', id, 'p3_1'), s.time);
      expect(fight.error).toBeUndefined();
      s = advance(fight.state, s.time + 5 * HOUR).state;
      expect(s.swarmMemory?.engagements).toBe(i + 1);
      expect(heavyContacts(s, data, 'hive', 4)).toBe(i >= 2 && i <= 4);
      if (i === 2) {
        const grow = aiOrders(s, 'p3', 'expand', 'weak').find((a) => a.type === 'swarm.grow')!;
        expect(grow).toBeDefined();
        const result = order(s, grow, s.time);
        expect(result.error).toBeUndefined();
        expect(result.state.players.p3!.resources.biomass).toBeLessThan(
          s.players.p3!.resources.biomass!,
        );
        expect(order(result.state, grow, s.time).error).toBeDefined();
        expect(order(s, { ...grow, playerId: 'p1' }, s.time).error).toBe('E_NOT_SWARM');
      }
    }
    expect(heavyContacts(s, data, 'hive', null)).toBe(true);
    expect(s.swarmColony?.contactHits).toBeUndefined();
  });

  it('prices a piercing organ only into heavy targets', () => {
    const guns = [{ unit: 'swarm_brood_mother', count: 1, modules: ['swarm_spine'] }];
    const shot = (unit: string) => targetedVolley(guns, [{ unit, count: 1 }], data, 'attack').total;
    expect(shot('cruiser')).toBe(12);
    expect(shot('heavy_cruiser')).toBe(22);
  });

  it('pays for a siege organ and leaves a bombardment window before landing', () => {
    const s = start();
    const f = s.fleets.p3_1!;
    f.location = 'home_a';
    f.units = [{ unit: 'swarm_brood_mother', count: 1, modules: ['swarm_brood_chamber'] }];
    f.landing = [{ unit: 'swarm_lander', count: 2 }];
    s.fleets = { [f.id]: f };
    const game = solo(s);
    const result = game.step(2);
    expect(result.fleets[f.id]!.bombarding).toBe(true);
    expect(result.fleets[f.id]!.units[0]!.modules).toContain('swarm_borer');
    expect(result.fleets[f.id]!.assaultLanding).toBeFalsy();
    // Compare the actual damage to buildings over the two-hour window.
    const control = restore(result);
    control.fleets[f.id]!.units[0]!.modules = ['swarm_brood_chamber'];
    const hp = (world: GameState) =>
      world.planets.home_a!.buildings.reduce((sum, b) => sum + b.hp, 0);
    const landing = game.step(4);
    expect(hp(landing)).toBeLessThan(hp(advance(control, 4 * HOUR).state));
    expect(game.accepted.filter((a) => a.type === 'fleet.assault')).toHaveLength(1);
  });

  it('skips the disconnected first cycle, clears the HUD on success and saves a limited reserve', () => {
    const first = advance(start(2), 6 * HOUR).state;
    expect(first.pve?.skippedWave).toBe(1);
    expect(advance(restore(first), 12 * HOUR).state.pve?.skippedWave).toBeUndefined();
    const s = start();
    expect(broodReserve(s, data, s.time)).toBe(0);
    const late = advance(s, 42 * HOUR).state;
    expect(broodReserve(late, data, late.time)).toBe(603);
    const after = advance(restore(late), 56 * HOUR).state;
    expect(broodReserve(after, data, after.time)).toBe(0);
    late.planets.hive!.owner = 'p1';
    expect(broodReserve(late, data, late.time)).toBe(0);
    expect(order(late, act('p1', 'swarm.rally', null), late.time).error).toBe('E_NOT_SWARM');
  });
  it('detaches two fast hunters with actual troops to raid an identified empty outpost', () => {
    const s = start();
    const f = s.fleets.p3_1!;
    f.location = 'hive';
    f.units = [
      { unit: 'swarm_brood_mother', count: 2 },
      { unit: 'swarm_hunter', count: 4 },
    ];
    f.landing = [{ unit: 'swarm_lander', count: 4 }];
    const p = s.planets.ridge!;
    p.owner = 'p1';
    p.kind = 'planet';
    p.buildings = [{ type: 'farm', level: 1, hp: 100 }];
    p.garrison = [];
    s.fleets = {
      [f.id]: f,
      eye: {
        id: 'eye',
        owner: 'p3',
        location: p.id,
        movement: null,
        units: [{ unit: 'swarm_relay_small', count: 1 }],
        traits: [],
      },
    };
    const ai = (world: GameState) => aiOrders(world, 'p3', 'expand', 'strong');
    const before = restore(s);
    delete before.fleets.eye;
    expect(ai(before).some((a) => a.type === 'fleet.split')).toBe(false);
    const split = ai(s).find((a) => a.type === 'fleet.split')!;
    expect(split).toBeDefined();
    const out = order(s, split, s.time);
    expect(out.error).toBeUndefined();
    const raid = Object.values(out.state.fleets).find(
      (x) => x.units.length === 1 && x.units[0]?.unit === 'swarm_hunter',
    )!;
    expect(raid.landing?.[0]?.count).toBe(1);
    expect(out.state.fleets[f.id]!.landing?.[0]?.count).toBe(3);
    const next = ai(out.state).find(
      (a) => a.type === 'fleet.move' && (a.payload as { fleetId: string }).fleetId === raid.id,
    )!;
    expect(next.payload).toMatchObject({ to: p.id });
    expect(order(out.state, next, out.state.time).error).toBeUndefined();
  });

  it('evacuates a losing carrier with embarked troops away from home, but holds over the hive', () => {
    for (const location of ['ridge', 'hive']) {
      const s = start();
      const f = s.fleets.p3_1!;
      f.location = location;
      f.orbit = 'near';
      f.units = [{ unit: 'swarm_brood_mother', count: 1 }];
      f.landing = [{ unit: 'swarm_lander', count: 2 }];
      s.fleets = {
        [f.id]: f,
        foe: {
          id: 'foe',
          owner: 'p1',
          location,
          movement: null,
          orbit: 'near',
          traits: [],
          units: [{ unit: 'heavy_cruiser', count: 10 }],
        },
      };
      const clash = order(s, engageFleet('p1', 'foe', f.id), s.time);
      expect(clash.error).toBeUndefined();
      const orders = aiOrders(clash.state, 'p3', 'expand', 'strong').filter(
        (a) => (a.payload as { fleetId?: string })?.fleetId === f.id,
      );
      if (location === 'hive') {
        expect(orders).toEqual([]);
        continue;
      }
      expect(orders.map((a) => a.type)).toEqual(['fleet.retreat', 'fleet.move']);
      let next = clash.state;
      for (const action of orders) {
        const result = order(next, action, next.time);
        expect(result.error).toBeUndefined();
        next = result.state;
      }
      expect(next.fleets[f.id]!.movement).toBeTruthy();
      expect(next.fleets[f.id]!.landing?.[0]?.count).toBe(2);
    }
  });

  it('recalls a relief fleet when the hive is being shelled', () => {
    const s = start();
    const f = s.fleets.p3_1!;
    f.location = 'ridge';
    f.units = [{ unit: 'swarm_brood_mother', count: 2 }];
    s.fleets = {
      [f.id]: f,
      intruder: {
        id: 'intruder',
        owner: 'p1',
        location: 'hive',
        movement: null,
        units: [{ unit: 'cruiser', count: 2 }],
        traits: [],
        orbit: 'near',
        bombarding: true,
      },
    };
    const response = aiOrders(s, 'p3', 'expand', 'strong').filter(
      (a) => (a.payload as { fleetId?: string })?.fleetId === f.id,
    );
    expect(response.map((a) => a.type)).toEqual(['fleet.move']);
    expect(response[0]?.payload).toMatchObject({ to: 'hive' });
    expect(order(s, response[0]!, s.time).error).toBeUndefined();
  });

  it('restores a rally with its original deadline and releases both wings on loss of contact', () => {
    const s = start();
    for (const id of ['drift', 'pirate_den']) s.planets[id]!.owner = 'p3';
    const wing = (id: string) => ({
      id,
      owner: 'p3',
      location: 'drift',
      movement: null,
      traits: [],
      units: [
        { unit: 'swarm_brood_mother', count: 1 },
        { unit: 'swarm_relay_small', count: 1 },
      ],
      landing: [{ unit: 'swarm_lander', count: 2 }],
    });
    s.fleets = {
      left: wing('left'),
      right: wing('right'),
      scout: {
        id: 'scout',
        owner: 'p3',
        movement: null,
        traits: [],
        location: 'home_a',
        units: [{ unit: 'swarm_hunter', count: 1 }],
      },
      post: {
        id: 'post',
        owner: 'p3',
        movement: null,
        traits: [],
        location: 'drift',
        units: [{ unit: 'swarm_relay', count: 1 }],
      },
    };
    const plan = act('p3', 'swarm.rally', {
      target: 'home_a',
      left: 'left',
      right: 'right',
      a: 'drift',
      b: 'pirate_den',
      scout: 'scout',
    });
    const result = order(s, plan, s.time);
    expect(result.error).toBeUndefined();
    const loaded = restore(result.state);
    expect(loaded.swarmColony!.operation?.until).toBe(12 * HOUR + s.time);
    expect(order(loaded, plan, s.time).error).toBe('E_FLEET_BUSY');
    // Once both wings have arrived, only the two actual strike ids
    // are recorded. Two ordinary moves after cancellation must not count.
    loaded.fleets.right!.location = 'pirate_den';
    const ids: string[] = [];
    const observe = (a: string, b: string) => {
      ids.push(a, b);
    };
    const issued = aiOrders(loaded, 'p3', 'expand', 'strong', observe);
    expect(ids).toHaveLength(2);
    let joined = loaded;
    for (const command of issued.filter((a) => ids.includes(a.id))) {
      expect(command.type).toBe('fleet.move');
      expect(command.payload).toMatchObject({ to: 'home_a' });
      const move = order(joined, command, joined.time);
      expect(move.error).toBeUndefined();
      joined = move.state;
    }
    ids.length = 0;
    delete loaded.fleets.post;
    const cancel = aiOrders(loaded, 'p3', 'expand', 'strong', observe).find(
      (a) => a.type === 'swarm.rally',
    )!;
    expect(ids).toEqual([]);
    expect(cancel.payload).toBeNull();
    const freed = order(loaded, cancel, s.time);
    expect(freed.error).toBeUndefined();
    expect(freed.state.swarmColony?.operation).toBeUndefined();
  });
});
