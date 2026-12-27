import { afterEach, describe, expect, it } from 'vitest';
import { swarmWarnings } from '../../decisions/swarmWarnings';
import { assaultFleet, engageFleet } from '../../decisions/actions';
import { pveModeId, pveState } from '../../packages/client/src/gameData';
import type { Fleet, GameState } from '../../packages/shared-core/src/index';
import { setStance } from '../../packages/shared-core/src/state/diplomacy';
import { isVisibleTo } from '../../packages/shared-core/src/state/visibility';
import { data } from './gameData';
import { advance, order, setMatchMode } from './protoKernel';
import { warningHtml } from './swarmWarnings';
import { t } from '../../localization/runtime';

function world() {
  setMatchMode(pveModeId(1));
  const s = advance(pveState(data, 1, 'strong'), 1).state;
  s.fleets = {};
  return s;
}
afterEach(() => setMatchMode(undefined));

function wing(id: string, from: string, arrivesAt: number, modules: string[] = []): Fleet {
  return {
    id,
    owner: 'swarm',
    location: null,
    movement: { from, to: 'landing', departedAt: 0, arrivesAt },
    units: [{ unit: 'swarm_brood_mother', count: 1, modules }],
    traits: [],
  };
}
const scan = (s: GameState, visible = Object.keys(s.fleets)) =>
  swarmWarnings(
    s,
    'p1',
    data,
    (f) => visible.includes(f.id),
    () => true,
  );

describe('observed Swarm maneuvers', () => {
  it('distinguishes a converging pair from two fleets on one route and withdraws lost contacts', () => {
    const s = world();
    s.fleets.left = wing('left', 'dust_reach', 12);
    s.fleets.right = wing('right', 'nest', 9, ['swarm_spine']);
    const pair = scan(s);
    expect(pair).toEqual([{ kind: 'converging', node: 'landing', at: 9, spines: true }]);
    const html = warningHtml(pair, () => '<Landing>');
    expect(html).toContain('data-jump="landing"');
    expect(html).toContain('&lt;Landing&gt;');
    expect(html).toContain('data-at="9"');
    expect(html).toContain(t('swarm.signal.spines.tip'));
    expect(scan(s, ['left'])).toEqual([
      { kind: 'incoming', node: 'landing', at: 12, spines: false },
    ]);
    expect(scan(s, [])).toEqual([]);
    s.fleets.right.movement!.from = 'dust_reach';
    expect(scan(s)[0]?.kind).toBe('incoming');
  });
  it('ignores radar-only fleets, hidden plans, stale legs, stops on a lane and non-combat relays', () => {
    const s = world();
    const f = (s.fleets.left = wing('left', 'dust_reach', 12));
    const hidden = (s.fleets.right = wing('right', 'nest', 5));
    const fail = () => {
      throw new Error('consulted private intent');
    };
    for (const key of ['destination', 'path', 'parkT'])
      Object.defineProperty(f.movement!, key, { get: fail });
    for (const key of ['swarmColony', 'swarmMemory', 'scheduled'])
      Object.defineProperty(s, key, { get: fail });
    for (const key of ['movement', 'units']) Object.defineProperty(hidden, key, { get: fail });
    Object.defineProperty(f, 'landing', { get: fail });
    expect(scan(s, ['left'])[0]?.kind).toBe('incoming');
    f.movement!.endT = 0.6;
    expect(scan(s, ['left'])).toEqual([]);
    f.movement!.endT = 1;
    f.movement!.arrivesAt = s.time;
    expect(scan(s, ['left'])).toEqual([]);
    f.movement!.arrivesAt = s.time + 1;
    f.units = [{ unit: 'swarm_relay', count: 1 }];
    expect(scan(s, ['left'])).toEqual([]);
  });
  it('marks a visible Mother on a neighboring world without guessing its future target', () => {
    const s = world();
    const f = (s.fleets.mother = wing('mother', 'nest', 12));
    f.location = s.planets.landing!.links![0]!;
    s.planets[f.location]!.owner = 'swarm';
    f.movement = null;
    expect(scan(s)).toEqual([{ kind: 'border', node: f.location, spines: false }]);
    expect(
      swarmWarnings(
        s,
        'p1',
        data,
        () => true,
        () => false,
      ),
    ).toEqual([]);
    f.battleId = 'occupied';
    expect(scan(s)).toEqual([]);
  });
  it('uses the real fog and active bombardment gates and stops warning when combat interrupts', () => {
    const s = world();
    const f = (s.fleets.mother = wing('mother', 'nest', 12, ['swarm_borer']));
    f.location = 'landing';
    f.movement = null;
    f.orbit = 'near';
    f.bombarding = true;
    const visible = () =>
      swarmWarnings(
        s,
        'p1',
        data,
        (other) => isVisibleTo(s, 'p1', { fleetId: other.id }, data),
        (id) => isVisibleTo(s, 'p1', { planetId: id }, data),
      );
    expect(visible()).toEqual([{ kind: 'shelling', node: 'landing', spines: false }]);
    f.battleId = 'defense';
    expect(visible()).toEqual([]);
    f.battleId = null;
    f.bombarding = false;
    f.units[0]!.modules = ['swarm_spine'];
    expect(visible()[0]?.kind).toBe('spines');
    f.location = 'nest';
    expect(visible()).toEqual([]);
  });
  it('distinguishes a live landing window from the earlier ETA of another group', () => {
    const s = world();
    const f = (s.fleets.mother = wing('mother', 'nest', 12));
    f.location = 'landing';
    f.movement = null;
    f.assaultLanding = { planetId: 'landing', startAt: 0, doneAt: 22, troops: { swarm_lander: 1 } };
    s.fleets.left = wing('left', 'dust_reach', 12);
    const warning = [{ kind: 'landing', node: 'landing', at: 22, spines: false }];
    expect(scan(s)).toEqual(warning);
    s.fleets = { left: s.fleets.left, mother: f };
    expect(scan(s)).toEqual(warning);
    s.time = 22;
    expect(scan(s)).toEqual([]);
  });

  it('the recommended orbital engagement interrupts a real landing after a save and reload', () => {
    const s = world();
    s.expedition = {};
    s.sortie = { kind: 'intercept', status: 'open', rule: 'standard' };
    s.planets.landing!.garrison = [{ unit: 'infantry', count: 1 }];
    s.fleets.mother = {
      ...wing('mother', 'nest', 12),
      movement: null,
      location: 'landing',
      orbit: 'near',
      landing: [{ unit: 'swarm_lander', count: 1 }],
    };
    const assault = order(s, assaultFleet('swarm', 'mother'), s.time);
    expect(assault.error).toBeUndefined();
    const restored: GameState = JSON.parse(JSON.stringify(assault.state));
    const deadline = restored.fleets.mother!.assaultLanding!.doneAt;
    expect(scan(restored)).toEqual([
      { kind: 'landing', node: 'landing', at: deadline, spines: false },
    ]);
    // The defender has just reached orbit. Issue the actual player's order.
    restored.fleets.defender = {
      id: 'defender',
      owner: 'p1',
      movement: null,
      location: 'landing',
      orbit: 'near',
      units: [{ unit: 'cruiser', count: 5 }],
      traits: [],
    };
    const response = order(restored, engageFleet('p1', 'defender', 'mother'), restored.time);
    expect(response.error).toBeUndefined();
    expect(scan(response.state)).toEqual([]);
    expect(response.state.sortie?.status).toBe('open');
    const end = advance(response.state, deadline).state;
    expect(end.expedition?.intercept).toBe(1);
    expect(end.sortie?.status).toBe('paid');
    expect(end.fleets.mother?.assaultLanding).toBeUndefined();
    expect(end.planets.landing!.owner).toBe('p1');
    expect(end.planets.landing!.garrison).toEqual([{ unit: 'infantry', count: 1 }]);
  });

  it('does not report peace, ended matches or another player’s province', () => {
    const s = world();
    s.fleets.left = wing('left', 'dust_reach', 12);
    s.fleets.left.movement!.to = 'nest';
    expect(scan(s)).toEqual([]);
    s.fleets.left.movement!.to = 'landing';
    setStance(s, 'p1', 'swarm', 'alliance');
    expect(scan(s)).toEqual([]);
    setStance(s, 'p1', 'swarm', 'war');
    s.match.status = 'ended';
    expect(scan(s)).toEqual([]);
  });
});
