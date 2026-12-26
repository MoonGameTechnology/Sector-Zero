import veilTexture from '../art/terrain/veil.webp';
import { glow, ink, line, noise, TAU, texture, type Brush } from './regionalBrush';
import type { Region, XY } from './regionalPlan';

const { sin, cos, hypot } = Math;
const random = noise(382701);
const stars = Array.from({ length: 470 }, () => ({
  x: random(-241, 241),
  y: random(-241, 241),
  size: random(0.35, 1.3),
  light: random(0.065, 0.42),
}));
const clusters = [
  [-29, 17, 1.32, true],
  [9, -42, 1.05, false],
  [46, 27, 1.15, false],
  [66, -34, 1.06, true],
  [-69, -56, 0.87, false],
  [-13, 78, 1.4, true],
  [-133, 8, 1, true],
  [74, 90, 0.63, false],
] as const;

/** Two apparent positions per source on opposite sides of the optical axis.
 * Magnification stretches only the starlight. No bending of the map projection. */
function reflections(g: Brush, t: number) {
  const dx = 8.5 * sin(t - 0.42),
    dy = 6 * cos(t + 0.43);
  g.lineCap = 'round';
  g.strokeStyle = ink('166,211,239', 0.074);
  g.lineWidth = 0.85;
  g.beginPath();
  for (const s of stars) {
    const x = s.x + dx * 0.42,
      y = s.y + dy * 0.53,
      d = hypot(x, y);
    if (d > 225 || d < 14) continue;
    const r = (d + Math.sqrt(d * d + 4 * 132 * 132)) * 0.5;
    const a = Math.atan2(y, x);
    const angle = (s.size * (s.light + 0.76)) / d;
    g.moveTo(r * cos(a), r * sin(a));
    g.arc(0, 0, r, a, a + angle);
    if (d < 120) {
      g.moveTo((d - r) * cos(a), (d - r) * sin(a));
      g.arc(0, 0, r - d, a + Math.PI, a + Math.PI + angle);
    }
  }
  g.stroke();
  for (const [x, y, size, warm] of clusters) {
    const d = hypot(x + dx, y + dy);
    const color = warm ? '229,184,139' : '145,197,237';
    for (const sign of [-1, 1]) {
      const r = (sign * d + Math.sqrt(d * d + 4 * 132 * 132)) * 0.5;
      const a = Math.atan2(y + dy, x + dx) + (sign < 0 ? Math.PI : 0);
      const span = (size * 10) / d;
      const strength = sign > 0 ? 0.45 : 0.31;
      const cx = r * cos(a),
        cy = r * sin(a);
      glow(g, cx, cy, 17 * size, color, strength * 0.46);
      for (let n = 0; n < 3; n++) {
        const w = [10, 4, 1.6][n]! * size;
        const l = span * (1 - 0.28 * n);
        const grad = g.createLinearGradient(
          cx + r * l * sin(a),
          cy - r * l * cos(a),
          cx - r * l * sin(a),
          cy + r * l * cos(a),
        );
        grad.addColorStop(0, ink(color, 0));
        grad.addColorStop(0.5, ink(color, strength * [0.16, 0.33, 0.92][n]!));
        grad.addColorStop(1, ink(color, 0));
        g.strokeStyle = grad;
        g.lineWidth = w;
        g.beginPath();
        g.arc(0, 0, r, a - l, a + l);
        g.stroke();
      }
      for (let i = 0; i < 7; i++) {
        const start = a + span * (i - 3) * 0.22;
        g.beginPath();
        g.arc(0, 0, r + 2.4 * sin(13 * i), start, start + 0.013);
        g.strokeStyle = ink('231,238,240', strength * 0.86);
        g.lineWidth = size;
        g.stroke();
      }
    }
  }
}

/** Selected settings: coordinate mesh 100%, reflected stars 45%, no arc layer. */
export function drawLens(g: Brush, seconds: number) {
  const t = (seconds * TAU) / 12,
    phase = sin(t),
    phase2 = cos(t);
  const alpha = g.globalAlpha;
  g.save();
  g.globalCompositeOperation = 'lighter';
  reflections(g, t);
  g.globalAlpha = alpha * 0.79;
  g.rotate(-0.44);
  const blue = '110,180,216';
  const fill = g.createRadialGradient(0, 0, 26, 0, 0, 337);
  for (const [u, a] of [
    [0, 0.015],
    [0.24, 0.32],
    [0.42, 0.245],
    [0.76, 0.116],
    [1, 0],
  ] as const)
    fill.addColorStop(u, ink(blue, a));
  function project(u: number, v: number): XY {
    const d2 = u * u + v * v,
      w = Math.exp(-d2 / 23900),
      q = Math.exp(-d2 / 7100);
    const p = 1 + w * (0.52 + 0.08 * phase) - 0.2 * q;
    const x = u * p,
      y = v * p * 0.78 + 49 * w + 42 * q * (0.95 + 0.13 * phase),
      z = 0.056 * w * phase2;
    return [x + y * z, y - x * z];
  }
  g.strokeStyle = fill;
  g.fillStyle = fill;
  for (let k = -13; k <= 13; k++) {
    const lat = k * 29;
    g.beginPath();
    for (let i = -48; i <= 48; i++) g.lineTo(...project(lat, i * 9));
    g.moveTo(...project(-432, lat));
    for (let i = -47; i <= 48; i++) g.lineTo(...project(i * 9, lat));
    g.lineWidth = k % 4 === 0 ? 1.38 : 0.97;
    g.stroke();
    if (k % 2 === 0)
      for (let l = -6; l <= 6; l++) {
        const [x, y] = project(lat, l * 58);
        g.fillRect(x - 1, y - 1, 2.2, 2.2);
      }
  }
  const tone = g.createLinearGradient(-148, 0, 148, 0);
  tone.addColorStop(0, ink(blue, 0));
  tone.addColorStop(0.5, ink(blue, 0.4));
  tone.addColorStop(1, ink(blue, 0));
  g.beginPath();
  g.ellipse(0, 24 + 3 * phase2, 142, 96 + phase * 5.5, 0, 0, TAU);
  g.lineWidth = 1.45;
  g.strokeStyle = tone;
  g.stroke();
  g.restore();
}

const mist = texture(veilTexture);
const streaks = Array.from(
  { length: 400 },
  () => [random(-425, 425), random(-1, 1), random(2, 22), random(0, TAU)] as const,
);

function veilMask(g: Brush, region: Region) {
  for (const p of region.sites) {
    const x = (p.x - region.x) / region.scale,
      y = (p.y - region.y) / region.scale;
    const r = p.size / region.scale;
    const fade = g.createRadialGradient(x, y, 0.23 * r, x, y, r * 0.84);
    fade.addColorStop(0, '#fff');
    fade.addColorStop(0.53, '#ffffffdb');
    fade.addColorStop(1, '#fff0');
    g.fillStyle = fade;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  // Fade along the charted routes, including real forks.
  g.globalCompositeOperation = 'destination-out';
  for (const path of region.lanes) line(g, path, '#0005', 5);
}

function folds(g: Brush, t: number) {
  const trail = g.createLinearGradient(-480, 0, 480, 0);
  ['#69799a00', '#8783aeaa', '#7876a854', '#aaa2d7a2', '#626f9700'].forEach((color, i) =>
    trail.addColorStop(i / 4, color),
  );
  g.strokeStyle = trail;
  for (let j = 0; j < 4; j++) {
    const phi = t + j * 1.78;
    for (let n = 0; n < 16; n++) {
      const k = n / 15,
        h = k - 0.5;
      g.beginPath();
      for (let i = 0; i <= 83; i++) {
        const a = i / 83;
        const wave = sin(a * 8.6 + phi) * 57 + sin(a * 15.3 + 1.6 * j - t) * 22;
        const flow = sin(a * 12.7 - phi - 0.47) * h;
        const x = -456 + a * 970 + 26 * h * cos(a * 9 + phi) + 17 * sin(a * 12 + j + k * 0.48 + t);
        const y =
          -206 +
          125 * j +
          (a - 0.46) * (j === 2 ? -86 : 115) +
          wave +
          flow * 66 +
          h * 93 +
          sin(a * 17.4 + j + t * 2 + k * 1.54) * 13;
        g.lineTo(x, y);
      }
      g.globalAlpha = 0.65 * (0.25 + 0.116 * cos(h * 4.85)) * (0.9 + 0.1 * sin(n * 71 + j));
      g.lineWidth = n % 5 === 0 ? 1.47 : 1.04;
      g.stroke();
      if (n % 4 === 0) {
        g.globalAlpha = 0.65 * 0.044;
        g.lineWidth = 13;
        g.stroke();
      }
    }
  }
  g.globalAlpha = 0.2;
  g.beginPath();
  for (const [x0, b, l, ph] of streaks) {
    const x = x0 + sin(t + ph) * 18;
    const y =
      125 * Math.floor((ph * 4) / TAU) -
      183 -
      0.19 * x +
      43 * sin(x * 0.007 + ph + t) +
      24 * sin(x * 0.012 - t) +
      60 * b * Math.abs(b);
    g.moveTo(x, y);
    g.lineTo(x + l, y + l * (-0.19 + 0.3 * cos(x * 0.007 + ph + t)));
  }
  g.lineWidth = 1.15;
  g.stroke();
}

function buffer() {
  const c = document.createElement('canvas');
  c.width = 960;
  c.height = 720;
  const g = c.getContext('2d');
  if (g) g.translate(480, 360);
  return g;
}

/** One bounded pair of surfaces for the whole veil, drawn across the shared boundary.
 * The noise texture contains the 45% mist component of the selected mix. */
export function makeVeil(region: Region) {
  const mask = buffer(),
    layer = buffer();
  if (!mask || !layer) return;
  veilMask(mask, region);
  let frame = -1;
  return (g: Brush, seconds: number) => {
    const image = mist(),
      step = Math.floor(seconds * 20);
    if (step !== frame) {
      const t = (step * TAU) / 240;
      layer.clearRect(-480, -360, 960, 720);
      layer.save();
      if (image) layer.drawImage(image, -525 + 38 * cos(t), -411 + 29 * sin(t), 1050, 825);
      layer.globalCompositeOperation = 'screen';
      folds(layer, t);
      layer.globalCompositeOperation = 'destination-in';
      layer.globalAlpha = 1;
      layer.drawImage(mask.canvas, -480, -360);
      layer.restore();
      if (image) frame = step;
    }
    g.drawImage(layer.canvas, -480, -360);
  };
}
