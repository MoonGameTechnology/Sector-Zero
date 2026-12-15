import { describe, it, expect } from 'vitest';
import { createKernel } from '../kernel/kernel';
import { constructionModule } from './construction';
import { economyModule } from './economy';
import {
  createInitialState,
  type Battle,
  type BuildingInstance,
  type Fleet,
  type GameState,
  type Planet,
  type Player,
} from '../state/gameState';
import { combatModule } from './combat';
import { parseGameData, type GameData } from '../data/schemas';
import type { Action, ApplyResult, AdvanceResult, Context } from '../action/types';
import { deepFreeze } from '../util/clone';

const data: GameData = parseGameData({
  version: '0.1.0',
  resources: ['metal', 'credits'],
  units: {
    cruiser: {
      faction: 'x',
      stats: { attack: 5, defense: 5, speed: 5, hp: 40 },
      cost: { metal: 10 },
      buildTimeHours: 2,
    },
    drone: {
      faction: 'x',
      stats: { attack: 1, defense: 1, speed: 10, hp: 6 },
      cost: { metal: 3 },
      buildTimeHours: 0, // instant build
    },
    militia: {
      faction: 'x',
      domain: 'ground',
      kind: 'infantry',
      stats: { attack: 1, defense: 2, speed: 0, hp: 8 },
      cost: { metal: 5 },
      buildTimeHours: 0,
    },
    // ROS-1.1: техника — второй род наземных войск. Живёт на ЗАВОДЕ, и это
    // единственное, чем она отличается от пехоты для гейта постройки.
    tank: {
      faction: 'x',
      domain: 'ground',
      kind: 'vehicle',
      stats: { attack: 6, defense: 4, speed: 0, hp: 20 },
      cost: { metal: 12 },
      buildTimeHours: 0,
    },
    interceptor: {
      faction: 'x',
      stats: { attack: 14, defense: 3, speed: 14, hp: 10, strikeRange: 180 },
      cost: { metal: 90, credits: 40 },
      buildTimeHours: 2,
      traits: ['shuttle'],
    },
  },
  factions: {},
  buildings: {
    mine: { name: 'Mine', cost: { metal: 50 }, buildTimeHours: 4, produces: { metal: 10 } },
    // RULES-2: здание, которому каталог РАЗРЕШАЕТ стоять в двух экземплярах —
    // сторож ниже проверяет, что лимит берётся из данных, а не зашит в редьюсере.
    turret: { name: 'Turret', cost: { metal: 10 }, buildTimeHours: 1, maxPerPlanet: 2 },
    forge: { name: 'Forge', cost: { metal: 10 }, buildTimeHours: 1, maxPerPlayer: 1 },
    shipyard: {
      name: 'Shipyard',
      cost: { metal: 100 },
      buildTimeHours: 4,
      hp: 20,
      enablesShipConstruction: true,
    },
    // Космопорт: верфь кораблей И дом челноков (SHU-1.1) — вместимость `shuttleBay`
    // одновременно и гейт постройки, и предел базирования.
    spaceport: {
      name: 'Spaceport',
      cost: { metal: 200 },
      buildTimeHours: 5,
      hp: 25,
      enablesShipConstruction: true,
      shuttleBay: 6,
    },
    factory: {
      name: 'Factory',
      cost: { metal: 150, credits: 60 },
      buildTimeHours: 6,
      hp: 25,
      enablesVehicleConstruction: true,
    },
    barracks: {
      name: 'Barracks',
      cost: { metal: 70 },
      buildTimeHours: 3,
      hp: 25,
      enablesInfantryConstruction: true,
    },
    // Завод, у которого производство техники открывает ВТОРОЙ уровень: сторож ниже
    // держит ту же ловушку, что уже ловилась на ангаре — способность, объявленную в
    // апгрейде, гейт обязан видеть.
    workshop: {
      name: 'Workshop',
      cost: { metal: 90 },
      buildTimeHours: 3,
      hp: 20,
      upgrades: [{ cost: { metal: 140 }, buildTimeHours: 4, hp: 30, enablesVehicleConstruction: true }],
    },
    // Вместимость ангара открывается ТОЛЬКО апгрейдом — сторож ниже проверяет, что
    // гейт читает уровень, а не базовый def (иначе `shuttleBay` в апгрейде был бы
    // немой опечаткой, как это однажды и случилось с флагом ангара).
    airbase: {
      name: 'Airbase',
      cost: { metal: 100 },
      buildTimeHours: 4,
      hp: 25,
      enablesInfantryConstruction: true,
      upgrades: [
        { cost: { metal: 120 }, buildTimeHours: 5, hp: 35, shuttleBay: 2 },
        { cost: { metal: 160 }, buildTimeHours: 6, hp: 45, shuttleBay: 2 },
      ],
    },
    fort: {
      name: 'Fort',
      cost: { metal: 20, credits: 5 },
      buildTimeHours: 1,
      hp: 30,
      defenseBonus: 0.5,
      upgrades: [{ cost: { metal: 40 }, buildTimeHours: 2, hp: 60, defenseBonus: 0.8 }],
    },
  },
  events: {},
});

const HOUR = 3_600_000;
const ctx = (now: number, timeScale?: number): Context =>
  timeScale === undefined ? { now, data } : { now, data, config: { timeScale } };

function player(id: string, resources: Record<string, number> = {}): Player {
  return { id, name: id, faction: 'x', status: 'active', resources };
}
function planet(id: string, owner: string | null, buildings: string[] = []): Planet {
  return {
    id,
    owner,
    position: { x: 0, y: 0 },
    resources: {},
    buildings: buildings.map((type) => ({ type, level: 1, hp: 100 })),
    garrison: [],
    traits: [],
  };
}
function stateWith(opts: { players?: Player[]; planets?: Planet[] }): GameState {
  const s = createInitialState({ seed: 'con', version: { data: '0.1.0', manifest: '1' } });
  const players: Record<string, Player> = {};
  for (const x of opts.players ?? []) players[x.id] = x;
  const planets: Record<string, Planet> = {};
  for (const x of opts.planets ?? []) planets[x.id] = x;
  return { ...s, players, planets };
}
function construct(building: string, planetId = 'A', playerId = 'p1'): Action {
  return {
    id: `s:${playerId}:1`,
    type: 'building.construct',
    playerId,
    payload: { planetId, building },
    issuedAt: 0,
  };
}
function build(unit: string, count?: number, planetId = 'A', playerId = 'p1'): Action {
  return {
    id: `s:${playerId}:1`,
    type: 'unit.build',
    playerId,
    payload: { planetId, unit, count },
    issuedAt: 0,
  };
}
function upgrade(building: string, planetId = 'A', playerId = 'p1'): Action {
  return {
    id: `s:${playerId}:1`,
    type: 'building.upgrade',
    playerId,
    payload: { planetId, building },
    issuedAt: 0,
  };
}
/** A seeded one-tick ground battle: p1's landing storms p2's planet A, which is
 *  held by a drone garrison (`garrisonCount`) and optionally fortified. */
function groundBattle(buildings: BuildingInstance[] = [], garrisonCount = 10): GameState {
  const s = createInitialState({ seed: 'gb', version: { data: '0.1.0', manifest: '1' } });
  const a: Planet = {
    id: 'A',
    owner: 'p2',
    position: { x: 0, y: 0 },
    resources: {},
    buildings,
    garrison: [{ unit: 'drone', count: garrisonCount }],
    traits: [],
  };
  const f: Fleet = {
    id: 'F',
    owner: 'p1',
    location: 'A',
    movement: null,
    units: [{ unit: 'cruiser', count: 1 }], // surviving ships (so the fleet isn't dissolved on victory)
    landing: [{ unit: 'cruiser', count: 4 }], // 4 × attack 5 = 20 damage/round
    traits: [],
    battleId: 'battle:0',
  };
  const battle: Battle = {
    id: 'battle:0',
    location: 'A',
    phase: 'ground',
    sides: [
      { ref: { kind: 'landing', fleetId: 'F' }, owner: 'p1', role: 'attacker' as const },
      { ref: { kind: 'garrison', planetId: 'A' }, owner: 'p2', role: 'defender' as const },
    ],
    round: 0,
  };
  return {
    ...s,
    players: { p1: player('p1'), p2: player('p2') },
    planets: { A: a },
    fleets: { F: f },
    battles: { 'battle:0': battle },
    battleSeq: 1,
    scheduled: [
      { id: 'evt:0', at: HOUR, type: 'combat.tick', payload: { battleId: 'battle:0' }, seq: 0 },
    ],
    scheduleSeq: 1,
  };
}
function okApply(r: ApplyResult) {
  if (!r.ok) throw new Error(`apply failed: ${r.code}`);
  return r;
}
function okAdvance(r: AdvanceResult) {
  if (!r.ok) throw new Error(`advance failed: ${r.code}`);
  return r;
}
function errCode(r: ApplyResult): string {
  if (r.ok) throw new Error('expected rejection, got ok');
  return r.code;
}

describe('construction module — buildings paid from the treasury', () => {
  it('charges up-front, then finishes the building after buildTimeHours', () => {
    const kernel = createKernel([constructionModule]);
    const st = stateWith({ players: [player('p1', { metal: 100 })], planets: [planet('A', 'p1')] });

    const ordered = okApply(kernel.applyAction(st, construct('mine'), ctx(0)));
    expect(ordered.state.players.p1?.resources.metal).toBe(50); // 100 − 50 charged now
    expect(ordered.state.planets.A?.buildings).toEqual([]); // not built yet
    expect(ordered.state.scheduled.some((e) => e.type === 'construction.complete')).toBe(true);
    expect(ordered.events.map((e) => e.type)).toContain('construction.started');

    // Still under construction one hour before it is due.
    const early = okAdvance(kernel.advanceTo(ordered.state, ctx(4 * HOUR - 1)));
    expect(early.state.planets.A?.buildings).toEqual([]);

    // Due at +4h: the building lands and is announced.
    const done = okAdvance(kernel.advanceTo(early.state, ctx(4 * HOUR)));
    expect(done.state.planets.A?.buildings).toEqual([expect.objectContaining({ type: 'mine', level: 1, hp: 0 })]);
    expect(done.events.map((e) => e.type)).toContain('building.constructed');
  });

  it('a finished mine then pays back into the treasury (build → produce loop)', () => {
    const kernel = createKernel([economyModule, constructionModule]);
    const st = stateWith({ players: [player('p1', { metal: 100 })], planets: [planet('A', 'p1')] });

    const ordered = okApply(kernel.applyAction(st, construct('mine'), ctx(0)));
    // While building (0→4h) the mine isn't in `planet.buildings` yet, but it DOES
    // ramp in partial output from the 50% mark (2h) onward — see economy.ts
    // `rampsOn` — so this single 0→4h advance (nothing else scheduled, so
    // it's ONE time.advanced span) integrates 0 for 0-2h then a 0.5→1.0 ramp for
    // 2-4h: avg ramp 0.75 × 10/h × 2h = 15 metal on top of the 50 paid up-front.
    const built = okAdvance(kernel.advanceTo(ordered.state, ctx(4 * HOUR)));
    expect(built.state.players.p1?.resources.metal).toBe(65);
    // The hour after completion the mine yields its full 10 metal/h into the treasury.
    const later = okAdvance(kernel.advanceTo(built.state, ctx(5 * HOUR)));
    expect(later.state.players.p1?.resources.metal).toBe(75);
  });

  it('charges every resource line of a multi-resource cost', () => {
    const kernel = createKernel([constructionModule]);
    const st = stateWith({
      players: [player('p1', { metal: 100, credits: 100 })],
      planets: [planet('A', 'p1')],
    });
    const ordered = okApply(kernel.applyAction(st, construct('fort'), ctx(0)));
    expect(ordered.state.players.p1?.resources.metal).toBe(80); // −20
    expect(ordered.state.players.p1?.resources.credits).toBe(95); // −5
  });
});

describe('construction module — units paid from the treasury', () => {
  it('delivers and charges each of five hulls in its own production slot', () => {
    const kernel = createKernel([constructionModule]);
    const st = stateWith({
      players: [player('p1', { metal: 100 })],
      planets: [planet('A', 'p1', ['shipyard'])],
    });
    let s = okApply(kernel.applyAction(st, build('cruiser', 5), ctx(0))).state;
    expect(s.players.p1?.resources.metal).toBe(90);
    expect(s.planets.A?.buildQueue?.map(q => q.count)).toEqual([1, 1, 1, 1]);
    expect(new Set(s.planets.A?.buildQueue?.map(q => q.id)).size).toBe(4);
    for (let n = 1; n <= 5; n++) {
      const done = okAdvance(kernel.advanceTo(s, ctx(n * 2 * HOUR)));
      expect(done.events.filter(e => e.type === 'unit.built').map(e => e.payload))
        .toEqual([expect.objectContaining({ unit: 'cruiser', count: 1, owner: 'p1' })]);
      s = done.state;
      expect(s.planets.A?.garrison).toEqual([{ unit: 'cruiser', count: n }]);
      expect(s.players.p1?.resources.metal).toBe(100 - 10 * Math.min(n + 1, 5));
    }
  });

  it('defaults count to 1 and merges into an existing garrison stack', () => {
    const kernel = createKernel([constructionModule]);
    const a = planet('A', 'p1', ['shipyard']);
    a.garrison = [{ unit: 'drone', count: 2 }];
    const st = stateWith({ players: [player('p1', { metal: 100 })], planets: [a] });

    const ordered = okApply(kernel.applyAction(st, build('drone'), ctx(0))); // count → 1
    expect(ordered.state.players.p1?.resources.metal).toBe(97); // −3
    const done = okAdvance(kernel.advanceTo(ordered.state, ctx(0))); // drone builds instantly
    expect(done.state.planets.A?.garrison).toEqual([{ unit: 'drone', count: 3 }]); // 2 + 1
  });
});

describe('construction module — a space-domain hull needs a standing shipyard', () => {
  it('rejects unit.build for a space-domain unit with no shipyard/spaceport on the planet', () => {
    const kernel = createKernel([constructionModule]);
    const st = stateWith({ players: [player('p1', { metal: 100 })], planets: [planet('A', 'p1')] });
    const r = kernel.applyAction(st, build('cruiser'), ctx(0));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.code).toBe('E_NO_SHIPYARD');
  });

  it('a destroyed (hp<=0) shipyard does not count as standing', () => {
    const kernel = createKernel([constructionModule]);
    const a = planet('A', 'p1', ['shipyard']);
    a.buildings[0]!.hp = 0;
    const st = stateWith({ players: [player('p1', { metal: 100 })], planets: [a] });
    const r = kernel.applyAction(st, build('cruiser'), ctx(0));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.code).toBe('E_NO_SHIPYARD');
  });

  it('ground-domain units never need a shipyard (but DO need their own facility)', () => {
    const kernel = createKernel([constructionModule]);
    const st = stateWith({ players: [player('p1', { metal: 100 })], planets: [planet('A', 'p1', ['barracks'])] });
    const r = okApply(kernel.applyAction(st, build('militia'), ctx(0)));
    expect(r.ok).toBe(true);
  });

  it('a shipyard unlocks every space-domain unit on that planet, not just the one that built it', () => {
    const kernel = createKernel([constructionModule]);
    const st = stateWith({
      players: [player('p1', { metal: 100 })],
      planets: [planet('A', 'p1', ['shipyard'])],
    });
    expect(okApply(kernel.applyAction(st, build('cruiser'), ctx(0))).ok).toBe(true);
    expect(okApply(kernel.applyAction(st, build('drone'), ctx(0))).ok).toBe(true);
  });
});

describe('construction module — ROS-1.1: пехота из казарм, техника с завода', () => {
  // Заказ владельца: наземные войска делятся на два рода, и здание у каждого своё.
  // До этого оба здания несли ОДИН флаг `enablesGroundConstruction`, поэтому казарма
  // строила танки, а завод — пехоту; комментарий в редьюсере обещал разделение,
  // которого в коде не было.
  const kernel = createKernel([constructionModule]);
  const withBuildings = (...buildings: string[]): GameState =>
    stateWith({ players: [player('p1', { metal: 100 })], planets: [planet('A', 'p1', buildings)] });

  it('казарма строит пехоту', () => {
    expect(okApply(kernel.applyAction(withBuildings('barracks'), build('militia'), ctx(0))).ok).toBe(
      true,
    );
  });

  it('казарма НЕ строит технику — E_NO_FACTORY', () => {
    expect(errCode(kernel.applyAction(withBuildings('barracks'), build('tank'), ctx(0)))).toBe(
      'E_NO_FACTORY',
    );
  });

  it('завод строит технику', () => {
    expect(okApply(kernel.applyAction(withBuildings('factory'), build('tank'), ctx(0))).ok).toBe(
      true,
    );
  });

  it('завод НЕ строит пехоту — E_NO_BARRACKS', () => {
    expect(errCode(kernel.applyAction(withBuildings('factory'), build('militia'), ctx(0)))).toBe(
      'E_NO_BARRACKS',
    );
  });

  it('мир с обоими зданиями строит оба рода', () => {
    const st = withBuildings('barracks', 'factory');
    expect(okApply(kernel.applyAction(st, build('militia'), ctx(0))).ok).toBe(true);
    expect(okApply(kernel.applyAction(st, build('tank'), ctx(0))).ok).toBe(true);
  });

  it('разрушенное здание (hp<=0) не считается стоящим', () => {
    const st = withBuildings('factory');
    st.planets.A!.buildings[0]!.hp = 0;
    expect(errCode(kernel.applyAction(st, build('tank'), ctx(0)))).toBe('E_NO_FACTORY');
  });

  it('способность может открыть АПГРЕЙД: мастерская даёт технику только со 2-го уровня', () => {
    expect(errCode(kernel.applyAction(withBuildings('workshop'), build('tank'), ctx(0)))).toBe(
      'E_NO_FACTORY',
    );
    const second = withBuildings('workshop');
    second.planets.A!.buildings[0]!.level = 2;
    expect(okApply(kernel.applyAction(second, build('tank'), ctx(0))).ok).toBe(true);
  });
});

describe('construction module — вместимость ангара может открываться АПГРЕЙДОМ', () => {
  // Регрессия из времён флага ангара: схема знала способность только у самого здания,
  // zod отбрасывал её в уровне, гейт читал базовый def — и юнит был непостроим на любом
  // уровне. `shuttleBay` наследует ту же опасность, поэтому наследует и сторожа.
  const yard = (level: number): Planet => ({
    ...planet('A', 'p1'),
    buildings: [{ type: 'airbase', level, hp: 100 }],
  });
  const order = (level: number) =>
    createKernel([constructionModule]).applyAction(
      stateWith({ players: [player('p1', { metal: 400, credits: 200 })], planets: [yard(level)] }),
      build('interceptor'),
      ctx(0),
    );

  it('первый уровень вместимости НЕ даёт — ангара там ещё нет', () => {
    const r = order(1);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.code).toBe('E_NO_PORT');
  });

  it('второй уровень открывает челноки', () => {
    expect(order(2).ok).toBe(true);
  });

  it('третий уровень вместимости не теряет', () => {
    expect(order(3).ok).toBe(true);
  });
});

describe('construction module — челнок строится ТОЛЬКО в космопорте (SHU-1.1)', () => {
  it('нет порта — постройка челнока отбивается E_NO_PORT', () => {
    const kernel = createKernel([constructionModule]);
    const st = stateWith({ players: [player('p1', { metal: 200 })], planets: [planet('A', 'p1', ['factory'])] });
    const r = kernel.applyAction(st, build('interceptor'), ctx(0));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.code).toBe('E_NO_PORT');
  });

  it('ВЕРФЬ БЕЗ ВМЕСТИМОСТИ ЧЕЛНОК НЕ ДАЁТ: он живёт в порту, а не на стапеле', () => {
    const kernel = createKernel([constructionModule]);
    const st = stateWith({ players: [player('p1', { metal: 200 })], planets: [planet('A', 'p1', ['shipyard'])] });
    const r = kernel.applyAction(st, build('interceptor'), ctx(0));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.code).toBe('E_NO_PORT');
  });

  it('космопорт открывает постройку челнока', () => {
    const kernel = createKernel([constructionModule]);
    const st = stateWith({
      players: [player('p1', { metal: 400, credits: 200 })],
      planets: [planet('A', 'p1', ['spaceport'])],
    });
    expect(okApply(kernel.applyAction(st, build('interceptor'), ctx(0))).ok).toBe(true);
  });

  it('завод по-прежнему НЕ открывает обычные корабли (нужна верфь)', () => {
    const kernel = createKernel([constructionModule]);
    const st = stateWith({
      players: [player('p1', { metal: 200, credits: 100 })],
      planets: [planet('A', 'p1', ['factory'])],
    });
    const r = kernel.applyAction(st, build('cruiser'), ctx(0));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.code).toBe('E_NO_SHIPYARD');
  });

  it('РАЗРУШЕННЫЙ (hp<=0) порт вместимости не даёт', () => {
    const kernel = createKernel([constructionModule]);
    const a = planet('A', 'p1', ['spaceport']);
    a.buildings[0]!.hp = 0;
    const st = stateWith({ players: [player('p1', { metal: 400, credits: 200 })], planets: [a] });
    const r = kernel.applyAction(st, build('interceptor'), ctx(0));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.code).toBe('E_NO_PORT');
  });
});

describe('construction module — fail-secure validation (OWASP A01/A10)', () => {
  const base = () =>
    stateWith({ players: [player('p1', { metal: 100 })], planets: [planet('A', 'p1')] });

  it('queues an unaffordable building and charges nothing', () => {
    const kernel = createKernel([constructionModule]);
    const st = stateWith({ players: [player('p1', { metal: 10 })], planets: [planet('A', 'p1')] });
    const r = kernel.applyAction(st, construct('mine'), ctx(0)); // mine costs 50
    const queued = okApply(r).state;
    expect(queued.planets.A?.buildQueue?.[0]?.building).toBe('mine');
    expect(queued.players.p1?.resources.metal).toBe(10);
  });

  it('rejects building on a planet you do not own', () => {
    const kernel = createKernel([constructionModule]);
    const st = stateWith({
      players: [player('p1', { metal: 100 })],
      planets: [planet('A', 'p2')],
    });
    expect(errCode(kernel.applyAction(st, construct('mine'), ctx(0)))).toBe('E_FORBIDDEN');
  });

  it('rejects unknown buildings and units', () => {
    const kernel = createKernel([constructionModule]);
    expect(errCode(kernel.applyAction(base(), construct('starbase'), ctx(0)))).toBe(
      'E_UNKNOWN_BUILDING',
    );
    expect(errCode(kernel.applyAction(base(), build('titan', 1), ctx(0)))).toBe('E_UNKNOWN_UNIT');
  });

  it('rejects missing planets and malformed payloads', () => {
    const kernel = createKernel([constructionModule]);
    expect(errCode(kernel.applyAction(base(), construct('mine', 'ZZZ'), ctx(0)))).toBe(
      'E_NO_PLANET',
    );
    expect(errCode(kernel.applyAction(base(), { ...construct('mine'), payload: {} }, ctx(0)))).toBe(
      'E_BAD_PAYLOAD',
    );
    expect(errCode(kernel.applyAction(base(), build('cruiser', 0), ctx(0)))).toBe('E_BAD_PAYLOAD');
    expect(errCode(kernel.applyAction(base(), build('cruiser', 1.5), ctx(0)))).toBe(
      'E_BAD_PAYLOAD',
    );
    expect(errCode(kernel.applyAction(base(), build('cruiser', -2), ctx(0)))).toBe('E_BAD_PAYLOAD');
  });

  it('does not mutate the input state', () => {
    const kernel = createKernel([constructionModule]);
    const st = deepFreeze(base());
    okApply(kernel.applyAction(st, construct('mine'), ctx(0)));
    expect(st.players.p1?.resources.metal).toBe(100); // frozen input untouched
  });
});

describe('construction module — real-time integrity', () => {
  it('forfeits the reinforcement if the planet is captured before completion', () => {
    const kernel = createKernel([constructionModule]);
    const st = stateWith({
      players: [player('p1', { metal: 100 })],
      planets: [planet('A', 'p1', ['shipyard'])],
    });
    const ordered = okApply(kernel.applyAction(st, build('cruiser', 2), ctx(0)));
    expect(ordered.state.players.p1?.resources.metal).toBe(90); // only the active hull was charged

    // Enemy captures planet A before the build finishes.
    const captured: GameState = {
      ...ordered.state,
      planets: {
        ...ordered.state.planets,
        A: { ...ordered.state.planets.A!, owner: 'p2' },
      },
    };
    const done = okAdvance(kernel.advanceTo(captured, ctx(2 * HOUR)));
    expect(done.state.planets.A?.garrison).toEqual([]); // never reinforced the captor
    expect(done.events.map((e) => e.type)).not.toContain('unit.built');
  });

  it('scales the build time by the match timeScale', () => {
    const kernel = createKernel([constructionModule]);
    const st = stateWith({ players: [player('p1', { metal: 100 })], planets: [planet('A', 'p1')] });
    // timeScale ×2 → a 4h mine finishes in 2h of real time.
    const ordered = okApply(kernel.applyAction(st, construct('mine'), ctx(0, 2)));
    const early = okAdvance(kernel.advanceTo(ordered.state, ctx(2 * HOUR - 1, 2)));
    expect(early.state.planets.A?.buildings).toEqual([]);
    const done = okAdvance(kernel.advanceTo(early.state, ctx(2 * HOUR, 2)));
    expect(done.state.planets.A?.buildings).toEqual([expect.objectContaining({ type: 'mine', level: 1, hp: 0 })]);
  });
});

describe('construction module — building levels and upgrades', () => {
  function withFort(level: number, hp: number): GameState {
    const a = planet('A', 'p1');
    a.buildings = [{ type: 'fort', level, hp }];
    return stateWith({ players: [player('p1', { metal: 100, credits: 100 })], planets: [a] });
  }

  it('upgrades a building to the next level, charging the next-level cost', () => {
    const kernel = createKernel([constructionModule]);
    const st = withFort(1, 30);

    const ordered = okApply(kernel.applyAction(st, upgrade('fort'), ctx(0)));
    expect(ordered.state.players.p1?.resources.metal).toBe(60); // −40 (level-2 cost)
    expect(ordered.state.planets.A?.buildings).toEqual([expect.objectContaining({ type: 'fort', level: 1, hp: 30 })]); // not yet

    const done = okAdvance(kernel.advanceTo(ordered.state, ctx(2 * HOUR))); // level-2 takes 2h
    expect(done.state.planets.A?.buildings).toEqual([expect.objectContaining({ type: 'fort', level: 2, hp: 60 })]);
    expect(done.events.map((e) => e.type)).toContain('building.upgraded');
  });

  it('rejects upgrading past max level or a building that is not there', () => {
    const kernel = createKernel([constructionModule]);
    expect(errCode(kernel.applyAction(withFort(2, 60), upgrade('fort'), ctx(0)))).toBe(
      'E_MAX_LEVEL',
    );
    const empty = stateWith({
      players: [player('p1', { metal: 100 })],
      planets: [planet('A', 'p1')],
    });
    expect(errCode(kernel.applyAction(empty, upgrade('fort'), ctx(0)))).toBe('E_NO_BUILDING');
  });

  it('rejects constructing a second building of the same type', () => {
    const kernel = createKernel([constructionModule]);
    const a = planet('A', 'p1');
    a.buildings = [{ type: 'mine', level: 1, hp: 0 }];
    const st = stateWith({ players: [player('p1', { metal: 100 })], planets: [a] });
    expect(errCode(kernel.applyAction(st, construct('mine'), ctx(0)))).toBe('E_ALREADY_BUILT');
  });

  // --- RULES-2: лимит экземпляров объявляют ДАННЫЕ ---------------------------
  // «Одно здание такого типа на мир» было строкой в редьюсере; теперь это поле
  // maxPerPlanet с дефолтом 1. Проверяем ровно то, ради чего переезд: поведение
  // следует объявленному числу, а не остаётся зашитым.
  // Проверяем не «приказ принят», а «здание ПОЯВИЛОСЬ»: приказ проходит через один
  // барьер, а достраивает здание другой — обработчик construction.complete. Первая
  // версия этого теста останавливалась на `r.ok` и пропустила ровно такую дыру:
  // заказ принимался по данным, а завершение резало по зашитому «уже есть», и
  // оплаченное здание молча исчезало. Тест обязан доходить до итога.
  it('второй экземпляр РЕАЛЬНО достраивается, если каталог объявил maxPerPlanet: 2', () => {
    const kernel = createKernel([constructionModule]);
    const a = planet('A', 'p1');
    a.buildings = [{ type: 'turret', level: 1, hp: 0 }];
    const st = stateWith({ players: [player('p1', { metal: 100 })], planets: [a] });
    const ordered = okApply(kernel.applyAction(st, construct('turret'), ctx(0)));
    const done = okAdvance(kernel.advanceTo(ordered.state, ctx(HOUR))); // turret: 1 час
    const turrets = done.state.planets.A?.buildings.filter((b) => b.type === 'turret');
    expect(turrets).toHaveLength(2);
  });

  // Обратная сторона того же барьера: с дефолтным лимитом 1 дубль завершения не
  // должен построить второе здание (идемпотентность повторного/переигранного события).
  it('при дефолтном лимите повторное завершение НЕ строит второй экземпляр', () => {
    const kernel = createKernel([constructionModule]);
    const st = stateWith({
      players: [player('p1', { metal: 100 })],
      planets: [planet('A', 'p1')],
    });
    const ordered = okApply(kernel.applyAction(st, construct('mine'), ctx(0)));
    // два одинаковых завершения в очереди — второе обязано стать no-op
    const twice = {
      ...ordered.state,
      scheduled: [...ordered.state.scheduled, ...ordered.state.scheduled],
    };
    const done = okAdvance(kernel.advanceTo(twice, ctx(4 * HOUR))); // mine: 4 часа
    expect(done.state.planets.A?.buildings.filter((b) => b.type === 'mine')).toHaveLength(1);
  });

  it('третий экземпляр всё же отбивается — лимит именно тот, что в данных', () => {
    const kernel = createKernel([constructionModule]);
    const a = planet('A', 'p1');
    a.buildings = [
      { type: 'turret', level: 1, hp: 0 },
      { type: 'turret', level: 1, hp: 0 },
    ];
    const st = stateWith({ players: [player('p1', { metal: 100 })], planets: [a] });
    expect(errCode(kernel.applyAction(st, construct('turret'), ctx(0)))).toBe('E_ALREADY_BUILT');
  });

  // TT-5.2: чудо одно на ИГРОКА — второй мир его не заложит, пока первое стоит, строится,
  // ждёт в очереди или на паузе; у соседа свой лимит.
  it('maxPerPlayer: второе чудо на другом мире отбивается E_PLAYER_LIMIT', () => {
    const kernel = createKernel([constructionModule]);
    const st = stateWith({
      players: [player('p1', { metal: 100 }), player('p2', { metal: 100 })],
      planets: [planet('A', 'p1'), planet('B', 'p1'), planet('C', 'p2')],
    });
    const first = okApply(kernel.applyAction(st, construct('forge', 'A'), ctx(0)));
    expect(errCode(kernel.applyAction(first.state, construct('forge', 'B'), ctx(0)))).toBe('E_PLAYER_LIMIT');
    const built = okAdvance(kernel.advanceTo(first.state, ctx(HOUR)));
    expect(errCode(kernel.applyAction(built.state, construct('forge', 'B'), ctx(HOUR)))).toBe('E_PLAYER_LIMIT');
    okApply(kernel.applyAction(built.state, construct('forge', 'C', 'p2'), ctx(HOUR)));
  });

  it('maxPerPlayer: чудо на ПОТЕРЯННОМ мире лимит освобождает', () => {
    const kernel = createKernel([constructionModule]);
    const lost = planet('A', 'p2', ['forge']);
    const st = stateWith({ players: [player('p1', { metal: 100 })], planets: [lost, planet('B', 'p1')] });
    okApply(kernel.applyAction(st, construct('forge', 'B'), ctx(0)));
  });

  // RULES-2.1: upgrade addresses a SPECIFIC instance by uid when maxPerPlanet > 1.
  it('upgrade по uid адресует конкретный экземпляр (maxPerPlanet > 1)', () => {
    const kernel = createKernel([constructionModule]);
    const a = planet('A', 'p1');
    // f1 is level 2 (max), f2 is level 1 (can upgrade to 2).
    // Without uid, find-by-type hits f1 first → E_MAX_LEVEL.
    // With uid='f2', it finds f2 → upgrade succeeds.
    a.buildings = [
      { uid: 'f1', type: 'fort', level: 2, hp: 60 },
      { uid: 'f2', type: 'fort', level: 1, hp: 30 },
    ];
    const st = stateWith({ players: [player('p1', { metal: 100, credits: 50 })], planets: [a] });
    const r = kernel.applyAction(
      st,
      { id: 's:p1:1', type: 'building.upgrade', playerId: 'p1', payload: { planetId: 'A', building: 'fort', uid: 'f2' }, issuedAt: 0 },
      ctx(0),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      // The scheduled completion should target uid 'f2', not 'f1'
      const upgradeEvent = r.state.scheduled.find((e) => e.type === 'construction.complete');
      expect(upgradeEvent?.payload).toMatchObject({ uid: 'f2', level: 2 });
    }
  });
});

describe('construction module — buildings in combat (GDD §7.4)', () => {
  const roundDamage = (r: AdvanceResult): number => {
    if (!r.ok) throw new Error(r.code);
    const ev = r.events.find((e) => e.type === 'combat.round');
    return (ev?.payload as { dmgToDefender: number }).dmgToDefender;
  };

  it('a fortress reduces the damage the garrison takes (combat.damage hook)', () => {
    const kernel = createKernel([combatModule, constructionModule]);
    const plain = kernel.advanceTo(groundBattle(), ctx(HOUR));
    const fortified = kernel.advanceTo(
      groundBattle([{ type: 'fort', level: 1, hp: 30 }]),
      ctx(HOUR),
    );
    expect(roundDamage(plain)).toBeCloseTo(20); // 4 × attack 5, no reduction
    // Доля защиты мира (решение владельца 2026-09-26): форт 0.5 срезает ровно половину.
    expect(roundDamage(fortified)).toBeCloseTo(20 * (1 - 0.5), 5);
  });

  it('wears down and destroys buildings under assault', () => {
    const kernel = createKernel([combatModule, constructionModule]);
    const r = okAdvance(
      kernel.advanceTo(groundBattle([{ type: 'fort', level: 1, hp: 5 }]), ctx(HOUR)),
    );
    expect(r.state.planets.A?.buildings).toEqual([]); // structure leveled in one round
    expect(r.events.map((e) => e.type)).toContain('building.destroyed');
  });

  it('still wears buildings on the round that ENDS the battle (deferred-event safety)', () => {
    // A lone drone (6 HP) dies to 4 cruisers (20 dmg) in round 1, so the battle
    // resolves and the planet is captured the same round combat.round fires. The
    // structure must still take its damage even though the battle is already gone.
    const kernel = createKernel([combatModule, constructionModule]);
    const r = okAdvance(
      kernel.advanceTo(groundBattle([{ type: 'fort', level: 1, hp: 5 }], 1), ctx(HOUR)),
    );
    expect(r.state.planets.A?.owner).toBe('p1'); // captured in round 1
    expect(r.state.planets.A?.buildings).toEqual([]); // …and the fort still fell
    expect(r.events.map((e) => e.type)).toContain('building.destroyed');
  });
});

describe('construction module — double-spend prevention (bug fix)', () => {
  it('rejects a duplicate building.construct while the first is still pending', () => {
    const kernel = createKernel([constructionModule]);
    const st = stateWith({ players: [player('p1', { metal: 200 })], planets: [planet('A', 'p1')] });
    const first = okApply(kernel.applyAction(st, construct('mine'), ctx(0)));
    expect(first.state.players.p1?.resources.metal).toBe(150); // charged once

    const second = kernel.applyAction(first.state, { ...construct('mine'), id: 's:p1:2' }, ctx(0));
    expect(errCode(second)).toBe('E_ALREADY_QUEUED');
    // Treasury unchanged after rejection.
    expect(first.state.players.p1?.resources.metal).toBe(150);
  });

  it('rejects a duplicate building.upgrade while the first is still pending', () => {
    const kernel = createKernel([constructionModule]);
    const a = planet('A', 'p1');
    a.buildings = [{ type: 'fort', level: 1, hp: 30 }];
    const st = stateWith({
      players: [player('p1', { metal: 200, credits: 100 })],
      planets: [a],
    });
    const first = okApply(kernel.applyAction(st, upgrade('fort'), ctx(0)));
    expect(first.state.players.p1?.resources.metal).toBe(160); // charged once

    const second = kernel.applyAction(first.state, { ...upgrade('fort'), id: 's:p1:2' }, ctx(0));
    expect(errCode(second)).toBe('E_ALREADY_QUEUED');
    expect(first.state.players.p1?.resources.metal).toBe(160);
  });

  it('allows building.construct after the pending one completes', () => {
    const kernel = createKernel([constructionModule]);
    const st = stateWith({
      players: [player('p1', { metal: 200, credits: 100 })],
      planets: [planet('A', 'p1')],
    });
    const first = okApply(kernel.applyAction(st, construct('mine'), ctx(0)));
    // Complete the first build.
    const done = okAdvance(kernel.advanceTo(first.state, ctx(4 * HOUR)));
    expect(done.state.planets.A?.buildings).toHaveLength(1);
    // Now a second construct of a DIFFERENT building should succeed (mine already built).
    const second = okApply(
      kernel.applyAction(done.state, { ...construct('fort'), id: 's:p1:2' }, ctx(4 * HOUR)),
    );
    expect(second.state.players.p1?.resources.metal).toBe(130); // 150 − 20 for fort
  });
});
