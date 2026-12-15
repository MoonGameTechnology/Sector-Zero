/** Local window geometry. Never reads selection, camera or simulation state. */
import { t } from '../../localization/runtime';
import { windowInsets, type HoloPoint, type HoloRect, type WindowInsets } from './holographicLayout';

const WINDOWS = [
  ['holo-selection-window', '', '.phead,.holo-command-head,.chlabel'],
  ['tech', '.twbox', '.lw-head'],
  ['steward', '.twbox', '.lw-head'],
  ['scipick', '.twbox', '.lw-head'],
  ['logwin', '.lwbox', '.lw-head'],
  ['market', '.mkbox', '.lw-head'],
  ['constructor', '.cnbox', '.cn-head'],
  ['heroes', '.hwbox', '.cn-head'],
  ['diplo', '.dpbox', '.dp-head'],
  // Сведения по партии, как Дипломатия (аудит ПК 2026-11-24): плавают у правого края.
  ['spywin', '.spbox', '.dp-head'],
  ['coalwin', '.dpbox', '.dp-head'],
  ['playercard', '.pcbox', '.pc-head'],
  ['settings', '.setbox', '.pc-head'],
  ['codex', '.cxbox', '.cx-head'],
  ['codexhub', '.chbox', '.ch-head'],
  ['rescard', '.rc-box', '.rc-head'],
  ['recap', '.rcbox', '.rc-head'],
  ['splitdlg', '.sbox', '.shead'],
  ['warprompt', '.wpbox', '.wp-head'],
  ['corp', '.corpbox', '.corphd'],
  ['emblempick', '.ep-box', '.ep-head'],
  ['pingpanel', '', '.lw-head'],
  ['pingmenu', '.pm-box', '.pm-head'],
] as const;

/** Окна, которые открываются по центру экрана, а не там, где стояли в прошлый раз (заказ
 *  владельца 2026-11-12: «Построить» открывает «Производство» в центре). Перетащенное
 *  игроком окно стоит, где его поставили, пока открыто. */
const CENTERED: ReadonlySet<string> = new Set(['constructor', 'heroes']);

/** Центр экрана под хромом HUD: по горизонтали — середина, по вертикали — середина места
 *  ниже `top`. Не влезает — прижимается так же, как любое окно ({@link fitWindowPosition}). */
export function centeredWindowPosition(
  size: { width: number; height: number }, viewport: { width: number; height: number },
  insets: number | Partial<WindowInsets> = 12,
): HoloPoint {
  const { top } = windowInsets(insets);
  return fitWindowPosition(
    { x: (viewport.width - size.width) / 2, y: top + (viewport.height - top - size.height) / 2 },
    size, viewport, insets,
  );
}

/** Keep the complete window reachable; oversized content scrolls inside its frame.
 *  `top` is where the HUD chrome ends (resources, tabs, objectives): a window whose title
 *  slid under it could be neither dragged back nor used — owner's report 2026-09-25, the
 *  order window hid under the resource bar. A window taller than the room below the
 *  chrome stays at `top` and scrolls, instead of being pushed up under it. The other
 *  insets keep it off the tool column, the pinned-fleet row and the bottom bar
 *  ({@link WindowInsets}); a window wider than the room keeps its left edge in it. */
export function fitWindowPosition(
  p: HoloPoint, size: { width: number; height: number }, viewport: { width: number; height: number },
  insets: number | Partial<WindowInsets> = 12,
): HoloPoint {
  const { top, left, right, bottom } = windowInsets(insets);
  const clamp = (n: number, min: number, max: number): number => Math.max(min, Math.min(n, Math.max(min, max)));
  return {
    x: clamp(p.x, left, viewport.width - size.width - right),
    y: clamp(p.y, top, viewport.height - size.height - bottom),
  };
}

/**
 * Где встать окну под CSS-зумом (масштаб ПК, UIX-2.1). Точку и высоту экрана считают в
 * экранных px (`getBoundingClientRect`, курсор), а `left`, `top` и место под окном
 * (`--holo-window-room`) окно меряет в своих, растянутых зумом: без деления окно при зуме
 * 1,25 вставало бы на четверть дальше от угла, чем его поставили, и уезжало за край.
 */
export function zoomedPlacement(
  p: HoloPoint, viewportHeight: number, zoom: number, bottom = 12,
): { left: number; top: number; room: number } {
  const z = zoom > 0 ? zoom : 1;
  return {
    left: Math.round(p.x / z),
    top: Math.round(p.y / z),
    room: Math.max(80, (viewportHeight - p.y - bottom) / z),
  };
}

/**
 * Лежит ли точка в полосе у края окна: внутри окна и не дальше `band` от его рамки.
 * Край — вторая ручка окна после заголовка (заказ владельца 2026-09-27: «чтоб перетаскивать
 * можно было за любой край»): широкое окно флота закрывает пол-экрана, и тянуться к его
 * шапке через всё окно неудобно.
 */
export function onWindowEdge(p: HoloPoint, box: HoloRect, band: number): boolean {
  const left = p.x - box.x;
  const top = p.y - box.y;
  const right = box.x + box.width - p.x;
  const bottom = box.y + box.height - p.y;
  if (left < 0 || top < 0 || right < 0 || bottom < 0) return false;
  return Math.min(left, top, right, bottom) <= band;
}

/** Ширина полосы края: пальцу нужна шире, чем курсору. */
const edgeBand = (pointerType: string): number => (pointerType === 'mouse' ? 8 : 16);

/** Что нажимается само: за такие элементы окно не тянут ни за заголовок, ни за край. */
const INTERACTIVE = 'button,input,label,select,textarea,a,[contenteditable],[data-act],[data-stat],[role="button"]';

/**
 * Пришлось ли нажатие на полосу прокрутки внутри окна. Колонка у края окна прокручивается,
 * и её полоса лежит ровно в полосе края: без этой проверки прокрутка превращалась бы в
 * перетаскивание окна.
 */
function onScrollbar(target: Element, root: Element, x: number, y: number): boolean {
  for (let el: Element | null = target; el && el !== root.parentElement; el = el.parentElement) {
    if (!(el instanceof HTMLElement)) continue;
    const r = el.getBoundingClientRect();
    if (el.scrollHeight > el.clientHeight && el.clientWidth > 0 && x >= r.left + el.clientLeft + el.clientWidth)
      return true;
    if (el.scrollWidth > el.clientWidth && el.clientHeight > 0 && y >= r.top + el.clientTop + el.clientHeight)
      return true;
    if (el === root) break;
  }
  return false;
}

interface WindowEntry {
  id: string;
  root: HTMLElement;
  box: string;
  handles: string;
  node: HTMLElement | null;
  point?: HoloPoint;
  size?: { width: number; height: number };
  visible: boolean;
  dirty: boolean;
  userPlaced?: boolean;
  /** Окно сменило раскладку (`refit`): на следующем `sync` его возвращают в экран. */
  refit?: boolean;
}

export function initFloatingWindows() {
  // Chat already owns its move/resize/pin gestures and persisted geometry.
  const entries: WindowEntry[] = WINDOWS.flatMap(([id, box, handles]) => {
    const root = document.getElementById(id);
    return root ? [{ id, root, box, handles, node: null, visible: false, dirty: true }] : [];
  });
  const previous = new WeakMap<HTMLElement, { left: string; top: string; leftPriority: string; topPriority: string }>();
  let enabled = false;
  let viewport = { width: 1280, height: 720 };
  let viewZoom = 1;
  let insets: WindowInsets = windowInsets();
  let drag: { entry: WindowEntry; id: number; start: HoloPoint; origin: HoloPoint } | null = null;
  let releasedRoot: HTMLElement | null = null;
  const observer = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver((changes) => {
        for (const change of changes) {
          const entry = entries.find((x) => x.node === change.target);
          if (entry) entry.dirty = true;
        }
      }) : null;
  const restore = (entry: WindowEntry): void => {
    const node = entry.node;
    if (!node) return;
    observer?.unobserve(node);
    node.classList.remove('holo-floating-window', 'holo-edge-hover');
    node.style.removeProperty('--holo-window-room');
    delete node.dataset.holoWindow;
    const old = previous.get(node);
    if (old) {
      for (const key of ['left', 'top'] as const) {
        if (old[key]) node.style.setProperty(key, old[key], old[`${key}Priority`]);
        else node.style.removeProperty(key);
      }
    }
    for (const h of node.querySelectorAll<HTMLElement>('.holo-drag-handle')) {
      h.classList.remove('holo-drag-handle');
      h.removeAttribute('tabindex');
      h.removeAttribute('title');
      h.removeAttribute('aria-label');
    }
    entry.node = null;
  };
  /** Зум — самого узла (`currentCSSZoom`): окна вне списка зума остаются в масштабе 1. */
  const place = (node: HTMLElement, point: HoloPoint): void => {
    const at = zoomedPlacement(point, viewport.height, node.currentCSSZoom || 1, insets.bottom);
    node.style.setProperty('left', `${at.left}px`, 'important');
    node.style.setProperty('top', `${at.top}px`, 'important');
    node.style.setProperty('--holo-window-room', `${at.room}px`);
  };
  const apply = (entry: WindowEntry): void => {
    if (!entry.node || !entry.point || !entry.size) return;
    const point = fitWindowPosition(entry.point, entry.size, viewport, insets);
    entry.point = point;
    place(entry.node, point);
  };
  const finish = (): void => {
    const active = drag;
    drag = null;
    document.body.classList.remove('holo-window-dragging');
    if (active) {
      // Capturing on the stable overlay retargets the generated click to its backdrop.
      // Consume that click so releasing a title never closes a dialog or issues an order.
      releasedRoot = active.entry.root;
      requestAnimationFrame(() => { if (releasedRoot === active.entry.root) releasedRoot = null; });
    }
    if (active?.entry.root.hasPointerCapture?.(active.id)) active.entry.root.releasePointerCapture(active.id);
  };
  const entryFor = (target: Element): WindowEntry | undefined => {
    const node = target.closest<HTMLElement>('[data-holo-window]');
    return entries.find((entry) => entry.node === node);
  };
  /** Нажатие у края окна, не на кнопке и не на полосе прокрутки — хватка за край. */
  const edgeGrab = (node: HTMLElement, target: Element, e: PointerEvent): boolean => {
    if (target.closest(INTERACTIVE)) return false;
    const r = node.getBoundingClientRect();
    const p = { x: e.clientX, y: e.clientY };
    return onWindowEdge(p, { x: r.left, y: r.top, width: r.width, height: r.height }, edgeBand(e.pointerType)) &&
      !onScrollbar(target, node, p.x, p.y);
  };
  document.addEventListener('pointerdown', (e) => {
    releasedRoot = null;
    if (!enabled || e.button !== 0 || !e.isPrimary) return;
    const target = e.target as Element;
    if (target.closest(INTERACTIVE)) return;
    const entry = entryFor(target);
    if (!entry?.node || !entry.point) return;
    if (!target.closest('.holo-drag-handle') && !edgeGrab(entry.node, target, e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    drag = { entry, id: e.pointerId, start: { x: e.clientX, y: e.clientY }, origin: { ...entry.point } };
    entry.root.setPointerCapture?.(e.pointerId);
    document.body.classList.add('holo-window-dragging');
  }, true);
  document.addEventListener('click', (e) => {
    const root = releasedRoot;
    releasedRoot = null;
    if (root && e.target instanceof Node && (e.target === root || root.contains(e.target))) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
  document.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    drag.entry.point = {
      x: drag.origin.x + e.clientX - drag.start.x,
      y: drag.origin.y + e.clientY - drag.start.y,
    };
    drag.entry.userPlaced = true;
    apply(drag.entry);
  }, true);
  // Курсор «взять» у края окна — подсказка, что за край окно тоже тянется.
  let edgeHover: HTMLElement | null = null;
  document.addEventListener('pointermove', (e) => {
    if (drag || e.pointerType !== 'mouse') return;
    const target = e.target as Element;
    const entry = enabled ? entryFor(target) : undefined;
    const node = entry?.node && edgeGrab(entry.node, target, e) ? entry.node : null;
    if (node === edgeHover) return;
    edgeHover?.classList.remove('holo-edge-hover');
    node?.classList.add('holo-edge-hover');
    edgeHover = node;
  }, { passive: true });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    document.addEventListener(event, (e) => { if (drag?.id === e.pointerId) finish(); }, true);
  window.addEventListener('blur', finish);
  document.addEventListener('keydown', (e) => {
    if (!enabled || !(e.target instanceof HTMLElement) || !e.target.classList.contains('holo-drag-handle')) return;
    const direction: Record<string, HoloPoint> = {
      ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
    };
    const delta = direction[e.key];
    const entry = entryFor(e.target);
    if (!delta || !entry?.point) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const step = e.shiftKey ? 30 : 10;
    entry.userPlaced = true;
    entry.point = { x: entry.point.x + delta.x * step, y: entry.point.y + delta.y * step };
    apply(entry);
  }, true);

  return {
    /** The leader reads cached geometry; it never moves or measures the window. */
    bounds(id: string): HoloRect | null {
      const entry = entries.find((item) => item.id === id);
      return entry?.visible && entry.point && entry.size ? {
        x: Math.round(entry.point.x), y: Math.round(entry.point.y), ...entry.size,
      } : null;
    },
    /** Where the free map area ends ({@link WindowInsets}). Visible windows are re-fitted
     *  when it moves: a window already standing under a taller chrome must come out from
     *  under it; one that still fits stays exactly where it is. */
    setInsets(next: WindowInsets): void {
      if ((['top', 'left', 'right', 'bottom'] as const).every((k) => next[k] === insets[k])) return;
      insets = next;
      for (const entry of entries) if (entry.visible) apply(entry);
    },
    /** The window switched layout (not information): an added column widens it, and the
     *  next `sync` keeps it on screen. Clamping moves it only by what no longer fits, so
     *  a window that still fits stays exactly where it was — the player's placement too. */
    refit(id: string): void {
      const entry = entries.find((item) => item.id === id);
      if (!entry) return;
      entry.refit = true;
      entry.dirty = true;
    },
    /** A newly selected object suggests an opening position; a user's placement wins. */
    openAt(id: string, point: HoloPoint): void {
      const entry = entries.find((item) => item.id === id);
      if (!entry || entry.userPlaced) return;
      entry.point = point;
      entry.dirty = true;
    },
    /** `zoom` — масштаб интерфейса ПК: сменился он — окна встают заново, как при ресайзе. */
    sync(active: boolean, width: number, height: number, zoom = 1): void {
      if (!active) {
        if (enabled) { finish(); entries.forEach(restore); }
        enabled = false;
        return;
      }
      const resized = width !== viewport.width || height !== viewport.height || zoom !== viewZoom;
      enabled = true;
      viewport = { width, height };
      viewZoom = zoom;
      for (const entry of entries) {
        // A short viewport needs the production workspace to use its whole surface.
        if ((entry.id === 'constructor' || entry.id === 'heroes' || entry.id === 'tech' || entry.id === 'codex') && height <= 500) { restore(entry); entry.visible = false; continue; }
        const node = entry.box ? entry.root.querySelector<HTMLElement>(entry.box) : entry.root;
        const visible = entry.root.classList.contains('show') ||
          (!!entry.root.style.display && entry.root.style.display !== 'none');
        if (!node || !visible) {
          if (drag?.entry === entry) finish();
          entry.visible = false;
          continue;
        }
        if (entry.node !== node) {
          restore(entry);
          entry.node = node;
          previous.set(node, {
            left: node.style.left, top: node.style.top,
            leftPriority: node.style.getPropertyPriority('left'), topPriority: node.style.getPropertyPriority('top'),
          });
          const r = node.getBoundingClientRect();
          entry.point ??= { x: r.left, y: r.top };
          node.classList.add('holo-floating-window');
          node.dataset.holoWindow = entry.id;
          observer?.observe(node);
          entry.dirty = true;
        }
        if (entry.dirty || resized || !entry.visible) {
          const r = node.getBoundingClientRect();
          entry.size = { width: r.width, height: r.height };
          if (CENTERED.has(entry.id)) {
            if (!entry.visible) entry.userPlaced = false;
            if (!entry.userPlaced && (!entry.visible || entry.refit || resized))
              entry.point = centeredWindowPosition(entry.size, viewport, insets);
          }
          // Growing/shrinking information must never drag a window after the fleet.
          // Only a user gesture, viewport resize or a new layout (`refit`) clamps the
          // remembered position.
          if (resized || !entry.visible || !entry.point || entry.refit) apply(entry);
          else place(node, entry.point);
          entry.dirty = false;
          entry.refit = false;
        }
        for (const header of node.querySelectorAll<HTMLElement>(entry.handles)) {
          header.classList.add('holo-drag-handle');
          header.tabIndex = 0;
          header.title = t('hud.window.move');
          header.setAttribute('aria-label', t('hud.window.move'));
        }
        entry.visible = true;
      }
    },
  };
}
