/** Single contact impulse. These paths live only during the first 1.45 seconds. */
import { rgba } from '../../packages/client/src/holoDraw';
import { fxBlur, glowOn } from './graphicsPrefs';
import { smooth } from './roadClash';

type Context = CanvasRenderingContext2D;
const tau = Math.PI * 2;
const clamp = (t: number) => Math.max(0, Math.min(1, t));
const envelope = (t: number, attack: number, decay: number, end: number) =>
  smooth(t / attack) * (1 - smooth((t - decay) / (end - decay)));
function line(g: Context, xy: number[], color: string, w = 1) {
  g.strokeStyle = color;
  g.lineWidth = w;
  g.beginPath();
  g.moveTo(xy[0]!, xy[1]!);
  for (let i = 2; i < xy.length; i += 2) g.lineTo(xy[i]!, xy[i + 1]!);
  g.stroke();
}
function arc(g: Context, x: number, y: number, r: number, color: string, w: number) {
  g.beginPath();
  g.strokeStyle = color;
  g.lineWidth = w;
  g.arc(x, y, r, 0, tau);
  g.stroke();
}
function dot(g: Context, x: number, y: number, r: number, col: string) {
  g.fillStyle = col;
  g.beginPath();
  g.arc(x, y, r, 0, tau);
  g.fill();
}
function glow(g: Context, x: number, y: number, r: number, col: string, a: number) {
  if (!glowOn() || r < 0.1 || a <= 0) return;
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  for (const [k, l] of [
    [0, 1],
    [0.18, 0.54],
    [0.44, 0.19],
    [0.71, 0.045],
    [1, 0],
  ] as const)
    gr.addColorStop(k, rgba(col, a * l));
  g.fillStyle = gr;
  g.fillRect(x - r, y - r, 2 * r, 2 * r);
}
function flare(g: Context, x: number, y: number, w: number, h: number, col: string, a: number) {
  if (w <= 0 || h <= 0) return;
  g.save();
  g.translate(x, y);
  g.scale(w / h, 1);
  glow(g, 0, 0, h, col, a);
  g.restore();
}
export function paintRoadClash(
  g: Context,
  center: { x: number; y: number },
  axis: number,
  age: number,
): void {
  if (age >= 1450) return;
  const k = age / 1000;
  g.save();
  g.translate(center.x, center.y);
  impulse(g, k);
  if (k >= 0.245) frame(g, k, axis);
  g.restore();
}
function impulse(g: Context, k: number) {
  // One local wave. The brackets emerge from its circumference as the ships separate.
  g.save();
  g.globalCompositeOperation = 'lighter';
  const fl = envelope(k, 0.064, 0.125, 0.51);
  const w = 1 - (1 - clamp(k / 1.29)) ** 2.25,
    r = 4 + w * 62;
  const alpha = envelope(k, 0.082, 0.405, 1.29);
  flare(g, 0, 0, 110, 4.2, '#ff7547', 0.65 * fl);
  glow(g, 0, 0, 44, '#ff572a', 0.51 * fl);
  glow(g, 0, 0, 11, '#ffefa9', 0.93 * fl);
  dot(g, 0, 0, 3.8 * fl, rgba('#fff4db', fl));
  if (alpha > 0) {
    const ring = g.createRadialGradient(0, 0, 0, 0, 0, r + 3.5);
    ring.addColorStop(0, '#ff522200');
    ring.addColorStop(0.7, '#ff522200');
    ring.addColorStop(0.9, rgba('#ff6125', 0.116 * alpha));
    ring.addColorStop(1, '#ff522200');
    g.fillStyle = ring;
    g.fillRect(-75, -75, 150, 150);
    g.shadowColor = '#ef5523';
    g.shadowBlur = fxBlur(7);
    arc(g, 0, 0, r, rgba('#ff824e', alpha * 0.94), 1.52);
    arc(g, 0, 0, r - 2.85, rgba('#ffb473', alpha * 0.58), 0.76);
    g.shadowBlur = 0;
    for (let i = 0; i < 16; i++) {
      const ang = i * 2.399 + 0.35,
        v = (r - 3) * (0.64 + (0.34 * (i % 9)) / 8),
        h = (1 - w) * 7 + 1.6;
      const a = alpha * (1 - smooth((k - 0.22) / 0.46));
      if (!a) break;
      const x = Math.cos(ang),
        y = Math.sin(ang);
      line(
        g,
        [v * x, v * y, (v + h) * x, (v + h) * y],
        rgba(i % 3 ? '#ffa067' : '#ffeeb9', a * 0.84),
        i % 4 ? 1 : 1.55,
      );
    }
  }
  g.restore();
}
function frame(g: Context, k: number, axis: number) {
  const seal = smooth((k - 0.325) / 0.492);
  const settle = Math.sin(clamp((k - 0.69) / 0.26) * Math.PI);
  const fade = smooth((k - 1.0) / 0.46);
  const sizeX = 34 - 21 * seal - 1.55 * settle + 3.7 * fade,
    sizeY = 22 - 9 * smooth((k - 0.53) / 0.287) - 1.1 * settle + 3.7 * fade;
  const opacity = envelope(k - 0.245, 0.165, 0.756, 1.205);
  g.save();
  g.globalAlpha = opacity;
  g.rotate(axis);
  const arm = 5.5 + seal * 2.7;
  for (const xDir of [-1, 1])
    for (const yDir of [-1, 1]) {
      g.save();
      g.scale(xDir, yDir);
      g.translate(sizeX, sizeY);
      g.shadowColor = '#ff4026';
      g.shadowBlur = fxBlur(6);
      line(g, [-arm - 1, 0, -1.7, 0, 0, -1.7, 0, -arm], '#ff715d', 1.9);
      g.shadowBlur = 0;
      line(g, [-arm + 1, -2.8, -3.2, -2.8, -2.8, -3.2, -2.8, -arm + 1.4], '#ffdeae', 0.84);
      g.restore();
    }
  for (const sign of [-1, 1]) {
    line(g, [0, sign * (sizeY + 4), 0, sign * (sizeY - 2)], rgba('#ff9273', 0.9), 1.12);
  }
  const born = smooth((k - 0.45) / 0.34);
  if (born > 0) {
    g.globalAlpha = born * opacity;
    glow(g, 0, 0, 16, '#fc532a', 0.52);
    g.rotate(Math.PI / 4);
    const b = 2 + 4 * born;
    g.strokeStyle = '#ffae87';
    g.lineWidth = 1.42;
    g.strokeRect(-b, -b, b * 2, b * 2);
    dot(g, 0, 0, 1.85, '#ffe9ba');
  }
  g.restore();
}
