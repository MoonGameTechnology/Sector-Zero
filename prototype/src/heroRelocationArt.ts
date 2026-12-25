import { drawShipShape } from '../../packages/client/src/shipShapes';
import { rgba } from '../../packages/client/src/holoDraw';
import type { HullPose } from './fleetLossArt';
import { heroLight, sat, envelope } from './heroLight';
import { smooth } from './roadClash';

type Point = { x: number; y: number };
const TAU = Math.PI * 2;

// Both portals use screen pixels, with independent anchors. Nothing travels along the road.
export function paintTransit(
  g: CanvasRenderingContext2D,
  t: number,
  home: boolean,
  a: Point | undefined,
  pose: HullPose | undefined,
  b: Point | null,
  center: Point,
): void {
  const c = home ? '#42ffdb' : '#54caff',
    hi = home ? '#d1fff1' : '#d7faff';
  if (a && pose && t < 0.51) {
    const fade = 1 - smooth((t - 0.33) / 0.18),
      scale = pose.scale * (0.55 + 0.45 * fade);
    g.save();
    g.translate(a.x, a.y);
    g.rotate(pose.angle + Math.PI / 2);
    g.scale(scale, scale);
    g.translate(-12, -12);
    g.globalAlpha *= fade;
    g.fillStyle = rgba(pose.color, 0.24);
    g.strokeStyle = pose.color;
    g.lineWidth = 1.2;
    drawShipShape(g, pose.shape, pose.detail);
    g.restore();
  }
  const { glow, line, arc, spoke } = heroLight(g);
  const origin = (x: number, y: number) => {
    g.save();
    g.translate(x, y);
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';
  };
  if (home && b) {
    origin(center.x, center.y);
    const k = envelope(t, 0.08, 0.42, 0.87, 1.38);
    glow(0, 0, 58, 58, c, 0.31 * k);
    for (let j = 0; j < 3; j++) {
      const f = (t - 0.12 - j * 0.24) / 0.76;
      if (f > 0 && f < 1) arc(13 + f * 26, 0, TAU, c, k * Math.sin(f * Math.PI) * 0.82, 1.1);
    }
    for (let i = 0; i < 4; i++) {
      const an = (i * TAU) / 4 + Math.PI / 4;
      spoke(an, 17, 27, c, k, 1.3);
    }
    const f = smooth((t - 0.3) / 0.45),
      x = b.x - center.x,
      y = b.y - center.y;
    line(0, 0, x * f, y * f, c, k * 0.45, 1);
    glow(x * f, y * f, 7, 7, hi, k);
    g.restore();
  }
  for (let i = 0; i < 2; i++) {
    const p = i ? b : a;
    if (!p) continue;
    const u = t - (i ? 0.425 : 0),
      peak = i ? 0.356 : 0.478;
    const k = i ? envelope(u, 0, 0.26, 0.56, 1.22) : envelope(u, 0, 0.21, 0.53, 0.88);
    if (!k) continue;
    const flash = envelope(u, peak - 0.145, peak, peak + 0.026, peak + 0.32);
    origin(p.x, p.y);
    g.globalAlpha *= k;
    glow(0, 0, 66, 66, c, 0.2 + 0.39 * flash);
    if (home) {
      const f = i ? smooth((u - 0.17) / 0.84) : 1 - smooth(u / 0.51),
        r = 3 + f * 32;
      for (let j = 0; j < 3; j++) {
        const an = (TAU * j) / 3 + 0.5 + u * 1.65;
        arc(r, an, 1.61, c, 0.3, 5);
        arc(r, an, 1.61, hi, 0.98, 1.3);
        arc(r + 5, an + 0.21, 1.02, c, 0.62, 0.9);
        glow(r * Math.cos(an), r * Math.sin(an), 6, 6, c, 0.9);
        for (let n = 0; n < 6; n++) spoke(an + 0.25 * n, r + 7, r + (n === 0 ? 13 : 9), c, 0.7, 1);
      }
      for (let n = 0; n < 32; n++) {
        let q = (i ? 1 : -1) * u * 1.5 + n * 0.729;
        q -= Math.floor(q);
        const an = n * 2.4 + 0.12 * q;
        spoke(an, r * q, r * q + 6 * q, hi, 0.85 * Math.sin(Math.PI * q), 1);
      }
    } else {
      const f = i ? envelope(u, 0.02, 0.31, 0.51, 1.02) : envelope(u, 0, 0.29, 0.34, 0.57);
      g.save();
      g.rotate(-0.27);
      g.scale(0.72, 1);
      for (let n = 0; n < 42; n++) {
        const an = (n * TAU) / 42;
        const r = 27 * f;
        arc(r, an, 0.116, hi, 0.97, 2);
        arc(r + 2, an, 0.123, c, 0.45, 6);
        if (n % 3 === 0) arc(r + 6, an + u, 0.31, c, 0.83, 1.1);
        const q = (u * 1.1 + n * 0.315) % 1;
        const rad = r + (1 - q) ** 2 * (9 + 9 * (n % 2));
        arc(rad, an + q * 1.9, 0.25 * q, c, Math.sin(q * Math.PI), 1.25);
      }
      g.restore();
    }
    glow(0, 0, 25, 22, hi, flash);
    glow(0, 0, 93, 2.7, c, flash);
    glow(0, 0, 49, 1.3, '#ffffff', flash);
    if (u > peak) {
      const q = sat((u - peak) / 0.52);
      for (let j = 0; j < 20; j++) {
        const r = (1 - (1 - q) ** 3) * (16 + ((j * 13) % 30));
        spoke(j * 2.4, r, r + 5 * (1 - q), j % 3 ? c : hi, (1 - q) ** 2, 0.9);
      }
    }
    g.restore();
  }
}
