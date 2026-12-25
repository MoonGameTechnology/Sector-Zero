/** A single outward wave at the planet, under the map glyphs. All lengths are in screen pixels. */
import { rgba } from '../../packages/client/src/holoDraw';
import { smooth } from './roadClash';

const TAU = 2 * Math.PI;
const WHITE = '#fff7e2',
  AMBER = '#ffb887',
  CORAL = '#ff7567',
  RED = '#ff3c32';
type Canvas = CanvasRenderingContext2D;

function envelope(t: number, attack: number, hold: number, end: number): number {
  return smooth(t / attack) * (1 - smooth((t - hold) / (end - hold)));
}

function flare(g: Canvas, w: number, h: number, color: string, alpha: number): void {
  if (alpha < 0.002) return;
  g.save();
  g.scale(w, h);
  const light = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  light.addColorStop(0, rgba(color, alpha));
  light.addColorStop(0.12, rgba(color, alpha * 0.73));
  light.addColorStop(0.26, rgba(color, alpha * 0.39));
  light.addColorStop(0.57, rgba(color, alpha * 0.14));
  light.addColorStop(1, rgba(color, 0));
  g.fillStyle = light;
  g.fillRect(-1, -1, 2, 2);
  g.restore();
}

function rim(g: Canvas, r: number, start: number, end: number, alpha: number, glow: boolean): void {
  if (alpha <= 0) return;
  g.beginPath();
  g.arc(0, 0, r, start, end);
  if (glow) {
    g.lineWidth = 7;
    g.strokeStyle = rgba(RED, alpha * 0.27);
    g.stroke();
  }
  g.lineWidth = 1.8;
  g.strokeStyle = rgba(CORAL, alpha * 0.91);
  g.stroke();
  g.lineWidth = 0.76;
  g.strokeStyle = rgba(WHITE, alpha * 0.9);
  g.stroke();
}

function dash(
  g: Canvas,
  angle: number,
  r: number,
  length: number,
  color: string,
  width: number,
): void {
  const x = Math.cos(angle),
    y = Math.sin(angle);
  g.beginPath();
  g.moveTo(x * r, y * r);
  g.lineTo(x * (r + length), y * (r + length));
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke();
}

function sparks(g: Canvas, radius: number, t: number): void {
  for (let i = 0; i < 32; i++) {
    // Stable variation across frames, without touching the game's random stream.
    const seed = (i * 17.331) % 1;
    const age = t - ((i * 7.153) % 1) * 0.12;
    const light = envelope(age, 0.04, 0.12, 0.43 + seed * 0.29);
    if (!light) continue;
    const r = radius - 5 + (1 - Math.exp(-4.2 * age)) * (12 + seed * 23) * 0.81;
    dash(
      g,
      0.26 + i * 2.39996,
      r,
      (1 + 3 * seed) * light,
      rgba(i % 3 ? AMBER : WHITE, light * 0.89),
      0.55 + seed * 0.77,
    );
  }
}

export function paintPlanetClash(
  g: Canvas,
  center: { x: number; y: number },
  radius: number,
  age: number,
  glow: boolean,
): void {
  const t = age / 1000;
  const full = radius >= 34;
  const visibility = envelope(t, 0.085, 0.38, 1.15);
  const r = 8 + (radius - 5) * (1 - Math.max(0, 1 - t / 1.05) ** 1.68);
  g.save();
  g.translate(center.x, center.y);
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  g.setLineDash([]);
  if (glow && full) {
    const flash = envelope(t, 0.055, 0.14, 0.42);
    flare(g, 26, 26, CORAL, 0.83 * flash);
    flare(g, 38, 1.4, WHITE, 0.78 * flash);
    flare(g, radius * 1.35, radius * 1.35, RED, 0.34 * visibility);
    flare(g, radius + 10, 2.1, AMBER, envelope(t, 0.045, 0.095, 0.46));
    flare(g, 22, 22, WHITE, 0.55 * envelope(t, 0.035, 0.075, 0.22));
  }
  rim(g, r, 0, TAU, visibility, glow);
  if (full && r > 19 && visibility > 0) {
    if (glow) {
      const wake = g.createRadialGradient(0, 0, r - 17, 0, 0, r);
      wake.addColorStop(0, rgba(RED, 0));
      wake.addColorStop(0.97, rgba(RED, 0.22 * visibility));
      wake.addColorStop(1, rgba(AMBER, 0.48 * visibility));
      g.fillStyle = wake;
      g.fill();
    }
    rim(g, r - 7, 0, TAU, visibility * 0.35, false);
  }
  if (full && visibility > 0) {
    for (let i = 0; i < 32; i++) {
      const major = i % 4 === 0;
      dash(
        g,
        (TAU * i) / 32,
        r + 3,
        major ? 5 : 2,
        rgba(major ? AMBER : CORAL, 0.74 * visibility),
        major ? 1.55 : 0.7,
      );
    }
  }
  if (full && t > 0.52) {
    sparks(g, radius, t - 0.52);
    for (let i = 0; i < 3; i++) {
      const a = t * 0.35 + (TAU * i) / 3;
      rim(g, radius, a - 0.27, a + 0.27, envelope(t - 0.58, 0.19, 0.28, 0.8) * 0.69, glow);
    }
  }
  g.restore();
}
