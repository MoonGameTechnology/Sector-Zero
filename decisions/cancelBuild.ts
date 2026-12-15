/**
 * Что сказать игроку перед отменой идущего заказа на конвейере (PRD-CANCEL).
 *
 * Крестик отменяет заказ, а не ставит на паузу. Ядро возвращает НЕДОСТРОЕННУЮ долю цены
 * линейно (`construction.cancel` с `discard`), а готовая доля пропадает. Предупреждение
 * называет оба числа, потому что это ровно то, что игрок теряет.
 *
 * Правила:
 *  · возврат — цена × (1 − готовность), по каждому ресурсу; в подписи округлён ВНИЗ:
 *    ядро вернёт не меньше показанного, а обещать больше нельзя;
 *  · готовность зажата в 0..1 — снимок из прошлого не даёт ни отрицательного возврата,
 *    ни возврата больше цены;
 *  · сборку ядра крепости ядро паркует и с `discard` (её уровень уже сдвинут стартом),
 *    поэтому для неё предупреждение говорит про паузу, а не про отмену.
 */

export interface CancelQuote {
  /** true — заказ встанет на паузу (сборка ядра крепости), false — отменится насовсем. */
  pause: boolean;
  /** Готовая часть заказа, целые проценты. */
  donePct: number;
  /** Что вернётся, по ресурсам, округлено вниз; нулевые ресурсы опущены. */
  refund: Record<string, number>;
}

export function cancelQuote(
  cost: Readonly<Record<string, number>>,
  progress: number,
  pause = false,
): CancelQuote {
  const done = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 1;
  const refund: Record<string, number> = {};
  for (const [res, amount] of Object.entries(cost)) {
    const back = Math.floor(amount * (1 - done));
    if (back > 0) refund[res] = back;
  }
  return { pause, donePct: Math.floor(done * 100), refund };
}
