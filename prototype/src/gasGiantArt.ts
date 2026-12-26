import { clamp, TAU, worldArtSeed, type Brush } from './regionalBrush';
import { WIDTH, HEIGHT, type PlanetNoise } from './planetTexture';

const { abs, sin, cos, atan2, exp, sqrt, round, PI } = Math;
const looks = ['gasBands', 'gasVortex', 'gasRings'] as const;
export type GasSurface = (typeof looks)[number];

export function gasVariant(
  mapId: string | undefined,
  node: { id: string; x: number; y: number },
): GasSurface {
  return looks[worldArtSeed(mapId, node) % looks.length]!;
}

function atmosphere(speed: number) {
  const channel = () => new Uint8ClampedArray(WIDTH * HEIGHT);
  return { red: channel(), green: channel(), blue: channel(), speed };
}

const wrap = (x: number) => x - round(x);
const gauss = (x: number) => exp(-x * x);
const smooth = (x: number) => x * x * (3 - 2 * x);

// Storm centres and radii in fractions of a revolution and pole-to-pole span.
const jets = [
  [0.411, 0.64, 0.087, 0.068],
  [0.108, 0.482, 0.065, 0.052],
  [0.727, 0.563, 0.082, 0.064],
  [0.886, 0.711, 0.039, 0.037],
  [0.535, 0.355, 0.043, 0.037],
  [0.305, 0.416, 0.024, 0.021],
  [0.847, 0.32, 0.052, 0.045],
] as const;
const curls = [
  [0.384, 0.503, 0.046, 0.048, 1],
  [0.49, 0.355, 0.063, 0.048, -1],
  [0.576, 0.676, 0.048, 0.043, 1],
  [0.272, 0.66, 0.041, 0.039, -1],
  [0.143, 0.448, 0.05, 0.04, 1],
  [0.88, 0.628, 0.06, 0.052, 1],
  [0.77, 0.354, 0.053, 0.04, -1],
  [0.68, 0.504, 0.033, 0.031, 1],
  [0.432, 0.717, 0.021, 0.022, 1],
  [0.03, 0.71, 0.031, 0.028, -1],
] as const;
// Bake the three atmospheres together using the same turbulence field.
export function gasAtmospheres({ field }: PlanetNoise) {
  const gasBands = atmosphere(0.63),
    gasVortex = atmosphere(0.36),
    gasRings = atmosphere(1.18);
  const noise = (x: number, y: number, period: number) =>
    field(x / period, (2 * y) / period, period, 0);

  for (let j = 0; j < HEIGHT; j++)
    for (let i = 0; i < WIDTH; i++) {
      const k = j * WIDTH + i,
        x = i / WIDTH,
        y = j / HEIGHT;
      const n = (f: number, t = 0) => field(x, y, f, t);
      const a = n(8, 51),
        b = n(16, 28),
        c = n(32, 19),
        e = n(64, 71),
        f = n(128, 12),
        g = n(256, 123);
      const grain = 0.3 * e + 0.33 * f + 0.32 * g;
      const rough = 0.012 * a + 0.006 * b + 0.003 * c + 0.0017 * e + 0.0008 * f;

      // Warp narrow, alternating bands around counter-rotating eddies.
      let u = x + 0.01 * a + 0.002 * e,
        v = y + rough;
      for (const [vx, vy, rx, ry, sign] of curls) {
        const dx = wrap(x - vx) / rx,
          dy = (y - vy) / ry;
        const d = dx * dx + dy * dy;
        if (d > 4.5) continue;
        const ang = sign * 5.8 * exp(-d * 1.33);
        u += rx * (dx * cos(ang) - dy * sin(ang) - dx);
        v += ry * (dx * sin(ang) + dy * cos(ang) - dy);
      }
      const wav = noise(u * 8, v * 39, 8);
      const lane = v + 0.006 * wav + 0.0013 * noise(u * 32, v * 189, 32);
      const lace =
        noise(u * 8, lane * 120, 8) * 0.47 +
        noise(u * 32, lane * 258, 32) * 0.37 +
        noise(u * 64, lane * 391, 64) * 0.16;
      const fine =
        sin(lane * TAU * 80 + 1.6 * wav) * 0.48 + sin(lane * TAU * 156 + 1.31 * lace) * 0.25;
      const stripe =
        0.51 +
        0.26 * cos(lane * TAU * 7 - 0.52) +
        0.085 * sin(lane * TAU * 16) +
        0.095 * wav +
        0.23 * lace +
        0.063 * fine +
        0.083 * grain;
      const belt = smooth(clamp((stripe - 0.165) * 1.59)),
        cloud = clamp((stripe - 0.48) * 2.5);
      const teal = clamp(0.5 + 0.43 * sin(lane * TAU * 2.7 + 0.61) + 0.14 * b);
      const shadow = clamp(1.25 - 1.11 * abs(v - 0.51));
      const streak = gauss(wrap(lane * 13 - 0.3) / 0.056) * 0.53;
      gasBands.red[k] = (22 + 130 * belt + 45 * cloud + 34 * streak - 49 * teal) * shadow;
      gasBands.green[k] = (36 + 98 * belt + 46 * cloud + 31 * streak + 28 * teal) * shadow;
      gasBands.blue[k] = (51 + 61 * belt + 44 * cloud + 38 * streak + 54 * teal) * shadow;

      // A warm eye, spiral wall and deflected jet stream for each large vortex.
      let stream = y + 0.61 * rough,
        whorl = 0,
        wall = 0,
        spot = 0,
        eddy = 0,
        plume = 0;
      for (const [cx, cy, rx, ry] of jets) {
        const dx = wrap(x - cx) / rx,
          dy = (y - cy) / ry;
        if (abs(dx) > 2.13 || abs(dy) > 2.12) continue;
        const r = sqrt(dx * dx + dy * dy);
        if (r > 2.12) continue;
        const theta = atan2(dy, dx) + 5.7 * exp(-0.65 * r * r);
        const w = r + 0.078 * c + 0.041 * e + 0.029 * grain + 0.03 * sin(theta * 3 + 12 * r);
        stream -= ry * dy * gauss(r / 1.26) * 0.96;
        const spiral = cos(2 * theta + 11 * w + 1.14 * e + 0.7 * g);
        const cloudBand = sin(w * 23 + 1.1 * spiral + 1.6 * grain);
        const outer = gauss((w - 1.12) / 0.41);
        const inner = smooth(clamp((0.99 - w) / 0.51));
        const core = gauss(w / 0.456);
        const rim = gauss((w - 0.9) / 0.154);
        const strength = inner + 0.66 * outer;
        if (strength > whorl) {
          whorl = strength;
          wall = clamp(
            0.74 * rim + 0.17 * cloudBand * outer + 0.37 * outer + 0.24 * spiral * outer,
          );
          spot = inner;
          eddy = core;
          plume = clamp(0.47 + 0.33 * spiral + 0.19 * cloudBand + 0.17 * grain);
        }
      }
      const bands = clamp(
        0.47 +
          0.23 * sin(stream * TAU * 9 + 1.1) +
          0.14 * cos(stream * TAU * 18) +
          0.21 * noise(x * 8, stream * 87, 8) +
          0.22 * noise(x * 16, stream * 208, 16) +
          0.11 * grain,
      );
      const cooler = 0.5 + 0.5 * cos(stream * TAU * 4 + 1);
      gasVortex.red[k] =
        (69 + 105 * bands - 38 * cooler) * (1 - spot) +
        (212 + 59 * plume - 132 * eddy) * spot +
        109 * wall;
      gasVortex.green[k] =
        (30 + 90 * bands + 5 * cooler) * (1 - spot) +
        (52 + 65 * plume - 57 * eddy) * spot +
        123 * wall;
      gasVortex.blue[k] =
        (38 + 47 * bands + 34 * cooler) * (1 - spot) +
        (25 + 18 * plume - 17 * eddy) * spot +
        112 * wall;

      // Softer high-altitude haze on the ringed world.
      const ice = y + rough * 0.5 + 0.002 * wav;
      const mild = clamp(
        0.55 +
          0.27 * sin(ice * TAU * 3.1 - 0.6) +
          0.121 * cos(ice * TAU * 9) +
          0.13 * lace +
          0.085 * grain +
          0.038 * fine,
      );
      const north = clamp(0.32 + 0.45 * sin(ice * TAU * 1.99 + 0.7));
      const wisp =
        0.7 * gauss((ice - 0.473) / 0.014) +
        0.5 * gauss((ice - 0.626) / 0.011) +
        0.36 * gauss((ice - 0.7) / 0.023);
      gasRings.red[k] = 21 + 63 * mild + 27 * north + 46 * wisp;
      gasRings.green[k] = 44 + 122 * mild + 22 * north + 39 * wisp;
      gasRings.blue[k] = 92 + 126 * mild - 19 * north + 35 * wisp;
    }
  return { gasBands, gasVortex, gasRings };
}

// Different latitudes drift relative to the wire grid. Reuse the same row
// offsets across planets without updating an atmosphere while it is paused.
const wind = new Float32Array(HEIGHT);
let windFrame = -1;
export function gasWind(frame: number) {
  if (windFrame !== frame) {
    const t = (frame * TAU) / WIDTH;
    for (let j = 0; j < HEIGHT; j++) {
      const y = j / HEIGHT;
      wind[j] = 2 * sin(t + 2.7 * y) * sin(TAU * 4 * y) + 0.9 * cos(2 * t - 7 * y);
    }
    windFrame = frame;
  }
  return wind;
}

const bands = [
  [1.14, 1.22, 0.23],
  [1.22, 1.27, 0.64],
  [1.276, 1.31, 0.86],
  [1.312, 1.36, 0.63],
  [1.395, 1.45, 0.57],
  [1.47, 1.505, 0.37],
] as const;

// Paint the far half before the globe so the limb occludes it.
export function drawGasRings(g: Brush, r: number, frame: number, front: boolean) {
  g.save();
  g.rotate(-0.18);
  const ry = sin(0.3),
    R = r * 1.506;
  if (front) {
    g.save();
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.clip();
    g.beginPath();
    g.ellipse(0.03 * r, 0.107 * r, 1.31 * r, 0.37 * r, 0, PI, TAU);
    g.lineWidth = r * 0.067;
    g.strokeStyle = '#0111208a';
    g.stroke();
    g.restore();
  }
  const sheen = g.createLinearGradient(-R, 0, R, 0);
  sheen.addColorStop(0, '#a4d6e8');
  sheen.addColorStop(0.12, '#fcfff0');
  sheen.addColorStop(0.38, front ? '#e7fcff' : '#99c9dd');
  sheen.addColorStop(0.83, front ? '#9cb4c7' : '#39495b');
  sheen.addColorStop(1, '#c6f7ed');
  g.strokeStyle = sheen;
  const opacity = g.globalAlpha;
  g.save();
  g.scale(1, ry);
  for (const [lo, hi, a] of bands) {
    g.lineWidth = Math.max(0.38, (hi - lo) * r);
    g.globalAlpha = opacity * (front ? Math.min(0.98, a * 1.35) : a);
    g.beginPath();
    g.arc(0, 0, r * (lo + hi) * 0.5, front ? PI : 0, front ? TAU : PI);
    g.stroke();
  }
  g.restore();
  g.globalAlpha = opacity * 0.47;
  g.fillStyle = '#caf4ff';
  g.beginPath();
  for (let i = 0; i < 24; i++) {
    const a = (i * 0.618034 + (frame / WIDTH) * (i % 3 === 0 ? 2 : 1)) * TAU;
    if (sin(a) < 0 !== front) continue;
    const d = r * (1.15 + 0.34 * ((i * 0.3429) % 1));
    const x = cos(a) * d,
      y = sin(a) * ry * d;
    g.moveTo(x + 0.34, y);
    g.arc(x, y, 0.34, 0, TAU);
  }
  g.fill();
  g.restore();
}
