/**
 * Портрет шпиона во вкладке «Шпионаж»: одно из десяти нарисованных лиц
 * (`spyPortraitArt.ts`, заказ владельца 2026-11-17). Лицо выбирается по номеру позывного, так
 * что один шпион везде выглядит одинаково; позывных больше десяти, и на 11-м лица идут по
 * кругу. Сумму рангов в углу и золотую рамку «Мастера на все руки» (SPM-3) кладёт поверх
 * окно (`spyWindow.ts`): это текст, а не рисунок. Скругление кадра — `border-radius` у
 * `.spy-photo` (`styles/12-spies.css`).
 */
import { SPY_FACES } from './spyPortraitArt';

/** Номер лица для позывного `callsign`. */
export const spyFaceIndex = (callsign: number): number =>
  ((Math.floor(callsign) % SPY_FACES.length) + SPY_FACES.length) % SPY_FACES.length;

/**
 * Лица для списка живых шпионов (позывные в порядке `id`): каждому — своё по позывному,
 * а при совпадении с уже взятым — следующее свободное, как правило 3 `spyRoster.ts`
 * выдаёт позывные. Так два живых шпиона не ходят с одним лицом, пока их не больше десяти.
 */
export function spyFaceIndexes(callsigns: readonly number[]): number[] {
  const taken = new Set<number>();
  return callsigns.map((c) => {
    let idx = spyFaceIndex(c);
    for (let i = 0; i < SPY_FACES.length && taken.has(idx); i++) idx = (idx + 1) % SPY_FACES.length;
    taken.add(idx);
    return idx;
  });
}

/** Портрет: лицо `face` (из `spyFaceIndexes`). */
export function spyPortraitSvg(face: number): string {
  return `<svg class="spy-photo" viewBox="0 0 96 96" aria-hidden="true">${SPY_FACES[spyFaceIndex(face)]!()}</svg>`;
}

/** Значок кнопки «Шпионы» на карточке мира: силуэт в шляпе цветом текста. */
export const SPY_GLYPH_SVG =
  `<svg class="spy-glyph" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">` +
  `<ellipse cx="12" cy="8.6" rx="8" ry="1.4"/><path d="M8 8.6c0-3.6 1.8-5 4-5s4 1.4 4 5z"/>` +
  `<ellipse cx="12" cy="12.4" rx="3.4" ry="3.6"/><path d="M4 22c0-5 3.6-7.4 8-7.4s8 2.4 8 7.4z"/></svg>`;
