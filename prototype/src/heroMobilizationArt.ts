import { drawShipShape, type ShipShapeId } from '../../packages/client/src/shipShapes';
import { heroLight, envelope, sat } from './heroLight';
import { smooth } from './roadClash';

type Point = { x: number; y: number };
export type ArrivalMode = 'projection' | 'dash' | 'convergence';
const TAU = 2 * Math.PI;
const ease = (x: number) => 1 - (1 - sat(x)) ** 3;
const aqua = '#45e7ff',
  ice = '#d4fbff',
  gold = '#ffbb4a',
  sun = '#fff2b0',
  blue = '#808cff',
  star = '#e7eaff',
  white = '#ffffff';

// Time of the hand-off from the luminous outline to the actual flagship, in ms.
const revealAt = { projection: 1010, dash: 710, convergence: 760 };
export function mobilizationReveal(mode: ArrivalMode, age: number): number {
  return smooth((age - revealAt[mode]) / 290);
}

export function paintMobilization(
  g: CanvasRenderingContext2D,
  t: number,
  mode: ArrivalMode,
  origin: Point,
  dest: Point & { ang: number },
  shape: ShipShapeId,
  scale: number,
): void {
  const { glow, line, path, arc, spoke } = heroLight(g);
  function diamond(x: number, y: number, r: number, c: string, a: number, w = 1) {
    g.beginPath();
    g.moveTo(x, y - r);
    g.lineTo(x + r, y);
    g.lineTo(x, y + r);
    g.lineTo(x - r, y);
    g.closePath();
    path(c, a, w);
  }
  function cross(x: number, y: number, w: number, c: string, k: number) {
    glow(x, y, w, w * 0.11, c, k);
    glow(x, y, w * 0.18, w * 0.36, c, k);
    glow(x, y, w * 0.13, w * 0.13, white, k);
  }
  function ship(x: number, y: number, ang: number, r: number, c: string, alpha: number) {
    g.save();
    g.translate(x, y);
    g.rotate(ang + Math.PI / 2);
    const k = r * scale;
    g.scale(k, k);
    g.translate(-12, -12);
    g.globalAlpha *= alpha;
    g.strokeStyle = c;
    g.fillStyle = c + '3a';
    drawShipShape(g, shape, true);
    g.restore();
  }
  function pin(x: number, y: number, sz: number, len: number, c: string, k: number) {
    for (const m of [-1, 1])
      for (const n of [-1, 1]) {
        const X = x + sz * m,
          Y = y + sz * n;
        g.beginPath();
        g.moveTo(X - m * len, Y);
        g.lineTo(X, Y);
        g.lineTo(X, Y - n * len);
        path(c, k, 1.4);
      }
  }
  function source(c: string, hi: string) {
    const a = origin,
      b = dest,
      dx = b.x - a.x,
      dy = b.y - a.y,
      d = Math.hypot(dx, dy),
      angle = Math.atan2(dy, dx);
    const k = envelope(t, 0, 0.2, 0.53, 1.15);
    if (!k) return;
    g.save();
    g.translate(a.x, a.y);
    g.globalAlpha *= k;
    if (mode === 'projection') {
      // orbital pads light up in sequence
      for (let n = 0; n < 3; n++) {
        const q = sat((t - 0.085 * n) / 0.5),
          theta = angle + (n - 1) * 0.52;
        arc(16 + 4 * q, theta - 0.18, 0.36, c, 0.83, 2);
        const r = 18 + (d - 18) * q,
          an = angle + (theta - angle) * (1 - q);
        glow(r * Math.cos(an), r * Math.sin(an), 7, 7, hi, 0.98);
        spoke(an, Math.max(18, r - 12), r, c, 0.75, 1.25);
      }
      glow(0, 0, 36, 36, c, 0.45);
    } else if (mode === 'dash') {
      const r = 24 - 6 * smooth(t / 0.38);
      for (const sign of [-1, 1]) {
        const an = angle + sign * 1.35;
        arc(r, an - 0.57, 1.14, c, 0.52, 4);
        arc(r, an - 0.57, 1.14, hi, 0.98, 1.5);
        for (const dir of [-1, 1]) spoke(an + dir * 0.57, r - 4, r + 2, c, 0.93, 1.25);
        for (let n = 0; n < 2; n++) {
          const q = sat((t - 0.14 * n - 0.08) / 0.41);
          const px = r * Math.cos(an),
            py = r * Math.sin(an);
          g.beginPath();
          g.moveTo(px, py);
          g.quadraticCurveTo(px + dx * 0.7, py + dy * 0.7, dx, dy);
          path(c, 0.42, 1);
          glow(
            px * (1 - q * q) + dx * q * (1.4 - 0.4 * q),
            py * (1 - q * q) + dy * q * (1.4 - 0.4 * q),
            7,
            7,
            hi,
            Math.sin(Math.PI * q),
          );
        }
      }
    } else {
      const bc = '#61baff';
      const u = smooth(t / 0.39);
      glow(0, 0, 43, 43, bc, 0.6);
      for (let n = 0; n < 3; n++) {
        const f = sat((t - n * 0.14) / 0.62),
          r = 15 + f * 11;
        g.save();
        g.translate(0, -f * 21);
        g.scale(1, 0.38);
        arc(r, 0, TAU, bc, Math.sin(Math.PI * f), 2.6);
        g.restore();
      }
      glow(0, -16 * u, 3, 33 * u, bc, 1);
      line(0, 0, 0, -31 * u, ice, 0.87, 1.2);
      diamond(0, -32 * u, 6, ice, 1, 1.35);
      diamond(0, -32 * u, 3, bc, 1, 1.1);
      cross(0, -32 * u, 21, bc, 0.8);
      const x = smooth((t - 0.2) / 0.39);
      line(0, -32 * u, dx * x, -32 * u + (dy + 32 * u) * x, bc, 0.63, 1.1);
      glow(dx * x, -32 * u + (dy + 32 * u) * x, 8, 8, white, 0.84);
    }
    g.restore();
  }
  function projection(a: number) {
    const u = smooth((t - 0.22) / 0.87),
      y = 18 - 36 * u,
      k = envelope(t, 0.09, 0.35, 1.02, 1.47);
    if (!k) return;
    g.save();
    g.globalAlpha *= k;
    glow(0, 0, 47, 45, aqua, 0.38);
    const r = 21 + 14 * (1 - smooth((t - 0.02) / 0.42)) + 9 * smooth((t - 1.02) / 0.45);
    pin(0, 0, r, 7, aqua, 0.91);
    g.save();
    g.beginPath();
    g.rect(-17, y, 34, 32);
    g.clip();
    ship(0, 0, a, 1.02, ice, 1);
    for (let i = 0; i < 13; i++) line(-15, -15 + i * 2.5, 15, -15 + i * 2.5, aqua, 0.31, 0.8);
    g.restore();
    for (let j = 0; j < 28; j++) {
      const q = (j * 0.387 + t * 1.6) % 1,
        x = ((17 * j) % 43) - 21,
        h = y + q * 19;
      if (h > 21) continue;
      line(x, h, x, h + 1 + (j % 4), j % 3 ? ice : aqua, 0.8 * (1 - q), 0.8 + (j % 3) * 0.33);
    }
    const w = 17 + 5 * Math.sin(Math.PI * u);
    line(-w, y, w, y, aqua, 0.6, 3);
    line(-w, y, w, y, white, 0.93, 1.05);
    glow(0, y, 34, 6, aqua, 0.85);
    for (const sign of [-1, 1]) glow(w * sign, y, 4, 4, ice, 1);
    cross(0, 0, 51, aqua, envelope(t, 0.93, 1.055, 1.1, 1.4));
    g.restore();
  }
  function convergence(a: number) {
    const k = envelope(t, 0.06, 0.24, 0.92, 1.57),
      u = smooth((t - 0.18) / 0.63),
      burst = envelope(t, 0.66, 0.82, 0.865, 1.26);
    if (!k) return;
    g.save();
    g.globalAlpha *= k;
    glow(0, 0, 59, 59, gold, 0.19 + 0.55 * u);
    for (let n = 0; n < 6; n++) {
      const theta = (n * Math.PI) / 3 + 0.26 + u * 0.36,
        r = 49 - (n % 2) * 10 - (36 - (n % 2) * 10) * u;
      g.save();
      g.rotate(theta);
      const fade = 1 - smooth((t - 0.76) / 0.36);
      g.globalAlpha *= fade;
      g.beginPath();
      g.moveTo(r + 4, -8);
      g.lineTo(r, 0);
      g.lineTo(r + 4, 8);
      path(gold, 0.46, 5);
      path(sun, 0.99, 1.6);
      line(r + 7, -4, r + 5, 0, gold, 0.91, 1.1);
      line(r + 5, 0, r + 7, 4, gold, 0.91, 1.1);
      glow(r, 0, 9, 10, gold, 0.8);
      for (let j = 0; j < 6; j++) {
        const f = (t * 1.7 + j * 0.346 + n * 0.57) % 1,
          x = r + f * f * 28;
        line(x, -4 + j * 1.6, x + 2 + 7 * f, -4 + j * 1.6, sun, (1 - f) * 0.87, 0.95);
      }
      g.restore();
    }
    const v = ease((t - 0.8) / 0.74);
    if (v > 0) {
      const r = 9 + 42 * v;
      arc(r, 0, TAU, gold, 0.68 * (1 - v), 5);
      arc(r, 0, TAU, sun, 0.95 * (1 - v), 1.2);
      for (let j = 0; j < 26; j++) {
        const l = 8 + v * (15 + ((j * 17) % 30));
        spoke(j * 2.4, l, l + 6 * (1 - v), j % 2 ? gold : sun, (1 - v) ** 0.63, 1.2);
      }
    }
    ship(0, 0, a, 0.6 + 0.42 * u, sun, u * 0.89);
    cross(0, 0, 83, gold, burst);
    glow(0, 0, 15, 15, sun, burst * 0.75);
    g.restore();
  }
  function dash(a: number) {
    const k = envelope(t, 0.06, 0.29, 0.88, 1.65),
      u = ease((t - 0.28) / 0.51),
      f = envelope(t, 0.5, 0.75, 0.79, 1.24);
    if (!k) return;
    // Bend the entry trail away from the adjacent fleet, then align with the orbit.
    const bearing = Math.atan2(origin.y - dest.y, origin.x - dest.x);
    const offset = Math.sin(bearing - a) > 0 ? 0.91 : -0.91;
    g.save();
    g.rotate(a + offset);
    g.globalAlpha *= k;
    // short light streaks converge on the final orbital marker
    const x = -119 * (1 - u),
      tail = 1 - smooth((t - 0.75) / 0.8);
    for (let n = 0; n < 43; n++) {
      const b = (n * 1.83 + t * 1.65) % 1;
      const xx = x - b * 115,
        yy = (((n * 31) % 47) - 23) * (b + 0.37),
        len = 3 + (n % 7) * 3.3;
      line(
        xx,
        yy,
        xx + len,
        yy * 0.93,
        n % 4 ? blue : star,
        tail * (1 - b) * 0.89,
        0.8 + (n % 3) * 0.24,
      );
    }
    for (const sign of [-1, 1]) {
      const y = sign * 5;
      glow(x - 37, y, 79, 5, blue, 0.96 * tail);
      line(x - 85 * tail, y * 1.6, x - 5, y, blue, 0.75 * tail, 2);
      line(x - 42 * tail, y * 1.25, x - 5, y, star, 0.97 * tail, 1);
    }
    for (let n = 4; n >= 1; n--) {
      const lag = ease((t - 0.28 - n * 0.051) / 0.51);
      ship(
        -119 * (1 - lag) - n * 4 * tail,
        0,
        -offset * smooth((t - 0.55) / 0.27),
        1 - 0.045 * n,
        blue,
        tail * (1 - n * 0.18) * 0.62,
      );
    }
    glow(x, 0, 40, 18, blue, 0.76);
    ship(x, 0, -offset * smooth((t - 0.55) / 0.27), 1, star, 1);
    if (t > 0.68) {
      const q = ease((t - 0.68) / 0.86);
      g.save();
      g.scale(0.4, 1);
      arc(7 + q * 36, 0, TAU, star, (1 - q) ** 0.76, 1.85);
      arc(5 + q * 30, 0, TAU, blue, 1 - q, 4);
      g.restore();
      for (let j = 0; j < 24; j++) {
        const l = 7 + q * (14 + ((j * 13) % 31));
        spoke(j * 2.4, l, l + 8 * (1 - q), j % 3 ? blue : star, (1 - q) ** 0.84, 1);
      }
    }
    glow(0, 0, 24, 24, star, f);
    glow(0, 0, 3.8, 71, blue, f);
    glow(0, 0, 1.8, 45, white, f);
    g.restore();
  }

  g.save();
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (mode === 'projection') source(aqua, ice);
  else if (mode === 'dash') source('#adaeff', star);
  else source(gold, sun);
  g.translate(dest.x, dest.y);
  if (mode === 'projection') projection(dest.ang);
  else if (mode === 'dash') dash(dest.ang);
  else convergence(dest.ang);
  g.restore();
}
