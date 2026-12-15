/**
 * АКТ «ТРЕТЬЯ СТОРОНА» (ONB-22) — бой нескольких сторон по правилам `multiside-combat-roadmap.md`
 * §0.0: залп атакующего делится поровну между всеми его врагами, враждебный флот у боя
 * втягивается сам, а мир после штурма получает тот, кто начал штурм первым.
 *
 * Цепочка: у пиратского мира бьются пираты и держава Вега, а игрок воюет с обоими. Третьим
 * врагом он получил бы удары двоих и делил бы свой залп; мир с Вегой оставляет врагом одних
 * пиратов. Затем — бой и высадка первым.
 *
 * Здесь только решения — ни DOM, ни текста.
 */
import {
  getStance,
  previewSides,
  type Action,
  type GameData,
  type GameState,
  type UnitStack,
} from '../packages/shared-core/src/index';
import { GUIDE_ASSAULT } from './firstMatchGuide';

export const THIRD_MAP = 'training-third-side';
/** Держава Вега — бот, с которым у игрока сначала война. */
export const RIVAL = 'vega';
export const RIVAL_FLEET = 'vega-fleet';
export const PIRATE_FLEET = 'pirate-fleet';
/** Силы подобраны прогнозом (`academyThirdSide.test.ts`): третьим врагом игрок проигрывает,
 *  в мире с Вегой — побеждает. */
export const THIRD_OWN = 9;
export const THIRD_PIRATES = 3;
export const THIRD_RIVAL = 8;

const alive = (units: readonly UnitStack[] | undefined): boolean =>
  !!units?.some((u) => u.count > 0);

/** Вега идёт на пиратов в самом начале акта — один раз: приказ уносит флот из дома. */
export function rivalSortie(s: GameState, rivalHome: string): Action | undefined {
  if (s.mapId !== THIRD_MAP) return undefined;
  const f = s.fleets[RIVAL_FLEET];
  if (!f || f.location !== rivalHome || f.movement || f.battleId) return undefined;
  if (!alive(s.fleets[PIRATE_FLEET]?.units)) return undefined;
  return {
    id: 'academy-rival-sortie',
    playerId: RIVAL,
    issuedAt: s.time,
    type: 'fleet.move',
    payload: { fleetId: RIVAL_FLEET, to: GUIDE_ASSAULT },
  };
}

/** С Вегой уже не война. */
export const atPeace = (s: GameState, me: string): boolean => getStance(s, me, RIVAL) !== 'war';

/** Пиратский флот разбит. */
export const piratesBeaten = (s: GameState): boolean => !alive(s.fleets[PIRATE_FLEET]?.units);

/** Акт пройден: мир у пиратов взят игроком. */
export const thirdWon = (s: GameState, me: string): boolean =>
  s.planets[GUIDE_ASSAULT]?.owner === me;

const count = (units: readonly UnitStack[]): number => units.reduce((n, u) => n + u.count, 0);

/** Прогноз входа в бой у пиратского мира: сколько своих кораблей уцелеет и разбиты ли
 *  пираты — третьим врагом (война с Вегой) или в мире с ней. */
export function joinForecast(
  mine: readonly UnitStack[],
  pirates: readonly UnitStack[],
  rival: readonly UnitStack[],
  peace: boolean,
  data: GameData,
): { left: number; piratesLeft: number } {
  const sides = [
    { owner: 'pirates', role: 'defender' as const, units: [...pirates], key: 'a' },
    { owner: RIVAL, role: 'attacker' as const, attackOrdered: true, units: [...rival], key: 'b' },
    { owner: 'me', role: 'attacker' as const, attackOrdered: true, units: [...mine], key: 'c' },
  ].filter((s) => alive(s.units));
  const hostile = (a: string | null | undefined, b: string | null | undefined): boolean => {
    if (a === b) return false;
    const pair = [a, b].sort().join('|');
    return !(peace && pair === ['me', RIVAL].sort().join('|'));
  };
  const p = previewSides(sides, data, hostile);
  const side = (owner: string) => p.sides[sides.findIndex((s) => s.owner === owner)];
  const mineSide = side('me');
  const pirateSide = side('pirates');
  return {
    left: mineSide ? count(mineSide.survivors) : 0,
    piratesLeft: pirateSide ? count(pirateSide.survivors) : 0,
  };
}
