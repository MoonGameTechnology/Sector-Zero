import { glowOn } from './graphicsPrefs';
import { scanFront } from './heroScan';
import { envelope, heroLight, sat } from './heroLight';
import { smooth } from './roadClash';

const cyan = '#3bddff',
  ice = '#cbfaff',
  tau = 2 * Math.PI;
type Point = { x: number; y: number };

export function paintScanRing(
  g: CanvasRenderingContext2D,
  center: Point,
  radius: number,
  seconds?: number,
): void {
  if (radius <= 0) return;
  const t = seconds ?? 3;
  const { arc, glow, spoke } = heroLight(g);
  const ring = (r: number, col: string, k: number, width: number) => {
    if (r > 0 && k > 0) arc(r, 0, tau, col, k, width);
  };
  g.save();
  g.translate(center.x, center.y);
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  g.setLineDash([]);
  const edge = smooth((t - 1.6) / 0.45);
  const fade = smooth((t - 1.99) / 0.45);
  if (edge > 0) {
    const active = edge * (1 - fade);
    if (active > 0) {
      ring(radius, cyan, 0.4 * active, 0.85);
      for (let i = 0; i < 120; i++) {
        const n = i % 10 === 0 ? 7 : i % 5 === 0 ? 4 : 1.75;
        spoke(
          (i * tau) / 120,
          radius + 2,
          radius + 2 + n,
          cyan,
          active * (n > 4 ? 0.77 : 0.38),
          n > 4 ? 1.3 : 0.85,
        );
      }
    }
    if (fade > 0) {
      g.setLineDash([6, 7]);
      ring(radius, cyan, 0.61 * fade, 1.25);
      g.setLineDash([]);
    }
    for (let i = 0; i < 4; i++) {
      const an = (tau * (i + 0.5)) / 4;
      arc(radius, an - 0.045, 0.09, ice, 0.72 * edge, 1.35);
      spoke(an, radius + 2, radius + 6, cyan, 0.82 * edge, 1.15);
    }
  }
  if (t >= 2.55) {
    g.restore();
    return;
  }
  const cue = envelope(t, 0, 0.13, 0.26, 0.56);
  if (cue > 0) {
    const z = Math.min(radius, 42 - 32 * smooth(t / 0.25));
    for (let i = 0; i < 4; i++) {
      const an = (tau * (i + 0.5)) / 4;
      arc(z, an - 0.36, 0.72, cyan, cue * 0.8, 1.3);
      spoke(an, z + 2, z + 9, cyan, cue, 1.2);
    }
    const k = envelope(t, 0.11, 0.235, 0.29, 0.55);
    glow(0, 0, 75, 6, cyan, k);
    glow(0, 0, 12, 12, '#ffffff', k);
    glow(0, 0, 4, 33, cyan, k * 0.8);
    glow(0, 0, 40, 40, cyan, k * 0.83);
  }
  const r = radius * scanFront(t);
  const k = envelope(t, 0.2, 0.31, 1.86, 2.24);
  if (k > 0 && r > 0) {
    if (glowOn()) {
      const band = g.createRadialGradient(0, 0, 0, 0, 0, r);
      band.addColorStop(0, cyan + '00');
      band.addColorStop(0.47, cyan + '08');
      band.addColorStop(0.84, cyan + '1b');
      band.addColorStop(0.985, cyan + '47');
      band.addColorStop(1, cyan + '62');
      const alpha = g.globalAlpha;
      g.globalAlpha *= k;
      g.fillStyle = band;
      g.beginPath();
      g.arc(0, 0, r, 0, tau);
      g.fill();
      g.globalAlpha = alpha;
      ring(r, cyan, k * 0.057, 17);
      ring(r, cyan, k * 0.11, 8);
      for (let n = 0; n < 105; n++) {
        const f = (t * 1.45 + n * 0.617) % 1;
        const dr = r - 2 - f * (7 + (n % 25));
        if (dr > 0)
          spoke(
            2.4 * n + 0.04 * f,
            dr,
            dr + 1.8 + (n % 3),
            n % 3 ? cyan : ice,
            k * Math.sin(Math.PI * f) * 0.73,
            0.9,
          );
      }
    }
    ring(r, cyan, k * 0.4, 3.6);
    ring(r, ice, k * 0.98, 1.35);
    ring(r - 4, cyan, k * 0.57, 1.1);
    if (r > 9)
      for (let n = 0; n < 18; n++) {
        const an = (tau * n) / 18 + t * 0.16;
        arc(r - 9, an, 0.15, cyan, 0.73 * k, 1.4);
        arc(r + 3, an - 0.17, 0.057, cyan, k * 0.82, 1.2);
        if (n % 3 === 0) glow(r * Math.cos(an), r * Math.sin(an), 8, 8, ice, k * 0.82);
      }
  }
  for (const delay of [0.27, 0.52]) {
    const v = t - delay;
    ring(
      radius * scanFront(v),
      cyan,
      envelope(v, 0.24, 0.52, 1, 1.87) * (delay < 0.3 ? 0.54 : 0.27),
      1,
    );
  }
  ring(radius, cyan, envelope(t, 1.88, 2, 2.07, 2.55) * 0.76, 2);
  g.restore();
}

export function paintScanContact(g: CanvasRenderingContext2D, p: Point, t: number): void {
  if (t < 0 || t >= 0.69) return;
  const { glow, arc, path } = heroLight(g);
  const k = envelope(t, 0, 0.095, 0.23, 0.69);
  const f = 1 - (1 - sat(t / 0.68)) ** 2.5;
  g.save();
  g.translate(p.x, p.y);
  g.globalCompositeOperation = 'lighter';
  g.setLineDash([]);
  glow(0, 0, 26, 26, cyan, k * 0.42);
  arc(11 + 19 * f, 0, tau, cyan, (1 - f) * 0.87, 1.3);
  const a = 23 - 9 * smooth(t / 0.24) + 5 * smooth((t - 0.38) / 0.3);
  g.beginPath();
  for (const u of [-1, 1])
    for (const v of [-1, 1]) {
      const x = a * u,
        y = a * v;
      g.moveTo(x - u * 5, y);
      g.lineTo(x, y);
      g.lineTo(x, y - v * 5);
    }
  path(ice, k * 0.91, 1.45);
  g.restore();
}
