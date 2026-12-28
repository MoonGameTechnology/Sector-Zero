import { crossingT, laneRoad, subPolyline, type GameState, type RoadPoint } from '../../packages/shared-core/src/index';
import type { ProvincePace } from '../../packages/shared-core/src/state/territoryTravel';
import { smooth } from './roadClash';

type Anchor = RoadPoint & { ang: number };
type Lane = { from: string; to: string; t: number };
type Segment = RoadPoint & { start: number; dx: number; dy: number };

// Only consecutive visible frames share a throttle. No world positions or particles are retained.
const engines = new Map<string, { frame: number; clock: number; power: number }>();
let frame = 0;
export function beginWakeFrame(): void {
  for (const [id, engine] of engines) if (engine.frame !== frame) engines.delete(id);
  frame++;
}
export function clearWakes(): void {
  engines.clear();
}

function throttle(id: string, active: boolean, clock: number): number {
  const target = active ? 1 : 0;
  let engine = engines.get(id);
  if (!engine) {
    engine = { clock, frame, power: target };
    engines.set(id, engine);
  }
  const step = Math.max(0, clock - engine.clock) / 290;
  engine.power += Math.max(-step, Math.min(step, target - engine.power));
  engine.clock = clock;
  engine.frame = frame;
  return smooth(engine.power);
}

/** Walk backwards down the lane from the drawn hull, including its separation on approach.
 * Distances are pixels so that even a slow real-time fleet has a short, readable exhaust. */
export function wakePath(anchor: Anchor, road: readonly RoadPoint[], t: number, scale: number) {
  const past = subPolyline(road, 0, t);
  const segments: Segment[] = [];
  let x = anchor.x, y = anchor.y, start = 0;
  for (let i = past.length - 1; i > 0 && start < 72; i--) {
    const dx = (past[i - 1]!.x - past[i]!.x) * scale;
    const dy = (past[i - 1]!.y - past[i]!.y) * scale;
    const len = Math.hypot(dx, dy);
    if (len < 0.001) continue;
    segments.push({ x, y, start, dx: dx / len, dy: dy / len });
    x += dx;
    y += dy;
    start += len;
  }
  if (!segments.length)
    segments.push({ x, y, start: 0, dx: -Math.cos(anchor.ang), dy: -Math.sin(anchor.ang) });
  return (distance: number, side = 0, out: RoadPoint = { x: 0, y: 0 }) => {
    let i = 0;
    while (i + 1 < segments.length && segments[i + 1]!.start < distance) i++;
    const seg = segments[i]!;
    const d = distance - seg.start;
    out.x = seg.x + seg.dx * d - seg.dy * side;
    out.y = seg.y + seg.dy * d + seg.dx * side;
    return out;
  };
}

export function paintFleetWake(
  cx: CanvasRenderingContext2D, state: GameState, id: string, lane: Lane, anchor: Anchor,
  scale: number, pace: ProvincePace | undefined, color: string, clock: number, phase: number, glow: boolean,
  hullScale: number,
): void {
  const { from, to, t } = lane;
  const road = laneRoad(state, from, to);
  if (!road) return;
  const point = wakePath(anchor, road, t, scale);
  const power = throttle(id, state.forcedMarch?.[id] === true, clock);
  const speed = pace ? pace(t < crossingT(state, from, to) ? from : to) : 1;
  const length = 10 + speed * (27 + 9 * power);
  const time = clock / 1000 + phase;
  const pulse = 0.94 + 0.05 * Math.sin(time * 13.8) + 0.04 * Math.sin(time * 33);
  // The stern sits about nine units behind the pivot in the 24 × 24 hull box.
  const nozzle = 9 * hullScale;
  const { globalAlpha, globalCompositeOperation, lineCap, lineWidth, strokeStyle, fillStyle } = cx;
  cx.globalCompositeOperation = 'lighter';
  cx.lineCap = 'round';

  // Taper the light behind the hull. No blur filters, per-ship save() or particle timers.
  const origin = point(nozzle);
  // Reuse two points for all vertices of the plume and every spark.
  const a = { x: 0, y: 0 }, b = { x: 0, y: 0 };
  function plume(span: number, width: number, tint: string, alpha: number) {
    const end = point(nozzle + span, 0, b);
    const fade = cx.createLinearGradient(origin.x, origin.y, end.x, end.y);
    fade.addColorStop(0, tint);
    fade.addColorStop(0.52, tint + '91');
    fade.addColorStop(1, tint + '00');
    cx.globalAlpha = globalAlpha * alpha;
    cx.fillStyle = fade;
    cx.beginPath();
    for (const side of [1, -1]) {
      for (let i = 0; i <= 8; i++) {
        const u = side === 1 ? i / 8 : 1 - i / 8;
        point(nozzle + span * u, side * width * (1 - u), a);
        cx.lineTo(a.x, a.y);
      }
    }
    cx.fill();
  }
  if (glow) plume(length, 4 + power, color, 0.22 + 0.12 * power);
  plume(length, 1.34 + 0.34 * power, color, 0.76 * pulse);
  plume(length * 0.62, 0.65 + 0.25 * power, '#eafff6', 0.91);
  if (power > 0) {
    plume(length * 0.74, 1.52, '#ffb05f', 0.36 * power * pulse);
    // Stagger the blue flecks so only a couple are bright at once.
    for (let i = 0; i < 10; i++) {
      const blue = i >= 6;
      const u = (time * (blue ? 1.13 : 1.04) + (blue ? (i - 6) / 4 : i / 6) + 0.07 * Math.sin(i * 19)) % 1;
      const alpha = power * smooth(u / 0.16) * smooth((0.95 - u) / 0.54);
      if (alpha < 0.02) continue;
      const side = i % 2 ? 1 : -1;
      const offset = side * (1.8 + (blue ? 6.4 : 3.5) * u + 0.25 * Math.sin(8 * u + i));
      const d = nozzle + length * (0.05 + 0.95 * u);
      point(d, offset, a);
      point(d + 2 + 0.7 * Math.sin(i * 5), offset + side * 0.18, b);
      cx.globalAlpha = globalAlpha * alpha * (blue ? 0.92 : 0.72);
      cx.lineWidth = blue ? 1.22 : 0.89;
      cx.strokeStyle = blue ? '#398bff' : i % 3 === 2 ? '#afffe0' : '#ffc278';
      cx.beginPath();
      cx.moveTo(a.x, a.y);
      cx.lineTo(b.x, b.y);
      cx.stroke();
    }
  }
  cx.globalAlpha = globalAlpha;
  cx.globalCompositeOperation = globalCompositeOperation;
  cx.lineCap = lineCap;
  cx.lineWidth = lineWidth;
  cx.strokeStyle = strokeStyle;
  cx.fillStyle = fillStyle;
}
