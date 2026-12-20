import { motionOn } from './graphicsPrefs';
import { envelope, heroLight } from './heroLight';
import { smooth } from './roadClash';

const violet = '#9947ff';
const pale = '#d6a5ff';
const TAU = Math.PI * 2;
const firstPaint = new Map<string, { start: number; until: number; seen: number }>();

export function clearOldLocks(now: number): void {
  for (const [id, lock] of firstPaint) if (now - lock.seen > 2000) firstPaint.delete(id);
}

/** Four converging arcs anchored to the displayed ship, even on a cosmetic orbit. */
export function drawInterceptionLock(
  g: CanvasRenderingContext2D, id: string, at: { x: number; y: number }, until: number, clock: number,
): void {
  const prior = firstPaint.get(id);
  const age = Math.max(0, clock - (prior?.until === until ? prior.start : clock));
  if (prior?.until !== until) firstPaint.set(id, { start: clock, until, seen: clock });
  else prior.seen = clock;
  const t = motionOn() ? age / 1000 : 1.4;
  const enter = smooth(t / 0.56);
  const pulse = (1 + Math.cos((t - 0.52) * TAU / 1.82)) / 2;
  const r = 22 + (1 - enter) ** 2 * 27 + 2.6 * (1 - pulse);
  const { arc, glow, line } = heroLight(g);
  g.save();
  g.translate(at.x, at.y);
  g.globalAlpha *= smooth(t / 0.19);
  g.setLineDash([]);
  for (let i = 0; i < 4; i++) {
    g.save();
    g.rotate(TAU * (i + 0.5) / 4 + (1 - enter) * 0.35);
    arc(r, -0.32, 0.64, violet, 0.18, 4);
    arc(r, -0.32, 0.64, pale, 0.94, 1.9);
    arc(r + 3.3, -0.25, 0.5, '#ac62ff', 0.48, 1.1);
    line(r - 3.1, 0, r + 2.5, 0, '#f3deff', 0.74 + pulse * 0.26, 1.45);
    glow(r, 0, 8, 11, violet, 0.43 + pulse * 0.28);
    g.restore();
  }
  for (const offset of [0, 0.9]) {
    const phase = ((t + offset) % 1.8) / 1.8;
    const alpha = envelope(phase, 0.06, 0.25, 0.58, 1);
    for (const sign of [-1, 1]) {
      const x = sign * (r + 3 + 13 * (1 - phase));
      for (const y of [-4, 4]) line(x + sign * 3.6, y, x, 0, pale, alpha, 1.5);
      glow(x, 0, 6, 9, violet, alpha * 0.47);
    }
  }
  const flash = envelope(t, 0.36, 0.53, 0.61, 1.15);
  glow(0, 0, 41, 4, violet, 0.63 * flash);
  glow(0, 0, 26, 26, violet, 0.4 * flash);
  g.restore();
}
