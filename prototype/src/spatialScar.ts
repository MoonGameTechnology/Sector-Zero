import { glow, ink, line, noise, type Brush } from './regionalBrush';
import type { XY } from './regionalPlan';

const { sin, cos, PI } = Math;
const random = noise(3324);
function point(u: number, w = 0): XY {
  const v =
    (sin(u * 10) * 16 + cos(u * 19) * 6 + sin(u * 52) * 2.5 + w) *
    (0.04 + 0.96 * Math.max(0, sin(u * PI)) ** 0.55);
  return [(u - 0.5) * 382, v];
}
const banks = [-1, 1].map((side) => ({
  side,
  color: side > 0 ? '238,142,252' : '148,156,255',
  edge: Array.from({ length: 61 }, (_, i) => {
    const u = i / 60;
    return point(u, side * (15 + 9 * sin(17 * u + side) + 6 * cos(9 * u) + random(-2.8, 2.8)));
  }),
}));
const ash = Array.from(
  { length: 80 },
  () => [random(0.04, 0.96), random(), random(1.3, 4), random() > 0.5 ? 1 : -1] as const,
);
let texture: HTMLCanvasElement | undefined;

/** The banks share a small transparent texture. Only sparks and fragments move. */
function makeScar() {
  const c = document.createElement('canvas');
  c.width = 960;
  c.height = 640;
  const g = c.getContext('2d');
  if (!g) return;
  g.scale(2, 2);
  g.translate(240, 160);
  g.lineJoin = 'round';
  g.save();
  g.scale(1, 0.66);
  glow(g, 0, 0, 232, '116,39,174', 0.38);
  g.restore();
  const rand = noise(918);
  for (const { edge, color, side } of banks) {
    for (let i = 1; i <= 5; i++) {
      const bands = Array.from({ length: 74 }, (_, j) => {
        const u = j / 73;
        return point(
          u,
          side * (14 + 10 * sin(17 * u + side) + i * 13 + 3 * sin(u * 23 + i * 2) + cos(u * 9) * 7),
        );
      });
      line(g, bands, ink(color, 0.34 - i * 0.054), 1.16);
    }
    for (let j = 0; j < 20; j++) {
      const path = [edge[Math.floor(rand(7, 53))]!];
      const a = side * rand(0.31, 2.37),
        length = rand(18, 70);
      for (let i = 0; i < 6; i++) {
        const [x, y] = path[i]!,
          angle = a + rand(-0.68, 0.68),
          step = length * rand(0.08, 0.27);
        path.push([x + step * cos(angle), y + step * sin(angle)]);
      }
      line(g, path, ink(color, rand(0.14, 0.55)), 1.12);
    }
    for (const [w, b] of [
      [43, 0.05],
      [22, 0.096],
      [10, 0.18],
      [6, 0.21],
      [2.5, 0.9],
    ] as const)
      line(g, edge, ink(color, b), w);
  }
  g.beginPath();
  for (const p of [...banks[0]!.edge, ...banks[1]!.edge.slice().reverse()]) g.lineTo(...p);
  g.fillStyle = '#050517ed';
  g.fill();
  for (let i = 0; i < 190; i++) {
    const [x, y] = point(rand(), rand(-12, 12));
    g.fillStyle = ink('245,191,255', rand(0.12, 0.79));
    g.fillRect(x, y, 1.3, 1.3);
  }
  for (const { edge, side } of banks) line(g, edge, side > 0 ? '#feaeff' : '#b1acff', 1.45);
  return c;
}

export function drawScar(g: Brush, t: number) {
  texture ??= makeScar();
  if (texture) g.drawImage(texture, -240, -160, 480, 320);
  const alpha = g.globalAlpha;
  g.globalCompositeOperation = 'lighter';
  for (const { edge, color, side } of banks) {
    for (const shift of [0, 0.5]) {
      const f = (t * 0.137 + shift + 0.41 * side + 1) % 1,
        idx = (side > 0 ? f : 1 - f) * 60,
        i = Math.floor(idx);
      const [x, y] = edge[i]!,
        [u, v] = edge[Math.min(60, i + 1)]!;
      const cx = x + (u - x) * (idx - i),
        cy = y + (v - y) * (idx - i);
      g.globalAlpha = alpha * sin(PI * f);
      glow(g, cx, cy, 43, color, 0.62);
      line(g, edge.slice(Math.max(0, i - 3), i + 4), '#f7d8ffdf', 2.65);
      line(
        g,
        [
          [cx - 7, cy],
          [cx + 7, cy],
        ],
        '#fff6fb',
        1.4,
      );
      line(
        g,
        [
          [cx, cy - 8],
          [cx, cy + 8],
        ],
        '#fff6fb',
        1.4,
      );
    }
  }
  for (const [u, phase, r, side] of ash) {
    const a = (phase + t * 0.125) % 1;
    const [x, y] = point(u + 0.023 * sin(t * 0.9 + phase * 25), side * (12 + 65 * a));
    g.globalAlpha = alpha * sin(a * PI) * 0.64;
    g.fillStyle = side > 0 ? '#d785ff' : '#9e94fa';
    g.beginPath();
    g.moveTo(x + r * 1.95, y - r * 0.64);
    g.lineTo(x, y + r);
    g.lineTo(x - r * 0.8, y);
    g.fill();
  }
}
