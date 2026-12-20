import { glowOn } from './graphicsPrefs';
import { envelope, heroLight, sat } from './heroLight';
import { smooth } from './roadClash';

const amber = '#ffb94b', hot = '#ff3a12', white = '#fff5c3';
const tau = Math.PI * 2;
const step = (a: number, b: number, x: number) => smooth((x - a) / (b - a));
const spread = (x: number) => 1 - (1 - sat(x)) ** 3;
function seed(i: number): number {
  const x = Math.sin(i * 92.882 + 139.81) * 7479.138;
  return x - Math.floor(x);
}

/** Draw the front and back of a turning wire globe in two strokes per half. */
function shell(g: CanvasRenderingContext2D, r: number, turn: number, rich: boolean) {
  const tilt = 0.48;
  const project = (angle: number, lat: number) => {
    const d = r * Math.cos(lat), y = r * Math.sin(lat), z = d * Math.sin(angle + turn);
    const depth = y * Math.sin(tilt) + z * Math.cos(tilt);
    const k = 1 / (1 - depth / (r * 5));
    return { x: d * Math.cos(angle + turn) * k, y: (y * Math.cos(tilt) - z * Math.sin(tilt)) * k, depth };
  };
  for (const front of [false, true]) {
    g.beginPath();
    for (let i = 0; i < (rich ? 13 : 9); i++) {
      const longitude = i < 8, steps = rich ? (longitude ? 18 : 32) : 14;
      let penDown = false;
      for (let j = 0; j <= steps; j++) {
        const u = j / steps;
        const p = longitude ? project(i * tau / 8, Math.PI * (u - 0.5)) : project(u * tau, (i - 10) * 0.45);
        if ((p.depth > 0) !== front) { penDown = false; continue; }
        if (penDown) g.lineTo(p.x, p.y);
        else g.moveTo(p.x, p.y);
        penDown = true;
      }
    }
    g.strokeStyle = front ? '#ffb94bb0' : '#ff3a1260';
    g.lineWidth = 0.85;
    g.stroke();
  }
}

/** Local, visual-only collapse. The result is already a dead world in the simulation. */
export function paintFracture(
  g: CanvasRenderingContext2D, center: { x: number; y: number }, radius: number, age: number,
): void {
  const { arc, glow, line, path } = heroLight(g);
  const rich = glowOn() && radius > 9;
  // The beam reaches the surface before the shell expands. Keep the final flash at 840 ms.
  if (age < 0.84) age = Math.max(0, (age - 0.31) * 0.84 / 0.53);
  const p = age - 0.84;
  const scale = radius / 13;
  g.save();
  g.translate(center.x, center.y);
  g.scale(scale, scale);
  g.setLineDash([]);
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  g.lineJoin = 'round';

  function shard(x: number, y: number, w: number, h: number, direction: number, power: number) {
    g.save();
    g.translate(x, y);
    g.rotate(direction);
    g.globalAlpha *= power;
    g.beginPath();
    g.moveTo(-w * 0.35, 0);
    g.lineTo(0, -h);
    g.lineTo(w, 0);
    g.lineTo(0, h * 0.48);
    g.closePath();
    g.fillStyle = amber;
    g.fill();
    line(-w * 0.32, 0, w * 0.67, 0, white, 0.85);
    g.restore();
  }

  function flash(w: number, h: number, power: number) {
    if (power <= 0) return;
    glow(0, 0, w, h, hot, power);
    glow(0, 0, w * 1.07, h * 0.32, amber, 0.78 * power);
    glow(0, 0, w * 0.71, 1.58, white, power);
    glow(0, 0, 13, 13, white, power);
    line(-w * 0.47, 0, w * 0.47, 0, white, power * 0.78, 1.15);
  }

  const r = 13 + 13 * step(0, 0.425, age);
  const recoil = spread(p / 0.58);
  const split = envelope(p, -0.56, -0.11, 0.03, 0.35);
  const fault = (x: number) => 1.65 * Math.sin(x * 0.47) + 0.95 * Math.sin(x * 1.05) + 1.03 * Math.sin(x * 0.8 + 1);
  function hemisphere(sign: number) {
    g.save();
    g.translate(-sign * recoil * 8, sign * (3 * step(-0.215, 0.175, p) + recoil * 28));
    g.rotate(sign * recoil * 0.35);
    g.globalAlpha *= 1 - step(0.008, 0.121, p);
    // Both halves use the same irregular seam, so the edges coincide before separation.
    g.beginPath();
    g.moveTo(-30, sign * 34);
    for (let x = -26; x <= 26; x++) g.lineTo(x, fault(x));
    g.lineTo(30, sign * 34);
    g.closePath();
    g.clip();
    shell(g, r, (age + 0.5) * 0.68, rich);
    g.beginPath();
    g.arc(0, 0, r, 0, tau);
    path(amber, 0.8, 2);
    path(white, 0.84, 0.85);
    g.clip();
    glow(0, 0, 42, 38, hot, 0.66);
    const z = step(0.25, 0.72, age);
    for (let i = 0; i < 7; i++) {
      const start = -19 + 6.6 * i;
      const power = step(0.22 + 0.13 * seed(i), 0.62 + 0.05 * seed(i), age);
      if (!power) continue;
      g.beginPath();
      g.moveTo(start, fault(start));
      for (let j = 1; j <= 6; j++) {
        const x = start + sign * (seed(i * 11 + j + sign * 7) - 0.5) * 7 + j * 2.7 * (seed(i + 9) - 0.5);
        const y = sign * j * 5.7 * z;
        g.lineTo(x, y);
        if (j === 2) { g.lineTo(x + sign * 8 * z, y + sign * 5 * z); g.moveTo(x, y); }
      }
      if (rich) path(hot, 0.52 * power, 3.8);
      path(amber, 0.87 * power, 1.29);
      path(white, 0.97 * power, 0.57);
    }
    g.beginPath();
    g.moveTo(-26, fault(-26));
    for (let x = -25; x <= 26; x++) g.lineTo(x, fault(x));
    path(amber, split, 5.7);
    path(white, split, 3.4);
    g.restore();
  }

  g.save();
  g.rotate(-0.94);
  if (p < 0.46) {
    hemisphere(-1);
    hemisphere(1);
    for (let i = 0; i < 6; i++) {
      arc(r + 4 + 5 * recoil, i * tau / 6 + 0.08 + age * 0.18, 0.86, amber,
        0.73 * envelope(age, 0, 0.25, 0.8, 0.98), 0.94);
    }
  }
  const cue = envelope(age, 0, 0.18, 0.6, 0.77);
  if (cue > 0) {
    const d = 76 - 72 * step(0.02, 0.66, age);
    for (const sign of [-1, 1]) {
      line(sign * (d + 30), 0, sign * d, 0, amber, cue, 1.3);
      glow(sign * d, 0, 19, 6, hot, cue);
      shard(sign * d, 0, 10, 3.2, sign === 1 ? Math.PI : 0, cue);
      for (let j = 0; j < 3; j++) line(sign * (d + 13 + j * 3), -5, sign * (d + 10 + j * 3), 5, amber, cue * 0.65);
    }
  }
  flash(111, 11, split);
  const burst = envelope(p, -0.075, 0.006, 0.04, 0.235);
  glow(0, 0, 48, 54, hot, burst);
  glow(0, 0, 24, 29, white, burst);
  flash(121, 16, burst);
  if (p > 0) {
    for (let i = 0; i < (rich ? 45 : 18); i++) {
      const side = i % 2 ? 1 : -1;
      const z = (p - seed(i * 4.86) * 0.067) / (0.49 + seed(i * 54) * 0.74);
      if (z <= 0 || z >= 1) continue;
      const w = 2 + seed(i * 8) * 7, h = w * (0.21 + seed(i + 23) * 0.46);
      const alpha = envelope(z, 0, 0.112, 0.34, 1);
      const a = side * Math.PI * 0.5 + (seed(i * 2) - 0.5) * 2.12;
      const d = (44 + seed(i + 9) * 64) * spread(z);
      const x = d * Math.cos(a) + (seed(i + 14) * 2 - 1) * 21, y = d * Math.sin(a);
      if (rich && w > 6) glow(x, y, 14, 9, hot, alpha * 0.67);
      line(x, y, x - Math.cos(a) * 12 * (1 - z), y - Math.sin(a) * 12 * (1 - z), hot, alpha * 0.76, 1.75);
      shard(x, y, w * (1 - 0.64 * z), h * (1 - 0.64 * z), a + z * (seed(i + 18) * 8 - 4), alpha);
    }
    // A second, finer fan follows the halves along the normal to the split.
    if (rich) {
      for (let i = 0; i < 49; i++) {
        const u = (p - seed(i + 3) * 0.07) / (0.38 + seed(i + 8) * 0.87);
        if (u <= 0 || u >= 1) continue;
        const a = seed(i * 5.012) * tau;
        const distance = 6 + (32 + 68 * seed(i * 4.3)) * spread(u);
        const dx = Math.sin(a) * 0.57, dy = Math.cos(a);
        const end = distance + 1 + 8 * (1 - u) ** 2;
        line(dx * distance, dy * distance, dx * end, dy * end, i % 3 ? amber : white,
          envelope(u, 0, 0.1, 0.16, 0.98) * 0.84, 0.6 + seed(i + 16) * 0.7);
      }
    }
    const d = 10 + 87 * spread(p / 0.76);
    for (let i = 0; i < 2; i++) {
      g.beginPath();
      g.ellipse(0, 0, d * 0.63, d, 0, i * Math.PI + 0.58, (i + 1) * Math.PI - 0.58);
      path(amber, 0.78 * (1 - step(0.06, 0.68, p)), 1.25);
    }
  }
  g.restore();

  g.restore();
}
