import { rgba } from '../../packages/client/src/holoDraw';
import { fxBreath, motionOn } from './graphicsPrefs';
import { HOSTILE } from './mapPalette';

export function attackPathColor(now: number, pursuit = false): string {
  if (pursuit) return rgba('#c287ff', fxBreath(now, { base: 0.8, amp: 0.18, period: 1820 }));
  return rgba(HOSTILE, fxBreath(now, { base: 0.77, amp: 0.14, period: 310 }));
}

type Point = { x: number; y: number };

/** One wave travels the whole road, including turns. Keep the dash phase
 * continuous at junctions and local to this stroke. */
export function strokeAttackPath(g: CanvasRenderingContext2D, points: readonly Point[], now: number, pursuit = false): void {
  if (points.length < 2) return;
  const moving = motionOn();
  const phase = moving ? -((now * 0.015) % (pursuit ? 13 : 11)) : 0;
  g.save();
  g.setLineDash(pursuit ? [7, 6] : [6, 5]);
  if (pursuit) {
    g.lineCap = 'round';
    g.lineWidth = 2;
  }
  g.lineDashOffset = phase;
  g.strokeStyle = attackPathColor(now, pursuit);
  g.beginPath();
  g.moveTo(points[0]!.x, points[0]!.y);
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    const p = points[i]!, prev = points[i - 1]!;
    if (moving) length += Math.hypot(p.x - prev.x, p.y - prev.y);
    g.lineTo(p.x, p.y);
  }
  g.stroke();
  if (moving && length > 0) {
    const radius = Math.min(64, length * 0.18);
    const period = pursuit ? 1820 : 2500;
    const centre = (now % period) / period * (length + 2 * radius) - radius;
    let start = 0;
    for (let i = 1; i < points.length && start < centre + radius; i++) {
      const a = points[i - 1]!, b = points[i]!;
      const dx = b.x - a.x, dy = b.y - a.y, span = Math.hypot(dx, dy);
      if (span > 0 && start + span > centre - radius) {
        const lo = (centre - radius - start) / span, hi = (centre + radius - start) / span;
        const wave = g.createLinearGradient(a.x + lo * dx, a.y + lo * dy, a.x + hi * dx, a.y + hi * dy);
        wave.addColorStop(0, pursuit ? 'rgba(190,130,255,0)' : 'rgba(255,118,92,0)');
        wave.addColorStop(0.5, pursuit ? '#f8e9ff' : '#ffa27d');
        wave.addColorStop(1, pursuit ? 'rgba(190,130,255,0)' : 'rgba(255,118,92,0)');
        g.strokeStyle = wave;
        g.lineDashOffset = phase + start;
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
        g.stroke();
      }
      start += span;
    }
  }
  g.restore();
}
