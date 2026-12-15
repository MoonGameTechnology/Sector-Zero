/**
 * Каркас окна «Производство»: шапка с выбором мира, строка запаса и дохода, список линий и каталог открытой линии
 * (заказ владельца 2026-11-09 «сначала линии»). Разметка чистая; что в каталоге, решает
 * `shipyard.ts`, какие разделы у линии — `decisions/productionSections.ts`.
 */
import { displayUnit, esc } from './format';
import { data } from './gameData';
import { holoIcon } from './holographicIcons';
import { t } from '../../localization/runtime';
import { LANE_NAME } from './productionQueueView';
import { LANE_SECTIONS, laneOfSection, type ProductionLane } from '../../decisions/productionSections';
import type { YardDraft, YardTab } from './shipyard';

/** Подвкладки каталога линии; какие из них у какой линии — `LANE_SECTIONS`. */
export const YARD_TABS: [YardTab, string][] = [
  ['buildings', 'production.buildings'],
  ['ships', 'yard.tab.ships'],
  // ROS-SUP-1: корабли не для линии боя — своя вкладка; признак в данных (`support`).
  ['support', 'yard.tab.support'],
  ['squads', 'yard.tab.squads'],
  ['missiles', 'tech.branch.missile'],
  ['infantry', 'yard.tab.infantry'],
  ['vehicles', 'yard.tab.vehicles'],
];
const YARD_TAB_LABEL = Object.fromEntries(YARD_TABS) as Record<YardTab, string>;

export function catalogTabs(lane: ProductionLane, tab: YardTab): string {
  const sections = LANE_SECTIONS[lane];
  if (sections.length < 2) return '';
  return `<div class="cn-tabs pw-subtabs">${sections.map(k =>
    `<button class="cn-tab${tab === k ? ' on' : ''}" data-ctab="${k}" aria-pressed="${tab === k}">${t(YARD_TAB_LABEL[k])}</button>`
  ).join('')}</div>`;
}

/** Что окно показывает вокруг каталога: открытая линия (`null` — только список линий),
 *  очередь этой линии, строка мира с доходом и приказы мира под списком линий. */
export interface ProductionFrame {
  lane?: ProductionLane | null;
  strip?: string;
  context?: string;
  /** Выбор мира — в шапке, рядом с названием окна. */
  world?: string;
  orders?: string;
}

/** The window chrome: title and close, the world row, the lane list and, once a lane is
 *  picked, its catalog with the lane's sections, its queue, the pane and, under it, the order
 *  bar — outside the scrolling body, so it never leaves the screen. */
export function yardBoxHtml(
  tab: YardTab,
  body: string,
  order = '',
  again = '',
  queue = '',
  templates = '',
  frame: ProductionFrame = {},
): string {
  const lane = frame.lane === undefined ? laneOfSection(tab) : frame.lane;
  const sub = lane ? catalogTabs(lane, tab) : '';
  // ← на телефоне (каталог закрывает список линий), ✕ на ПК (список стоит рядом).
  const back = (cls: string, key: string, mark: string): string =>
    `<button class="${cls}" data-pw-back aria-label="${t(key)}">${mark}</button>`;
  const catalog = lane
    ? `<section class="pw-catalog" data-lane="${lane}"><div class="pw-cat-head">${back('btn-quiet pw-lane-back', 'production.lane.back', '←')}<b>${t(LANE_NAME[lane])}</b>${sub}${back('btn-x pw-cat-close', 'production.lane.hide', '✕')}</div>` +
      `<div class="pw-lane-strip">${frame.strip ?? ''}</div><div id="constructorbody"><div class="pw-content">${body}</div></div></section>`
    : '';
  return (
    `<div class="cnbox${lane ? ' pw-cat-open' : ''}"><div class="cn-head"><b>${holoIcon('hammer')}${t('yard.title')}</b>${frame.world ?? ''}${again}<button class="cn-close btn-x">✕</button></div>` +
    (frame.context ?? '') +
    templates +
    `<div class="pw-work"><div class="pw-lane-pane"><nav id="cn-queue" class="pw-lane-list">${queue}</nav>${frame.orders ?? ''}</div>${catalog}</div>${order}</div>`
  );
}

/** Последний отправленный заказ окна: вкладка и черновик, каким он ушёл в ядро. */
export interface LastOrder {
  tab: YardTab;
  draft: YardDraft;
}

/**
 * Кнопка «Как в прошлый раз» в шапке окна (UIX-7.3): собирает последний заказ заново —
 * вкладку, корпус, модули, число и мир. Пока окно и так стоит на этом заказе, кнопки нет:
 * повторить его можно самой «Построить».
 */
export function repeatOrderHtml(last: LastOrder | null, tab: YardTab, draft: YardDraft): string {
  if (!last) return '';
  const d = last.draft;
  const same =
    last.tab === tab &&
    d.hull === draft.hull &&
    d.count === draft.count &&
    d.planet === draft.planet &&
    d.troop === draft.troop &&
    d.modules.length === draft.modules.length &&
    d.modules.every((id, i) => id === draft.modules[i]);
  if (same) return '';
  const what = `${esc(displayUnit(d.hull))} ×${d.count}`;
  const label = `${t('yard.again')}: ${what}`;
  return (
    `<button class="cn-again btn-quiet" data-cnagain${data.units[d.hull]?.warhead ? ' data-direct-order' : ''} aria-label="${label}" title="${label}">` +
    `<span aria-hidden="true">↻</span> <span class="cn-ag-k">${t('yard.again')}:</span> ${what}</button>`
  );
}
