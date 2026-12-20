import { runClockText } from '../../decisions/runClock';
import { networkClockScale } from './matchRulesCatalog';
import { runClockShown } from './format';
import { insets, viewWidth } from './mapCamera';
import { paintDecoyLabel, type DecoyTag } from './heroDecoyArt';
import { paintScanLabel, type ScanTag } from './heroScanTimer';

/** A course label uses the same clocks as the displayed flight, including match speed. */
export function flightEta(leftMs: number): string {
  const ms = Math.max(0, leftMs);
  const text = runClockShown() ? runClockText(ms) : runClockText(ms, networkClockScale());
  return text.padStart(5, '0');
}

export function abilityEta(leftMs: number): string {
  const time = flightEta(leftMs);
  return time.length === 5 ? '0:' + time : time;
}

type FlightTag = { at: { x: number; y: number }; colour: string } & (
  | { name: string; count: number; eta?: string }
  | { name?: never; count?: never; eta: string }
);
type Box = { left: number; right: number; top: number; bottom: number };
const tags: FlightTag[] = [];
const scans: ScanTag[] = [];
const decoys: DecoyTag[] = [];

export function queueDecoyLabel(tag: DecoyTag): void { decoys.push(tag); }

export function queueScanLabel(tag: ScanTag): void { scans.push(tag); }
const occupied: Box[] = [];

export function queueFlightTag(tag: FlightTag): void { tags.push(tag); }

/** Worlds are painted between the flights and their labels. Reserve the marker,
 * name and subtitle so a short flight near its launch world stays readable. */
export function reserveFlightLabelSpace(ctx: CanvasRenderingContext2D, text: string, x: number, y: number): void {
  if (tags.length || scans.length || decoys.length) occupied.push({ left: x - 30, right: x + ctx.measureText(text).width + 3,
    top: y - 14, bottom: y + 17 });
}

export function reserveFlightBadge(x: number, y: number, w: number, h: number): void {
  if (tags.length || scans.length || decoys.length) occupied.push({ left: x - 2, right: x + w + 2, top: y - 2, bottom: y + h + 2 });
}

function drawTag(ctx: CanvasRenderingContext2D, { at, name, count = 1, colour, eta }: FlightTag): void {
  const label = count > 1 ? `${name} ·${count}` : name;
  ctx.save();
  ctx.shadowBlur = 0;
  ctx.setLineDash([]);
  ctx.font = '9px ui-monospace, monospace';
  const width = Math.max(label ? ctx.measureText(label).width : 0, (eta?.length ?? 0) * 7);
  // Fleets already have a hull counter. Give the clock its own single-line callout.
  const span = !label ? 10 : count > 5 ? Math.ceil(Math.sqrt(count)) * 4 : count > 1 ? 10 : 4;
  const above = label ? 12 : 7, below = !label ? 7 : eta ? 14 : 0;
  const screenWidth = viewWidth();
  const screenHeight = ctx.canvas.clientHeight;
  let bestScore = Infinity;
  let side = 1, vertical = -1, x = 0, y = 0;
  for (const dir of [-1, 1]) {
    for (const sign of [1, -1]) {
      // When the space above a fleet is taken, keep the leader above its hull badge.
      const tx = at.x + sign * 27, ty = at.y + dir * (!label && dir > 0 ? 9 : span + 11);
      const left = sign === 1 ? tx : tx - width, right = left + width;
      const top = ty - above, bottom = ty + below;
      let score = left < 1 || right > screenWidth || top < 1 || bottom > screenHeight ? 100000 : 0;
      for (const b of occupied) {
        score += Math.max(0, Math.min(right, b.right) - Math.max(left, b.left)) *
          Math.max(0, Math.min(bottom, b.bottom) - Math.max(top, b.top));
      }
      if (score < bestScore) { bestScore = score; side = sign; vertical = dir; x = tx; y = ty; }
    }
  }
  const left = side === 1 ? x : x - width;
  occupied.push({ left, right: left + width, top: y - above, bottom: y + below });
  ctx.strokeStyle = colour;
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  if (!label && vertical > 0) ctx.moveTo(at.x + side * 10, at.y + 4);
  else ctx.moveTo(at.x + side * 5, at.y + vertical * span);
  ctx.lineTo(at.x + side * 17, y);
  ctx.lineTo(at.x + side * 23, y);
  ctx.stroke();
  ctx.textAlign = side === 1 ? 'left' : 'right';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 2.8;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#07121c';
  if (label) {
    ctx.fillStyle = colour;
    ctx.strokeText(label, x, y - 6);
    ctx.fillText(label, x, y - 6);
  }
  if (eta !== undefined) {
    ctx.font = '500 11px ui-monospace, monospace';
    ctx.fillStyle = '#e3ecec';
    const baseline = label ? y + 7 : y;
    ctx.strokeText(eta, x, baseline);
    ctx.fillText(eta, x, baseline);
  }
  ctx.restore();
}

export function drawFlightTags(ctx: CanvasRenderingContext2D): void {
  for (const tag of tags) drawTag(ctx, tag);
  if (scans.length || decoys.length) {
    const bounds = { ...insets(), left: 0, right: viewWidth() };
    for (const tag of scans) paintScanLabel(ctx, tag, bounds, occupied);
    for (const tag of decoys) paintDecoyLabel(ctx, tag, bounds, occupied);
    scans.length = 0;
    decoys.length = 0;
  }
  tags.length = 0;
  occupied.length = 0;
}
