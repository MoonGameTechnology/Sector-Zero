import { rgba } from '../../packages/client/src/holoDraw';
import { FLEET_COUNT_FONT } from '../../packages/client/src/fleetCountBadge';
import { cargoColors, type FleetCargo } from './fleetCargo';
import type { FleetGauge, GaugeEffect } from './fleetGauge';
import { HULL_DELAY } from './fleetHitArt';
import type { gaugeImpact } from './fleetHits';
import type { Pool } from './fleetSummary';
import { paintAuraIcon } from './heroAuraArt';
import { drawChevron } from './veteranChevrons';

type Canvas = CanvasRenderingContext2D;
type Impact = ReturnType<typeof gaugeImpact>;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const fraction = (p: Pool) => (p.max > 0 ? clamp(p.cur / p.max) : 0);
const TAU = 2 * Math.PI;

export function gaugeLevel(pool: Pool, before: Pool | undefined, age: number): number {
  const end = fraction(pool);
  if (!before || age >= 495) return end;
  const start = fraction(before);
  return start + (end - start) * smooth((age - 55) / 440);
}

function dot(g: Canvas, x: number, y: number, r: number, color: string): void {
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
}

function line(
  g: Canvas,
  x: number,
  y: number,
  x2: number,
  y2: number,
  color: string,
  width: number,
): void {
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x2, y2);
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke();
}

function meter(
  g: Canvas,
  x: number,
  y: number,
  pool: Pool,
  shield: boolean,
  hit: Impact,
  glow: boolean,
): void {
  const side = shield ? 1 : -1;
  const start = Math.PI / 2 - side * 0.3;
  const angle = (pct: number) => start - side * (Math.PI - 0.6) * pct;
  const arc = (r: number, a: number, b: number, ink: string, w: number) => {
    if (b <= a) return;
    g.beginPath();
    g.arc(x, y, r, angle(a), angle(b), shield);
    g.strokeStyle = ink;
    g.lineWidth = w;
    g.stroke();
  };
  if (pool.max <= 0) {
    if (shield)
      for (let i = 0; i < 5; i++) arc(15.35, (i + 0.38) / 5, (i + 0.62) / 5, '#465e72', 1.4);
    return;
  }
  const key = shield ? 'shield' : 'hull';
  const active = hit?.hit[key] ? hit : null;
  const age = active ? active.age - (!shield && active.hit.shield ? HULL_DELAY : 0) : Infinity;
  const previous = active?.hit.before?.[key];
  const pct = gaugeLevel(pool, previous, age);
  const old = previous ? fraction(previous) : pct;
  const ink = shield ? '#54ccff' : pct < 0.3 ? '#ff785f' : pct < 0.55 ? '#ffbd5b' : '#77e996';
  arc(15.35, 0, 1, shield ? '#194566' : '#2e4644', 3.3);
  arc(15.35, 0, pct, ink, 3.3);
  if (age >= 0 && age < 820) {
    const alpha = g.globalAlpha;
    const accent = shield ? '#60ddff' : '#ff7741';
    const flash = smooth(age / 50) * (1 - smooth((age - 85) / 290));
    const tail = old + (pct - old) * smooth((age - 360) / 390);
    g.globalAlpha = alpha * 0.91 * (1 - smooth((age - 320) / 500));
    arc(15.35, pct, tail, shield ? '#e1faff' : accent, 3.15);
    if (flash > 0) {
      g.globalAlpha = alpha * flash;
      if (glow) {
        g.shadowColor = accent;
        g.shadowBlur = 10;
      }
      arc(15.35, 0, old || 1, accent, 4);
      arc(15.35, 0, old || 1, shield ? '#e1faff' : '#ffdeac', 2.45);
      if (glow) g.shadowBlur = 0;
    }
    const w = 1 - (1 - clamp(age / 570)) ** 3;
    g.globalAlpha = alpha * 0.8 * smooth(age / 51) * (1 - smooth((age - 75) / 480));
    arc(17.2 + w * 4.9, 0.07 + w * 0.19, 0.93 - w * 0.19, accent, 1.2 - 0.8 * w);
    g.globalAlpha = alpha;
  }
  if (pct > 0.002)
    dot(g, x + 15.35 * Math.cos(angle(pct)), y + 15.35 * Math.sin(angle(pct)), 1.08, '#ebffff');
}

function hold(g: Canvas, x: number, y: number, c: FleetCargo): void {
  const left = x - 18.5;
  g.fillStyle = '#040e17';
  g.fillRect(x - 20, y + 19, 40, 7);
  g.fillStyle = '#293e4d';
  g.fillRect(left, y + 20.5, 37, 4);
  const scale = 37 / Math.max(1, c.capacity, c.used + c.reserved + c.aloft);
  let u = left;
  for (const row of c.rows) {
    const w = scale * row.places;
    g.fillStyle = cargoColors[row.kind];
    if (w > 0) g.fillRect(u, y + 20.5, w, 4);
    u += w;
  }
  const end = u + scale * (c.reserved + c.aloft);
  for (; u < end; u += 3) {
    line(g, u, y + 24, Math.min(end, u + 2), y + 21, '#a6bbc9', 1);
  }
  if (c.over) line(g, x - 18, y + 26, x + 18, y + 26, '#ff8b7e', 1);
}

export const ICON_STEP = 18;
export const ICON_Y = 29;
function icon(g: Canvas, x: number, y: number, e: GaugeEffect, more: number, glow: boolean): void {
  if (e.kind === 'aura' && !more) return paintAuraIcon(g, x, y, e, glow);
  const good = e.kind === 'march' || e.kind === 'retreat' || (e.kind === 'cloak' && !e.broken);
  const c = more ? '#cae0f6' : good ? '#67f6c2' : '#ff8780';
  g.beginPath();
  g.roundRect(x - 7.65, y - 7.65, 15.3, 15.3, 3.7);
  g.fillStyle = more ? '#0c2032' : good ? '#06261e' : '#30121d';
  g.fill();
  g.strokeStyle = c;
  g.lineWidth = 0.85;
  g.stroke();
  const chevron = (dy: number, d: number) => {
    line(g, x - 3.5, y + dy + d * 1.35, x, y + dy - d * 1.35, c, 1.5);
    line(g, x, y + dy - d * 1.35, x + 3.5, y + dy + d * 1.35, c, 1.5);
  };
  if (more) {
    g.font = '700 10px ui-monospace,monospace';
    g.fillStyle = c;
    g.fillText('+' + more, x, y + 0.5);
  } else if (e.kind === 'march' || e.kind === 'slow') {
    const d = good ? 1 : -1;
    chevron(-2.05, d);
    chevron(2.05, d);
  } else if (e.kind === 'wear') {
    g.beginPath();
    g.moveTo(x - 4, y - 4);
    g.lineTo(x + 4, y - 4);
    g.lineTo(x + 4, y + 1);
    g.lineTo(x, y + 5);
    g.lineTo(x - 4, y + 1);
    g.closePath();
    g.lineWidth = 1.2;
    g.stroke();
    line(g, x + 1, y - 4, x - 1, y, c, 1.4);
    line(g, x - 1, y, x + 1, y, c, 1.4);
    line(g, x + 1, y, x - 1, y + 4, c, 1.4);
  } else if (e.kind === 'formation') {
    chevron(2.65, -1);
    for (const j of [-3, 0, 3]) dot(g, x + j, y - 2.5, 1.2, c);
  } else if (e.kind !== 'aura') {
    g.font = 'bold 12px sans-serif';
    g.fillStyle = c;
    g.fillText({ retreat: '↶', blackout: 'ϟ', hunger: '!', cloak: '◌' }[e.kind], x, y + 0.5);
  }
}

export function drawGaugeTether(
  g: Canvas,
  x: number,
  y: number,
  anchor: { x: number; y: number },
  col: string,
  selected: boolean,
): void {
  const angle = Math.atan2(y - anchor.y, x - anchor.x);
  const sx = anchor.x + Math.cos(angle) * 11.5;
  const sy = anchor.y + Math.sin(angle) * 11.5;
  line(g, sx, sy, x, y, '#03141c', 2.8);
  line(g, sx, sy, x, y, rgba(col, selected ? 1 : 0.82), selected ? 1.6 : 1);
  dot(g, sx, sy, 1.8, col);
  dot(g, sx, sy, 0.81, '#efffff');
}

/** No per-fleet canvas save/restore or offscreen textures on mobile. */
export function drawGauge(
  g: Canvas,
  x: number,
  y: number,
  anchor: { x: number; y: number } | null,
  ships: number,
  col: string,
  model: FleetGauge,
  selected: boolean,
  veteran: number,
  hit: Impact,
  glow: boolean,
  pop = 0,
  effectOpacity = 1,
): void {
  const { lineCap, lineJoin } = g;
  g.lineCap = g.lineJoin = 'round';
  if (anchor) drawGaugeTether(g, x, y, anchor, col, selected);
  if (pop) {
    g.save();
    g.translate(x, y);
    g.scale(1 + pop, 1 + pop);
    g.translate(-x, -y);
  }
  dot(g, x, y, 18.3, '#020a11');
  dot(g, x, y, 12.6, '#0b1c29');
  dot(g, x, y, 12.6, rgba(col, selected ? 0.25 : 0.1));
  g.strokeStyle = rgba(col, 0.68);
  g.lineWidth = 0.9;
  g.stroke();
  meter(g, x, y, model.hull, false, hit, glow);
  meter(g, x, y, model.shield, true, hit, glow);
  for (const sign of [-1, 1]) {
    g.beginPath();
    g.moveTo(x - 2.8, y + sign * 16.8);
    g.lineTo(x + 2.8, y + sign * 16.8);
    g.lineTo(x, y + sign * 13.4);
    g.closePath();
    g.fillStyle = col;
    g.fill();
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#f3fcff';
  g.font = ships > 99 ? 'bold 12px ui-monospace,monospace' : FLEET_COUNT_FONT;
  g.fillText(String(ships), x, y + 0.7, 23);
  if (pop) g.restore();
  if (model.cargo) hold(g, x, y, model.cargo);
  const n = Math.min(3, model.effects.length);
  const alpha = g.globalAlpha;
  if (n) g.globalAlpha *= effectOpacity;
  for (let i = 0; i < n; i++) {
    icon(
      g,
      x + (i - (n - 1) / 2) * ICON_STEP,
      y - ICON_Y,
      model.effects[i]!,
      i === 2 && model.effects.length > 3 ? model.effects.length - 2 : 0,
      glow,
    );
  }
  if (n) g.globalAlpha = alpha;
  if (veteran > 0) drawChevron(g, x, y - 9);
  g.lineCap = lineCap;
  g.lineJoin = lineJoin;
}
