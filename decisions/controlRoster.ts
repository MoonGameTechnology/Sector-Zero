import {
  controlApplies,
  controlledPlanets,
  type GameData,
  type GameState,
  type PlanetId,
} from '../packages/shared-core/src/index';

/**
 * BAL-19 · Список планет по нажатию на чип «⊙ Планеты N/M» (владелец, 2026-11-22: «тыкая
 * туда, можно было открыть список этих планет»).
 *
 * Правила:
 * 1. Те же планеты и та же граница, что у чипа и у ядра: список строит `controlledPlanets`
 *    модуля `control`, и строк в нём ровно столько, сколько чип показывает слева.
 * 2. Порядок — порядок управления: столица, потом ближние к ней по прыжкам лейнов (дальше по
 *    прямой и по id). Первые `limit` строк — под управлением, остальные — вне его, поэтому
 *    игрок видит, КАКАЯ планета выпадет первой, когда он возьмёт ещё одну.
 * 3. Списка нет там, где нет чипа: в PvE и у места без столицы (`null`).
 */
export interface ControlRosterRow {
  id: PlanetId;
  /** Столица места: от неё считается управление. */
  capital: boolean;
  /** В пределах лимита: полный выход и стройка юнитов. */
  controlled: boolean;
}

export function controlRoster(
  state: GameState,
  data: GameData,
  viewer: string,
  limit: number,
): ControlRosterRow[] | null {
  if (!controlApplies(state, data, state.modeId)) return null;
  // Без потолка обход проходит все планеты места в порядке управления.
  const order = controlledPlanets(state, data, viewer, Number.POSITIVE_INFINITY);
  if (order === null) return null;
  const capital = state.capital?.[viewer];
  return [...order].map((id, i) => ({ id, capital: id === capital, controlled: i < limit }));
}
