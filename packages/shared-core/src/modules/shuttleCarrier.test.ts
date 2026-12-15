/**
 * НОСИТЕЛЬ КАК МОБИЛЬНЫЙ КОСМОПОРТ (SHU-2.1, заказ владельца).
 *
 * Резолюция владельца (`shuttles-roadmap.md` §0.1): носитель — не корпус с красивым
 * именем, а ВТОРАЯ БАЗА челноков. Всё, что делает космопорт — вмещает, держит топливо,
 * выпускает и принимает обратно, — он делает тоже, только едет вместе с флотом. Отсюда
 * правила, которые здесь и проверяются:
 *
 * 1. **Вместимость даёт КОРПУС** — его трюм (`cargoCapacity`, общий с десантом с SHU-5.1),
 *    и ноль читается как «не база» —
 *    ровно как у порта: корабль, вмещающий ноль челноков, ничем не отличается от того,
 *    который их не носит вовсе, поэтому отдельного флага «носитель» нет.
 * 2. **Челнок попадает на борт перегрузкой в своём порту** (`shuttle.load`), потому что
 *    строится он всё так же в космопорте (SHU-1.1). Обе стороны — свои.
 * 3. **Вылет с носителя — вдали от своих миров.** Радиус считается от НОСИТЕЛЯ, и это
 *    вся суть кирпича: флот бьёт челноками там, куда его порт не достаёт.
 * 4. **Возврат — на носитель**, и позиция берётся текущая: носитель мог сдвинуться.
 * 5. **Ангар не переживает свои корпуса.** Погибли носители — вместимость упала, лишние
 *    челноки списываются тем же правилом, что и у потерянного порта.
 */
import { describe, expect, it } from 'vitest';
import { createKernel } from '../kernel/kernel';
import { shuttleModule } from './shuttle';
import {
  createInitialState,
  type Fleet,
  type GameState,
  type Planet,
  type Player,
} from '../state/gameState';
import { parseGameData, type GameData } from '../data/schemas';
import type { Action, Context } from '../action/types';

const data: GameData = parseGameData({
  version: '0.1.0',
  resources: ['metal'],
  units: {
    cruiser: { faction: 'x', stats: { attack: 5, defense: 5, speed: 6, hp: 100 } },
    // Носитель: два места ангара на корпус, 40 hp — чтобы одна потеря корпуса роняла
    // вместимость ровно вдвое и правило 5 было видно числом.
    carrier: { faction: 'x', stats: { attack: 3, defense: 9, speed: 30, hp: 40, cargoCapacity: 2 } },
    interceptor: {
      faction: 'x',
      traits: ['shuttle'],
      // speed 100 единиц карты в час, радиус 180.
      stats: { attack: 12, defense: 3, speed: 100, hp: 10, strikeRange: 180 },
    },
  },
  factions: {},
  buildings: { spaceport: { name: 'Spaceport', cost: {}, buildTimeHours: 0, hp: 30, shuttleBay: 6 } },
  events: {},
});

const kernel = createKernel([shuttleModule]);
const at = (s: GameState): Context => ({ now: s.time, data });
const player = (id: string): Player => ({
  id,
  name: id,
  faction: 'x',
  status: 'active',
  resources: {},
});

const planet = (id: string, owner: string | null, x: number, port = false): Planet => ({
  id,
  owner,
  position: { x, y: 0 },
  resources: {},
  buildings: port ? [{ type: 'spaceport', level: 1, hp: 30 }] : [],
  garrison: [],
  traits: [],
});

const fleetAt = (id: string, owner: string, location: string, units: Fleet['units']): Fleet => ({
  id,
  owner,
  location,
  movement: null,
  units,
  traits: [],
  battleId: null,
});

/**
 * Карта: свой порт HOME(0) с челноками; нейтральный FWD(900) — плацдарм за тысячу единиц
 * от дома, куда порт не достаёт ничем; чужой флот у FOE(1000) — в 100 от плацдарма, то
 * есть в радиусе челнока ТОЛЬКО с носителя.
 */
function world(): GameState {
  const s = createInitialState({ seed: 'shu21', version: { data: '0.1.0', manifest: '1' } });
  const home = planet('HOME', 'p1', 0, true);
  // SHU-4.2: ангар — список ЭСКАДР, и перегрузка возит соединение ЦЕЛИКОМ. Три
  // отдельных звена по машине дают тестам ту же зернистость, что раньше давал `count`.
  home.hangar = [1, 2, 3].map((n) => ({ id: `sq:${n}`, units: [{ unit: 'interceptor', count: 1 }] }));
  return {
    ...s,
    // Зрение на всю карту: здесь проверяются дальность и полёт удара, а не туман. Цель,
    // которую игрок не видит, ядро отбивает как несуществующую (`E_NO_TARGET`).
    sight: { world: 5000, fleet: 5000, radarScale: 1 },
    players: { p1: player('p1'), p2: player('p2') },
    planets: {
      HOME: home,
      FWD: planet('FWD', null, 900),
      FOE: planet('FOE', 'p2', 1000),
    },
    fleets: {
      CV: fleetAt('CV', 'p1', 'HOME', [{ unit: 'carrier', count: 2 }]),
      LINE: fleetAt('LINE', 'p1', 'HOME', [{ unit: 'cruiser', count: 1 }]),
      E1: fleetAt('E1', 'p2', 'FOE', [{ unit: 'cruiser', count: 1 }]),
    },
    heroes: {},
    battles: {},
  };
}

let seq = 0;
const act = (type: string, payload: Record<string, unknown>): Action => ({
  id: `a:${seq++}`,
  type,
  playerId: 'p1',
  payload,
  issuedAt: 0,
});
const loadOne = (squadronId = 'sq:1', fleetId = 'CV'): Action =>
  act('shuttle.load', { fleetId, squadronId });
const unloadOne = (squadronId = 'sq:1', fleetId = 'CV'): Action =>
  act('shuttle.unload', { fleetId, squadronId });

function apply(state: GameState, action: Action): GameState {
  const r = kernel.applyAction(state, action, at(state));
  if (!r.ok) throw new Error(r.code);
  return r.state;
}
function code(state: GameState, action: Action): string | null {
  const r = kernel.applyAction(state, action, at(state));
  return r.ok ? null : r.code;
}
function advance(state: GameState, hours: number): GameState {
  const r = kernel.advanceTo(state, { now: state.time + hours * 3_600_000, data });
  if (!r.ok) throw new Error(r.code);
  return r.state;
}
const machines = (hangar: { units: Array<{ count: number }> }[] | undefined): number =>
  (hangar ?? []).reduce((n, sq) => n + sq.units.reduce((m, st) => m + st.count, 0), 0);
const aboard = (s: GameState, id = 'CV'): number => machines(s.fleets[id]?.hangar);
const ashore = (s: GameState, id = 'HOME'): number => machines(s.planets[id]?.hangar);

/** Поднять на борт `n` первых звеньев порта — «часть машин» в терминах эскадр. */
function load(state: GameState, n: number, fleetId = 'CV'): GameState {
  let s = state;
  for (let i = 1; i <= n; i++) s = apply(s, loadOne(`sq:${i}`, fleetId));
  return advance(s, 0.5);
}

/** Перегнать носитель на плацдарм — «вдали от своих миров», как просит кирпич. */
function deploy(s: GameState): GameState {
  const cv = s.fleets.CV!;
  return { ...s, fleets: { ...s.fleets, CV: { ...cv, location: 'FWD' } } };
}

describe('носитель — перегрузка челноков (правила 1–2)', () => {
  it('boarding reserves the squadron and its hold space until exactly half a game hour', () => {
    const s = world();
    const started = apply(s, loadOne());
    expect(aboard(started)).toBe(0);
    expect(ashore(started)).toBe(3);
    expect(code(started, loadOne())).toBe('E_FLEET_BUSY');
    expect(code(started, act('shuttle.strike', { planetId: 'HOME', squadronId: 'sq:1', targetFleetId: 'E1' }))).toBe('E_FLEET_BUSY');
    const rebase = act('shuttle.relocate', { planetId: 'HOME', squadronId: 'sq:1', toFleetId: 'CV' });
    expect(apply(s, rebase).fleets.CV!.aircraftLoading).toEqual(started.fleets.CV!.aircraftLoading);
    expect(started.fleets.CV!.aircraftLoading).toMatchObject([{ count: 1, startAt: 0, doneAt: 1_800_000 }]);
    const before = kernel.advanceTo(started, { now: 1_799_999, data });
    if (!before.ok) throw new Error(before.code);
    expect(aboard(before.state)).toBe(0);
    const completed = kernel.advanceTo(JSON.parse(JSON.stringify(before.state)), { now: 1_800_000, data });
    if (!completed.ok) throw new Error(completed.code);
    expect(aboard(completed.state)).toBe(1);
    expect(completed.state.fleets.CV!.aircraftLoading).toBeUndefined();
    expect(completed.events.filter((e) => e.type === 'shuttle.loaded')).toHaveLength(1);
    const fast = kernel.applyAction(s, loadOne(), { now: 0, data, config: { timeScale: 24 } });
    if (!fast.ok) throw new Error(fast.code);
    expect(fast.state.fleets.CV!.aircraftLoading![0]!.doneAt).toBe(75_000);
  });

  it('losing the berth leaves the squadron in port', () => {
    const s = apply(world(), loadOne());
    s.fleets.CV!.location = 'FWD';
    const cancelled = advance(s, 0.5);
    expect(aboard(cancelled)).toBe(0);
    expect(ashore(cancelled)).toBe(3);
    expect(cancelled.fleets.CV!.aircraftLoading).toBeUndefined();
  });

  it('челноки переходят из порта на борт и обратно', () => {
    let s = load(world(), 2);
    expect(aboard(s)).toBe(2);
    expect(ashore(s)).toBe(1);
    s = apply(s, unloadOne('sq:1'));
    expect(aboard(s)).toBe(1);
    expect(ashore(s)).toBe(2);
  });

  it('сверх вместимости корпусов не грузится — E_NO_CAPACITY', () => {
    const s = world(); // два корпуса × 2 места = 4, но в порту всего 3
    expect(ashore(load(s, 3))).toBe(0); // все три звена уехали
    expect(code(load(s, 3), loadOne('sq:1'))).toBe('E_NO_SQUADRON'); // порт опустел
    const packed = {
      ...s,
      planets: {
        ...s.planets,
        HOME: { ...s.planets.HOME!, hangar: [{ id: 'sq:big', units: [{ unit: 'interceptor', count: 9 }] }] },
      },
    };
    // Эскадра переезжает ЦЕЛИКОМ, поэтому девятка не влезает в четыре места — и не
    // «частично грузится», а честно отбивается.
    expect(code(packed, loadOne('sq:big'))).toBe('E_NO_CAPACITY');
  });

  it('корабль без мест ангара не носитель — E_NO_CAPACITY', () => {
    expect(code(world(), loadOne('sq:1', 'LINE'))).toBe('E_NO_CAPACITY');
  });

  it('перегрузка — только СВОЯ эскадра и только в своём мире', () => {
    // Проверки «а челнок ли это» здесь больше нет и быть не может: ездит ЭСКАДРА, а в
    // ангаре не бывает ничего, кроме челноков (SHU-4.2). Её место занял отказ по
    // несуществующему соединению — та же граница, выраженная в новой форме.
    const s = world();
    expect(code(s, act('shuttle.load', { fleetId: 'CV', squadronId: 'нет-такой' }))).toBe(
      'E_NO_SQUADRON',
    );
    const away = { ...s, fleets: { ...s.fleets, CV: { ...s.fleets.CV!, location: 'FOE' } } };
    expect(code(away, loadOne('sq:1'))).toBe('E_FORBIDDEN');
  });
});

describe('носитель — вылет и возврат (правила 3–4)', () => {
  it('ГОТОВНОСТЬ КИРПИЧА: флот с носителем бьёт челноками там, куда порт не достаёт', () => {
    let s = load(world(), 2);
    s = deploy(s);
    // Из дома цель недосягаема — тысяча единиц против радиуса 180.
    expect(code(s, act('shuttle.strike', { planetId: 'HOME', squadronId: 'sq:3', targetFleetId: 'E1' }))).toBe(
      'E_OUT_OF_RANGE',
    );
    // С носителя — сто единиц, попадает. Летят обе эскадры, поднятые на борт.
    s = apply(s, act('shuttle.strike', { fleetId: 'CV', squadronId: 'sq:1', targetFleetId: 'E1' }));
    s = apply(s, act('shuttle.strike', { fleetId: 'CV', squadronId: 'sq:2', targetFleetId: 'E1' }));
    expect(aboard(s)).toBe(0); // ушли с борта
    expect(s.strikes?.[0]?.base).toEqual({ kind: 'fleet', id: 'CV' });

    s = advance(s, 1); // долетели и ударили
    expect(s.fleets.E1?.units[0]?.hp).toBeLessThan(100);
    expect(s.fleets.E1?.battleId ?? null).toBe(null); // удар односторонний, боя нет

    s = advance(s, 2); // вернулись на борт
    expect(s.strikes ?? []).toHaveLength(0);
    expect(aboard(s)).toBe(2);
  });

  it('у НОСИТЕЛЯ нет общего запаса вылетов, как и у порта: взлетают все три эскадры', () => {
    // Решение владельца 2026-11-17: запас вылетов базы снят.
    let s = deploy(load(world(), 3));
    const strike = (n: number): Action =>
      act('shuttle.strike', { fleetId: 'CV', squadronId: `sq:${n}`, targetFleetId: 'E1' });
    s = apply(s, strike(1));
    s = apply(s, strike(2));
    expect(code(s, strike(3))).toBe(null);
    expect(s.fleets.CV?.sortie).toBeUndefined();
  });

  // Своя база в дальности перелёта нашлась бы — эскадра села бы на неё (SHU-6.4,
  // `shuttleRelocate.test.ts`); HOME отсюда за тысячу единиц, а перелёт — 360.
  it('носитель погиб, пока челноки летели, а своей базы рядом нет — садиться некуда', () => {
    let s = deploy(load(world(), 2));
    s = apply(s, act('shuttle.strike', { fleetId: 'CV', squadronId: 'sq:1', targetFleetId: 'E1' }));
    const { CV: _gone, ...rest } = s.fleets;
    s = { ...s, fleets: rest };
    s = advance(s, 4);
    expect(s.strikes ?? []).toHaveLength(0); // вылет снят, а не завис в состоянии
    expect(s.fleets.CV).toBeUndefined();
  });

  it('ровно одна база: обе или ни одной — отказ', () => {
    const s = load(world(), 1);
    expect(code(s, act('shuttle.strike', { squadronId: 'sq:1', targetFleetId: 'E1' }))).toBe(
      'E_BAD_PAYLOAD',
    );
    expect(
      code(s, act('shuttle.strike', { planetId: 'HOME', fleetId: 'CV', squadronId: 'sq:1', targetFleetId: 'E1' })),
    ).toBe('E_BAD_PAYLOAD');
  });

  it('обычный флот базой не является — E_NO_PORT', () => {
    const s = world();
    expect(
      code(s, act('shuttle.strike', { fleetId: 'LINE', squadronId: 'sq:1', targetFleetId: 'E1' })),
    ).toBe('E_NO_PORT');
  });
});

describe('носитель — ангар не переживает свои корпуса (правило 5)', () => {
  it('погиб корпус — лишние челноки списываются', () => {
    let s = load(world(), 3);
    expect(aboard(s)).toBe(3);
    // Один из двух носителей сбит: мест осталось 2, третий челнок падает вместе с ним.
    const cv = s.fleets.CV!;
    s = { ...s, fleets: { ...s.fleets, CV: { ...cv, units: [{ unit: 'carrier', count: 1 }] } } };
    s = advance(s, 1);
    expect(aboard(s)).toBe(2);
  });

  it('носителей не осталось — ангар пуст', () => {
    let s = load(world(), 2);
    const cv = s.fleets.CV!;
    s = { ...s, fleets: { ...s.fleets, CV: { ...cv, units: [{ unit: 'cruiser', count: 1 }] } } };
    s = advance(s, 1);
    expect(aboard(s)).toBe(0);
  });
});

/**
 * ВЫЛЕТ С ИДУЩЕГО НОСИТЕЛЯ (решение владельца 2026-09-16).
 *
 * До этого база-носитель обязана была СТОЯТЬ: `requireOwnedIdleFleet` отбивал приказ
 * `E_FLEET_BUSY`, и обоснование в коде звучало так — «порт не двигается, и вылет с
 * разгоняющегося носителя пришлось бы догонять». Обоснование устарело раньше, чем
 * сменилось правило: SHU-4.4 научил удар ДОГОНЯТЬ движущуюся цель, а `turnHome` и так
 * берёт позицию базы ЖИВОЙ («носитель мог сдвинуться, пока челноки летели»). То есть
 * догонять уже умели — запрещали только взлёт.
 *
 * Новое правило: носитель обязан быть СВОИМ и не быть заперт в бою. Движение больше не
 * помеха — ни по лейну, ни между узлами.
 */
describe('SHU-2.1 — вылет с носителя НА ХОДУ', () => {
  /** Носитель в пути между FWD и FOE: середина перегона, узла под ним нет. */
  function underway(s: GameState): GameState {
    const cv = s.fleets.CV!;
    return {
      ...s,
      fleets: {
        ...s.fleets,
        CV: {
          ...cv,
          location: null,
          movement: {
            from: 'FWD',
            to: 'FOE',
            departedAt: s.time - 3_600_000,
            arrivesAt: s.time + 3_600_000,
          },
        },
      },
    };
  }

  it('ИДУЩИЙ носитель поднимает вылет — раньше это был E_FLEET_BUSY', () => {
    const s = underway(deploy(load(world(), 2)));
    expect(code(s, act('shuttle.strike', { fleetId: 'CV', squadronId: 'sq:1', targetFleetId: 'E1' }))).toBeNull();
  });

  it('радиус считается от ЖИВОЙ позиции идущего носителя, а не от узла вылета', () => {
    // На середине перегона FWD(900) → FOE(1000) носитель стоит в 950, то есть в 50 от
    // цели: радиус 180 покрывает. Стой он у FWD — 100, тоже покрывает; поэтому цель
    // проверяется иначе: отодвигаем носитель НАЗАД так, чтобы достал только он.
    const s = deploy(load(world(), 2));
    const far = {
      ...s,
      fleets: {
        ...s.fleets,
        CV: {
          ...s.fleets.CV!,
          location: null,
          // Перегон HOME(0) → FOE(1000), пройдено 90%: носитель в 900, до цели 100.
          movement: { from: 'HOME', to: 'FOE', departedAt: s.time - 9 * 3_600_000, arrivesAt: s.time + 3_600_000 },
        },
      },
    };
    expect(code(far, act('shuttle.strike', { fleetId: 'CV', squadronId: 'sq:1', targetFleetId: 'E1' }))).toBeNull();
    // А в самом начале того же перегона (10%: позиция 100, до цели 900) — не достаёт.
    const early = {
      ...far,
      fleets: {
        ...far.fleets,
        CV: {
          ...far.fleets.CV!,
          movement: { from: 'HOME', to: 'FOE', departedAt: far.time - 3_600_000, arrivesAt: far.time + 9 * 3_600_000 },
        },
      },
    };
    expect(code(early, act('shuttle.strike', { fleetId: 'CV', squadronId: 'sq:1', targetFleetId: 'E1' }))).toBe('E_OUT_OF_RANGE');
  });

  it('носитель В БОЮ вылета не поднимает — это правило осталось', () => {
    const s = underway(deploy(load(world(), 2)));
    const locked = { ...s, fleets: { ...s.fleets, CV: { ...s.fleets.CV!, battleId: 'b:1' } } };
    expect(code(locked, act('shuttle.strike', { fleetId: 'CV', squadronId: 'sq:1', targetFleetId: 'E1' }))).toBe('E_FLEET_BUSY');
  });

  it('ЧУЖОЙ носитель по-прежнему не база', () => {
    const s = underway(deploy(load(world(), 2)));
    const theirs = { ...s, fleets: { ...s.fleets, CV: { ...s.fleets.CV!, owner: 'p2' } } };
    expect(code(theirs, act('shuttle.strike', { fleetId: 'CV', squadronId: 'sq:1', targetFleetId: 'E1' }))).toBe('E_NO_FLEET');
  });

  it('эскадра ВОЗВРАЩАЕТСЯ на носитель, ушедший дальше за время вылета', () => {
    let s = underway(deploy(load(world(), 2)));
    s = apply(s, act('shuttle.strike', { fleetId: 'CV', squadronId: 'sq:1', targetFleetId: 'E1' }));
    expect(aboard(s)).toBe(1); // одно звено ушло в воздух
    // Носитель долетает до FOE и встаёт там, пока эскадра в воздухе.
    s = { ...s, fleets: { ...s.fleets, CV: { ...s.fleets.CV!, location: 'FOE', movement: null } } };
    s = advance(s, 24);
    expect(aboard(s)).toBe(2); // вернулись на борт, а не в пустоту
  });
});
