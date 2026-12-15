/** Screen-space layout only. No game state, targeting rules or camera mutations. */
import { isMobileViewport } from './viewport';
import {
  fitTransform,
  screenToWorld,
  worldToScreen,
  clampScale,
  type Cam,
  type Viewport,
  type Bounds,
} from '../../packages/client/src/camera';

/** A responsive layout change must not teleport the selection or reset zoom. */
export function reframePresentation(
  cam: Cam,
  before: Viewport,
  after: Viewport,
  bounds: Bounds,
): Cam {
  const focus = { x: (before.left + before.right) / 2, y: (before.top + before.bottom) / 2 };
  const at = screenToWorld(focus, cam, before, bounds);
  const scale = clampScale(
    (cam.scale * fitTransform(before, bounds).scale) / fitTransform(after, bounds).scale,
  );
  const next = { ...cam, scale };
  const projected = worldToScreen(at, next, after, bounds);
  return { scale, x: next.x + focus.x - projected.x, y: next.y + focus.y - projected.y };
}

export interface HoloPoint {
  x: number;
  y: number;
}
export interface HoloRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A fine leader ends on the nearest straight side, clear of the window's corners. */
export function selectionThread(anchor: HoloPoint, box: HoloRect): { from: HoloPoint; to: HoloPoint } | null {
  const right = box.x + box.width, bottom = box.y + box.height;
  if (anchor.x >= box.x && anchor.x <= right && anchor.y >= box.y && anchor.y <= bottom) return null;
  const x = Math.max(box.x + 14, Math.min(anchor.x, right - 14));
  const y = Math.max(box.y + 14, Math.min(anchor.y, bottom - 14));
  const ends = [{ x: box.x, y }, { x: right, y }, { x, y: box.y }, { x, y: bottom }];
  const distance = (p: HoloPoint): number => Math.hypot(p.x - anchor.x, p.y - anchor.y);
  const to = ends.reduce((nearest, point) => distance(point) < distance(nearest) ? point : nearest);
  const length = distance(to);
  if (length <= 14) return null;
  return { from: { x: anchor.x + (to.x - anchor.x) * 10 / length,
    y: anchor.y + (to.y - anchor.y) * 10 / length }, to };
}

/** Сколько места снизу оставляет пристыкованная панель: под ней полоса скорости. */
export const DOCK_BOTTOM = 72;

/**
 * Поля экрана, на которые окно не встаёт (аудит ПК владельца 2026-11-24): сверху — хром HUD
 * (ресурсы, вкладки), слева — колонка инструментов, справа — ряд закреплённых флотов, снизу —
 * полоса скорости и памятка клавиш. Окно своей планеты вставало на колонку инструментов и
 * памятку, «Хранитель» — на ряд флотов. Число — старая форма: только верх, остальные поля 12.
 */
export interface WindowInsets {
  top: number;
  left: number;
  right: number;
  bottom: number;
}

/** Поля из числа (только верх) или из частичного набора; недостающие — 12 px. */
export function windowInsets(v: number | Partial<WindowInsets> = 12): WindowInsets {
  const base = { top: 12, left: 12, right: 12, bottom: 12 };
  return typeof v === 'number' ? { ...base, top: v } : { ...base, ...v };
}

/** Place the compact command window beside the object once, without covering its marker.
 *
 *  Горизонтальное окно (шире половины экрана, решение владельца 2026-09-26) рядом с объектом
 *  не встаёт — оно закрыло бы середину карты вместе с самим объектом и местом, куда целиться.
 *  Оно пристыковано к низу, как консоль: над полосой скорости, по центру. */
/** Зазор окна выбора от объекта: `reach` — радиус того, что видно вокруг него, в px. */
export function selectionGap(reach: number): number {
  return Math.max(30, Math.round(reach) + 16);
}

export function selectionWindowPosition(
  anchor: HoloPoint, size: { width: number; height: number },
  viewport: { width: number; height: number }, chrome: number | Partial<WindowInsets>, reach = 0,
): HoloPoint {
  const inset = windowInsets(chrome);
  if (size.width > viewport.width / 2) {
    // По центру свободного поля между колонкой инструментов и правым краем.
    const room = viewport.width - inset.left - inset.right;
    return {
      x: Math.max(inset.left, Math.round(inset.left + (room - size.width) / 2)),
      y: Math.max(inset.top, viewport.height - size.height - Math.max(DOCK_BOTTOM, inset.bottom)),
    };
  }
  // Зазор — от края того, что рисуется вокруг объекта (кольцо орбиты с флотами), а не от
  // его центра: окно в 30 px от центра планеты закрывало её флот (аудит 2026-11-20).
  const gap = selectionGap(reach);
  const right = anchor.x + gap;
  const left = anchor.x - size.width - gap;
  const x = right + size.width <= viewport.width - inset.right ? right : left;
  // The chrome wins over the bottom edge: a window too tall for the room below the chrome
  // opens at the chrome and scrolls, rather than being pushed up underneath it.
  return {
    x: Math.max(inset.left, Math.min(x, viewport.width - size.width - inset.right)),
    y: Math.max(inset.top, Math.min(anchor.y - 48, viewport.height - size.height - inset.bottom)),
  };
}

/** Phones keep their existing layout, including a phone rotated into landscape. */
export function supportsHolography(width: number, height: number, coarse: boolean): boolean {
  return !isMobileViewport(width, height, coarse);
}
