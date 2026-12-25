import { rgba } from '../../packages/client/src/holoDraw';
import { FLAK_LIFE_MS, flakBurstRadius, flakDashOffset, flakLook, type FlakTier } from './flakTiers';
import { fadeOf } from './flashFx';
import type { XY } from './fireEffects';
import { paintDefense, type DefenseOptions } from './defenseFireArt';
import { motionOn } from './graphicsPrefs';

/** All coordinates are screen-space. The three dedicated weapons have their own timing. */
export function drawFlakShot(cx: CanvasRenderingContext2D, tier: FlakTier, a: XY, b: XY,
  progress: number, blur: (size: number) => number, options: DefenseOptions = {}): void {
  if (tier === 'pointDefense' || tier === 'missileDefense' || tier === 'orbital') {
    paintDefense(cx, tier, a, b, progress * FLAK_LIFE_MS, motionOn(), options);
    return;
  }
  const look = flakLook(tier);
  const fade = fadeOf(progress);
  cx.strokeStyle = rgba(look.color, look.alpha * fade);
  cx.lineWidth = look.width;
  cx.setLineDash([...look.dash]);
  cx.lineDashOffset = flakDashOffset(progress * FLAK_LIFE_MS);
  cx.shadowColor = look.color;
  cx.shadowBlur = blur(look.blur);
  cx.beginPath();
  cx.moveTo(a.x, a.y);
  cx.lineTo(b.x, b.y);
  cx.stroke();
  cx.setLineDash([]);
  cx.fillStyle = rgba(look.burstColor, 0.8 * fade);
  cx.beginPath();
  cx.arc(b.x, b.y, flakBurstRadius(look, progress), 0, Math.PI * 2);
  cx.fill();
}
