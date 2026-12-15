/**
 * A star province's star (`decisions/starClass.ts`), drawn in the map's own hand: the same
 * transparent rotating wire sphere as a planet, in the star's colour, plus what each class of
 * star does — a corona of rays, a stellar wind of rings, a pulsar's beams, a binary's orbit.
 * Lines only, no fills, so it reads as kin of the planets. `clockMs` is the map's visual
 * clock: it freezes on pause and under reduced motion, and the star then stands still.
 *
 * The big stars boil (owner's call 2026-12-03): the wire sphere heaves under a drifting heat
 * field, hot patches turn gold, the limb trembles, small rings well up and burst on the face,
 * and prominences — braided arches of plasma — grow from the limb, hold while plasma runs
 * along them, then sink back or tear loose as an eruption.
 */
import type { StarClass } from '../../decisions/starClass';

const TAU = Math.PI * 2;
const TILT = 0.38;
const COS_T = Math.cos(TILT);
const SIN_T = Math.sin(TILT);

const COLOR: Readonly<Record<StarClass | 'companion', string>> = {
  yellow_dwarf: '255,211,106',
  red_giant: '255,111,79',
  blue_giant: '143,192,255',
  white_dwarf: '230,240,255',
  pulsar: '143,240,255',
  binary_star: '255,211,106',
  companion: '143,192,255',
};

/** The colour a star's hottest plasma burns at. */
const HOT: Readonly<Partial<Record<StarClass, string>>> = {
  yellow_dwarf: '255,245,205',
  red_giant: '255,196,120',
  blue_giant: '225,240,255',
  binary_star: '255,245,205',
};

/** The fraction of `v` in 0..1, also for the negative clock a star's phase can give. */
const frac = (v: number): number => v - Math.floor(v);

/** The heat field on the sphere: a few drifting waves, about −1..1. */
const HEAT_WAVES: readonly (readonly [number, number, number, number, number])[] = [
  [3, 2, 0.9, 0, 0.55],
  [5, -3, -1.3, 1.7, 0.3],
  [2, 4, 0.7, 3.1, 0.35],
  [7, 1, 1.9, 4.4, 0.18],
  [4, -5, -1.1, 2.2, 0.2],
];
/** `waves` — how many of the waves to sum: a star at map size needs only the broad ones. */
function heat(lat: number, lon: number, t: number, waves: number): number {
  let h = 0;
  for (let i = 0; i < waves; i++) {
    const [a, b, w, p, k] = HEAT_WAVES[i]!;
    h += k * Math.sin(a * lon + b * lat + w * t + p);
  }
  return h;
}

/** Below this radius a star is at map size: its fine detail would be a pixel, so it is not
 *  drawn — the frame stays cheap on a phone with many stars on screen. */
const DETAIL_R = 40;

const stroke = (cx: CanvasRenderingContext2D, rgb: string, a: number, w: number): void => {
  cx.strokeStyle = `rgba(${rgb},${a})`;
  cx.lineWidth = w;
};

/** A wire sphere: 8 meridians and 5 parallels, the front half bright and the back dim — a few
 *  paths per sphere, so a star costs a few strokes, not one per segment. `boil` (the clock in
 *  seconds) makes it heave under the heat field: hot front segments go gold, the limb trembles. */
function wire(
  cx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rgb: string,
  rot: number,
  boil?: { t: number; hot: string },
): void {
  const front: number[] = [];
  const hotFront: number[] = [];
  const back: number[] = [];
  const amp = boil ? 0.028 : 0;
  const fine = !!boil && r >= DETAIL_R;
  const waves = fine ? HEAT_WAVES.length : 3;
  const point = (lat: number, lon: number): [number, number, number, number] => {
    const h = boil ? heat(lat, lon - rot, boil.t, waves) : 0;
    const rr = r * (1 + amp * h);
    const cl = Math.cos(lat);
    const X = cl * Math.sin(lon);
    const Y = Math.sin(lat);
    const Z = cl * Math.cos(lon);
    return [x + X * rr, y - (Y * COS_T - Z * SIN_T) * rr, Y * SIN_T + Z * COS_T, h];
  };
  const segment = (
    a: [number, number, number, number],
    b: [number, number, number, number],
  ): void => {
    const into = a[2] + b[2] > 0 ? (boil && a[3] + b[3] > 0.6 ? hotFront : front) : back;
    into.push(a[0], a[1], b[0], b[1]);
  };
  const steps = fine ? 24 : 16;
  for (let m = 0; m < 8; m++) {
    const lon = rot + (m * TAU) / 8;
    let p = point(-Math.PI / 2, lon);
    for (let i = 1; i <= steps; i++) {
      const q = point(-Math.PI / 2 + (Math.PI * i) / steps, lon);
      segment(p, q);
      p = q;
    }
  }
  for (const lat of [-0.9, -0.45, 0, 0.45, 0.9]) {
    let p = point(lat, 0);
    for (let i = 1; i <= (fine ? 32 : 24); i++) {
      const q = point(lat, (TAU * i) / (fine ? 32 : 24));
      segment(p, q);
      p = q;
    }
  }
  const draw = (segs: number[]): void => {
    cx.beginPath();
    for (let i = 0; i < segs.length; i += 4) {
      cx.moveTo(segs[i]!, segs[i + 1]!);
      cx.lineTo(segs[i + 2]!, segs[i + 3]!);
    }
    cx.stroke();
  };
  stroke(cx, rgb, 0.2, 0.6);
  draw(back);
  stroke(cx, rgb, 0.86, 0.85);
  draw(front);
  if (boil) {
    stroke(cx, boil.hot, 0.85, 1.25);
    draw(hotFront);
  }
  stroke(cx, rgb, 0.9, 1.05);
  cx.beginPath();
  if (!boil) cx.arc(x, y, r, 0, TAU);
  else
    for (let i = 0, n = fine ? 64 : 32; i <= n; i++) {
      const a = (TAU * i) / n;
      const w = 1 + 0.014 * Math.sin(a * 9 + boil.t * 2.4) + 0.01 * Math.sin(a * 17 - boil.t * 3.7);
      const px = x + Math.cos(a) * r * w;
      const py = y + Math.sin(a) * r * w;
      if (i) cx.lineTo(px, py);
      else cx.moveTo(px, py);
    }
  cx.stroke();
}

/** Where a point of the tilted sphere lands, and how much it faces us (z > 0 — the front). */
function onSphere(
  x: number,
  y: number,
  r: number,
  lat: number,
  lon: number,
): [number, number, number] {
  const cl = Math.cos(lat);
  const Y = Math.sin(lat);
  const Z = cl * Math.cos(lon);
  return [x + cl * Math.sin(lon) * r, y - (Y * COS_T - Z * SIN_T) * r, Y * SIN_T + Z * COS_T];
}

/** Granules: small rings that well up on the face, swell and burst into four sparks. */
const GRANULES = Array.from({ length: 14 }, (_, i) => ({
  lat: Math.asin(frac(i * 0.618) * 1.7 - 0.85),
  lon: (i * 2.399) % TAU,
  life: 1.6 + frac(i * 0.37) * 1.6,
  phase: frac(i * 0.53),
}));
function granules(
  cx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  hot: string,
  rot: number,
  t: number,
): void {
  cx.lineWidth = 0.9;
  for (const g of GRANULES) {
    const f = frac(t / g.life + g.phase);
    const [px, py, z] = onSphere(x, y, r, g.lat, g.lon + rot);
    if (z < 0.25) continue;
    const size = r * 0.09 * Math.sin(Math.PI * Math.min(1, f * 1.15));
    const a = f < 0.85 ? 0.75 * z : 0.75 * z * (1 - (f - 0.85) / 0.15);
    cx.strokeStyle = `rgba(${hot},${a})`;
    cx.beginPath();
    cx.ellipse(px, py, Math.max(0.1, size), Math.max(0.1, size * (0.45 + 0.55 * z)), 0, 0, TAU);
    cx.stroke();
    if (f > 0.85) {
      const s = r * 0.09 * (1 + (f - 0.85) * 4);
      cx.beginPath();
      for (let k = 0; k < 4; k++) {
        const ang = (k * TAU) / 4 + 0.4;
        cx.moveTo(px + Math.cos(ang) * s * 0.7, py + Math.sin(ang) * s * 0.7);
        cx.lineTo(px + Math.cos(ang) * s, py + Math.sin(ang) * s);
      }
      cx.stroke();
    }
  }
}

/** Prominence slots: each grows a braided arch of plasma out of two footpoints on the limb,
 *  holds it while plasma runs along it, then lets it sink back; a large one sometimes tears
 *  loose and flies off. Every cycle a slot picks a new place, size and lean. */
const PROMINENCES = [
  { period: 8, off: 0, size: 1 },
  { period: 10.5, off: 3.4, size: 0.62 },
  { period: 6.8, off: 5.9, size: 0.42 },
  { period: 12, off: 8.1, size: 0.85 },
] as const;
/** A repeatable 0..1 from a whole number: the same cycle always draws the same arch. */
const hash = (n: number): number => frac(Math.sin(n * 127.1 + 311.7) * 43758.5453);
const ease = (u: number): number => u * u * (3 - 2 * u);
type Pt = readonly [number, number];
function bez(p0: Pt, p1: Pt, p2: Pt, p3: Pt, u: number): Pt {
  const v = 1 - u;
  return [
    v * v * v * p0[0] + 3 * v * v * u * p1[0] + 3 * v * u * u * p2[0] + u * u * u * p3[0],
    v * v * v * p0[1] + 3 * v * v * u * p1[1] + 3 * v * u * u * p2[1] + u * u * u * p3[1],
  ];
}
function prominences(
  cx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rgb: string,
  hot: string,
  t: number,
): void {
  // At map size: two strands, one colour, no plasma beads — the star must not flicker.
  const small = r < DETAIL_R;
  PROMINENCES.forEach((slot, si) => {
    const c = Math.floor((t + slot.off) / slot.period);
    const f = frac((t + slot.off) / slot.period);
    const h1 = hash(c * 7 + si);
    const h2 = hash(c * 13 + si * 3);
    const h3 = hash(c * 29 + si * 5);
    const ang = h1 * TAU;
    const span = (0.3 + 0.26 * h2) * (0.6 + 0.4 * slot.size);
    const erupt = slot.size >= 0.8 && h3 < 0.4;
    // Life: rise (0–.25), hold (.25–.7), then sink or tear loose (.7–1).
    let grow = 1;
    let tear = 0;
    if (f < 0.25) grow = ease(f / 0.25);
    else if (f > 0.7) {
      const e = (f - 0.7) / 0.3;
      if (erupt) tear = e;
      else grow = 1 - ease(e);
    }
    if (grow < 0.02) return;
    // At map size an arch a third of the radius would be a few pixels: there it stands taller.
    const H =
      r *
      (small ? 1.7 : 1) *
      (0.07 + 0.2 * slot.size * (0.75 + 0.5 * h2)) *
      grow *
      (1 + 1.6 * tear);
    const fade = 1 - tear;
    const nx = Math.cos(ang);
    const ny = Math.sin(ang);
    const lean = (h3 - 0.5) * 0.5;
    const lift = r * 0.35 * tear;
    const strands = small ? 2 : 3;
    cx.lineWidth = small ? 1 : 1.6;
    cx.strokeStyle = `rgba(${hot},${0.75 * grow * fade})`;
    for (const a of [ang - span / 2, ang + span / 2]) {
      cx.beginPath();
      cx.arc(x, y, r, a - 0.035, a + 0.035);
      cx.stroke();
    }
    for (let k = 0; k < strands; k++) {
      const sp = span * (1 + 0.16 * (k - 1));
      const hk = H * (1 - 0.1 * k);
      const wob = Math.sin(t * 1.3 + k * 2.1 + si) * hk * 0.06;
      const a0 = ang - sp / 2;
      const a1 = ang + sp / 2;
      const P0: Pt = [x + Math.cos(a0) * (r + lift), y + Math.sin(a0) * (r + lift)];
      const P3: Pt = [x + Math.cos(a1) * (r + lift), y + Math.sin(a1) * (r + lift)];
      // An arch that swells toward its top, leaning a little; the strands swap sides halfway,
      // so the braid reads as twisted.
      const up = hk * 1.33;
      const side = hk * lean;
      const twist = (k - (strands - 1) / 2) * hk * 0.55;
      const dx = P3[0] - P0[0];
      const dy = P3[1] - P0[1];
      const bulge = 0.1 + 0.1 * h2;
      const P1: Pt = [
        P0[0] - dx * bulge + nx * up - ny * (side - wob + twist),
        P0[1] - dy * bulge + ny * up + nx * (side - wob + twist),
      ];
      const P2: Pt = [
        P3[0] + dx * bulge + nx * up - ny * (side + wob - twist),
        P3[1] + dy * bulge + ny * up + nx * (side + wob - twist),
      ];
      const al = (0.85 - 0.2 * k) * fade;
      const curve = (): void => {
        cx.beginPath();
        cx.moveTo(P0[0], P0[1]);
        cx.bezierCurveTo(P1[0], P1[1], P2[0], P2[1], P3[0], P3[1]);
      };
      if (small) cx.strokeStyle = `rgba(${hot},${al * 0.8})`;
      else {
        if (k === 0) {
          // A soft halo under the main strand — a wide faint stroke, no blur filter.
          cx.strokeStyle = `rgba(${hot},${0.12 * fade})`;
          cx.lineWidth = 5;
          curve();
          cx.stroke();
        }
        // Hot at the feet, cooling to the star's colour at the top.
        const base: Pt = [(P0[0] + P3[0]) / 2, (P0[1] + P3[1]) / 2];
        const apex = bez(P0, P1, P2, P3, 0.5);
        const g = cx.createLinearGradient(base[0], base[1], apex[0], apex[1]);
        g.addColorStop(0, `rgba(${hot},${al})`);
        g.addColorStop(1, `rgba(${rgb},${al * 0.55})`);
        cx.strokeStyle = g;
      }
      cx.lineWidth = (small ? 0.9 : 1.4) - 0.3 * k;
      curve();
      cx.stroke();
      // Plasma running along the strand: short bright beads.
      if (!small && f > 0.15 && f < 0.85) {
        cx.strokeStyle = `rgba(${hot},${0.9 * fade})`;
        cx.lineWidth = 2;
        cx.beginPath();
        for (let j = 0; j < 3; j++) {
          const u = frac(t * 0.32 + j / 3 + k * 0.17 + si * 0.3);
          const p = bez(P0, P1, P2, P3, u);
          const q = bez(P0, P1, P2, P3, Math.min(1, u + 0.03));
          cx.moveTo(p[0], p[1]);
          cx.lineTo(q[0], q[1]);
        }
        cx.stroke();
      }
    }
    // The eruption's front: a faint widening arc running away from the star.
    if (tear > 0) {
      cx.strokeStyle = `rgba(${hot},${0.45 * (1 - tear)})`;
      cx.lineWidth = 1;
      cx.beginPath();
      cx.arc(
        x,
        y,
        r + H * 1.2 + r * 0.6 * tear,
        ang - span * (0.8 + tear),
        ang + span * (0.8 + tear),
      );
      cx.stroke();
    }
  });
}

/** A boiling star's surface and limb: the heaving wire, granules on big faces, prominences. */
function boilingStar(
  cx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  cls: StarClass,
  rot: number,
  t: number,
  opts: { granules: boolean },
): void {
  const rgb = COLOR[cls];
  const hot = HOT[cls] ?? rgb;
  wire(cx, x, y, r, rgb, rot, { t, hot });
  if (opts.granules && r >= DETAIL_R) granules(cx, x, y, r, hot, rot, t);
  prominences(cx, x, y, r, rgb, hot, t);
}

/** A corona: `n` rays from `r0`, every other one shorter, a slow wave running round them. */
function rays(
  cx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r0: number,
  rgb: string,
  n: number,
  len: number,
  t: number,
  alt: number,
  rot = 0,
): void {
  cx.lineWidth = 1;
  for (let i = 0; i < n; i++) {
    const a = rot + (i * TAU) / n;
    const w = 0.5 + 0.5 * Math.sin(t * 1.2 + i * 1.9);
    const l = len * (i % 2 ? alt : 1) * (0.7 + 0.3 * w);
    cx.strokeStyle = `rgba(${rgb},${0.35 + 0.5 * w})`;
    cx.beginPath();
    cx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
    cx.lineTo(x + Math.cos(a) * (r0 + l), y + Math.sin(a) * (r0 + l));
    cx.stroke();
  }
}

/** Rings leaving the star and fading: its wind, or a pulsar's pulse. */
function waves(
  cx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r0: number,
  r1: number,
  rgb: string,
  n: number,
  t: number,
  speed: number,
  a: number,
): void {
  cx.lineWidth = 1;
  for (let k = 0; k < n; k++) {
    // A star's position can offset its clock below zero, even while game time advances.
    const cycle = (k + t * speed) / n;
    const f = cycle - Math.floor(cycle);
    cx.strokeStyle = `rgba(${rgb},${a * (1 - f)})`;
    cx.beginPath();
    cx.arc(x, y, r0 + (r1 - r0) * f, 0, TAU);
    cx.stroke();
  }
}

export function drawStar(
  cx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  cls: StarClass,
  clockMs: number,
): void {
  const t = clockMs / 1000;
  const rgb = COLOR[cls];
  cx.save();
  cx.lineCap = 'round';
  switch (cls) {
    case 'yellow_dwarf':
      boilingStar(cx, x, y, r, cls, t * 0.3, t, { granules: true });
      rays(cx, x, y, r * 1.18, rgb, 16, r * 0.45, t, 0.55);
      break;
    case 'red_giant': {
      const g = r * 1.5 * (1 + 0.04 * Math.sin(t * 0.6)); // a giant breathes, slowly
      boilingStar(cx, x, y, g, cls, t * 0.08, t, { granules: true });
      rays(cx, x, y, g * 1.08, rgb, 28, r * 0.16, t, 0.6);
      break;
    }
    case 'blue_giant': {
      const g = r * 1.2;
      waves(cx, x, y, g, g * 2, rgb, 4, t, 0.35, 0.35);
      boilingStar(cx, x, y, g, cls, t * 0.5, t, { granules: false });
      rays(cx, x, y, g * 1.15, rgb, 8, r * 0.9, t, 0.35, Math.PI / 8);
      break;
    }
    case 'white_dwarf':
      wire(cx, x, y, r * 0.5, rgb, t * 0.9);
      cx.setLineDash([3, 5]);
      cx.lineDashOffset = -t * 5;
      stroke(cx, rgb, 0.4, 0.8);
      cx.beginPath();
      cx.arc(x, y, r * 1.1, 0, TAU);
      cx.stroke();
      break;
    case 'pulsar': {
      waves(cx, x, y, r * 0.4, r * 1.9, rgb, 3, t, 0.9, 0.5);
      const a = t * 1.4;
      stroke(cx, rgb, 0.7, 1);
      cx.beginPath();
      for (const d of [1, -1]) {
        for (const o of [-0.09, 0.09]) {
          cx.moveTo(x, y);
          cx.lineTo(x + Math.cos(a + o) * d * r * 2.6, y + Math.sin(a + o) * d * r * 1.3);
        }
      }
      cx.stroke();
      wire(cx, x, y, r * 0.36, rgb, t * 3);
      break;
    }
    case 'binary_star': {
      const o = r * 1.5;
      const at = (ang: number, rad: number): [number, number] => {
        const ex = Math.cos(ang) * rad;
        const ey = Math.sin(ang) * rad * 0.45;
        return [
          x + ex * Math.cos(-0.3) - ey * Math.sin(-0.3),
          y + ex * Math.sin(-0.3) + ey * Math.cos(-0.3),
        ];
      };
      cx.setLineDash([4, 5]);
      stroke(cx, '127,227,255', 0.35, 0.8);
      cx.beginPath();
      cx.ellipse(x, y, o, o * 0.45, -0.3, 0, TAU);
      cx.stroke();
      cx.setLineDash([]);
      const [a, b] = [at(t * 0.45 + Math.PI, o * 0.6), at(t * 0.45, o)];
      wire(cx, a[0], a[1], r * 0.62, rgb, t * 0.3);
      rays(cx, a[0], a[1], r * 0.74, rgb, 12, r * 0.22, t, 0.55);
      wire(cx, b[0], b[1], r * 0.38, COLOR.companion, t * 0.6);
      break;
    }
  }
  cx.restore();
}
