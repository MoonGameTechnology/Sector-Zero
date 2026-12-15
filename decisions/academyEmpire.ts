/**
 * АКТ «ИМПЕРИЯ» (ONB-25) — цепочка держателя многих миров: захват → освоение → лимит
 * управления → столица.
 *
 * У игрока пять планет вокруг столицы и дальний мир-форпост у пиратской границы. Взятый у
 * пиратов мир сразу работает не в полную силу: освоение (`integration`) — 25% дохода с
 * ростом до 100% за 3 дня, войска там не строятся. А шестой и седьмой миры державы лежат за
 * лимитом управления (`control`, 5 ближайших к столице): ещё ×0,5. Вместе — 12,5%. Столица —
 * центр лимита: «Капитолий» на форпосте переносит её туда, и под управлением оказываются
 * пять миров у новой столицы: взятый мир — внутри, два дальних мира у старой — снаружи.
 *
 * Здесь только решения — ни DOM, ни текста.
 */
import {
  CONTROL_LIMIT,
  UNCONTROLLED_OUTPUT,
  controlLimitBonus,
  integrationShare,
  uncontrolledPlanets,
  type GameData,
  type GameState,
} from '../packages/shared-core/src/index';
import { GUIDE_ASSAULT, guideBuildingOrdered } from './firstMatchGuide';

export const EMPIRE_MAP = 'training-empire';
/** Форпост у пиратской границы — место новой столицы. */
export const EMPIRE_OUTPOST = 'relay';
/** Четыре колонии вокруг родного мира (вместе с ним — пять планет под управлением). */
export const EMPIRE_COLONIES = ['province_1', 'province_2', 'province_3', 'province_4'] as const;
/** Десант на флоте у форпоста против гарнизона пиратского мира. */
export const EMPIRE_TROOPS = 6;
export const EMPIRE_GARRISON = 1;

const limitOf = (s: GameState, me: string, data: GameData): number =>
  CONTROL_LIMIT + controlLimitBonus(s.players[me], data);

/** Свои планеты за лимитом управления. */
export const beyondLimit = (s: GameState, me: string, data: GameData): Set<string> =>
  uncontrolledPlanets(s, data, me, s.modeId, limitOf(s, me, data));

/** Доля дохода мира сейчас, в процентах: освоение × лимит. */
export function worldShare(s: GameState, me: string, data: GameData, id: string): number {
  const p = s.planets[id];
  if (!p || p.owner !== me) return 0;
  const integrated = p.integration ? integrationShare(p.integration, s.time) : 1;
  const control = beyondLimit(s, me, data).has(id) ? UNCONTROLLED_OUTPUT : 1;
  return Math.round(integrated * control * 1000) / 10;
}

/** Пиратский мир взят. */
export const worldTaken = (s: GameState, me: string): boolean =>
  s.planets[GUIDE_ASSAULT]?.owner === me;

/** Столица на форпосте. */
export const capitalMoved = (s: GameState, me: string): boolean =>
  s.capital?.[me] === EMPIRE_OUTPOST;

/** «Капитолий» на форпосте заказан или стоит. */
export const capitolOrdered = (s: GameState, me: string): boolean =>
  guideBuildingOrdered(s, EMPIRE_OUTPOST, me, 'capitol');

/** Акт пройден: мир взят, столица перенесена, и взятый мир под управлением. */
export const empireWon = (s: GameState, me: string, data: GameData): boolean =>
  worldTaken(s, me) && capitalMoved(s, me) && !beyondLimit(s, me, data).has(GUIDE_ASSAULT);
