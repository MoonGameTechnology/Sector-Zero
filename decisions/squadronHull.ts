import { airframeDurability } from '../packages/shared-core/src/state/shuttle';
import type { GameData, Squadron } from '../packages/shared-core/src/index';

/**
 * Корпус ПОДБИТОЙ машины эскадры в процентах (SHU-5.3) — или `null`, если урона нет.
 *
 * Ядро держит на эскадре не здоровье каждой машины, а ПУЛ недобитого урона
 * (`Squadron.damage`). Ближе всего к потере наименее прочная машина с учётом
 * оснащения и щита. Процент отвечает на вопрос игрока «сколько ещё выдержит
 * подбитый борт». Целой машине процент не рисуется: «100%» у каждого звена — шум.
 */
export function squadronHullPercent(
  sq: Pick<Squadron, 'units' | 'damage'>,
  data: GameData,
): number | null {
  const damage = sq.damage ?? 0;
  if (damage <= 0) return null;
  let hull = Infinity;
  for (const stack of sq.units) {
    if (stack.count > 0) hull = Math.min(hull, airframeDurability(stack, data));
  }
  if (hull === Infinity) return null;
  const left = 1 - Math.min(damage, hull) / hull;
  // Подбитый — не целый и не сбитый: 99 и 1 — края шкалы, чтобы округление не
  // нарисовало «100%» у подбитого или «0%» у ещё летающего.
  return Math.min(99, Math.max(1, Math.round(left * 100)));
}
