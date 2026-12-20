import type { AuraEffect } from './heroAura';

type Canvas = CanvasRenderingContext2D;
type Point = { x: number; y: number };
const TAU = Math.PI * 2;
const tint = (a: AuraEffect) => (a.skill === 'bulwark' ? '#63dcff' : '#ffbe57');
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));

function arc(
  g: Canvas,
  r: number,
  start: number,
  end: number,
  color: string,
  width: number,
  alpha: number,
) {
  if (alpha <= 0 || r <= 0) return;
  g.globalAlpha = alpha;
  g.beginPath();
  g.arc(0, 0, r, start, end);
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke();
}

function light(g: Canvas, r: number, color: string, alpha: number) {
  if (alpha <= 0) return;
  const gradient = g.createRadialGradient(0, 0, 0, 0, 0, r);
  gradient.addColorStop(0, color);
  gradient.addColorStop(0.15, color + 'bc');
  gradient.addColorStop(1, color + '00');
  g.globalAlpha = alpha;
  g.fillStyle = gradient;
  g.fillRect(-r, -r, 2 * r, 2 * r);
}

// The travelling edge only plays on cast. The static marks always use the full radius.
export function paintAuraRing(
  g: Canvas,
  center: Point,
  radius: number,
  aura: AuraEffect,
  glow: boolean,
) {
  if (radius <= 0) return;
  const shield = aura.skill === 'bulwark';
  const color = tint(aura);
  const t = aura.age ?? Infinity;
  const fade = 1 - smooth((t - 545) / 465);
  g.save();
  g.translate(center.x, center.y);
  g.lineCap = g.lineJoin = 'round';
  if (t > 0 && fade > 0) {
    const r = radius * (1 - (1 - clamp(t / 725)) ** 2.05);
    if (glow) {
      light(g, Math.min(44, radius), color, 0.65 * (1 - smooth(t / 390)));
      const gradient = g.createRadialGradient(0, 0, 0, 0, 0, r);
      gradient.addColorStop(0, color + '00');
      gradient.addColorStop(0.69, color + '12');
      gradient.addColorStop(1, color + '61');
      g.globalAlpha = 0.88 * fade;
      g.fillStyle = gradient;
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
      g.fill();
      g.shadowColor = color;
      g.shadowBlur = 8;
    }
    arc(g, r, 0, TAU, color, 0.85, 0.82 * fade);
    if (shield) {
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6 - 0.5;
        arc(g, r, a, a + 0.93, color, 2, 0.9 * fade);
        arc(g, r - 5, a + 0.15, a + 0.79, '#c7fdff', 0.85, 0.77 * fade);
      }
    } else if (r > 9) {
      g.globalAlpha = fade;
      g.strokeStyle = '#fff0ae';
      g.lineWidth = 1.25;
      g.beginPath();
      for (let i = 0; i < 12; i++) {
        const length = Math.min(i % 3 === 0 ? 10 : 4, r * 0.18);
        g.moveTo(r - length, -length * 0.42);
        g.lineTo(r, 0);
        g.lineTo(r - length, length * 0.42);
        g.rotate(TAU / 12);
      }
      g.stroke();
    }
    g.shadowBlur = 0;
  }
  const steady = smooth((t - 420) / 260);
  // Interleave dashes when the two heroes share a planet.
  g.setLineDash(shield ? [6, 6] : [3, 9]);
  g.lineDashOffset = shield ? 0 : -7.5;
  arc(g, radius, 0, TAU, color, 1.1, 0.69 * steady);
  g.setLineDash([]);
  if (radius > 16) {
    for (let i = 0; i < 4; i++) {
      const a = ((i + (shield ? 0.5 : 0)) * TAU) / 4;
      arc(g, radius, a - 0.07, a + 0.07, color, 2, 0.8 * steady);
    }
  }
  g.restore();
}

// Only this short accent follows the ship's decorative pose.
export function paintAuraHull(g: Canvas, anchor: Point, aura: AuraEffect, glow: boolean) {
  const t = (aura.age ?? Infinity) - 285;
  if (t <= 0 || t >= 830) return;
  const fade = smooth(t / 170) * (1 - smooth((t - 390) / 440));
  const open = 1 - (1 - clamp(t / 430)) ** 3;
  const color = tint(aura);
  g.save();
  g.translate(anchor.x, anchor.y);
  g.lineCap = g.lineJoin = 'round';
  if (glow) light(g, 23, color, 0.32 * fade);
  g.globalAlpha = fade;
  g.strokeStyle = color;
  g.beginPath();
  if (aura.skill === 'bulwark') {
    const size = 22 - 5 * open;
    const h = size * 0.445;
    for (let j = 0; j < 6; j++) {
      g.moveTo(size - 2, -h);
      g.lineTo(size, -h * 0.55);
      g.lineTo(size, h * 0.55);
      g.lineTo(size - 2, h);
      g.rotate(TAU / 6);
    }
    g.lineWidth = 1.8;
    g.stroke();
  } else {
    const d = 10 + open * 10;
    for (const sign of [-1, 1]) {
      g.moveTo(sign * (d - 3), -10);
      g.lineTo(sign * d, -7);
      g.lineTo(sign * d, 7);
      g.lineTo(sign * (d - 3), 10);
    }
    g.lineWidth = 1.45;
    g.stroke();
    g.strokeStyle = '#ffd284';
    g.lineWidth = 1.3;
    for (let j = 0; j < 4; j++) {
      const v = clamp((t - j * 38) / 475);
      if (v === 0 || v === 1) continue;
      const x = 14 + v * (13 + (j % 2) * 6);
      const y = (j - 1.5) * 6;
      g.globalAlpha = Math.sin(Math.PI * v) * 0.82;
      g.beginPath();
      for (const sign of [-1, 1]) {
        g.moveTo(sign * x, y - 2 * v);
        g.lineTo(sign * (x + 2 + v * 3), y - 3 * v);
      }
      g.stroke();
    }
  }
  g.restore();
}

export const ICON_DELAY = 335;

// Draw the settled icon directly in badge coordinates. No per-frame transform
// stack for long-lived buffs, and no edits to the actual shield gauge.
export function paintAuraIcon(g: Canvas, x: number, y: number, aura: AuraEffect, glow: boolean) {
  const t = (aura.age ?? Infinity) - ICON_DELAY;
  if (t <= 0) return;
  const shield = aura.skill === 'bulwark';
  const color = tint(aura);
  const animating = t < 507;
  if (animating) {
    const on = 1 - (1 - clamp(t / 285)) ** 2;
    const settle = smooth((t - 265) / 242);
    const scale = 0.55 + 0.71 * on - 0.26 * settle;
    const alpha = g.globalAlpha;
    g.save();
    g.translate(x, y - 7 * (1 - on));
    if (glow) light(g, 22, color, alpha * 0.65 * on * (1 - settle));
    g.globalAlpha = alpha * on;
    g.scale(scale, scale);
    x = y = 0;
  }
  g.beginPath();
  g.roundRect(x - 7.65, y - 7.65, 15.3, 15.3, 3.7);
  g.fillStyle = shield ? '#062439' : '#31200e';
  g.fill();
  g.strokeStyle = g.fillStyle = color;
  g.lineWidth = 0.85;
  g.stroke();
  if (shield) {
    g.beginPath();
    g.moveTo(x, y - 5);
    g.lineTo(x + 4.4, y - 3.3);
    g.lineTo(x + 4, y + 1.3);
    g.lineTo(x + 3, y + 3);
    g.lineTo(x, y + 5.3);
    g.lineTo(x - 3, y + 3);
    g.lineTo(x - 4, y + 1.3);
    g.lineTo(x - 4.4, y - 3.3);
    g.closePath();
    g.lineWidth = 1.35;
    g.stroke();
    g.beginPath();
    g.moveTo(x, y - 3.3);
    g.lineTo(x + 2.9, y - 2.2);
    g.lineTo(x + 2.5, y + 1.5);
    g.lineTo(x, y + 3.8);
    g.fillStyle = color + '90';
    g.fill();
  } else {
    for (let sign = -1; sign <= 1; sign += 2) {
      g.beginPath();
      g.moveTo(x - sign * 5, y - 5);
      g.lineTo(x - sign * 2.8, y - 4.5);
      g.lineTo(x + sign * 2.7, y + 1.8);
      g.lineTo(x + sign * 1.8, y + 2.7);
      g.lineTo(x - sign * 4.5, y - 2.8);
      g.fill();
      g.beginPath();
      g.moveTo(x + sign * 0.9, y + 4);
      g.lineTo(x + sign * 4, y + 0.9);
      g.moveTo(x + sign * 2.6, y + 2.6);
      g.lineTo(x + sign * 4.7, y + 4.7);
      g.lineWidth = 1.45;
      g.stroke();
    }
  }
  if (animating) g.restore();
}
