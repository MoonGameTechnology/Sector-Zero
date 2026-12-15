import { describe, it, expect } from 'vitest';
import { createKernel } from '../kernel/kernel';
import type { GameModule } from '../kernel/module';
import { combatModule } from './combat';
import { orbitalModule } from './orbital';
import { interceptModule } from './intercept';
import { economyModule } from './economy';
import { constructionModule } from './construction';
import {
  createInitialState,
  type Battle,
  type Fleet,
  type GameState,
  type Planet,
  type Player,
} from '../state/gameState';
import { parseGameData, buildingLevel, type GameData } from '../data/schemas';
import type { Action, AdvanceResult, ApplyResult, Context, DomainEvent } from '../action/types';

/** The combat family in canonical manifest order — the split of the old monolith
 *  (orbital stamps orbit before combat engages; orbital's AA/bombard span runs
 *  before artillery's standoff span), so these kernels behave exactly like the
 *  pre-split single module. */
const combatFamily = [orbitalModule, combatModule, interceptModule];

const dataLiteral = {
  version: '0.1.0',
  resources: ['metal'],
  units: {
    cruiser: { faction: 'x', domain: 'space', stats: { attack: 10, defense: 6, speed: 6, hp: 40 } },
    aa: {
      faction: 'x',
      domain: 'ground',
      stats: { attack: 2, defense: 10, speed: 0, hp: 30, aaDamage: 14 },
      line: 'rear',
    },
    marine: { faction: 'x', domain: 'ground', stats: { attack: 10, defense: 6, speed: 0, hp: 20 } },
    // ROS-1.3: осадная платформа — слабая в космическом бою, страшная для зданий.
    // Её урон по постройкам объявлен ОТДЕЛЬНЫМ статом, потому что одним `attack`
    // «слабый по кораблям и сильный по зданиям» выразить нечем.
    siege: {
      faction: 'x',
      domain: 'space',
      stats: { attack: 4, defense: 8, speed: 4, hp: 120, siegeDamage: 30 },
      line: 'rear',
    },
    // Ремонтный тендер: свой ремонтный отсек чинит половину корпуса в игровой час где угодно
    // вне боя — 20 корпуса в час, 5 за четверть часа.
    tender: { faction: 'x', domain: 'space', stats: { attack: 1, defense: 4, speed: 4, hp: 40, hullRepair: 0.5 } },
  },
  factions: {},
  buildings: {
    mine: { name: 'Mine', cost: { metal: 50 }, buildTimeHours: 0, produces: { metal: 10 }, hp: 20 },
    // Склад мира не прикрывает (доля 0): тесты осадной формулы меряют её в чистом виде.
    depot: { name: 'Depot', cost: { metal: 40 }, buildTimeHours: 2, hp: 30, defenseBonus: 0 },
    // Бастион срезает половину урона по миру — для теста защиты построек под обстрелом.
    bastion: { name: 'Bastion', cost: { metal: 40 }, buildTimeHours: 2, hp: 30, defenseBonus: 0.5 },
    flak: { name: 'Orbital AA', cost: { metal: 60 }, buildTimeHours: 0, hp: 25, aaDamage: 28 },
  },
  events: {},
};
const data: GameData = parseGameData(dataLiteral);
const HOUR = 3_600_000;
const ctx: Context = { now: 0, data };
const at = (now: number): Context => ({ now, data });

function player(id: string, resources: Record<string, number> = {}): Player {
  return { id, name: id, faction: 'x', status: 'active', resources };
}
function planet(
  id: string,
  owner: string | null,
  opts: { buildings?: Array<[string, number]>; garrison?: Array<[string, number]> } = {},
): Planet {
  return {
    id,
    owner,
    position: { x: 0, y: 0 },
    resources: {},
    buildings: (opts.buildings ?? []).map(([type, level]) => ({
      type,
      level,
      hp: buildingLevel(data.buildings[type]!, level).hp,
    })),
    garrison: (opts.garrison ?? []).map(([unit, count]) => ({ unit, count })),
    traits: [],
  };
}
function fleet(
  id: string,
  owner: string,
  location: string | null,
  units: Array<[string, number]>,
  opts: { orbit?: 'near'; bombarding?: boolean; battleId?: string } = {},
): Fleet {
  return {
    id,
    owner,
    location,
    movement: null,
    units: units.map(([unit, count]) => ({ unit, count })),
    orbit: opts.orbit,
    bombarding: opts.bombarding,
    battleId: opts.battleId ?? null,
    traits: [],
  };
}
function stateWith(opts: {
  players?: Player[];
  planets?: Planet[];
  fleets?: Fleet[];
  battles?: Battle[];
}): GameState {
  const s = createInitialState({ seed: 'orb', version: { data: '0.1.0', manifest: '1' } });
  const players: Record<string, Player> = {};
  for (const x of opts.players ?? []) players[x.id] = x;
  const planets: Record<string, Planet> = {};
  for (const x of opts.planets ?? []) planets[x.id] = x;
  const fleets: Record<string, Fleet> = {};
  for (const x of opts.fleets ?? []) fleets[x.id] = x;
  const battles: Record<string, Battle> = {};
  for (const x of opts.battles ?? []) battles[x.id] = x;
  return { ...s, players, planets, fleets, battles, battleSeq: opts.battles?.length ?? 0 };
}
const bombard = (fleetId: string, on: boolean, playerId = 'p1'): Action => ({
  id: `o:${playerId}:1`,
  type: 'fleet.bombard',
  playerId,
  payload: { fleetId, on },
  issuedAt: 0,
});
const construct = (building: string, planetId: string, playerId = 'p1'): Action => ({
  id: `o:${playerId}:2`,
  type: 'building.construct',
  playerId,
  payload: { planetId, building },
  issuedAt: 0,
});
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

describe('orbital — bombardment toggle (fleet.bombard)', () => {
  it('switches bombardment on for a hostile world from the near orbit', () => {
    const kernel = createKernel([...combatFamily]);
    const st = stateWith({
      planets: [planet('P', 'p2')],
      fleets: [fleet('F', 'p1', 'P', [['cruiser', 1]], { orbit: 'near' })],
    });
    const r = okApply(kernel.applyAction(st, bombard('F', true), ctx));
    expect(r.state.fleets.F?.bombarding).toBe(true);
    expect(r.events.map((e) => e.type)).toContain('fleet.bombard');
  });

  it('rejects bombarding when not in orbit, your own world, or with no ships', () => {
    const kernel = createKernel([...combatFamily]);
    const notInOrbit = stateWith({
      planets: [planet('P', 'p2')],
      fleets: [fleet('F', 'p1', 'P', [['cruiser', 1]], { orbit: undefined })],
    });
    expect(errCode(kernel.applyAction(notInOrbit, bombard('F', true), ctx))).toBe('E_WRONG_ORBIT');
    const own = stateWith({
      planets: [planet('P', 'p1')],
      fleets: [fleet('F', 'p1', 'P', [['cruiser', 1]], { orbit: 'near' })],
    });
    expect(errCode(kernel.applyAction(own, bombard('F', true), ctx))).toBe('E_OWN_PLANET');
    const empty = stateWith({
      planets: [planet('P', 'p2')],
      fleets: [fleet('F', 'p1', 'P', [], { orbit: 'near' })],
    });
    expect(errCode(kernel.applyAction(empty, bombard('F', true), ctx))).toBe('E_NO_SHIPS');
  });
});

describe('orbital — bombardment effects (GDD §7.4)', () => {
  it('an accepted neutral-world bombard order damages buildings and troops without taking the world', () => {
    const kernel = createKernel([...combatFamily, constructionModule]);
    const st = stateWith({
      planets: [planet('P', null, { buildings: [['mine', 1]], garrison: [['marine', 2]] })],
      fleets: [fleet('F', 'p1', 'P', [['cruiser', 2]], { orbit: 'near' })],
    });
    const ordered = okApply(kernel.applyAction(st, bombard('F', true), ctx));
    const first = okAdvance(kernel.advanceTo(ordered.state, at(HOUR)));
    expect(first.events.map((e) => e.type)).toContain('planet.bombarded');
    expect(first.state.planets.P?.buildings[0]?.hp).toBe(10);
    expect(first.state.planets.P?.garrison).toMatchObject([{ count: 2, hp: 38 }]);

    // Orbital fire still leaves the last defender at 1 HP: capturing needs a landing.
    const worn = okAdvance(kernel.advanceTo(first.state, at(30 * HOUR)));
    expect(worn.state.planets.P?.buildings).toEqual([]);
    expect(worn.state.planets.P?.garrison).toMatchObject([{ count: 1, hp: 1 }]);
    expect(worn.state.planets.P?.owner).toBeNull();

    const stopped = okApply(kernel.applyAction(first.state, bombard('F', false), at(HOUR)));
    const idle = okAdvance(kernel.advanceTo(stopped.state, at(2 * HOUR)));
    expect(idle.state.planets.P).toEqual(first.state.planets.P);
    expect(idle.events.map((e) => e.type)).not.toContain('planet.bombarded');
  });

  // Заказ владельца 2026-11-02: обстрел бьёт залпом раз в игровой час, «как обычная атака
  // флота, только на планету». Часы — свои у флота (`bombardNextAt`), как у атаки в бою.
  describe('залп раз в час по своим часам флота', () => {
    const setup = () =>
      stateWith({
        players: [player('p2', { metal: 0 })],
        planets: [planet('P', 'p2', { buildings: [['depot', 1]] })], // hp 30, прикрытия нет
        fleets: [fleet('F', 'p1', 'P', [['cruiser', 1]], { orbit: 'near' })], // 5 за залп
      });
    const kernel = () => createKernel([economyModule, ...combatFamily, constructionModule]);
    const depotHp = (st: GameState) => st.planets.P?.buildings.find((b) => b.type === 'depot')?.hp;

    it('первый залп — через час после приказа, весь часовой урон разом; до него — ни царапины', () => {
      const k = kernel();
      const on = okApply(k.applyAction(setup(), bombard('F', true), at(0)));
      expect(on.state.fleets.F?.bombardNextAt).toBe(HOUR);
      const before = okAdvance(k.advanceTo(on.state, at(HOUR - 1)));
      expect(depotHp(before.state)).toBe(30);
      expect(before.events.map((e) => e.type)).not.toContain('planet.bombarded');
      const volley = okAdvance(k.advanceTo(before.state, at(HOUR)));
      expect(depotHp(volley.state)).toBe(25);
      expect(volley.state.fleets.F?.bombardNextAt).toBe(2 * HOUR);
      const second = okAdvance(k.advanceTo(volley.state, at(2 * HOUR + HOUR / 2)));
      expect(depotHp(second.state)).toBe(20);
    });

    it('один длинный отрезок и много коротких дают те же залпы', () => {
      const k = kernel();
      const on = okApply(k.applyAction(setup(), bombard('F', true), at(0))).state;
      const long = okAdvance(k.advanceTo(on, at(3 * HOUR + 1000))).state;
      let short = on;
      for (let t = 600_000; t <= 3 * HOUR + 1000; t += 600_000) short = okAdvance(k.advanceTo(short, at(t))).state;
      short = okAdvance(k.advanceTo(short, at(3 * HOUR + 1000))).state;
      expect(depotHp(long)).toBe(15);
      expect(depotHp(short)).toBe(15);
      expect(short.fleets.F?.bombardNextAt).toBe(long.fleets.F?.bombardNextAt);
    });

    it('повторное «вкл» часы не сбивает, «выкл» их снимает, новое «вкл» заводит заново', () => {
      const k = kernel();
      const on = okApply(k.applyAction(setup(), bombard('F', true), at(0))).state;
      const again = okApply(k.applyAction(on, bombard('F', true), at(HOUR / 2))).state;
      expect(again.fleets.F?.bombardNextAt).toBe(HOUR);
      const off = okApply(k.applyAction(again, bombard('F', false), at(HOUR / 2))).state;
      expect(off.fleets.F?.bombardNextAt).toBeUndefined();
      const quiet = okAdvance(k.advanceTo(off, at(2 * HOUR))).state;
      expect(depotHp(quiet)).toBe(30);
      const reOn = okApply(k.applyAction(quiet, bombard('F', true), at(2 * HOUR))).state;
      expect(reOn.fleets.F?.bombardNextAt).toBe(3 * HOUR);
    });

    it('флот, у которого обстрел включён без часов (старое сохранение), бьёт через час от начала отрезка', () => {
      const k = kernel();
      const st = setup();
      st.fleets.F!.bombarding = true;
      const r = okAdvance(k.advanceTo(st, at(HOUR))).state;
      expect(depotHp(r)).toBe(25);
      expect(r.fleets.F?.bombardNextAt).toBe(2 * HOUR);
    });
  });

  // FORT-5.17. Флак мира и обстрел флота — два огня одного отрезка `time.advanced`. Длина
  // отрезка не наша: матч без зрителей спит до следующего события, под присмотром сервер
  // тикает раз в секунду. Поэтому залпы обязаны лечь в порядке времени, а не «сперва весь
  // флак отрезка, потом весь обстрел», иначе мир, на который смотрят, и мир, который
  // догоняют после офлайна, расходятся. Эталон — мелкая нарезка: в ней каждый отрезок
  // вмещает не больше одного мгновения залпа. В одно мгновение флак ложится раньше обстрела.
  describe('флак и обстрел ложатся в порядке времени при любой нарезке (FORT-5.17)', () => {
    const kernel = () => createKernel([...combatFamily, constructionModule]);
    /** Довести мир до `to` шагами `steps` по кругу (последний шаг обрезан до `to`). */
    const advanceIn = (st: GameState, to: number, steps: readonly number[]) => {
      const k = kernel();
      const events: DomainEvent[] = [];
      let state = st;
      for (let t = 0, i = 0; t < to; ) {
        t = Math.min(to, t + steps[i++ % steps.length]!);
        const r = okAdvance(k.advanceTo(state, at(t)));
        state = r.state;
        events.push(...r.events);
      }
      return { state, events };
    };
    /** Залпы обоих огней в том порядке, в каком они легли. */
    const volleys = (events: DomainEvent[]) =>
      events
        .filter((e) => e.type === 'aa.fired' || e.type === 'planet.bombarded')
        .map((e) => ({ type: e.type, payload: e.payload }));
    const MINUTE = 60_000;

    it('зенитка, снесённая залпом обстрела, следующий свой залп уже не даёт', () => {
      const world = () => {
        const st = stateWith({
          // Орбитальная зенитка: 25 прочности, залп в 28 раз в игровой час, на отметке часа.
          planets: [planet('P', 'p2', { buildings: [['flak', 1]] })],
          // Осадная платформа бьёт по постройкам 30 за залп; её часы — на получасе.
          fleets: [fleet('F', 'p1', 'P', [['siege', 1]], { orbit: 'near', bombarding: true })],
        });
        st.fleets.F!.bombardNextAt = HOUR / 2;
        return st;
      };
      const long = advanceIn(world(), HOUR + 1000, [HOUR + 1000]);
      // 0:30 — залп платформы сносит зенитку; в 1:00 стрелять уже некому.
      expect(long.state.planets.P?.buildings).toEqual([]);
      expect(long.events.map((e) => e.type)).not.toContain('aa.fired');
      expect(long.state.fleets.F?.units).toEqual([{ unit: 'siege', count: 1 }]);
      expect(long.state).toEqual(advanceIn(world(), HOUR + 1000, [MINUTE]).state);
    });

    it('флот, сбитый ближним флаком, успевает дать залп, который лёг до его гибели', () => {
      const world = () => {
        const st = stateWith({
          // Три зенитных расчёта: ближний флак 3 × 14 / 4 = 10,5 каждые четверть часа.
          planets: [planet('P', 'p2', { buildings: [['depot', 1]], garrison: [['aa', 3]] })],
          // Крейсер: 40 корпуса, по постройкам 10 × 0,5 = 5 за залп целым корпусом.
          fleets: [fleet('F', 'p1', 'P', [['cruiser', 1]], { orbit: 'near', bombarding: true })],
        });
        st.fleets.F!.bombardNextAt = HOUR / 2;
        return st;
      };
      const long = advanceIn(world(), 2 * HOUR, [2 * HOUR]);
      // 0:15 и 0:30 — два залпа флака (21 урона, корпус 19 из 40); в 0:30 следом залп крейсера
      // долей корпуса: 5 × 19/40 = 2,375. В 1:00 четвёртый залп флака крейсер добивает.
      expect(long.state.planets.P?.buildings[0]?.hp).toBeCloseTo(30 - 2.375, 9);
      expect(long.state.fleets.F).toBeUndefined();
      expect(long.state).toEqual(advanceIn(world(), 2 * HOUR, [MINUTE]).state);
    });

    it('смешанный бой над миром: любая нарезка — тот же мир и те же залпы в том же порядке', () => {
      const world = () => {
        const st = stateWith({
          planets: [
            planet('P', 'p2', {
              buildings: [['flak', 1], ['depot', 1], ['mine', 1]],
              garrison: [['aa', 2], ['marine', 2]],
            }),
          ],
          fleets: [
            fleet('F', 'p1', 'P', [['siege', 1], ['cruiser', 2]], { orbit: 'near', bombarding: true }),
            fleet('G', 'p1', 'P', [['cruiser', 3]], { orbit: 'near', bombarding: true }),
          ],
        });
        st.fleets.F!.bombardNextAt = 20 * MINUTE;
        st.fleets.G!.bombardNextAt = 45 * MINUTE;
        return st;
      };
      const to = 4 * HOUR + 1234;
      const fine = advanceIn(world(), to, [MINUTE]);
      // Бой содержательный: зенитку снесли, оба огня легли, флоты под флаком потрёпаны.
      expect(fine.state.planets.P?.buildings.map((b) => b.type)).not.toContain('flak');
      expect(volleys(fine.events).some((v) => v.type === 'planet.bombarded')).toBe(true);
      expect(volleys(fine.events).some((v) => v.type === 'aa.fired')).toBe(true);
      for (const steps of [[to], [HOUR], [15 * MINUTE], [7 * MINUTE, 13 * MINUTE + 17, MINUTE, 41 * MINUTE]]) {
        const other = advanceIn(world(), to, steps);
        expect(other.state).toEqual(fine.state);
        expect(volleys(other.events)).toEqual(volleys(fine.events));
      }
    });

    it('залпы флака и ремонт корпуса идут вперемешку при любой нарезке', () => {
      // Ближний флак одного расчёта: 14 / 4 = 3,5 каждые четверть часа. Тендер за ту же
      // четверть чинит 5, так что под мелкой нарезкой он держится на полном корпусе. Один
      // отрезок в 4 часа не вправе сперва положить все 16 залпов (56 при корпусе 40), а потом
      // начислить ремонт: флот погиб бы, хотя по времени всё время успевал чиниться.
      const world = () =>
        stateWith({
          planets: [planet('P', 'p2', { garrison: [['aa', 1]] })],
          fleets: [fleet('F', 'p1', 'P', [['tender', 1]], { orbit: 'near' })],
        });
      const long = advanceIn(world(), 4 * HOUR, [4 * HOUR]);
      const fine = advanceIn(world(), 4 * HOUR, [MINUTE]);
      expect(fine.state.fleets.F?.units).toEqual([{ unit: 'tender', count: 1, hp: 36.5 }]);
      expect(long.state.fleets.F?.units).toEqual(fine.state.fleets.F?.units);
      expect(volleys(long.events)).toEqual(volleys(fine.events));
    });

    it('чужая остановка мира между отметками сетки не даёт флаку второго залпа', () => {
      // Другой модуль останавливает мир в 0:07 и 1:22 — не на отметках флака. Залп 0:00…1:15
      // уже лёг на своём шаге; на чужой остановке флак молчит, обстрел — по своим часам.
      const offGrid: GameModule = {
        id: 'test-off-grid-stops',
        version: '1.0.0',
        setup(api) {
          api.hook<number>('time.stop', (stop, args) => {
            const { from, to } = args as { from: number; to: number };
            for (const t of [7 * MINUTE, 82 * MINUTE]) if (t > from && t <= Math.min(stop, to)) return t;
            return stop;
          });
        },
      };
      const world = () =>
        stateWith({
          planets: [planet('P', 'p2', { garrison: [['aa', 1]] })],
          fleets: [fleet('F', 'p1', 'P', [['tender', 1]], { orbit: 'near' })],
        });
      const run = (modules: GameModule[]) =>
        okAdvance(createKernel(modules).advanceTo(world(), at(2 * HOUR)));
      const plain = run([...combatFamily, constructionModule]);
      const cut = run([...combatFamily, constructionModule, offGrid]);
      expect(volleys(cut.events)).toEqual(volleys(plain.events));
      expect(volleys(plain.events)).toHaveLength(8);
      expect(cut.state.fleets.F?.units).toEqual(plain.state.fleets.F?.units);
    });
  });

  it('freezes the production of the bombarded world and wears its structures', () => {
    const kernel = createKernel([economyModule, ...combatFamily, constructionModule]);
    const st = stateWith({
      players: [player('p2', { metal: 0 })],
      planets: [planet('P', 'p2', { buildings: [['mine', 1]] })],
      fleets: [fleet('F', 'p1', 'P', [['cruiser', 1]], { orbit: 'near', bombarding: true })],
    });
    const r = okAdvance(kernel.advanceTo(st, at(2 * HOUR)));
    expect(r.state.players.p2?.resources.metal ?? 0).toBe(0); // production frozen
    const mine = r.state.planets.P?.buildings.find((b) => b.type === 'mine');
    expect(r.events.filter(e => e.type === 'planet.bombarded').map(e => e.payload))
      .toEqual([expect.objectContaining({ buildingsHit: ['mine'] }), expect.objectContaining({ buildingsHit: ['mine'] })]);
    expect(mine?.hp).toBeLessThan(20); // 10 attack × 0.5 × 2h = 10 structural damage
  });

  // ROS-1.3. Урон по зданиям больше не производная от `attack`: у кого объявлен
  // `siegeDamage`, тот бомбардирует ПО НЕМУ и в полную силу. Без этого стата корабль
  // считается по-старому (attack × 0.5) — мягкая деградация, весь прежний контент
  // ведёт себя как вёл.
  it('осадная платформа бьёт по зданиям своим siegeDamage, а не долей attack', () => {
    const kernel = createKernel([economyModule, ...combatFamily, constructionModule]);
    const st = stateWith({
      players: [player('p2', { metal: 0 })],
      planets: [planet('P', 'p2', { buildings: [['depot', 1]] })], // hp 30
      fleets: [fleet('F', 'p1', 'P', [['siege', 1]], { orbit: 'near', bombarding: true })],
    });
    const r = okAdvance(kernel.advanceTo(st, at(HOUR)));
    // 30 siegeDamage × 1ч = 30 — ровно прочность склада, и он снесён (снесённое
    // здание уходит из списка, `building.destroyed`), а не оставлен с нулём hp.
    expect(r.state.planets.P?.buildings.map((b) => b.type)).toEqual([]);
    expect(r.events.map((e) => e.type)).toContain('building.destroyed');
  });

  it('корабль без siegeDamage бомбардирует по-старому — attack × 0.5', () => {
    const kernel = createKernel([economyModule, ...combatFamily, constructionModule]);
    const st = stateWith({
      players: [player('p2', { metal: 0 })],
      planets: [planet('P', 'p2', { buildings: [['depot', 1]] })], // hp 30
      fleets: [fleet('F', 'p1', 'P', [['cruiser', 1]], { orbit: 'near', bombarding: true })],
    });
    const r = okAdvance(kernel.advanceTo(st, at(HOUR)));
    const depot = r.state.planets.P?.buildings.find((b) => b.type === 'depot');
    expect(depot?.hp).toBe(25); // 10 attack × 0.5 × 1ч = 5
  });

  // Решение владельца 2026-09-26: защита построек срезает и обстрел с орбиты, а не только
  // штурм. Урон уходит в постройки уже срезанным.
  it('обстрел срезается защитой построек мира', () => {
    const kernel = createKernel([economyModule, ...combatFamily, constructionModule]);
    const st = stateWith({
      players: [player('p2', { metal: 0 })],
      planets: [planet('P', 'p2', { buildings: [['bastion', 1]] })], // hp 30, доля 0.5
      fleets: [fleet('F', 'p1', 'P', [['cruiser', 1]], { orbit: 'near', bombarding: true })],
    });
    const r = okAdvance(kernel.advanceTo(st, at(HOUR)));
    const bastion = r.state.planets.P?.buildings.find((b) => b.type === 'bastion');
    expect(bastion?.hp).toBeCloseTo(30 - 10 * 0.5 * (1 - 0.5), 5); // 5 в час, половина срезана
  });

  it('смешанный флот складывает обе формулы в одном залпе', () => {
    const kernel = createKernel([economyModule, ...combatFamily, constructionModule]);
    const st = stateWith({
      players: [player('p2', { metal: 0 })],
      planets: [planet('P', 'p2', { buildings: [['mine', 1]] })], // hp 20
      fleets: [
        fleet('F', 'p1', 'P', [['siege', 1], ['cruiser', 1]], { orbit: 'near', bombarding: true }),
      ],
    });
    const r = okAdvance(kernel.advanceTo(st, at(HOUR)));
    // 30 (платформа) + 5 (крейсер) = 35 за час против 20 прочности — шахты не стало.
    expect(r.state.planets.P?.buildings.map((b) => b.type)).toEqual([]);
  });

  // Осадная платформа слаба ИМЕННО в космосе: её `siegeDamage` не должен подменять
  // `attack` там, где стреляют по кораблям, иначе «слабый корабль» перестал бы им быть.
  it('siegeDamage не усиливает корабль в бою флот-на-флот', () => {
    const kernel = createKernel([...combatFamily]);
    const st = stateWith({
      planets: [planet('P', null)],
      fleets: [
        fleet('S', 'p1', 'P', [['siege', 1]]),
        fleet('E', 'p2', 'P', [['cruiser', 1]]),
      ],
    });
    const r = okAdvance(kernel.advanceTo(st, at(HOUR)));
    // Крейсер (attack 10) против платформы (attack 4, hp 120): платформа держится,
    // но своим осадным калибром по кораблю не бьёт — крейсер жив.
    expect(r.state.fleets.E?.units[0]?.count).toBe(1);
  });

  it('lets production flow when the same fleet is not bombarding', () => {
    const kernel = createKernel([economyModule, ...combatFamily, constructionModule]);
    const st = stateWith({
      players: [player('p2', { metal: 0 })],
      planets: [planet('P', 'p2', { buildings: [['mine', 1]] })],
      fleets: [fleet('F', 'p1', 'P', [['cruiser', 1]], { orbit: 'near', bombarding: false })],
    });
    const r = okAdvance(kernel.advanceTo(st, at(2 * HOUR)));
    expect(r.state.players.p2?.resources.metal).toBe(20); // 10/h × 2h
  });

  it('blocks new construction orders on a bombarded world', () => {
    const kernel = createKernel([...combatFamily, constructionModule]);
    const st = stateWith({
      players: [player('p1', { metal: 100 })],
      planets: [planet('P', 'p1')],
      fleets: [fleet('E', 'p2', 'P', [['cruiser', 1]], { orbit: 'near', bombarding: true })],
    });
    expect(errCode(kernel.applyAction(st, construct('depot', 'P'), ctx))).toBe('E_BOMBARDED');
  });

  it('pauses an in-flight build under bombardment, resuming when it lifts', () => {
    const kernel = createKernel([...combatFamily, constructionModule]);
    const st = stateWith({
      players: [player('p1', { metal: 100 })],
      planets: [planet('P', 'p1')],
    });
    const ordered = okApply(kernel.applyAction(st, construct('depot', 'P'), ctx)); // done at 2h
    // A Red fleet starts bombarding before the depot finishes.
    const sieged: GameState = {
      ...ordered.state,
      fleets: {
        ...ordered.state.fleets,
        E: fleet('E', 'p2', 'P', [['cruiser', 1]], { orbit: 'near', bombarding: true }),
      },
    };
    const stalled = okAdvance(kernel.advanceTo(sieged, at(3 * HOUR)));
    expect(stalled.state.planets.P?.buildings).toEqual([]); // build paused, not delivered

    // Lift the siege; the build completes shortly after.
    const lifted: GameState = {
      ...stalled.state,
      fleets: { ...stalled.state.fleets, E: { ...stalled.state.fleets.E!, bombarding: false } },
    };
    const done = okAdvance(kernel.advanceTo(lifted, at(5 * HOUR)));
    expect(done.state.planets.P?.buildings.map((b) => b.type)).toEqual(['depot']);
  });
});

describe('orbital — anti-air (orbital AA)', () => {
  it('fires at a hostile fleet on the near orbit and can destroy it', () => {
    const kernel = createKernel([...combatFamily]);
    const st = stateWith({
      planets: [planet('P', 'p1', { garrison: [['aa', 2]] })], // 2 × 14 = 28 aa/h
      fleets: [fleet('E', 'p2', 'P', [['cruiser', 1]], { orbit: 'near' })], // 40 hp
    });
    const r = okAdvance(kernel.advanceTo(st, at(2 * HOUR))); // 28 × 2 = 56 ≥ 40
    expect(r.state.fleets.E).toBeUndefined();
    expect(r.events.map((e) => e.type)).toContain('fleet.destroyed');
  });

  it('an AA kill names the world owner as the killer — `killedBy` (PVR-6.20)', () => {
    const kernel = createKernel([...combatFamily]);
    const st = stateWith({
      planets: [planet('P', 'p1', { garrison: [['aa', 2]] })],
      fleets: [fleet('E', 'p2', 'P', [['cruiser', 1]], { orbit: 'near' })],
    });
    const r = okAdvance(kernel.advanceTo(st, at(2 * HOUR)));
    const deaths = r.events.filter((e) => e.type === 'unit.died').map((e) => e.payload);
    expect(deaths).toEqual([expect.objectContaining({ owner: 'p2', killedBy: 'p1' })]);
  });

  it('ECON-2 blackout: unpaid energy halves BOTH flak tiers until the bill clears', () => {
    const kernel = createKernel([orbitalModule]);
    const scene = (arrears?: string[]) =>
      stateWith({
        players: [{ ...player('p1'), ...(arrears ? { arrears } : {}) }],
        planets: [planet('P', 'p1', { buildings: [['flak', 1]] })], // 28 per hourly volley
        fleets: [fleet('E', 'p2', 'P', [['cruiser', 1]], { orbit: 'near' })], // 40 hp
      });
    // Lights on: one hourly volley lands the full 28 (40 − 28 = 12).
    const lit = okAdvance(kernel.advanceTo(scene(), at(1 * HOUR)));
    expect(lit.state.fleets.E?.units[0]?.hp).toBe(12);
    // Blackout: the same volley lands 14 (40 − 14 = 26).
    const dark = okAdvance(kernel.advanceTo(scene(['energy']), at(1 * HOUR)));
    expect(dark.state.fleets.E?.units[0]?.hp).toBe(26);
    // A non-energy arrears (food) keeps the guns at full strength.
    const fed = okAdvance(kernel.advanceTo(scene(['food']), at(1 * HOUR)));
    expect(fed.state.fleets.E?.units[0]?.hp).toBe(12);
  });

  it('ORBITAL tier (buildings) volleys hourly: a sub-hour dip escapes untouched', () => {
    const kernel = createKernel([orbitalModule]);
    const st = stateWith({
      planets: [planet('P', 'p1', { buildings: [['flak', 1]] })], // 28 per hourly volley
      fleets: [fleet('E', 'p2', 'P', [['cruiser', 1]], { orbit: 'near' })],
    });
    // (0, 0.9h] crosses no hour boundary — the heavy flak has not volleyed yet.
    const half = okAdvance(kernel.advanceTo(st, at(0.9 * HOUR)));
    expect(half.state.fleets.E?.units[0]?.hp ?? 40).toBe(40); // unscathed
    expect(half.events.map((e) => e.type)).not.toContain('aa.fired');
    // (0.9h, 1.1h] crosses exactly ONE hour boundary → one full-strength volley (28).
    const crossed = okAdvance(kernel.advanceTo(half.state, at(1.1 * HOUR)));
    expect(crossed.events.filter((e) => e.type === 'aa.fired')).toHaveLength(1);
    expect(crossed.state.fleets.E?.units[0]?.hp).toBe(12); // 40 − 28, not 40 − 28×0.2
  });

  it('CLOSE tier (garrison) volleys every quarter-hour at a quarter of the rate', () => {
    const kernel = createKernel([orbitalModule]);
    const st = stateWith({
      planets: [planet('P', 'p1', { garrison: [['aa', 2]] })], // 28/h → 7 per 15-min volley
      fleets: [fleet('E', 'p2', 'P', [['cruiser', 1]], { orbit: 'near' })],
    });
    // (0, 0.2h] crosses no quarter boundary — even the point defense hasn't fired.
    const dip = okAdvance(kernel.advanceTo(st, at(0.2 * HOUR)));
    expect(dip.events.map((e) => e.type)).not.toContain('aa.fired');
    // (0.2h, 0.8h] crosses 0.25h, 0.5h, 0.75h → three quarter-strength volleys.
    const r = okAdvance(kernel.advanceTo(dip.state, at(0.8 * HOUR)));
    const volleys = r.events.filter((e) => e.type === 'aa.fired');
    expect(volleys).toHaveLength(3);
    expect((volleys[0]?.payload as { damage: number }).damage).toBe(7); // 28 × 0.25
    expect(r.state.fleets.E?.units[0]?.hp).toBe(19); // 40 − 3×7
  });

  it('both tiers together: hour boundary lands the heavy volley first, then the flak', () => {
    const kernel = createKernel([orbitalModule]);
    const st = stateWith({
      planets: [planet('P', 'p1', { buildings: [['flak', 1]], garrison: [['aa', 2]] })],
      fleets: [fleet('E', 'p2', 'P', [['cruiser', 2]], { orbit: 'near' })], // 80 hp pool
    });
    // (0.9h, 1h] crosses ONE shared boundary: orbital 28 first, then close 7.
    const st2 = okAdvance(kernel.advanceTo(st, at(0.9 * HOUR))).state;
    const r = okAdvance(kernel.advanceTo(st2, at(HOUR)));
    const volleys = r.events.filter((e) => e.type === 'aa.fired');
    expect(volleys.map((v) => (v.payload as { tier: string }).tier)).toEqual(['orbital', 'close']);
    // NB: (0, 0.9h] already dealt three close volleys (21) before this span.
    expect(r.state.fleets.E?.units[0]?.hp).toBe(80 - 21 - 28 - 7);
  });

  it('the volley grid compresses with timeScale like every other duration', () => {
    const kernel = createKernel([orbitalModule]);
    const st = stateWith({
      planets: [planet('P', 'p1', { buildings: [['flak', 1]] })],
      fleets: [fleet('E', 'p2', 'P', [['cruiser', 2]], { orbit: 'near' })],
    });
    // ×2: a game-hour passes every 30 real minutes → (0, 1h] holds TWO hourly volleys.
    const ctx2 = { ...at(HOUR), config: { timeScale: 2 } };
    const r = kernel.advanceTo(st, ctx2);
    if (!r.ok) throw new Error(r.code);
    expect(r.events.filter((e) => e.type === 'aa.fired')).toHaveLength(2);
  });

  it('announces every volley — aa.fired carries shooter, target, damage and tier (H2)', () => {
    const kernel = createKernel([orbitalModule]);
    const st = stateWith({
      planets: [planet('P', 'p1', { buildings: [['flak', 1]] })],
      fleets: [fleet('E', 'p2', 'P', [['cruiser', 2]], { orbit: 'near' })],
    });
    const r = okAdvance(kernel.advanceTo(st, at(HOUR)));
    expect(r.events).toContainEqual({
      type: 'aa.fired',
      payload: { planetId: 'P', owner: 'p1', fleetId: 'E', by: 'p2', damage: 28, tier: 'orbital' },
    });
  });

  it('holds its fire while a ground assault keeps it busy', () => {
    const kernel = createKernel([...combatFamily]);
    const st = stateWith({
      planets: [planet('P', 'p1', { garrison: [['aa', 2]] })],
      // Attacker landing fleet G is mid-assault; bystander E sits on the near orbit.
      fleets: [
        fleet('G', 'p2', 'P', [['cruiser', 1]], { orbit: 'near', battleId: 'battle:0' }),
        fleet('E', 'p3', 'P', [['cruiser', 1]], { orbit: 'near' }),
      ],
      battles: [
        {
          id: 'battle:0',
          location: 'P',
          phase: 'ground',
          sides: [
            { ref: { kind: 'landing', fleetId: 'G' }, owner: 'p2', role: 'attacker' as const },
            { ref: { kind: 'garrison', planetId: 'P' }, owner: 'p1', role: 'defender' as const },
          ],
          round: 0,
        },
      ],
    });
    const r = okAdvance(kernel.advanceTo(st, at(2 * HOUR)));
    expect(r.state.fleets.E?.units[0]?.count).toBe(1); // AA busy on the ground → E untouched
  });
});

// ORB-1 — ОРБИТАЛЬНЫЙ СЛОЙ ЕСТЬ РОВНО У ДВУХ ВИДОВ УЗЛА: планета и космическая
// крепость. Решение владельца: «бомбардировать можно только планету и крепость
// космическую».
//
// Почему это отдельный блок, а не строчка в существующих. Поле `orbit` в
// `sectorKinds` объявляло этот слой С САМОГО НАЧАЛА — и его не спрашивал НИКТО:
// правило жило в данных и не существовало в игре (соседние флаги той же записи —
// `capturable`, `allowedBuildings` — спрашиваются, этот не спрашивался). Поэтому
// тесты идут парами «можно / нельзя» и отдельно проверяют, что нельзя держится
// ОБЩИМ ПРЕДИКАТОМ, а не только воротами действия.
const kindData: GameData = parseGameData({
  ...dataLiteral,
  sectorKinds: {
    planet: { orbit: true },
    void_station: { orbit: true },
    nebula: { orbit: false },
    asteroid: { orbit: false },
    dead_world: { orbit: false },
  },
});
const kAt = (now: number): Context => ({ now, data: kindData });
const kindPlanet = (
  id: string,
  owner: string | null,
  kind: string,
  opts: { buildings?: Array<[string, number]>; garrison?: Array<[string, number]> } = {},
): Planet => ({ ...planet(id, owner, opts), kind });

describe('orbital — орбитальный слой (ORB-1)', () => {
  const scene = (kind: string) =>
    stateWith({
      planets: [kindPlanet('X', 'p2', kind)],
      fleets: [fleet('F', 'p1', 'X', [['cruiser', 1]], { orbit: 'near' })],
    });

  it('планету бомбардировать можно', () => {
    const kernel = createKernel([...combatFamily]);
    const r = okApply(kernel.applyAction(scene('planet'), bombard('F', true), kAt(0)));
    expect(r.state.fleets.F?.bombarding).toBe(true);
  });

  it('КОСМИЧЕСКУЮ КРЕПОСТЬ — ТОЖЕ: она второй носитель слоя, а не исключение', () => {
    const kernel = createKernel([...combatFamily]);
    const r = okApply(kernel.applyAction(scene('void_station'), bombard('F', true), kAt(0)));
    expect(r.state.fleets.F?.bombarding).toBe(true);
  });

  it('туманность, астероид и мёртвый мир — нельзя: E_WRONG_SECTOR', () => {
    const kernel = createKernel([...combatFamily]);
    for (const kind of ['nebula', 'asteroid', 'dead_world']) {
      const r = kernel.applyAction(scene(kind), bombard('F', true), kAt(0));
      expect(errCode(r), kind).toBe('E_WRONG_SECTOR');
    }
  });

  it('ПРАВИЛО ДЕРЖИТ ОБЩИЙ ПРЕДИКАТ, А НЕ ТОЛЬКО ВОРОТА: залп, взведённый в обход\n     действия, не морозит производство и не крошит постройки', () => {
    // Ровно та же сцена, что и в «freezes the production… and wears its structures»
    // выше, но узел — туманность. Ворота действия здесь не при чём: `bombarding`
    // выставлен прямо в состоянии. Если бы проверку поставили ТОЛЬКО в действие,
    // урон и заморозка разъехались бы с ним — а их обещано держать одной функцией.
    const kernel = createKernel([economyModule, ...combatFamily, constructionModule]);
    const st = stateWith({
      players: [player('p2', { metal: 0 })],
      planets: [kindPlanet('N', 'p2', 'nebula', { buildings: [['mine', 1]] })],
      fleets: [fleet('F', 'p1', 'N', [['cruiser', 1]], { orbit: 'near', bombarding: true })],
    });
    const r = okAdvance(kernel.advanceTo(st, kAt(2 * HOUR)));
    expect(r.state.players.p2?.resources.metal ?? 0).toBeGreaterThan(0); // добыча идёт
    expect(r.state.planets.N?.buildings.find((b) => b.type === 'mine')?.hp).toBe(20); // шахта цела
  });

  it('ПКО без орбитального слоя молчит: стрелять по орбите, которой нет, нечем', () => {
    // Зеркало теста «fires at a hostile fleet… and can destroy it»: тот же гарнизон,
    // тот же срок, тот же крейсер — но узел без слоя, и крейсер уходит живым.
    const kernel = createKernel([...combatFamily]);
    const st = stateWith({
      planets: [kindPlanet('N', 'p1', 'nebula', { garrison: [['aa', 2]] })],
      fleets: [fleet('E', 'p2', 'N', [['cruiser', 1]], { orbit: 'near' })],
    });
    const r = okAdvance(kernel.advanceTo(st, kAt(2 * HOUR)));
    expect(r.state.fleets.E).toBeDefined();
    expect(r.events.map((e) => e.type)).not.toContain('aa.fired');
  });
});
