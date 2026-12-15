import { describe, it, expect } from 'vitest';
import { createKernel } from '../kernel/kernel';
import { armyModule } from './army';
import { constructionModule } from './construction';
import { diplomacyModule } from './diplomacy';
import { movementModule } from './movement';
import { setMapShare, setStance } from '../state/diplomacy';
import {
  createInitialState,
  type Fleet,
  type GameState,
  type Planet,
  type Player,
} from '../state/gameState';
import { parseGameData, type GameData } from '../data/schemas';
import type { Action, ApplyResult, Context } from '../action/types';
import { deepFreeze } from '../util/clone';

const data: GameData = parseGameData({
  version: '0.1.0',
  resources: ['metal'],
  units: {
    cruiser: {
      faction: 'x',
      domain: 'space',
      stats: { attack: 5, defense: 5, speed: 6, hp: 40, cargoCapacity: 2 },
    },
    dropship: {
      faction: 'x',
      domain: 'space',
      stats: { attack: 1, defense: 2, speed: 6, hp: 50, cargoCapacity: 12 },
    },
    militia: {
      faction: 'x',
      domain: 'ground',
      stats: { attack: 4, defense: 8, speed: 0, hp: 20, cargoSize: 1 },
    },
    tank: {
      faction: 'x',
      domain: 'ground',
      stats: { attack: 20, defense: 16, speed: 0, hp: 50, cargoSize: 3 },
    },
    orbital_aa: {
      faction: 'x',
      domain: 'ground',
      traits: ['immobile'],
      stats: { attack: 4, defense: 14, speed: 0, hp: 30, aaDamage: 12, cargoSize: 2 },
    },
  },
  factions: {},
  buildings: {},
  events: {},
});
const ctx: Context = { now: 0, data };
const HOUR = 3_600_000;
const at = (now: number): Context => ({ now, data });
/** Прокрутить мир до `now` — именно так созревает часовая погрузка (CARGO-1). */
function advanced(kernel: ReturnType<typeof createKernel>, st: GameState, now: number): GameState {
  const r = kernel.advanceTo(st, at(now));
  if (!r.ok) throw new Error(`advance failed: ${r.code}`);
  return r.state;
}

function player(id: string): Player {
  return { id, name: id, faction: 'x', status: 'active', resources: {} };
}
function planet(id: string, owner: string | null, garrison: Array<[string, number]> = []): Planet {
  return {
    id,
    owner,
    position: { x: 0, y: 0 },
    resources: {},
    buildings: [],
    garrison: garrison.map(([unit, count]) => ({ unit, count })),
    traits: [],
  };
}
function fleet(
  id: string,
  owner: string,
  location: string | null,
  units: Array<[string, number]> = [],
  landing: Array<[string, number]> = [],
): Fleet {
  return {
    id,
    owner,
    location,
    movement: null,
    units: units.map(([unit, count]) => ({ unit, count })),
    landing: landing.map(([unit, count]) => ({ unit, count })),
    traits: [],
  };
}
function stateWith(opts: { players?: Player[]; planets?: Planet[]; fleets?: Fleet[] }): GameState {
  const s = createInitialState({ seed: 'army', version: { data: '0.1.0', manifest: '1' } });
  const players: Record<string, Player> = {};
  for (const x of opts.players ?? []) players[x.id] = x;
  const planets: Record<string, Planet> = {};
  for (const x of opts.planets ?? []) planets[x.id] = x;
  const fleets: Record<string, Fleet> = {};
  for (const x of opts.fleets ?? []) fleets[x.id] = x;
  return { ...s, players, planets, fleets };
}
const load = (fleetId: string, unit: string, count?: number, playerId = 'p1'): Action => ({
  id: `a:${playerId}:1`,
  type: 'army.load',
  playerId,
  payload: { fleetId, unit, count },
  issuedAt: 0,
});
const move = (fleetId: string, to: string, playerId = 'p1'): Action => ({
  id: `a:${playerId}:move`,
  type: 'fleet.move',
  playerId,
  payload: { fleetId, to },
  issuedAt: 0,
});
const unload = (fleetId: string, unit: string, count?: number, playerId = 'p1'): Action => ({
  id: `a:${playerId}:2`,
  type: 'army.unload',
  playerId,
  payload: { fleetId, unit, count },
  issuedAt: 0,
});
function okApply(r: ApplyResult) {
  if (!r.ok) throw new Error(`apply failed: ${r.code}`);
  return r;
}
function errCode(r: ApplyResult): string {
  if (r.ok) throw new Error('expected rejection, got ok');
  return r.code;
}

const base = () =>
  stateWith({
    players: [player('p1')],
    planets: [
      planet('A', 'p1', [
        ['militia', 4],
        ['tank', 2],
      ]),
    ],
    fleets: [fleet('F', 'p1', 'A', [['cruiser', 2]])], // capacity 2×2 = 4
  });

describe('ground production receiver', () => {
  const kernel = createKernel([constructionModule, armyModule]);
  const rally = (fleetId: string, enabled: boolean): Action => ({
    ...load(fleetId, 'militia'), type: 'army.rally', payload: { planetId: 'A', fleetId, enabled },
  });
  function complete(st: GameState, at: number, unit: string, count: number): GameState {
    return advanced(kernel, { ...st, scheduled: [...st.scheduled, {
      id: 'build:' + at, at, seq: st.scheduleSeq, type: 'construction.complete',
      payload: { kind: 'unit', planetId: 'A', playerId: 'p1', unit, count },
    }] }, at);
  }

  it('reserves fresh units up to the remaining capacity and leaves overflow and earlier troops on the planet', () => {
    const configured = okApply(kernel.applyAction(base(), rally('F', true), ctx)).state;
    expect(configured.fleets.F?.loading).toBeUndefined();
    const tanks = complete(configured, 1, 'tank', 2);
    expect(tanks.fleets.F?.loading).toMatchObject([{ unit: 'tank', count: 1 }]);
    const troops = complete(tanks, 2, 'militia', 2);
    expect(troops.fleets.F?.loading).toMatchObject([{ unit: 'tank', count: 1 }, { unit: 'militia', count: 1 }]);
    expect(troops.fleets.F?.landing).toEqual([]);
    const full = advanced(kernel, troops, HOUR + 2);
    expect(full.fleets.F?.landing).toMatchObject([{ unit: 'tank', count: 1 }, { unit: 'militia', count: 1 }]);
    const overflow = complete(full, HOUR + 3, 'militia', 1);
    expect(overflow.fleets.F?.loading).toBeUndefined();
    expect(overflow.planets.A?.garrison).toMatchObject([{ unit: 'militia', count: 6 }, { unit: 'tank', count: 3 }]);
  });

  it('only accepts an owned fleet at the planet and can switch off even after departure', () => {
    const st = base();
    st.fleets.enemy = fleet('enemy', 'p2', 'A');
    expect(errCode(kernel.applyAction(st, rally('enemy', true), ctx))).toBe('E_NO_FLEET');
    const on = okApply(kernel.applyAction(st, rally('F', true), ctx)).state;
    on.fleets.F!.location = 'B';
    const away = complete(on, 1, 'militia', 1);
    expect(away.fleets.F?.loading).toBeUndefined();
    const off = okApply(kernel.applyAction(away, rally('F', false), at(1))).state;
    off.fleets.F!.location = 'A';
    const home = complete(off, 2, 'militia', 1);
    expect(home.fleets.F?.loading).toBeUndefined();
    expect(home.planets.A?.garrison[0]?.count).toBe(6);
  });
});

describe('army module — loading ground army onto fleets', () => {
  it('loads ground army from the garrison into the fleet — after the hour, not at once', () => {
    const kernel = createKernel([armyModule]);
    const r = okApply(kernel.applyAction(base(), load('F', 'militia', 3), ctx));
    // Заказ принят, но трюм ещё пуст, а рота — на месте: она СТОИТ в гарнизоне.
    expect(r.state.fleets.F?.landing ?? []).toEqual([]);
    expect(r.state.planets.A?.garrison).toMatchObject([
      { unit: 'militia', count: 4 },
      { unit: 'tank', count: 2 },
    ]);
    expect(r.state.fleets.F?.loading).toMatchObject([
      { unit: 'militia', count: 3, from: 'A', startAt: 0, doneAt: HOUR },
    ]);
    expect(r.events.map((e) => e.type)).toContain('army.loading');
    expect(r.events.map((e) => e.type)).not.toContain('army.loaded');

    // Час прошёл — вот теперь рота на борту, и заявки больше нет.
    const done = advanced(kernel, r.state, HOUR);
    expect(done.fleets.F?.landing).toMatchObject([{ unit: 'militia', count: 3 }]);
    expect(done.planets.A?.garrison).toMatchObject([
      { unit: 'militia', count: 1 },
      { unit: 'tank', count: 2 },
    ]);
    expect(done.fleets.F?.loading).toBeUndefined();
  });

  it('до срока не поднимает НИЧЕГО — даже за минуту до', () => {
    const kernel = createKernel([armyModule]);
    const r = okApply(kernel.applyAction(base(), load('F', 'militia', 3), ctx));
    const almost = advanced(kernel, r.state, HOUR - 60_000);
    expect(almost.fleets.F?.landing ?? []).toEqual([]);
    expect(almost.fleets.F?.loading).toHaveLength(1);
  });

  it('идущая погрузка БРОНИРУЕТ гарнизон: второй флот у того же мира её не вычерпает', () => {
    const kernel = createKernel([armyModule]);
    const st = stateWith({
      players: [player('p1')],
      planets: [planet('A', 'p1', [['militia', 4]])],
      fleets: [
        fleet('F', 'p1', 'A', [['dropship', 1]]),
        fleet('G', 'p1', 'A', [['dropship', 1]]),
      ],
    });
    const first = okApply(kernel.applyAction(st, load('F', 'militia', 3), ctx)).state;
    // В гарнизоне ЧЕТЫРЕ и все на месте, но три уже обещаны — свободна одна.
    expect(first.planets.A?.garrison).toMatchObject([{ unit: 'militia', count: 4 }]);
    expect(errCode(kernel.applyAction(first, load('G', 'militia', 2, 'p1'), ctx))).toBe('E_NO_ARMY');
    okApply(kernel.applyAction(first, load('G', 'militia', 1, 'p1'), ctx));
  });

  it('ушёл — значит отменил: заявка снимается в тот же миг, а не висит бронью весь час', () => {
    // Через НАСТОЯЩЕЕ движение: правило держится на факте `fleet.departed`, и
    // подделка этого факта проверяла бы подделку.
    const kernel = createKernel([movementModule, armyModule]);
    const st = stateWith({
      players: [player('p1')],
      planets: [planet('A', 'p1', [['militia', 4]]), planet('B', 'p1')],
      fleets: [fleet('F', 'p1', 'A', [['dropship', 1]]), fleet('G', 'p1', 'A', [['dropship', 1]])],
    });
    st.planets.B!.position = { x: 10, y: 0 };
    st.planets.A!.links = ['B'];
    st.planets.B!.links = ['A'];
    const ordered = okApply(kernel.applyAction(st, load('F', 'militia', 3), ctx)).state;
    expect(errCode(kernel.applyAction(ordered, load('G', 'militia', 2), ctx))).toBe('E_NO_ARMY');

    const flight = okApply(kernel.applyAction(ordered, move('F', 'B'), ctx));
    const flew = flight.state;
    expect(flew.fleets.F?.loading).toBeUndefined(); // заявка снята сразу
    // AUDM-4: и снята не молча — игроку есть о чём сказать.
    expect(flight.events.filter((e) => e.type === 'army.load.cancelled').map((e) => e.payload)).toEqual([
      { fleetId: 'F', planetId: 'A', unit: 'militia', count: 3, owner: 'p1' },
    ]);
    expect(flew.planets.A?.garrison).toMatchObject([{ unit: 'militia', count: 4 }]); // ничего не пропало
    okApply(kernel.applyAction(flew, load('G', 'militia', 4), ctx)); // бронь отпустила гарнизон

    // И час спустя улетевший ничего не «догружает».
    const later = advanced(kernel, flew, HOUR);
    expect(later.fleets.F?.landing ?? []).toEqual([]);
  });

  it('вылет без идущей погрузки ничего не отменяет (AUDM-4)', () => {
    const kernel = createKernel([movementModule, armyModule]);
    const st = stateWith({
      players: [player('p1')],
      planets: [planet('A', 'p1', [['militia', 4]]), planet('B', 'p1')],
      fleets: [fleet('F', 'p1', 'A', [['dropship', 1]])],
    });
    st.planets.B!.position = { x: 10, y: 0 };
    st.planets.A!.links = ['B'];
    st.planets.B!.links = ['A'];
    const r = okApply(kernel.applyAction(st, move('F', 'B'), ctx));
    expect(r.events.map((e) => e.type)).not.toContain('army.load.cancelled');
  });

  it('rejects loading beyond the fleet transport capacity', () => {
    const kernel = createKernel([armyModule]);
    // cruiser×2 → capacity 4; a single tank costs 3, two tanks cost 6 > 4.
    expect(errCode(kernel.applyAction(base(), load('F', 'tank', 2), ctx))).toBe('E_NO_CAPACITY');
    // one tank (3) fits; nothing is lost on the failed order.
    const st = base();
    okApply(kernel.applyAction(st, load('F', 'tank', 1), ctx));
    expect(errCode(kernel.applyAction(st, load('F', 'tank', 2), ctx))).toBe('E_NO_CAPACITY');
  });

  it('a dropship lifts a whole invasion force', () => {
    const kernel = createKernel([armyModule]);
    const st = stateWith({
      players: [player('p1')],
      planets: [planet('A', 'p1', [['tank', 5]])],
      fleets: [fleet('F', 'p1', 'A', [['dropship', 1]])], // capacity 12
    });
    const r = okApply(kernel.applyAction(st, load('F', 'tank', 4), ctx)); // 4 × 3 = 12, exactly full
    // Трюм занят ОБЕЩАНИЕМ, ещё до того как танки въехали: иначе два заказа подряд
    // пообещали бы один и тот же отсек.
    expect(errCode(kernel.applyAction(r.state, load('F', 'tank', 1), ctx))).toBe('E_NO_CAPACITY');
    const done = advanced(kernel, r.state, HOUR);
    expect(done.fleets.F?.landing).toMatchObject([{ unit: 'tank', count: 4 }]);
    expect(errCode(kernel.applyAction(done, load('F', 'tank', 1), at(HOUR)))).toBe('E_NO_CAPACITY');
  });

  it('rejects a space unit as cargo (only the ground army is carried)', () => {
    const kernel = createKernel([armyModule]);
    expect(errCode(kernel.applyAction(base(), load('F', 'cruiser', 1), ctx))).toBe('E_NOT_GROUND');
  });

  it('rejects loading more army than the garrison holds', () => {
    const kernel = createKernel([armyModule]);
    expect(errCode(kernel.applyAction(base(), load('F', 'militia', 9), ctx))).toBe('E_NO_ARMY');
  });

  it('rejects loading a fixed emplacement (immobile orbital AA)', () => {
    const kernel = createKernel([armyModule]);
    const st = stateWith({
      players: [player('p1')],
      planets: [planet('A', 'p1', [['orbital_aa', 2]])],
      fleets: [fleet('F', 'p1', 'A', [['dropship', 1]])], // ample capacity
    });
    expect(errCode(kernel.applyAction(st, load('F', 'orbital_aa', 1), ctx))).toBe('E_IMMOBILE');
    expect(st.planets.A?.garrison).toMatchObject([{ unit: 'orbital_aa', count: 2 }]); // nothing moved
  });
});

describe('army module — unloading and validation', () => {
  it('unloads carried army back onto an owned world', () => {
    const kernel = createKernel([armyModule]);
    const st = stateWith({
      players: [player('p1')],
      planets: [planet('A', 'p1', [['militia', 1]])],
      fleets: [fleet('F', 'p1', 'A', [['cruiser', 2]], [['militia', 2]])],
    });
    const r = okApply(kernel.applyAction(st, unload('F', 'militia', 2), ctx));
    // Выгрузка идёт час, как погрузка (решение владельца 2026-09-26): до срока войска на борту.
    expect(r.state.fleets.F?.landing).toMatchObject([{ unit: 'militia', count: 2 }]);
    expect(r.state.fleets.F?.unloading).toMatchObject([
      { unit: 'militia', count: 2, to: 'A', startAt: 0, doneAt: HOUR },
    ]);
    expect(r.events.map((e) => e.type)).toContain('army.unloading');
    const done = kernel.advanceTo(r.state, at(HOUR));
    if (!done.ok) throw new Error(done.code);
    expect(done.state.fleets.F?.landing).toEqual([]);
    expect(done.state.fleets.F?.unloading).toBeUndefined();
    expect(done.state.planets.A?.garrison).toMatchObject([{ unit: 'militia', count: 3 }]); // 1 + 2 merged
    expect(done.events.map((e) => e.type)).toContain('army.unloaded');
  });

  it('улёт до срока отменяет выгрузку — десант остаётся на борту', () => {
    const kernel = createKernel([armyModule, movementModule]);
    const st = stateWith({
      players: [player('p1')],
      planets: [planet('A', 'p1'), planet('B', 'p1')],
      fleets: [fleet('F', 'p1', 'A', [['cruiser', 2]], [['militia', 2]])],
    });
    st.planets.A!.links = ['B'];
    st.planets.B!.links = ['A'];
    const ordered = okApply(kernel.applyAction(st, unload('F', 'militia', 2), ctx));
    const gone = okApply(kernel.applyAction(ordered.state, move('F', 'B'), ctx));
    expect(gone.state.fleets.F?.unloading).toBeUndefined();
    // AUDM-4 и для выгрузки: снята не молча — игрок узнаёт, что десант остался на борту.
    expect(gone.events.filter((e) => e.type === 'army.unload.cancelled').map((e) => e.payload)).toEqual([
      { fleetId: 'F', planetId: 'A', unit: 'militia', count: 2, owner: 'p1' },
    ]);
    expect(gone.events.map((e) => e.type)).not.toContain('army.load.cancelled');
    const later = advanced(kernel, gone.state, 2 * HOUR);
    expect(later.planets.A?.garrison).toEqual([]);
    expect(later.fleets.F?.landing).toMatchObject([{ unit: 'militia', count: 2 }]);
  });

  it('обещанное выгрузке второй приказ не возьмёт; мир, ставший чужим, десант не принимает', () => {
    const kernel = createKernel([armyModule]);
    const st = stateWith({
      players: [player('p1'), player('p2')],
      planets: [planet('A', 'p1')],
      fleets: [fleet('F', 'p1', 'A', [['cruiser', 2]], [['militia', 2]])],
    });
    const first = okApply(kernel.applyAction(st, unload('F', 'militia', 2), ctx));
    expect(errCode(kernel.applyAction(first.state, unload('F', 'militia', 1), ctx))).toBe('E_NO_ARMY');
    const lost = structuredClone(first.state);
    lost.planets.A!.owner = 'p2'; // мир взят, пока шла выгрузка
    const later = advanced(kernel, lost, HOUR);
    expect(later.planets.A?.garrison).toEqual([]);
    expect(later.fleets.F?.landing).toMatchObject([{ unit: 'militia', count: 2 }]);
  });

  it('rejects unauthorized, busy, or wrong-planet transfers', () => {
    const kernel = createKernel([armyModule]);
    // not your fleet — opaque code, indistinguishable from a non-existent id (A06)
    expect(errCode(kernel.applyAction(base(), load('F', 'militia', 1, 'p2'), ctx))).toBe(
      'E_NO_FLEET',
    );
    // fleet in transit
    const moving = base();
    moving.fleets.F!.location = null;
    moving.fleets.F!.movement = { from: 'A', to: 'B', departedAt: 0, arrivesAt: 10 };
    expect(errCode(kernel.applyAction(moving, load('F', 'militia', 1), ctx))).toBe('E_FLEET_BUSY');
    // docked at a world you do not own
    const abroad = stateWith({
      players: [player('p1')],
      planets: [planet('A', 'p2', [['militia', 2]])],
      fleets: [fleet('F', 'p1', 'A', [['cruiser', 2]])],
    });
    expect(errCode(kernel.applyAction(abroad, load('F', 'militia', 1), ctx))).toBe('E_FORBIDDEN');
  });

  it('rejects malformed payloads', () => {
    const kernel = createKernel([armyModule]);
    expect(errCode(kernel.applyAction(base(), { ...load('F', 'militia'), payload: {} }, ctx))).toBe(
      'E_BAD_PAYLOAD',
    );
    expect(errCode(kernel.applyAction(base(), load('F', 'militia', 0), ctx))).toBe('E_BAD_PAYLOAD');
    expect(errCode(kernel.applyAction(base(), load('ghost', 'militia', 1), ctx))).toBe(
      'E_NO_FLEET',
    );
  });

  it('does not mutate the input state', () => {
    const kernel = createKernel([armyModule]);
    const st = deepFreeze(base());
    okApply(kernel.applyAction(st, load('F', 'militia', 2), ctx));
    expect(st.planets.A?.garrison[0]).toEqual({ unit: 'militia', count: 4 }); // input untouched
    expect(st.fleets.F?.landing).toEqual([]);
  });
});

describe('army — раненые выжившие перевозятся (2026-11-02)', () => {
  // После боя раны остаются (combat.ts), и старое правило «грузить только здоровых»
  // запирало выживших на мире без госпиталя. Теперь едет любой стек — как есть.
  const wounded = {
    unit: 'militia',
    count: 4,
    hp: 40, // половина от 4 × 20
    modules: ['plate'],
    battles: 2,
    damageDealt: 30,
    promoted: 0.25,
  };
  const st = () =>
    stateWith({
      players: [player('p1')],
      planets: [
        { ...planet('A', 'p1', [['militia', 2]]), garrison: [{ unit: 'militia', count: 2 }, { ...wounded }] },
        planet('B', 'p1'),
      ],
      fleets: [fleet('F', 'p1', 'A', [['dropship', 1]])],
    });

  it('погрузка берёт раненых: здоровье, оснастка и выслуга едут с ними, раны не размазываются', () => {
    const kernel = createKernel([armyModule]);
    const r = okApply(kernel.applyAction(st(), load('F', 'militia', 5), ctx));
    const done = advanced(kernel, r.state, HOUR);
    // Целый стек ушёл целым, от раненого — три из четырёх с ¾ пула ран.
    expect(done.fleets.F?.landing).toMatchObject([
      { unit: 'militia', count: 2 },
      { ...wounded, count: 3, hp: 30 },
    ]);
    expect(done.planets.A?.garrison).toMatchObject([{ ...wounded, count: 1, hp: 10 }]);
  });

  it('один раненый стек грузится и высаживается без потерь', () => {
    const kernel = createKernel([armyModule]);
    const only = st();
    only.planets.A!.garrison = [{ ...wounded }];
    const loaded = advanced(kernel, okApply(kernel.applyAction(only, load('F', 'militia', 4), ctx)).state, HOUR);
    expect(loaded.fleets.F?.landing).toEqual([wounded]);
    expect(loaded.planets.A?.garrison).toEqual([]);
    const ordered = okApply(kernel.applyAction(loaded, unload('F', 'militia', 4), at(HOUR)));
    const landed = advanced(kernel, ordered.state, 2 * HOUR);
    expect(landed.planets.A?.garrison).toEqual([wounded]);
    expect(landed.fleets.F?.landing).toEqual([]);
  });

  it('игрок выбирает, кого поднимать первыми: раненых или целых', () => {
    const kernel = createKernel([armyModule]);
    const first = (f: 'wounded' | 'healthy'): Action => ({ ...load('F', 'militia', 3), payload: { fleetId: 'F', unit: 'militia', count: 3, first: f } });
    const w = advanced(kernel, okApply(kernel.applyAction(st(), first('wounded'), ctx)).state, HOUR);
    expect(w.fleets.F?.landing).toEqual([{ ...wounded, count: 3, hp: 30 }]);
    expect(w.planets.A?.garrison).toMatchObject([{ unit: 'militia', count: 2 }, { ...wounded, count: 1, hp: 10 }]);
    const hl = advanced(kernel, okApply(kernel.applyAction(st(), first('healthy'), ctx)).state, HOUR);
    expect(hl.fleets.F?.landing).toEqual([{ unit: 'militia', count: 2 }, { ...wounded, count: 1, hp: 10 }]);
    expect(hl.planets.A?.garrison).toMatchObject([{ ...wounded, count: 3, hp: 30 }]);
  });

  it('неизвестная очерёдность отклоняется', () => {
    const kernel = createKernel([armyModule]);
    const bad: Action = { ...load('F', 'militia', 1), payload: { fleetId: 'F', unit: 'militia', count: 1, first: 'random' } };
    expect(errCode(kernel.applyAction(st(), bad, ctx))).toBe('E_BAD_PAYLOAD');
  });

  it('больше, чем есть во всех стеках, не поднять', () => {
    const kernel = createKernel([armyModule]);
    expect(errCode(kernel.applyAction(st(), load('F', 'militia', 7), ctx))).toBe('E_NO_ARMY');
  });
});

// BF-27: while a live battle references a world's garrison, that garrison is
// locked in — loading it onto ships mid-assault would dodge the resolve (the
// defender escapes unbloodied; the attacker wins an empty rock).
describe('army module — no mid-assault evacuation (BF-27)', () => {
  it('rejects army.load while a battle holds the garrison', () => {
    const kernel = createKernel([armyModule]);
    const st = base();
    st.battles['battle:1'] = {
      id: 'battle:1',
      location: 'A',
      phase: 'ground',
      sides: [
        { ref: { kind: 'landing', fleetId: 'X' }, owner: 'p2', role: 'attacker' as const },
        { ref: { kind: 'garrison', planetId: 'A' }, owner: 'p1', role: 'defender' as const },
      ],
      round: 1,
    };
    expect(errCode(kernel.applyAction(st, load('F', 'militia', 1), ctx))).toBe('E_UNDER_ASSAULT');
    // A battle at ANOTHER world locks nothing here.
    const other = base();
    other.battles['battle:2'] = {
      id: 'battle:2',
      location: 'B',
      phase: 'ground',
      sides: [
        { ref: { kind: 'landing', fleetId: 'X' }, owner: 'p2', role: 'attacker' as const },
        { ref: { kind: 'garrison', planetId: 'B' }, owner: 'p1', role: 'defender' as const },
      ],
      round: 1,
    };
    okApply(kernel.applyAction(other, load('F', 'militia', 1), ctx));
  });
});

// --- ALLY-LAND: высадка на мир СОЮЗНИКА ------------------------------------
// Заказ владельца: «добавь возможность высаживать к членам коалиции и к тем, с кем
// заключён обмен картами». В этой модели и коалиция, и обмен картами — это ОДНА
// стойка `alliance` (`victory.ts` считает коалицией взаимно-союзную клику, а
// `coverageFor` пулит разведку только по `alliance`), поэтому правило одно.
describe('army — ALLY-LAND: высадка к союзнику', () => {
  const kernel = createKernel([armyModule, diplomacyModule]);
  /** Мой флот с десантом в трюме стоит над миром игрока p2. */
  const abroad = (stance: 'war' | 'peace' | 'pact' | 'alliance'): GameState => {
    const f = fleet('F', 'p1', 'A', [['cruiser', 2]]);
    f.landing = [{ unit: 'militia', count: 3 }];
    const st = stateWith({
      players: [player('p1'), player('p2')],
      planets: [planet('A', 'p2', [['militia', 1]])],
      fleets: [f],
    });
    setStance(st, 'p1', 'p2', stance);
    return st;
  };

  it('на мир СОЮЗНИКА десант высаживается и пополняет ЕГО гарнизон', () => {
    const out = okApply(kernel.applyAction(abroad('alliance'), unload('F', 'militia', 2), ctx));
    const landed = advanced(kernel, out.state, HOUR); // на союзном мире — тот же час, что погрузка
    expect(landed.planets.A?.garrison.find((u) => u.unit === 'militia')?.count).toBe(3); // 1 + 2
    expect(landed.fleets.F?.landing?.find((u) => u.unit === 'militia')?.count).toBe(1);
  });

  it('мир и пакт НЕ пускают чужие войска — это решение принимают союзом', () => {
    for (const stance of ['peace', 'pact', 'war'] as const) {
      expect(errCode(kernel.applyAction(abroad(stance), unload('F', 'militia', 1), ctx)), stance).toBe(
        'E_FORBIDDEN',
      );
    }
  });

  it('поднять союзный гарнизон нельзя — помощь не должна быть вывозом обороны', () => {
    expect(errCode(kernel.applyAction(abroad('alliance'), load('F', 'militia', 1), ctx))).toBe(
      'E_FORBIDDEN',
    );
  });

  it('подкрепление в ИДУЩИЙ наземный бой союзника проходит (в этом весь смысл)', () => {
    const st = abroad('alliance');
    st.battles['battle:9'] = {
      id: 'battle:9',
      location: 'A',
      phase: 'ground',
      sides: [
        { ref: { kind: 'landing', fleetId: 'X' }, owner: 'p3', role: 'attacker' as const },
        { ref: { kind: 'garrison', planetId: 'A' }, owner: 'p2', role: 'defender' as const },
      ],
      round: 1,
    };
    const out = okApply(kernel.applyAction(st, unload('F', 'militia', 2), ctx));
    const landed = advanced(kernel, out.state, HOUR);
    expect(landed.planets.A?.garrison.find((u) => u.unit === 'militia')?.count).toBe(3);
  });

  it('ДОГОВОР об обмене картами тоже пускает десант — без союза и без общей войны', () => {
    const st = abroad('peace');
    setMapShare(st, 'p1', 'p2', true);
    const out = okApply(kernel.applyAction(st, unload('F', 'militia', 2), ctx));
    const landed = advanced(kernel, out.state, HOUR);
    expect(landed.planets.A?.garrison.find((u) => u.unit === 'militia')?.count).toBe(3);
    // но поднять чужой гарнизон он по-прежнему не даёт
    expect(errCode(kernel.applyAction(st, load('F', 'militia', 1), ctx))).toBe('E_FORBIDDEN');
  });

  it('без модуля дипломатии правило деградирует мягко: читается D1-стойка', () => {
    const bare = createKernel([armyModule]); // capability `diplomacy` отсутствует
    okApply(bare.applyAction(abroad('alliance'), unload('F', 'militia', 1), ctx));
    expect(errCode(bare.applyAction(abroad('peace'), unload('F', 'militia', 1), ctx))).toBe(
      'E_FORBIDDEN',
    );
  });
});
