import type { XY } from './fireEffects';
import {
  FLAK_LIFE_MS, INTERCEPT_ARRIVAL, PD_TRAVEL_MS, RAIL_CHARGE_MS, RAIL_TRAVEL_MS,
} from './flakTiers';
import { blitGlow } from './mapPalette';

export type DefenseTier = 'pointDefense' | 'missileDefense' | 'orbital';
export type ArmorHit = 'shield' | 'hull';
export interface DefenseOptions {
  destroyed?: boolean;
  hit?: ArmorHit;
  sharedCharge?: boolean;
  rich?: boolean;
  lock?: XY;
}
type Canvas = CanvasRenderingContext2D;
const PALETTE = {
  pointDefense: { color: '#67ffb1', hot: '#ecfff7', halo: '#1af78b' },
  missileDefense: { color: '#6abcff', hot: '#edfaff', halo: '#368bff' },
  orbital: { color: '#ffb04e', hot: '#fff4d8', halo: '#ff6f1c' },
};
const SPREAD = [4, -4.5, 2, -1.7, -0.5, 0];
const HALF_PI = Math.PI / 2;
const TAU = Math.PI * 2;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const heat = (age: number) => Math.exp(-0.016 * age);
const offset = (p: XY, angle: number, d: number) => ({
  x: p.x + Math.cos(angle) * d, y: p.y + Math.sin(angle) * d,
});
const mix = (a: XY, b: XY, u: number) => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });

function line(g: Canvas, a: XY, b: XY, color: string, width: number, alpha: number): void {
  if (alpha <= 0) return;
  g.globalAlpha = clamp(alpha);
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(a.x, a.y);
  g.lineTo(b.x, b.y);
  g.stroke();
}
function arc(g: Canvas, p: XY, radius: number, angle: number, half: number, color: string, alpha: number, width = 1): void {
  g.globalAlpha = clamp(alpha);
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  g.arc(p.x, p.y, radius, angle - half, angle + half);
  g.stroke();
}

/** One screen-space volley. Times in ms, relative to receipt of the actual shot. */
export function paintDefense(
  g: Canvas, tier: DefenseTier, from: XY, to: XY, ms: number, motion: boolean,
  { destroyed, hit, sharedCharge, rich = true, lock = to }: DefenseOptions,
): void {
  const { color, hot, halo } = PALETTE[tier];
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  const angle = distance < 1 ? -HALF_PI : Math.atan2(to.y - from.y, to.x - from.x);
  const normal = angle + HALF_PI;
  // A terminal intercept can project onto the battery itself. The target stays exact.
  const muzzle = distance < 3 ? offset(to, angle, -12)
    : offset(from, angle, Math.min(tier === 'orbital' ? 10.6 : 8, distance * 0.3));

  function flare(p: XY, radius: number, intensity: number): void {
    if (intensity < 0.02) return;
    if (rich) {
      g.globalAlpha = 1;
      blitGlow(halo, p.x, p.y, radius * 1.4, clamp(intensity * 0.85));
      blitGlow(hot, p.x, p.y, radius * 0.47, clamp(intensity));
    }
    line(g, offset(p, normal, -radius * 0.5), offset(p, normal, radius * 0.5), hot, 0.85, intensity);
    line(g, offset(p, angle, -1), offset(p, angle, 1), hot, 2, intensity);
  }

  function sparks(p: XY, age: number, life: number, radius: number, count: number, tint: string, direction: number): void {
    if (!rich || age < 0 || age >= life) return;
    for (let i = 0; i < count; i++) {
      const t = age / life;
      const a = direction + Math.sin(i * 2.4 + 0.4) * 1.48;
      const r = (2 * t - t * t) * radius * (0.8 + 0.2 * Math.cos(i * 7));
      line(g, offset(p, a, r), offset(p, a, r + 2.6), tint, 1, 1 - t);
    }
  }

  function jet(a: XY, b: XY, u: number, width: number, tail: number, bow = 0): void {
    // Smooth departure, tight final turn. A shrinking tail never overshoots the hit.
    const path = (q: number) => bow ? offset(mix(a, b, q), normal, -bow * 9.48 * q ** 3 * (1 - q)) : mix(a, b, q);
    const tip = clamp(u), start = Math.max(0, u - tail);
    if (bow && u < 1.55) {
      const steps = rich ? 40 : 12;
      for (let i = 0; i < steps; i++) {
        const q = tip * i / steps;
        line(g, path(q), path(tip * (i + 1) / steps), halo, 1.3, 0.54 * (1 - (u - q) * 0.86));
      }
    }
    if (start >= tip) return;
    const steps = rich ? (bow ? 12 : 6) : (bow ? 5 : 1);
    for (let i = 0; i < steps; i++) {
      const p = path(start + (tip - start) * i / steps), q = path(start + (tip - start) * (i + 1) / steps);
      const alpha = clamp((1 + tail - u) / tail) * (i + 1) / steps;
      if (rich) line(g, p, q, halo, width * 4.5, alpha * 0.16);
      line(g, p, q, color, width * 1.9, alpha * 0.78);
      line(g, p, q, hot, i + 1 === steps ? width : width * 0.65, alpha);
    }
    if (!rich || u > 1) return;
    const head = path(u);
    g.globalAlpha = 1;
    blitGlow(halo, head.x, head.y, width * 5, 0.8);
    const count = bow ? 30 : tier === 'orbital' ? 12 : 0;
    for (let i = 0; i < count; i++) {
      const t = u - i / count;
      if (t <= 0 || t >= 0.45) continue;
      const p = offset(path(i / count), normal, 14 * t * Math.sin(i * 7.4));
      line(g, offset(p, angle, -2), p, i % 3 ? color : hot, 0.9, 0.72 * (1 - t / 0.45));
    }
  }

  function burst(): void {
    for (let i = 0; i < SPREAD.length; i++) {
      const age = ms - 54 * i;
      if (age < 0 || age > PD_TRAVEL_MS + 210) continue;
      const port = offset(muzzle, normal, i % 2 ? 2.5 : -2.5);
      const target = offset(to, normal, SPREAD[i]!);
      jet(port, target, age / PD_TRAVEL_MS, 1.42, 0.235);
      flare(port, 7, heat(age));
      if (age < PD_TRAVEL_MS) continue;
      flare(target, 6.4, heat(age - PD_TRAVEL_MS));
      sparks(target, age - PD_TRAVEL_MS, 190, 7, 3, color, angle);
    }
  }

  function intercept(): void {
    const travel = FLAK_LIFE_MS * INTERCEPT_ARRIVAL;
    const u = ms / travel;
    jet(muzzle, to, u, 2.55, 0.31, Math.min(39, Math.max(8, distance * 0.29)));
    flare(muzzle, 14, heat(ms));
    if (u < 1) {
      const life = (ms - 50) / travel;
      const r = 13 + 14 * (1 - clamp(life * 1.68)) ** 2;
      const alpha = clamp(life * 7) * clamp((1 - life) * 5);
      if (alpha <= 0) return;
      for (let i = 0; i < 4; i++) {
        const a = i * HALF_PI + 0.1 * (1 - life);
        arc(g, lock, r, a, 0.22, color, alpha);
        line(g, offset(lock, a, r + 2), offset(lock, a, r + 4), color, 1, alpha);
      }
      return;
    }
    // A typed warhead burst supersedes this fallback in drawFlak.
    const t = (ms - travel) / (FLAK_LIFE_MS - travel);
    flare(to, destroyed ? 18 : 10, 1 - t);
    sparks(to, ms - travel, 190, 13, 6, color, angle);
    if (destroyed) arc(g, to, 4 + t * 19, Math.PI, Math.PI, color, 1 - t, 1.4);
  }

  function shock(p: XY, age: number, life: number, radius: number): void {
    if (age <= 0 || age >= life) return;
    const t = age / life;
    const r = radius * (1 - (1 - t) ** 3);
    g.strokeStyle = color;
    g.globalAlpha = 0.85 * (1 - t);
    g.lineWidth = 1;
    g.beginPath();
    g.ellipse(p.x, p.y, r, r * 0.46, normal, 0, TAU);
    g.stroke();
  }

  function railgun(): void {
    const age = ms - RAIL_CHARGE_MS;
    const end = offset(to, angle, -Math.min(5, distance * 0.15));
    if (sharedCharge && age < 0) return;
    if (!sharedCharge && age < 210) {
      const u = clamp(ms / RAIL_CHARGE_MS);
      const alpha = clamp(u * 2) * clamp(1 - age / 210);
      arc(g, from, 15, angle, 0.22 + 0.79 * (1 - u), color, alpha, 1.08);
      arc(g, from, 17.4, angle, 0.52, halo, alpha * 0.8);
      if (age < 0) {
        flare(muzzle, 13, u * u);
        for (let i = 0; i < 7; i++) {
          const a = i / 7 * TAU + 0.3 * u;
          line(g, offset(muzzle, a, 3 + 13 * (1 - u)), offset(muzzle, a, 3 + 17 * (1 - u)), color, 0.9, alpha * (1 - u));
        }
        return;
      }
    }
    if (!sharedCharge) {
      flare(muzzle, 18, heat(age) * 1.5);
      shock(muzzle, age, 350, 15);
    }
    jet(muzzle, end, age / RAIL_TRAVEL_MS, 2.52, 0.47);
    shock(mix(muzzle, end, 0.19), age - 50, 220, 8);
    shock(mix(muzzle, end, 0.53), age - 135, 220, 8);
    const impact = age - RAIL_TRAVEL_MS;
    if (impact < 0) return;
    const t = impact / (FLAK_LIFE_MS - RAIL_TRAVEL_MS - RAIL_CHARGE_MS);
    flare(end, 17, heat(impact) * 1.32);
    if (hit === 'shield') {
      const r = 10 + 7 * (1 - (1 - t) ** 3);
      arc(g, to, r, angle + Math.PI, 0.95, '#6ac9ff', 1 - t, 1.72);
      arc(g, to, r + 2, angle + Math.PI, 0.61, '#adfaff', 1 - t);
      sparks(end, impact, 245, 15, 7, '#aaeaff', angle + Math.PI);
    } else if (hit === 'hull') {
      sparks(end, impact, 245, 23, 12, '#ff9741', angle);
    }
  }

  g.save();
  g.setLineDash([]);
  g.lineCap = 'round';
  g.shadowBlur = 0;
  if (!motion) {
    arc(g, to, 10, Math.PI, Math.PI, color, 1 - ms / FLAK_LIFE_MS, 1.4);
  } else if (tier === 'pointDefense') burst();
  else if (tier === 'missileDefense') intercept();
  else railgun();
  g.restore();
}
