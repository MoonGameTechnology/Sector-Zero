/**
 * Колонка быстрого доступа у правого края ПК и кнопка «к последнему выделенному» телефона
 * (заказ владельца 2026-11-21, макет `/mnt/project-files/quick-dock/` одобрен «Супер»).
 * Проводка — `prototype/src/quickDock.ts`; здесь только что показать и что запомнить.
 *
 * 1. **Колонка ПК всегда на месте.** Кнопки «Авиация» и «Шпионы» видны и с нулём: прежний
 *    чип «◇ Авиация N» в строке статуса прятался без эскадр, и игрок не находил список.
 * 2. **Закреплённых флотов не больше {@link PIN_SLOTS}.** Столько клавиш Alt+1…6; седьмой
 *    флот не закрепляется, пока не открепят один из шести. Слот — место в порядке
 *    закрепления: открепили второй, третий становится вторым.
 * 3. **Закреп держится, пока флот свой и живой.** Погибший или отданный флот уходит из
 *    колонки сам, слоты сдвигаются.
 * 4. **Состояние слота — одно, самое срочное:** бой важнее полёта, полёт важнее стоянки.
 * 5. **Последнее выделенное (телефон) — флот, эскадра, её вылет или шпион.** Мир не
 *    запоминается: к миру и так ведёт тап по нему. Пустое выделение память не стирает —
 *    ради этого кнопка и нужна.
 * 6. **Кнопка возврата видна, только когда ничего не выделено** и запомненное ещё живо:
 *    вернуться к погибшему флоту нельзя, а при выделенном возвращаться некуда.
 */

/** Сколько флотов закрепляется (правило 2). */
export const PIN_SLOTS = 6;

/** Закрепить флот или снять закреп, если он уже есть; полная колонка не растёт (правило 2). */
export function togglePin(pins: readonly string[], id: string): string[] {
  if (pins.includes(id)) return pins.filter((p) => p !== id);
  return pins.length >= PIN_SLOTS ? [...pins] : [...pins, id];
}

/** Закрепы, флоты которых ещё свои и живы (правило 3). */
export function livePins(pins: readonly string[], alive: (id: string) => boolean): string[] {
  return pins.filter(alive);
}

/** То, что слоту нужно знать о флоте. */
export interface PinnedFleetView {
  readonly battleId?: string | null;
  readonly movement?: unknown;
}

export type PinState = 'battle' | 'moving' | 'idle';

/** Правило 4. */
export function pinState(f: PinnedFleetView): PinState {
  if (f.battleId) return 'battle';
  return f.movement ? 'moving' : 'idle';
}

/** Что запоминает телефон (правило 5). */
export type LastPick =
  | { readonly kind: 'fleet'; readonly id: string }
  | { readonly kind: 'squadron'; readonly id: string }
  | { readonly kind: 'strike'; readonly id: string }
  | { readonly kind: 'spy'; readonly id: number };

/** Память после кадра: новое выделение заменяет её, пустое оставляет прежнюю (правило 5). */
export function rememberPick(last: LastPick | null, current: LastPick | null): LastPick | null {
  return current ?? last;
}

/** Видна ли кнопка возврата (правило 6). */
export function returnShown(last: LastPick | null, selectedNow: boolean, alive: (p: LastPick) => boolean): boolean {
  return !!last && !selectedNow && alive(last);
}
