import { afterEach, describe, expect, it } from 'vitest';
import { pveModeId, pveState } from '../../packages/client/src/gameData';
import { buildUnit, engageFleet, marketList, marketTake, swarmFormation } from '../../decisions/actions';
import { freshSectorZeroProgress, prepareSectorZeroRun } from '../../decisions/sectorZeroProgress';
import { swarmPincer } from '../../decisions/swarmPincer';
import { type GameState } from '../../packages/shared-core/src/index';
import { incubate } from '../../packages/shared-core/src/util/swarmColony';
import { data } from './gameData';
import { advance, order, setMatchMode, setMatchPveBoss } from './protoKernel';
import { aiOrders } from './ai';

const H = 3_600_000;
const restore = (state: GameState): GameState => JSON.parse(JSON.stringify(state));
function start(chapter = 1, strong = true): GameState {
  setMatchMode(pveModeId(chapter - 1));
  setMatchPveBoss(strong);
  const fresh = prepareSectorZeroRun(
    pveState(data, chapter - 1, strong ? 'strong' : 'weak'),
    freshSectorZeroProgress(data, 'swarm-test'),
    data,
  );
  return advance(fresh, 1).state;
}
afterEach(() => {
  setMatchMode(undefined);
  setMatchPveBoss(false);
});

describe('campaign Swarm', () => {
  it.each([1, 2, 3, 4, 5, 6])('uses an organic roster on both difficulties in chapter %i', (chapter) => {
    for (const strong of [true, false]) {
      const s = start(chapter, strong);
      const { owner, heart } = s.swarmColony!;
      expect(s.pve?.home).toBe(heart);
      const all = [
        ...Object.values(s.fleets).filter((f) => f.owner === owner).flatMap((f) => [...f.units, ...(f.landing ?? [])]),
        ...Object.values(s.planets).filter((p) => p.owner === owner).flatMap((p) => p.garrison),
      ];
      expect(all.length).toBeGreaterThan(0);
      for (const u of all) expect(data.units[u.unit]?.faction, u.unit).toBe('swarm');
      const actions = aiOrders(s, owner, 'expand', strong ? 'strong' : 'weak');
      for (const a of actions) {
        expect(a.type).not.toMatch(/^market\./);
        if (a.type === 'unit.build') expect(data.units[(a.payload as {unit: string}).unit]?.faction).toBe('swarm');
      }
    }
  });

  it('prevents both sides of session trading and preserves legacy campaign waves', () => {
    const s = start(4);
    for (const a of [marketList('ally', 'sell', 'metal', 1, 5), marketTake('swarm', 'lot')])
      expect(order(s, a, s.time).error).toBe('E_FORBIDDEN');
    expect(order(s, buildUnit('swarm', 'hive', 'cruiser'), s.time).error).toBe('E_NOT_BUILDABLE');
    const old = advance(pveState(data, 3), 1).state;
    expect(old.swarmColony).toBeUndefined();
    const resumed = advance(restore(old), 6 * H).state;
    expect(resumed.fleets['pve:wave:1']!.units[0]?.unit).toBe('frigate');
  });

  it('pays for the complete brood including chamber and relay and never borrows', () => {
    const s = start();
    const p = s.players.p3!;
    for (const resource of ['biomass', 'metal', 'microelectronics']) {
      const copy = restore(s);
      copy.players.p3!.resources[resource] = 0;
      const before = { ...copy.players.p3!.resources };
      incubate(copy, data, 1, true, copy.time);
      expect(copy.swarmColony?.brood).toBeUndefined();
      expect(copy.players.p3!.resources).toEqual(before);
    }
    p.resources = { biomass: 211, metal: 152, microelectronics: 36 };
    incubate(s, data, 2, true, s.time);
    expect(s.swarmColony?.brood?.groups).toBe(1);
    expect(p.resources).toEqual({ biomass: 0, metal: 0, microelectronics: 0 });
  });

  it('restores a paid batch once, rechecking network, pit, synapse and hive before release', () => {
    const s = advance(start(2), 20 * H).state;
    expect(s.swarmColony?.brood).toMatchObject({ wave: 4, groups: 4, site: 'biopit' });
    const resume = (st: GameState) => advance(st, 24 * H).state;
    const groups = (st: GameState) => resume(st).fleets['pve:wave:4']?.landing?.[0]?.count;
    expect(groups(restore(s))).toBe(8);
    expect(restore(resume(restore(s)))).toEqual(restore(resume(s)));
    const cut = restore(s);
    // The bridge is gone. Two powered relays on the nursery side remain.
    delete cut.fleets.swarm_relay_1;
    expect(groups(cut)).toBe(6);
    for (const type of ['biomass_pit', 'swarm_synapse', 'swarm_hive']) {
      const hit = restore(s);
      hit.planets.nest!.buildings.find((b) => b.type === type)!.hp = 0;
      expect(groups(hit)).toBe(type === 'swarm_hive' ? 4 : 6);
    }
    const taken = restore(s);
    taken.planets.biopit!.owner = 'p1';
    expect(groups(taken)).toBeUndefined();
    expect(resume(taken).pve?.nextWaveAt).toBe(30 * H);
  });

  it('the regular and strong colonies use the same purse but commit different force sizes', () => {
    const s = start(2);
    s.players.swarm!.resources = { biomass: 1000, metal: 1000, microelectronics: 200 };
    const regular = restore(s);
    incubate(regular, data, 4, false, regular.time);
    incubate(s, data, 4, true, s.time);
    expect(regular.swarmColony?.brood?.groups).toBe(3);
    expect(s.swarmColony?.brood?.groups).toBe(4);
    expect(regular.players.swarm!.resources.biomass! - s.players.swarm!.resources.biomass!).toBe(196);
  });

  it('does not conjure a wave or boss on captured territory when no nursery survives', () => {
    const s = start(2);
    s.planets.nest!.owner = 'p1';
    s.planets.biopit!.owner = 'p1';
    const end = advance(s, 61 * H).state;
    expect(end.pve?.waveNumber).toBe(10);
    expect(end.pve?.holdUntil).toBe(72 * H);
    expect(end.pve?.boss).toBeUndefined();
    expect(Object.keys(end.fleets).some((k) => k.startsWith('pve:wave:'))).toBe(false);
  });

  it('acts on completed heavy engagements, once per battle and only where reports arrived', () => {
    let s = start();
    const formation = swarmFormation('p3', true);
    expect(order(s, swarmFormation('p1', true), s.time).error).toBe('E_NOT_SWARM');
    expect(order(s, formation, s.time).error).toBe('E_NO_SIGNAL');
    for (let i = 0; i < 2; i++) {
      const id = 'heavy' + i;
      s.fleets[id] = { id, owner: 'p1', location: 'hive', movement: null,
        units: [{ unit: 'heavy_cruiser', count: 1 }], traits: [], orbit: 'near' };
      s.fleets.p3_1!.units = [{ unit: 'swarm_brood_mother', count: 5 }];
      const fight = order(s, engageFleet('p1', id, 'p3_1'), s.time);
      expect(fight.error).toBeUndefined();
      expect(fight.state.swarmMemory?.engagements ?? 0).toBe(i);
      s = advance(fight.state, s.time + 5 * H).state;
      expect(s.swarmMemory?.engagements).toBe(i + 1);
    }
    const isolated = restore(s);
    isolated.swarmNet!.holders = {};
    expect(order(isolated, formation, isolated.time).error).toBe('E_NO_SIGNAL');
    const choice = aiOrders(s, 'p3', 'expand', 'strong').find((a) => a.type === 'swarm.formation');
    expect(choice?.payload).toEqual({ armored: true });
    const changed = order(s, choice!, s.time).state;
    expect(changed.swarmColony?.brood?.armored).toBe(false);
    const next = advance(changed, 18 * H).state;
    expect(next.fleets['pve:wave:2']!.units.some((u) => u.unit === 'swarm_hunter')).toBe(true);
    expect(next.fleets['pve:wave:3']!.units.filter((u) => u.unit === 'swarm_brood_mother')).toHaveLength(2);
  });

  it('takes two different approaches, converges and releases the wing on a network cut', () => {
    const s = start();
    const target = s.planets.hive!;
    target.owner = 'p1';
    const left = s.planets.ridge!;
    const right = s.planets.cove!;
    left.owner = right.owner = 'p3';
    left.position = { x: target.position.x - 20, y: target.position.y };
    right.position = { x: target.position.x + 20, y: target.position.y };
    right.links!.push(left.id);
    left.links!.push(right.id);
    for (const id of ['left', 'right']) {
      s.fleets[id] = { id, owner: 'p3', location: left.id, movement: null, traits: [], orbit: 'near',
        units: [{ unit: 'swarm_brood_mother', count: 1 }, { unit: 'swarm_relay_small', count: 1 },
          { unit: 'swarm_hunter', count: 1 }], landing: [{ unit: 'swarm_lander', count: 2 }] };
    }
    const plan = () => swarmPincer(s, data, new Set());
    expect(plan().moves).toEqual([{ fleetId: 'right', to: right.id }]);
    s.fleets.right!.location = right.id;
    expect(plan().moves).toEqual(['left', 'right'].map((fleetId) => ({ fleetId, to: target.id })));
    const commands = aiOrders(s, 'p3', 'expand', 'strong').filter((a) =>
      a.type === 'fleet.move' && (a.payload as { to: string }).to === target.id);
    expect(commands.map((a) => (a.payload as { fleetId: string }).fleetId)).toEqual(expect.arrayContaining(['left', 'right']));
    s.fleets.right!.units = [{ unit: 'swarm_brood_mother', count: 1 }];
    expect(plan().held.size).toBe(0);
  });
});
