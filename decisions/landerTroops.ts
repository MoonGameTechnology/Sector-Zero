import { matchUnitCost } from '../packages/shared-core/src/index';
import type { GameData, GameState, UnitDef } from '../packages/shared-core/src/index';

/**
 * Боец десантного челнока (SHU-5.2, резолюция владельца 2026-09-26): челнок с трейтом
 * `lander` строится СРАЗУ с одним наземным юнитом внутри, и в заказе (`unit.build`)
 * этот юнит называется полем `troop`. Ядро требует его у такого челнока и отбивает у
 * любого другого корпуса.
 *
 * Здесь — общие обоим клиентам и боту ответы на «кого можно посадить» и «сколько это
 * стоит». «Можно ли ИМЕННО ЗДЕСЬ» (технология, казармы или завод на этом мире) здесь
 * не решается: это правило ядра, и спрашивается оно у ядра пробой приказа — своя копия
 * разъехалась бы с ним на первой правке.
 */
export const LANDER_TRAIT = 'lander';

export function isLander(def: Pick<UnitDef, 'traits'> | undefined): boolean {
  return def?.traits.includes(LANDER_TRAIT) ?? false;
}

/** Кандидаты в бойцы: наземные юниты, которых вообще можно заказать (без `issued` и
 *  `immobile` — то же, что отбивает ядро), от самого УДАРНОГО. Тай-брейк по id: выбор
 *  по умолчанию и выбор бота не должны зависеть от порядка ключей в данных. */
export function landerTroopCandidates(data: GameData, hull: UnitDef): string[] {
  return Object.entries(data.units)
    .filter(
      ([id, u]) =>
        (!hull.landingPayloads || hull.landingPayloads.includes(id)) &&
        u.domain === 'ground' && !u.traits.includes('issued') && !u.traits.includes('immobile'),
    )
    .sort(
      ([a, ua], [b, ub]) =>
        (ub.stats.attack ?? 0) - (ua.stats.attack ?? 0) || (a < b ? -1 : a > b ? 1 : 0),
    )
    .map(([id]) => id);
}

/** A shortage affects the order's affordability, not which passenger may board. */
export function orderableTroop(code: string | null): boolean {
  return code === null || code === 'E_INSUFFICIENT';
}

/** Цена ОДНОГО челнока с бойцом — челнок плюс боец, как считает ядро (`orderSpec`): каждая
 *  часть по цене партии (`match`), потом сумма. Без `match` — цена каталога. */
export function landerCost(
  data: GameData,
  unit: string,
  troop: string,
  match: Pick<GameState, 'pricing'> = {},
): Record<string, number> {
  const out: Record<string, number> = { ...(matchUnitCost(match, data.units[unit]) ?? {}) };
  for (const [r, n] of Object.entries(matchUnitCost(match, data.units[troop]) ?? {}))
    out[r] = (out[r] ?? 0) + n;
  return out;
}

/** Срок ОДНОГО заказа юнита в часах, как считает ядро (`orderSpec`): у десантного челнока —
 *  дольший из челнока и бойца. Число машин в заказе срок не меняет: партия строится разом. */
export function orderHours(data: GameData, unit: string, troop?: string): number {
  const own = data.units[unit]?.buildTimeHours ?? 0;
  return troop === undefined ? own : Math.max(own, data.units[troop]?.buildTimeHours ?? 0);
}
