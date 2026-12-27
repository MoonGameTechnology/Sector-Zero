import { afterEach, describe, expect, it } from 'vitest';
import { assaultFleet, fleetModuleOrder, mergeFleet, splitFleet } from './actions';
import { freshSectorZeroProgress, prepareSectorZeroRun } from './sectorZeroProgress';
import { pveModeId, pveState } from '../packages/client/src/gameData';
import type { GameState } from '../packages/shared-core/src/index';
import { data } from '../prototype/src/gameData';
import { advance, order, setMatchMode, setMatchPveBoss } from '../prototype/src/protoKernel';

const H = 3_600_000;
const ship = 'sector-zero:flagship';
const restore = (state: GameState): GameState => JSON.parse(JSON.stringify(state));
function start(module?: string) {
  setMatchMode(pveModeId(1));
  setMatchPveBoss(true);
  const p = freshSectorZeroProgress(data, 'swarm-test');
  if (module) {
    p.heroes[p.selectedHero]!.ship = [module];
    p.modules.push(module);
    p.moduleRarity[module] = 'legendary';
    p.stars[module] = 2;
  }
  return advance(prepareSectorZeroRun(pveState(data, 1, 'strong'), p, data), 1).state;
}
// Stage an undefended world and resolve the Swarm's attack via the normal orders.
function swarmAssault(s: GameState, world: string) {
  s.planets[world]!.garrison = [];
  for (const f of Object.values(s.fleets)) {
    if (f.location === world) delete s.fleets[f.id];
  }
  s.fleets.invasion = {
    id: 'invasion',
    owner: 'swarm',
    traits: [],
    location: world,
    orbit: 'near',
    movement: null,
    units: [{ unit: 'swarm_brood_mother', count: 1 }],
    landing: [{ unit: 'swarm_lander', count: 2 }],
  };
  const a = order(s, assaultFleet('swarm', 'invasion'), s.time);
  expect(a.error).toBeUndefined();
  const end = advance(a.state, a.state.fleets.invasion!.assaultLanding?.doneAt ?? s.time).state;
  expect(end.planets[world]!.owner).toBe('swarm');
  return end;
}
afterEach(() => {
  setMatchMode(undefined);
  setMatchPveBoss(false);
});

describe('campaign brood sites', () => {
  it('loses the paid brood on occupation even if the Swarm recaptures before release', () => {
    const s = advance(start(), 20 * H).state;
    expect(s.swarmColony!.brood).toMatchObject({ wave: 4, site: 'biopit' });
    s.planets.biopit!.garrison = [];
    for (const f of Object.values(s.fleets)) {
      if (f.owner !== 'p1' && f.location === 'biopit') delete s.fleets[f.id];
    }
    const f = s.fleets[ship]!;
    f.location = 'biopit';
    f.orbit = 'near';
    f.landing = [{ unit: 'infantry', count: 1 }];
    const a = order(s, assaultFleet('p1', ship), s.time);
    expect(a.error).toBeUndefined();
    const taken = advance(a.state, a.state.fleets[ship]!.assaultLanding?.doneAt ?? s.time).state;
    expect(taken.planets.biopit!.owner).toBe('p1');
    expect(taken.swarmColony!.brood).toBeUndefined();
    const recaptured = swarmAssault(restore(taken), 'biopit');
    expect(recaptured.time).toBeLessThan(24 * H);
    const end = advance(restore(recaptured), 24 * H).state;
    expect(end.fleets['pve:wave:4']).toBeUndefined();
    expect(end.pve!.nextWaveAt).toBe(30 * H);
  });
  it('does not cancel the original site if a preferred nursery recovers', () => {
    const s = advance(start(), 19 * H).state;
    s.planets.biopit!.owner = 'p1';
    const paid = advance(s, 20 * H).state;
    expect(paid.swarmColony!.brood).toMatchObject({ site: 'nest', groups: 3 });
    paid.planets.biopit!.owner = 'swarm';
    const end = advance(restore(paid), 24 * H).state;
    expect(end.fleets['pve:wave:4']?.landing?.[0]?.count).toBe(6);
    expect(end.fleets['pve:wave:4']?.movement?.from ?? end.fleets['pve:wave:4']?.location).toBe(
      'nest',
    );
  });
  it('caps the existing brood on loss of its local data center', () => {
    const s = advance(start(), 20 * H).state;
    s.planets.biopit!.buildings.find((b) => b.type === 'swarm_datacenter')!.hp = 0;
    const end = advance(restore(s), 24 * H).state;
    expect(end.fleets['pve:wave:4']?.landing?.[0]?.count).toBe(4);
  });
});

describe('campaign module orders on fleet merge', () => {
  it.each(['cloak_field', 'repair_tender'])(
    'keeps %s when the flagship joins an escort',
    (module) => {
      const s = start(module);
      const f = s.fleets[ship]!;
      s.fleets.escort = {
        id: 'escort',
        owner: 'p1',
        units: [{ unit: 'cruiser', count: 1 }],
        traits: [],
        location: f.location,
        orbit: 'near',
        movement: null,
      };
      const target = module === 'repair_tender' ? f.units[0]!.unit : '';
      const action = fleetModuleOrder('p1', ship, module, target);
      const issued = order(s, action, s.time);
      expect(issued.error).toBeUndefined();
      const merged = order(issued.state, mergeFleet('p1', ship, 'escort'), s.time);
      expect(merged.error).toBeUndefined();
      const end = restore(merged.state);
      expect(end.heroes!['sector-zero:hero']!.fleetId).toBe('escort');
      if (module === 'repair_tender') {
        expect(end.fleets.escort!.repairFocus).toBe(target);
      } else {
        expect(end.fleets.escort!.silentUntil).toBe(issued.state.fleets[ship]!.silentUntil);
        const attack = assaultFleet('p1', 'escort');
        expect(order(end, attack, end.time).error).toBe('E_FLEET_BUSY');
        expect(order(end, attack, end.time + H).error).toBe('E_OWN_PLANET');
      }
    },
  );
});

it('keeps shell priority with the actual siege ships through a merge and split', () => {
  const s = start();
  s.fleets.siege = {
    id: 'siege',
    owner: 'p1',
    traits: [],
    location: s.fleets[ship]!.location,
    orbit: 'near',
    movement: null,
    units: [
      {
        unit: 'cruiser',
        count: 1,
        modules: ['siege_platform'],
        moduleRarity: { siege_platform: 'legendary' },
      },
    ],
  };
  const action = fleetModuleOrder('p1', 'siege', 'siege_platform', 'shipyard');
  const ordered = order(s, action, s.time);
  expect(ordered.error).toBeUndefined();
  const combined = order(ordered.state, mergeFleet('p1', 'siege', ship), s.time);
  expect(combined.error).toBeUndefined();
  expect(combined.state.fleets[ship]!.shellPriority).toBe('shipyard');
  const split = order(
    combined.state,
    splitFleet('p1', ship, [{ unit: 'cruiser', count: 1 }]),
    s.time,
  );
  expect(split.error).toBeUndefined();
  const siege = Object.values(split.state.fleets).find((f) =>
    f.units.some((u) => u.modules?.includes('siege_platform')),
  );
  expect(siege!.shellPriority).toBe('shipyard');
  expect(split.state.fleets[ship]!.shellPriority).toBeUndefined();
});

it('reports the final territory lost when a fortress berth survives', () => {
  const s = start();
  const home = s.planets.landing!;
  for (const p of Object.values(s.planets)) {
    if (p.owner === 'p1' && p.id !== home.id) p.owner = null;
  }
  s.planets.berth = { ...home, id: 'berth', stationHost: home.id, buildings: [] };
  const end = swarmAssault(s, home.id);
  expect(end.match.reason).toBe('pve-failed');
  expect(end.expedition?.lostWorld).toBe(home.id);
  expect(end.expedition?.lostAt).toBe(end.time);
});
