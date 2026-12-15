/**
 * ДИЗАЙН-СИСТЕМА ВИТРИН ХАБА — общие блоки «Арсенала» и «Аукциона» (заказ владельца
 * 2026-11-27: «арсенал и аукцион к единому интерфейсу привести»).
 *
 * Оба экрана — витрина предметов аккаунта, и устроены одинаково: шапка с кошельком, строка
 * поиска, одна сетка плиток одного размера, внизу ряд разделов. Разметку этих блоков пишет
 * только этот модуль, вид даёт `prototype/styles/18-arsenal-shelf.css` (классы `ar-*` —
 * исторически арсенальные, теперь общие), поэтому правка шапки или плитки меняет оба экрана
 * сразу и они не разъезжаются.
 *
 * Здесь только разметка: что показать решают экраны и `decisions/`.
 */
export { cardFace, cardTime } from './inventoryCard';
import { t } from '../../localization/runtime';
import { esc, nfmt } from './format';

/** Шапка витрины: подпись хаба над названием и кошелёк справа (уже готовая разметка). */
export function shelfHeadHtml(hubKey: string, titleKey: string, wallet: string): string {
  return (
    `<div class="ar-head"><h2><small>${t(hubKey)}</small>${t(titleKey)}</h2>` +
    `<span class="ar-wallet">${wallet}</span></div>`
  );
}

const LENS =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>';

/** Строка поиска с лупой. `attr` — метка поля для обработчика (`data-ar-search`). */
export function shelfSearchHtml(attr: string, value: string, placeholderKey: string): string {
  const label = esc(t(placeholderKey));
  return (
    `<label class="ar-search">${LENS}` +
    `<input type="search" ${attr} value="${esc(value)}" placeholder="${label}" aria-label="${label}" autocomplete="off"></label>`
  );
}

/** Кнопка ряда разделов: значок, название и, где есть, счёт под ним. */
export interface DockButton {
  /** Метка нажатия целиком: `data-ar-cat="all"`. */
  attr: string;
  icon: string;
  label: string;
  count?: string;
  pressed: boolean;
}

/** Ряд разделов внизу витрины. */
export function shelfDockHtml(buttons: readonly DockButton[], ariaLabel: string): string {
  return (
    `<nav class="ar-cats" aria-label="${esc(ariaLabel)}">` +
    buttons
      .map(
        (b) =>
          `<button type="button" class="ar-cat" ${b.attr} aria-pressed="${b.pressed}">${b.icon}` +
          `<span>${esc(b.label)}${b.count ? `<small>${esc(b.count)}</small>` : ''}</span></button>`,
      )
      .join('') +
    '</nav>'
  );
}

/** Переключатель режима витрины («Купить / Торги / Продать / Мои») — одна строка сегментов. */
export function shelfSegHtml(
  buttons: readonly { attr: string; label: string; pressed: boolean }[],
  ariaLabel: string,
): string {
  return (
    `<div class="ar-seg" role="group" aria-label="${esc(ariaLabel)}">` +
    buttons
      .map(
        (b) =>
          `<button type="button" ${b.attr} aria-pressed="${b.pressed}">${esc(b.label)}</button>`,
      )
      .join('') +
    '</div>'
  );
}

/** Плитка витрины. Рисунок в квадрате, число в углу, имя в две строки, строка под ним. */
export interface ShelfTile {
  /** Тег: `button` — плитка открывает подробности, `div` — плитка с кнопкой внутри. */
  tag?: 'button' | 'div';
  /** Дополнительные классы: редкость `r-unique`, вид `card`. */
  cls?: string;
  /** Метки нажатия и прочие атрибуты целиком. */
  attrs?: string;
  /** Рисунок (готовая разметка). */
  art: string;
  /** Число в углу; не показывается, если не задано или ноль. */
  n?: number;
  /** Бирка в правом углу рисунка (готовая разметка). */
  badge?: string;
  name: string;
  /** Строка под именем (готовая разметка) — цена, редкость, как получить. */
  sub?: string;
  /** Пунктир: предмета нет (нет у игрока, нет в продаже, место свободно). */
  miss?: boolean;
  /** Низ плитки (готовая разметка): кнопка «Снять лот» на полке. */
  foot?: string;
}

export function shelfTileHtml(x: ShelfTile): string {
  const tag = x.tag ?? 'button';
  const type = tag === 'button' ? ' type="button"' : '';
  return (
    `<${tag}${type} class="ar-tile${x.cls ? ` ${x.cls}` : ''}${x.miss ? ' miss' : ''}"${x.attrs ? ` ${x.attrs}` : ''}>` +
    `<span class="ar-art" aria-hidden="true">${x.art}${x.n ? `<b class="ar-n">${nfmt(x.n)}</b>` : ''}${x.badge ?? ''}</span>` +
    `<span class="ar-nm">${x.name}</span>${x.sub ?? ''}${x.foot ?? ''}</${tag}>`
  );
}
