import type { DecoyMark } from './heroDecoy';
import { glowOn } from './graphicsPrefs';
import { envelope, heroLight, sat } from './heroLight';
import { smooth } from './roadClash';

const violet = '#bc8aff',
  ice = '#f1e4ff';
const ease = (t: number) => 1 - (1 - sat(t)) ** 2.5;
type Point = { x: number; y: number };
type Box = { left: number; right: number; top: number; bottom: number };

export function paintDecoy(g: CanvasRenderingContext2D, at: Point, mark: DecoyMark): void {
  const { arc, glow, line, path } = heroLight(g);
  const t = mark.age ?? 3;
  const y = -30 * ease(t / 0.72);
  function diamond(x: number, h: number, r: number, col: string, k: number, w: number, fill = 0) {
    if (k <= 0) return;
    g.beginPath();
    g.moveTo(x, h - r);
    g.lineTo(x + r, h);
    g.lineTo(x, h + r);
    g.lineTo(x - r, h);
    g.closePath();
    if (fill) {
      const alpha = g.globalAlpha;
      g.globalAlpha *= k * fill;
      g.fillStyle = col;
      g.fill();
      g.globalAlpha = alpha;
    }
    path(col, k, w);
  }
  g.save();
  g.translate(at.x, at.y);
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.setLineDash([]);
  if (t < 1.2) {
    const a = envelope(t, 0.02, 0.22, 0.69, 0.97);
    const r = 20 - 8 * smooth((t - 0.05) / 0.72);
    glow(0, 0, 48, 48, violet, envelope(t, 0, 0.25, 0.49, 1.1) * 0.52);
    for (const dir of [-1, 1]) {
      for (let n = 5; n >= 0; n--) {
        const phase = smooth((t - 0.05 - 0.05 * n) / 0.72),
          x = dir * (1 - phase) * 83;
        diamond(
          x,
          -30 * phase,
          r,
          violet,
          a * (n === 0 ? 0.85 : 0.3 * (1 - n / 6)),
          n === 0 ? 1.7 : 1.04,
          n === 0 ? 0.09 : 0.01,
        );
        if (!n) glow(x, -30 * phase, 24, 24, violet, a * 0.56);
      }
      if (glowOn() && a > 0)
        for (let j = 0; j < 20; j++) {
          const v = sat((t - j * 0.013) / 0.65),
            x = dir * (1 - v) * (44 + ((j * 33) % 57)),
            dy = Math.sin(j * 3.47) * (1 - v) * 27 - v * 30;
          line(x, dy, x + dir * (1 - v) * 7, dy, ice, a * Math.sin(v * Math.PI) * 0.92, 1);
        }
    }
    const k = envelope(t, 0.54, 0.79, 0.86, 1.19);
    glow(0, y, 76, 6, violet, k);
    glow(0, y, 12, 12, '#ffffff', k);
    glow(0, y, 4, 34, violet, k * 0.8);
    glow(0, y, 38, 38, violet, k * 0.76);
  }
  g.translate(0, y);
  if (mark.age !== undefined)
    for (let i = 0; i < 3; i++) {
      const q = sat((t - 0.66 - i * 0.215) / 1.07);
      const k = envelope(q, 0, 0.06, 0.33, 1);
      if (k <= 0) continue;
      const r = 14 + 60 * ease(q);
      diamond(0, 0, r, violet, k * 0.66, 1.05);
      for (const side of [-1, 1])
        for (const v of [-1, 1]) {
          const x = side * r,
            h = v * r;
          line(x * 0.88, h * 0.12, x * 0.61, h * 0.39, violet, k * 0.95, 1.35);
          line(x * 0.35, h * 0.65, x * 0.13, h * 0.87, ice, k * 0.67, 1);
          const f = 0.5 + 0.26 * Math.cos(t * 2.7);
          glow(x * f, h * (1 - f), 6, 6, ice, k * 0.6);
        }
    }
  const life = smooth((t - 0.63) / 0.21);
  line(0, 13, 0, 25, violet, life * 0.7, 1);
  glow(0, 0, 26, 26, violet, life * (0.43 - 0.05 * Math.cos(mark.phase * 4.6)));
  diamond(0, 0, 11, violet, life * 0.9, 1.7, 0.14);
  diamond(0, 0, 5.4, ice, life * 0.93, 1.25, 0.25);
  for (let i = 0; i < 2; i++) {
    const phase = mark.phase * 0.77 + 0.5 * i;
    const n = phase - Math.floor(phase);
    const k = life * Math.sin(n * Math.PI) * 0.86;
    arc(15 + 7 * n, -0.44, 0.88, violet, k, 1.45);
    arc(15 + 7 * n, Math.PI - 0.44, 0.88, violet, k, 1.45);
  }
  g.restore();
}

export interface DecoyTag {
  at: Point;
  text: string;
  alpha: number;
}

export function paintDecoyLabel(
  g: CanvasRenderingContext2D,
  tag: DecoyTag,
  bounds: Box,
  occupied: Box[],
): void {
  const { at, text, alpha } = tag;
  if (at.x < bounds.left || at.x > bounds.right || at.y < bounds.top || at.y > bounds.bottom)
    return;
  g.save();
  g.globalAlpha *= alpha;
  g.shadowBlur = 0;
  g.setLineDash([]);
  g.font = 'bold 12px ui-monospace, monospace';
  const w = Math.ceil(g.measureText(text).width) + 20;
  // Try below the node first, leaving its upper side free for the echo.
  let score = Infinity,
    side = 1,
    x = 0,
    y = 0;
  for (const dy of [28, 54, -38, -64])
    for (const dir of [1, -1]) {
      const left = at.x + (dir === 1 ? 35 : -35 - w),
        top = at.y + dy - 10;
      if (
        left < bounds.left ||
        left + w > bounds.right ||
        top < bounds.top ||
        top + 20 > bounds.bottom
      )
        continue;
      let overlap = 0;
      for (const b of occupied)
        overlap +=
          Math.max(0, Math.min(left + w, b.right) - Math.max(left, b.left)) *
          Math.max(0, Math.min(top + 20, b.bottom) - Math.max(top, b.top));
      if (overlap < score) {
        score = overlap;
        side = dir;
        x = left;
        y = top + 10;
      }
    }
  if (score < Infinity) {
    occupied.push({ left: x - 2, right: x + w + 2, top: y - 12, bottom: y + 12 });
    const { line } = heroLight(g);
    line(at.x + 3 * side, at.y + Math.sign(y - at.y) * 4, at.x + 25 * side, y, violet, 0.76, 1);
    line(at.x + 25 * side, y, at.x + 35 * side, y, violet, 0.9, 1);
    g.fillStyle = '#061322f5';
    g.fillRect(x, y - 10, w, 20);
    g.lineWidth = 0.8;
    g.strokeStyle = violet + '88';
    g.strokeRect(x, y - 10, w, 20);
    for (const left of [x, x + w]) line(left, y - 5, left, y + 5, violet, 0.89, 1.4);
    g.fillStyle = ice;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, x + w / 2, y + 0.9);
  }
  g.restore();
}
