import { expect, it } from 'vitest';
import type { Hero } from '../../packages/shared-core/src/index';
import { data } from './gameData';
import {
  scanLabelPoint,
  scanProgress,
  paintScanArc,
  paintScanLabel,
  type ScanTag,
} from './heroScanTimer';

const hour = 3600000;
const caster = { skillRanks: { scan: 3 } } as Hero;
const center = { x: 200, y: 380 };
const bounds = { left: 0, right: 400, top: 100, bottom: 700 };

it('reconstructs the arc at any snapshot using the pinned duration, rank and timeScale', () => {
  const ordinary = { now: hour, data };
  const full = Number(data.heroAbilities.scan!.params.durationHours) * hour;
  const end = ordinary.now + (full + hour) / 2;
  const half = scanProgress(end, caster, ordinary)!;
  expect(half.fraction).toBeCloseTo(0.5);
  expect(half.remaining).toBe((full + hour) / 2);
  expect(scanProgress(end, caster, { ...ordinary, config: { timeScale: 2 } })?.fraction).toBe(1);
  expect(scanProgress(end, caster, { ...ordinary, now: end })).toBeUndefined();
  expect(scanProgress(end, caster, { ...ordinary, now: end - 1 })?.colour).not.toBe(half.colour);
  expect(scanProgress(end, caster, { ...ordinary, now: end - (full + hour) / 10 })?.colour).toBe(
    '#ffbf52',
  );
  expect(scanProgress(end, caster, ordinary)).toEqual(half);
});

it('keeps the ETA on an old snapshot without guessing an unknown duration', () => {
  const context = { now: 10, data: { ...data, heroAbilities: {} } };
  expect(scanProgress(15, caster, context)).toMatchObject({ remaining: 5, fraction: undefined });
});

it('places the small clock above the rim, moves past a label and respects viewport edges', () => {
  expect(scanLabelPoint(center, 178, 36, bounds, [])).toEqual({ x: 200, y: 171 });
  const busy = [{ left: 160, right: 240, top: 159, bottom: 186 }];
  const next = scanLabelPoint(center, 178, 36, bounds, busy)!;
  expect(Math.abs(next.x - center.x)).toBeGreaterThan(76);
  expect(next.y).toBeLessThan(center.y);
  expect(scanLabelPoint({ x: 1, y: 200 }, 178, 36, bounds, [])).toEqual({ x: 38, y: 113 });
  expect(scanLabelPoint({ x: -500, y: 300 }, 178, 36, bounds, [])).toBeUndefined();
});

it('changes arc length without shrinking the zone, and reserves room for other timers', () => {
  const arcs: number[][] = [],
    text: string[] = [];
  const g = new Proxy(
    {
      globalAlpha: 1,
      measureText: () => ({ width: 56 }),
      arc: (...args: number[]) => arcs.push(args),
      createRadialGradient: () => ({ addColorStop: () => {} }),
      fillText: (value: string) => text.push(value),
    },
    { get: (o, k) => Reflect.get(o, k) ?? (() => {}) },
  ) as unknown as CanvasRenderingContext2D;
  const tag: ScanTag = { center, radius: 178, alpha: 1, text: '1:45:00', colour: '#45e1fa' };
  paintScanArc(g, tag, 0.5);
  const base = arcs[0]!,
    edge = arcs.at(-1)!;
  expect(base[2]).toBe(184);
  expect(edge[2]).toBe(base[2]);
  expect(edge[4]! - edge[3]!).toBeCloseTo((base[4]! - base[3]!) / 2);
  const occupied: (typeof bounds)[] = [];
  paintScanLabel(g, tag, bounds, occupied);
  expect(text).toEqual(['1:45:00']);
  expect(occupied).toHaveLength(1);
});
