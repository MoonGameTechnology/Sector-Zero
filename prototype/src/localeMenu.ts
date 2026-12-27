/**
 * Кнопка языка со списком (заказ владельца 2026-09-25). Что показать и когда менять язык —
 * `decisions/localeMenu.ts`; здесь только DOM: кнопка раскрывает список под собой,
 * закрывает его тап мимо, Escape и сам выбор.
 */
import { localeChanges, localeOptions } from '../../decisions/localeMenu';
import type { LocaleId } from '../../localization/index';
import { LOCALE_LABEL } from '../../localization/index';
import { t } from '../../localization/runtime';

export interface LocaleMenuHost {
  current: () => LocaleId;
  /** Сменить язык: сохранить выбор и перезагрузить страницу. */
  pick: (id: LocaleId) => void;
}

let open: { list: HTMLElement; button: HTMLElement } | null = null;

function close(): void {
  if (!open) return;
  open.list.remove();
  open.button.setAttribute('aria-expanded', 'false');
  open = null;
}

function placeList(list: HTMLElement, button: HTMLElement): void {
  // Кнопка измерена в экранных px, список — с учётом зума интерфейса.
  const r = button.getBoundingClientRect();
  const zoom = list.currentCSSZoom || 1;
  const top = Math.min(r.bottom + 6, Math.max(0, window.innerHeight - 80));
  list.style.top = `${Math.round(top / zoom)}px`;
  list.style.maxHeight = `${Math.floor((window.innerHeight - top - 8) / zoom)}px`;
  list.style.right = `${Math.round(Math.max(8, window.innerWidth - r.right) / zoom)}px`;
  list.style.minWidth = `${Math.round(r.width / zoom)}px`;
}
window.addEventListener('resize', () => {
  if (open) placeList(open.list, open.button);
});

document.addEventListener('pointerdown', (e) => {
  if (!open) return;
  const target = e.target as Node;
  if (!open.list.contains(target) && !open.button.contains(target)) close();
});
// Escape, browser Back and Android Back must all dismiss exactly one layer.
export const localeMenuOpen = (): boolean => open !== null;
export function dismissLocaleMenu(): void {
  const button = open?.button;
  close();
  button?.focus({ preventScroll: true });
}

/** Подключить кнопку: подпись — текущий язык, клик раскрывает список. */
export function mountLocaleMenu(button: HTMLElement, host: LocaleMenuHost): void {
  button.innerHTML = `<span class="lm-globe" aria-hidden="true">🌐</span><span class="lm-cur">${LOCALE_LABEL[host.current()]}</span><span class="lm-car" aria-hidden="true">▾</span>`;
  // Имя кнопки для экранного диктора и голосового управления содержит видимую подпись
  // («Язык: Русский», WCAG 2.5.3): раньше статичная разметка давала одно «Язык», а видно
  // было «Русский» (плейтест 2026-10-09, PT-06).
  button.setAttribute('aria-label', t('locale.pick.aria', { lang: LOCALE_LABEL[host.current()] }));
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    if (open?.button === button) return close();
    close();
    const list = document.createElement('div');
    list.className = 'locmenu';
    list.setAttribute('role', 'listbox');
    for (const option of localeOptions(host.current())) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'lm-item' + (option.current ? ' on' : '');
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(option.current));
      item.dataset.locale = option.id;
      item.innerHTML = `<span class="lm-tick" aria-hidden="true">${option.current ? '✓' : ''}</span>${option.label}`;
      item.addEventListener('click', () => {
        close();
        if (localeChanges(host.current(), option.id)) host.pick(option.id);
      });
      list.append(item);
    }
    document.body.append(list);
    placeList(list, button);
    button.setAttribute('aria-expanded', 'true');
    open = { list, button };
    list.querySelector<HTMLElement>('.lm-item.on')?.focus();
  });
}
