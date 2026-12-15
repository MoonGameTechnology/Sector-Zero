/**
 * BAL-19 · Список своих планет по нажатию на чип «⊙ Планеты N/M» (владелец, 2026-11-22).
 * Строки и их порядок решает `decisions/controlRoster.ts`; здесь разметка и клики. Панель
 * той же формы, что панель задач забега (`missionPanel.ts`): под чипом на ПК, во всю ширину
 * на телефоне; нажатие на строку закрывает панель и ведёт камеру к планете.
 */
import { t } from '../../localization/runtime';
import { controlTip, type ControlCounterView } from '../../decisions/controlCounter';
import type { ControlRosterRow } from '../../decisions/controlRoster';
import { esc } from './format';

export interface ControlPanelHost {
  root: HTMLElement;
  /** Счётчик чипа этого кадра; `null` — лимит не действует, панель закрывается. */
  view: () => ControlCounterView | null;
  /** Строки списка по лимиту из счётчика. */
  rows: (limit: number) => ControlRosterRow[] | null;
  placeName: (id: string) => string;
  /** Доля выхода планеты за лимитом — для правила в подсказке. */
  uncontrolledOutput: number;
  jump: (planetId: string) => void;
  /** Панель открыта или закрыта — хост перерисует чип (`aria-expanded`). */
  onToggle: () => void;
}

export function controlPanelHtml(
  view: ControlCounterView,
  rows: readonly ControlRosterRow[],
  placeName: (id: string) => string,
  uncontrolledOutput: number,
): string {
  const tip = controlTip(view, uncontrolledOutput);
  return (
    `<div class="mp-head"><b>${esc(t('hud.control.label'))} ${view.planets}/${view.limit}</b>` +
    `<button type="button" class="mp-close btn-x" data-control-close="1" aria-label="${esc(t('hud.close'))}">✕</button></div>` +
    `<p class="mp-hint">${esc(t(tip.key, tip.args))}</p>` +
    rows
      .map((r) => {
        const mark = r.capital ? '♜' : r.controlled ? '⊙' : '⊘';
        const status = r.controlled ? '' : `<span class="mp-state">${esc(t('side.world.uncontrolled'))}</span>`;
        return (
          `<button type="button" class="mp-row${r.controlled ? '' : ' out'}" data-control-go="${esc(r.id)}">` +
          `<i class="mp-mark" aria-hidden="true">${mark}</i><span class="mp-name">${esc(placeName(r.id))}</span>` +
          `<span class="mp-go">${esc(t('hud.missions.show'))}</span>${status}</button>`
        );
      })
      .join('')
  );
}

export interface ControlPanel {
  isOpen: () => boolean;
  toggle: (open?: boolean) => void;
  /** Перерисовка кадра; закрыта — ничего не делает. */
  render: () => void;
}

/** Список пересчитывается не чаще раза в REFRESH_MS: обход лейнов на карте FFA не для кадра. */
const REFRESH_MS = 500;

export function initControlPanel(host: ControlPanelHost): ControlPanel {
  const panel = host.root;
  let open = false;
  let lastHtml = '';
  let lastAt = -Infinity;

  function toggle(next = !open): void {
    open = next;
    panel.hidden = !next;
    host.onToggle();
    lastHtml = '';
    lastAt = -Infinity;
    // Как у панели задач: на широком экране — прямо под чипом, в px под зумом ПК (UIX-2.1).
    const chip = document.querySelector('#devline .dl-control');
    if (next && chip && window.innerWidth > 700) {
      const zoom = panel.currentCSSZoom || 1;
      const r = chip.getBoundingClientRect();
      const width = Math.min(360 * zoom, window.innerWidth - 24);
      panel.style.left = `${Math.max(12, Math.min(r.left, window.innerWidth - width - 12)) / zoom}px`;
      panel.style.right = 'auto';
      panel.style.top = `${(r.bottom + 8) / zoom}px`;
    }
    if (next) render();
  }

  function render(): void {
    if (!open) return;
    const now = performance.now();
    if (now - lastAt < REFRESH_MS) return;
    lastAt = now;
    const view = host.view();
    const rows = view && host.rows(view.limit);
    if (!view || !rows) {
      toggle(false);
      return;
    }
    const html = controlPanelHtml(view, rows, host.placeName, host.uncontrolledOutput);
    if (html === lastHtml) return;
    lastHtml = html;
    panel.innerHTML = html;
  }

  panel.addEventListener('click', (event) => {
    const el = event.target as Element;
    if (el.closest('[data-control-close]')) {
      toggle(false);
      return;
    }
    const go = el.closest<HTMLElement>('[data-control-go]')?.dataset.controlGo;
    if (!go) return;
    // Панель закрывается: иначе она закрыла бы планету, к которой ведёт камера.
    toggle(false);
    host.jump(go);
  });

  return { isOpen: () => open, toggle, render };
}
