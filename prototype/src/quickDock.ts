/**
 * КОЛОНКА БЫСТРОГО ДОСТУПА (ПК) И ВОЗВРАТ К ВЫДЕЛЕНИЮ (телефон) — заказ владельца 2026-11-21,
 * макет `/mnt/project-files/quick-dock/` одобрен. Что показать и что запомнить —
 * `decisions/quickDock.ts`; здесь разметка и проводка.
 *
 * ПК: узкая колонка у правого края посередине высоты, в стиле левой колонки инструментов.
 * Сверху «Авиация» (число эскадр, клавиша A) — открывает список «◇ Авиация» рядом с
 * колонкой; «Шпионы» (число свободных, клавиша S) — короткий список с кнопкой задания и
 * переходом в полное окно. Ниже за значком 📌 — закреплённые флоты (Alt+1…6): номер слота,
 * полоса корпуса, красная рамка в бою, янтарная точка в полёте; щелчок выделяет флот и
 * ведёт к нему камеру. Закрепляет кнопка 📌 в шапке окна флота (`pinButtonHtml`), пустой
 * «+» под слотами закрепляет выделенный флот. Под курсором колонка раскрывается подписями,
 * как левая.
 *
 * Телефон: пока ничего не выделено, у правого края над «◇ N» стоит кнопка «↩ имя» —
 * последний выделенный флот, эскадра, её вылет или шпион. Тап возвращает выделение.
 */
import type { Fleet, GameState } from '../../packages/shared-core/src/index';
import { hullFraction } from '../../packages/shared-core/src/index';
import { t } from '../../localization/runtime';
import {
  PIN_SLOTS,
  livePins,
  pinState,
  rememberPick,
  returnShown,
  togglePin,
  type LastPick,
} from '../../decisions/quickDock';
import { aviationCount, aviationOpen, closeAviation, renderAviation, toggleAviation } from './aviationPanel';
import { fleetPos, strikeWorldPos } from './fleetGeometry';
import { fleetCallsign } from './fleetName';
import { esc } from './format';
import { data } from './game';
import { holoIcon } from './holographicIcons';
import { pickSquadron, pickStrike, selFleet, selSquadron, selStrike } from './interaction';
import { fleetNode } from './mapFog';
import { worldName } from './planetName';
import { squadronCallsignOf } from './squadronPanel';
import { openSpyDossier, openSpyFor, openSpyWindow, spyQuick, spyWindow } from './spyWindow';

/** Что колонке нужно от игры. */
export interface QuickDockHost {
  world(): GameState;
  me(): string;
  mobile(): boolean;
  inMatch(): boolean;
  /** Выделено ли что-нибудь на карте (флот, эскадра, вылет, мир). */
  selected(): boolean;
  /** Выделить флоты (`setFleetSelection`). */
  fleets(ids: string[]): void;
  /** Подвести камеру к точке и перерисовать панель после смены выделения. */
  go(at: { x: number; y: number } | null): void;
}

/** Силуэт эскадры и флота — тем же штрихом, что значки Phosphor колонки инструментов. */
const PLANE =
  '<svg viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="16" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M128 24 148 96 224 152v20l-76-20-8 48 28 20v12l-40-10-40 10v-12l28-20-8-48-76 20v-20l76-56Z"/></svg>';
const SHIP =
  '<svg viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="16" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M36 64 224 128 36 192 84 128Z"/></svg>';

let host: QuickDockHost;
let dock: HTMLElement;
let spies: HTMLElement;
let back: HTMLButtonElement;
let pins: string[] = [];
let spiesOpen = false;
let last: LastPick | null = null;
let wasInMatch = false;
let lastDock = '';
let lastSpies = '';
let lastBack = '';

const myFleet = (id: string): Fleet | undefined => {
  const f = host.world().fleets[id];
  return f && f.owner === host.me() && f.units.some((u) => u.count > 0) ? f : undefined;
};

// --- закрепы -------------------------------------------------------------------------------

/** Закреплён ли флот — для кнопки 📌 окна флота. */
export function isPinned(id: string): boolean {
  return pins.includes(id);
}

/** Кнопка 📌 в шапке окна флота (ПК). Нажатие ловит колонка (`data-qd-pin`). */
export function pinButtonHtml(id: string): string {
  const on = isPinned(id);
  const full = !on && pins.length >= PIN_SLOTS;
  const label = t(on ? 'quick.pin.off' : full ? 'quick.pin.full' : 'quick.pin.on', { n: PIN_SLOTS });
  return (
    `<button type="button" class="qd-pinbtn${on ? ' on' : ''}" data-qd-pin="${esc(id)}"` +
    `${full ? ' disabled' : ''} title="${esc(label)}" aria-label="${esc(label)}" aria-pressed="${on}">` +
    `${holoIcon('push-pin')}</button>`
  );
}

function togglePinOf(id: string): void {
  if (!myFleet(id)) return;
  pins = togglePin(pins, id);
}

/** Alt+1…6 (`pcHotkeys.ts`): выделить закреплённый флот слота и показать его. */
export function pickPinned(slot: number): void {
  const id = pins[slot];
  if (!id || !myFleet(id)) return;
  host.fleets([id]);
  host.go(fleetPos(myFleet(id)!));
}

// --- разметка -----------------------------------------------------------------------------

function fleetSub(f: Fleet, s: GameState): string {
  const state = pinState(f);
  const ships = f.units.reduce((n, u) => n + u.count, 0);
  const where =
    state === 'moving' && f.movement
      ? t('quick.pin.moving', { at: worldName(s, f.movement.destination ?? f.movement.to) })
      : state === 'battle'
        ? t('quick.pin.battle')
        : (() => {
            const node = fleetNode(f);
            return node ? worldName(s, node) : '';
          })();
  return [where, t('quick.pin.ships', { n: ships })].filter(Boolean).join(' · ');
}

function slotHtml(id: string, slot: number, s: GameState): string {
  const f = myFleet(id)!;
  const state = pinState(f);
  const hp = Math.round(hullFraction(f, data) * 100);
  return (
    `<button type="button" class="qd-fleet qd-${state}" data-qd-fleet="${esc(id)}" data-kbd="Alt+${slot + 1}" aria-label="${esc(fleetCallsign(id))}">` +
    `${SHIP}<b class="qd-num">${slot + 1}</b>` +
    `<span class="qd-lbl">${esc(fleetCallsign(id))}<small>${esc(fleetSub(f, s))}</small></span>` +
    `<i class="qd-hp"><i style="width:${hp}%"></i></i></button>`
  );
}

/** Разметка колонки. */
// Подпись кнопки (`.qd-lbl`) видна только в раскрытой колонке, поэтому имя для диктора —
// в aria-label (аудит 2026-12-09, находка 12: axe отмечал кнопки без имени как критичные).
export function dockHtml(s: GameState): string {
  const avia = aviationCount();
  const spy = spyQuick.shown() ? spyQuick.count() : null;
  let h =
    `<button type="button" id="qd-avia" class="${aviationOpen() ? 'on' : ''}" aria-expanded="${aviationOpen()}" data-kbd="A" aria-label="${esc(t('avia.title'))}">` +
    `${PLANE}<span class="qd-lbl">${esc(t('avia.title'))}<small>${esc(t('quick.avia.sub', { n: avia }))}</small></span>` +
    `${avia > 0 ? `<b class="qd-badge">${avia}</b>` : ''}</button>`;
  if (spy)
    h +=
      `<button type="button" id="qd-spy" class="${spiesOpen ? 'on' : ''}" aria-expanded="${spiesOpen}" data-kbd="S" aria-label="${esc(t('spy.win.title'))}">` +
      `${holoIcon('detective')}<span class="qd-lbl">${esc(t('spy.win.title'))}` +
      `<small>${esc(t('spy.win.free', { n: spy.free, m: spy.total }))}</small></span>` +
      `${spy.free > 0 ? `<b class="qd-badge qd-amber">${spy.free}</b>` : ''}</button>`;
  h += `<div class="qd-sep">${holoIcon('push-pin')}</div>`;
  h += pins.map((id, i) => slotHtml(id, i, s)).join('');
  if (pins.length < PIN_SLOTS) {
    const can = !!selFleet && !!myFleet(selFleet) && !isPinned(selFleet);
    h +=
      `<button type="button" class="qd-add" data-qd-add="1"${can ? '' : ' aria-disabled="true"'} aria-label="${esc(t('quick.pin.add'))}">` +
      `<span class="qd-plus">+</span><span class="qd-lbl">${esc(t('quick.pin.add'))}` +
      `<small>${esc(t(can ? 'quick.pin.add-sel' : 'quick.pin.add-hint'))}</small></span></button>`;
  }
  return h;
}

function spiesHtml(): string {
  const { free, total } = spyQuick.count();
  return (
    `<header class="av-head"><b>${esc(t('spy.win.title'))} · ${esc(t('spy.win.free', { n: free, m: total }))}</b>` +
    `<button type="button" class="btn-x" data-qd-spies-close="1" aria-label="${esc(t('card.close'))}">✕</button></header>` +
    `<div class="qd-spyrows">${spyQuick.rowsHtml()}</div>` +
    `<button type="button" class="qd-all" data-qd-spies-all="1">${esc(t('quick.spies.all'))}</button>`
  );
}

// --- открытие списков ---------------------------------------------------------------------

export function quickSpiesOpen(): boolean {
  return spiesOpen;
}

export function closeQuickSpies(): void {
  spiesOpen = false;
  spies.classList.remove('show');
}

function toggleSpies(): void {
  spiesOpen = !spiesOpen;
  if (spiesOpen && aviationOpen()) closeAviation();
  lastSpies = '';
  spies.classList.toggle('show', spiesOpen);
}

function toggleAvia(): void {
  if (!aviationOpen() && spiesOpen) closeQuickSpies();
  toggleAviation();
}

/** Сколько места справа занимают колонка и открытый рядом список — окно выделения туда не встаёт. */
export function quickDockInset(): number {
  if (!dock || dock.hidden) return 0;
  const side = aviationOpen()
    ? document.getElementById('aviapanel')?.getBoundingClientRect().left
    : spiesOpen
      ? spies.getBoundingClientRect().left
      : dock.getBoundingClientRect().left;
  return side ? Math.max(0, window.innerWidth - side) + 12 : 0;
}

// --- телефон: возврат к последнему выделенному --------------------------------------------

/** Тап по своему шпиону на карте — тоже выделение, его стоит помнить (`mapTapSelect.ts`). */
export function noteSpyPick(id: number): void {
  last = { kind: 'spy', id };
}

function currentPick(): LastPick | null {
  if (selStrike) return { kind: 'strike', id: selStrike };
  if (selSquadron) return { kind: 'squadron', id: selSquadron };
  if (selFleet && myFleet(selFleet)) return { kind: 'fleet', id: selFleet };
  return null;
}

function squadronAlive(id: string, s: GameState): boolean {
  return (
    Object.values(s.planets).some((p) => (p.hangar ?? []).some((q) => q.id === id)) ||
    Object.values(s.fleets).some((f) => (f.hangar ?? []).some((q) => q.id === id))
  );
}

function pickAlive(p: LastPick): boolean {
  const s = host.world();
  if (p.kind === 'fleet') return !!myFleet(p.id);
  if (p.kind === 'strike') return (s.strikes ?? []).some((st) => st.id === p.id && st.owner === host.me());
  if (p.kind === 'squadron') return squadronAlive(p.id, s);
  return spyQuick.shown() && spyQuick.has(p.id);
}

function pickName(p: LastPick): string {
  if (p.kind === 'fleet') return fleetCallsign(p.id);
  if (p.kind === 'spy') return `🕵 ${spyQuick.name(p.id)}`;
  const sq = p.kind === 'strike' ? (host.world().strikes ?? []).find((st) => st.id === p.id)?.squadronId : p.id;
  return sq ? `◇ ${squadronCallsignOf(sq)}` : '';
}

function goBack(): void {
  const p = last;
  if (!p || !pickAlive(p)) return;
  if (p.kind === 'spy') return openSpyFor(p.id);
  if (p.kind === 'fleet') {
    host.fleets([p.id]);
    return host.go(fleetPos(myFleet(p.id)!));
  }
  if (p.kind === 'strike') {
    pickStrike(p.id);
    return host.go(strikeWorldPos(p.id));
  }
  pickSquadron(p.id);
  const s = host.world();
  const at =
    Object.values(s.planets).find((w) => (w.hangar ?? []).some((q) => q.id === p.id))?.position ??
    (() => {
      const f = Object.values(s.fleets).find((x) => (x.hangar ?? []).some((q) => q.id === p.id));
      return f ? fleetPos(f) : null;
    })();
  host.go(at);
}

// --- кадр ---------------------------------------------------------------------------------

/** Кадр: колонка ПК, короткий список шпионов и кнопка возврата телефона; затем список авиации. */
export function renderQuickDock(): void {
  const match = host.inMatch();
  if (!match && wasInMatch) {
    // Партия кончилась: закрепы и память — её, в следующей партии те же id — чужие флоты.
    pins = [];
    last = null;
    closeQuickSpies();
  }
  wasInMatch = match;
  const pc = match && !host.mobile();
  if (dock.hidden === pc) dock.hidden = !pc;
  if (pc) {
    const s = host.world();
    pins = livePins(pins, (id) => !!myFleet(id));
    const html = dockHtml(s);
    if (html !== lastDock) dock.innerHTML = lastDock = html;
    if (spiesOpen && !spyQuick.shown()) closeQuickSpies();
    if (spiesOpen) {
      const sh = spiesHtml();
      if (sh !== lastSpies) spies.innerHTML = lastSpies = sh;
      spyQuick.patch(spies);
    }
  } else if (spiesOpen) closeQuickSpies();

  const phone = match && host.mobile();
  if (phone) last = rememberPick(last, currentPick());
  const show =
    phone && !aviationOpen() && !spyWindow.live() && returnShown(last, host.selected(), pickAlive);
  if (back.hidden === show) back.hidden = !show;
  if (show) {
    const label = `↩ ${pickName(last!)}`;
    if (label !== lastBack) {
      back.textContent = lastBack = label;
      back.setAttribute('aria-label', t('quick.back.label', { name: pickName(last!) }));
    }
  }
  renderAviation();
}

/** Подключить колонку к игре. Зовётся из `main.ts` один раз. */
export function initQuickDock(h: QuickDockHost): void {
  host = h;
  dock = document.getElementById('qdock')!;
  spies = document.getElementById('qd-spies')!;
  back = document.getElementById('pick-back') as HTMLButtonElement;
  dock.setAttribute('aria-label', t('quick.dock.label'));
  dock.addEventListener('click', (ev) => {
    const el = ev.target as Element;
    if (el.closest('#qd-avia')) return toggleAvia();
    if (el.closest('#qd-spy')) return toggleSpies();
    const id = el.closest<HTMLElement>('[data-qd-fleet]')?.dataset.qdFleet;
    if (id) return pickPinned(pins.indexOf(id));
    if (el.closest('[data-qd-add]') && selFleet && myFleet(selFleet)) {
      if (!isPinned(selFleet)) togglePinOf(selFleet);
      h.go(null);
    }
  });
  spies.addEventListener('click', (ev) => {
    const el = ev.target as Element;
    if (el.closest('[data-qd-spies-close]')) return closeQuickSpies();
    const info = el.closest<HTMLElement>('[data-spy-info]')?.dataset.spyInfo;
    if (info) {
      closeQuickSpies();
      return openSpyDossier(Number(info));
    }
    const assign = el.closest<HTMLElement>('[data-spy-assign]')?.dataset.spyAssign;
    if (assign) {
      closeQuickSpies();
      return openSpyFor(Number(assign));
    }
    if (el.closest('[data-spy-cancel],[data-qd-spies-all]')) {
      closeQuickSpies();
      openSpyWindow();
    }
  });
  // 📌 в шапке окна флота: окно перерисует кнопку само, когда изменится её разметка.
  document.addEventListener('click', (ev) => {
    const id = (ev.target as Element).closest<HTMLElement>('[data-qd-pin]')?.dataset.qdPin;
    if (!id) return;
    togglePinOf(id);
    h.go(null);
  });
  back.addEventListener('click', goBack);
}
