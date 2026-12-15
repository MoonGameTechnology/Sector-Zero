/**
 * АКТ «ТАЙНАЯ ВОЙНА» (ONB-23) — цепочка разведки: шпион → знание гарнизона → верный десант.
 *
 * Пиратский мир в тумане: сколько там войск, игрок не знает. Шпион переходит к миру и
 * ведёт разведку. Первая попытка проваливается, но шпион уходит живым и растёт в ранге:
 * опыт провала (`SPY_XP.failed`) поднимает Разведку до ранга 1 — шанс выше, дело короче,
 * цена дороже (`SPY_RANK_STEP`). Повтор удаётся и открывает гарнизон. Знание гарнизона
 * кормит следующее звено: десант грузят больше гарнизона, а не «сколько было в акте I».
 *
 * Исход попыток не зависит от того, когда игрок отдаёт приказы: броски берутся из потока
 * `Rng` матча (зерно `SPIES_SEED`), а других бросков на этой карте до штурма нет
 * (`galacticLessons.test.ts` проходит акт на живом ядре).
 *
 * Здесь только решения — ни DOM, ни текста.
 */
import {
  MISSION_HOURS,
  spyOpFee,
  spyOpRank,
  spyRankFee,
  spyRankTime,
  type GameData,
  type GameState,
  type Spy,
  type UnitStack,
} from '../packages/shared-core/src/index';
import { GUIDE_ASSAULT } from './firstMatchGuide';
import { confidentGroundWin } from './groundForecast';
import { spyOdds } from './spyOdds';

export const SPIES_MAP = 'training-spies';
/** Единственный шпион игрока в акте. */
export const SPY_ID = 1;
/** Зерно потока бросков акта: первая разведка проваливается, шпион уходит живым с рангом 1,
 *  повтор удаётся (`galacticLessons.test.ts` проходит это на живом ядре). */
export const SPIES_SEED = 'academy-spies-1';
/** Гарнизон пиратского мира и войска дома подобраны прогоном живого штурма
 *  (`galacticLessons.test.ts`, прогноз — `academySpies.test.ts`): четыре отряда, как в акте I, и даже пять — больше гарнизона —
 *  проигрывают: обороняющийся бьёт сильнее. Уверенно берут шесть. */
export const SPIES_GARRISON = 4;
export const SPIES_HOME_TROOPS = 8;
/** Фрегаты с трюмом: места хватает на весь десант. */
export const SPIES_FRIGATES = 3;
/** Кредиты на переход и две попытки разведки (500 + 1500 + 1725). */
export const SPIES_CREDITS = 4000;

/** Шпион акта, если он жив. */
export const actSpy = (s: GameState, me: string): Spy | undefined =>
  s.spies?.[me]?.find((x) => x.id === SPY_ID);

/** Шпион стоит у пиратского мира и свободен для дела. */
export function spyPosted(s: GameState, me: string): boolean {
  const spy = actSpy(s, me);
  return spy?.location === GUIDE_ASSAULT && (spy.state === 'wait' || spy.state === 'work');
}

/** Живое окно разведки на пиратский мир: гарнизон виден. */
export const reconOpen = (s: GameState, me: string): boolean =>
  (s.intel?.[me] ?? []).some(
    (g) => g.kind === 'planet' && g.target === GUIDE_ASSAULT && g.until > s.time,
  );

/** Шпион ведёт разведку у мира: дело идёт, исход ещё не брошен. */
export function reconRunning(s: GameState, me: string): boolean {
  const spy = actSpy(s, me);
  return spy?.state === 'work' && spy.op === 'recon' && !spy.posted;
}

/** Ранг Разведки шпиона акта. */
export function reconRank(s: GameState, me: string): number {
  const spy = actSpy(s, me);
  return spy ? spyOpRank(spy, 'recon') : 0;
}

/** Шанс (%), время (ч) и цена разведки одного шпиона при ранге — числа «было → стало»
 *  для подсказки. У пиратов нет бюро: раскрытие и шанс — без надбавки цели. */
export function reconTerms(rank: number): { chance: number; hours: number; price: number } {
  return {
    chance: Math.round(spyOdds(1, 0, 0, rank).success * 100),
    hours: Math.round(MISSION_HOURS * spyRankTime(rank) * 10) / 10,
    price: spyRankFee(spyOpFee('recon'), rank).credits ?? 0,
  };
}

const count = (units: readonly UnitStack[] | undefined): number =>
  (units ?? []).reduce((n, u) => n + u.count, 0);

/** Сколько войск в гарнизоне пиратского мира. */
export const garrisonSize = (s: GameState): number => count(s.planets[GUIDE_ASSAULT]?.garrison);

/** Сколько десанта погружено во флот `fleetId`. */
export const troopsAboard = (s: GameState, fleetId: string): number =>
  count(s.fleets[fleetId]?.landing);

const militia = (count: number): UnitStack[] => [{ unit: 'militia', count }];

/** Сколько ополченцев уверенно берут гарнизон из `garrison` ополченцев — прогноз с форой
 *  обороны (`confidentGroundWin`), тот же, по которому бот не высаживается вслепую. `null`,
 *  если не хватит и `max`. */
export function troopsNeeded(garrison: number, max: number, data: GameData): number | null {
  for (let n = 1; n <= max; n++)
    if (confidentGroundWin(militia(n), militia(garrison), data)) return n;
  return null;
}

/** Погруженный десант уверенно берёт гарнизон пиратского мира. */
export const enoughTroops = (s: GameState, fleetId: string, data: GameData): boolean =>
  confidentGroundWin(
    s.fleets[fleetId]?.landing ?? [],
    s.planets[GUIDE_ASSAULT]?.garrison ?? [],
    data,
  );

/** Акт пройден: пиратский мир взят. */
export const spiesWon = (s: GameState, me: string): boolean =>
  s.planets[GUIDE_ASSAULT]?.owner === me;
