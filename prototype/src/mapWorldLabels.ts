import { reserveFlightLabelSpace } from './flightTag';
import { strikeAim } from './interaction';

// Only labels actually drawn in the current missile aim can receive a target tap.
const aimLabels: { id: string; x: number; y: number; width: number }[] = [];

/** Text with a dark halo: a border line crossing the name no longer cuts through its letters
 *  (UI audit 2026-12-09, finding 16). The halo ignores the caller's glow shadow. */
export function haloText(cx: CanvasRenderingContext2D, text: string, x: number, y: number): void {
  const { shadowBlur, lineWidth, lineJoin, strokeStyle } = cx;
  cx.shadowBlur = 0;
  cx.lineWidth = 3;
  cx.lineJoin = 'round';
  cx.strokeStyle = 'rgba(2,8,14,0.9)';
  cx.strokeText(text, x, y);
  cx.shadowBlur = shadowBlur;
  cx.lineWidth = lineWidth;
  cx.lineJoin = lineJoin;
  cx.strokeStyle = strokeStyle;
  cx.fillText(text, x, y);
}

export function drawWorldLabel(cx: CanvasRenderingContext2D, id: string, text: string, x: number, y: number, centered = false): void {
  if (centered) x -= cx.measureText(text).width / 2;
  haloText(cx, text, x, y);
  reserveFlightLabelSpace(cx, text, x, y);
  if (strikeAim?.missile) aimLabels.push({ id, x, y, width: cx.measureText(text).width });
}

export function missileWorldLabelAt(x: number, y: number): string | undefined {
  for (let i = aimLabels.length - 1; i >= 0; i--) {
    const l = aimLabels[i]!;
    if (x >= l.x && x <= l.x + l.width && y >= l.y - 10 && y <= l.y + 5) return l.id;
  }
  return undefined;
}

export function clearWorldLabels(): void {
  aimLabels.length = 0;
}
