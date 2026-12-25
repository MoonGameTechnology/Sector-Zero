import { hoursToMs, type Context } from '../../packages/shared-core/src/action/types';
import type { Hero } from '../../packages/shared-core/src/index';
import { rankedHeroAbility } from '../../packages/shared-core/src/util/heroCardSkills';
import { heroLight, sat } from './heroLight';
import { glowOn } from './graphicsPrefs';

type Point = { x: number; y: number };
type Box = { left: number; right: number; top: number; bottom: number };
export interface ScanTag {
  center: Point;
  radius: number;
  text: string;
  colour: string;
  alpha: number;
}

// The room clock affects the displayed ETA only. The arc compares two durations
// in the same simulation units, including the match's pinned rank and timeScale.
export function scanProgress(until: number, hero: Hero, context: Context) {
  const remaining = until - context.now;
  if (!(remaining > 0)) return;
  const base = context.data.heroAbilities.scan;
  const hours = base && rankedHeroAbility('scan', base, hero.skillRanks).params.durationHours;
  const duration = typeof hours === 'number' ? hoursToMs(context, hours) : 0;
  const fraction =
    duration > 0 && Number.isFinite(duration) ? sat(remaining / duration) : undefined;
  const colour = fraction !== undefined && fraction <= 0.1 ? '#ffbf52' : '#45e1fa';
  return { remaining, fraction, colour };
}

export function paintScanArc(g: CanvasRenderingContext2D, tag: ScanTag, fraction: number): void {
  const { center, radius, colour, alpha } = tag;
  const { arc, glow, spoke } = heroLight(g);
  const a = -Math.PI / 2 + 0.52,
    end = 1.5 * Math.PI - 0.15;
  const length = (end - a) * fraction;
  const head = end - length;
  const r = radius + 6;
  g.save();
  g.translate(center.x, center.y);
  g.globalAlpha *= alpha;
  g.lineCap = 'butt';
  g.setLineDash([]);
  arc(r, a, end - a, '#508393', 0.32, 2.5);
  if (glowOn()) {
    arc(r, head, length, colour, 0.1, 10);
    arc(r, head, length, colour, 0.24, 5.5);
  }
  arc(r, head, length, colour, 0.96, 2.3);
  const ticks = radius >= 90 ? 24 : radius >= 42 ? 12 : 4;
  for (let i = 0; i <= ticks; i++) {
    const v = a + ((end - a) * i) / ticks;
    const big = i % (ticks / 4) === 0;
    spoke(
      v,
      r + 3,
      r + (big ? 9 : 6),
      v >= head ? colour : '#71929e',
      v >= head ? 0.94 : 0.52,
      big ? 1.8 : 1,
    );
  }
  g.translate(Math.cos(head) * r, Math.sin(head) * r);
  glow(0, 0, 14, 14, colour, 0.8);
  g.rotate(Math.PI / 4);
  const size = radius < 42 ? 2.5 : 3.7;
  g.fillStyle = '#061521';
  g.fillRect(-size, -size, size * 2, size * 2);
  g.strokeStyle = colour;
  g.lineWidth = 1.6;
  g.strokeRect(-size, -size, size * 2, size * 2);
  g.fillStyle = '#defcff';
  g.fillRect(-size / 2, -size / 2, size, size);
  g.restore();
}

// Prefer twelve o'clock. Nearby labels can move the clock along the upper rim.
// A large zoom can put the rim beyond the HUD while the scanned area is still in view.
export function scanLabelPoint(
  center: Point,
  radius: number,
  half: number,
  bounds: Box,
  occupied: readonly Box[],
): Point | undefined {
  const left = bounds.left + half + 2,
    right = bounds.right - half - 2;
  const top = bounds.top + 13,
    bottom = bounds.bottom - 15;
  if (
    right < left ||
    top > bottom ||
    center.x < bounds.left - radius ||
    center.x > bounds.right + radius ||
    center.y < bounds.top - radius ||
    center.y > bounds.bottom + radius + 42
  )
    return;
  let best: Point | undefined;
  let score = Infinity;
  for (const offset of [0, -0.32, 0.32, -0.59, 0.59]) {
    const x = Math.round(
      Math.max(left, Math.min(right, center.x + Math.sin(offset) * (radius + 31))),
    );
    const y = Math.round(
      Math.max(top, Math.min(bottom, center.y - Math.cos(offset) * (radius + 31))),
    );
    let overlap = 0;
    for (const b of occupied) {
      overlap +=
        Math.max(0, Math.min(x + half + 2, b.right) - Math.max(x - half - 2, b.left)) *
        Math.max(0, Math.min(y + 15, b.bottom) - Math.max(y - 12, b.top));
    }
    if (!overlap) return { x, y };
    if (overlap < score) {
      score = overlap;
      best = { x, y };
    }
  }
  return best;
}

export function paintScanLabel(
  g: CanvasRenderingContext2D,
  tag: ScanTag,
  bounds: Box,
  occupied: Box[],
): void {
  g.save();
  g.font = 'bold 13px ui-monospace, monospace';
  const b = Math.ceil(g.measureText(tag.text).width / 2) + 8;
  const at = scanLabelPoint(tag.center, tag.radius, b, bounds, occupied);
  if (at) {
    occupied.push({ left: at.x - b - 2, right: at.x + b + 2, top: at.y - 12, bottom: at.y + 15 });
    g.translate(at.x, at.y);
    g.shadowBlur = 0;
    g.globalAlpha *= tag.alpha;
    g.setLineDash([]);
    g.fillStyle = '#04121ef5';
    g.fillRect(-b, -10, 2 * b, 20);
    g.strokeStyle = tag.colour + '55';
    g.lineWidth = 0.8;
    g.strokeRect(-b, -10, 2 * b, 20);
    const { line } = heroLight(g);
    for (const sign of [-1, 1]) {
      line(sign * b, -5, sign * b, 5, tag.colour, 1, 1.35);
      line(sign * (b - 4), -10, sign * b, -10, tag.colour, 1);
      line(sign * (b - 4), 10, sign * b, 10, tag.colour, 1);
    }
    g.fillStyle = tag.colour;
    g.beginPath();
    g.moveTo(-3, 12);
    g.lineTo(3, 12);
    g.lineTo(0, 15);
    g.fill();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = tag.colour === '#ffbf52' ? tag.colour : '#defcff';
    g.fillText(tag.text, 0, 0.7);
  }
  g.restore();
}
