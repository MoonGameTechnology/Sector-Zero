import { rgba } from '../../packages/client/src/holoDraw';
import { fxBlur } from './graphicsPrefs';
import type { SpyDuty, SpySignal } from './spyDisplay';

type Pen = CanvasRenderingContext2D;
type Point = { x: number; y: number };
const TAU = Math.PI * 2;
const ice = '#60ece6',
  sky = '#81bfff',
  amber = '#ffb35a',
  violet = '#c69aff',
  red = '#ff667b';
const dutyColor: Record<SpyDuty, string> = {
  travel: ice,
  home: violet,
  wait: '#80efab',
  group: '#d3eaff',
  recon: ice,
  counter: sky,
  transfer: violet,
  strike: amber,
};
const signalColor: Record<SpySignal, string> = {
  arrive: ice,
  scan: ice,
  transfer: violet,
  strike: amber,
  guard: sky,
  alarm: red,
  fail: red,
};
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => 1 - (1 - clamp(x)) ** 3;

function path(g: Pen, points: number[], fill = false): void {
  g.beginPath();
  g.moveTo(points[0]!, points[1]!);
  for (let i = 2; i < points.length; i += 2) g.lineTo(points[i]!, points[i + 1]!);
  if (fill) {
    g.closePath();
    g.fill();
  }
  g.stroke();
}
function arc(g: Pen, r: number, a = 0, b = TAU): void {
  g.beginPath();
  g.arc(0, 0, r, a, b);
  g.stroke();
}
function ticks(g: Pen, angle: number, count: number, r: number, length: number): void {
  g.save();
  g.rotate(angle);
  g.beginPath();
  for (let i = 0; i < count; i++) {
    g.moveTo(r, 0);
    g.lineTo(r + (i % 3 ? length * 0.55 : length), 0);
    g.rotate(TAU / count);
  }
  g.stroke();
  g.restore();
}

/** The glyph also carries the state on displays with little colour contrast. */
function glyph(g: Pen, duty: SpyDuty): void {
  g.lineJoin = 'round';
  g.lineWidth = 1.45;
  if (duty === 'home' || duty === 'travel') {
    if (duty === 'home') g.rotate(Math.PI);
    path(g, [-6, -5, 0, 0, -6, 5]);
    path(g, [0, -5, 6, 0, 0, 5]);
  } else if (duty === 'counter') path(g, [0, -7, 6, -4, 5, 3, 0, 7, -5, 3, -6, -4, 0, -7]);
  else if (duty === 'transfer') {
    path(g, [-6, -2, 0, -6, 5, -2, 0, 2, -6, -2, -6, 4, 0, 7, 5, 4, 5, -2]);
    path(g, [0, 2, 0, 7]);
  } else if (duty === 'strike') {
    path(g, [2, -7, -5, 1, 0, 1, -2, 7, 6, -2, 1, -2, 2, -7]);
  } else if (duty === 'wait') {
    g.lineWidth = 2.8;
    path(g, [-2.7, -4, -2.7, 4]);
    path(g, [2.7, -4, 2.7, 4]);
  } else if (duty === 'group') {
    path(g, [-7, -2, 0, -6, 7, -2, 0, 2, -7, -2]);
    path(g, [-7, 2, 0, 6, 7, 2]);
  } else {
    path(g, [-8, 0, -4, -4, 0, -5, 4, -4, 8, 0, 4, 4, 0, 5, -4, 4, -8, 0]);
    arc(g, 1.9);
  }
}

/** Short leader and a cut-corner tag. The caller registers the exact same rectangle for taps. */
export function spyTag(
  g: Pen,
  origin: Point,
  box: Point,
  w: number,
  duty: SpyDuty,
  label: string,
  layer: number,
  progress: number | null,
  now: number,
  showLead: boolean,
  leadRadius = 17,
): void {
  const color = dutyColor[duty];
  g.save();
  g.setLineDash([]);
  g.lineJoin = 'round';
  g.lineWidth = 1;
  if (showLead) {
    const x = box.x + Math.max(12 - w / 2, Math.min(w / 2 - 12, origin.x - box.x));
    const y = box.y + (box.y > origin.y ? -11 : 11);
    const a = Math.atan2(y - origin.y, x - origin.x);
    g.strokeStyle = rgba(color, 0.58);
    path(g, [origin.x + Math.cos(a) * leadRadius, origin.y + Math.sin(a) * leadRadius, x, y]);
  }
  g.translate(box.x - w / 2, box.y);
  g.fillStyle = 'rgba(2,14,24,.94)';
  g.strokeStyle = rgba(color, 0.66);
  path(g, [0, -5, 6, -11, w, -11, w, 5, w - 6, 11, 0, 11], true);
  g.fillStyle = rgba(color, 0.12);
  g.fillRect(4, -8, 18, 16);
  g.save();
  g.translate(13, 0);
  g.strokeStyle = color;
  glyph(g, duty);
  g.restore();
  g.fillStyle = '#e5f6ff';
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillText(label, 26, 0.5);
  if (layer) {
    for (let i = 0; i < 4; i++) {
      g.fillStyle = i < layer ? ice : '#24414c';
      g.fillRect(w - 26 + 5 * i, -4.5, 3, 9);
    }
  } else if (progress !== null) {
    g.fillStyle = rgba(color, 0.22);
    g.fillRect(4, 8, w - 12, 2);
    g.fillStyle = color;
    g.fillRect(4, 8, (w - 12) * progress, 2);
  }
  if (showLead && duty !== 'wait' && duty !== 'group') {
    g.fillStyle = rgba(color, 0.68 + 0.24 * Math.sin(now / 430));
    g.fillRect(7, -11, 11, 2);
  }
  g.restore();
}

/** Narrow exhaust, always behind the agent's real heading on the road. */
export function covertWake(g: Pen, px: number, color: string, now: number): void {
  g.save();
  g.lineWidth = 1;
  for (const side of [-1, 1]) {
    const x = side * px * 0.15;
    for (let i = 0; i < 5; i++) {
      const t = (i / 5 + now / 630) % 1;
      const y = px * (0.32 + t * 1.15);
      g.strokeStyle = rgba(color, 0.78 * (1 - t));
      path(g, [x, y, x, y + 3.3 * (1 - t)]);
    }
  }
  g.restore();
}

/** Very quiet idle signal. Keep the world, roads and the first line of text legible. */
export function spyWatch(g: Pen, p: Point, duty: SpyDuty, now: number, motion: boolean, radius: number): void {
  if (duty === 'wait' || duty === 'group') return;
  g.save();
  g.translate(p.x, p.y);
  const a = motion ? now / 2100 : -0.5;
  g.strokeStyle = rgba(dutyColor[duty], 0.56);
  g.lineWidth = 1.15;
  for (let i = 0; i < 3; i++) arc(g, radius, a + (TAU / 3) * i, a + (TAU / 3) * i + 0.53);
  g.restore();
}

function brackets(g: Pen, radius: number): void {
  g.save();
  for (let i = 0; i < 4; i++) {
    path(g, [radius - 7, -radius, radius, -radius, radius, 7 - radius]);
    g.rotate(Math.PI / 2);
  }
  g.restore();
}

/** One narrow sweep of the world. Nothing outside the glyph is a detection radius. */
function scan(g: Pen, t: number, alpha: number): void {
  g.strokeStyle = rgba(ice, alpha * 0.68);
  brackets(g, 19 + 10 * (1 - ease(t * 3)));
  ticks(g, 0, 24, 21, 3);
  const a = -Math.PI * 0.6 + TAU * t;
  arc(g, 19, a - 1.5, a);
  g.rotate(a);
  for (let i = 0; i < 9; i++) {
    g.fillStyle = rgba(ice, 0.31 * alpha * (1 - i / 9));
    g.beginPath();
    g.moveTo(0, 0);
    g.arc(0, 0, 19, -0.125, 0.015);
    g.fill();
    g.rotate(-0.125);
  }
  g.rotate(9 * 0.125);
  g.strokeStyle = rgba('#cfffff', alpha);
  g.shadowColor = ice;
  g.shadowBlur = fxBlur(5);
  path(g, [0, 0, 22, 0]);
}

function guard(g: Pen, t: number, color: string, alpha: number): void {
  const r = 20 + 14 * (1 - ease(t * 2.6));
  g.fillStyle = rgba(color, alpha * 0.12);
  g.strokeStyle = rgba(color, alpha * 0.93);
  path(g, [0, -r * 1.12, r, -r * 0.68, r * 0.84, r * 0.51, 0, r * 1.22, -r * 0.84, r * 0.51, -r, -r * 0.68], true);
  if (color === red) {
    g.lineWidth = 2.8;
    g.strokeStyle = rgba('#fff4ef', alpha);
    path(g, [0, -9, 0, 3]);
    path(g, [0, 8, 0, 9]);
    return;
  }
  g.lineWidth = 0.9;
  for (let i = 0; i < 3; i++) {
    const y = -r * 0.62 + (t * 1.25 - 0.12 * i) * r;
    if (y < -r * 0.62) continue;
    const dx = r * 0.72;
    g.strokeStyle = rgba(color, alpha * (1 - i * 0.3));
    path(g, [-dx, y, 0, y + 6, dx, y]);
  }
}

function transfer(g: Pen, t: number, alpha: number): void {
  const end = -Math.PI * 0.7;
  g.strokeStyle = rgba(violet, 0.9 * alpha);
  arc(g, 19, end + 0.5, end + TAU - 0.5);
  ticks(g, -t, 18, 19, 3);
  g.rotate(end);
  for (const side of [-1, 0, 1]) {
    const y = side * 6;
    g.strokeStyle = rgba(violet, alpha * 0.38);
    path(g, [13, y, 27, y, 36, y * 1.8]);
    for (let i = 0; i < 3; i++) {
      const u = (t * 1.72 + i / 3 + side * 0.19 + 1) % 1;
      const x = 14 + u * 28;
      g.fillStyle = rgba(i === 0 ? '#f6e8ff' : violet, alpha * Math.sin(u * Math.PI));
      g.fillRect(x - 2, y * (1 + clamp((x - 27) / 10) * 0.8) - 1.5, 4, 3);
    }
  }
}

function strike(g: Pen, t: number, alpha: number): void {
  g.strokeStyle = rgba(amber, alpha);
  const r = 31 - 13 * ease(t * 4);
  for (let i = 0; i < 3; i++) {
    const a = (TAU / 3) * i - t * 0.42;
    arc(g, r, a + 0.23, a + 1.67);
  }
  if (t < 0.2) return;
  const u = (t - 0.2) / 0.8;
  g.strokeStyle = rgba(amber, alpha * (1 - u));
  g.lineWidth = 2;
  path(g, [3, -19, -6, -1, 2, -3, -4, 19, 8, -4, 1, -2, 3, -19]);
  g.lineWidth = 1.1;
  for (let i = 0; i < 15; i++) {
    const a = i * 2.4;
    const d = 13 + ease(u) * (9 + (i % 5) * 3);
    g.strokeStyle = rgba(i % 3 ? amber : '#ffebbe', alpha * (1 - u));
    path(g, [Math.cos(a) * d, Math.sin(a) * d, Math.cos(a) * (d + 4), Math.sin(a) * (d + 4)]);
  }
}

/** Triggers are owner-filtered. The animation never decides success or exposes a location. */
export function spyPulse(g: Pen, p: Point, kind: SpySignal, t: number, motion: boolean, lost: boolean): void {
  const alpha = clamp((1 - t) * 3.6);
  if (!motion) t = 0.48;
  const color = signalColor[kind];
  g.save();
  g.translate(p.x, p.y);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.lineWidth = 1.55;
  g.setLineDash([]);
  g.strokeStyle = rgba(color, alpha);
  if (kind === 'scan') scan(g, t, alpha);
  else if (kind === 'guard' || kind === 'alarm') guard(g, t, color, alpha);
  else if (kind === 'transfer') transfer(g, t, alpha);
  else if (kind === 'strike') strike(g, t, alpha);
  else if (kind === 'arrive') {
    const r = 15 + 18 * (1 - ease(t));
    brackets(g, r);
    ticks(g, Math.PI / 4, 4, r, 4);
  } else {
    brackets(g, 20 + ease(t) * 4);
    g.lineWidth = 2;
    path(g, [-12, -12, 12, 12]);
    path(g, [12, -12, -12, 12]);
  }
  g.restore();
  if (lost && kind !== 'fail') {
    g.save();
    g.strokeStyle = rgba(red, alpha);
    g.lineWidth = 2;
    g.translate(p.x - 19, p.y - 19);
    path(g, [-5, -5, 5, 5]);
    path(g, [5, -5, -5, 5]);
    g.restore();
  }
}
