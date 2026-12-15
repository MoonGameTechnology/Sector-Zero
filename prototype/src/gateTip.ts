/**
 * ПАМЯТКА У ПОМЕЧЕННОЙ КНОПКИ (заказ владельца 2026-11-26: «кнопку видно, помеченной, и чтоб
 * вылезала памятка, что за условия блокируют действие») — браузерная половина
 * `decisions/orderGate.ts`.
 *
 * 1. **У кнопки, а не в ленте.** Сообщение ленты (`note`) на телефоне спрятано, пока открыто
 *    окно сведений (решение владельца 2026-11-19), а помеченные кнопки живут именно в нём —
 *    причина не дошла бы. Памятка встаёт у нажатой кнопки поверх всего.
 * 2. **Одна на экране.** Нажатие другой помеченной кнопки заменяет её; повторное нажатие той
 *    же — закрывает.
 * 3. **Гаснет сама** через {@link GATE_TIP_MS} или от касания мимо: это памятка, а не окно.
 *
 * Место — то же решение, что у подсказок терминов (`decisions/anchoredPopover.ts`), вид —
 * их же класс `.termtip`, чтобы подсказки игры выглядели одинаково.
 */
import { anchoredPopover } from '../../decisions/anchoredPopover';
import { esc } from './format';

/** Сколько памятка висит без касаний. */
export const GATE_TIP_MS = 3500;

let tip: HTMLElement | null = null;
let anchorOf: HTMLElement | null = null;
let timer = 0;

/** Закрыть памятку, если она есть. */
export function hideGateTip(): void {
  clearTimeout(timer);
  tip?.remove();
  anchorOf?.removeAttribute('aria-describedby');
  tip = null;
  anchorOf = null;
  document.removeEventListener('pointerdown', onOutside, true);
}

function onOutside(ev: Event): void {
  const target = ev.target as Node | null;
  if (tip?.contains(target) || anchorOf?.contains(target)) return;
  hideGateTip();
}

/** Показать причину `text` у кнопки `anchor` (правило 2: та же кнопка — закрыть). */
export function showGateTip(anchor: HTMLElement, text: string): void {
  if (anchorOf === anchor && tip) return hideGateTip();
  hideGateTip();
  const el = document.createElement('div');
  el.className = 'termtip gate-tip';
  el.id = 'gate-tip';
  el.setAttribute('role', 'tooltip');
  el.innerHTML = `<p>🔒 ${esc(text)}</p>`;
  el.style.visibility = 'hidden';
  document.body.appendChild(el);
  const r = anchor.getBoundingClientRect();
  const at = anchoredPopover(
    { left: r.left, top: r.top, width: r.width, height: r.height },
    { width: el.offsetWidth, height: el.offsetHeight },
    { width: innerWidth, height: innerHeight },
  );
  el.style.left = `${at.left}px`;
  el.style.top = `${at.top}px`;
  el.style.visibility = '';
  anchor.setAttribute('aria-describedby', el.id);
  tip = el;
  anchorOf = anchor;
  timer = window.setTimeout(hideGateTip, GATE_TIP_MS);
  document.addEventListener('pointerdown', onOutside, true);
}
