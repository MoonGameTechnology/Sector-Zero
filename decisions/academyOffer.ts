/**
 * ONB-26 · Акт академии — при первой встрече его механики в настоящей партии.
 *
 * Вводные ONB-3 (`prototype/src/intros.ts`) уже показываются один раз в миг первой
 * встречи: открыл окно, отдал приказ, мир дал событие. Здесь — какая вводная к какому
 * акту ведёт и когда в ней назвать акт.
 *
 * 1. **Акт называется, только пока он не пройден.** Прошёл «Торговый путь» — вводная рынка
 *    про него молчит.
 * 2. **Без кнопки выхода из партии.** Вводная называет акт и где его найти (Ещё → Обучение):
 *    в живой партии мир идёт дальше, и уход в учебную карту посреди войны дорого стоит.
 * 3. **Встреча — по состоянию мира, не по нажатию.** Бой трёх сторон, свой космический бой,
 *    свой мир за лимитом управления читаются из состояния и событий.
 *
 * Здесь только решения — ни DOM, ни текста.
 */
import type { AcademyAct } from '../packages/protocol/src/training';
import type { GameState } from '../packages/shared-core/src/index';

/** Вводная → акт, который учит её механику цепочкой. */
export const ACT_FOR_INTRO: Readonly<Record<string, AcademyAct>> = {
  spaceBattle: 'space-battle',
  multiSide: 'third-side',
  diplomacy: 'third-side',
  spies: 'spies',
  market: 'trade',
  beyondLimit: 'empire',
};

/** Правило 1: акт, который назвать во вводной `introId`, или `undefined`. */
export function actOffer(introId: string, passed: readonly string[]): AcademyAct | undefined {
  // Own keys only: the ids are plain strings, and `constructor` (a real intro id) would
  // otherwise find `Object.prototype.constructor`.
  if (!Object.hasOwn(ACT_FOR_INTRO, introId)) return undefined;
  const act = ACT_FOR_INTRO[introId]!;
  return passed.includes(act) ? undefined : act;
}

/** Правило 3: игрок воюет в бою, где сторон-держав три и больше. */
export function inMultiSideBattle(s: { battles?: GameState['battles'] }, me: string): boolean {
  return Object.values(s.battles ?? {}).some((b) => {
    const owners = new Set(b.sides.map((side) => side.owner));
    return owners.size >= 3 && owners.has(me);
  });
}

/** Правило 3: в пакете событий начался космический бой, где игрок — одна из сторон. */
export function spaceBattleStarted(
  events: readonly { readonly type: string; readonly payload: unknown }[],
  me: string,
): boolean {
  return events.some((e) => {
    if (e.type !== 'battle.started') return false;
    const p = (e.payload ?? {}) as {
      phase?: string;
      attacker?: string | null;
      defender?: string | null;
    };
    return p.phase === 'orbital' && (p.attacker === me || p.defender === me);
  });
}
