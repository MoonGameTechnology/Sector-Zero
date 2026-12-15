import { rgba } from '../../packages/client/src/holoDraw';
import { FLAK_LIFE_MS, INTERCEPT_ARRIVAL, flakBurstRadius, flakDashOffset, flakLook, type FlakTier } from './flakTiers';
import { fadeOf } from './flashFx';
import type { XY } from './fireEffects';

/** Screen-space frame of a volley. The missile interceptor travels before it flashes. */
export function drawFlakShot(cx: CanvasRenderingContext2D, tier: FlakTier, a: XY, b: XY,
  progress: number, blur: (size: number) => number, destroyed = false): void {
  const look = flakLook(tier);
  const missile = tier === 'missileDefense';
  // At a planet the terminal approach can project onto the very same pixel.
  const origin = missile && Math.hypot(a.x - b.x, a.y - b.y) < 3 ? { x: a.x - 8, y: a.y + 8 } : a;
  const arrival = INTERCEPT_ARRIVAL;
  const tip = missile ? Math.min(1, progress / arrival) : 1;
  const tail = missile ? Math.max(0, Math.min(1, progress / arrival - 0.38)) : 0;
  const impact = missile ? Math.max(0, (progress - arrival) / (1 - arrival)) : progress;
  const fade = fadeOf(impact);
  cx.strokeStyle = rgba(look.color, look.alpha * fade);
  cx.lineWidth = look.width;
  cx.setLineDash(missile ? [] : [...look.dash]);
  cx.lineDashOffset = flakDashOffset(progress * FLAK_LIFE_MS);
  cx.shadowColor = look.color;
  cx.shadowBlur = blur(look.blur);
  cx.beginPath();
  cx.moveTo(origin.x + (b.x - origin.x) * tail, origin.y + (b.y - origin.y) * tail);
  cx.lineTo(origin.x + (b.x - origin.x) * tip, origin.y + (b.y - origin.y) * tip);
  cx.stroke();
  cx.setLineDash([]);
  if (tip < 1) return;
  cx.fillStyle = rgba(look.burstColor, 0.8 * fade);
  cx.beginPath();
  cx.arc(b.x, b.y, flakBurstRadius(look, impact), 0, Math.PI * 2);
  cx.fill();
  if (missile && destroyed) {
    cx.beginPath();
    cx.arc(b.x, b.y, 4 + impact * 19, 0, Math.PI * 2);
    cx.stroke();
  }
}
