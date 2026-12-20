import { glowOn } from './graphicsPrefs';
import { heroLight, sat } from './heroLight';
import { smooth } from './roadClash';

const base = '#ff1331', edge = '#ff6746', core = '#ffebe6';
const tau = Math.PI * 2;
const step = (a: number, b: number, t: number) => smooth((t - a) / (b - a));
const pulse = (x: number, width: number) => Math.exp(-x * x / (width * width));
const seed = (i: number) => {
  const x = Math.sin(i * 634.125 + 44.3) * 8742.334;
  return x - Math.floor(x);
};
type Point = { x: number; y: number };

/** «Схождение». The charge, two closing arcs and central beam all share one axis. */
export function paintConvergence(g: CanvasRenderingContext2D, source: Point, target: Point, t: number): void {
  if (t <= 0 || t >= 0.962) return;
  const dx = target.x - source.x, dy = target.y - source.y;
  const length = Math.hypot(dx, dy);
  if (length < 28) return;
  const rich = glowOn() && length > 96;
  const { glow, line, path } = heroLight(g);
  const wind = step(0, 0.15, t), fire = step(0.216, 0.282, t);
  const run = sat((t - 0.225) / 0.154), hit = step(0.33, 0.39, t);
  const punch = pulse(t - 0.243, 0.044), shock = pulse(t - 0.383, 0.064);
  const fall = 1 - step(0.785, 0.962, t), charge = wind * (1 - step(0.742, 0.905, t));
  const lock = step(0.575, 0.805, t) * (1 - step(0.825, 0.924, t)), power = fire * fall;
  g.save();
  g.translate(source.x, source.y);
  g.rotate(Math.atan2(dy, dx));
  g.globalCompositeOperation = 'lighter';
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.setLineDash([]);
  const flare = (x: number, z: number, size: number) => {
    if (!rich) return;
    glow(x, 0, 25 * size, 21 * size, base, 0.67 * z);
    glow(x, 0, 7 * size, 10 * size, edge, 0.96 * z);
    glow(x, 0, 29 * size, 2.4 * size, core, z);
    glow(x, 0, 2.1, 18 * size, edge, z * 0.7);
  };
  const socket = Math.min(11, length * 0.15);
  const squeeze = step(0.025, 0.267, t);
  const radius = (7 + 13 * (1 - squeeze) + punch * 7) * Math.min(1, length / 85);
  if (rich && t < 0.34) {
    for (let k = 0; k < 16; k++) {
      const a = tau * seed(7 * k), u = step(seed(k) * 0.107, 0.22 + seed(k + 77) * 0.115, t);
      const r = 31 * (1 - u) + 3, x = (r + 5) * Math.cos(a), y = r * Math.sin(a);
      line(socket + x, y, socket + x * 0.69, 0.69 * y, edge, wind * (1 - u) * 0.9, 0.45 + seed(k * 31) * 0.65);
    }
  }
  for (let k = 0; k < 3; k++) {
    const a = tau * k / 3 + t * 2.7;
    g.beginPath();
    g.ellipse(socket, 0, radius * 0.53, radius, 0, a, a + 1.58);
    path(edge, charge * (0.94 - fire * 0.56), 0.88);
    if (rich) {
      g.beginPath();
      g.ellipse(socket, 0, radius * 0.53 + 1.9, radius + 4, 0, a + 0.26, a + 0.89);
      path(base, charge * 0.73, 0.8);
    }
  }
  flare(socket, charge * 0.55 + punch * 0.85, 0.55 + 0.54 * squeeze + 0.52 * punch);
  if (power > 0) {
    const span = length - socket;
    const start = socket + span * step(0.809, 0.985, t), end = socket + span * run;
    const spread = Math.min(span * 0.12, 12 + 10 * step(0.23, 0.44, t)) * (1 - step(0.645, 0.839, t));
    // Trace an exact subinterval of the parabola so the tip and moving highlights meet.
    function arc(from: number, to: number, height: number) {
      const u = (from - socket) / span, v = (to - socket) / span;
      g.beginPath();
      g.moveTo(from, 4 * height * u * (1 - u));
      g.quadraticCurveTo((from + to) / 2, 2 * height * (u + v - 2 * u * v), to, 4 * height * v * (1 - v));
    }
    for (const sign of [-1, 1]) {
      const h = sign * spread;
      arc(start, end, h);
      if (rich) { path(base, 0.09 * power, 11); path(base, 0.21 * power, 4.7); }
      path(edge, 0.9 * power, 1.92);
      path(core, 0.72 * power, 0.76);
      if (!rich) continue;
      arc(start, end, h * 1.24);
      path(edge, 0.52 * power, 0.6);
      for (let i = 0; i < 4; i++) {
        const q = (t - 0.225 - i * 0.106) / 0.233;
        if (q <= 0 || q > run) continue;
        const x = socket + span * q;
        glow(x, 4 * h * q * (1 - q), 13, 5, base, power * 0.9);
        arc(Math.max(start, x - 28), x, h);
        path(edge, 0.73 * power, 3.3);
        path(core, 0.95 * power, 1.35);
      }
    }
    if (rich) {
      for (const x of [socket + 6, socket + 13]) {
        g.beginPath();
        g.ellipse(x, 0, 3.6, 11 + (x - socket) * 0.59, 0, 0, tau);
        path(base, power * 0.64, 1.22);
      }
      for (let i = 1; i <= 29; i++) {
        const q = (seed(i) + t * (0.86 + seed(i * 13) * 0.91)) % 1;
        const x = socket + q * span;
        if (x > end || x < start + 7) continue;
        const y = (i % 2 ? 1 : -1) * Math.sin(Math.PI * q) * (10 + seed(i * 7) * 12);
        line(x, y, x - 2 - 9 * seed(65 * i), y, edge, 0.65 * Math.sin(q * Math.PI) * power, 0.4 + 0.57 * seed(i * 21));
      }
      line(start, 0, end, 0, base, 0.06 * power, 17);
      line(start, 0, end, 0, base, 0.25 * power, 7);
    }
    line(start, 0, end, 0, edge, 0.97 * power, 3.55);
    line(start, 0, end, 0, core, 0.99 * power, 1.39 + lock * 1.6);
    flare(end, pulse(t - 0.308, 0.082) * power, 1.21);
    flare(length, (0.34 + shock * 0.55 + 0.33 * lock) * hit * fall, 1.25);
  }
  g.restore();
}
