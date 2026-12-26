/** Branching colonies in the rotating sphere's own coordinates. */
import { clamp, glow, ink, noise, TAU, type Brush } from './regionalBrush';
import type { XY } from './regionalPlan';

const { cos, sin, max } = Math;
const random = noise(73);
type Tip = [lon: number, lat: number, width: number, phase: number];

function colony(lon: number, lat: number, r: number, n: number) {
  const point = (x: number, y: number): XY => [lon + x / max(0.45, cos(lat + 0.42 * y)), lat + y];
  const stems: { points: Tip[]; width: number }[] = [];
  const lobes: [number, number, number][] = [];
  function grow(
    x: number,
    y: number,
    a: number,
    reach: number,
    width: number,
    primary: boolean,
    offset: number,
  ) {
    const steps = primary ? 13 : 7,
      points: Tip[] = [[...point(x, y), 1, offset]];
    const sign = random() > 0.5 ? 1 : -1;
    let heading = a;
    for (let i = 1; i <= steps; i++) {
      const f = i / steps;
      heading = 0.55 * heading + 0.45 * (a + sign * sin(5 * f) * 0.45 + random(-0.65, 0.65));
      x += (cos(heading) * reach) / steps;
      y += (sin(heading) * reach) / steps;
      points.push([...point(x, y), 1 - 0.91 * f, offset + f * reach]);
      if (primary && (i === 4 || i === 7 || i === 10))
        grow(
          x,
          y,
          heading + (i === 7 ? 1 : -1) * sign * random(0.63, 1.37),
          reach * random(0.22, 0.59),
          width * 0.48,
          false,
          offset + f * reach,
        );
    }
    stems.push({ points, width });
  }
  const phase = random(0, TAU);
  for (let i = 0; i < n; i++) {
    const a = (TAU * (i + random(0, 0.22))) / n + phase;
    grow(0, 0, a, r * random(0.84, 1.55), random(0.029, 0.051), true, 0);
    lobes.push([...point(0.245 * r * cos(a), 0.245 * r * sin(a)), r * random(0.23, 0.47)]);
  }
  return { lon, lat, r, stems, lobes, phase };
}

const nests = [
  colony(-0.72, -0.34, 0.63, 6),
  colony(0.65, 0.79, 0.51, 5),
  colony(1.63, -0.43, 0.57, 6),
  colony(2.94, 0.39, 0.62, 6),
  colony(-2.44, -0.68, 0.56, 6),
  colony(-1.55, 0.69, 0.48, 5),
];

export function drawInfection(
  g: Brush,
  c: { x: number; y: number },
  radius: number,
  spin: number,
  ms: number,
) {
  const yaw = (spin * TAU) / 12288,
    t = ms * 0.00215,
    tilt = 0.3,
    axis = -0.18;
  function project(lon: number, lat: number): [number, number, number] {
    const x = cos(lat) * sin(lon + yaw),
      z = cos(lat) * cos(lon + yaw),
      y = sin(lat),
      v = y * cos(tilt) - z * sin(tilt);
    return [
      x * cos(axis) - v * sin(axis),
      x * sin(axis) + v * cos(axis),
      y * sin(tilt) + z * cos(tilt),
    ];
  }
  g.save();
  g.translate(c.x, c.y);
  g.scale((radius * 22) / 24, (radius * 22) / 24);
  g.beginPath();
  g.arc(0, 0, 0.967, 0, TAU);
  g.clip();
  g.lineCap = 'round';
  for (const nest of nests) {
    const [x, y, z] = project(nest.lon, nest.lat);
    if (z < -0.83) continue;
    const pulse = 0.5 + 0.5 * sin(t + nest.phase),
      fade = clamp(z * 4);
    if (z > 0) {
      glow(g, x, y, nest.r * 0.95, '54,111,43', 0.64 * fade);
      for (const [lon, lat, size] of nest.lobes) {
        const [a, b, h] = project(lon, lat);
        if (h > 0) glow(g, a, b, size, '75,186,63', 0.6 * clamp(h * 5));
      }
    }
    for (const { points, width } of nest.stems) {
      // Secondary tendrils are sub-pixel on small worlds.
      if (radius < 15 && points.length < 10) continue;
      let prev = project(points[0]![0], points[0]![1]);
      for (let i = 1; i < points.length; i++) {
        const [lon, lat, taper, offset] = points[i]!,
          p = project(lon, lat);
        const v = clamp(1.9 * (prev[2] + p[2]));
        if (v > 0) {
          const beat = max(0, cos(t + nest.phase - offset * 6)) ** 5;
          const w = width * (taper + 0.12) * (0.6 + 0.4 * v);
          g.beginPath();
          g.moveTo(prev[0], prev[1]);
          g.lineTo(p[0], p[1]);
          g.lineWidth = w * 2.55;
          g.strokeStyle = ink('95,163,49', v * 0.17);
          g.stroke();
          g.lineWidth = w * (1 + beat * 0.32);
          g.strokeStyle = ink(beat > 0.55 ? '211,249,119' : '139,211,85', v * (0.69 + 0.24 * beat));
          g.stroke();
        }
        prev = p;
      }
    }
    if (z > 0) {
      glow(g, x, y, 0.256, '133,229,52', fade * (0.43 + 0.2 * pulse));
      glow(g, x, y, 0.109, '188,249,91', 0.69 * fade);
      g.fillStyle = ink('209,255,124', fade);
      g.beginPath();
      g.arc(x, y, 0.024 + 0.009 * pulse, 0, TAU);
      g.fill();
    }
  }
  g.restore();
}
