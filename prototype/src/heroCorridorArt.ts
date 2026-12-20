import { pointAlong, subPolyline, type RoadPoint } from '../../packages/shared-core/src/index';
import { glowOn } from './graphicsPrefs';
import type { CorridorFrame } from './heroCorridor';
import { envelope, heroLight } from './heroLight';
import { CORR_GATE as gold, TAU } from './mapPalette';
import { smooth } from './roadClash';

const amber = '#fb782e', white = '#fff4cc';
const frac = (x: number) => x - Math.floor(x);
const seed = (i: number) => frac(Math.sin(i * 937.346 + 57.11) * 1199.12);
const step = (a: number, b: number, v: number) => smooth((v - a) / (b - a));

/** Draw in CSS pixels. Gates scale down with separation so two close systems stay distinct. */
export function paintCorridor(
  g: CanvasRenderingContext2D, points: RoadPoint[], length: number, frame: CorridorFrame,
): void {
  const { age: t, closing: exit = -1 } = frame;
  const { glow, line, path, arc } = heroLight(g);
  const rich = glowOn() && length > 96;
  const scale = Math.min(1, length / 144);
  const pulse = frame.blink ? 0.88 + 0.12 * Math.cos(t * 3) : 1;
  g.save();
  g.setLineDash([]);
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.globalAlpha *= frame.mine ? pulse : pulse * 0.52;

  function flash(x: number, intensity: number) {
    if (intensity <= 0) return;
    glow(x, 0, 37, 10, amber, intensity * 0.63);
    glow(x, 0, 12, 12, gold, intensity);
    glow(x, 0, 19, 1.5, white, intensity);
    line(x - 2, 0, x + 2, 0, white, intensity, 2.7);
  }

  function sparks(x: number, progress: number) {
    if (!rich || progress <= 0 || progress >= 1) return;
    for (let i = 0; i < 13; i++) {
      const angle = TAU * seed(i);
      const distance = (11 + 31 * seed(i + 50)) * (1 - (1 - progress) ** 3);
      const dx = Math.cos(angle), dy = Math.sin(angle);
      line(x + dx * distance, dy * distance, x + dx * (distance - 4), dy * (distance - 4),
        i % 3 ? gold : white, 0.8 * (1 - progress));
    }
  }

  function gate(x: number, direction: number) {
    const open = step(0, 0.55, t) * (1 - step(0.095, 0.54, exit));
    const size = open + 0.17 * envelope(t, 0.29, 0.57, 0.57, 1.26);
    g.save();
    g.translate(x, 0);
    if (size > 0) {
      g.save();
      g.scale(direction * size, size);
      g.globalAlpha *= open;
      g.beginPath();
      g.ellipse(0, 0, 8.3, 26, 0, 0, TAU);
      g.save();
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#160c10dc';
      g.fill();
      g.restore();
      path(amber, 0.24, 6);
      path(gold, 0.89, 2.4);
      path(white, 1, 1);
      g.beginPath();
      g.ellipse(2, 0, 6.7, 19, 0, 0, TAU);
      path(gold, 0.95, 1);
      for (let i = 0; i < 6; i++) {
        const a = i * TAU / 6 + t * 0.67;
        g.beginPath();
        g.ellipse(-2, 0, 12, 32, 0, a, a + 0.77);
        path(gold, 0.88, i % 2 ? 1 : 1.85);
        if (rich) glow(-2 + Math.cos(a) * 12, Math.sin(a) * 32, 4, 4, amber, 0.64);
      }
      for (const sign of [-1, 1]) {
        line(-3, sign * 27, 5, sign * 27, gold, 0.7);
        line(0, sign * 31, 0, sign * 35, white, 1, 2.5);
        glow(0, sign * 33, 14, 4, amber, 0.64);
      }
      glow(1, 0, 6, 30, white, 0.7);
      flash(0, 0.9);
      g.restore();
    }
    sparks(0, (t - 0.2) / 0.55);
    sparks(0, (exit - 0.29) / 0.49);
    flash(0, envelope(exit, 0.27, 0.44, 0.44, 0.77));
    g.restore();
  }

  function passage() {
    const a = points[0]!, b = points[points.length - 1]!;
    g.translate(a.x, a.y);
    g.rotate(Math.atan2(b.y - a.y, b.x - a.x));
    g.scale(scale, scale);
    const span = Math.hypot(b.x - a.x, b.y - a.y) / scale;
    const inset = 29, half = span / 2 - inset;
    const flow = step(0.33, 0.9, t) * (1 - step(0.02, 0.36, exit));
    for (const dir of [-1, 1]) {
      const root = span / 2 - dir * half, tip = root + dir * half * flow;
      line(root, 0, tip, 0, amber, 0.16 * flow, 13);
      line(root, 0, tip, 0, amber, 0.33 * flow, 5);
      line(root, 0, tip, 0, gold, flow, 1.65);
      for (const sign of [-1, 1]) {
        g.beginPath();
        g.moveTo(root, sign * 15);
        g.quadraticCurveTo((root + tip) / 2, sign * 5, tip, sign * 5);
        path(gold, 0.53 * flow, 1.1);
      }
      flash(tip, (1 - flow) * flow * 2.1);
      gate(root, dir);
    }
    for (let i = 0; i < (rich ? 34 : 9); i++) {
      const f = frac(seed(i * 3) + t * (0.32 + 0.51 * seed(i)));
      const x = inset + f * half * 2;
      const y = (seed(43 * i) - 0.5) * (8 + 22 * (2 * f - 1) ** 2);
      line(x, y, x - 2 - 9 * seed(i * 32), y, i % 3 ? gold : white, flow * Math.sin(f * Math.PI) * 0.93, 0.85);
    }
    for (let i = 0; i < 3; i++) flash(inset + frac(t * 0.56 + i / 3) * half * 2, flow * 0.85);
    flash(span / 2, envelope(t, 0.73, 0.88, 0.88, 1.18));
  }

  function onRoad(distance: number, draw: () => void) {
    const p = pointAlong(points, distance / length);
    const q = pointAlong(points, (distance + scale) / length);
    g.save();
    g.translate(p.x, p.y);
    g.rotate(Math.atan2(q.y - p.y, q.x - p.x));
    g.scale(scale, scale);
    draw();
    g.restore();
  }

  function accelerator(power: number) {
    const h = 12 + power * 3.1;
    glow(0, 0, 17, 26, amber, 0.18 + power * 0.54);
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(-7, s * 6);
      g.lineTo(-2, s * h);
      g.lineTo(3, s * h);
      g.lineTo(7, s * (h - 4));
      path(amber, 0.26, 4);
      path(gold, 1, 1.3);
      line(-2, s * h, 3, s * h, white, 1, 1.8);
    }
    for (const x of [-3, 3]) {
      g.beginPath();
      g.moveTo(x - 3.5, -5);
      g.lineTo(x, 0);
      g.lineTo(x - 3.5, 5);
      path(x > 0 ? white : gold, 0.7 + power * 0.3, 1.75);
    }
  }

  function boost() {
    const off = step(0.02, 0.53, exit), on = step(0, 0.82, t);
    const from = scale * 10 + (length - 23 * scale) * off;
    const to = scale * 10 + (length - 23 * scale) * on;
    if (to > from) {
      const live = step(0, 0.2, t) * (1 - step(0.34, 0.56, exit));
      const strip = subPolyline(points, from / length, to / length);
      g.beginPath();
      g.moveTo(strip[0]!.x, strip[0]!.y);
      for (let i = 1; i < strip.length; i++) g.lineTo(strip[i]!.x, strip[i]!.y);
      if (rich) path(amber, 0.14 * live, 14);
      path(amber, 0.27 * live, 6 * scale);
      path(gold, 0.79 * live, 2.5);
      path(white, 0.91 * live, 1);
      const count = Math.min(8, Math.max(2, Math.round(length / 60)));
      for (let i = 0; i < count; i++) {
        const f = i / (count - 1), d = 28 * scale + (length - 58 * scale) * f;
        const alpha = step(-4, 8, d - from) * step(-5, 9, to - d);
        if (alpha <= 0) continue;
        const z = frac(f - t * 0.49);
        onRoad(d, () => {
          g.globalAlpha *= alpha;
          accelerator(1 - step(0, 0.32, Math.min(z, 1 - z)));
        });
      }
      for (let i = 0; i < 2; i++) {
        const d = 28 * scale + (length - 58 * scale) * frac(t * 0.49 + i / 2);
        if (d >= from && d <= to) onRoad(d, () => flash(0, live * 0.9));
      }
      onRoad(to, () => flash(0, (1 - step(0.55, 0.84, t)) * live));
      onRoad(from, () => flash(0, step(0, 0.08, exit) * live));
    }
    for (const start of [true, false]) {
      onRoad(start ? 11 * scale : length - 15 * scale, () => {
        const f = start ? step(0, 0.23, t) * (1 - step(0, 0.23, exit))
          : step(0.56, 0.78, t) * (1 - step(0.32, 0.58, exit));
        arc(6, 0, TAU, gold, 0.95 * f, 1.45);
        arc(10, t, 4, gold, 0.55 * f);
        flash(0, f);
        if (!start) sparks(0, (exit - 0.44) / 0.36);
      });
    }
  }

  if (frame.passage) passage();
  else boost();
  g.restore();
}
