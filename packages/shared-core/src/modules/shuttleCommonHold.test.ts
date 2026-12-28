/**
 * ОБЩИЙ ТРЮМ (SHU-5.1, резолюция владельца 2026-09-26, shuttles-roadmap §0.6).
 *
 * Шаттлы едут в трюме ЛЮБОГО корабля вместе с десантом, и место меряется одним числом —
 * `cargoSize` машины или бойца (перехватчик и ударный страйкер 1, тяжёлый страйкер и
 * десантный челнок 2, пехота 1, техника 2). Правила, за которыми следят тесты:
 *
 * 1. **Крейсер (трюм 5) везёт двух ударных страйкеров и пехоту**, пускает их на ходу и
 *    принимает обратно.
 * 2. **Место улетевшего держится** до его возврата: погрузка на него отбивается
 *    `E_NO_CAPACITY` — и десанта, и другой эскадры.
 * 3. **Размер машины — это места**, а не штуки: тяжёлый страйкер занимает два.
 * 4. **Корабли гибнут — трюм падает**, лишние машины списываются с хвоста.
 */
import { describe, expect, it } from 'vitest';
import { createKernel } from '../kernel/kernel';
import { shuttleModule } from './shuttle';
import { armyModule } from './army';
import { combatModule } from './combat';
import { constructionModule } from './construction';
import { fleetOpsModule } from './fleetOps';
import {
  createInitialState,
  type Fleet,
  type GameState,
  type Planet,
  type Player,
} from '../state/gameState';
import { parseGameData, type GameData } from '../data/schemas';
import type { Action, Context } from '../action/types';
import { fleetHoldFree, hangarSize, trimHangar } from '../state/shuttle';

const data: GameData = parseGameData({
  version: '0.1.0',
  resources: ['metal'],
  units: {
    cruiser: { faction: 'x', stats: { attack: 5, defense: 5, speed: 6, hp: 100, cargoCapacity: 5 } },
    bomber: {
      faction: 'x',
      traits: ['shuttle'],
      stats: { attack: 12, defense: 3, speed: 100, hp: 10, strikeRange: 180, cargoSize: 1 },
    },
    lander: {
      faction: 'x', traits: ['shuttle', 'lander'],
      stats: { attack: 1, defense: 1, speed: 100, hp: 10, cargoSize: 1 },
    },
    heavy_striker: {
      faction: 'x',
      traits: ['shuttle'],
      stats: { attack: 20, defense: 3, speed: 100, hp: 20, strikeRange: 180, cargoSize: 2 },
    },
    infantry: { faction: 'x', domain: 'ground', stats: { attack: 1, defense: 1, speed: 1, hp: 10, cargoSize: 1 } },
  },
  factions: {},
  buildings: { spaceport: { name: 'Spaceport', cost: {}, buildTimeHours: 0, hp: 30, shuttleBay: 6 } },
  events: {},
});

const kernel = createKernel([armyModule, constructionModule, fleetOpsModule, shuttleModule]);
const at = (s: GameState): Context => ({ now: s.time, data });
const player = (id: string): Player => ({ id, name: id, faction: 'x', status: 'active', resources: {} });
const planet = (id: string, owner: string | null, x: number, over: Partial<Planet> = {}): Planet => ({
  id,
  owner,
  position: { x, y: 0 },
  resources: {},
  buildings: [],
  garrison: [],
  traits: [],
  ...over,
});
const fleetAt = (id: string, owner: string, location: string, over: Partial<Fleet> = {}): Fleet => ({
  id,
  owner,
  location,
  movement: null,
  units: [{ unit: 'cruiser', count: 1 }],
  traits: [],
  battleId: null,
  ...over,
});

/** Крейсер у своего мира: два ударных страйкера двумя эскадрами и пехотинец на борту —
 *  три места из пяти. В гарнизоне ещё пехота, а в порту — запасная эскадра. */
function world(): GameState {
  const s = createInitialState({ seed: 'shu51', version: { data: '0.1.0', manifest: '1' } });
  return {
    ...s,
    players: { p1: player('p1'), p2: player('p2') },
    planets: {
      HOME: planet('HOME', 'p1', 0, {
        buildings: [{ type: 'spaceport', level: 1, hp: 30 }],
        garrison: [{ unit: 'infantry', count: 5 }],
        hangar: [{ id: 'sq:9', units: [{ unit: 'bomber', count: 1 }] }],
      }),
      FAR: planet('FAR', null, 400),
      FOE: planet('FOE', 'p2', 100),
    },
    fleets: {
      CR: fleetAt('CR', 'p1', 'HOME', {
        landing: [{ unit: 'infantry', count: 1 }],
        hangar: [
          { id: 'sq:1', units: [{ unit: 'bomber', count: 1 }] },
          { id: 'sq:2', units: [{ unit: 'bomber', count: 1 }] },
        ],
      }),
      E1: fleetAt('E1', 'p2', 'FOE'),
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
/** Флот идёт по линии HOME → FAR — «на ходу», как в SHU-2.3. */
function underway(s: GameState): GameState {
  const cr = s.fleets.CR!;
  return {
    ...s,
    fleets: {
      ...s.fleets,
      CR: { ...cr, movement: { from: 'HOME', to: 'FAR', departedAt: s.time, arrivesAt: s.time + 400 * 3_600_000 } },
    },
  };
}
const strike = (squadronId: string): Action =>
  act('shuttle.strike', { fleetId: 'CR', squadronId, targetFleetId: 'E1' });
const loadTroops = (count = 1): Action => act('army.load', { fleetId: 'CR', unit: 'infantry', count });
const loadSquad = (squadronId: string): Action => act('shuttle.load', { fleetId: 'CR', squadronId });
const aboard = (s: GameState): string[] => (s.fleets.CR?.hangar ?? []).map((q) => q.id).sort();

describe('SHU-5.1 — общий трюм', () => {
  it('ГОТОВНОСТЬ: крейсер везёт двух страйкеров и пехоту, пускает на ходу и принимает обратно', () => {
    let s = world();
    expect(hangarSize(s.fleets.CR!, data)).toBe(2);
    expect(fleetHoldFree(s, s.fleets.CR!, data)).toBe(2); // 5 − 1 пехота − 2 страйкера
    s = underway(s);
    s = apply(s, strike('sq:1'));
    s = apply(s, strike('sq:2'));
    expect(aboard(s)).toEqual([]);
    expect(s.strikes).toHaveLength(2);
    // Места улетевших держатся: свободно по-прежнему два.
    expect(fleetHoldFree(s, s.fleets.CR!, data)).toBe(2);
    s = advance(s, 3); // долетели, ударили, вернулись на идущий крейсер
    expect(s.strikes ?? []).toHaveLength(0);
    expect(aboard(s)).toEqual(['sq:1', 'sq:2']);
    expect(s.fleets.CR?.landing).toEqual([{ unit: 'infantry', count: 1 }]);
  });

  it('ПОГРУЗКА НА МЕСТО УЛЕТЕВШЕГО отбивается E_NO_CAPACITY — и десанта, и эскадры', () => {
    let s = world();
    // Добиваем трюм десантом до отказа: 1 + 2 страйкера + 2 пехоты = 5.
    s = apply(s, loadTroops(2));
    expect(code(s, loadTroops(1))).toBe('E_NO_CAPACITY');
    s = advance(s, 1); // погрузка созрела
    expect(s.fleets.CR?.landing).toEqual([{ unit: 'infantry', count: 3 }]);
    // Страйкер улетел — его место всё равно занято.
    s = apply(s, strike('sq:1'));
    expect(code(s, loadTroops(1))).toBe('E_NO_CAPACITY');
    expect(code(s, loadSquad('sq:9'))).toBe('E_NO_CAPACITY');
  });

  it('место меряется `cargoSize`: тяжёлый страйкер занимает два', () => {
    const s = world();
    s.planets.HOME!.hangar = [{ id: 'sq:h', units: [{ unit: 'heavy_striker', count: 1 }] }];
    // Свободно 2 — тяжёлый влезает ровно.
    const boarding = apply(s, loadSquad('sq:h'));
    expect(fleetHoldFree(boarding, boarding.fleets.CR!, data)).toBe(0);
    expect(code(boarding, loadTroops(1))).toBe('E_NO_CAPACITY');
    const loaded = advance(boarding, 0.5);
    expect(hangarSize(loaded.fleets.CR!, data)).toBe(4);
    expect(fleetHoldFree(loaded, loaded.fleets.CR!, data)).toBe(0);
    // С пехотой на лишнем месте (свободно 1) — уже нет.
    const tight = world();
    tight.planets.HOME!.hangar = [{ id: 'sq:h', units: [{ unit: 'heavy_striker', count: 1 }] }];
    tight.fleets.CR!.landing = [{ unit: 'infantry', count: 2 }];
    expect(code(tight, loadSquad('sq:h'))).toBe('E_NO_CAPACITY');
  });

  it('КОРАБЛИ ГИБНУТ — трюм падает, лишние машины списываются с хвоста', () => {
    let s = world();
    // Два крейсера везли четыре пехоты и двух страйкеров; один крейсер погиб — трюм
    // сжался до 5, пехота держит 4, и шаттлам осталось одно место: второй гибнет.
    s.fleets.CR!.units = [{ unit: 'cruiser', count: 1 }];
    s.fleets.CR!.landing = [{ unit: 'infantry', count: 4 }];
    s = advance(s, 1);
    expect(aboard(s)).toEqual(['sq:1']);
  });

  it('флот делится, только если трюм оставшейся половины вмещает её шаттлы', () => {
    const s = world();
    s.fleets.CR!.units = [{ unit: 'cruiser', count: 2 }];
    // Уводим крейсер вместе с пехотой: оставшемуся хватает мест на две эскадры.
    const ok = apply(
      s,
      act('fleet.split', { fleetId: 'CR', take: [{ unit: 'cruiser', count: 1 }], takeLanding: [{ unit: 'infantry', count: 1 }] }),
    );
    expect(aboard(ok)).toEqual(['sq:1', 'sq:2']);
    // А разделить так, чтобы шаттлам не осталось трюма, нельзя: шесть страйкеров в
    // одном крейсере (5 мест) не помещаются.
    s.fleets.CR!.landing = [];
    s.fleets.CR!.hangar = [{ id: 'sq:1', units: [{ unit: 'bomber', count: 6 }] }];
    expect(code(s, act('fleet.split', { fleetId: 'CR', take: [{ unit: 'cruiser', count: 1 }] }))).toBe(
      'E_NO_CAPACITY',
    );
  });

  it('уцелевшая половина десантного звена сохраняет свою долю здоровья и щитов', () => {
    const wing = {
      id: 'wing',
      units: [{ unit: 'lander', count: 2, hp: 14, shieldHp: 4 }],
      cargo: [{ unit: 'infantry', count: 2, hp: 12, shieldHp: 6 }],
    };
    const [saved] = trimHangar([wing], 1, data);
    expect(saved?.units[0]).toMatchObject({ count: 1, hp: 7, shieldHp: 2 });
    expect(saved?.cargo?.[0]).toMatchObject({ count: 1, hp: 6, shieldHp: 3 });
    expect(wing.units[0]?.hp).toBe(14);
    expect(wing.cargo[0]?.count).toBe(2);
  });

  it('точка сбора следует за транспортом после слияния', () => {
    const s = world();
    s.fleets.CR2 = fleetAt('CR2', 'p1', 'HOME');
    const rally = apply(s, act('army.rally', { planetId: 'HOME', fleetId: 'CR', enabled: true }));
    const merged = apply(rally, act('fleet.merge', { from: 'CR', into: 'CR2' }));
    expect(merged.planets.HOME!.groundRally).toEqual({ fleetId: 'CR2', enabled: true });
    expect(rally.planets.HOME!.groundRally?.fleetId).toBe('CR');
  });

  it('слияние сохраняет срок погрузки обоих флотов и не забирает один отряд дважды', () => {
    const s = world();
    s.fleets.CR2 = fleetAt('CR2', 'p1', 'HOME');
    const first = apply(s, loadTroops(2));
    const both = apply(advance(first, 0.25), act('army.load', { fleetId: 'CR2', unit: 'infantry', count: 1 }));
    const merged = apply(both, act('fleet.merge', { from: 'CR', into: 'CR2' }));
    expect(merged.fleets.CR2!.loading).toHaveLength(2);
    expect(both.fleets.CR!.loading).toHaveLength(1);
    expect(both.scheduled.find(e => e.type === 'army.load.done')?.payload).toMatchObject({ fleetId: 'CR' });
    const early = advance(merged, 0.75);
    expect(early.planets.HOME!.garrison[0]!.count).toBe(3);
    expect(early.fleets.CR2!.loading).toHaveLength(1);
    const done = advance(early, 0.25);
    expect(done.planets.HOME!.garrison[0]!.count).toBe(2);
    expect(done.fleets.CR2!.landing!.reduce((n, st) => n + st.count, 0)).toBe(4);
    expect(done.fleets.CR2!.loading).toBeUndefined();
  });

  it('выгрузка переживает два слияния в исходный срок', () => {
    const s = world();
    s.fleets.CR2 = fleetAt('CR2', 'p1', 'HOME');
    s.fleets.CR3 = fleetAt('CR3', 'p1', 'HOME');
    const started = apply(s, act('army.unload', { fleetId: 'CR', unit: 'infantry', count: 1 }));
    const joined = apply(advance(started, 0.25), act('fleet.merge', { from: 'CR', into: 'CR2' }));
    const merged = apply(advance(joined, 0.5), act('fleet.merge', { from: 'CR2', into: 'CR3' }));
    expect(merged.fleets.CR3!.landing?.[0]?.count).toBe(1);
    const done = advance(merged, 0.25);
    expect(done.fleets.CR3!.landing).toEqual([]);
    expect(done.fleets.CR3!.unloading).toBeUndefined();
    expect(done.planets.HOME!.garrison.reduce((n, st) => n + st.count, 0)).toBe(6);
  });

  it('при разделении сохраняет трюм для уже начатой погрузки и авиации', () => {
    const s = world();
    s.fleets.CR!.units[0]!.count = 2;
    const loading = apply(s, loadTroops(3));
    const take = [{ unit: 'cruiser', count: 1 }];
    expect(code(loading, act('fleet.split', { fleetId: 'CR', take }))).toBe('E_NO_CAPACITY');
    const split = apply(loading, act('fleet.split', { fleetId: 'CR', take, takeLanding: [{ unit: 'infantry', count: 1 }] }));
    const done = advance(split, 1);
    expect(done.fleets.CR!.landing?.[0]?.count).toBe(3);
    expect(aboard(done)).toEqual(['sq:1', 'sq:2']);
  });

  it('после слияния вылет сохраняет место и возвращается к своему носителю', () => {
    const s = world();
    s.fleets.CR2 = fleetAt('CR2', 'p1', 'HOME');
    const flight = apply(s, strike('sq:1'));
    const merged = apply(flight, act('fleet.merge', { from: 'CR', into: 'CR2' }));
    expect(flight.strikes?.[0]?.base.id).toBe('CR');
    expect(fleetHoldFree(merged, merged.fleets.CR2!, data)).toBe(7);
    const home = advance(merged, 3);
    expect(home.fleets.CR2!.hangar?.map(sq => sq.id).sort()).toEqual(['sq:1', 'sq:2']);
    expect(home.strikes ?? []).toHaveLength(0);
  });

  it('бронь незавершённой погрузки после потерь не уничтожает авиацию, уже стоящую в трюме', () => {
    const s = world();
    s.fleets.CR!.units[0]!.count = 2;
    const loading = structuredClone(apply(s, loadTroops(5)));
    loading.fleets.CR!.units[0]!.count = 1;
    const midway = advance(loading, 0.5);
    expect(aboard(midway)).toEqual(['sq:1', 'sq:2']);
    const done = advance(midway, 0.5);
    expect(aboard(done)).toEqual(['sq:1', 'sq:2']);
    expect(done.planets.HOME!.garrison[0]?.count).toBe(3);
    expect(fleetHoldFree(done, done.fleets.CR!, data)).toBe(0);
  });

  it('после потери транспорта погрузка ограничена фактической вместимостью', () => {
    const s = world();
    s.fleets.CR!.units[0]!.count = 2;
    s.fleets.CR!.hangar = [];
    const loading = structuredClone(apply(s, loadTroops(5)));
    loading.fleets.CR!.units[0]!.count = 1;
    const done = advance(loading, 1);
    expect(done.fleets.CR!.landing!.reduce((n, st) => n + st.count, 0)).toBe(5);
    expect(done.planets.HOME!.garrison[0]?.count).toBe(1);
  });

  it('при разделении оставляет выгружаемых раненых на месте, переводит свободных', () => {
    const s = world();
    s.fleets.CR!.units[0]!.count = 2;
    s.fleets.CR!.landing = [{ unit: 'infantry', count: 1, hp: 4 }, { unit: 'infantry', count: 1 }];
    const unloading = apply(s, act('army.unload', { fleetId: 'CR', unit: 'infantry', count: 1 }));
    const split = (count: number) => act('fleet.split', { fleetId: 'CR', take: [{ unit: 'cruiser', count: 1 }],
      takeLanding: [{ unit: 'infantry', count }] });
    expect(code(unloading, split(2))).toBe('E_NO_ARMY');
    const done = advance(apply(unloading, split(1)), 1);
    expect(done.fleets.CR!.landing).toEqual([]);
    expect(done.planets.HOME!.garrison.some(st => st.hp === 4)).toBe(true);
  });

  it('при штурме нельзя отделить высаживающийся десант, свободное сопровождение отделяется', () => {
    const s = world();
    s.fleets.CR!.units[0]!.count = 2;
    s.fleets.CR!.orbit = 'near';
    s.planets.HOME!.owner = 'p2';
    const combat = createKernel([combatModule, fleetOpsModule]);
    const attack = combat.applyAction(s, act('fleet.assault', { fleetId: 'CR' }), at(s));
    if (!attack.ok) throw new Error(attack.code);
    const take = [{ unit: 'cruiser', count: 1 }];
    const landing = attack.state;
    expect(landing.fleets.CR!.assaultLanding).toBeDefined();
    expect(code(landing, act('fleet.split', { fleetId: 'CR', take,
      takeLanding: [{ unit: 'infantry', count: 1 }] }))).toBe('E_FLEET_BUSY');
    const split = apply(landing, act('fleet.split', { fleetId: 'CR', take }));
    expect(split.fleets.CR!.assaultLanding).toEqual(landing.fleets.CR!.assaultLanding);
  });

  it('a boarding order follows the carrier into a merged fleet with its original deadline', () => {
    const s = world();
    s.fleets.CR2 = fleetAt('CR2', 'p1', 'HOME');
    const loading = apply(s, loadSquad('sq:9'));
    const merged = apply(advance(loading, 0.25), act('fleet.merge', { from: 'CR', into: 'CR2' }));
    expect(merged.fleets.CR2!.aircraftLoading).toEqual(loading.fleets.CR!.aircraftLoading);
    const finished = advance(merged, 0.25);
    expect(finished.fleets.CR2!.hangar?.map((q) => q.id)).toContain('sq:9');
    expect(finished.fleets.CR2!.aircraftLoading).toBeUndefined();
  });

  it.each(['bomber', 'lander'])('production keeps new %s units in port while a squadron boards', (unit) => {
    const s = world();
    const troop = unit === 'lander' ? 'infantry' : undefined;
    s.planets.HOME!.hangar = [{
      id: 'sq:9', units: [{ unit, count: 1 }],
      ...(troop ? { cargo: [{ unit: troop, count: 1 }] } : {}),
    }];
    s.scheduled.push({
      id: 'evt:0', seq: 0, type: 'construction.complete', at: 600_000,
      payload: { planetId: 'HOME', playerId: 'p1', kind: 'unit', unit, count: 4, troop },
    });
    s.scheduleSeq = 1;
    const finished = advance(apply(s, loadSquad('sq:9')), 0.5);
    const boarded = finished.fleets.CR!.hangar?.find((q) => q.id === 'sq:9');
    expect(boarded?.units).toEqual([{ unit, count: 1 }]);
    expect(finished.planets.HOME!.hangar).toHaveLength(1);
    expect(finished.planets.HOME!.hangar![0]!.units).toEqual([{ unit, count: 4 }]);
    if (troop) expect(boarded?.cargo).toEqual([{ unit: troop, count: 1 }]);
  });

  it('флоты сливаются — шаттлы переезжают вместе с кораблями, а не пропадают', () => {
    const s = world();
    s.fleets.CR2 = fleetAt('CR2', 'p1', 'HOME', {
      hangar: [{ id: 'sq:7', units: [{ unit: 'bomber', count: 1 }] }],
    });
    const merged = apply(s, act('fleet.merge', { from: 'CR2', into: 'CR' }));
    expect(merged.fleets.CR2).toBeUndefined();
    expect(aboard(merged)).toEqual(['sq:1', 'sq:2', 'sq:7']);
  });
});
