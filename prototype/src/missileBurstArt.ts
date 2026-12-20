/** One screen-space flash, luminous fronts and fragments. No opaque cloud over the map.
 * All particle positions are functions of age, independent of frame rate. */
import { glowOn } from './graphicsPrefs';

type Canvas = CanvasRenderingContext2D;
interface Look {
  color: string;
  glow: string;
  radius: number;
  breakup: number;
  duration: number;
  shards?: boolean;
  cascade?: boolean;
}
const cruise: Look = { color: '#66ecff', glow: '#0f9fff', radius: 38, breakup: 23, duration: 1040 };
const shard: Look = {
  color: '#ffbf5b',
  glow: '#ff530b',
  radius: 40,
  breakup: 27,
  duration: 1100,
  shards: true,
};
const nuclear: Look = {
  color: '#e2a2ff',
  glow: '#a332f7',
  radius: 59,
  breakup: 29,
  duration: 1350,
  cascade: true,
};
const mine: Look = { color: '#f3e2be', glow: '#ff742b', radius: 30, breakup: 20, duration: 900 };

function lookFor(unit: string): Look {
  switch (unit) {
    case 'cruise_missile':
      return cruise;
    case 'shard_missile':
      return shard;
    case 'nuclear_missile':
      return nuclear;
    default:
      return mine;
  }
}
export function burstDuration(unit: string, hit: boolean): number {
  return hit ? lookFor(unit).duration : 1020;
}

const TAU = Math.PI * 2;
const WHITE = '#fff8e4',
  HOT = '#ffbb69';

function fade(start: number, end: number, age: number): number {
  const x = Math.max(0, Math.min(1, (age - start) / (end - start)));
  return 1 - x * x * (3 - 2 * x);
}

function variation(index: number): number {
  const v = Math.sin(index * 41.51 + 17.89) * 41975.328;
  return v - Math.floor(v);
}

function light(
  g: Canvas,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  alpha: number,
): void {
  if (!glowOn() || alpha < 0.004 || w <= 0 || h <= 0) return;
  g.save();
  g.globalAlpha = Math.min(1, alpha);
  g.translate(x, y);
  g.scale(w, h);
  const l = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  l.addColorStop(0, color);
  l.addColorStop(0.21, color + '9a');
  l.addColorStop(0.55, color + '30');
  l.addColorStop(1, color + '00');
  g.fillStyle = l;
  g.fillRect(-1, -1, 2, 2);
  g.restore();
}

function ray(
  g: Canvas,
  x: number,
  y: number,
  tip: number,
  tail: number,
  color: string,
  alpha: number,
  width: number,
): void {
  g.globalAlpha = alpha;
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(x * tail, y * tail);
  g.lineTo(x * tip - y * width, y * tip + x * width);
  g.lineTo(x * tip + y * width, y * tip - x * width);
  g.fill();
}

function wave(g: Canvas, t: number, radius: number, look: Look, hit: boolean, echo = false): void {
  if (t <= 0 || t >= 1) return;
  const r = 3 + radius * (1 - (1 - t) ** 3.1);
  const alpha = fade(0.14, 1, t) * (echo ? 0.68 : 1);
  const split = !hit || look.shards;
  g.save();
  if (hit && look.cascade) g.scale(1, 0.82);
  const arc = (
    at: number,
    start: number,
    end: number,
    color: string,
    opacity: number,
    width: number,
  ) => {
    g.globalAlpha = opacity * alpha;
    g.lineWidth = width;
    g.strokeStyle = color;
    g.beginPath();
    g.arc(0, 0, at, start, end);
    g.stroke();
  };
  if (!split) {
    if (glowOn()) {
      const band = g.createRadialGradient(0, 0, Math.max(0, r - 10), 0, 0, r);
      band.addColorStop(0, look.color + '00');
      band.addColorStop(0.8, look.glow + '4a');
      band.addColorStop(1, look.color + 'c0');
      g.globalAlpha = 0.52 * alpha;
      g.fillStyle = band;
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
      g.fill();
      arc(r, 0, TAU, look.glow, 0.32, 5);
    }
    arc(r, 0, TAU, look.color, 0.96, 1.51);
    arc(r, 0, TAU, WHITE, 0.82, 0.6);
    if (r > 9) arc(r - 4.4, 0, TAU, look.color, 0.49, 0.62);
  }
  const count = split ? 5 : 3;
  for (let i = 0; i < count; i++) {
    const a = (i * TAU) / count + 0.35 + 0.3 * t + (echo ? 1 : 0);
    const length = split ? 0.25 : 0.52;
    const at = split ? r + 6 * variation(i) - 3 : r + 2.6;
    arc(at, a - length, a + length, look.color, 0.95, split ? 1.26 : 1.04);
    arc(at, a - length, a + length, WHITE, 0.64, 0.54);
  }
  g.restore();
}

function flash(g: Canvas, t: number, radius: number, look: Look, hit: boolean): void {
  if (t < 0 || t > 0.65) return;
  const core = fade(0.028, 0.41, t),
    peak = Math.exp(-6 * t);
  const r = radius * (0.26 + 0.24 * (1 - Math.exp(-20 * t)));
  light(g, 0, 0, r * 2.35, r * 2.35, look.glow, peak * 0.62);
  light(g, 0, 0, r * 1.1, r * 1.1, look.cascade && hit ? look.color : HOT, core * 0.86);
  light(g, 0, 0, r * 0.66, r * 0.66, WHITE, core);
  light(g, 0, 0, r * 0.38, r * 0.38, WHITE, core);
  light(g, 0, 0, radius * 1.42, 1.6, look.color, core * 0.98);
  light(g, 0, 0, radius * 0.9, 0.76, WHITE, core);
  if (look.cascade && hit) {
    light(g, 0, 0, radius * 1.9, 1.3, look.color, peak * 1.45);
    light(g, 0, 0, 1.4, radius * 0.79, WHITE, 0.63 * core);
  }
  if (!core) return;
  for (let i = 0; i < (hit ? 18 : 11); i++) {
    const a = i * 2.39996 + 0.05,
      x = Math.cos(a),
      y = Math.sin(a);
    const tip = radius * (0.17 + 0.59 * variation(i)) * (1 - Math.exp(-19 * t));
    const tail = tip * (1 - 0.84 * fade(0.04, 0.37, t));
    const width = (1.34 + 0.87 * variation(i + 7)) * core;
    ray(g, x, y, tail, tip, i % 3 ? look.color : HOT, core * 0.87, width);
    ray(g, x, y, tail, tip, WHITE, core * 0.9, width * 0.61);
  }
}

function fragments(
  g: Canvas,
  t: number,
  radius: number,
  look: Look,
  hit: boolean,
  detail: boolean,
): void {
  const count = hit ? (look.shards ? 76 : look.cascade ? 43 : 31) : look.shards ? 46 : 26;
  for (let i = 0; i < count; i += detail ? 1 : 3) {
    const z = 17 * i + radius,
      a = variation(z),
      b = variation(z + 2),
      c = variation(z + 4),
      d = variation(z + 3);
    const age = t - d * (look.shards ? 0.093 : 0.065);
    if (age < 0) continue;
    const life = fade(0.11, 0.44 + d * 0.71, age);
    if (!life) continue;
    const block = i % (look.shards || !hit ? 5 : 7) === 0;
    let angle = i * 2.399963 + c * 0.45;
    if (!hit) angle = (i % 3 ? 0 : Math.PI) + (b - 0.5) * (i % 4 ? 1.72 : 3.9);
    else if (look === cruise && i % 3 === 0) angle = (a - 0.5) * 1.25;
    const x = Math.cos(angle),
      y = Math.sin(angle);
    const speed = 2.55 + a * 5.2,
      reach = radius * (0.28 + b * 0.95) * (look.shards || !hit ? 1.29 : 1);
    const tip = reach * (1 - Math.exp(-age * speed));
    const tail = reach * (1 - Math.exp(-Math.max(0, age - 0.025 - 0.083 * c) * speed));
    const color = i % 3 === 0 ? HOT : i % 5 === 0 ? WHITE : look.color;
    const width = (0.38 + 0.63 * b) * (i % 3 === 0 ? 1.28 : 0.78);
    const start = Math.min(tail, tip - 1.4 * (1 + c) * life);
    if (detail && (i % 3 === 0 || block)) light(g, x * tip, y * tip, 4.7, 4.7, color, life * 0.53);
    ray(g, x, y, tip, start, color, life, width);
    ray(g, x, y, tip, tip - 1.3, WHITE, life, width * 0.7);
    if (!block || !detail) continue;
    g.save();
    g.translate(x * tip, y * tip);
    g.rotate(angle + age * (i % 2 ? 7 : -5));
    g.strokeStyle = color;
    g.lineWidth = 0.76;
    g.fillStyle = color + '61';
    g.beginPath();
    g.moveTo(-2.75, -0.72);
    g.lineTo(-1, 1.3);
    g.lineTo(3, 0.18);
    g.lineTo(0.4, -1.07);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
  }
}

export function paintMissileBurst(
  g: Canvas,
  point: { x: number; y: number },
  unit: string,
  hit: boolean,
  age: number,
  heading: number,
  scale: number,
  detail: boolean,
): void {
  const t = age / burstDuration(unit, hit);
  const look = lookFor(unit);
  const radius = hit ? look.radius : look.breakup;
  g.save();
  g.translate(point.x, point.y);
  g.scale(scale, scale);
  g.setLineDash([]);
  g.lineCap = 'round';
  g.globalCompositeOperation = 'lighter';
  wave(
    g,
    t / (hit && !look.shards ? 0.79 : 0.46),
    radius * (hit ? (look.shards ? 0.7 : 1) : 0.83),
    look,
    hit,
  );
  if (hit && look.cascade) wave(g, (t - 0.126) / 0.78, radius * 1.14, look, true, true);
  g.save();
  g.rotate(heading);
  if (!hit) g.translate(13 * (1 - Math.exp(-t * 3.1)), 0);
  fragments(g, t, radius, look, hit, detail);
  g.restore();
  flash(g, t, radius, look, hit);
  if (hit && look.cascade && detail) {
    for (let i = 0; i < 5; i++) {
      const age = t - 0.13 - 0.073 * i;
      if (age < 0 || age > 0.43) continue;
      const a = i * 2.4,
        r = radius * (0.41 + 0.34 * variation(i));
      g.save();
      g.translate(r * Math.cos(a), r * Math.sin(a) * 0.89);
      flash(g, age * 1.53, radius * 0.36, look, true);
      g.restore();
    }
  }
  g.restore();
}
