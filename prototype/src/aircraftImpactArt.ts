import { flightSlot } from '../../packages/client/src/flightFormation';
import { drawShipShape, type ShipShapeId } from '../../packages/client/src/shipShapes';

type Point = { x: number; y: number };
export interface WingHit {
  count: number;
  downed: number;
  heading: number;
  shapes: ShipShapeId[];
}
export const WING_HIT_MS = 850;
export const MAX_LOSS_GLYPHS = 8;

/** The shot travels towards one aircraft. Only confirmed losses leave tumbling fragments. */
export function paintWingHit(g: CanvasRenderingContext2D, hit: WingHit, from: Point | null, to: Point, t: number, motion: boolean): void {
  const count = Math.max(1, hit.count);
  const slot = flightSlot(count, count - 1);
  const cos = Math.cos(hit.heading), sin = Math.sin(hit.heading);
  const end = { x: to.x + cos * slot.x - sin * slot.y, y: to.y + sin * slot.x + cos * slot.y };
  g.save();
  g.lineCap = 'round';
  g.setLineDash([]);
  if (from && (motion ? t < 0.32 : t < 0.55)) {
    const dx = end.x - from.x, dy = end.y - from.y;
    const length = Math.hypot(dx, dy);
    const head = motion ? Math.min(1, t / 0.22) : 1;
    const tail = Math.max(0, head - 18 / Math.max(1, length));
    g.strokeStyle = '#ffb765';
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(from.x + dx * tail, from.y + dy * tail);
    g.lineTo(from.x + dx * head, from.y + dy * head);
    g.stroke();
  }
  const age = (t - (from && motion ? 0.22 : 0)) / (from && motion ? 0.78 : 1);
  if (age >= 0 || (hit.downed && !from)) {
    g.translate(to.x, to.y);
    g.rotate(hit.heading);
    const glyphs = Math.min(MAX_LOSS_GLYPHS, Math.max(1, hit.downed));
    for (let i = 0; i < glyphs; i++) {
      const part = flightSlot(count, Math.max(0, count - i - 1));
      const k = Math.max(0, age - i * 0.015);
      g.save();
      g.translate(part.x, part.y);
      g.globalAlpha *= Math.max(0, 1 - k);
      if (hit.downed && k < 0.29) {
        g.save();
        g.rotate(Math.PI / 2);
        g.scale(part.scale * 0.68, part.scale * 0.68);
        g.translate(-12, -12);
        g.fillStyle = age < 0 ? '#ff615c' : '#ffa454';
        g.strokeStyle = '#fff0bd';
        drawShipShape(g, hit.shapes[i] ?? 'fighter', false);
        g.restore();
      }
      if (age < 0) { g.restore(); continue; }
      g.strokeStyle = hit.downed ? '#ffad57' : '#ffe4aa';
      g.lineWidth = 1.4;
      for (let j = 0; j < (hit.downed ? 5 : 3); j++) {
        const angle = j * 2.4 + i * 1.7;
        const radius = motion ? 2 + k * (hit.downed ? 18 : 6) : 3;
        const x = Math.cos(angle) * radius, y = Math.sin(angle) * radius;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + Math.cos(angle + k) * (hit.downed ? 3.5 : 2), y + Math.sin(angle + k) * 3);
        g.stroke();
      }
      g.restore();
    }
  }
  g.restore();
}
