import { describe, it, expect } from 'vitest';
import { createKernel } from '../kernel/kernel';
import type { GameModule } from '../kernel/module';
import { heroModule, type HeroEffect } from './hero';
import { movementModule } from './movement';
import { combatModule } from './combat';
import {
  createInitialState,
  type Fleet,
  type GameState,
  type Hero,
  type Planet,
  type Player,
} from '../state/gameState';
import { parseGameData, type GameData } from '../data/schemas';
import type { Action, AdvanceResult, ApplyResult, Context } from '../action/types';
import { deepFreeze } from '../util/clone';
import { setStance } from '../state/diplomacy';
import { sumUnitStat } from '../util/stacks';
import { visibleState } from '../state/visibility';
import { isCorridorEdge } from '../state/corridor';

const data: GameData = parseGameData({
  version: '0.1.0',
  resources: ['metal'],
  units: {
    scout: { faction: 'x', stats: { attack: 1, defense: 1, speed: 10, hp: 6 } },
    warship: { faction: 'x', stats: { attack: 20, defense: 20, speed: 5, hp: 200 }, line: 'front' },
    // The projection hero: tanky, no offence of its own — its value is the fleet aura.
    // HPR-1.5.2: its hull carries the same typed bays every other hull does.
    hero: {
      faction: 'x',
      stats: { attack: 0, defense: 0, speed: 5, hp: 120 },
      line: 'front',
      traits: ['hero'],
      slots: { weapon: 1, defense: 1, utility: 1 },
    },
    // SM-3.7b: летящая ракета — отряд из юнита с трейтом `missile`.
    missile: {
      faction: 'neutral',
      stats: { attack: 0, defense: 0, speed: 0, hp: 12 },
      traits: ['immobile', 'issued', 'missile'],
    },
  },
  // HPR-1.5.2 module catalog: one per category, a SECOND utility (to prove the bay is
  // bounded and that the main hero's bonus bay opens it), and a hull-locked one.
  modules: {
    gun: { name: 'Gun', slot: 'weapon', tag: 'vertical', effects: { stats: { attack: 4 } }, cost: { metal: 60 } },
    plate: { name: 'Plate', slot: 'defense', tag: 'vertical', effects: { stats: { hp: 12 } }, cost: { metal: 50 } },
    bay: { name: 'Bay', slot: 'utility', tag: 'horizontal', effects: { stats: { cargoCapacity: 6 } }, cost: { metal: 45 }, allowed: { domain: 'space' } },
    bay2: { name: 'Bay II', slot: 'utility', tag: 'horizontal', effects: { stats: { cargoCapacity: 4 } }, cost: { metal: 40 } },
    scout_eye: { name: 'Scout Eye', slot: 'utility', tag: 'horizontal', effects: { stats: { radarRange: 90 } }, cost: { metal: 30 }, allowed: { units: ['scout'] } },
  },
  factions: {},
  buildings: { mine: { name: 'Mine', produces: { metal: 10 } } },
  events: {},
  sectorKinds: {
    planet: { scoreValue: 50, capturable: true, buildable: true, orbit: true },
    // A depleted planet is re-claimable and metal-rich, but worth only the flat 10.
    dead_world: { scoreValue: 10, capturable: true, buildable: true, orbit: true },
  },
  planetTypes: {
    terran: { productionBonus: 0, defenseBonus: 0.1 },
    dead_world: { productionBonus: 0, productionByResource: { metal: 0.3 }, defenseBonus: 0 },
  },
  // HERO-4 catalog: the two built-in effect types, a costly custom type, an unwired type,
  // and a params-tuned lane with NO range (falls back to the engine constant, never ∞).
  heroAbilities: {
    corridor: {
      name: 'Коридор',
      type: 'temp_lane',
      cooldownHours: 12,
      range: 300,
      params: { tier: 1 },
    },
    // Общий коридор (ступень 3): ступень — параметр данных способности.
    open_corridor: {
      name: 'Общий коридор',
      type: 'temp_lane',
      cooldownHours: 12,
      range: 300,
      params: { tier: 3 },
    },
    annihilate: { name: 'Аннигиляция', type: 'annihilate', cooldownHours: 48, range: 500 },
    burst: { name: 'Burst', type: 'test_burst', cooldownHours: 10, cost: { metal: 50 } },
    ghost: { name: 'Ghost', type: 'unwired_type' },
    // HERO-8 spawn-gate markers: carried (not cast) abilities widening hero.spawn.
    boarding: { name: 'Boarding', type: 'spawn_fleet' },
    landing: { name: 'Landing', type: 'spawn_allied' },
    warp: {
      name: 'Warp',
      type: 'temp_lane',
      cooldownHours: 1,
      params: { durationHours: 2, speedBonus: 0.25 },
    },
  },
  // HERO-3: an archetype whose ship is a concrete hull (spawn resolves the unit).
  heroes: {
    raider: { name: 'Raider', branch: 'transhuman', ship: { unit: 'warship' }, slots: 2 },
  },
  // HPR-1.2: лестница редкости → бюджет НАДЕТЫХ скиллов. Без неё `heroSkillSlots`
  // честно падает на базовый дефолт в один слот, и тест про «у rare их два» врал бы.
  heroGrades: {
    common: { name: 'Common', skillSlots: 1 },
    rare: { name: 'Rare', skillSlots: 2 },
    // HPR-1.5.2 (§0.38): железо у героев одинаковое — его даёт корпус, — и только
    // основной герой несёт на один отсек больше. Дельта, а не полный бюджет.
    main: { name: 'Main', skillSlots: 4, moduleSlots: { utility: 1 } },
  },
  // HERO-5 catalog: one passive per scope for each wired hook.
  heroPassives: {
    swift: { name: 'Swift', hook: 'fleet.speed', scope: 'heroFleet', params: { bonus: 0.1 } },
    // PVR-6.16: a SLOTTED passive — works only while worn in a skill slot.
    rush: {
      name: 'Rush',
      hook: 'fleet.speed',
      scope: 'heroFleet',
      slotted: true,
      params: { bonus: 0.1 },
    },
    herald: {
      name: 'Herald',
      hook: 'fleet.speed',
      scope: 'ownFleetsNear',
      params: { bonus: 0.2, radius: 10 },
    },
    warcry: {
      name: 'Warcry',
      hook: 'combat.damage',
      scope: 'ownFleetsNear',
      params: { bonus: 0.5, radius: 300 },
    },
  },
});
const HOUR = 3_600_000;
const ctx = (now: number): Context => ({ now, data });

function player(id: string): Player {
  return { id, name: id, faction: 'x', status: 'active', resources: {} };
}
function planet(
  id: string,
  owner: string | null,
  x: number,
  y: number,
  links: string[],
  kind: string,
): Planet {
  return {
    id,
    owner,
    position: { x, y },
    links,
    kind,
    planetType: kind === 'dead_world' ? 'dead_world' : 'terran',
    resources: {},
    buildings: [],
    garrison: [],
    traits: [],
  };
}
function fleet(id: string, owner: string, location: string): Fleet {
  return {
    id,
    owner,
    location,
    movement: null,
    units: [{ unit: 'scout', count: 1 }],
    traits: [],
  };
}
function act(type: string, playerId: string, payload: unknown, seq = 1): Action {
  return { id: `s:${playerId}:${seq}`, type, playerId, payload, issuedAt: 0 };
}
function okApply(r: ApplyResult): ApplyResult & { ok: true } {
  if (!r.ok) throw new Error(`apply failed: ${r.code}`);
  return r;
}
function okAdvance(r: AdvanceResult): AdvanceResult & { ok: true } {
  if (!r.ok) throw new Error(`advance failed: ${r.code}`);
  return r;
}
function errCode(r: ApplyResult): string {
  if (r.ok) throw new Error('expected rejection, got ok');
  return r.code;
}
/** state.heroes is instance-keyed; tests read a player's hero by owner. */
function heroOf(s: GameState, owner: string) {
  return Object.values(s.heroes ?? {}).find((h) => h.owner === owner);
}

/**
 * A→B is a real 30-unit lane (both p1's). C(400,0) is p2's, unlinked, within
 * path range (600) and annihilate range (500). F(700,0) is p2's, out of both.
 * Only p1 has a hero, parked at A.
 */
function world(): GameState {
  const s = createInitialState({ seed: 'hero', version: { data: '0.1.0', manifest: '1' } });
  return {
    ...s,
    players: { p1: player('p1'), p2: player('p2') },
    planets: {
      A: planet('A', 'p1', 0, 0, ['B'], 'planet'),
      B: planet('B', 'p1', 30, 0, ['A'], 'planet'),
      C: planet('C', 'p2', 250, 0, [], 'planet'),
      F: planet('F', 'p2', 700, 0, [], 'planet'),
    },
    // Deployed (BF-24): an undeployed reserve can no longer act from the bench.
    heroes: { 'hero:p1': { id: 'hero:p1', owner: 'p1', location: 'A', cooldowns: {}, alive: true } },
  };
}

/**
 * The same world where p1's hero CARRIES the corridor ability — the only way to open a
 * corridor since HERO-CORRIDOR-СПЕКА retired the legacy `hero.path.create` action (it
 * read the engine constants while `hero.ability` read the catalogue: two sets of numbers
 * for one corridor). `open` gives the hero the shared (tier 3) corridor instead.
 */
function corridorWorld(open = false): GameState {
  const s = world();
  const hero = s.heroes!['hero:p1']!;
  hero.abilities = [open ? 'open_corridor' : 'corridor'];
  hero.archetype = 'raider';
  return s;
}
const corridor = (to: string, seq = 1, abilityId = 'corridor'): Action =>
  act('hero.ability', 'p1', { heroId: 'hero:p1', abilityId, target: to }, seq);
const openCorridor = (to: string, seq = 1): Action => corridor(to, seq, 'open_corridor');

describe('HERO-CORRIDOR — чужой личный коридор в тумане', () => {
  const kernel = createKernel([heroModule, movementModule]);

  it('сопернику не видны ни лейн, ни добавленное им ребро, ни прирост topology', () => {
    const before = visibleState(corridorWorld(), 'p2', data);
    const s = okApply(kernel.applyAction(corridorWorld(), corridor('C'), ctx(0))).state;
    const rival = visibleState(s, 'p2', data);
    expect(rival.tempLanes).toBeUndefined();
    expect(rival.planets.A?.links).toEqual(['B']);
    expect(rival.planets.C?.links).toEqual([]);
    expect(rival.topology).toBe(before.topology); // открытие коридора не выдаёт себя

    const own = visibleState(s, 'p1', data);
    expect(own.tempLanes).toHaveLength(1);
    expect(own.planets.A?.links).toContain('C');
    expect(own.topology).not.toBe(rival.topology); // кэш дорог владельца перестроится
  });

  it('общий коридор (ступень 3) виден всем: по нему идёт и соперник', () => {
    const base = corridorWorld(true);
    const s = okApply(kernel.applyAction(base, openCorridor('C'), ctx(0))).state;
    const rival = visibleState(s, 'p2', data);
    expect(rival.tempLanes).toHaveLength(1);
    expect(rival.planets.C?.links).toContain('A');
  });

  it('свой коридор поверх ребра скрытого чужого: ребро остаётся коридорным, как у сервера', () => {
    // BAL-19: клиент считает лимит управления и запрет стоянки по проекции. Ребро A–C добавил
    // скрытый коридор p1, поэтому коридор p2 по тому же ребру ребра не добавлял.
    const s = okApply(kernel.applyAction(corridorWorld(), corridor('C'), ctx(0))).state;
    const mine = s.tempLanes![0]!;
    s.tempLanes!.push({ ...mine, id: 'lane:p2', owner: 'p2', heroId: 'hero:p2', from: 'C', to: 'A', addedLink: false });
    const rival = visibleState(s, 'p2', data);
    expect(rival.planets.A?.links).toContain('C');
    expect(rival.tempLanes).toEqual([expect.objectContaining({ id: 'lane:p2', addedLink: true })]);
    expect(isCorridorEdge(s, 'A', 'C')).toBe(true);
    expect(isCorridorEdge(rival, 'A', 'C')).toBe(true);
    expect(s.tempLanes![1]!.addedLink).toBe(false); // мир проекция не трогает
  });
});

describe('AUD-18 — наследных действий героя больше нет', () => {
  const kernel = createKernel([heroModule]);

  it('`hero.move` и `planet.annihilate` ядро не знает — и состояние не трогает', () => {
    // Оба адресовали «первого героя игрока по id» — модель одного героя на игрока.
    // Резервного героя поднимает там, где выбрал игрок, `hero.spawn`; аннигиляция идёт
    // только через `hero.ability` (тесты этого пути — в блоке аннигиляции ниже).
    const st = deepFreeze(world());
    expect(errCode(kernel.applyAction(st, act('hero.move', 'p1', { to: 'B' }), ctx(0)))).toBe(
      'E_UNKNOWN_ACTION',
    );
    expect(
      errCode(kernel.applyAction(st, act('planet.annihilate', 'p1', { planetId: 'C' }), ctx(0))),
    ).toBe('E_UNKNOWN_ACTION');
    expect(heroOf(st, 'p1')?.location).toBe('A');
    expect(st.planets.C?.kind).not.toBe('dead_world');
  });
});

describe('hero — temp public lane (path.create / expire)', () => {
  const kernel = createKernel([heroModule]);

  it('cannot open a corridor to an isolated province', () => {
    const st = corridorWorld();
    st.planets.C!.kind = 'black_hole';
    const context = ctx(0);
    context.data = { ...context.data, sectorKinds: { ...context.data.sectorKinds,
      black_hole: { ...context.data.sectorKinds.planet!, traversable: false },
    } };
    const r = kernel.applyAction(st, corridor('C'), context);
    expect(errCode(r)).toBe('E_WRONG_SECTOR');
    expect(st.planets.A!.links).not.toContain('C');
  });

  it('opens a routable lane: links both ways, bumps topology, schedules expiry', () => {
    const r = okApply(kernel.applyAction(corridorWorld(), corridor('C'), ctx(0)));
    const s = r.state;
    expect(s.planets.A?.links).toContain('C');
    expect(s.planets.C?.links).toContain('A');
    expect(s.topology).toBe(1); // bumped from undefined→0→1
    expect(s.tempLanes).toHaveLength(1);
    const lane = s.tempLanes![0]!;
    expect(lane).toMatchObject({ owner: 'p1', from: 'A', to: 'C', addedLink: true });
    expect(lane.expiresAt).toBe(6 * HOUR); // PATH_DURATION_HOURS, timeScale 1
    expect(heroOf(s, 'p1')?.cooldowns.path).toBe(12 * HOUR); // PATH_COOLDOWN_HOURS
    expect(s.scheduled.some((e) => e.type === 'hero.path.expire')).toBe(true);
    expect(r.events.map((e) => e.type)).toContain('hero.path.created');
  });

  it('rejects same-location, out-of-range and cooldown', () => {
    // Same location: hero is at A, target A.
    expect(
      errCode(kernel.applyAction(corridorWorld(), corridor('A'), ctx(0))),
    ).toBe('E_SAME_LOCATION');
    // F is 700 units away (> 600).
    expect(
      errCode(kernel.applyAction(corridorWorld(), corridor('F'), ctx(0))),
    ).toBe('E_OUT_OF_RANGE');
    // A second lane while still on cooldown.
    const first = okApply(
      kernel.applyAction(corridorWorld(), corridor('C'), ctx(0)),
    );
    expect(
      errCode(kernel.applyAction(first.state, corridor('B', 2), ctx(0))),
    ).toBe('E_COOLDOWN');
  });

  it('expires on schedule: removes the lane and the link it added, bumps topology', () => {
    const created = okApply(
      kernel.applyAction(corridorWorld(), corridor('C'), ctx(0)),
    );
    const expired = okAdvance(kernel.advanceTo(created.state, ctx(6 * HOUR)));
    expect(expired.state.tempLanes).toHaveLength(0);
    expect(expired.state.planets.A?.links).not.toContain('C'); // added link withdrawn
    expect(expired.state.planets.C?.links).not.toContain('A');
    expect(expired.state.topology).toBe(2); // create (1) + expire (2)
    expect(expired.events.map((e) => e.type)).toContain('hero.path.expired');
  });

  it('the link leaves with the last lane on it, even when the lane that added it closes first', () => {
    const base = corridorWorld();
    base.heroes!['hero:p2'] = {
      id: 'hero:p2',
      owner: 'p2',
      location: 'A',
      cooldowns: {},
      alive: true,
      abilities: ['corridor'],
    };
    const first = okApply(kernel.applyAction(base, corridor('C'), ctx(0))).state;
    const over = act('hero.ability', 'p2', { heroId: 'hero:p2', abilityId: 'corridor', target: 'C' }, 2);
    const both = okApply(kernel.applyAction(first, over, ctx(HOUR))).state;
    const [added, later] = both.tempLanes!;
    expect([added!.addedLink, later!.addedLink]).toEqual([true, false]);
    // p1's lane closes first: p2's still runs over the edge and now holds it.
    const one = okAdvance(kernel.advanceTo(both, ctx(added!.expiresAt))).state;
    expect(one.tempLanes).toEqual([expect.objectContaining({ id: later!.id, addedLink: true })]);
    expect(one.planets.A?.links).toContain('C');
    const none = okAdvance(kernel.advanceTo(one, ctx(later!.expiresAt))).state;
    expect(none.tempLanes).toHaveLength(0);
    expect(none.planets.A?.links).not.toContain('C');
    expect(none.planets.C?.links).not.toContain('A');
  });

  it('on a pre-existing lane the link survives expiry (only owner-added links are withdrawn)', () => {
    // A↔B are already linked: the lane grants a bonus but adds no edge.
    const created = okApply(
      kernel.applyAction(corridorWorld(), corridor('B'), ctx(0)),
    );
    expect(created.state.tempLanes![0]!.addedLink).toBe(false);
    const expired = okAdvance(kernel.advanceTo(created.state, ctx(6 * HOUR)));
    expect(expired.state.tempLanes).toHaveLength(0);
    expect(expired.state.planets.A?.links).toContain('B'); // original lane untouched
  });
});

describe('hero — temp lane speed bonus (fleet.speed hook)', () => {
  // HERO-CORRIDOR. Прежняя редакция этого теста утверждала, что ВРАГ по коридору
  // проехать может — просто без ускорения. Она документировала ДЫРУ: `addLink` писал
  // ребро в общий граф, и коридор был проходим всем, чего никто не проектировал.
  // Теперь ступень решает, кому можно, и тест держит обе стороны правила.
  it('ЛИЧНЫЙ коридор (ступень 1): свой летит с ускорением, врагу маршрута НЕТ', () => {
    const kernel = createKernel([heroModule, movementModule]);
    const base = corridorWorld();
    base.fleets = { F1: fleet('F1', 'p1', 'A'), E1: fleet('E1', 'p2', 'A') };
    const laned = okApply(kernel.applyAction(base, corridor('C'), ctx(0)));
    // Право прохода — у флота, который несёт героя коридора.
    const heroId = laned.state.tempLanes![0]!.heroId!;
    laned.state.heroes![heroId]!.fleetId = 'F1';

    // Owner's fleet: 250 units at speed 10 × 1.5 = 15 → 60 000 000 ms.
    const own = okApply(kernel.applyAction(laned.state, act('fleet.move', 'p1', { fleetId: 'F1', to: 'C' }), ctx(0)));
    expect(own.state.fleets.F1?.movement?.arrivesAt).toBeCloseTo((250 / 15) * HOUR, 0);

    // Врагу ребра просто нет: A↔C соединял ТОЛЬКО этот личный коридор.
    const enemy = kernel.applyAction(laned.state, act('fleet.move', 'p2', { fleetId: 'E1', to: 'C' }), ctx(0));
    expect(enemy.ok ? null : enemy.code).toBe('E_NO_ROUTE');
  });

  it('ОДНОРАЗОВЫЙ коридор закрывается, когда армия с героем ПРИБЫЛА', () => {
    const kernel = createKernel([heroModule, movementModule]);
    const base = corridorWorld();
    base.fleets = { F1: fleet('F1', 'p1', 'A') };
    const laned = okApply(kernel.applyAction(base, corridor('C'), ctx(0)));
    const heroId = laned.state.tempLanes![0]!.heroId!;
    laned.state.heroes![heroId]!.fleetId = 'F1';
    expect(laned.state.tempLanes).toHaveLength(1);

    const flying = okApply(
      kernel.applyAction(laned.state, act('fleet.move', 'p1', { fleetId: 'F1', to: 'C' }), ctx(0)),
    );
    // В ПУТИ коридор ещё жив — правило «кто вошёл, доезжает» держится тем, что
    // закрытие привязано к ПРИБЫТИЮ, а не к отправлению.
    const midway = okAdvance(kernel.advanceTo(flying.state, ctx(HOUR)));
    expect(midway.state.tempLanes).toHaveLength(1);

    const arrived = okAdvance(kernel.advanceTo(flying.state, ctx(40 * HOUR)));
    expect(arrived.state.fleets.F1?.location).toBe('C');
    expect(arrived.state.tempLanes ?? []).toHaveLength(0); // одноразовый — израсходован
  });

  it('встать ПОСРЕДИ коридора нельзя — это прыжок, середины у него нет', () => {
    const kernel = createKernel([heroModule, movementModule]);
    const base = corridorWorld();
    base.fleets = { F1: fleet('F1', 'p1', 'A') };
    const laned = okApply(kernel.applyAction(base, corridor('C'), ctx(0)));
    const heroId = laned.state.tempLanes![0]!.heroId!;
    laned.state.heroes![heroId]!.fleetId = 'F1';
    expect(laned.state.tempLanes![0]!.addedLink).toBe(true); // ребра A↔C до коридора не было

    const parked = kernel.applyAction(
      laned.state,
      act('fleet.move', 'p1', { fleetId: 'F1', toEdge: { from: 'A', to: 'C', t: 0.5 } }),
      ctx(0),
    );
    expect(parked.ok ? null : parked.code).toBe('E_NOT_A_LANE');
    // А на ОБЫЧНОЙ лейне парковка по-прежнему разрешена — запрет точечный.
    const onRealLane = okApply(
      kernel.applyAction(
        laned.state,
        act('fleet.move', 'p1', { fleetId: 'F1', toEdge: { from: 'A', to: 'B', t: 0.5 } }),
        ctx(0),
      ),
    );
    expect(onRealLane.state.fleets.F1?.movement).not.toBeNull();
  });

  it('ОБЩИЙ коридор (ступень 3): враг проезжает, но БЕЗ ускорения', () => {
    const kernel = createKernel([heroModule, movementModule]);
    const base = corridorWorld(true);
    base.fleets = { F1: fleet('F1', 'p1', 'A'), E1: fleet('E1', 'p2', 'A') };
    const laned = okApply(kernel.applyAction(base, openCorridor('C'), ctx(0)));
    expect(laned.state.tempLanes![0]!.tier).toBe(3);

    const enemy = okApply(kernel.applyAction(laned.state, act('fleet.move', 'p2', { fleetId: 'E1', to: 'C' }), ctx(0)));
    expect(enemy.state.fleets.E1?.movement?.arrivesAt).toBeCloseTo((250 / 10) * HOUR, 0);
  });

  // Ради чего третья ступень и заведена (заказ владельца): по общему коридору должен
  // пройти СОЮЗНИК. Отдельный тест рядом с «врагом», потому что это разные намерения:
  // проход врага — принятая цена, проход союзника — сама цель.
  it('ОБЩИЙ коридор пускает СОЮЗНИКА — ради этого ступень и берут', () => {
    const kernel = createKernel([heroModule, movementModule]);
    const base = corridorWorld(true);
    base.fleets = { F1: fleet('F1', 'p1', 'A'), A1: fleet('A1', 'p2', 'A') };
    setStance(base, 'p1', 'p2', 'alliance');
    const laned = okApply(kernel.applyAction(base, openCorridor('C'), ctx(0)));
    expect(laned.state.tempLanes![0]!.tier).toBe(3);

    const ally = okApply(
      kernel.applyAction(laned.state, act('fleet.move', 'p2', { fleetId: 'A1', to: 'C' }), ctx(0)),
    );
    expect(ally.state.fleets.A1?.movement?.to).toBe('C'); // маршрут построился по коридору
    // Союзник едет С УСКОРЕНИЕМ, как сам владелец: 250 юнитов на скорости 10 × 1.5.
    // Врагу тот же коридор даёт только проход (соседний тест: 250 / 10).
    expect(ally.state.fleets.A1?.movement?.arrivesAt).toBeCloseTo((250 / 15) * HOUR, 0);

    // А на ЛИЧНОЙ ступени союзнику хода нет — коридор ещё не общий.
    const priv = okApply(kernel.applyAction(corridorWorld(), corridor('C'), ctx(0)));
    priv.state.fleets = { A1: fleet('A1', 'p2', 'A') };
    setStance(priv.state, 'p1', 'p2', 'alliance');
    const blocked = kernel.applyAction(
      priv.state,
      act('fleet.move', 'p2', { fleetId: 'A1', to: 'C' }),
      ctx(0),
    );
    expect(blocked.ok ? null : blocked.code).toBe('E_NO_ROUTE');
  });

  // Правило владельца целиком: «до общей ступени коридора для чужих НЕ СУЩЕСТВУЕТ».
  // Значит личный коридор не должен менять чужое движение ничем — ни правом прохода,
  // ни скоростью, — даже когда лежит поверх обычной дороги или поверх чужого коридора.
  describe('личный коридор не трогает чужое движение', () => {
    const kernel = createKernel([heroModule, movementModule]);

    it('поверх ОБЫЧНОЙ дороги: союзник едет как ехал, ускорение только у владельца', () => {
      // A↔B — настоящая лейна (30 юнитов), поэтому коридор её не добавляет: он лишь
      // ускоряет владельца. Союзник тут ездил и до коридора — и должен ездить так же.
      const base = corridorWorld();
      base.fleets = { F1: fleet('F1', 'p1', 'A'), A1: fleet('A1', 'p2', 'A') };
      setStance(base, 'p1', 'p2', 'alliance');
      const laned = okApply(kernel.applyAction(base, corridor('B'), ctx(0)));
      expect(laned.state.tempLanes![0]!.addedLink).toBe(false); // дорога была и без нас
      const heroId = laned.state.tempLanes![0]!.heroId!;
      laned.state.heroes![heroId]!.fleetId = 'F1';

      const ally = okApply(
        kernel.applyAction(laned.state, act('fleet.move', 'p2', { fleetId: 'A1', to: 'B' }), ctx(0)),
      );
      expect(ally.state.fleets.A1?.movement?.arrivesAt).toBeCloseTo((30 / 10) * HOUR, 0); // без бонуса

      const own = okApply(
        kernel.applyAction(laned.state, act('fleet.move', 'p1', { fleetId: 'F1', to: 'B' }), ctx(0)),
      );
      expect(own.state.fleets.F1?.movement?.arrivesAt).toBeCloseTo((30 / 15) * HOUR, 0); // +50%
    });

    it('поверх ЧУЖОГО коридора: сосед ходит своим проходом, а не упирается в вето', () => {
      // p1 прокладывает личный коридор A↔C — ребра тут не было, значит его держит он.
      // p2 прокладывает СВОЙ коридор по той же паре: `addLink` вернёт false (ребро уже
      // есть), и раньше это запирало p2 в чужом вето — свой же проход не работал.
      const base = corridorWorld();
      base.fleets = { F1: fleet('F1', 'p1', 'A'), E1: fleet('E1', 'p2', 'A') };
      base.heroes!['hero:p2'] = {
        id: 'hero:p2',
        owner: 'p2',
        location: 'A',
        cooldowns: {},
        alive: true,
        abilities: ['corridor'],
      };
      const first = okApply(kernel.applyAction(base, corridor('C'), ctx(0)));
      expect(first.state.tempLanes![0]!.addedLink).toBe(true);
      const second = okApply(
        kernel.applyAction(
          first.state,
          act('hero.ability', 'p2', { heroId: 'hero:p2', abilityId: 'corridor', target: 'C' }, 2),
          ctx(0),
        ),
      );
      const mine = second.state.tempLanes!.find((l) => l.owner === 'p2')!;
      expect(mine.addedLink).toBe(false); // ребро уже держал сосед
      second.state.heroes!['hero:p2']!.fleetId = 'E1';

      const moved = okApply(
        kernel.applyAction(second.state, act('fleet.move', 'p2', { fleetId: 'E1', to: 'C' }), ctx(0)),
      );
      expect(moved.state.fleets.E1?.movement?.to).toBe('C');

      // А посторонний (без своего коридора) по-прежнему заперт: p1 открыл проход себе.
      const outsider = { ...second.state, fleets: { ...second.state.fleets, X1: fleet('X1', 'p3', 'A') } };
      outsider.players = { ...outsider.players, p3: player('p3') };
      const blocked = kernel.applyAction(
        outsider,
        act('fleet.move', 'p3', { fleetId: 'X1', to: 'C' }),
        ctx(0),
      );
      expect(blocked.ok ? null : blocked.code).toBe('E_NO_ROUTE');
    });
  });

  it('ступень коридора — параметр способности в данных', () => {
    const kernel = createKernel([heroModule]);
    const tier = (open: boolean): number =>
      okApply(kernel.applyAction(corridorWorld(open), open ? openCorridor('C') : corridor('C'), ctx(0)))
        .state.tempLanes![0]!.tier!;
    expect(tier(false)).toBe(1);
    expect(tier(true)).toBe(3);
  });
});

describe('hero — planet annihilation (через hero.ability)', () => {
  const kernel = createKernel([heroModule]);
  /** world() + герой владеет аннигиляцией (без `equipped` — «владеть = носить»). */
  function annihilator(): GameState {
    const st = world();
    st.heroes!['hero:p1']!.abilities = ['annihilate'];
    return st;
  }
  const annihilate = (target: string, seq = 1, playerId = 'p1', heroId = 'hero:p1') =>
    act('hero.ability', playerId, { heroId, abilityId: 'annihilate', target }, seq);

  it('turns a world into a re-claimable, metal-rich dead world, cleared and ownerless', () => {
    const st = annihilator();
    st.planets.C!.buildings = [{ type: 'mine', level: 1, hp: 0 }];
    st.planets.C!.garrison = [{ unit: 'scout', count: 3 }];
    const r = okApply(kernel.applyAction(st, annihilate('C'), ctx(0)));
    const c = r.state.planets.C!;
    expect(c.owner).toBe(null);
    expect(c.kind).toBe('dead_world');
    expect(c.planetType).toBe('dead_world');
    expect(JSON.parse(JSON.stringify(c))).toHaveProperty('annihilated', true);
    expect(c.buildings).toHaveLength(0);
    expect(c.garrison).toHaveLength(0);
    expect(heroOf(r.state, 'p1')?.cooldowns.annihilate).toBe(48 * HOUR); // cooldownHours каталога
    expect(r.events.find((e) => e.type === 'planet.destroyed')?.payload).toMatchObject({ planetId: 'C', cause: 'annihilate' });
    // The node remains routable — annihilation does not delete it from the map.
    expect(r.state.planets.C).toBeDefined();
  });

  it('rejects foreign, unknown, out-of-range and already-dead targets', () => {
    const st = annihilator();
    expect(errCode(kernel.applyAction(st, annihilate('C', 1, 'p2'), ctx(0)))).toBe('E_FORBIDDEN');
    expect(errCode(kernel.applyAction(st, annihilate('C', 1, 'p1', 'nobody'), ctx(0)))).toBe(
      'E_NO_HERO',
    );
    expect(errCode(kernel.applyAction(st, annihilate('ZZ'), ctx(0)))).toBe('E_NO_PLANET');
    // F is 700 units away (> 500).
    expect(errCode(kernel.applyAction(st, annihilate('F'), ctx(0)))).toBe('E_OUT_OF_RANGE');
    // A dead world can't be destroyed again — the kind guard rejects it even though
    // a dead world is now re-capturable (you can re-claim and mine it, not re-kill it).
    // Кулдаун снят вручную, чтобы отказ пришёл именно от цели, а не от перезарядки.
    const dead = okApply(kernel.applyAction(st, annihilate('C'), ctx(0)));
    dead.state.heroes!['hero:p1']!.cooldowns = {};
    expect(errCode(kernel.applyAction(dead.state, annihilate('C', 2), ctx(0)))).toBe(
      'E_NOT_DESTRUCTIBLE',
    );
  });

  it('does not destroy the world of a player at peace or allied (ponytail audit 2026-11-08)', () => {
    for (const stance of ['peace', 'alliance'] as const) {
      const st = annihilator();
      st.diplomacy = { 'p1|p2': stance };
      expect(errCode(kernel.applyAction(st, annihilate('C'), ctx(0)))).toBe('E_NOT_HOSTILE');
    }
    const war = annihilator();
    war.diplomacy = { 'p1|p2': 'war' };
    expect(okApply(kernel.applyAction(war, annihilate('C'), ctx(0))).state.planets.C!.owner).toBe(null);
  });

  it('rejects a second annihilation while on cooldown', () => {
    const first = okApply(kernel.applyAction(annihilator(), annihilate('C'), ctx(0)));
    // B is in range and still capturable, but the ability is on cooldown.
    expect(errCode(kernel.applyAction(first.state, annihilate('B', 2), ctx(HOUR)))).toBe(
      'E_COOLDOWN',
    );
  });

  it('AUD-18: герой БЕЗ аннигиляции мир не уничтожит — ни способностью, ни в обход', () => {
    // Ровно та дыра, что закрыта: наследный `planet.annihilate` брал первого героя игрока и
    // не спрашивал, владеет ли тот способностью. На шипнутом каталоге это воспроизводилось
    // командиром (rally/scan/bulwark/diplomatic_landing) — он превращал в мёртвые все шесть
    // ближайших миров. Единственный оставшийся путь проверяет владение и слот.
    const st = world();
    st.heroes!['hero:p1']!.abilities = ['corridor'];
    expect(errCode(kernel.applyAction(st, annihilate('C'), ctx(0)))).toBe('E_NOT_EQUIPPED');
    expect(
      errCode(kernel.applyAction(st, act('planet.annihilate', 'p1', { planetId: 'C' }), ctx(0))),
    ).toBe('E_UNKNOWN_ACTION');
    // Владеет, но НЕ носит (слоты HPR-1.2) — тоже нет.
    const unworn = annihilator();
    unworn.heroes!['hero:p1']!.equipped = [];
    expect(errCode(kernel.applyAction(unworn, annihilate('C'), ctx(0)))).toBe('E_NOT_EQUIPPED');
  });
});

describe('hero — generic data-driven ability (hero.ability, HERO-4)', () => {
  const kernel = createKernel([heroModule]);
  const HERO_ID = 'hero:p1';

  /** world() + the hero carries the whole test catalog and p1 can afford `burst` once. */
  function abilityWorld(): GameState {
    const st = world();
    st.heroes![HERO_ID]!.abilities = ['corridor', 'annihilate', 'burst', 'ghost', 'warp'];
    st.players.p1!.resources = { metal: 60 };
    return st;
  }
  const cast = (abilityId: string, target?: string, seq = 1) =>
    act('hero.ability', 'p1', { heroId: HERO_ID, abilityId, ...(target ? { target } : {}) }, seq);

  it('casts a temp_lane ability from data: lane + shared `path` cooldown + used-event', () => {
    const r = okApply(kernel.applyAction(abilityWorld(), cast('corridor', 'C'), ctx(0)));
    expect(r.state.tempLanes).toHaveLength(1);
    expect(r.state.planets.A?.links).toContain('C');
    const types = r.events.map((e) => e.type);
    expect(types).toContain('hero.path.created');
    expect(types).toContain('hero.ability.used');
    // Кулдаун лежит под ключом ЭФФЕКТА (`path`), а не под id способности: две
    // катологовые способности одного типа делят один кулдаун и не дают выстрелить
    // одним эффектом дважды.
    expect(heroOf(r.state, 'p1')?.cooldowns.path).toBeGreaterThan(0);
    expect(errCode(kernel.applyAction(r.state, cast('corridor', 'B', 2), ctx(HOUR)))).toBe(
      'E_COOLDOWN',
    );
    expect(errCode(kernel.applyAction(r.state, cast('warp', 'B', 3), ctx(HOUR)))).toBe(
      'E_COOLDOWN', // другой id, тот же тип эффекта — тот же ключ кулдауна
    );
  });

  it('tunes the lane from ability params and never treats an omitted range as unlimited', () => {
    // `warp` overrides durationHours/speedBonus via params — the "balance = edit
    // numbers" seam. Cast at t=0 with timeScale 1: expiry = 2h, bonus = +25%.
    const r = okApply(kernel.applyAction(abilityWorld(), cast('warp', 'C'), ctx(0)));
    const lane = r.state.tempLanes?.[0];
    expect(lane?.speedBonus).toBe(0.25);
    expect(lane?.expiresAt).toBe(2 * HOUR);
    // No `range` in the catalog entry ⇒ the ENGINE constant (600), not infinity:
    // F sits at 700 and must stay unreachable (fail-secure fallback).
    expect(errCode(kernel.applyAction(abilityWorld(), cast('warp', 'F'), ctx(0)))).toBe(
      'E_OUT_OF_RANGE',
    );
  });

  it('casts annihilate from data, enforcing the data-driven range', () => {
    const r = okApply(kernel.applyAction(abilityWorld(), cast('annihilate', 'C'), ctx(0)));
    expect(r.state.planets.C?.kind).toBe('dead_world');
    expect(r.state.planets.C?.owner).toBeNull();
    // F sits at 700 > the catalog range 500.
    expect(errCode(kernel.applyAction(abilityWorld(), cast('annihilate', 'F'), ctx(0)))).toBe(
      'E_OUT_OF_RANGE',
    );
  });

  it('charges the ability cost only when the effect succeeds', () => {
    // `burst` costs 50 metal but its type is unwired → E_NO_EFFECT, and the
    // rejection discards the whole draft: nothing is charged.
    const st = abilityWorld();
    expect(errCode(kernel.applyAction(st, cast('burst'), ctx(0)))).toBe('E_NO_EFFECT');
    expect(st.players.p1?.resources.metal).toBe(60);
    // Too poor → E_INSUFFICIENT before any dispatch.
    const poor = abilityWorld();
    poor.players.p1!.resources = { metal: 10 };
    expect(errCode(kernel.applyAction(poor, cast('burst'), ctx(0)))).toBe('E_INSUFFICIENT');
  });

  it('dispatches an exotic type through the `hero.effect.<type>` capability', () => {
    const burstModule: GameModule = {
      id: 'test-burst',
      version: '1.0.0',
      setup(api) {
        const effect: HeroEffect = (args, h) => {
          h.state.players[args.owner]!.resources.burstMark = args.target ? 2 : 1;
        };
        api.provideCapability('hero.effect.test_burst', effect);
      },
    };
    const withBurst = createKernel([heroModule, burstModule]);
    const r = okApply(withBurst.applyAction(abilityWorld(), cast('burst'), ctx(0)));
    expect(r.state.players.p1?.resources.burstMark).toBe(1); // the capability ran
    expect(r.state.players.p1?.resources.metal).toBe(10); // 60 − 50 cost
    // Custom types cool down per effect TYPE (fx: ledger) — two catalog ids sharing
    // one hero.effect.<x> cannot be interleaved to double-fire.
    expect(heroOf(r.state, 'p1')?.cooldowns['fx:test_burst']).toBeGreaterThan(0);
    expect(r.events.map((e) => e.type)).toContain('hero.ability.used');
    // Second cast while cooling down → E_COOLDOWN even with a full purse.
    const rich = { ...r.state, players: { ...r.state.players, p1: { ...r.state.players.p1!, resources: { metal: 999 } } } };
    expect(errCode(withBurst.applyAction(rich, cast('burst', undefined, 2), ctx(HOUR)))).toBe(
      'E_COOLDOWN',
    );
    // A range-0 (untargeted) ability still FORWARDS a supplied target to the effect.
    const targeted = okApply(withBurst.applyAction(abilityWorld(), cast('burst', 'C'), ctx(0)));
    expect(targeted.state.players.p1?.resources.burstMark).toBe(2);
  });

  it('fail-secure gates: unknown / unequipped / foreign / dead / bad payload', () => {
    const st = abilityWorld();
    expect(errCode(kernel.applyAction(st, cast('nope'), ctx(0)))).toBe('E_NO_ABILITY');
    // world()'s hero carries no abilities list at all → nothing is equipped.
    expect(
      errCode(
        kernel.applyAction(world(), act('hero.ability', 'p1', { heroId: HERO_ID, abilityId: 'corridor', target: 'C' }), ctx(0)),
      ),
    ).toBe('E_NOT_EQUIPPED');
    expect(
      errCode(
        kernel.applyAction(st, act('hero.ability', 'p2', { heroId: HERO_ID, abilityId: 'corridor', target: 'C' }), ctx(0)),
      ),
    ).toBe('E_FORBIDDEN');
    const dead = abilityWorld();
    dead.heroes![HERO_ID]!.alive = false;
    expect(errCode(kernel.applyAction(dead, cast('corridor', 'C'), ctx(0)))).toBe('E_HERO_DEAD');
    // …and every route to an effect honours the SAME liveness gate — a dead hero cannot
    // act at all (review finding: gate must not be bypassable). Since AUD-18 there is
    // only one route, `hero.ability`; the legacy `planet.annihilate`/`hero.move` are gone.
    expect(
      errCode(kernel.applyAction(dead, corridor('C'), ctx(0))),
    ).toBe('E_HERO_DEAD');
    expect(
      errCode(kernel.applyAction(st, act('hero.ability', 'p1', { heroId: HERO_ID }), ctx(0))),
    ).toBe('E_BAD_PAYLOAD');
    // Ranged ability without a target is malformed, not a crash.
    expect(errCode(kernel.applyAction(st, cast('corridor'), ctx(0)))).toBe('E_BAD_PAYLOAD');
  });

  it('does not mutate the input state', () => {
    const st = deepFreeze(abilityWorld());
    const r = okApply(kernel.applyAction(st, cast('corridor', 'C'), ctx(0)));
    expect(r.state).not.toBe(st);
    expect(st.tempLanes ?? []).toHaveLength(0);
  });
});

describe('hero — ship-borne position and death (HERO-2)', () => {
  const HERO_ID = 'hero:p1';
  // Fixture: replay movement/combat signals with an explicit payload.
  const signalModule: GameModule = {
    id: 'test-signal',
    version: '1.0.0',
    setup(api) {
      api.onAction('signal', (a, h) => {
        const { type, payload } = a.payload as { type: string; payload: unknown };
        h.emit(type, payload);
      });
    },
  };
  const kernel = createKernel([heroModule, signalModule]);

  /** world() + the hero commands a one-ship fleet parked at C (400,0); home = A. */
  function shipWorld(): GameState {
    const st = world();
    st.fleets.hf = {
      id: 'hf',
      owner: 'p1',
      location: 'C',
      movement: null,
      units: [{ unit: 'hero', count: 1 }],
      traits: [],
    };
    const hero = st.heroes![HERO_ID]!;
    hero.fleetId = 'hf';
    hero.home = 'A';
    hero.abilities = ['annihilate'];
    return st;
  }

  it('abilities act from the SHIP node, not the stale hero.location', () => {
    // F sits at 700: unreachable from the hero's recorded node A (700 > 500), but the
    // ship is parked at C (400,0) → C→F = 300 ≤ 500. The cast must succeed.
    const r = okApply(
      kernel.applyAction(
        shipWorld(),
        act('hero.ability', 'p1', { heroId: HERO_ID, abilityId: 'annihilate', target: 'F' }),
        ctx(0),
      ),
    );
    expect(r.state.planets.F?.kind).toBe('dead_world');
  });


  it("hero.location trails the ship on transit and arrival", () => {
    const viaTransit = okApply(
      kernel.applyAction(
        shipWorld(),
        act('signal', 'p1', { type: 'fleet.transit', payload: { fleetId: 'hf', at: 'B' } }),
        ctx(0),
      ),
    );
    expect(viaTransit.state.heroes?.[HERO_ID]?.location).toBe('B');
    const viaArrival = okApply(
      kernel.applyAction(
        shipWorld(),
        act('signal', 'p1', { type: 'fleet.arrived', payload: { fleetId: 'hf', at: 'F' } }),
        ctx(0),
      ),
    );
    expect(viaArrival.state.heroes?.[HERO_ID]?.location).toBe('F');
    // An unknown node or a foreign fleet changes nothing (graceful).
    const noop = okApply(
      kernel.applyAction(
        shipWorld(),
        act('signal', 'p1', { type: 'fleet.arrived', payload: { fleetId: 'other', at: 'B' } }),
        ctx(0),
      ),
    );
    expect(noop.state.heroes?.[HERO_ID]?.location).toBe('A');
  });

  it('fleet.destroyed kills the commanding hero once and the respawn still lands at home', () => {
    const dead = okApply(
      kernel.applyAction(
        shipWorld(),
        act('signal', 'p1', { type: 'fleet.destroyed', payload: { fleetId: 'hf', owner: 'p1' } }),
        ctx(0),
      ),
    );
    const hero = dead.state.heroes?.[HERO_ID];
    expect(hero?.alive).toBe(false);
    expect(hero?.fleetId).toBeUndefined();
    expect(dead.events.map((e) => e.type)).toContain('hero.died');
    // A duplicate signal (unit.died already consumed the death) stays silent.
    const dup = okApply(
      kernel.applyAction(
        dead.state,
        act('signal', 'p1', { type: 'fleet.destroyed', payload: { fleetId: 'hf', owner: 'p1' } }, 2),
        ctx(1),
      ),
    );
    expect(dup.events.map((e) => e.type)).not.toContain('hero.died');
    // 24h later the hero re-forms at its capital A with a fresh ship.
    const reborn = okAdvance(kernel.advanceTo(dead.state, ctx(24 * HOUR + 1)));
    const revived = reborn.state.heroes?.[HERO_ID];
    expect(revived?.alive).toBe(true);
    expect(revived?.location).toBe('A');
    expect(revived?.fleetId).toBeDefined();
    expect(reborn.state.fleets[revived!.fleetId!]?.location).toBe('A');
  });
});

// Fixture: emit `fleet.arrived` so combat's engageFleets starts an orbital battle.
const arriveModule: GameModule = {
  id: 'test-arrive',
  version: '1.0.0',
  setup(api) {
    api.onAction('arrive', (a, h) => {
      const fleetId = (a.payload as { fleetId: string }).fleetId;
      h.emit('fleet.arrived', { fleetId, at: h.state.fleets[fleetId]?.location });
    });
  },
};

describe('hero — fleet combat aura (+5%)', () => {
  it.each(['alive', 'dead', 'missing', 'other-fleet', 'other-owner', 'destroyed'] as const)(
    'custom flagship buffs its escorts only with a living bound hero: %s', (mode) => {
      const kernel = createKernel([heroModule, combatModule, arriveModule]);
      const s = createInitialState({ seed: 'aura', version: { data: '0.1.0', manifest: '1' } });
      const count = mode === 'destroyed' ? 0 : 1;
      const st: GameState = {
        ...s,
        players: { p1: player('p1'), p2: player('p2') },
        planets: { P: planet('P', null, 0, 0, [], 'planet') },
        heroes: mode === 'missing' ? {} : { commander: {
          id: 'commander', owner: mode === 'other-owner' ? 'p2' : 'p1',
          fleetId: mode === 'other-fleet' ? 'D' : 'A', alive: mode !== 'dead',
          location: 'P', cooldowns: {}, flagship: 'warship',
        } },
        fleets: {
          A: { id: 'A', owner: 'p1', location: 'P', movement: null, traits: [], units: [
            { unit: 'warship', count: 1 }, { unit: 'warship', count, heroId: 'commander' },
          ] },
          D: { id: 'D', owner: 'p2', location: 'P', movement: null, traits: [], units: [{ unit: 'warship', count: 1 }] },
        },
      };
      const started = okApply(kernel.applyAction(st, act('arrive', 'p1', { fleetId: 'A' }), ctx(0)));
      const r = okAdvance(kernel.advanceTo(started.state, ctx(HOUR)));
      const round = r.events.find(e => e.type === 'combat.round')?.payload as { dmgToDefender: number };
      expect(round.dmgToDefender).toBeCloseTo(20 * (count + 1) * (mode === 'alive' ? 1.05 : 1), 10);
    },
  );

  it('a hero-carrying fleet hits 5% harder; a heroless fleet does not', () => {
    const kernel = createKernel([heroModule, combatModule, arriveModule]);
    const s = createInitialState({ seed: 'aura', version: { data: '0.1.0', manifest: '1' } });
    const st: GameState = {
      ...s,
      players: { p1: player('p1'), p2: player('p2') },
      planets: { P: planet('P', null, 0, 0, [], 'planet') },
      fleets: {
        A: { id: 'A', owner: 'p1', location: 'P', movement: null, traits: [], units: [{ unit: 'warship', count: 1 }, { unit: 'hero', count: 1 }] },
        D: { id: 'D', owner: 'p2', location: 'P', movement: null, traits: [], units: [{ unit: 'warship', count: 1 }] },
      },
    };
    const started = okApply(kernel.applyAction(st, act('arrive', 'p1', { fleetId: 'A' }), ctx(0)));
    const r = okAdvance(kernel.advanceTo(started.state, ctx(HOUR))); // one round
    const round = r.events.find((e) => e.type === 'combat.round');
    const p = round?.payload as { dmgToDefender: number; dmgToAttacker: number };
    expect(p.dmgToDefender).toBe(21); // A (attacker, has hero): 20 attack × 1.05
    expect(p.dmgToAttacker).toBeCloseTo(20 * (1 - p.dmgToDefender / 200), 10); // D (defender, no hero): 20 defense, unbuffed
  });
});

describe('hero — manual spawn (HERO-3)', () => {
  const kernel = createKernel([heroModule]);
  const SECOND = 'hero:p1:2';

  /** world() + a second, undeployed roster hero for p1. */
  function rosterWorld(): GameState {
    const st = world();
    st.heroes![SECOND] = { id: SECOND, owner: 'p1', location: 'A', cooldowns: {} };
    return st;
  }
  const spawn = (heroId: string, at: string, playerId = 'p1', seq = 1) =>
    act('hero.spawn', playerId, { heroId, at }, seq);

  it('raises the ship of an undeployed hero at an owned world', () => {
    const r = okApply(kernel.applyAction(rosterWorld(), spawn(SECOND, 'B'), ctx(0)));
    const hero = r.state.heroes![SECOND]!;
    expect(hero.alive).toBe(true);
    expect(hero.location).toBe('B');
    const ship = r.state.fleets[hero.fleetId!]!;
    expect(ship.location).toBe('B');
    expect(ship.owner).toBe('p1');
    expect(ship.units).toEqual([{ unit: 'hero', count: 1 }]); // default projection hull
    expect(r.events.map((e) => e.type)).toContain('hero.spawned');
  });

  it("resolves the ship's hull from the hero's archetype (data-driven)", () => {
    const st = rosterWorld();
    st.heroes![SECOND]!.archetype = 'raider'; // data.heroes.raider.ship.unit = warship
    const r = okApply(kernel.applyAction(st, spawn(SECOND, 'A'), ctx(0)));
    const hero = r.state.heroes![SECOND]!;
    expect(r.state.fleets[hero.fleetId!]?.units).toEqual([{ unit: 'warship', count: 1 }]);
  });

  it('is the rescue path: a homeless-dead hero spawns manually once the cooldown passes', () => {
    const st = rosterWorld();
    Object.assign(st.heroes![SECOND]!, { alive: false, cooldowns: { respawn: 10 * HOUR } });
    expect(errCode(kernel.applyAction(st, spawn(SECOND, 'A'), ctx(0)))).toBe(
      'E_RESPAWN_COOLDOWN',
    );
    const rescued = okApply(kernel.applyAction(st, spawn(SECOND, 'A'), ctx(10 * HOUR)));
    expect(rescued.state.heroes![SECOND]!.alive).toBe(true);
  });

  it('fail-secure gates: alive / foreign / unknown / spawn legality / payload', () => {
    const st = rosterWorld();
    const deployed = okApply(kernel.applyAction(st, spawn(SECOND, 'A'), ctx(0)));
    expect(errCode(kernel.applyAction(deployed.state, spawn(SECOND, 'B', 'p1', 2), ctx(1)))).toBe(
      'E_HERO_ALIVE',
    );
    expect(errCode(kernel.applyAction(st, spawn(SECOND, 'A', 'p2'), ctx(0)))).toBe('E_FORBIDDEN');
    expect(errCode(kernel.applyAction(st, spawn('nobody', 'A'), ctx(0)))).toBe('E_NO_HERO');
    expect(errCode(kernel.applyAction(st, spawn(SECOND, 'ZZ'), ctx(0)))).toBe('E_NO_PLANET');
    expect(errCode(kernel.applyAction(st, spawn(SECOND, 'C'), ctx(0)))).toBe('E_BAD_SPAWN'); // p2's world
    expect(
      errCode(kernel.applyAction(st, act('hero.spawn', 'p1', { heroId: SECOND }), ctx(0))),
    ).toBe('E_BAD_PAYLOAD');
  });

  // Резолюция владельца 2026-09-08 («как в героях меча и магии»): каждый герой ведёт
  // СВОЙ флот. Маркер не сажает на борт — он открывает выход ТАМ, где стоит свой флот.
  it('HERO-8: the spawn_fleet marker deploys BESIDE an own fleet, never aboard it', () => {
    const st = rosterWorld();
    st.fleets.raid = fleet('raid', 'p1', 'C'); // scout ×1, parked at p2's C
    st.fleets.foe = fleet('foe', 'p2', 'C');
    // Without the marker a fleet target is not a legal spawn class.
    expect(errCode(kernel.applyAction(st, spawn(SECOND, 'raid'), ctx(0)))).toBe('E_BAD_SPAWN');
    st.heroes![SECOND]!.abilities = ['boarding'];
    const r = okApply(kernel.applyAction(st, spawn(SECOND, 'raid'), ctx(0)));
    const hero = r.state.heroes![SECOND]!;
    // Свой флот — и он НЕ хозяйский: узел тот же, флот другой.
    expect(hero.location).toBe('C');
    expect(hero.fleetId).not.toBe('raid');
    expect(r.state.fleets[hero.fleetId!]?.location).toBe('C');
    expect(r.state.fleets[hero.fleetId!]?.units).toEqual([{ unit: 'hero', count: 1 }]);
    // Хозяйский флот не тронут — герой в него не сел.
    expect(r.state.fleets.raid?.units).toEqual([{ unit: 'scout', count: 1 }]);
    expect(
      r.events.some((e) => e.type === 'hero.spawned' && (e.payload as { beside?: string }).beside === 'raid'),
    ).toBe(true);
    // A foreign fleet stays off-limits even with the marker; an unknown id is E_NO_PLANET.
    expect(errCode(kernel.applyAction(st, spawn(SECOND, 'foe'), ctx(0)))).toBe('E_BAD_SPAWN');
    expect(errCode(kernel.applyAction(st, spawn(SECOND, 'nowhere'), ctx(0)))).toBe('E_NO_PLANET');
  });

  // SM-3.7b: id ракеты предсказуем, а пуск скрыт туманом. «Не та цель» (`E_BAD_SPAWN`)
  // вместо «нет такой» (`E_NO_PLANET`) подтвердил бы его перебором id (Codex, #1503).
  it('a foreign missile is the same refusal as an unknown id — with the marker and without', () => {
    const st = rosterWorld();
    st.fleets['fleet:missile:0:1'] = {
      id: 'fleet:missile:0:1',
      owner: 'p2',
      location: null,
      movement: null,
      edge: null,
      flight: { from: { x: 0, y: 0 }, to: { x: 50, y: 0 }, departedAt: 0, arrivesAt: HOUR },
      units: [{ unit: 'missile', count: 1 }],
      traits: [],
    };
    for (const abilities of [[], ['boarding']]) {
      st.heroes![SECOND]!.abilities = abilities;
      for (const at of ['fleet:missile:0:1', 'fleet:missile:0:2'])
        expect(errCode(kernel.applyAction(st, spawn(SECOND, at), ctx(0)))).toBe('E_NO_PLANET');
    }
  });

  it('HERO-8: рядом с флотом В ПУТИ выйти нельзя — там нет узла', () => {
    const st = rosterWorld();
    st.fleets.raid = fleet('raid', 'p1', 'C');
    st.fleets.raid.movement = { from: 'C', to: 'A', departedAt: 0, arrivesAt: 10 * HOUR };
    st.heroes![SECOND]!.abilities = ['boarding'];
    // Раньше герой садился на борт и в полёте тоже; своим флотом в пустоте не выйдешь.
    expect(errCode(kernel.applyAction(st, spawn(SECOND, 'raid'), ctx(0)))).toBe(
      'E_HOST_IN_TRANSIT',
    );
  });

  it('HERO-8: the spawn_allied marker opens ALLIED worlds — not neutral, not at-war', () => {
    const st = rosterWorld();
    st.heroes![SECOND]!.abilities = ['landing'];
    // C belongs to p2; default stance is war → still E_BAD_SPAWN.
    expect(errCode(kernel.applyAction(st, spawn(SECOND, 'C'), ctx(0)))).toBe('E_BAD_SPAWN');
    // A committed alliance makes it a legal pad.
    const allied = rosterWorld();
    allied.heroes![SECOND]!.abilities = ['landing'];
    allied.diplomacy = { 'p1|p2': 'alliance' };
    const r = okApply(kernel.applyAction(allied, spawn(SECOND, 'C'), ctx(0)));
    expect(r.state.heroes![SECOND]!.location).toBe('C');
    expect(r.state.fleets[r.state.heroes![SECOND]!.fleetId!]?.location).toBe('C');
    // Without the marker the alliance alone is not enough.
    const bare = rosterWorld();
    bare.diplomacy = { 'p1|p2': 'alliance' };
    expect(errCode(kernel.applyAction(bare, spawn(SECOND, 'C'), ctx(0)))).toBe('E_BAD_SPAWN');
  });

  it('enforces the active cap of 3 — for the manual spawn AND the auto-respawn', () => {
    const signal: GameModule = {
      id: 'test-signal-spawn',
      version: '1.0.0',
      setup(api) {
        api.onAction('signal', (a, h) => {
          const { type, payload } = a.payload as { type: string; payload: unknown };
          h.emit(type, payload);
        });
      },
    };
    const withSignal = createKernel([heroModule, signal]);
    const st = rosterWorld();
    // Three heroes already command live ships…
    for (let i = 1; i <= 3; i++) {
      st.fleets[`s${i}`] = fleet(`s${i}`, 'p1', 'A');
      st.heroes![`cap:${i}`] = { id: `cap:${i}`, owner: 'p1', location: 'A', cooldowns: {}, fleetId: `s${i}` };
    }
    // …so the fourth cannot deploy.
    expect(errCode(withSignal.applyAction(st, spawn(SECOND, 'A'), ctx(0)))).toBe('E_HERO_CAP');
    // The scheduled auto-respawn is held by the same cap: the dead hero stays dead.
    st.heroes![SECOND]!.alive = false;
    const held = okApply(
      withSignal.applyAction(
        st,
        act('signal', 'p1', { type: 'hero.respawn', payload: { heroId: SECOND } }),
        ctx(0),
      ),
    );
    expect(held.state.heroes![SECOND]!.alive).toBe(false);
    // Freeing a slot lets the manual spawn through.
    delete held.state.fleets.s3;
    const freed = okApply(withSignal.applyAction(held.state, spawn(SECOND, 'A', 'p1', 2), ctx(1)));
    expect(freed.state.heroes![SECOND]!.alive).toBe(true);
  });
});

describe('hero — data-driven passives (HERO-5)', () => {
  it('heroFleet scope: +10% speed for the ship the hero commands, nobody else', () => {
    const kernel = createKernel([heroModule, movementModule]);
    const st = world();
    st.fleets = { F1: fleet('F1', 'p1', 'A'), E1: fleet('E1', 'p2', 'A') };
    const hero = st.heroes!['hero:p1']!;
    hero.fleetId = 'F1';
    hero.passives = ['swift'];
    // Hero's own fleet: 30 units at speed 10 × 1.1 = 11.
    const own = okApply(kernel.applyAction(st, act('fleet.move', 'p1', { fleetId: 'F1', to: 'B' }), ctx(0)));
    expect(own.state.fleets.F1?.movement?.arrivesAt).toBeCloseTo((30 / 11) * HOUR, 0);
    // A foreign fleet on the same leg is untouched: 30 / 10.
    const foe = okApply(kernel.applyAction(st, act('fleet.move', 'p2', { fleetId: 'E1', to: 'B' }), ctx(0)));
    expect(foe.state.fleets.E1?.movement?.arrivesAt).toBeCloseTo(3 * HOUR, 0);
    // A dead hero projects nothing.
    const dead = world();
    dead.fleets = { F1: fleet('F1', 'p1', 'A') };
    Object.assign(dead.heroes!['hero:p1']!, { fleetId: 'F1', passives: ['swift'], alive: false });
    const idle = okApply(kernel.applyAction(dead, act('fleet.move', 'p1', { fleetId: 'F1', to: 'B' }), ctx(0)));
    expect(idle.state.fleets.F1?.movement?.arrivesAt).toBeCloseTo(3 * HOUR, 0);
  });

  it('ownFleetsNear scope: boosts owner fleets within radius of the hero, not beyond', () => {
    const kernel = createKernel([heroModule, movementModule]);
    const st = world();
    st.fleets = { F1: fleet('F1', 'p1', 'A'), F2: fleet('F2', 'p1', 'B') };
    st.heroes!['hero:p1']!.passives = ['herald']; // +20% within 10 units of the hero (at A)
    // F1 departs from A (distance 0 ≤ 10): 30 / 12 = 2.5h.
    const near = okApply(kernel.applyAction(st, act('fleet.move', 'p1', { fleetId: 'F1', to: 'B' }), ctx(0)));
    expect(near.state.fleets.F1?.movement?.arrivesAt).toBeCloseTo(2.5 * HOUR, 0);
    // F2 departs from B (distance 30 > 10): plain 3h.
    const far = okApply(kernel.applyAction(st, act('fleet.move', 'p1', { fleetId: 'F2', to: 'A' }), ctx(0)));
    expect(far.state.fleets.F2?.movement?.arrivesAt).toBeCloseTo(3 * HOUR, 0);
    // An unknown passive id is skipped gracefully (no crash, no effect).
    const odd = world();
    odd.fleets = { F1: fleet('F1', 'p1', 'A') };
    odd.heroes!['hero:p1']!.passives = ['no_such_passive'];
    const plain = okApply(kernel.applyAction(odd, act('fleet.move', 'p1', { fleetId: 'F1', to: 'B' }), ctx(0)));
    expect(plain.state.fleets.F1?.movement?.arrivesAt).toBeCloseTo(3 * HOUR, 0);
  });

  it('ownFleetsNear combat: a battle near the hero hits harder, a distant one does not', () => {
    const kernel = createKernel([heroModule, combatModule, arriveModule]);
    const base = (heroAt: string): GameState => {
      const s = createInitialState({ seed: 'passive', version: { data: '0.1.0', manifest: '1' } });
      return {
        ...s,
        players: { p1: player('p1'), p2: player('p2') },
        planets: {
          P: planet('P', null, 0, 0, [], 'planet'),
          H: planet('H', 'p1', 200, 0, [], 'planet'), // 200 ≤ warcry radius 300
          X: planet('X', 'p1', 700, 0, [], 'planet'), // 700 > 300
        },
        fleets: {
          A: { id: 'A', owner: 'p1', location: 'P', movement: null, traits: [], units: [{ unit: 'warship', count: 1 }] },
          D: { id: 'D', owner: 'p2', location: 'P', movement: null, traits: [], units: [{ unit: 'warship', count: 1 }] },
        },
        heroes: {
          'hero:p1': { id: 'hero:p1', owner: 'p1', location: heroAt, cooldowns: {}, passives: ['warcry'], alive: true },
        },
      };
    };
    const round = (st: GameState) => {
      const started = okApply(kernel.applyAction(st, act('arrive', 'p1', { fleetId: 'A' }), ctx(0)));
      const r = okAdvance(kernel.advanceTo(started.state, ctx(HOUR)));
      return r.events.find((e) => e.type === 'combat.round')?.payload as {
        dmgToDefender: number;
        dmgToAttacker: number;
      };
    };
    // Hero at H (200 away): p1's side deals 20 × 1.5 = 30; p2's side stays 20.
    const near = round(base('H'));
    expect(near.dmgToDefender).toBe(30);
    expect(near.dmgToAttacker).toBeCloseTo(20 * (1 - near.dmgToDefender / 200), 10);
    // Hero at X (700 away): out of radius — both sides plain 20.
    const far = round(base('X'));
    expect(far.dmgToDefender).toBe(20);
    expect(far.dmgToAttacker).toBeCloseTo(20 * (1 - far.dmgToDefender / 200), 10);
    // BF-24: the SAME hero as an undeployed reserve (alive undefined) radiates
    // nothing, even in radius — no invulnerable bench buffer.
    const benched = base('H');
    delete benched.heroes!['hero:p1']!.alive;
    const res = round(benched);
    expect(res.dmgToDefender).toBe(20);
    expect(res.dmgToAttacker).toBe(20 * 0.9);
  });
});

describe('hero — death and respawn', () => {
  // A one-shot enemy: defense 150 return-fire flattens the hero's 120 hp in round 1.
  const killerData: GameData = parseGameData({
    version: '0.1.0',
    resources: ['metal'],
    units: {
      hero: { faction: 'x', stats: { attack: 0, defense: 0, speed: 5, hp: 120 }, line: 'front', traits: ['hero'], slots: { utility: 1 } },
      killer: { faction: 'x', stats: { attack: 150, defense: 150, speed: 5, hp: 300 }, line: 'front' },
    },
    // A combat-inert module (cargo, not hp) so the kit under test cannot change who
    // wins the fight it has to survive.
    modules: {
      hold: { name: 'Hold', slot: 'utility', tag: 'horizontal', effects: { stats: { cargoCapacity: 6 } }, cost: { metal: 45 } },
      pod: { name: 'Pod', slot: 'utility', tag: 'horizontal', effects: { stats: { heroRespawnCut: 0.5 } }, cost: { metal: 45 } },
    },
    factions: {},
    buildings: {},
    events: {},
    sectorKinds: { planet: { capturable: true, buildable: true, orbit: true } },
    planetTypes: { terran: { scoreValue: 0 } },
  });
  const kctx = (now: number): Context => ({ now, data: killerData });
  const kernel = createKernel([heroModule, combatModule, arriveModule]);
  const heroUnit = (f: Fleet) => f.units.some((u) => u.unit === 'hero' && u.count > 0);

  function arena(): GameState {
    const s = createInitialState({ seed: 'respawn', version: { data: '0.1.0', manifest: '1' } });
    return {
      ...s,
      players: { p1: player('p1'), p2: player('p2') },
      planets: {
        P: planet('P', null, 0, 0, [], 'planet'), // the battlefield
        HOME: planet('HOME', 'p1', 50, 0, [], 'planet'), // p1's home → respawn point
      },
      fleets: {
        // p1's lone hero ship meets a far stronger enemy and is destroyed.
        F: { id: 'F', owner: 'p1', location: 'P', movement: null, traits: [], units: [{ unit: 'hero', count: 1 }] },
        D: { id: 'D', owner: 'p2', location: 'P', movement: null, traits: [], units: [{ unit: 'killer', count: 1 }] },
      },
      heroes: {
        'hero:p1': { id: 'hero:p1', owner: 'p1', name: 'Ada', location: 'HOME', home: 'HOME', fleetId: 'F', cooldowns: {}, alive: true },
      },
    };
  }

  it('keeps a Galactic War casualty in reserve after recovery until the player deploys again', () => {
    const initial = arena();
    initial.heroes!['hero:p1']!.stars = 1;
    const start = okApply(kernel.applyAction(initial, act('arrive', 'p1', { fleetId: 'F' }), kctx(0)));
    const dead = okAdvance(kernel.advanceTo(start.state, kctx(2 * HOUR)));
    const casualty = dead.state.heroes!['hero:p1']!;
    expect(casualty.alive).toBe(false);
    expect(casualty.cooldowns.respawn).toBeGreaterThan(2 * HOUR);
    expect(dead.state.scheduled.some(e => e.type === 'hero.respawn')).toBe(false);
    const ready = okAdvance(kernel.advanceTo(dead.state, kctx(30 * HOUR)));
    expect(ready.state.heroes!['hero:p1']!.fleetId).toBeUndefined();
  });

  it('a worn revival pod shortens the wait before the hero returns (HPR-1.8.1)', () => {
    const deathWait = (modules: string[]): number => {
      const initial = arena();
      initial.heroes!['hero:p1']!.modules = modules;
      const start = okApply(kernel.applyAction(initial, act('arrive', 'p1', { fleetId: 'F' }), kctx(0)));
      const dead = okAdvance(kernel.advanceTo(start.state, kctx(2 * HOUR)));
      const at = (dead.events.find((e) => e.type === 'hero.died')!.payload as { at: number }).at;
      return dead.state.heroes!['hero:p1']!.cooldowns.respawn! - at;
    };
    expect(deathWait([])).toBe(24 * HOUR);
    expect(deathWait(['pod'])).toBe(12 * HOUR);
  });

  it('kills the hero, schedules a respawn, then re-forms it at home', () => {
    const started = okApply(kernel.applyAction(arena(), act('arrive', 'p1', { fleetId: 'F' }), kctx(0)));
    const dead = okAdvance(kernel.advanceTo(started.state, kctx(2 * HOUR)));

    // The hero died: entity flagged dead, its ship link cleared, a respawn scheduled, no hero unit remains.
    expect(heroOf(dead.state, 'p1')?.alive).toBe(false);
    expect(heroOf(dead.state, 'p1')?.fleetId).toBeUndefined();
    expect(dead.state.scheduled.some((e) => e.type === 'hero.respawn')).toBe(true);
    expect(Object.values(dead.state.fleets).some(heroUnit)).toBe(false);
    expect(dead.events.map((e) => e.type)).toContain('hero.died');

    // After the 24h cooldown the hero re-forms as a fresh fleet at HOME, re-linked to it.
    const reborn = okAdvance(kernel.advanceTo(dead.state, kctx(30 * HOUR)));
    const hero = heroOf(reborn.state, 'p1');
    expect(hero?.alive).toBe(true);
    const heroFleet = Object.values(reborn.state.fleets).find((f) => f.owner === 'p1' && heroUnit(f));
    expect(heroFleet?.location).toBe('HOME');
    expect(hero?.fleetId).toBe(heroFleet?.id); // re-linked to its new ship
    expect(reborn.events.map((e) => e.type)).toContain('hero.respawned');
  });

  // HPR-1.5.2 — ловушка, ради которой кирпич отдельный: респаун пересоздаёт флот и стек
  // ЗАНОВО. Набор модулей живёт НА ГЕРОЕ именно поэтому: не перенеси его явно — флагман
  // вернётся голым, и заметят это не сразу, а через игровые сутки, когда объяснить будет
  // уже нечем.
  it('железо переживает смерть: воскресший корабль несёт тот же набор', () => {
    const st = arena();
    st.heroes!['hero:p1']!.modules = ['hold'];
    st.fleets.F!.units = [{ unit: 'hero', count: 1, modules: ['hold'] }];
    const started = okApply(kernel.applyAction(st, act('arrive', 'p1', { fleetId: 'F' }), kctx(0)));
    const dead = okAdvance(kernel.advanceTo(started.state, kctx(2 * HOUR)));
    expect(heroOf(dead.state, 'p1')?.alive).toBe(false);
    // Набор пережил гибель корабля — он никогда и не хранился на стеке.
    expect(heroOf(dead.state, 'p1')?.modules).toEqual(['hold']);

    const reborn = okAdvance(kernel.advanceTo(dead.state, kctx(30 * HOUR)));
    const heroFleet = Object.values(reborn.state.fleets).find((f) => f.owner === 'p1' && heroUnit(f));
    expect(heroFleet?.units[0]?.modules).toEqual(['hold']);
    // И это не декорация: модуль считается тем же швом, что у обычных кораблей.
    expect(sumUnitStat(heroFleet!.units, killerData, 'cargoCapacity')).toBe(6);
  });

  it('respawns at the capital (home) even when another owned world sorts first', () => {
    const s = createInitialState({ seed: 'cap-respawn', version: { data: '0.1.0', manifest: '1' } });
    const st: GameState = {
      ...s,
      players: { p1: player('p1'), p2: player('p2') },
      planets: {
        P: planet('P', null, 0, 0, [], 'planet'), // battlefield (unowned)
        AAA: planet('AAA', 'p1', 50, 0, [], 'planet'), // owned, sorts first alphabetically
        ZED: planet('ZED', 'p1', 60, 0, [], 'planet'), // owned, the designated capital
      },
      fleets: {
        F: { id: 'F', owner: 'p1', location: 'P', movement: null, traits: [], units: [{ unit: 'hero', count: 1 }] },
        D: { id: 'D', owner: 'p2', location: 'P', movement: null, traits: [], units: [{ unit: 'killer', count: 1 }] },
      },
      heroes: {
        'hero:p1': { id: 'hero:p1', owner: 'p1', location: 'P', home: 'ZED', fleetId: 'F', cooldowns: {}, alive: true },
      },
    };
    const started = okApply(kernel.applyAction(st, act('arrive', 'p1', { fleetId: 'F' }), kctx(0)));
    const dead = okAdvance(kernel.advanceTo(started.state, kctx(2 * HOUR)));
    const reborn = okAdvance(kernel.advanceTo(dead.state, kctx(30 * HOUR)));
    // home ('ZED') wins over the alphabetically-first owned world ('AAA').
    const heroFleet = Object.values(reborn.state.fleets).find((f) => f.owner === 'p1' && heroUnit(f));
    expect(heroFleet?.location).toBe('ZED');
    expect(heroOf(reborn.state, 'p1')?.location).toBe('ZED');
  });
});

// BF-13: `heroOf` used to take the player's first hero in INSERTION order — a
// JSONB round-trip re-orders keys, so after a hibernation the same action could
// land on a DIFFERENT hero than in the replay. The pick is now sorted-id stable.
describe('hero — heroOf picks by sorted instance id, not insertion order (BF-13)', () => {
  // Выбор «первого героя игрока» остался у одного читателя — запасного пути гибели: сигнал
  // `unit.died` по корпусу героя без `fleetId` находит героя по владельцу. Раньше свойство
  // проверялось через `hero.move`, снятый AUD-18; сам выбор жив, и сторож переехал сюда.
  it('kills the alphabetically-first hero even when keys were inserted in reverse', () => {
    const signal: GameModule = {
      id: 'test-signal-bf13',
      version: '1.0.0',
      setup(api) {
        api.onAction('signal', (a, h) => {
          const { type, payload } = a.payload as { type: string; payload: unknown };
          h.emit(type, payload);
        });
      },
    };
    const kernel = createKernel([heroModule, signal]);
    const st = world();
    // Re-insert two shipless heroes in REVERSE id order (simulates a store re-order).
    st.heroes = {
      'hero:p1:2': { id: 'hero:p1:2', owner: 'p1', location: 'A', cooldowns: {}, alive: true },
      'hero:p1:1': { id: 'hero:p1:1', owner: 'p1', location: 'A', cooldowns: {}, alive: true },
    };
    const r = okApply(
      kernel.applyAction(
        st,
        act('signal', 'p1', { type: 'unit.died', payload: { unit: 'hero', owner: 'p1' } }),
        ctx(0),
      ),
    );
    expect(r.state.heroes!['hero:p1:1']!.alive).toBe(false); // sorted-first fell
    expect(r.state.heroes!['hero:p1:2']!.alive).toBe(true); // the other untouched
  });
});

describe('hero — железо корабля: модули на герое (HPR-1.5.2)', () => {
  const kernel = createKernel([heroModule]);
  const install = (moduleId: string, seq = 1): Action =>
    act('hero.install', 'p1', { heroId: 'hero:p1', moduleId }, seq);
  const uninstall = (moduleId: string, seq = 1): Action =>
    act('hero.uninstall', 'p1', { heroId: 'hero:p1', moduleId }, seq);

  /** Герой у себя в тылу: не развёрнут, поэтому корабль можно переоснащать. */
  function docked(over?: Partial<Hero>): GameState {
    const st = world();
    Object.assign(st.heroes!['hero:p1']!, over ?? {});
    return st;
  }

  it('ставит модуль в свободный отсек корпуса', () => {
    const r = okApply(kernel.applyAction(docked(), install('gun'), ctx(0)));
    expect(r.state.heroes!['hero:p1']?.modules).toEqual(['gun']);
    expect(r.events.map((e) => e.type)).toContain('hero.installed');
  });

  it('отсеки ТИПИЗИРОВАНЫ и ограничены: второй модуль занятой категории отказан', () => {
    const st = okApply(kernel.applyAction(docked(), install('bay', 1), ctx(0))).state;
    expect(errCode(kernel.applyAction(st, install('bay2', 2), ctx(0)))).toBe('E_NO_SLOT');
    // …но отсек ДРУГОЙ категории свободен — бюджет считается по категориям, не общей кучей.
    expect(okApply(kernel.applyAction(st, install('gun', 3), ctx(0))).state.heroes!['hero:p1']
      ?.modules).toEqual(['bay', 'gun']);
  });

  // §0.38: железо у героев одинаковое, и ровно одно исключение — основной герой,
  // личный флагман игрока, несёт на один отсек больше. Здесь это и проверяется:
  // тот же корпус, та же пара модулей, разница только в ступени.
  it('основному герою ступень добавляет отсек — второй утилитный модуль встаёт', () => {
    const st = okApply(
      kernel.applyAction(docked({ grade: 'main' }), install('bay', 1), ctx(0)),
    ).state;
    const r = okApply(kernel.applyAction(st, install('bay2', 2), ctx(0)));
    expect(r.state.heroes!['hero:p1']?.modules).toEqual(['bay', 'bay2']);
  });

  // Отсеки за звёзды героя Sector Zero (PVR-6.24) едут на героя снимком `moduleSlots` —
  // ядро считает их так же, как отсек ступени.
  it('снимок `moduleSlots` героя добавляет отсеки — второй утилитный модуль встаёт', () => {
    const st = okApply(
      kernel.applyAction(docked({ moduleSlots: { utility: 1 } }), install('bay', 1), ctx(0)),
    ).state;
    const r = okApply(kernel.applyAction(st, install('bay2', 2), ctx(0)));
    expect(r.state.heroes!['hero:p1']?.modules).toEqual(['bay', 'bay2']);
  });

  it('правило допуска самого модуля никуда не делось: отсеки — не универсальная розетка', () => {
    // `scout_eye` разрешён только корпусу `scout`.
    expect(errCode(kernel.applyAction(docked(), install('scout_eye'), ctx(0)))).toBe(
      'E_NOT_ALLOWED',
    );
  });

  it('коды отказа те же, что у постройки корабля: неизвестный и повторный модуль', () => {
    expect(errCode(kernel.applyAction(docked(), install('nope'), ctx(0)))).toBe(
      'E_UNKNOWN_MODULE',
    );
    const st = okApply(kernel.applyAction(docked(), install('gun', 1), ctx(0))).state;
    expect(errCode(kernel.applyAction(st, install('gun', 2), ctx(0)))).toBe('E_DUP_MODULE');
  });

  it('в поле корабль переоснащают только в столице (HPR-1.6.1)', () => {
    const fielded = (home?: string) => {
      const st = docked({ fleetId: 'HF', ...(home ? { home } : {}) });
      st.fleets.HF = {
        id: 'HF',
        owner: 'p1',
        location: 'A',
        movement: null,
        traits: [],
        units: [{ unit: 'hero', count: 1 }],
      };
      return st;
    };
    expect(errCode(kernel.applyAction(fielded('B'), install('gun'), ctx(0)))).toBe('E_NOT_AT_CAPITAL');
    // Ступень без цены и срока: смена в столице вступает сразу и перештамповывает корабль.
    const done = okApply(kernel.applyAction(fielded('A'), install('gun'), ctx(0))).state;
    expect(done.fleets.HF!.units[0]!.modules).toEqual(['gun']);
  });

  it('чужого героя не переоснастить, а без владения модулем — отказ (ARS-3)', () => {
    expect(
      errCode(
        kernel.applyAction(
          docked(),
          act('hero.install', 'p2', { heroId: 'hero:p1', moduleId: 'gun' }),
          ctx(0),
        ),
      ),
    ).toBe('E_FORBIDDEN');
    const st = docked();
    st.players.p1!.arsenal = { hulls: ['hero'], modules: ['bay'] };
    expect(errCode(kernel.applyAction(st, install('gun'), ctx(0)))).toBe('E_NOT_OWNED');
    expect(okApply(kernel.applyAction(st, install('bay'), ctx(0))).state.heroes!['hero:p1']
      ?.modules).toEqual(['bay']);
  });

  it('снятое освобождает отсек; снять то, чего нет, нельзя', () => {
    const st = okApply(kernel.applyAction(docked(), install('bay', 1), ctx(0))).state;
    expect(errCode(kernel.applyAction(st, uninstall('bay2', 2), ctx(0)))).toBe('E_NO_MODULE');
    const freed = okApply(kernel.applyAction(st, uninstall('bay', 3), ctx(0)));
    expect(freed.state.heroes!['hero:p1']?.modules).toEqual([]);
    expect(freed.events.map((e) => e.type)).toContain('hero.uninstalled');
    const refitted = okApply(kernel.applyAction(freed.state, install('bay2', 4), ctx(0)));
    expect(refitted.state.heroes!['hero:p1']?.modules).toEqual(['bay2']);
  });

  it('развёртывание штампует набор на корабль — и статы считает effectiveStats', () => {
    // Ровно случай из резолюции §0.36: герой не в поле (тут — павший), его переоснащают,
    // и в следующий выход корабль идёт уже с новым железом.
    const st = okApply(kernel.applyAction(docked({ alive: false }), install('gun', 1), ctx(0)))
      .state;
    const spawned = okApply(
      kernel.applyAction(st, act('hero.spawn', 'p1', { heroId: 'hero:p1', at: 'A' }, 2), ctx(0)),
    );
    const hero = spawned.state.heroes!['hero:p1']!;
    const fleet = spawned.state.fleets[hero.fleetId!]!;
    expect(fleet.units[0]?.modules).toEqual(['gun']);
    // +4 attack от `gun` на пустом корпусе героя (базовая атака 0) — то есть модуль
    // РАБОТАЕТ на том же шве, что и у обычных кораблей, а не лежит рядом.
    expect(sumUnitStat(fleet.units, data, 'attack')).toBe(4);
  });

  it('корабль героя выходит со звёздами и редкостью модулей из снимка арсенала (PVR-6.24)', () => {
    // Верфь забега штампует звёзды из `PlayerArsenal` на всё построенное; корабль героя
    // после гибели минтится заново, и без того же снимка он возвращался бы с голыми ★0.
    const st = docked({ alive: false, modules: ['gun'] });
    st.players.p1!.arsenal = { hulls: ['hero'], modules: ['gun'], stars: { gun: 2, bay: 1 }, rarity: { gun: 'unique' } };
    const spawned = okApply(
      kernel.applyAction(st, act('hero.spawn', 'p1', { heroId: 'hero:p1', at: 'A' }), ctx(0)),
    );
    const hero = spawned.state.heroes!['hero:p1']!;
    const stack = spawned.state.fleets[hero.fleetId!]!.units[0]!;
    expect(stack.moduleStars).toEqual({ gun: 2 }); // только надетого
    expect(stack.moduleRarity).toEqual({ gun: 'unique' });
    // Без снимка (обычный матч) полей нет — стек байт-в-байт прежний.
    const plain = okApply(
      kernel.applyAction(
        docked({ alive: false, modules: ['gun'] }),
        act('hero.spawn', 'p1', { heroId: 'hero:p1', at: 'A' }),
        ctx(0),
      ),
    );
    const bare = plain.state.fleets[plain.state.heroes!['hero:p1']!.fleetId!]!.units[0]!;
    expect('moduleStars' in bare || 'moduleRarity' in bare).toBe(false);
  });

  it('герой без модулей минтит стек БЕЗ ключа `modules` — идентичность старых стеков цела', () => {
    const spawned = okApply(
      kernel.applyAction(
        docked({ alive: false }),
        act('hero.spawn', 'p1', { heroId: 'hero:p1', at: 'A' }),
        ctx(0),
      ),
    );
    const hero = spawned.state.heroes!['hero:p1']!;
    const stack = spawned.state.fleets[hero.fleetId!]!.units[0]!;
    expect('modules' in stack).toBe(false);
  });
});

describe('hero — надеваемая пассивка (PVR-6.16)', () => {
  // Решение владельца 2026-09-24: пассивка может надеваться в слот, как способность.
  // Такая действует, только пока надета, и делит бюджет слотов со способностями.
  const kernel = createKernel([heroModule, movementModule]);
  const equip = (abilityId: string, seq = 1): Action =>
    act('hero.equip', 'p1', { heroId: 'hero:p1', abilityId }, seq);
  function moving(over: Partial<Hero>): GameState {
    const st = world();
    st.fleets = { F1: fleet('F1', 'p1', 'A') };
    // Столица — там, где стоит флот: смена в поле идёт только в ней (HPR-1.6.1).
    Object.assign(st.heroes!['hero:p1']!, { fleetId: 'F1', grade: 'rare', home: 'A', ...over });
    return st;
  }
  const eta = (st: GameState): number =>
    okApply(kernel.applyAction(st, act('fleet.move', 'p1', { fleetId: 'F1', to: 'B' }, 9), ctx(0)))
      .state.fleets.F1!.movement!.arrivesAt;

  const boosted = (30 / 11) * HOUR;
  const tryEquip = (over: Partial<Hero>, id: string) =>
    kernel.applyAction(moving(over), equip(id), ctx(0));

  it('действует только надетой: в пуле — ноль, в слоте — +10%', () => {
    expect(eta(moving({ passives: ['rush'], equipped: [] }))).toBeCloseTo(3 * HOUR, 0);
    expect(eta(moving({ passives: ['rush'], equipped: ['rush'] }))).toBeCloseTo(boosted, 0);
    // Постоянная пассивка по-прежнему работает без всякого слота.
    expect(eta(moving({ passives: ['swift'], equipped: [] }))).toBeCloseTo(boosted, 0);
  });

  it('надевается своя надеваемая пассивка; чужая и постоянная — нет', () => {
    const worn = okApply(tryEquip({ passives: ['rush'], equipped: [] }, 'rush'));
    expect(worn.state.heroes!['hero:p1']!.equipped).toEqual(['rush']);
    expect(eta(worn.state)).toBeCloseTo(boosted, 0);
    expect(errCode(tryEquip({ passives: [], equipped: [] }, 'rush'))).toBe('E_NOT_OWNED');
    // Постоянная пассивка — не предмет для слота: она и так работает всегда.
    expect(errCode(tryEquip({ passives: ['swift'], equipped: [] }, 'swift'))).toBe('E_NO_ABILITY');
  });

  it('делит бюджет слотов со способностями и снимается как они', () => {
    const two = ['corridor', 'annihilate'];
    expect(errCode(tryEquip({ abilities: two, passives: ['rush'], equipped: two }, 'rush'))).toBe(
      'E_NO_SLOTS',
    );
    const on = moving({ passives: ['rush'], equipped: ['rush'] });
    const unequip = act('hero.unequip', 'p1', { heroId: 'hero:p1', abilityId: 'rush' });
    const off = okApply(kernel.applyAction(on, unequip, ctx(0)));
    expect(off.state.heroes!['hero:p1']!.equipped).toEqual([]);
    expect(eta(off.state)).toBeCloseTo(3 * HOUR, 0);
  });
});

describe('hero — надеть/снять скилл: владение против ношения (HPR-1.2)', () => {
  const kernel = createKernel([heroModule]);
  const equip = (abilityId: string, seq = 1): Action =>
    act('hero.equip', 'p1', { heroId: 'hero:p1', abilityId }, seq);
  const unequip = (abilityId: string, seq = 1): Action =>
    act('hero.unequip', 'p1', { heroId: 'hero:p1', abilityId }, seq);

  /** Герой РЕДКОСТИ `rare` — по каталогу это два слота под скиллы. */
  function owner(over?: Partial<Hero>): GameState {
    const st = world();
    Object.assign(st.heroes!['hero:p1']!, {
      grade: 'rare',
      abilities: ['corridor', 'annihilate', 'burst'],
      equipped: [],
      ...over,
    });
    return st;
  }

  it('надевает то, чем владеет, и это становится кастуемым', () => {
    const r = okApply(kernel.applyAction(owner(), equip('corridor'), ctx(0)));
    expect(r.state.heroes!['hero:p1']?.equipped).toEqual(['corridor']);
    expect(r.events.map((e) => e.type)).toContain('hero.equipped');
  });

  it('НЕ надевает то, чем не владеет — иначе вся ось коллекции обходится', () => {
    // `ghost` есть в каталоге способностей, но не в пуле героя.
    expect(errCode(kernel.applyAction(owner(), equip('ghost'), ctx(0)))).toBe('E_NOT_OWNED');
  });

  it('упирается в бюджет редкости: у `rare` два слота, третий отказан', () => {
    let st = owner();
    st = okApply(kernel.applyAction(st, equip('corridor', 1), ctx(0))).state;
    st = okApply(kernel.applyAction(st, equip('annihilate', 2), ctx(0))).state;
    expect(errCode(kernel.applyAction(st, equip('burst', 3), ctx(0)))).toBe('E_NO_SLOTS');
    // …а после снятия место освобождается: слоты обратимы, в отличие от фиттингов.
    const freed = okApply(kernel.applyAction(st, unequip('corridor', 4), ctx(0))).state;
    const ok = okApply(kernel.applyAction(freed, equip('burst', 5), ctx(0)));
    expect(ok.state.heroes!['hero:p1']?.equipped).toEqual(['annihilate', 'burst']);
  });

  it('дважды одно и то же не надевается', () => {
    const st = okApply(kernel.applyAction(owner(), equip('corridor', 1), ctx(0))).state;
    expect(errCode(kernel.applyAction(st, equip('corridor', 2), ctx(0)))).toBe(
      'E_ALREADY_EQUIPPED',
    );
  });

  it('каст читает НАДЕТОЕ, а не «что есть»', () => {
    const st = owner({ equipped: [] });
    // Владеет `corridor`, но не носит — каст отказан.
    expect(
      errCode(
        kernel.applyAction(st, act('hero.ability', 'p1', { heroId: 'hero:p1', abilityId: 'corridor', target: 'B' }), ctx(0)),
      ),
    ).toBe('E_NOT_EQUIPPED');
  });

  it('СТАРЫЙ герой без поля `equipped` кастует как раньше — реплеи не ломаются', () => {
    const legacy = world();
    Object.assign(legacy.heroes!['hero:p1']!, {
      grade: 'common', // всего один слот…
      // Носит два при бюджете в один — наследие; `burst` он тоже ВЛАДЕЕТ, иначе
      // проверка упрётся в гейт владения и до бюджета не доедет.
      abilities: ['corridor', 'annihilate', 'burst'],
    });
    delete legacy.heroes!['hero:p1']!.equipped;
    // Ничего не отвалилось: старый расклад считается надетым целиком.
    const r = kernel.applyAction(
      legacy,
      act('hero.ability', 'p1', { heroId: 'hero:p1', abilityId: 'corridor', target: 'B' }),
      ctx(0),
    );
    expect(r.ok).toBe(true);
    // И это не «почти как раньше»: у старого героя НАДЕТЫМ считается всё, чем он
    // владеет, поэтому надеть что-то ещё нечего — оно уже на нём.
    expect(errCode(kernel.applyAction(legacy, equip('burst'), ctx(0)))).toBe(
      'E_ALREADY_EQUIPPED',
    );
    // Бюджет начинает действовать с первого СНЯТИЯ: оно материализует `equipped`,
    // и дальше расклад может только сокращаться к бюджету, но не расти сверх него.
    const shrunk = okApply(kernel.applyAction(legacy, unequip('corridor'), ctx(0))).state;
    expect(shrunk.heroes!['hero:p1']?.equipped).toEqual(['annihilate', 'burst']);
    expect(errCode(kernel.applyAction(shrunk, equip('corridor', 2), ctx(0)))).toBe('E_NO_SLOTS');
  });

  it('чужого героя не переодеть', () => {
    expect(
      errCode(kernel.applyAction(owner(), act('hero.equip', 'p2', { heroId: 'hero:p1', abilityId: 'corridor' }), ctx(0))),
    ).toBe('E_FORBIDDEN');
  });

  it('снять можно только надетое', () => {
    expect(errCode(kernel.applyAction(owner(), unequip('corridor'), ctx(0)))).toBe(
      'E_NOT_EQUIPPED',
    );
  });
});

describe('hero — навык требует корпус (HPR-1.7.2)', () => {
  const kernel = createKernel([heroModule]);
  // The fixture plus one flagship hull and two skills tied to it.
  const hullData: GameData = {
    ...data,
    units: { ...data.units, hero_ram: { ...data.units.hero!, traits: ['hero', 'flagship'] } },
    heroAbilities: { ...data.heroAbilities, ram: { ...data.heroAbilities.burst!, hulls: ['hero_ram'] } },
    heroPassives: { ...data.heroPassives, brace: { ...data.heroPassives.rush!, hulls: ['hero_ram'] } },
  };
  const at = (now: number): Context => ({ now, data: hullData });
  function owner(over?: Partial<Hero>): GameState {
    const st = world();
    st.players.p1!.arsenal = { hulls: ['hero_ram'], modules: [] };
    Object.assign(st.heroes!['hero:p1']!, {
      grade: 'rare', abilities: ['ram', 'burst'], passives: ['brace'], equipped: [], ...over,
    });
    return st;
  }
  const equip = (abilityId: string): Action =>
    act('hero.equip', 'p1', { heroId: 'hero:p1', abilityId });
  const hull = (unit: string): Action =>
    act('hero.flagship', 'p1', { heroId: 'hero:p1', unit, modules: [] });

  it('надевается только на своём корпусе — и способность, и пассивка', () => {
    expect(errCode(kernel.applyAction(owner(), equip('ram'), at(0)))).toBe('E_WRONG_HULL');
    expect(errCode(kernel.applyAction(owner(), equip('brace'), at(0)))).toBe('E_WRONG_HULL');
    const onRam = owner({ flagship: 'hero_ram' });
    expect(okApply(kernel.applyAction(onRam, equip('ram'), at(0))).state.heroes!['hero:p1']!.equipped).toEqual(['ram']);
    expect(okApply(kernel.applyAction(onRam, equip('brace'), at(0))).state.heroes!['hero:p1']!.equipped).toEqual(['brace']);
  });

  it('смена корпуса снимает неподходящий навык в пул, остальные остаются', () => {
    const worn = owner({ flagship: 'hero_ram', equipped: ['ram', 'burst'] });
    const r = okApply(kernel.applyAction(worn, hull('hero'), at(0)));
    const hero = r.state.heroes!['hero:p1']!;
    expect(hero.equipped).toEqual(['burst']);
    expect(hero.abilities).toEqual(['ram', 'burst']);
    expect(r.events.filter((e) => e.type === 'hero.unequipped').map((e) => (e.payload as { abilityId: string }).abilityId)).toEqual(['ram']);
    // Back on its hull the skill fits again, and the switch itself touched nothing else.
    const back = okApply(kernel.applyAction(r.state, hull('hero_ram'), at(0)));
    expect(back.state.heroes!['hero:p1']!.equipped).toEqual(['burst']);
    expect(okApply(kernel.applyAction(back.state, equip('ram'), at(0))).state.heroes!['hero:p1']!.equipped).toEqual(['burst', 'ram']);
  });

  it('старый герой без `equipped` теряет при смене корпуса только неподходящее', () => {
    const legacy = owner({ flagship: 'hero_ram' });
    delete legacy.heroes!['hero:p1']!.equipped;
    const r = okApply(kernel.applyAction(legacy, hull('hero'), at(0)));
    expect(r.state.heroes!['hero:p1']!.equipped).toEqual(['burst']);
  });
});
