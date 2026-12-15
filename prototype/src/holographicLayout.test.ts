import { describe, expect, it } from 'vitest';
import { DOCK_BOTTOM, reframePresentation, supportsHolography, selectionGap, selectionWindowPosition, selectionThread } from './holographicLayout';
import { worldToScreen } from '../../packages/client/src/camera';
import { isMobileViewport } from './viewport';

it('changing the skin preserves map positions and physical zoom in both directions', () => {
  const before = { left: 160, right: 1000, top: 180, bottom: 680 };
  const after = { left: 20, right: 1346, top: 138, bottom: 692 };
  const bounds = { minX: 0, minY: 0, maxX: 800, maxY: 800 };
  const cam = { x: -900, y: -350, scale: 3 };
  const next = reframePresentation(cam, before, after, bounds);
  for (const point of [
    { x: 120, y: 220 },
    { x: 450, y: 680 },
  ]) {
    const a = worldToScreen(point, cam, before, bounds);
    const b = worldToScreen(point, next, after, bounds);
    expect(b.x).toBeCloseTo(a.x, 8);
    expect(b.y).toBeCloseTo(a.y, 8);
  }
  const restored = reframePresentation(next, after, before, bounds);
  expect(restored.x).toBeCloseTo(cam.x, 8);
  expect(restored.y).toBeCloseTo(cam.y, 8);
  expect(restored.scale).toBeCloseTo(cam.scale, 8);
});

describe('holographic appearance is limited to computers and tablets', () => {
  it.each([
    [414, 896],
    [896, 414],
    [719, 1024],
  ])('keeps the dedicated phone layout at %s × %s', (w, h) => {
    expect(supportsHolography(w, h, true)).toBe(false);
  });
  it.each([
    [720, 1024, true],
    [834, 1112, true],
    [1194, 834, true],
    [1366, 768, false],
    [1280, 500, false],
  ])('supports %s × %s', (w, h, coarse) => {
    expect(supportsHolography(Number(w), Number(h), Boolean(coarse))).toBe(true);
  });
  it('every viewport uses either the modern console or the dedicated phone layout', () => {
    for (const width of [320, 414, 719, 720, 721, 900, 1280])
      for (const height of [414, 519, 520, 900])
        for (const coarse of [true, false])
          expect(supportsHolography(width, height, coarse)).toBe(!isMobileViewport(width, height, coarse));
  });
});


it('opens beside the selection on the side with room and below the top chrome', () => {
  const size = { width: 340, height: 550 };
  const view = { width: 1400, height: 960 };
  expect(selectionWindowPosition({ x: 500, y: 300 }, size, view, 104)).toEqual({ x: 530, y: 252 });
  expect(selectionWindowPosition({ x: 1250, y: 300 }, size, view, 104)).toEqual({ x: 880, y: 252 });
  expect(selectionWindowPosition({ x: 500, y: 40 }, size, view, 104).y).toBe(104);
  expect(selectionWindowPosition({ x: 500, y: 940 }, size, view, 104).y).toBe(398);
  // A tall window on a short screen (tablet): the chrome wins over the bottom edge — the
  // window used to be pushed up under the resource bar (owner, 2026-09-25).
  expect(selectionWindowPosition({ x: 500, y: 300 }, size, { width: 1024, height: 600 }, 176).y).toBe(176);
});

it('stands clear of the orbit ring with its fleets, not 30 px from the planet centre', () => {
  const size = { width: 700, height: 420 };
  const view = { width: 1920, height: 1080 };
  // Кольцо орбиты в 60 px: окно встаёт за ним (60 + 16), а не на нём (аудит 2026-11-20).
  expect(selectionWindowPosition({ x: 960, y: 778 }, size, view, 104, 60).x).toBe(960 + 76);
  expect(selectionWindowPosition({ x: 1500, y: 300 }, size, view, 104, 60).x).toBe(1500 - 76 - 700);
  expect(selectionGap(0)).toBe(30);
});

it('окно выбора не встаёт на колонку инструментов, ряд флотов и нижнюю полосу (аудит ПК 2026-11-24)', () => {
  const view = { width: 1440, height: 900 };
  const insets = { top: 140, left: 90, right: 80, bottom: 104 };
  // Своя планета посреди экрана, окно слева от неё: раньше вставало на x 34 — на иконки.
  const planet = selectionWindowPosition({ x: 720, y: 480 }, { width: 584, height: 390 }, view, insets, 60);
  expect(planet.x).toBe(90);
  expect(planet.y + 390).toBeLessThanOrEqual(900 - 104);
  // Справа — не дальше ряда закреплённых флотов.
  const east = selectionWindowPosition({ x: 600, y: 300 }, { width: 600, height: 300 }, view, insets);
  expect(east.x + 600).toBeLessThanOrEqual(1440 - 80);
  // Широкая консоль флота — по центру свободного поля и над нижней полосой.
  const wide = selectionWindowPosition({ x: 700, y: 300 }, { width: 900, height: 380 }, view, insets);
  expect(wide).toEqual({ x: 90 + Math.round((1440 - 90 - 80 - 900) / 2), y: 900 - 380 - 104 });
});

it('a wide horizontal window docks at the bottom instead of covering the map centre', () => {
  const view = { width: 1280, height: 800 };
  const wide = { width: 1040, height: 380 };
  // Где бы ни стоял объект — окно у нижнего края, над полосой скорости, по центру.
  for (const anchor of [{ x: 640, y: 390 }, { x: 100, y: 700 }, { x: 1200, y: 150 }])
    expect(selectionWindowPosition(anchor, wide, view, 104)).toEqual({ x: 120, y: 800 - 380 - DOCK_BOTTOM });
  // Низкий экран: шапка важнее низа — окно не залезает под неё.
  expect(selectionWindowPosition({ x: 500, y: 300 }, wide, { width: 1280, height: 520 }, 104).y).toBe(104);
});

it('connects each object to the nearest window side without crossing its rounded corners', () => {
  const box = { x: 400, y: 200, width: 340, height: 500 };
  expect(selectionThread({ x: 300, y: 350 }, box)).toEqual({ from: { x: 310, y: 350 }, to: { x: 400, y: 350 } });
  expect(selectionThread({ x: 850, y: 350 }, box)?.to).toEqual({ x: 740, y: 350 });
  expect(selectionThread({ x: 500, y: 100 }, box)?.to).toEqual({ x: 500, y: 200 });
  expect(selectionThread({ x: 500, y: 850 }, box)?.to).toEqual({ x: 500, y: 700 });
  expect(selectionThread({ x: 300, y: 100 }, box)?.to).toEqual({ x: 400, y: 214 });
  expect(selectionThread({ x: 500, y: 350 }, box)).toBeNull();
  expect(selectionThread({ x: 395, y: 350 }, box)).toBeNull();
});
