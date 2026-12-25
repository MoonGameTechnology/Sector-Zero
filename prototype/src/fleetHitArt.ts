import { blitGlow, rgba } from '../../packages/client/src/holoDraw';
import { shipPaths, type ShipShapeId } from '../../packages/client/src/shipShapes';

type Canvas = CanvasRenderingContext2D;
export interface HitPose {
  x: number;
  y: number;
  ang: number;
  scale: number;
  shape: ShipShapeId;
  color: string;
}
export interface Impact {
  shield: boolean;
  hull: boolean;
  lost: number;
}

const PI = Math.PI;
const FLIGHT = 150;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => 1 - (1 - clamp(v)) ** 3;
function pulse(t: number, start: number, hold: number, end: number): number {
  const x = clamp(Math.min(t / start, (end - t) / (end - hold)));
  return x * x * (3 - 2 * x);
}

function line(g: Canvas, x: number, y: number, x2: number, y2: number, color: string, w: number) {
  g.strokeStyle = color;
  g.lineWidth = w;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x2, y2);
  g.stroke();
}

// The same cells expand from the point of contact at every zoom.
const cells: { x: number; y: number; delay: number }[] = [];
for (let i = -4; i <= 0; i++)
  for (let j = -4; j <= 4; j++) {
    const x = i * 7.2,
      y = (j + (i % 2 ? 0.5 : 0)) * 8.32,
      d = Math.hypot(x, y);
    if (d >= 15 && d <= 34) cells.push({ x, y, delay: 0.0068 * Math.hypot(x + 22, y) });
  }
let hex: Path2D | undefined;
function shield(g: Canvas, t: number, glow: boolean) {
  if (!hex) {
    hex = new Path2D();
    for (let i = 0; i < 6; i++)
      hex.lineTo(4.19 * Math.cos((i * PI) / 3), 4.19 * Math.sin((i * PI) / 3));
    hex.closePath();
  }
  const arc = 0.34 + ease(t / 0.45) * 1.39;
  const a = pulse(t, 0.053, 0.29, 1.06);
  if (glow) blitGlow(g, 2, '#1cbdff', -23, 0, 34, 0.84 * a);
  g.save();
  g.beginPath();
  g.arc(0, 0, 30, PI - arc, PI + arc);
  g.lineTo(0, 0);
  g.closePath();
  g.clip();
  g.lineWidth = 0.9;
  g.fillStyle = '#149bfa47';
  g.strokeStyle = '#74eaffd4';
  const alpha = g.globalAlpha;
  for (const cell of cells) {
    const k = pulse((t - cell.delay) / 0.82, 0.071, 0.21, 1);
    if (k <= 0) continue;
    g.globalAlpha = alpha * k;
    g.translate(cell.x, cell.y);
    g.fill(hex);
    g.stroke(hex);
    g.translate(-cell.x, -cell.y);
  }
  g.restore();
  g.beginPath();
  g.arc(0, 0, 30, PI - arc, PI + arc);
  g.lineWidth = 1.6;
  g.strokeStyle = rgba('#85f4ff', a);
  g.stroke();
  const flash = pulse(t, 0.036, 0.082, 0.39);
  line(g, -23 - 9 * flash, 0, -23 + 9 * flash, 0, rgba('#edffff', flash), 2.1);
}

function hull(
  g: Canvas,
  pose: HitPose,
  direction: number,
  t: number,
  loss: boolean,
  moving: boolean,
  glow: boolean,
) {
  const alpha = pulse(t, 0.07, 0.18, 0.7);
  g.save();
  g.rotate(pose.ang + PI / 2 - direction);
  g.scale(pose.scale, pose.scale);
  g.translate(-12, -12);
  const path = shipPaths(pose.shape).hull;
  g.lineWidth = 1.28;
  g.strokeStyle = rgba('#ffe995', alpha * 0.95);
  g.stroke(path);
  g.fillStyle = rgba('#ff7219', alpha * 0.65);
  g.fill(path);
  g.restore();
  if (!moving) return;
  const k = loss ? 1 : 0.73;
  const flash = pulse(t, 0.045, 0.086, 0.36);
  g.translate(-9 * pose.scale, 0);
  if (glow) blitGlow(g, 2, '#ff440c', 0, 0, 34 * k, flash);
  line(g, -11 * flash, 0, 11 * flash, 0, rgba('#fff2bc', flash), 2.5);
  for (let i = 0; i < (loss ? 15 : 9); i++) {
    const u = (t - (i % 4) * 0.016) / ((0.47 + (0.4 * ((i * 7) % 13)) / 13) * k);
    if (u <= 0 || u >= 1) continue;
    const angle = PI + (((i * 11) % 15) / 14 - 0.5) * 4.37;
    const r = (0.35 + (0.65 * ((i * 5) % 11)) / 11) * k * (1 - (1 - u) ** 2) * 34;
    const start = Math.max(0, r - 1.6 - 6 * (1 - u) ** 2);
    const x = Math.cos(angle),
      y = Math.sin(angle);
    line(
      g,
      x * start,
      y * start,
      x * r,
      y * r,
      rgba(i % 3 ? '#ff933c' : '#fff4bd', pulse(u, 0.054, 0.21, 1)),
      i % 4 ? 1.26 : 1.9,
    );
  }
  if (!loss) return;
  for (let i = 0; i < 3; i++) {
    const dt = t - 0.06 * i - 0.065;
    if (dt < 0 || dt > 0.9) continue;
    const p = ease(dt / 1.26),
      angle = PI + (i - 1) * 1.3 + 0.35;
    g.save();
    g.translate(Math.cos(angle) * p * (20 + i * 4), p * Math.sin(angle) * 29);
    g.rotate(dt * 5 + angle);
    g.strokeStyle = rgba('#ffc184', pulse(dt, 0.034, 0.21, 0.9));
    g.lineWidth = 1;
    g.strokeRect(-1.6, -1.2, 3.2, 2.4);
    g.restore();
  }
}

/** Shared clock for the on-ship impact and the two readout arcs. */
export const HULL_DELAY = 75;
export function impactTravel(target: HitPose, source: HitPose | undefined, hit: Impact): number {
  if (!source) return 0;
  const distance = Math.hypot(target.x - source.x, target.y - source.y);
  const scale = Math.max(0.68, Math.min(1, target.scale * 0.84));
  return distance > (hit.shield ? 23 * scale : 9 * target.scale) + 15 ? FLIGHT : 0;
}

// Only server-confirmed impacts reach this painter. The countdown is never a trigger.
export function paintHit(
  g: Canvas,
  target: HitPose,
  source: HitPose | undefined,
  hit: Impact,
  ms: number,
  moving: boolean,
  glow: boolean,
): void {
  const dx = target.x - (source?.x ?? target.x),
    dy = target.y - (source?.y ?? target.y);
  const distance = Math.hypot(dx, dy);
  const direction = distance > 1 ? Math.atan2(dy, dx) : target.ang + PI;
  const scale = Math.max(0.68, Math.min(1, target.scale * 0.84));
  const stop = hit.shield ? 23 * scale : 9 * target.scale;
  const travel = moving ? impactTravel(target, source, hit) : 0;
  const t = moving ? (ms - travel) / 1000 : 0.21;
  if (t > 1.1) return;
  g.save();
  g.translate(target.x, target.y);
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  g.rotate(direction);
  if (t < 0 && source) {
    const q = ms / travel;
    const x = -distance + 11 + q * (distance - 11 - stop);
    if (glow) blitGlow(g, 2, source.color, x, 0, 11, 0.85);
    line(g, x - 13 * q, 0, x, 0, source.color, 2.4);
    line(g, x - 6 * q, 0, x, 0, '#e8ffff', 1.25);
  } else {
    if (hit.shield) {
      g.save();
      g.scale(scale, scale);
      shield(g, t, glow);
      g.restore();
    }
    const age = t - (hit.shield && moving ? HULL_DELAY / 1000 : 0);
    if (hit.hull && age >= 0) {
      // Keep sparks on the incoming axis, but trace the actual rotating hull.
      hull(g, target, direction, age, hit.lost > 0, moving, glow);
    }
  }
  g.restore();
}
