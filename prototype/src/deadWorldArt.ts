import { glowOn } from './graphicsPrefs';
import { smooth } from './roadClash';

type Pair = [number, number];
type Point = { x: number; y: number };
type Context = CanvasRenderingContext2D;
const { sin, cos, PI: pi } = Math,
  tau = pi * 2;
const step = (a: number, b: number, x: number) => smooth((x - a) / (b - a));
const xy = (a: number, r: number): Pair => [cos(a) * r, sin(a) * r];
const noise = (k: number) => {
  const x = sin(k * 37.529 + 1.79) * 6639.917;
  return x - Math.floor(x);
};
const stone = [
  '#a1b9c8',
  '#c4d8e2',
  '#8496a0',
  '#27323c',
  '#4f5c64',
  '#20252c',
  '#9daab1',
] as const;
const ember = [
  '#ff9b7c',
  '#ffe2c6',
  '#ff392c',
  '#931f21',
  '#46292e',
  '#171a25',
  '#ff9188',
] as const;

function trace(g: Context, pts: Pair[], end = false) {
  g.beginPath();
  for (const point of pts) g.lineTo(...point);
  if (end) g.closePath();
}

/** The three plates use the same cuts in reverse order on adjoining faces.
 *  Only an active fracture redraws the plates. Orbiting rocks pass behind and in front. */
function drawPlates(g: Context, red: boolean, p: number, rich: boolean) {
  const [ink, hot, glow, seam, lite, dark, wire] = red ? ember : stone;
  const cuts = red ? [-0.94, 1.5, 2.86] : [-1.42, 0.51, 2.77];
  const ball = red ? 16 : 15;
  const hotness = 1 - step(0.14, 1.07, p),
    open = 1 - (1 - step(0.036, 0.76, p)) ** 4;
  const hub: Pair = [1, -1.7];
  const angle = (i: number) => cuts[i % 3]! + (i >= 3 ? tau : 0);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.setLineDash([]);
  const stroke = (color: string, a: number, width: number) => {
    const old = g.globalAlpha;
    g.globalAlpha *= a;
    g.strokeStyle = color;
    g.lineWidth = width;
    g.stroke();
    g.globalAlpha = old;
  };
  const fill = (color: string | CanvasGradient, a = 1) => {
    const old = g.globalAlpha;
    g.globalAlpha *= a;
    g.fillStyle = color;
    g.fill();
    g.globalAlpha = old;
  };
  const aura = (x: number, y: number, radius: number, color: string, a: number) => {
    if (!rich) return;
    const bg = g.createRadialGradient(x, y, 0, x, y, radius);
    bg.addColorStop(0, color);
    bg.addColorStop(0.45, color + '61');
    bg.addColorStop(1, color + '00');
    g.beginPath();
    g.arc(x, y, radius, 0, tau);
    fill(bg, a);
  };
  function slice(i: number) {
    const a = angle(i),
      b = angle(i + 1),
      mid = (a + b) / 2;
    const d = (red ? [10, 18, 14][i]! : 5.2) * open;
    const v = xy(mid + (red ? [0.05, 0.2, -0.08][i]! : 0), d);
    g.save();
    g.translate(...v);
    g.rotate([-0.022, 0.032, -0.054][i]! * (red ? 5.8 : 2.2) * open);
    g.scale(ball / 20, ball / 20);
    const ray = (j: number) => {
      const dir = angle(j),
        [x, y] = xy(dir, 20);
      const points = [hub];
      for (let k = 1; k < 7; k++) {
        const w = k / 7,
          off = (noise((j % 3) * 999 + k * 5) - 0.5) * 3.9;
        points.push([
          hub[0] * (1 - w) + x * w - sin(dir) * off,
          hub[1] * (1 - w) + y * w + cos(dir) * off,
        ]);
      }
      points.push([x, y]);
      return points;
    };
    const left = ray(i),
      right = ray(i + 1);
    const edge = [...left.slice(1).reverse(), ...right];
    const contour = () => {
      trace(g, edge);
      g.arc(0, 0, 20, b, a, true);
      g.closePath();
    };
    const depth = xy(mid + pi, (red ? 3.6 : 2.1) * open);
    const base = edge.map<Pair>(([x, y]) => [x + depth[0], y + depth[1]]);
    trace(g, [...base, ...edge.slice().reverse()], true);
    fill(seam);
    stroke(glow, 0.76, 0.58);
    for (let k = 1; k < base.length; k++) {
      trace(g, [edge[k - 1]!, edge[k]!, base[k]!, base[k - 1]!], true);
      fill(glow, 0.15 + 0.65 * noise(k + 8 * i));
      trace(g, [edge[k]!, base[k - 1]!, base[k]!], true);
      fill(ink, noise(i * 78 + k) * 0.5);
    }
    contour();
    const bg = g.createLinearGradient(-9, -17, 8, 17);
    bg.addColorStop(0, lite);
    bg.addColorStop(0.7, dark);
    bg.addColorStop(1, '#0a111c');
    fill(bg);
    g.save();
    g.clip();
    if (red) aura(...hub, 21, glow, 0.23 + hotness * 0.58);
    if (!red) {
      // Low-poly facets around the sphere. The upper left is the lit side.
      for (let j = 0; j < 9; j++) {
        const d = a + ((b - a) * j) / 9,
          m = d + (b - a) / 9;
        const l = xy(d, 20),
          r = xy(m, 20),
          j0 = xy(d, 9 + 4 * noise(j + i)),
          j1 = xy(m, 9 + 4 * noise(j + 1 + i));
        const sun = 0.5 - 0.5 * cos(d - 0.78);
        trace(g, [l, r, j0], true);
        fill('#c4d8e2', (0.08 + 0.27 * noise(21 + j)) * sun);
        trace(g, [r, j1, j0], true);
        fill('#0d1b29', 0.06 + noise(33 + j) * 0.2);
        trace(g, [j0, j1, hub], true);
        fill('#a1b9c8', 0.03 + 0.16 * sun * noise(j + 1));
      }
    }
    g.save();
    g.rotate(0.26);
    for (const j of [0.34, 0.7, 0.92]) {
      g.beginPath();
      g.ellipse(0, 0, 20 * j, 20, 0, 0, tau);
      stroke(wire, 0.39, 0.66);
    }
    for (let j = -2; j <= 2; j++) {
      const radius = Math.sqrt(400 - 56 * j * j);
      g.beginPath();
      g.ellipse(0, j * 7.45, radius, radius * 0.19, 0, 0, pi);
      stroke(wire, 0.48, 0.68);
    }
    trace(g, [
      [0, -20],
      [0, 20],
    ]);
    stroke(wire, 0.44, 0.7);
    g.restore();
    for (let j = 0; j < 3; j++) {
      const k = [3, 9, 12][j]!,
        [x, y] = edge[k]!,
        u = mid + (j - 1) * 0.49;
      const path: Pair[] = [[x, y]];
      let m = x,
        z = y;
      for (let s = 0; s < 4; s++) {
        const dr = u + (noise(i * 78 + j * 6 + s) - 0.5) * 1.77;
        m += 2.6 * cos(dr);
        z += 2.6 * sin(dr);
        path.push([m, z]);
      }
      trace(g, path);
      stroke(glow, 0.32, 1.65);
      stroke(ink, 0.83, 0.62);
    }
    trace(g, edge);
    stroke(glow, 0.09, 8);
    stroke(glow, 0.21, 4);
    g.restore();
    contour();
    stroke(wire, 0.84, 1.02);
    g.beginPath();
    g.arc(0, 0, 18.3, a + 0.06, b - 0.06);
    stroke(wire, 0.38, 0.53);
    trace(g, edge);
    stroke(glow, 0.24, 2.55);
    stroke(hot, 0.87, 0.94);
    g.restore();
  }

  g.save();
  g.globalAlpha *= step(-0.02, 0.18, p);
  if (red) aura(0, 0, 34, glow, 0.06 + 0.27 * hotness);
  g.save();
  const scl = 1 + 0.38 * (1 - open);
  g.scale(scl, scl);
  for (let i = 0; i < 3; i++) slice(i);
  g.restore();
  if (red)
    for (let k = 1; k <= 26; k++) {
      const [x, y] = xy(noise(k + 628) * tau, (4 + noise(k + 265) * 21) * open);
      chip(g, x, y, 0.29 + 1.23 * noise(k + 118), k * 3, true, 0.78);
    }
  g.restore();
}

function chip(
  g: Context,
  x: number,
  y: number,
  w: number,
  rot: number,
  red: boolean,
  alpha: number,
) {
  const [ink, hot, glow, , , dark, wire] = red ? ember : stone;
  const h = w * 0.63;
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.globalAlpha *= alpha;
  if (w < 0.93) {
    g.fillStyle = wire;
    g.fillRect(-w, -h, 2 * w, 2 * h);
  } else {
    const points: Pair[] = [
      [-w, -h * 0.19],
      [-w * 0.57, -h],
      [w * 0.32, -h * 0.72],
      [w, h * 0.3],
      [w * 0.21, h],
      [-w * 0.53, h * 0.8],
    ];
    trace(g, points, true);
    g.fillStyle = red ? dark : '#354855';
    g.fill();
    g.lineWidth = 0.59;
    g.strokeStyle = wire;
    g.stroke();
    trace(g, [points[0]!, points[1]!, points[2]!, [0.13 * w, 0.14 * h]], true);
    g.fillStyle = ink + '85';
    g.fill();
    trace(g, [points[2]!, points[3]!, points[4]!, [0.13 * w, 0.14 * h]], true);
    g.fillStyle = glow + '4d';
    g.fill();
    trace(g, points.slice(0, 3));
    g.strokeStyle = hot + 'a6';
    g.stroke();
  }
  g.restore();
}

// Keep the expensive faceted paths out of the animation loop. The very small
// particles use a single fill, with no per-particle transform or state stack.
const rocks = new Map<number, HTMLCanvasElement>();
function fragment(
  g: Context, x: number, y: number, w: number, angle: number, red: boolean, alpha: number,
) {
  const opacity = g.globalAlpha;
  g.globalAlpha *= alpha;
  if (w < 0.93) {
    g.fillStyle = (red ? ember : stone)[6];
    g.fillRect(x - w, y - 0.65 * w, w * 2, w * 1.3);
  } else {
    const radius = Math.round(w * 2) / 2;
    const key = red ? -radius : radius;
    let rock = rocks.get(key);
    if (!rock) {
      rock = document.createElement('canvas');
      rock.width = rock.height = 40;
      const ctx = rock.getContext('2d')!;
      ctx.setTransform(4, 0, 0, 4, 20, 20);
      chip(ctx, 0, 0, radius, 0, red, 1);
      rocks.set(key, rock);
    }
    const half = (5 * w) / radius;
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.drawImage(rock, -half, -half, 2 * half, 2 * half);
    g.restore();
  }
  g.globalAlpha = opacity;
}

const orbit = Array.from({ length: 99 }, (_, i) => {
  const k = i + 1001;
  const r = noise(k * 23);
  return {
    angle: (k * 2.39996323) % tau,
    speed: 0.078 + 0.026 * noise(k),
    radius: 43 + 12 * (noise(k * 37) - 0.5),
    height: (noise(k * 51) - 0.5) * 3.2,
    width: 0.27 + 1.54 * r ** 3,
    alpha: 0.57 + r * 0.39,
  };
});

function belt(g: Context, front: boolean, time: number) {
  g.save();
  g.rotate(-0.43);
  const opacity = g.globalAlpha;
  g.strokeStyle = stone[6];
  g.lineWidth = 0.48;
  g.setLineDash([]);
  for (let j = 0; j < 3; j++) {
    const a = (front ? 0 : pi) + 0.17 + j * 0.025;
    g.beginPath();
    g.ellipse(0, 0, 39 + 4 * j, 10 + j * 1.4, 0, a, a + pi - 0.3);
    g.globalAlpha = opacity * [0.32, 0.21, 0.36][j]!;
    g.stroke();
  }
  g.globalAlpha = opacity;
  for (const rock of orbit) {
    const a = rock.angle + time * rock.speed;
    const depth = sin(a);
    if ((depth > 0) !== front) continue;
    fragment(g, rock.radius * cos(a), rock.radius * 0.27 * depth + rock.height,
      rock.width, a + 1.52, false, rock.alpha);
  }
  g.restore();
}

const sprites = new Map<number, HTMLCanvasElement>();
function sprite(red: boolean, rich: boolean, frozenBelt: boolean) {
  const key = red ? (rich ? 2 : 1) : frozenBelt ? 3 : 0;
  let image = sprites.get(key);
  if (!image) {
    image = document.createElement('canvas');
    image.width = image.height = 324;
    const g = image.getContext('2d')!;
    g.setTransform(3, 0, 0, 3, 162, 162);
    if (frozenBelt) belt(g, false, 0);
    drawPlates(g, red, 2, rich);
    if (frozenBelt) belt(g, true, 0);
    sprites.set(key, image);
  }
  return image;
}

type Province = readonly (readonly [number, number])[];
type View = { k: number; tx: number; ty: number };

// The reference field contains 60 stones and 117 dust motes. Only its orientation
// varies by world. Size and density follow the art, never a distant polygon vertex.
const fragments = Array.from({ length: 177 }, (_, i) => {
  const k = i + 1;
  return {
    k, angle: tau * noise(17 * k + 1), radius: 67 * noise(99 * k + 12),
    size: noise(13 * k + 1), spin: noise(39 * k + 3),
  };
});

function scatter(
  g: Context,
  c: Point,
  poly: Province,
  view: View,
  scale: number,
  red: boolean,
  p: number,
  time: number,
  seed: number,
) {
  let reach = 0;
  g.save();
  g.beginPath();
  for (const [x, y] of poly) {
    const dx = x * view.k + view.tx - c.x,
      dy = y * view.k + view.ty - c.y;
    g.lineTo(dx, dy);
    reach = Math.max(reach, dx * dx + dy * dy);
  }
  g.closePath();
  g.clip();
  const alpha = step(32, 95, Math.sqrt(reach)) * step(0, 0.27, p);
  if (alpha > 0) {
    g.scale(scale, scale);
    for (const { k, angle, radius, size, spin } of fragments) {
      const drift = sin(0.7 * time + k * 5 + seed);
      const spread = p >= 1.01 ? 1 : 1 - (1 - step(-0.07, 0.59 + spin * 0.42, p)) ** 2;
      const a = angle + seed + 0.018 * drift;
      const distance = ((red ? 29 : 24) + radius + drift) * spread;
      const x = cos(a) * distance;
      const y = sin(a) * distance;
      // Leave room for the name and garrison on the right.
      if (x > 40 && Math.abs(y - 4) < 14 / scale) continue;
      const width = k > 60 ? 0.26 + size * 0.52 : 0.75 + (red ? 2.35 : 3.15) * size ** 2;
      fragment(g, x, y, width, a + 4 * spin + 0.23 * drift + (1 - spread) * 3,
        red, alpha * (red ? 0.9 : 0.59) * (0.55 + 0.45 * spin));
    }
  }
  g.restore();
}

export function paintDeadWorld(
  g: Context,
  c: Point,
  scale: number,
  red: boolean,
  age: number | undefined,
  time: number,
  poly: Province | undefined,
  view: View,
  seed: number,
): void {
  const p = age === undefined ? 2 : age - 0.84;
  if (p < 0) return;
  const rich = glowOn();
  g.save();
  g.translate(c.x, c.y);
  if (poly && poly.length > 2 && scale > 0.55) scatter(g, c, poly, view, scale, red, p, time, seed);
  g.scale(scale, scale);
  if (red && p < 1.07) drawPlates(g, true, p, rich);
  else {
    const moving = !red && time > 0 && scale > 0.55;
    if (moving) belt(g, false, time);
    g.drawImage(sprite(red, rich, !red && !moving), -54, -54, 108, 108);
    if (moving) belt(g, true, time);
  }
  g.restore();
}
