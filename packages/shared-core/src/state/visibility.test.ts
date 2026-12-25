import { describe, expect, it } from 'vitest';
import { parseGameData, type GameData } from '../data/schemas';
import { pairKey } from './diplomacy';
import {
  createInitialState,
  type Fleet,
  type GameState,
  type Hero,
  type Planet,
  type Player,
} from './gameState';
import {
  DEFAULT_SIGHT,
  engagementOf,
  flashBattles,
  fleetRadarRange,
  fleetSightBonus,
  identifiedNodes,
  isVisibleTo,
  radarSignatures,
  radarSources,
  sensorCoverage,
  sensorCoverageOf,
  sightCircles,
  sightRulesOf,
  stackRadarRange,
  visibleState,
  visibleView,
  viewCoverage,
  worldSightOf,
} from './visibility';
import type { VisibleState } from './visibility';

const data: GameData = parseGameData({
  version: '0.1.0',
  resources: ['metal'],
  units: {
    cruiser: { faction: 'x', stats: { attack: 10, defense: 8, speed: 6, hp: 40 }, signature: 4 },
    scout: { faction: 'x', stats: { attack: 2, defense: 2, speed: 9, hp: 8 }, radarRange: 350 },
    // Носитель радар-модуля: своя антенна маленькая, дальнее зрение даёт модуль.
    picket: {
      faction: 'x',
      stats: { attack: 2, defense: 2, speed: 9, hp: 8 },
      radarRange: 60,
      slots: { utility: 1 },
    },
  },
  factions: {
    // A2: a faction whose passive stretches every radar the player fields by +50%.
    farsight: { name: 'Farsight', passives: { radarRangeBonus: 0.5 } },
  },
  buildings: {
    // Radar reach is a Euclidean DISTANCE (map units), not jumps.
    radar: { name: 'Radar', radarRange: 300, upgrades: [{ radarRange: 500 }, { radarRange: 700 }] },
  },
  technologies: {
    // A2: a researched tech that stretches radar reach by +50%.
    long_scan: { name: 'Long-range scanning', effects: { radarRangeBonus: 0.5 } },
  },
  events: {},
  modules: {
    radar_module: {
      name: 'Radar Module',
      slot: 'utility',
      tag: 'horizontal',
      effects: { stats: { radarRange: 180 } },
      allowed: { units: ['picket'] },
    },
    optics: {
      name: 'Optics',
      slot: 'utility',
      tag: 'horizontal',
      effects: { stats: { sightRange: 30 } },
    },
  },
});

function player(id: string): Player {
  return { id, name: id, faction: 'x', status: 'active', resources: { metal: 99 } };
}
function planet(
  id: string,
  owner: string | null,
  links: string[],
  extra: Partial<Planet> = {},
): Planet {
  return {
    id,
    owner,
    position: { x: 0, y: 0 },
    links,
    resources: {},
    buildings: [],
    garrison: [],
    traits: [],
    ...extra,
  };
}
function fleet(id: string, owner: string, location: string, units: Array<[string, number]>): Fleet {
  return {
    id,
    owner,
    location,
    movement: null,
    units: units.map(([unit, count]) => ({ unit, count })),
    traits: [],
  };
}

/** Graph A→B→C→D→E (jumps), but radar works by physical DISTANCE (x-coords below).
 *  p1 owns A with a radar (reach 300). Identify = 1 jump (A,B). By distance from A:
 *  C(250) and E(180) are in radar reach; D(450) is not until the radar is upgraded.
 *  E is 4 jumps away yet physically close — the whole point of the new mechanic. */
function scenario(): GameState {
  const base = createInitialState({ seed: 'vis', version: { data: '0.1.0', manifest: '1' } });
  const at = (x: number): Partial<Planet> => ({ position: { x, y: 0 } });
  return {
    ...base,
    players: {
      p1: player('p1'),
      p2: {
        ...player('p2'),
        technologies: { completed: ['warp'] },
        scientist: { id: 'void_admiral', level: 3 },
      },
    },
    planets: {
      A: planet('A', 'p1', ['B'], { ...at(0), buildings: [{ type: 'radar', level: 1, hp: 10 }] }),
      B: planet('B', null, ['A', 'C'], { ...at(100), garrison: [{ unit: 'cruiser', count: 1 }] }),
      C: planet('C', 'p2', ['B', 'D'], {
        ...at(250),
        garrison: [{ unit: 'cruiser', count: 2 }],
        planetType: 'radar_world',
      }),
      D: planet('D', 'p2', ['C', 'E'], {
        ...at(450),
        garrison: [{ unit: 'cruiser', count: 5 }],
        planetType: 'hidden_world',
      }),
      E: planet('E', 'p2', ['D'], { ...at(180), garrison: [{ unit: 'cruiser', count: 1 }] }),
    },
    fleets: {
      'mine-1': fleet('mine-1', 'p1', 'A', [['cruiser', 1]]),
      'enemy-near': fleet('enemy-near', 'p2', 'B', [['cruiser', 1]]), // at B (identified)
      'enemy-radar': fleet('enemy-radar', 'p2', 'C', [['cruiser', 4]]), // at C (radar by distance) → ◆L
      'enemy-far-close': fleet('enemy-far-close', 'p2', 'E', [['cruiser', 1]]), // 4 jumps away, but close → ◆S
      'enemy-hidden': fleet('enemy-hidden', 'p2', 'D', [['cruiser', 5]]), // at D (beyond L1 radar)
    },
    scheduled: [{ id: 'evt:1', at: 5, type: 'fleet.arrived', payload: {}, seq: 0 }],
  };
}

describe('finished-match map inspection', () => {
  it('reveals every node and fleet only after the server decides the match, retaining private boundaries', () => {
    const state = scenario();
    state.fleets.travelling = {
      ...fleet('travelling', 'p2', 'D', [['cruiser', 1]]), location: null,
      movement: { from: 'D', to: 'E', departedAt: 0, arrivesAt: 1000 },
    };
    const special = { ...data, units: {
      ...data.units,
      mine: { ...data.units.cruiser!, traits: ['mine'] },
      missile: { ...data.units.cruiser!, traits: ['missile'] },
    } };
    state.fleets.mine = fleet('mine', 'p2', 'D', [['mine', 1]]);
    state.fleets.missile = fleet('missile', 'p2', 'D', [['missile', 1]]);
    state.fog = { p1: {}, p2: {} };
    state.planets.D!.buildQueue = [];
    const live = visibleState(state, 'p1', special);
    expect(live.planets.D!.owner).toBeNull();
    expect(live.fleets['enemy-hidden']).toBeUndefined();
    expect(live.fleets.mine).toBeUndefined();
    expect(live.fleets.missile).toBeUndefined();
    expect(isVisibleTo(state, 'p1', { planetId: 'D' }, special)).toBe(false);
    state.match.status = 'ended';
    state.match.endedAt = state.time;
    const original = structuredClone(state);
    const view = visibleState(state, 'p1', special);
    expect(viewCoverage(state, 'p1', special).identify.size).toBe(5);
    expect(sensorCoverage(state, 'p1', special).identify.has('D')).toBe(false);
    expect(view.planets.D!.owner).toBe('p2');
    expect(view.planets.D!.garrison).toEqual(state.planets.D!.garrison);
    expect(Object.keys(view.fleets).sort()).toEqual(Object.keys(state.fleets).sort());
    expect(view.remembered).toEqual([]);
    expect(view.signatures).toEqual([]);
    expect(isVisibleTo(state, 'p1', { planetId: 'D' }, special)).toBe(true);
    expect(isVisibleTo(state, 'p1', { fleetId: 'mine' }, special)).toBe(true);
    expect(isVisibleTo(state, 'p1', { fleetId: 'absent' }, special)).toBe(false);
    expect(view.rng).toBeUndefined();
    expect(view.fog).toBeUndefined();
    expect(view.scheduleSeq).toBeUndefined();
    expect(view.players.p2!.resources).toEqual({});
    expect(view.players.p2!.technologies).toBeUndefined();
    expect(view.planets.D!.buildQueue).toBeUndefined();
    expect(view.scheduled).toEqual([]);
    expect(state).toEqual(original);
  });
});

describe('visibleState — diplomatic offers are private to the two parties', () => {
  it('keeps the viewer’s sent/received offers, strips everyone else’s negotiations', () => {
    const state = scenario();
    state.diplomacyOffers = {
      'p1>p2': 'peace', // viewer sends
      'p2>p1': 'pact', // viewer receives
      'p2>p3': 'alliance', // someone else's negotiation — must not leak
    };
    const view = visibleState(state, 'p1', data);
    expect(view.diplomacyOffers).toEqual({ 'p1>p2': 'peace', 'p2>p1': 'pact' });
    // p3 keeps only the negotiation it is a party to; the p1↔p2 talks never leak.
    const outsider = visibleState(state, 'p3', data);
    expect(outsider.diplomacyOffers).toEqual({ 'p2>p3': 'alliance' });
    expect(JSON.stringify(outsider)).not.toContain('p1>p2');
  });
});

describe('visibleState — order chains are the owner’s secret (future intent)', () => {
  it('keeps only the viewer’s own fleets’ chains, drops the key when none remain', () => {
    const state = scenario();
    state.orders = {
      'mine-1': { steps: [{ kind: 'move', to: 'B' }] }, // viewer's plan
      'enemy-near': { steps: [{ kind: 'assault' }] }, // the enemy's plan — must not leak
      ghost: { steps: [{ kind: 'assault' }] }, // a dead fleet's stale entry — nobody's
    };
    const view = visibleState(state, 'p1', data) as VisibleState & GameState;
    expect(view.orders).toEqual({ 'mine-1': { steps: [{ kind: 'move', to: 'B' }] } });
    // The enemy (p2) in turn sees only its own chain — and never the viewer's.
    const enemy = visibleState(state, 'p2', data) as VisibleState & GameState;
    expect(enemy.orders).toEqual({ 'enemy-near': { steps: [{ kind: 'assault' }] } });
    // A player with no chains gets no key at all (no empty-map blip in deltas).
    state.orders = { 'enemy-near': { steps: [{ kind: 'assault' }] } };
    expect('orders' in visibleState(state, 'p1', data)).toBe(false);
  });

  it('стоячий авто-штурм снимается тем же правилом', () => {
    const state = scenario();
    state.autoAssault = { 'mine-1': true, 'enemy-near': true };
    const view = visibleState(state, 'p1', data) as VisibleState & GameState;
    expect(view.autoAssault).toEqual({ 'mine-1': true });
  });

  it('«Держать патруль» (SHU-6.6) — тоже намерение: у чужой эскадры флаг снят, у своей цел', () => {
    const state = scenario();
    const squad = (id: string, hold: { at?: { x: number; y: number } }) => ({
      id,
      units: [{ unit: 'cruiser', count: 1 }],
      hold,
      readyAt: 5_000, // срок заправки — след недавнего вылета, тоже только свой
    });
    // B — опознанный узел (прыжок от A), и он же рядом с A: каждая сторона опознаёт базы
    // другой.
    state.planets.A = { ...state.planets.A!, hangar: [squad('sq:p1:1', { at: { x: 40, y: 0 } })] };
    state.planets.B = { ...state.planets.B!, owner: 'p2', hangar: [squad('sq:p2:1', { at: { x: 120, y: 5 } })] };
    state.fleets['mine-1'] = { ...state.fleets['mine-1']!, hangar: [squad('sq:p1:2', {})] };
    state.fleets['enemy-near'] = { ...state.fleets['enemy-near']!, hangar: [squad('sq:p2:2', {})] };
    /** Эскадры чужих баз в проекции — и те из них, что несут флаг удержания. */
    const foreign = (view: VisibleState, me: string) => {
      const all = [
        ...Object.values(view.planets).filter((pl) => pl.owner !== me).flatMap((pl) => pl.hangar ?? []),
        ...Object.values(view.fleets).filter((f) => f.owner !== me).flatMap((f) => f.hangar ?? []),
      ];
      return {
        ids: all.map((q) => q.id),
        held: all.filter((q) => q.hold !== undefined || q.readyAt !== undefined).map((q) => q.id),
      };
    };
    for (const [me, other] of [['p1', 'sq:p2:2'], ['p2', 'sq:p1:2']] as const) {
      const view = visibleState(state, me, data);
      // Опознанный чужой корабль показывает ангар — значит, проверка не пустая…
      expect(foreign(view, me).ids).toContain(other);
      // …а где хозяин снова встанет кругом — не показывает ни у мира, ни у корабля.
      expect(foreign(view, me).held).toEqual([]);
    }
    // Свои удержания — свои: панель ангара рисует по ним «держит патруль».
    const mine = visibleState(state, 'p1', data);
    expect(mine.planets.A?.hangar?.[0]?.hold).toEqual({ at: { x: 40, y: 0 } });
    expect(mine.fleets['mine-1']?.hangar?.[0]?.hold).toEqual({});
    expect(mine.planets.A?.hangar?.[0]?.readyAt).toBe(5_000);
    // Проекция не трогает сам мир: туман режет копию.
    expect(state.planets.B?.hangar?.[0]?.hold).toEqual({ at: { x: 120, y: 5 } });
  });

  it('forced-march flags (BOOST-1) are stripped by the same rule', () => {
    const state = scenario() as GameState & { forcedMarch?: Record<string, true> };
    state.forcedMarch = { 'mine-1': true, 'enemy-near': true };
    const view = visibleState(state, 'p1', data) as VisibleState & {
      forcedMarch?: Record<string, true>;
    };
    expect(view.forcedMarch).toEqual({ 'mine-1': true }); // the enemy's march is his secret
    state.forcedMarch = { 'enemy-near': true };
    expect('forcedMarch' in visibleState(state, 'p1', data)).toBe(false);
  });

  it('заряд чужого флота — намерение: не виден; свой — виден (резолюция 2026-11-17)', () => {
    const state = scenario();
    const charge = { damage: 9, until: state.time + 1000 };
    state.fleets['enemy-near'] = { ...state.fleets['enemy-near']!, overcharge: { ...charge } };
    state.fleets['mine-1'] = { ...state.fleets['mine-1']!, overcharge: { ...charge } };
    const view = visibleState(state, 'p1', data);
    // Проверка не пустая: сам флот виден, вырезан только заряд.
    expect(view.fleets['enemy-near']).toBeDefined();
    expect(view.fleets['enemy-near']?.overcharge).toBeUndefined();
    expect(view.fleets['mine-1']?.overcharge).toEqual(charge);
  });

  it('маршрут чужого флота — намерение: виден текущий участок, но не цель, прыжки и `resume`', () => {
    const state = scenario();
    const route = {
      from: 'B',
      to: 'C',
      departedAt: state.time,
      arrivesAt: state.time + 1000,
      endT: 1,
      path: ['D'],
      destination: 'D',
      parkT: 0.5,
    };
    // enemy-near только что ушёл с опознанного B — он виден, а значит, проверка не пустая.
    state.fleets['enemy-near'] = {
      ...state.fleets['enemy-near']!,
      location: null,
      movement: { ...route },
      resume: { to: 'E' },
      mergeInto: 'enemy-far',
    };
    state.fleets['mine-1'] = {
      ...state.fleets['mine-1']!,
      location: null,
      movement: { ...route, from: 'A', to: 'B' },
      resume: { to: 'E' },
    };
    const view = visibleState(state, 'p1', data);
    expect(view.fleets['enemy-near']?.movement).toEqual({
      from: 'B',
      to: 'C',
      departedAt: state.time,
      arrivesAt: state.time + 1000,
      endT: 1,
    });
    expect(view.fleets['enemy-near']?.resume).toBeUndefined();
    expect(view.fleets['enemy-near']?.mergeInto).toBeUndefined();
    // Свой маршрут — свой: панель флота считает по нему ETA до конечной цели.
    expect(view.fleets['mine-1']?.movement).toEqual({ ...route, from: 'A', to: 'B' });
    expect(view.fleets['mine-1']?.resume).toEqual({ to: 'E' });
    // Союз делит зрение, а не планы: союзник видит флот, но не его маршрут (как и цепочки).
    state.diplomacy = { [pairKey('p1', 'p2')]: 'alliance' };
    const ally = visibleState(state, 'p1', data).fleets['enemy-near'];
    expect(ally?.movement?.destination).toBeUndefined();
    expect(ally?.movement?.path).toBeUndefined();
    // Проекция не трогает сам мир.
    expect(state.fleets['enemy-near']?.movement?.destination).toBe('D');
  });

  it('счётчик вылетов (`sortie`) чужого порта и носителя снят: по нему читался бы скрытый удар', () => {
    const state = scenario();
    const sortie = { fuel: 1, rearming: 2 };
    state.planets.A = { ...state.planets.A!, sortie: { ...sortie } };
    state.planets.B = { ...state.planets.B!, owner: 'p2', sortie: { ...sortie } }; // опознан
    state.planets.D = { ...state.planets.D!, sortie: { ...sortie } }; // за туманом
    state.fleets['mine-1'] = { ...state.fleets['mine-1']!, sortie: { ...sortie } };
    state.fleets['enemy-near'] = { ...state.fleets['enemy-near']!, sortie: { ...sortie } };
    const view = visibleState(state, 'p1', data);
    expect(view.planets.B?.sortie).toBeUndefined();
    expect(view.planets.D?.sortie).toBeUndefined();
    expect(view.fleets['enemy-near']).toBeDefined();
    expect(view.fleets['enemy-near']?.sortie).toBeUndefined();
    // Свои счётчики — свои: панель ангара рисует по ним топливо и перезарядку.
    expect(view.planets.A?.sortie).toEqual(sortie);
    expect(view.fleets['mine-1']?.sortie).toEqual(sortie);
  });
});

describe('visibleView (one coverage pass for the broadcast path)', () => {
  it('returns the same projection and identify set as the two separate calls', () => {
    const state = scenario();
    const { view, identified } = visibleView(state, 'p1', data);
    expect(view).toEqual(visibleState(state, 'p1', data));
    expect([...identified].sort()).toEqual([...identifiedNodes(state, 'p1', data)].sort());
  });
});

describe('visibleState (fog of war as a security boundary)', () => {
  it('shows Annihilation only on identified worlds or in an identified snapshot', () => {
    const state = scenario();
    for (const id of ['B', 'C', 'D']) Object.assign(state.planets[id]!, { kind: 'dead_world', annihilated: true });
    const first = visibleState(state, 'p1', data);
    expect(first.planets.B?.annihilated).toBe(true);
    expect(first.planets.C?.annihilated).toBeUndefined();
    expect(first.planets.D?.annihilated).toBeUndefined();
    const seen = { owner: null, buildings: [], garrison: [], at: 1 };
    state.fog = { p1: {
      C: { ...seen, kind: 'planet' },
      D: { ...seen, kind: 'dead_world', annihilated: true },
    } };
    const again = visibleState(state, 'p1', data);
    expect(again.planets.C?.annihilated).toBeUndefined();
    expect(again.planets.D?.annihilated).toBe(true);
  });

  it('keeps own and identified objects, hides the rest', () => {
    const view = visibleState(scenario(), 'p1', data);
    // identified fleets: own + the enemy sitting at the identified neutral world.
    expect(Object.keys(view.fleets).sort()).toEqual(['enemy-near', 'mine-1']);
    // identified planet contents stay; radar-only (C) and unseen (D) are stripped.
    expect(view.planets.B?.garrison).toHaveLength(1);
    expect(view.planets.C?.owner).toBeNull();
    expect(view.planets.C?.garrison).toEqual([]);
    expect(view.planets.D?.owner).toBeNull();
    expect(view.planets.D?.planetType).toBeUndefined();
    // topology (the node + its links) is preserved so the map stays navigable.
    expect(view.planets.D?.links).toEqual(['C', 'E']);
  });

  it('reports radar-only enemy fleets as coarse signatures, not the fleets', () => {
    const view = visibleState(scenario(), 'p1', data);
    expect(view.fleets['enemy-radar']).toBeUndefined();
    expect(view.fleets['enemy-far-close']).toBeUndefined();
    // Within radar distance 300 from A: C (4 cruisers ×4 = 16 → L) and E (1 → S).
    // Sorted by location; D (450) is beyond reach, so no contact there.
    expect(view.signatures).toEqual([
      { location: 'C', size: 'L' },
      { location: 'E', size: 'S' },
    ]);
  });

  it('radar reaches by physical distance, ignoring jump topology', () => {
    // E is 4 jumps from A (A→B→C→D→E) yet only 180 units away in space — the
    // signal reaches it even though no fleet could jump there directly.
    const view = visibleState(scenario(), 'p1', data);
    expect(view.signatures.some((s) => s.location === 'E')).toBe(true);
    expect(view.fleets['enemy-far-close']).toBeUndefined(); // detected, not identified
  });

  it('a higher-level radar array detects farther (level-scaled reach)', () => {
    const state = scenario();
    // Level 1 (reach 300): D is 450 units away → outside radar, no contact.
    expect(visibleState(state, 'p1', data).signatures.some((s) => s.location === 'D')).toBe(false);
    // Upgrade A's radar to level 2 (reach 500) → D (450) comes into radar as a
    // signature, while the fleet there is still not identified.
    state.planets.A!.buildings = [{ type: 'radar', level: 2, hp: 26 }];
    const view = visibleState(state, 'p1', data);
    expect(view.fleets['enemy-hidden']).toBeUndefined();
    expect(view.signatures.some((s) => s.location === 'D')).toBe(true);
  });

  it('strips other players private data but keeps identity', () => {
    const state = scenario();
    // A rival on autopilot with a decision journal: both read as «спит — можно
    // бить» intel and must never cross the fog (ST-2.4).
    state.players.p2!.steward = { posture: 'defend', until: state.time + 1 };
    state.players.p2!.stewardLog = [{ at: 0, kind: 'evac', node: 'A' }];
    state.players.p2!.stewardHoldPoints = ['A'];
    state.players.p2!.scientists = [{ id: 'void_admiral', level: 3 }];
    state.players.p1!.steward = { posture: 'defend', until: state.time + 1 };
    state.players.p1!.stewardHoldPoints = ['B'];
    state.players.p1!.scientists = [{ id: 'ground_marshal', level: 2 }];
    state.capital = { p1: 'B', p2: 'A' };
    state.rallyPoints = { p1: { A: 'B' }, p2: { C: 'A' } };
    const view = visibleState(state, 'p1', data);
    expect(view.players.p1?.resources).toEqual({ metal: 99 }); // own treasury intact
    expect(view.players.p2?.resources).toEqual({}); // enemy treasury hidden
    expect(view.players.p2?.technologies).toBeUndefined();
    expect(view.players.p2?.scientist).toBeUndefined(); // enemy research leader hidden
    expect(view.players.p2?.scientists).toBeUndefined(); // enemy council hidden (same intel)
    expect(view.players.p1?.scientists).toEqual([{ id: 'ground_marshal', level: 2 }]); // own council stays
    expect(view.capital).toEqual({ p1: 'B' }); // rival capital = hero-respawn anchor, hidden
    expect(view.rallyPoints).toEqual({ p1: { A: 'B' } }); // rival rally point = where reinforcements go
    expect(view.players.p2?.steward).toBeUndefined(); // enemy autopilot status hidden
    expect(view.players.p2?.stewardLog).toBeUndefined(); // enemy SITREP hidden
    expect(view.players.p2?.stewardHoldPoints).toBeUndefined(); // enemy anchors hidden
    expect(view.players.p1?.steward).toBeDefined(); // own delegation stays visible
    expect(view.players.p1?.stewardHoldPoints).toEqual(['B']); // own anchors stay visible
    expect(view.players.p2?.name).toBe('p2'); // identity kept (scoreboard)
  });

  it('fogs the scoreboard: viewer keeps only their own score line, enemy totals hidden', () => {
    const state = scenario();
    state.match.scores = {
      p1: { controlledPlanets: 1, fleets: 1, units: 1, total: 60 },
      p2: { controlledPlanets: 4, fleets: 3, units: 9, total: 240 }, // fogged intel
    };
    const view = visibleState(state, 'p1', data);
    expect(view.match.scores.p1).toEqual({ controlledPlanets: 1, fleets: 1, units: 1, total: 60 });
    expect(view.match.scores.p2).toBeUndefined(); // enemy's planet/fleet/unit tally not leaked
    // status/winner stay public; the source state is untouched (purity)
    expect(view.match.status).toBe('ongoing');
    expect(state.match.scores.p2?.total).toBe(240);
  });

  it('fogs battle points (BAL-16): an enemy line would reveal a battle behind the fog', () => {
    const state = scenario();
    state.match.battlePoints = { p1: 16, p2: 40 };
    expect(visibleState(state, 'p1', data).match.battlePoints).toEqual({ p1: 16 });
    state.match.battlePoints = { p2: 40 };
    expect(visibleState(state, 'p1', data).match.battlePoints).toBeUndefined();
    expect(state.match.battlePoints).toEqual({ p2: 40 }); // source untouched (purity)
  });

  it('keeps the viewer own pending schedule, drops enemy timers (no future-intent leak)', () => {
    const state = scenario();
    // own construction (A is p1's) survives; an enemy build (C is p2's) and an
    // owner-less event are stripped — so a player sees their own build queue, not the foe's.
    state.scheduled = [
      {
        id: 'own',
        at: 10,
        type: 'construction.complete',
        payload: { planetId: 'A', building: 'mine' },
        seq: 0,
      },
      {
        id: 'enemy',
        at: 20,
        type: 'construction.complete',
        payload: { planetId: 'C', building: 'mine' },
        seq: 1,
      },
      { id: 'none', at: 5, type: 'fleet.arrived', payload: {}, seq: 2 },
    ];
    expect(visibleState(state, 'p1', data).scheduled.map((e) => e.id)).toEqual(['own']);
  });

  it('keeps owner-tagged and own-fleet-tagged timers, drops the foe’s (all four branches)', () => {
    const state = scenario();
    // `scheduledOwnedBy` has four ownership reads: planetId, playerId (covered by
    // the neighbouring tests), plus the `owner` tag and the fleet-ownership lookup
    // — both security-relevant (a regression leaks enemy timers). Pin the last two.
    state.scheduled = [
      { id: 'own-owner', at: 10, type: 'x.tick', payload: { owner: 'p1' }, seq: 0 },
      { id: 'foe-owner', at: 11, type: 'x.tick', payload: { owner: 'p2' }, seq: 1 },
      { id: 'own-fleet', at: 12, type: 'fleet.arrival', payload: { fleetId: 'mine-1' }, seq: 2 },
      {
        id: 'foe-fleet',
        at: 13,
        type: 'fleet.arrival',
        payload: { fleetId: 'enemy-near' },
        seq: 3,
      },
    ];
    expect(visibleState(state, 'p1', data).scheduled.map((e) => e.id)).toEqual([
      'own-owner',
      'own-fleet',
    ]);
  });

  it('keeps the viewer own playerId-tagged timers (e.g. research), drops the foe’s', () => {
    const state = scenario();
    // `technology.complete` is tagged by playerId, not owner/planetId/fleetId — the
    // viewer must still see their OWN research ETA, and never the enemy's.
    state.scheduled = [
      {
        id: 'my-research',
        at: 30,
        type: 'technology.complete',
        payload: { playerId: 'p1', technology: 't' },
        seq: 0,
      },
      {
        id: 'foe-research',
        at: 40,
        type: 'technology.complete',
        payload: { playerId: 'p2', technology: 't' },
        seq: 1,
      },
    ];
    expect(visibleState(state, 'p1', data).scheduled.map((e) => e.id)).toEqual(['my-research']);
  });

  it('захваченный посреди стройки мир не отдаёт новому хозяину заказ прежнего', () => {
    const state = scenario();
    // A теперь у p1, но стройку заказал p2 до захвата: событие несёт `playerId: 'p2'`.
    state.scheduled = [
      {
        id: 'prior-build',
        at: 50,
        type: 'construction.complete',
        payload: { planetId: 'A', playerId: 'p2', kind: 'unit', unit: 'cruiser', count: 3 },
        seq: 0,
      },
      {
        id: 'my-build',
        at: 60,
        type: 'construction.complete',
        payload: { planetId: 'A', playerId: 'p1', kind: 'unit', unit: 'cruiser', count: 1 },
        seq: 1,
      },
    ];
    expect(visibleState(state, 'p1', data).scheduled.map((e) => e.id)).toEqual(['my-build']);
  });

  it('serialized view never contains hidden data (the real anti-leak test)', () => {
    const json = JSON.stringify(visibleState(scenario(), 'p1', data));
    expect(json).not.toContain('enemy-hidden'); // unseen fleet id
    expect(json).not.toContain('hidden_world'); // unseen planet content
  });

  it('is pure — the input state is untouched', () => {
    const state = scenario();
    visibleState(state, 'p1', data);
    expect(state.fleets['enemy-hidden']).toBeDefined();
    expect(state.planets.D?.planetType).toBe('hidden_world');
    expect(state.scheduled).toHaveLength(1);
    expect(state.players.p2?.resources).toEqual({ metal: 99 });
  });

  it('the enemy sees their own side (symmetry, graceful)', () => {
    const view = visibleState(scenario(), 'p2', data);
    expect(view.planets.C?.owner).toBe('p2');
    expect(view.planets.D?.owner).toBe('p2');
    expect(view.players.p2?.resources).toEqual({ metal: 99 });
  });

  // A→Y are one jump apart and physically close (50 units). p1 owns no world here;
  // its only sight is the lone fleet at X. A radarless ship is a blind kitten.
  function loneFleet(units: Array<[string, number]>): GameState {
    const base = createInitialState({ seed: 'blind', version: { data: '0.1.0', manifest: '1' } });
    return {
      ...base,
      players: { p1: player('p1'), p2: player('p2') },
      planets: {
        X: planet('X', null, ['Y'], {
          position: { x: 0, y: 0 },
          garrison: [{ unit: 'cruiser', count: 1 }],
        }),
        Y: planet('Y', 'p2', ['X'], {
          position: { x: 50, y: 0 },
          garrison: [{ unit: 'cruiser', count: 3 }],
          planetType: 'secret_world',
        }),
      },
      fleets: { lone: fleet('lone', 'p1', 'X', units) },
    };
  }

  it('a radarless fleet sees only the node it occupies (near-blind ships)', () => {
    const view = visibleState(loneFleet([['cruiser', 1]]), 'p1', data);
    expect(view.planets.X?.garrison).toHaveLength(1); // own node identified
    expect(view.planets.Y?.owner).toBeNull(); // the 1-jump neighbour is NOT revealed
    expect(view.planets.Y?.garrison).toEqual([]);
    expect(JSON.stringify(view)).not.toContain('secret_world'); // anti-leak
  });

  it('a radar-equipped fleet restores sight by distance (radar module)', () => {
    // The same fleet carrying a scout (radarRange 350): Y at 50 units is well within
    // the inner identify half (175) → fully revealed. Sight comes from the module.
    const view = visibleState(
      loneFleet([
        ['cruiser', 1],
        ['scout', 1],
      ]),
      'p1',
      data,
    );
    expect(view.planets.Y?.owner).toBe('p2');
    expect(view.planets.Y?.garrison).toHaveLength(1);
  });

  it('a viewer party to NO offers gets no diplomacyOffers key at all (no first-offer leak)', () => {
    const state = scenario();
    state.players.p3 = player('p3');
    state.diplomacyOffers = { 'p2>p3': 'alliance' };
    const view = visibleState(state, 'p1', data);
    // not an empty {} — the key is gone, so a third party's delta stays silent
    expect('diplomacyOffers' in view).toBe(false);
  });
});

describe('visibleState — province kind is fog-gated (no appearance leak)', () => {
  // p1 sees only its lone fleet at X; the distant enemy node E (kind void_station) is
  // unseen. Its TRUE kind must not leak — else a client would render its real
  // appearance through the fog.
  function state(fog?: GameState['fog']): GameState {
    const base = createInitialState({ seed: 'fogkind', version: { data: '0.1.0', manifest: '1' } });
    const s: GameState = {
      ...base,
      players: { p1: player('p1'), p2: player('p2') },
      planets: {
        X: planet('X', null, [], { position: { x: 0, y: 0 }, kind: 'empty' }),
        E: planet('E', 'p2', [], { position: { x: 9000, y: 0 }, kind: 'void_station' }),
      },
      fleets: { lone: fleet('lone', 'p1', 'X', [['cruiser', 1]]) },
    };
    if (fog) s.fog = fog;
    return s;
  }

  it('an unseen node never ships its true kind', () => {
    const view = visibleState(state(), 'p1', data);
    expect(view.planets.E?.kind).toBeUndefined();
    expect(JSON.stringify(view)).not.toContain('void_station');
  });

  it('a remembered node shows its snapshotted kind, not the live one', () => {
    // p1 remembers E as plain `empty` (older snapshot); it has since become void_station.
    const view = visibleState(
      state({ p1: { E: { owner: null, garrison: [], buildings: [], kind: 'empty', at: 0 } } }),
      'p1',
      data,
    );
    expect(view.planets.E?.kind).toBe('empty'); // remembered, not the live void_station
    expect(view.remembered).toContain('E');
  });
});

describe('visibleState — память конверсии крепости наружу не идёт (FORT-5.13)', () => {
  // `priorKind` хранит, чем узел был ДО того, как стал крепостью, — служебное поле ядра,
  // которое гибель крепости читает, чтобы вернуть узлу прежний вид. Наружу оно не идёт
  // никому: САМО ЕГО НАЛИЧИЕ выдаёт стоящую крепость, а значение — исходный вид местности
  // под ней. Неопознанный узел отдавал бы и то и другое, а запомненный — конверсию,
  // случившуюся уже после последнего наблюдения.
  function state(fog?: GameState['fog']): GameState {
    const base = createInitialState({ seed: 'prior', version: { data: '0.1.0', manifest: '1' } });
    const s: GameState = {
      ...base,
      players: { p1: player('p1'), p2: player('p2') },
      planets: {
        X: planet('X', null, [], { position: { x: 0, y: 0 }, kind: 'empty' }),
        E: planet('E', 'p2', [], {
          position: { x: 9000, y: 0 },
          kind: 'void_station',
          priorKind: 'asteroid',
        }),
      },
      fleets: { lone: fleet('lone', 'p1', 'X', [['cruiser', 1]]) },
    };
    if (fog) s.fog = fog;
    return s;
  }

  it('неопознанный узел не отдаёт ни память конверсии, ни прежний вид', () => {
    const view = visibleState(state(), 'p1', data);
    expect(view.planets.E?.priorKind).toBeUndefined();
    expect(JSON.stringify(view)).not.toContain('asteroid');
  });

  it('запомненный узел тоже не отдаёт её — снимок памяти такого поля не несёт', () => {
    const view = visibleState(
      state({ p1: { E: { owner: null, garrison: [], buildings: [], kind: 'empty', at: 0 } } }),
      'p1',
      data,
    );
    expect(view.planets.E?.priorKind).toBeUndefined();
    expect(view.remembered).toContain('E');
  });

  it('и у СВОЕГО узла тоже: поле внутреннее, клиенту в нём нужды нет', () => {
    // Контроль к двум тестам выше: правило не «прячем от чужих», а «не публикуем вовсе»,
    // как `fog` и поток ГСЧ. Иначе у поля осталась бы дверь, через которую оно однажды
    // уедет в проекцию вместе с новым способом смотреть на узел.
    const view = visibleState(state(), 'p2', data);
    expect(view.planets.E?.priorKind).toBeUndefined();
    expect(view.planets.E?.kind, 'свой узел обязан остаться видимым целиком').toBe('void_station');
  });
});

describe('radar tracks the moving ship, not its destination', () => {
  const at = (x: number): Partial<Planet> => ({ position: { x, y: 0 } });

  it('a moving fleet projects radar from its current position', () => {
    const base = createInitialState({
      seed: 'radar-move',
      version: { data: '0.1.0', manifest: '1' },
    });
    const state: GameState = {
      ...base,
      time: 100, // 10% along a 0→1000 leg ⇒ the ship is at x=100
      players: { p1: player('p1'), p2: player('p2') },
      planets: {
        ST: planet('ST', 'p1', ['EN'], at(0)),
        EN: planet('EN', null, ['ST'], at(1000)),
        P1: planet('P1', null, [], at(300)), // 200 from the ship (x=100) — in radar (350)
        P2: planet('P2', null, [], at(900)), // 800 from the ship — only near the DESTINATION
      },
      fleets: {
        mover: {
          id: 'mover',
          owner: 'p1',
          location: null,
          movement: { from: 'ST', to: 'EN', departedAt: 0, arrivesAt: 1000 },
          units: [{ unit: 'scout', count: 1 }], // scout: radarRange 350
          traits: [],
        },
        'foe-near': fleet('foe-near', 'p2', 'P1', [['cruiser', 1]]),
        'foe-far': fleet('foe-far', 'p2', 'P2', [['cruiser', 1]]),
      },
    };

    const view = visibleState(state, 'p1', data);
    // Centred on the SHIP (x=100): the enemy near the start (P1) is sensed; the one
    // near the destination (P2) is not. The old bug anchored radar at `movement.to`
    // and would have reversed this.
    expect(view.signatures.some((s) => s.location === 'P1')).toBe(true);
    expect(view.signatures.some((s) => s.location === 'P2')).toBe(false);
    expect(view.fleets['foe-far']).toBeUndefined(); // out of the ship's radar → removed
  });
});

describe('ECON-2 · blackout halves the viewer’s radar reach (unpaid energy)', () => {
  const contactLocs = (state: GameState): string[] =>
    (visibleState(state, 'p1', data).signatures ?? []).map((c) => c.location);

  it('energy arrears drop the distance contacts; identity-by-jumps survives', () => {
    // Base reach 300 sees C (x=250) and E (x=180); ×0.5 = 150 sees neither.
    const lit = scenario();
    expect(contactLocs(lit)).toEqual(expect.arrayContaining(['C', 'E']));
    const dark = scenario();
    dark.players.p1!.arrears = ['energy'];
    const dimmed = contactLocs(dark);
    expect(dimmed).not.toContain('C');
    expect(dimmed).not.toContain('E');
    // The jump-based identify (A,B) is sensors-on-the-ground, not radar — intact.
    expect(visibleState(dark, 'p1', data).planets.B?.garrison).not.toEqual([]);
  });

  it('a non-energy arrears (credits) leaves the scope untouched, and the enemy’s radar is his own', () => {
    const broke = scenario();
    broke.players.p1!.arrears = ['credits'];
    expect(contactLocs(broke)).toEqual(expect.arrayContaining(['C', 'E']));
    // p2 in blackout does not dim p1's screens.
    const enemyDark = scenario();
    enemyDark.players.p2!.arrears = ['energy'];
    expect(contactLocs(enemyDark)).toEqual(expect.arrayContaining(['C', 'E']));
  });
});

describe('radar reach is stretched by tech / faction bonuses (A2)', () => {
  // In `scenario`, p1's level-1 radar at A reaches 300: D (x=450, hosting
  // `enemy-hidden`) is dark. A +50% bonus reaches 450 — D blips on radar but
  // stays outside the identify half (225), so it is a contact, not an identity.
  it('a completed technology with radarRangeBonus extends a world radar', () => {
    const state = scenario();
    state.players.p1!.technologies = { completed: ['long_scan'] };
    const view = visibleState(state, 'p1', data);
    expect(view.signatures).toContainEqual({ location: 'D', size: 'L' });
    expect(view.fleets['enemy-hidden']).toBeUndefined(); // a blip, not a fleet
    expect(view.planets.D?.garrison).toEqual([]); // world contents still fogged
  });

  it('a faction passive radarRangeBonus does the same', () => {
    const state = scenario();
    state.players.p1!.faction = 'farsight';
    const view = visibleState(state, 'p1', data);
    expect(view.signatures).toContainEqual({ location: 'D', size: 'L' });
  });

  it('stretches a fleet-carried radar too', () => {
    const base = createInitialState({ seed: 'stretch', version: { data: '0.1.0', manifest: '1' } });
    const state: GameState = {
      ...base,
      players: {
        p1: { ...player('p1'), technologies: { completed: ['long_scan'] } },
        p2: player('p2'),
      },
      planets: {
        X: planet('X', null, ['Z'], { position: { x: 0, y: 0 } }),
        Z: planet('Z', 'p2', ['X'], { position: { x: 400, y: 0 } }),
      },
      fleets: {
        probe: fleet('probe', 'p1', 'X', [['scout', 1]]), // radarRange 350
        lurker: fleet('lurker', 'p2', 'Z', [['cruiser', 4]]), // signature 16 → ◆L
      },
    };
    // 350 < 400: dark without the tech; ×1.5 = 525 ≥ 400: the lurker blips.
    const dark = visibleState(
      { ...state, players: { ...state.players, p1: player('p1') } },
      'p1',
      data,
    );
    expect(dark.signatures).toEqual([]);
    const lit = visibleState(state, 'p1', data);
    expect(lit.signatures).toContainEqual({ location: 'Z', size: 'L' });
  });
});

describe('isVisibleTo — the ad-hoc identify query (A4)', () => {
  // Coverage in `scenario` for p1: A owned, B identified (1 jump), C/E radar-only,
  // D beyond everything.
  it('answers by the same rule the projection cuts by', () => {
    const state = scenario();
    expect(isVisibleTo(state, 'p1', { planetId: 'A' }, data)).toBe(true); // own world
    expect(isVisibleTo(state, 'p1', { planetId: 'B' }, data)).toBe(true); // identified
    expect(isVisibleTo(state, 'p1', { planetId: 'C' }, data)).toBe(false); // radar blip ≠ seen
    expect(isVisibleTo(state, 'p1', { planetId: 'D' }, data)).toBe(false); // dark
    expect(isVisibleTo(state, 'p1', { fleetId: 'mine-1' }, data)).toBe(true); // own fleet
    expect(isVisibleTo(state, 'p1', { fleetId: 'enemy-near' }, data)).toBe(true); // at identified B
    expect(isVisibleTo(state, 'p1', { fleetId: 'enemy-radar' }, data)).toBe(false); // contact only
    expect(isVisibleTo(state, 'p1', { fleetId: 'enemy-hidden' }, data)).toBe(false);
  });

  it('remembered is not visible, and unknown ids fail secure', () => {
    const state = scenario();
    // p1 once saw D — memory alone must not answer "visible now".
    state.fog = { p1: { D: { owner: 'p2', garrison: [], buildings: [], at: 0 } } };
    expect(isVisibleTo(state, 'p1', { planetId: 'D' }, data)).toBe(false);
    expect(isVisibleTo(state, 'p1', { planetId: 'ghost' }, data)).toBe(false);
    expect(isVisibleTo(state, 'p1', { fleetId: 'ghost' }, data)).toBe(false);
  });
});

// Moved from the fog-memory MODULE's test file: this block exercises only the
// state-layer projection (`visibleState`), so it lives with the projection.
describe('radar — two concentric ranges (inner full-reveal, outer signatures)', () => {
  const rdata: GameData = parseGameData({
    version: '0.1.0',
    resources: ['metal'],
    units: {
      cruiser: { faction: 'x', stats: { attack: 4, defense: 4, speed: 6, hp: 20 }, signature: 6 },
    },
    factions: {},
    buildings: { radar: { name: 'Radar', radarRange: 100 } }, // reach 100 → reveal ≤50, signature ≤100
    events: {},
  });
  const enemy = (id: string, location: string): Fleet => ({
    id,
    owner: 'p2',
    location,
    movement: null,
    units: [{ unit: 'cruiser', count: 2 }],
    traits: [],
  });
  function radarState(): GameState {
    return {
      ...createInitialState({ seed: 'r', version: { data: '0.1.0', manifest: '1' } }),
      // Только радар: базовые круги мира и флота обнулены, иначе они накрыли бы кольца,
      // которые здесь и проверяются.
      sight: { world: 0, fleet: 0, radarScale: 1 },
      players: { p1: player('p1'), p2: player('p2') },
      planets: {
        H: planet('H', 'p1', [], {
          position: { x: 0, y: 0 },
          buildings: [{ type: 'radar', level: 1, hp: 0 }],
        }),
        NEAR: planet('NEAR', null, [], { position: { x: 40, y: 0 } }), // ≤50 → full reveal
        MID: planet('MID', null, [], { position: { x: 80, y: 0 } }), //  50<d≤100 → signature
        FAR: planet('FAR', null, [], { position: { x: 200, y: 0 } }), // >100 → nothing
      },
      fleets: {
        fNear: enemy('fNear', 'NEAR'),
        fMid: enemy('fMid', 'MID'),
        fFar: enemy('fFar', 'FAR'),
      },
    };
  }

  it('identifies inside the inner half, signatures the outer half, hides beyond', () => {
    const view = visibleState(radarState(), 'p1', rdata);
    // inner (≤ reach/2 = 50): NEAR at 40 → enemy fleet fully identified, stays in view
    expect(view.fleets.fNear).toBeDefined();
    expect(view.fleets.fNear?.units).toEqual([{ unit: 'cruiser', count: 2 }]);
    // outer (50 < d ≤ 100): MID at 80 → coarse signature only, the fleet is stripped
    expect(view.fleets.fMid).toBeUndefined();
    expect(view.signatures.map((s) => s.location)).toContain('MID');
    // beyond reach (> 100): FAR at 200 → no fleet, no signature
    expect(view.fleets.fFar).toBeUndefined();
    expect(view.signatures.map((s) => s.location)).not.toContain('FAR');
  });
});

describe('shared vision — allies pool their reconnaissance (союз / коалиция)', () => {
  /** Three separate neighbourhoods, far enough apart that nobody's radar bleeds into
   *  another's (no radar buildings at all here — coverage is pure base sight circles:
   *  X and Y sit 50 from their homes, inside the default world circle, so each assertion
   *  isolates the sharing rule itself).
   *
   *    p1 home H1 (alone)   ·   p3 home H3 —— X (unowned, garrisoned)
   *                             p2 home Z  —— Y (unowned, garrisoned)
   *
   *  p1 sees only H1 on their own. Everything else must arrive — or not — purely
   *  through the diplomatic stance. */
  function blocState(): GameState {
    const base = createInitialState({ seed: 'bloc', version: { data: '0.1.0', manifest: '1' } });
    const at = (x: number): Partial<Planet> => ({ position: { x, y: 0 } });
    return {
      ...base,
      players: {
        p1: player('p1'),
        p2: { ...player('p2'), technologies: { completed: ['long_scan'] } },
        p3: { ...player('p3'), technologies: { completed: ['long_scan'] } },
      },
      planets: {
        H1: planet('H1', 'p1', [], at(0)),
        H3: planet('H3', 'p3', ['X'], at(10_000)),
        X: planet('X', null, ['H3'], {
          ...at(10_050),
          garrison: [{ unit: 'cruiser', count: 3 }],
        }),
        Z: planet('Z', 'p2', ['Y'], at(20_000)),
        Y: planet('Y', null, ['Z'], { ...at(20_050), garrison: [{ unit: 'cruiser', count: 7 }] }),
      },
      fleets: { 'ally-fleet': fleet('ally-fleet', 'p3', 'X', [['cruiser', 2]]) },
      scheduled: [],
    };
  }
  const ally = (s: GameState, a: string, b: string): GameState => ({
    ...s,
    diplomacy: { ...s.diplomacy, [pairKey(a, b)]: 'alliance' },
  });

  it('without an alliance a player sees only their own neighbourhood', () => {
    const seen = identifiedNodes(blocState(), 'p1', data);
    expect([...seen].sort()).toEqual(['H1']);
    const view = visibleState(blocState(), 'p1', data);
    expect(view.planets.X?.garrison).toEqual([]); // never identified → contents stripped
    expect(view.planets.H3?.owner).toBeNull(); // even the ownership is unknown
    expect(view.fleets['ally-fleet']).toBeUndefined();
  });

  it('an alliance pools the ally’s sight: their worlds, contents and fleets arrive', () => {
    const s = ally(blocState(), 'p1', 'p3');
    expect([...identifiedNodes(s, 'p1', data)].sort()).toEqual(['H1', 'H3', 'X']);
    const view = visibleState(s, 'p1', data);
    expect(view.planets.H3?.owner).toBe('p3');
    expect(view.planets.X?.garrison).toEqual([{ unit: 'cruiser', count: 3 }]);
    expect(view.fleets['ally-fleet']).toBeDefined();
  });

  // MAPSHARE-1: карту делит и отдельный ДОГОВОР — без союза, без общей войны.
  it('обмен картами делит разведку так же, как союз, но стойку не меняет', () => {
    const base = blocState();
    const shared: GameState = {
      ...base,
      diplomacy: { ...base.diplomacy, [pairKey('p1', 'p3')]: 'peace' },
      mapShares: { [pairKey('p1', 'p3')]: true },
    };
    expect([...identifiedNodes(shared, 'p1', data)].sort()).toEqual(['H1', 'H3', 'X']);
    const view = visibleState(shared, 'p1', data);
    expect(view.planets.X?.garrison).toEqual([{ unit: 'cruiser', count: 3 }]);
    // при этом никакого союза: стойка осталась миром
    expect(view.diplomacy?.[pairKey('p1', 'p3')]).toBe('peace');
  });

  it('без договора и без союза чужая карта не видна (сторож обратной стороны)', () => {
    const base = blocState();
    const nope: GameState = {
      ...base,
      diplomacy: { ...base.diplomacy, [pairKey('p1', 'p3')]: 'pact' },
    };
    expect([...identifiedNodes(nope, 'p1', data)].sort()).toEqual(['H1']);
  });

  it('is mutual — the ally gains the viewer’s sight by the same stance', () => {
    const s = ally(blocState(), 'p1', 'p3');
    expect([...identifiedNodes(s, 'p3', data)].sort()).toEqual(['H1', 'H3', 'X']);
  });

  it('pact and peace do NOT share intel (a non-aggression treaty is not an intel treaty)', () => {
    for (const stance of ['pact', 'peace'] as const) {
      const s: GameState = {
        ...blocState(),
        diplomacy: { [pairKey('p1', 'p3')]: stance },
      };
      expect([...identifiedNodes(s, 'p1', data)].sort()).toEqual(['H1']);
    }
  });

  it('does not chain through a shared ally: A–B, B–C allied, A–C at war stays split', () => {
    // p3 is allied to BOTH p1 and p2; p1 and p2 never agreed to anything (war by default).
    const s = ally(ally(blocState(), 'p1', 'p3'), 'p2', 'p3');
    // p3 sits in both blocs and sees everything…
    expect([...identifiedNodes(s, 'p3', data)].sort()).toEqual(['H1', 'H3', 'X', 'Y', 'Z']);
    // …but p1 must NOT inherit their enemy's map through the mutual friend.
    expect([...identifiedNodes(s, 'p1', data)].sort()).toEqual(['H1', 'H3', 'X']);
    const view = visibleState(s, 'p1', data);
    expect(view.planets.Z?.owner).toBeNull();
    expect(view.planets.Y?.garrison).toEqual([]);
  });

  it('shares the MAP only — an ally’s treasury and research stay private', () => {
    const view = visibleState(ally(blocState(), 'p1', 'p3'), 'p1', data);
    expect(view.planets.H3?.owner).toBe('p3'); // vision shared…
    expect(view.players.p3?.resources).toEqual({}); // …economy is not
    expect(view.players.p3?.technologies).toBeUndefined();
  });
});

// Радар-модуль ДОЛЖЕН считаться в тумане. Пока радиус читался прямо с поля корпуса,
// модуль покупался, стоил металла, показывался в верфи — и не делал ничего: его прибавка
// лежит в мешке `stats`, а поле корпуса живёт снаружи, и одно другое не видело.
describe('радиус радара = антенна корпуса + модули', () => {
  const picket = data.units.picket!;

  it('без модуля — ровно своя антенна', () => {
    expect(stackRadarRange(picket, {}, data)).toBe(60);
  });

  it('с модулем — сумма, а не подмена', () => {
    expect(stackRadarRange(picket, { modules: ['radar_module'] }, data)).toBe(240); // 60 + 180
  });

  it('флот берёт САМЫЙ дальнобойный корпус, и модуль в этот выбор входит', () => {
    const units = (mods?: string[]) => [
      { unit: 'cruiser', count: 3 },
      { unit: 'picket', count: 1, ...(mods ? { modules: mods } : {}) },
    ];
    expect(fleetRadarRange({ units: units() }, data)).toBe(60);
    expect(fleetRadarRange({ units: units(['radar_module']) }, data)).toBe(240);
  });

  it('пустой стек радар не проецирует (корабль ещё не построен)', () => {
    expect(
      fleetRadarRange({ units: [{ unit: 'picket', count: 0, modules: ['radar_module'] }] }, data),
    ).toBe(0);
  });

  it('незнакомый корпус пропускается, а не роняет проекцию', () => {
    expect(fleetRadarRange({ units: [{ unit: 'нет-такого', count: 2 }] }, data)).toBe(0);
  });
});

describe('decoy — a phantom contact lives in the projection, never in the world', () => {
  const ddata: GameData = parseGameData({
    version: '0.1.0',
    resources: ['metal'],
    units: {
      cruiser: { faction: 'x', stats: { attack: 4, defense: 4, speed: 6, hp: 20 }, signature: 6 },
    },
    factions: {},
    buildings: { radar: { name: 'Radar', radarRange: 100 } }, // reach 100 → identify ≤50, radar ≤100
    events: {},
  });

  /** p1 watches from H with a reach-100 radar; p2's hero plants phantoms around it.
   *    NEAR (40)  — inside the identify half: p1 sees the node's real (empty) contents
   *    MID  (80)  — radar-only ring: the phantom is believable exactly here
   *    FAR  (200) — beyond the radar: nothing to fake for someone who isn't looking */
  function decoyState(decoys: Hero['activeDecoys'], over: Partial<Hero> = {}): GameState {
    const hero: Hero = {
      id: 'hero:p2:1',
      owner: 'p2',
      location: 'FAR',
      cooldowns: {},
      alive: true,
      activeDecoys: decoys,
      ...over,
    };
    return {
      ...createInitialState({ seed: 'd', version: { data: '0.1.0', manifest: '1' } }),
      time: 0,
      sight: { world: 0, fleet: 0, radarScale: 1 }, // только радар — как в фикстуре колец
      players: { p1: player('p1'), p2: player('p2') },
      planets: {
        H: planet('H', 'p1', [], {
          position: { x: 0, y: 0 },
          buildings: [{ type: 'radar', level: 1, hp: 0 }],
        }),
        NEAR: planet('NEAR', null, [], { position: { x: 40, y: 0 } }),
        MID: planet('MID', null, [], { position: { x: 80, y: 0 } }),
        FAR: planet('FAR', null, [], { position: { x: 200, y: 0 } }),
      },
      heroes: { 'hero:p2:1': hero },
    };
  }
  const at = (node: string, signature = 8, until = 10_000): NonNullable<Hero['activeDecoys']> => [
    { at: node, signature, until },
  ];

  it('shows a rival a contact where nothing stands — inside their radar ring', () => {
    const view = visibleState(decoyState(at('MID')), 'p1', ddata);
    expect(view.signatures).toEqual([{ location: 'MID', size: 'M' }]);
    // …and the world it lies about is untouched: no fleet was invented to carry it.
    expect(Object.keys(view.fleets)).toEqual([]);
  });

  it('never fools its own owner', () => {
    const view = visibleState(decoyState(at('MID')), 'p2', ddata);
    expect(view.signatures).toEqual([]);
  });

  it('is called by scouting it: an IDENTIFIED node shows the real, empty truth', () => {
    // NEAR is inside the identify half of p1's radar, so the bluff collapses with no
    // rule of its own — the node simply reports what it actually holds.
    const view = visibleState(decoyState(at('NEAR')), 'p1', ddata);
    expect(view.signatures).toEqual([]);
  });

  it('fools nobody where nobody is looking (outside the radar ring)', () => {
    const view = visibleState(decoyState(at('FAR')), 'p1', ddata);
    expect(view.signatures).toEqual([]);
  });

  it('expires by the clock — a stale phantom is not projected', () => {
    const state = decoyState(at('MID', 8, 10_000));
    state.time = 10_000; // `until` is exclusive, exactly like auras and reveals
    expect(visibleState(state, 'p1', ddata).signatures).toEqual([]);
  });

  it('goes down with its hero — a dead hero radiates nothing', () => {
    const view = visibleState(decoyState(at('MID'), { alive: false }), 'p1', ddata);
    expect(view.signatures).toEqual([]);
  });

  it('buckets the faked signature on the same scale a real fleet radiates', () => {
    // 8 → M, 20 → L: no separate size ladder for fakes, or the two would read apart.
    expect(visibleState(decoyState(at('MID', 8)), 'p1', ddata).signatures).toEqual([
      { location: 'MID', size: 'M' },
    ]);
    expect(visibleState(decoyState(at('MID', 20)), 'p1', ddata).signatures).toEqual([
      { location: 'MID', size: 'L' },
    ]);
  });
});

describe('зрение — только круги (решение владельца 2026-09-24: «круги везде»)', () => {
  const at = (x: number, y = 0): Partial<Planet> => ({ position: { x, y } });
  function circlesState(extra: Partial<GameState> = {}): GameState {
    return {
      ...createInitialState({ seed: 'circles', version: { data: '0.1.0', manifest: '1' } }),
      players: { p1: player('p1'), p2: player('p2') },
      planets: {
        HOME: planet('HOME', 'p1', ['FAR_LINKED'], at(0)),
        // Связан линией, но далеко: раньше его раскрывало соседство по линии.
        FAR_LINKED: planet('FAR_LINKED', null, ['HOME'], at(781)),
        // Без линии, но рядом: раньше он оставался в темноте.
        NEAR_UNLINKED: planet('NEAR_UNLINKED', null, [], at(100)),
        // Кольцо засечки при масштабе радара 2.5 (радар 300 → 750).
        RADAR_ONLY: planet('RADAR_ONLY', null, [], at(500)),
      },
      ...extra,
    };
  }

  it('линия зрения не даёт, расстояние даёт: видно то, что внутри круга', () => {
    const seen = identifiedNodes(circlesState(), 'p1', data);
    expect(seen.has('NEAR_UNLINKED')).toBe(true);
    expect(seen.has('FAR_LINKED')).toBe(false);
  });

  it('флот видит круг вокруг себя — узел, где стоит, и ближнее, но не дальше круга', () => {
    const fleet: Fleet = {
      id: 'f',
      owner: 'p1',
      location: 'POST',
      movement: null,
      units: [{ unit: 'cruiser', count: 1 }],
      traits: [],
    };
    const st = circlesState({ fleets: { f: fleet } });
    st.planets.POST = planet('POST', null, [], at(2000));
    st.planets.BY = planet('BY', null, [], at(2000 + DEFAULT_SIGHT.fleet - 1));
    st.planets.BEYOND = planet('BEYOND', null, ['POST'], at(2000 + DEFAULT_SIGHT.fleet + 50));
    const seen = identifiedNodes(st, 'p1', data);
    expect([seen.has('POST'), seen.has('BY'), seen.has('BEYOND')]).toEqual([true, true, false]);
  });

  it('оптика расширяет глаза флота, а не радар: лучший корабль, без множителя радара', () => {
    const fleet: Fleet = {
      id: 'f',
      owner: 'p1',
      location: 'POST',
      movement: null,
      units: [
        { unit: 'cruiser', count: 3 },
        { unit: 'picket', count: 1, modules: ['optics'] },
        { unit: 'picket', count: 1, modules: ['optics'] },
      ],
      traits: [],
    };
    expect(fleetSightBonus(fleet, data)).toBe(30); // по флоту — максимум, не 60
    expect(fleetSightBonus({ units: [{ unit: 'picket', count: 1, modules: ['optics', 'optics'] }] }, data)).toBe(60);
    expect(fleetSightBonus({ units: [{ unit: 'picket', count: 0, modules: ['optics'] }] }, data)).toBe(0);
    const st = circlesState({ fleets: { f: fleet }, sight: { world: 0, fleet: 40, radarScale: 2 } });
    st.planets.POST = planet('POST', null, [], at(2000));
    const eye = sightCircles(st, 'p1', data).find((c) => c.source.id === 'f')!;
    // 40 + 30 = 70 глаз; радар пикета 60 × 2 = 120, его половина 60 < 70.
    expect([eye.identify, eye.signature]).toEqual([70, 120]);
    st.planets.SEEN = planet('SEEN', null, [], at(2000 + 69));
    st.planets.DARK = planet('DARK', null, [], at(2000 + 71));
    const seen = identifiedNodes(st, 'p1', data);
    expect([seen.has('SEEN'), seen.has('DARK')]).toEqual([true, false]);
  });

  it('числа режима: масштаб радара растягивает оба кольца', () => {
    const st = circlesState({ sight: { world: 0, fleet: 0, radarScale: 2.5 } });
    st.planets.HOME!.buildings = [{ type: 'radar', level: 1, hp: 0 }];
    const home = sightCircles(st, 'p1', data).find((c) => c.source.id === 'HOME')!;
    expect([home.identify, home.signature]).toEqual([375, 750]); // 300 × 2.5, внутреннее — половина
    const { identify, radar } = sensorCoverage(st, 'p1', data);
    expect(identify.has('NEAR_UNLINKED')).toBe(true); // 100 ≤ 375
    // 375 < 500 ≤ 750: только засечка.
    expect([identify.has('RADAR_ONLY'), radar.has('RADAR_ONLY')]).toEqual([false, true]);
  });

  it('туман и граница на карте — одни круги: опознан ровно тот, кто внутри внутреннего', () => {
    const st = circlesState({ sight: { world: 150, fleet: 40, radarScale: 1 } });
    st.planets.HOME!.buildings = [{ type: 'radar', level: 2, hp: 0 }];
    for (let i = 0; i < 40; i++) st.planets[`P${i}`] = planet(`P${i}`, null, [], at(i * 23, (i % 7) * 31));
    const circles = sightCircles(st, 'p1', data);
    const { identify } = sensorCoverage(st, 'p1', data);
    for (const p of Object.values(st.planets)) {
      const inside = circles.some(
        (c) => (p.position.x - c.x) ** 2 + (p.position.y - c.y) ** 2 <= c.identify ** 2,
      );
      expect([p.id, identify.has(p.id)]).toEqual([p.id, inside]);
    }
  });

  it('сетка миров не меняет ответа: опознаны и засечены ровно миры внутри кругов, в порядке карты', () => {
    // Миры по всей карте, в том числе ровно на границах клеток сетки (кратно 256) и ровно на
    // краю круга мира (обзор 120 включительно). У p2 радар ур. 3 под двумя множителями —
    // его квадрат шире всей сетки, и такой круг перебирает все миры. p3 в союзе с p1.
    const st = circlesState({
      players: {
        p1: player('p1'),
        p2: { ...player('p2'), faction: 'farsight', technologies: { completed: ['long_scan'] } },
        p3: player('p3'),
      },
      diplomacy: { [pairKey('p1', 'p3')]: 'alliance' },
    });
    let seed = 7;
    const next = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < 60; i++) {
      const x = Math.round((next() - 0.5) * 6000);
      const y = Math.round((next() - 0.5) * 6000);
      st.planets[`R${i}`] = planet(`R${i}`, i % 9 === 0 ? 'p3' : null, [], at(x, y));
    }
    for (let k = -4; k <= 4; k++) st.planets[`EDGE${k}`] = planet(`EDGE${k}`, null, [], at(256 * k, -256 * k));
    st.planets.RIM = planet('RIM', null, [], at(120, 0)); // ровно обзор мира HOME
    st.planets.HOME!.buildings = [{ type: 'radar', level: 1, hp: 0 }];
    st.planets.FORT = planet('FORT', 'p2', [], { ...at(-2100, 1800), buildings: [{ type: 'radar', level: 3, hp: 0 }] });
    st.fleets = {
      s1: fleet('s1', 'p1', 'R3', [['scout', 1]]),
      s3: fleet('s3', 'p3', 'EDGE2', [['cruiser', 1]]),
    };
    const bruteForce = (viewer: string): [string[], string[]] => {
      const circles = sightCircles(st, viewer, data);
      const identify: string[] = [];
      const radar: string[] = [];
      for (const p of Object.values(st.planets)) {
        const d2 = circles.map((c) => {
          const dx = p.position.x - c.x;
          const dy = p.position.y - c.y;
          return dx * dx + dy * dy;
        });
        const sensed = circles.map((c, i) => d2[i]! <= c.signature * c.signature);
        if (sensed.some(Boolean)) radar.push(p.id);
        if (circles.some((c, i) => sensed[i] && d2[i]! <= c.identify * c.identify)) identify.push(p.id);
      }
      return [identify, radar];
    };
    const all = sensorCoverageOf(st, ['p1', 'p2', 'p3'], data);
    for (const viewer of ['p1', 'p2', 'p3']) {
      const batch = all.get(viewer)!;
      const single = sensorCoverage(st, viewer, data);
      expect([[...batch.identify], [...batch.radar]]).toEqual(bruteForce(viewer));
      expect([[...single.identify], [...single.radar]]).toEqual(bruteForce(viewer));
    }
    expect(all.get('p1')!.identify.has('RIM')).toBe(true);
    // 700 × (1 + 0,5 + 0,5): квадрат круга — 11 × 11 клеток, больше, чем занято миров.
    expect(sightCircles(st, 'p2', data).find((c) => c.source.id === 'FORT')!.signature).toBe(1400);
    expect([...all.get('p1')!.identify]).toEqual([...all.get('p3')!.identify]); // союз делит зрение
  });

  it('сетка прошлого вызова служит, пока миры те же: новый и заменённый мир видны сразу', () => {
    const st = circlesState();
    expect(sensorCoverage(st, 'p1', data).identify.has('NEAR_UNLINKED')).toBe(true);
    // Станция ставит новый мир в запись посреди хода — в то же состояние.
    st.planets.STATION = planet('STATION', null, [], at(50));
    expect(sensorCoverage(st, 'p1', data).identify.has('STATION')).toBe(true);
    // Мир заменён объектом на другом месте, число миров то же.
    st.planets.NEAR_UNLINKED = planet('NEAR_UNLINKED', null, [], at(3000));
    expect(sensorCoverage(st, 'p1', data).identify.has('NEAR_UNLINKED')).toBe(false);
    st.planets.NEAR_UNLINKED = planet('NEAR_UNLINKED', null, [], at(100));
    expect(sensorCoverage(st, 'p1', data).identify.has('NEAR_UNLINKED')).toBe(true);
  });

  it('сломанные числа читаются как общие целиком — карта не слепнет от опечатки', () => {
    for (const sight of [
      { world: -1, fleet: 40, radarScale: 1 },
      { world: 100, fleet: Number.NaN, radarScale: 1 },
      { world: 100, fleet: 40, radarScale: 0 },
    ])
      expect(sightRulesOf({ sight })).toBe(DEFAULT_SIGHT);
    expect(sightRulesOf({})).toBe(DEFAULT_SIGHT);
  });
});

describe('обзор мира по виду провинции (решение владельца 2026-09-25)', () => {
  // «Захватил провинцию, а она радар почему-то давала»: в забеге вокруг себя видят только
  // колонии и космические крепости, по 100; поле, туманность, мёртвый мир — только себя.
  const RULES = { world: 0, byKind: { planet: 100, void_station: 100 }, fleet: 0, radarScale: 1 };
  const at = (x: number): Partial<Planet> => ({ position: { x, y: 0 } });
  function kindState(kind: string, radarLevel?: number): GameState {
    const home = planet('HOME', 'p1', [], { ...at(0), kind });
    if (radarLevel !== undefined) home.buildings = [{ type: 'radar', level: radarLevel, hp: 0 }];
    return {
      ...createInitialState({ seed: 'kinds', version: { data: '0.1.0', manifest: '1' } }),
      players: { p1: player('p1') },
      planets: {
        HOME: home,
        NEAR: planet('NEAR', null, [], at(90)),
        MID: planet('MID', null, [], at(140)),
      },
      sight: RULES,
    };
  }
  const seen = (st: GameState): boolean[] => {
    const ids = identifiedNodes(st, 'p1', data);
    return ['HOME', 'NEAR', 'MID'].map((id) => ids.has(id));
  };

  it('колония и крепость без радара видят 100: ближний мир — да, дальше — нет', () => {
    expect(seen(kindState('planet'))).toEqual([true, true, false]);
    expect(seen(kindState('void_station'))).toEqual([true, true, false]);
  });

  it('поле, туманность и мёртвый мир без радара видят только себя', () => {
    for (const kind of ['asteroid', 'nebula', 'dead_world'])
      expect([kind, ...seen(kindState(kind))]).toEqual([kind, true, false, false]);
  });

  it('радар видит, как прежде, на провинции любого вида', () => {
    // Радар 1-го уровня — 300: опознание на половину, 150, накрывает и ближний, и средний мир.
    expect(seen(kindState('asteroid', 1))).toEqual([true, true, true]);
  });

  it('вид без числа — общее `world`; без таблицы — как было', () => {
    const rules = { world: 5, byKind: { planet: 7 }, fleet: 0, radarScale: 1 };
    expect(worldSightOf(rules, 'nebula')).toBe(5);
    expect(worldSightOf(DEFAULT_SIGHT, 'planet')).toBe(DEFAULT_SIGHT.world);
    expect(worldSightOf(RULES, undefined)).toBe(0);
  });

  it('ключ прототипа не читается как обзор', () => {
    const rules = { world: 3, byKind: {}, fleet: 0, radarScale: 1 };
    for (const kind of ['__proto__', 'constructor', 'toString'])
      expect(worldSightOf(rules, kind)).toBe(3);
  });

  it('сломанная таблица — общие числа целиком, как и прочие сломанные числа', () => {
    for (const byKind of [{ planet: -1 }, { planet: Number.NaN }, null]) {
      const sight = { world: 0, fleet: 0, radarScale: 1, byKind } as never;
      expect(sightRulesOf({ sight })).toBe(DEFAULT_SIGHT);
    }
    expect(sightRulesOf({ sight: RULES })).toBe(RULES);
  });
});

describe('свой бой виден целиком (баг владельца 2026-09-29: «столкнулся с невидимым флотом»)', () => {
  /** Перехват посреди длинной трассы L1 (x=1000) — L2 (x=1300): флоты стоят на x=1150,
   *  в 150 от обоих миров. Круг зрения флота — 40, мира — 120, радаров нет: ближайший к
   *  флотам узел не опознан никем. До починки флот p1 вставал, а врага и боя не было. */
  function laneBattle(sides: [string, string] = ['p1', 'p2']): GameState {
    const base = createInitialState({ seed: 'lane-fight', version: { data: '0.1.0', manifest: '1' } });
    const at = (x: number): Partial<Planet> => ({ position: { x, y: 0 } });
    const onLane = (id: string, owner: string): Fleet => ({
      ...fleet(id, owner, 'L1', [['cruiser', 2]]),
      location: null,
      edge: { from: 'L1', to: 'L2', t: 0.5 },
      battleId: 'battle:0',
    });
    return {
      ...base,
      players: { p1: player('p1'), p2: player('p2'), p3: player('p3') },
      planets: {
        H1: planet('H1', 'p1', ['L1'], at(0)),
        L1: planet('L1', null, ['H1', 'L2'], at(1000)),
        L2: planet('L2', null, ['L1'], at(1300)),
      },
      fleets: { mine: onLane('mine', sides[0]), foe: onLane('foe', sides[1]) },
      battles: {
        'battle:0': {
          id: 'battle:0',
          location: 'L1',
          phase: 'orbital',
          round: 0,
          sides: [
            { ref: { kind: 'fleet', fleetId: 'mine' }, owner: sides[0], role: 'attacker' },
            { ref: { kind: 'fleet', fleetId: 'foe' }, owner: sides[1], role: 'defender' },
          ],
        },
      },
      scheduled: [],
    };
  }

  it('узел боя не опознан — предпосылка бага', () => {
    expect(identifiedNodes(laneBattle(), 'p1', data).has('L1')).toBe(false);
  });

  it('участник видит и бой, и врага, с кем дерётся, — полным составом, а не отметкой радара', () => {
    const view = visibleState(laneBattle(), 'p1', data);
    expect(view.battles['battle:0']).toBeDefined();
    expect(view.fleets.foe?.units).toEqual([{ unit: 'cruiser', count: 2 }]);
    expect(view.signatures.some((c) => c.location === 'L1' || c.location === 'L2')).toBe(false);
    expect(isVisibleTo(laneBattle(), 'p1', { fleetId: 'foe' }, data)).toBe(true);
    expect(engagementOf(laneBattle(), 'p1')).toEqual({
      battles: new Set(['battle:0']),
      fleets: new Set(['mine', 'foe']),
    });
  });

  it('посторонний чужого боя не видит: участие — не разведка для третьих', () => {
    const view = visibleState(laneBattle(['p2', 'p3']), 'p1', data);
    expect(view.battles['battle:0']).toBeUndefined();
    expect(view.fleets.mine).toBeUndefined();
    expect(view.fleets.foe).toBeUndefined();
    expect(isVisibleTo(laneBattle(['p2', 'p3']), 'p1', { fleetId: 'foe' }, data)).toBe(false);
  });

  it('союзник видит бой союзника — как видит всё, что видит тот', () => {
    const allied = laneBattle(['p3', 'p2']);
    allied.diplomacy = { ...allied.diplomacy, [pairKey('p1', 'p3')]: 'alliance' };
    const view = visibleState(allied, 'p1', data);
    expect(view.battles['battle:0']).toBeDefined();
    expect(view.fleets.foe).toBeDefined();
  });

  it('свой наземный бой на неопознанном мире — его стороны живые, постройки в тумане', () => {
    // Десант p1 на L2 бьётся с гарнизоном p2; десантного флота над миром уже нет, узел не
    // опознан. Прежде бой оставался, а гарнизон и плацдарм обнулялись (замечание Codex на #1408).
    const st = laneBattle();
    st.fleets = {};
    st.planets.L2 = {
      ...st.planets.L2!,
      owner: 'p2',
      garrison: [{ unit: 'cruiser', count: 3 }],
      buildings: [{ type: 'radar', level: 1, hp: 10 }],
      beachheads: [{ owner: 'p1', units: [{ unit: 'cruiser', count: 2 }] }],
    };
    st.battles = {
      g: {
        id: 'g',
        location: 'L2',
        phase: 'ground',
        round: 0,
        sides: [
          { ref: { kind: 'beachhead', planetId: 'L2', owner: 'p1' }, owner: 'p1', role: 'attacker' },
          { ref: { kind: 'garrison', planetId: 'L2' }, owner: 'p2', role: 'defender' },
        ],
      },
    };
    expect(identifiedNodes(st, 'p1', data).has('L2')).toBe(false);
    const view = visibleState(st, 'p1', data);
    expect(view.battles.g).toBeDefined();
    expect(view.planets.L2?.owner).toBe('p2');
    expect(view.planets.L2?.garrison).toEqual([{ unit: 'cruiser', count: 3 }]);
    expect(view.planets.L2?.beachheads).toEqual([{ owner: 'p1', units: [{ unit: 'cruiser', count: 2 }] }]);
    expect(view.planets.L2?.buildings).toEqual([]);
    // Посторонний того же мира не видит.
    expect(visibleState(st, 'p3', data).planets.L2?.garrison).toEqual([]);
  });

  it('берег без боя на том же мире остаётся в тумане: видны только стороны боя', () => {
    // Плацдарм p3 стоит на L2 после перемирия с p2 и в бою не участвует. Бой с одним
    // противником не раскрывает посторонние войска мира (замечание Codex на #1417).
    const st = laneBattle();
    st.fleets = {};
    st.planets.L2 = {
      ...st.planets.L2!,
      owner: 'p2',
      garrison: [{ unit: 'cruiser', count: 3 }],
      beachheads: [
        { owner: 'p3', units: [{ unit: 'cruiser', count: 5 }] },
        { owner: 'p1', units: [{ unit: 'cruiser', count: 2 }] },
      ],
    };
    st.battles = {
      g: {
        id: 'g',
        location: 'L2',
        phase: 'ground',
        round: 0,
        sides: [
          { ref: { kind: 'beachhead', planetId: 'L2', owner: 'p1' }, owner: 'p1', role: 'attacker' },
          { ref: { kind: 'garrison', planetId: 'L2' }, owner: 'p2', role: 'defender' },
        ],
      },
    };
    expect(identifiedNodes(st, 'p1', data).has('L2')).toBe(false);
    const view = visibleState(st, 'p1', data);
    expect(view.planets.L2?.beachheads).toEqual([{ owner: 'p1', units: [{ unit: 'cruiser', count: 2 }] }]);
    expect(view.planets.L2?.garrison).toEqual([{ unit: 'cruiser', count: 3 }]);
  });

  it('мгновенный бой: стороны берутся из событий пакета, бой из состояния не в счёт', () => {
    // Бой, начавшийся и кончившийся между двумя кадрами, знают только по событиям: сервер
    // раздаёт их по этим сторонам, и клиент повторяет тот же фильтр (замечание Codex на #1417).
    const st = laneBattle();
    const flash = flashBattles(
      [
        { type: 'battle.started', payload: { battleId: 'b9', attacker: 'p2', defender: null } },
        { type: 'battle.joined', payload: { battleId: 'b9', owner: 'p3' } },
        { type: 'battle.resolved', payload: { battleId: 'b9' } },
        // Бой, который ещё идёт, — не мгновенный: его видимость решает состояние.
        { type: 'battle.started', payload: { battleId: 'battle:0', attacker: 'p1', defender: 'p2' } },
      ],
      st,
    );
    expect([...flash.keys()]).toEqual(['b9']);
    expect(flash.get('b9')).toEqual(['p2', null, 'p3']);
  });

  it('бой кончился и свои ушли — враг снова прячется в тумане', () => {
    const after = laneBattle();
    after.battles = {};
    delete after.fleets.mine;
    after.fleets.foe = { ...after.fleets.foe!, battleId: null };
    expect(visibleState(after, 'p1', data).fleets.foe).toBeUndefined();
  });
});

describe('миры списком от вызывающего (W7): тот же ответ без своего обхода записи', () => {
  it('полный список в порядке записи даёт ровно то же, что обход записи', () => {
    const s = scenario();
    const list = Object.values(s.planets);
    expect(sightCircles(s, 'p1', data, list)).toEqual(sightCircles(s, 'p1', data));
    expect(sensorCoverage(s, 'p1', data, list)).toEqual(sensorCoverage(s, 'p1', data));
    expect(sensorCoverageOf(s, ['p1', 'p2'], data, list)).toEqual(
      sensorCoverageOf(s, ['p1', 'p2'], data),
    );
    expect(radarSources(s, 'p1', data, list)).toEqual(radarSources(s, 'p1', data));
    const identify = identifiedNodes(s, 'p1', data);
    expect(radarSignatures(s, 'p1', data, identify, undefined, list)).toEqual(
      radarSignatures(s, 'p1', data, identify),
    );
  });

  it('читается список, а не запись: мира, которого нет в списке, нет и в ответе', () => {
    const s = scenario();
    const withoutA = Object.values(s.planets).filter((p) => p.id !== 'A');
    // A — единственный мир p1 и его единственный радар; у крейсера на A радара нет.
    expect(sensorCoverage(s, 'p1', data).radar.has('C')).toBe(true);
    expect(sightCircles(s, 'p1', data, withoutA).map((c) => c.source.kind)).not.toContain('world');
    expect(radarSources(s, 'p1', data, withoutA)).toEqual([]);
    expect(sensorCoverage(s, 'p1', data, withoutA).radar.has('C')).toBe(false);
  });
});
