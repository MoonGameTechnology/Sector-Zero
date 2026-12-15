/**
 * АКТ «БОЙ В КОСМОСЕ» (ONB-21, решение владельца 2026-12-02) — цепочка двух рычагов флота.
 *
 * Флот бьёт в полную силу только 10 кораблями: у большего урон делится, а корпус остаётся
 * у всех (GDD §7.2). Несколько флотов бьют каждый в полную силу, но обороняющийся отвечает
 * полным ответом КАЖДОЙ атакующей стороне (GDD §7.1). Отсюда правило акта:
 *
 * 1. **Обороняться — несколькими флотами.** Налёт пиратов на родной мир встречают два
 *    флота: урон больше, а лишних ответов в обороне нет.
 * 2. **Нападать — одним.** Два флота на одну обороняющуюся цель получают два ответа;
 *    тот же состав одним флотом получает один.
 *
 * Здесь только решения — ни DOM, ни текста: налёт пиратов, условие победы и прогноз двух
 * вариантов, который подсказка показывает числами. Прогноз — `previewSides` ядра, тот же
 * движок раундов, что у живого боя.
 */
import {
  previewSides,
  type Action,
  type Fleet,
  type GameData,
  type GameState,
  type UnitStack,
} from '../packages/shared-core/src/index';
import { GUIDE_ASSAULT } from './firstMatchGuide';

export const SPACE_MAP = 'training-space-battle';
/** Пиратский налёт на родной мир и охрана пиратской базы. */
export const SPACE_RAID = 'pirate-raid';
export const SPACE_GUARD = 'pirate-guard';
/** Флот игрока в начале акта: один флот сверх предела в 10 кораблей. */
export const SPACE_FLEET_SIZE = 15;
/** Сила пиратов подобрана прогнозом (`academySpaceBattle.test.ts`): налёт отбивают оба
 *  варианта, а охрану базы берёт только один флот — два проигрывают. */
export const SPACE_RAID_SHIPS = 12;
export const SPACE_GUARD_SHIPS = 3;

/** Свои живые флоты; `at` — только у этого мира. */
export const ownFleets = (s: GameState, me: string, at?: string): Fleet[] =>
  Object.values(s.fleets).filter(
    (f) =>
      f.owner === me && (at === undefined || f.location === at) && f.units.some((u) => u.count > 0),
  );

/** Главный флот игрока — самый крупный из живых, где бы он ни был: после деления и
 *  слияния у акта нет постоянного id флота. */
export function mainFleet(s: GameState, me: string): Fleet | undefined {
  const size = (f: Fleet) => f.units.reduce((n, u) => n + u.count, 0);
  return ownFleets(s, me).sort((a, b) => size(b) - size(a))[0];
}

/** Свои флоты у мира — сколько их и в каком составе. */
export const fleetsAt = (s: GameState, me: string, at: string): Fleet[] => ownFleets(s, me, at);

/** Налёт стартует, когда игрок разделил флот у родного мира: пираты идут к нему. Приказ
 *  уносит флот с базы, поэтому повторный кадр или ускоренные часы налёт не повторят. */
export function spaceRaid(s: GameState, me: string, home: string): Action | undefined {
  if (s.mapId !== SPACE_MAP) return undefined;
  const raid = s.fleets[SPACE_RAID];
  if (!raid || raid.owner !== 'patrol' || raid.location !== GUIDE_ASSAULT || raid.movement)
    return undefined;
  if (fleetsAt(s, me, home).length < 2) return undefined;
  return {
    id: 'academy-space-raid',
    playerId: 'patrol',
    issuedAt: s.time,
    type: 'fleet.move',
    payload: { fleetId: SPACE_RAID, to: home },
  };
}

const alive = (f: Fleet | undefined): boolean => !!f && f.units.some((u) => u.count > 0);

/** Налёт отбит: флота налёта нет, а у игрока остались корабли. */
export const raidBeaten = (s: GameState, me: string): boolean =>
  !alive(s.fleets[SPACE_RAID]) && ownFleets(s, me).length > 0;

/** Акт пройден: налёт отбит и охрана базы разбита. */
export const spaceWon = (s: GameState, me: string): boolean =>
  raidBeaten(s, me) && !alive(s.fleets[SPACE_GUARD]);

/** Итог варианта для подсказки: победа ли и сколько своих кораблей уцелеет. */
export interface Outcome {
  win: boolean;
  left: number;
}

const count = (units: readonly UnitStack[]): number => units.reduce((n, u) => n + u.count, 0);

/** Разложить состав на `parts` флотов поровну (первые получают остаток). Остаток корпуса
 *  (`hp`) делится пропорционально числу кораблей: раненый флот остаётся раненым. */
export function splitUnits(units: readonly UnitStack[], parts: number): UnitStack[][] {
  const out: UnitStack[][] = Array.from({ length: parts }, () => []);
  let slot = 0;
  for (const u of units) {
    const share = Array.from({ length: parts }, () => 0);
    for (let i = 0; i < u.count; i++) share[(slot + i) % parts]! += 1;
    slot = (slot + u.count) % parts;
    share.forEach((n, i) => {
      if (n === 0) return;
      out[i]!.push(
        u.hp === undefined
          ? { unit: u.unit, count: n }
          : { unit: u.unit, count: n, hp: (u.hp * n) / u.count },
      );
    });
  }
  return out.filter((p) => p.length > 0);
}

/** Прогноз: наш состав, разложенный на `parts` флотов, против одного флота врага. */
export function forecast(
  mine: readonly UnitStack[],
  parts: number,
  foe: readonly UnitStack[],
  weAttack: boolean,
  data: GameData,
): Outcome {
  const ours = splitUnits(mine, parts);
  const sides = [
    ...ours.map((units, i) => ({
      owner: 'me',
      role: (weAttack ? 'attacker' : 'defender') as 'attacker' | 'defender',
      attackOrdered: weAttack,
      units,
      key: 'a' + i,
    })),
    {
      owner: 'foe',
      role: (weAttack ? 'defender' : 'attacker') as 'attacker' | 'defender',
      attackOrdered: !weAttack,
      units: [...foe],
      key: 'z',
    },
  ];
  const p = previewSides(sides, data, (a, b) => a !== b);
  const left = p.sides.slice(0, ours.length).reduce((n, side) => n + count(side.survivors), 0);
  return { win: left > 0 && count(p.sides.at(-1)!.survivors) === 0, left };
}

/** Один флот против двух — тот же состав, тот же враг (правила 1 и 2). */
export function oneOrTwo(
  mine: readonly UnitStack[],
  foe: readonly UnitStack[],
  weAttack: boolean,
  data: GameData,
): { one: Outcome; two: Outcome } {
  return {
    one: forecast(mine, 1, foe, weAttack, data),
    two: forecast(mine, 2, foe, weAttack, data),
  };
}

/** Весь свой состав у мира одним списком — для прогноза до деления или до слияния.
 *  Корпус суммируется: у стека без `hp` он полный (`count × hp` корпуса из данных). */
export function unitsAt(s: GameState, me: string, at: string, data: GameData): UnitStack[] {
  const all: UnitStack[] = [];
  for (const f of fleetsAt(s, me, at))
    for (const u of f.units) {
      if (u.count <= 0) continue;
      const hp = u.hp ?? u.count * (data.units[u.unit]?.stats.hp ?? 0);
      const stack = all.find((st) => st.unit === u.unit);
      if (stack) {
        stack.count += u.count;
        stack.hp = (stack.hp ?? 0) + hp;
      } else all.push({ unit: u.unit, count: u.count, hp });
    }
  return all;
}
