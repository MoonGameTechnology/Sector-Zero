import oreTexture from '../art/terrain/ore.webp';
import { clamp, glow, noise, TAU, texture, type Brush } from './regionalBrush';
import { segmentDistance, type Region, type XY } from './regionalPlan';

const { cos, sin, hypot, floor, min } = Math;
const ore = texture(oreTexture);
interface Stone {
  x: number;
  y: number;
  r: number;
  row: number;
  phase: number;
  speed: number;
}
function localPoly(region: Region): XY[] {
  return region.sites[0]!.poly.map(([x, y]) => [
    (x - region.x) / region.scale,
    (y - region.y) / region.scale,
  ]);
}

/** A broken mineral seam, with smaller, sparser fragments across its shoulders.
 * Soft falloff beyond the border keeps a Voronoi edge out of the texture. */
export function oreDensity(poly: XY[], x: number, y: number) {
  let inside = false,
    border = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!,
      b = poly[(i + 1) % poly.length]!;
    if (a[1] > y !== b[1] > y && x < a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]))
      inside = !inside;
    border = min(border, segmentDistance(x, y, a, b));
  }
  const fade = poly.length
    ? clamp(0.5 + (inside ? border : -border) / 186)
    : clamp(1 - hypot(x, y) / 320);
  const pocket = (cx: number, cy: number, l: number, w: number, angle: number) => {
    const dx = x - cx,
      dy = y - cy,
      a = cos(angle),
      b = sin(angle);
    const u = (dx * a + dy * b) / l,
      v = (dy * a - dx * b) / w;
    return Math.exp(-0.5 * (u * u + v * v));
  };
  const strength =
    pocket(101, 113, 143, 50, -0.29) * 0.89 +
    pocket(255, -2, 101, 43, -0.91) * 0.75 +
    pocket(-135, -126, 81, 39, -0.44) * 0.67 +
    pocket(-16, 161, 92, 34, -0.53) * 0.25 +
    pocket(-49, -166, 106, 65, -0.26) * 0.14;
  const grain =
    1 + 0.088 * sin(y / 18 + x / 28) + 0.078 * cos(y / 28 - x / 17) + 0.105 * cos(y / 13 + x / 25);
  return clamp(
    (strength * grain + 0.053) *
      (0.45 + 0.55 * fade) *
      (0.38 + 0.62 * clamp(fade * 2.7)) *
      clamp((512 - hypot(x, y)) / 140),
  );
}

export function mineralField(region: Region) {
  const rand = noise(813732),
    rocks: Stone[] = [],
    poly = localPoly(region);
  // Place large hosts first. Thinning never moves a stone when the camera moves.
  const bands = [
    [4, 22, 36, 0.42],
    [14, 11, 21, 0.24],
    [44, 6, 10, 0.07],
    [104, 3, 6, 0.035],
    [250, 1, 2.9, 0.012],
  ] as const;
  for (const [count, lo, hi, threshold] of bands) {
    let placed = 0;
    for (let i = 0; i < count * 9 && placed < count; i++) {
      const x = rand(-420, 420),
        y = rand(-360, 360),
        r = rand(lo, hi),
        d = oreDensity(poly, x, y);
      if (d < threshold || rand() > d * 2.6 || hypot(x, y) < r + 32) continue;
      if (region.lanes.some(([a, b]) => segmentDistance(x, y, a, b) < r * 1.35 + 9)) continue;
      if (rocks.some((p) => (x - p.x) ** 2 + (y - p.y) ** 2 < ((p.r + r) * 1.3 + 1.6) ** 2))
        continue;
      const rich = d * rand(0.72, 1.19) + rand(-0.12, 0.1);
      const row = rich > 0.88 ? 3 : rich > 0.63 ? 2 : rich > 0.23 ? 1 : 0;
      rocks.push({
        x,
        y,
        r,
        row,
        phase: rand(0, 64),
        speed: rand(0.8, 1.56) * (rand() < 0.5 ? 1 : -1),
      });
      placed++;
    }
  }
  return rocks;
}

// Four 3D hosts, each a full turn in 64 frames. The small debris uses the same
// silhouettes without interpolation. No hull triangulation in the render loop.
function face(
  g: Brush,
  image: HTMLImageElement,
  row: number,
  frame: number,
  x: number,
  y: number,
  r: number,
) {
  const u = (frame % 16) * 96,
    v = row * 384 + (floor(frame / 16) % 4) * 96;
  g.drawImage(image, u, v, 96, 96, x - r * 1.6, y - r * 1.6, r * 3.2, r * 3.2);
}

export function drawMinerals(g: Brush, stones: Stone[], seconds: number, pixels: number) {
  const image = ore(),
    alpha = g.globalAlpha;
  for (const p of stones) {
    const size = p.r * pixels;
    if (size < 0.37) continue;
    g.globalAlpha = alpha * clamp(size / 1.35);
    if (!image || size < 1.6) {
      g.fillStyle = p.row ? '#82afbf9c' : '#7190a47c';
      g.fillRect(p.x - p.r * 0.6, p.y - p.r * 0.6, p.r * 1.2, p.r * 1.2);
      continue;
    }
    const turn = (p.phase + ((seconds * p.speed) % 64) + 64) % 64,
      f = floor(turn);
    face(g, image, p.row, f, p.x, p.y, p.r);
    if (size > 4) {
      g.globalAlpha *= turn - f;
      face(g, image, p.row, f + 1, p.x, p.y, p.r);
    }
  }
  g.globalAlpha = alpha;
}

const random = noise(87383);
const fragments = Array.from({ length: 390 }, (_, i) => {
  const radius = random(108, 410);
  return {
    a: random(0, TAU),
    radius,
    k: random(0.28, 0.55),
    drift: random(-15, 15),
    speed: 0.049 * (240 / radius) ** 1.5,
    size: random(1, 7.4) * (i % 8 === 0 ? 1.86 : 1),
    phase: random(0, 64),
    lum: random(0.57, 1),
  };
});

export function drawCrown(g: Brush, region: Region, seconds: number, pixels: number) {
  const alpha = g.globalAlpha,
    image = ore();
  glow(g, 0, 0, 328, '120,155,205', 0.13);
  for (let i = 0; i < 13; i++) {
    const r = 110 + i * 23;
    g.beginPath();
    g.ellipse(0, 0, r, r * 0.405, -0.415, 0, TAU);
    g.strokeStyle = i % 3 ? '#b6d6ee11' : '#b6d6ee2d';
    g.lineWidth = i % 3 ? 0.67 : 1.2;
    g.stroke();
  }
  const c = cos(-0.415),
    s = sin(-0.415);
  for (const p of fragments) {
    if (p.size * pixels < 0.41) continue;
    const a = p.a + seconds * p.speed,
      u = cos(a) * p.radius,
      v = sin(a) * p.radius * p.k;
    const x = c * u - s * v,
      y = s * u + c * v + p.drift;
    const light = clamp((hypot(x, y) - 47) / 66) * clamp((420 - p.radius) / 78);
    if (light <= 0) continue;
    const onLane = region.lanes.some(([a, b]) => segmentDistance(x, y, a, b) < p.size + 5);
    g.globalAlpha = alpha * light * p.lum * (onLane ? 0.2 : 1);
    if (p.size * pixels < 1.3 || !image) {
      g.fillStyle = '#bad8ee';
      g.fillRect(x, y, p.size, p.size);
    } else {
      // Blend in a pale faceted rim over the rotating silhouette.
      const f = floor(p.phase + seconds * 1.32) % 64;
      face(g, image, 0, f, x, y, p.size);
      g.globalCompositeOperation = 'lighter';
      face(g, image, 0, f, x, y, p.size);
      g.globalCompositeOperation = 'source-over';
      g.beginPath();
      for (let j = 0; j < 7; j++) {
        const angle = p.phase + seconds * p.speed * 4 + (TAU * j) / 7;
        const radius = p.size * (0.89 + 0.19 * cos(j * 2.48 + p.phase));
        g.lineTo(x + radius * cos(angle), y + 0.82 * radius * sin(angle));
      }
      g.closePath();
      g.strokeStyle = '#d2ebffb3';
      g.lineWidth = 0.86;
      g.stroke();
    }
  }
  g.globalAlpha = alpha;
}
