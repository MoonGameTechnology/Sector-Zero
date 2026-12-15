import type { ResourceBag, UnitDef } from '../data/schemas';
import type { GameState, MatchPricing } from '../state/gameState';

/**
 * Цены партии (резолюция владельца 2026-10-18: «я только про основную игру»).
 *
 * Каталог `data/*.json` один на основную игру и Sector Zero, а дорогими корабли, юниты,
 * здания и технологии должны стать только в основной. Поэтому каталог держит базовую
 * цену, а карта основной игры объявляет множители (`MatchMap.pricing`), которые
 * `buildStateFromMap` закрепляет в состоянии при создании партии — как `techRules`.
 * Партия без поля (Sector Zero, старые сохранения) платит цену каталога.
 *
 * Здесь ОДНО правило пересчёта: его читают и ядро (списание, срок, возврат при отмене,
 * обломки), и окна клиента, и бот. Две копии правила разошлись бы молча: окно показало
 * бы одну цену, а ядро списало бы другую.
 */

/** Множитель ресурса в этой партии; нет записи или поле битое ⇒ ×1. */
function factor(table: Record<string, number> | undefined, res: string): number {
  return validFactor(table?.[res]);
}

function validFactor(f: number | undefined): number {
  return f !== undefined && Number.isFinite(f) && f > 0 ? f : 1;
}

/** Цена в этой партии: каждая строка каталога × множитель своего ресурса, вверх до
 *  целого (дробной цены у игрока не бывает). Без цен партии — тот же объект. */
export function matchCost(
  state: Pick<GameState, 'pricing'>,
  cost: ResourceBag,
  category?: 'building' | 'research',
): ResourceBag;
export function matchCost(
  state: Pick<GameState, 'pricing'>,
  cost: ResourceBag | undefined,
  category?: 'building' | 'research',
): ResourceBag | undefined;
export function matchCost(
  state: Pick<GameState, 'pricing'>,
  cost: ResourceBag | undefined,
  category?: 'building' | 'research',
): ResourceBag | undefined {
  const table = state.pricing?.cost;
  const premium =
    category === 'building'
      ? validFactor(state.pricing?.buildingCost)
      : category === 'research'
        ? validFactor(state.pricing?.researchCost)
        : 1;
  if (!cost || (!table && premium === 1)) return cost;
  const out: ResourceBag = {};
  for (const res of Object.keys(cost)) {
    const amount = cost[res] ?? 0;
    out[res] = amount > 0 ? Math.ceil(amount * factor(table, res) * premium) : amount;
  }
  return out;
}

/** Цена исследования узла в этой партии (TT-5.1): `cost` × `researchCost`. Одно правило для
 *  ядра, окна дерева, гида и бота — иначе окно показало бы одну цену, а ядро списало бы другую. */
export function matchResearchCost(state: Pick<GameState, 'pricing'>, cost: ResourceBag): ResourceBag;
export function matchResearchCost(
  state: Pick<GameState, 'pricing'>,
  cost: ResourceBag | undefined,
): ResourceBag | undefined;
export function matchResearchCost(
  state: Pick<GameState, 'pricing'>,
  cost: ResourceBag | undefined,
): ResourceBag | undefined {
  return matchCost(state, cost, 'research');
}

/** Price of one unit before modules and quantity. Ground troops (also when embarked)
 * scale from their rounded match price. Buildable ships apply resource-specific hull
 * premiums before rounding. Matches without the optional premiums keep their prices. */
export function matchUnitCost(state: Pick<GameState, 'pricing'>, unit: UnitDef): ResourceBag;
export function matchUnitCost(
  state: Pick<GameState, 'pricing'>,
  unit: UnitDef | undefined,
): ResourceBag | undefined;
export function matchUnitCost(
  state: Pick<GameState, 'pricing'>,
  unit: UnitDef | undefined,
): ResourceBag | undefined {
  if (!unit) return undefined;
  if (unit.domain === 'ground') {
    const base = matchCost(state, unit.cost);
    const multiplier = validFactor(state.pricing?.groundUnitCost);
    return multiplier === 1 ? base : Object.fromEntries(
      Object.entries(base).map(([res, amount]) => [res, Math.ceil(amount * multiplier)]),
    );
  }
  const premium = state.pricing?.shipCost;
  if (
    !premium ||
    !unit.hullClass ||
    unit.domain !== 'space' ||
    unit.traits.includes('hero') ||
    unit.traits.includes('issued')
  )
    return matchCost(state, unit.cost);
  const out: ResourceBag = {};
  for (const res of Object.keys(unit.cost)) {
    const amount = unit.cost[res] ?? 0;
    out[res] =
      amount > 0
        ? Math.ceil(amount * factor(state.pricing?.cost, res) * factor(premium, res))
        : amount;
  }
  return out;
}

/** Срок постройки или исследования в этой партии, в игровых часах. */
export function matchHours(state: Pick<GameState, 'pricing'>, hours: number): number {
  return hours * validFactor(state.pricing?.hours);
}

/** Building construction, upgrades and repairs; research keeps only `hours`. */
export function matchBuildingHours(state: Pick<GameState, 'pricing'>, hours: number): number {
  return matchHours(state, hours) * validFactor(state.pricing?.buildingHours);
}

/** Unit production and hero mobilization; campaign maps have no extra multiplier. */
export function matchUnitHours(state: Pick<GameState, 'pricing'>, hours: number): number {
  return matchHours(state, hours) * validFactor(state.pricing?.unitHours);
}

/** Стартовый запас места в этой партии: строка × множитель `pricing.start`. */
export function matchStart(pricing: MatchPricing | undefined, bag: ResourceBag): ResourceBag {
  const table = pricing?.start;
  if (!table) return { ...bag };
  const out: ResourceBag = {};
  for (const res of Object.keys(bag)) out[res] = Math.round((bag[res] ?? 0) * factor(table, res));
  return out;
}
