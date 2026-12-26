import { reserveFlightBadge } from './flightTag';
/** Map badges for parked aircraft and missiles on owned planets and carriers.
 * The same geometry drives drawing, tapping, card anchors and tutorial highlights. */
import type { GameState } from '../../packages/shared-core/src/index';
import type { MapLod } from '../../packages/client/src/mapLod';
import { hangarBadges, type BadgeHit, type HangarBadge } from '../../decisions/hangarBadge';
import { data } from './game';
import { fleetHangar, planetHangar, type HangarView } from './hangarPanel';
import { selSquadron } from './interaction';
import { mapArtSizes, visible, world, viewWidth } from './mapCamera';
import { fleetBadgeBox } from './fleetBadges';
import { worldName } from './planetName';
import { drawSpyMarks } from './mapSpies';

/** Что значкам нужно от игры. */
export interface MapHangarsHost {
  world(): GameState;
  me(): string;
  ctx(): CanvasRenderingContext2D;
}

let game: MapHangarsHost;
type HangarHit = BadgeHit & { kind: HangarBadge['kind'] };
let hits: HangarHit[] = [];
/** Значок этого кадра по месту: id мира или флота-носителя. Его ищет обучение. */
let bySpot = new Map<string, HangarHit[]>();

/** Подключить значки к игре. Зовётся из `main.ts` один раз, до первого кадра. */
export function initMapHangars(host: MapHangarsHost): void {
  game = host;
}

/** Значки, нарисованные в этом кадре: их точки и эскадры за ними. */
export function hangarHits(): readonly HangarHit[] {
  return hits;
}

/** Прямоугольник значка места (`id` мира или носителя) в этом кадре; `null` — не нарисован. */
export function hangarBadgeRect(
  spot: string,
): { left: number; top: number; width: number; height: number } | null {
  const h = bySpot.get(spot)?.[0];
  if (!h) return null;
  // Подсветка обучения шире значка: пальцу нужна цель побольше, и её разбирает `mapTapSelect.ts`.
  const halfW = Math.max(h.halfW, 22);
  const halfH = Math.max(h.halfH, 22);
  return { left: h.x - halfW, top: h.y - halfH, width: halfW * 2, height: halfH * 2 };
}

/** Середина правого края значка, за которым стоит эскадра `id`, — якорь её окна на ПК: окно
 *  встаёт правее значка и не накрывает ни мир, ни сам значок. `null` — значок в этом кадре
 *  не нарисован (далёкий зум). */
export function hangarBadgeEdge(id: string): { x: number; y: number } | null {
  const h = hits.find((hit) => hit.squadronIds.includes(id));
  return h ? { x: h.x + h.halfW, y: h.y } : null;
}

const READY = '#5fe0d0';
const WAIT = '#8a9aa0';
const DOT = '#f2c94c';
/** Шрифт имени мира (`mapWorlds.ts`) — по нему меряется, где имя кончается. */
const NAME_FONT = '700 12px ui-monospace,Menlo,monospace';
const BADGE_FONT = '700 11px ui-monospace,Menlo,monospace';

/** Нарисовать значки своих баз: мира — в строке его имени, носителя — у его плашки. За ними —
 *  свои шпионы (SPM-1, `mapSpies.ts`): корабли в пути и «🕵 N» за значком ангара мира. */
export function drawHangarBadges(lod: MapLod, now = performance.now()): void {
  hits = [];
  bySpot = new Map();
  const R = mapArtSizes(lod.detail).nodeRadius;
  if (lod.art > 0) drawBaseBadges(lod, R);
  drawSpyMarks(
    game,
    lod,
    (id) => {
      const h = bySpot.get(id)?.at(-1);
      return h ? h.x + h.halfW : undefined;
    },
    now,
    R,
  );
}

function drawBaseBadges(lod: MapLod, R: number): void {
  const s = game.world();
  const me = game.me();
  const cx = game.ctx();
  cx.save();
  cx.textAlign = 'left';
  cx.textBaseline = 'middle';
  for (const p of Object.values(s.planets)) {
    if (p.owner !== me || !p.hangar?.length) continue;
    const c = world(p.position);
    if (!visible(c)) continue;
    const view = planetHangar(p, data);
    if (!view) continue;
    // В строке имени мира, сразу за ним: под именем стоят строка гарнизона и ряд построек,
    // и значок там слипался с ними. Шрифт тот же, что у имени, — ширина совпадает.
    const labelX = c.x + (lod.detail > 0 ? R + 12 : lod.markerRadius + 6);
    cx.font = NAME_FONT;
    drawRow(cx, p.id, view, s.time, labelX + cx.measureText(worldName(s, p.id)).width + 8, c.y - 5);
  }
  // Ряд значков трюма начинается сразу за плашкой флота.
  for (const f of Object.values(s.fleets)) {
    if (f.owner !== me || !f.hangar?.length) continue;
    const box = fleetBadgeBox(f.id);
    const view = box && fleetHangar(f, data, s);
    if (!box || !view) continue;
    drawRow(cx, f.id, view, s.time, box.x + box.w + 4, box.cy, box);
  }
  cx.restore();
}

function drawRow(
  cx: CanvasRenderingContext2D,
  spot: string,
  view: HangarView,
  now: number,
  x: number,
  y: number,
  carrier?: NonNullable<ReturnType<typeof fleetBadgeBox>>,
): void {
  const row: HangarHit[] = [];
  const badges = hangarBadges(view.squadrons, view.blocked, now, data);
  if (carrier) {
    // Keep launch shortcuts on the outside of the tether. When there is no
    // horizontal room, stack the row above or below the badge, away from its ship.
    cx.font = BADGE_FONT;
    const width = badges.reduce((w, b) => w + chipWidth(cx, b) + 4, 0) - 4;
    const left = carrier.x - width - 4;
    if (carrier.ship.x > carrier.cx && left >= 2) x = left;
    else if (carrier.ship.x > carrier.cx || x + width > viewWidth() - 2) {
      x = Math.max(2, Math.min(viewWidth() - width - 2, carrier.cx - width/2));
      y = carrier.ship.y > carrier.cy ? carrier.y - 12 : carrier.y + carrier.h + 12;
    }
  }
  for (const badge of badges) {
    const hit = chip(cx, badge, x, y);
    hits.push(hit);
    row.push(hit);
    x += hit.halfW * 2 + 4;
  }
  bySpot.set(spot, row);
}

/** A pointed body, tail fins and exhaust, drawn at map scale in CSS pixels. */
function drawRocketIcon(cx: CanvasRenderingContext2D, x: number, y: number): void {
  cx.save();
  cx.translate(x, y);
  cx.rotate(-Math.PI / 4);
  cx.beginPath();
  cx.moveTo(8, 0);
  cx.lineTo(4, -2);
  cx.lineTo(-2, -2);
  cx.lineTo(-6, -4);
  cx.lineTo(-5, 0);
  cx.lineTo(-6, 4);
  cx.lineTo(-2, 2);
  cx.lineTo(4, 2);
  cx.closePath();
  cx.fill();
  cx.fillRect(-9, -0.8, 3, 1.6);
  cx.restore();
}

function chipWidth(cx: CanvasRenderingContext2D, badge: HangarBadge): number {
  const count = String(badge.squadronIds.length);
  const label = badge.kind === 'missile' ? count : '◇ ' + count;
  return (badge.kind === 'missile' ? 16 : 0) + cx.measureText(label).width + (badge.ready ? 10 : 18);
}

function chip(cx: CanvasRenderingContext2D, badge: HangarBadge, x: number, y: number): HangarHit {
  cx.font = BADGE_FONT;
  const missile = badge.kind === 'missile';
  const count = badge.squadronIds.length;
  const text = missile ? String(count) : `◇ ${count}`;
  const iconWidth = missile ? 16 : 0;
  const w = chipWidth(cx, badge);
  const h = 16;
  const picked = selSquadron !== null && badge.squadronIds.includes(selSquadron);
  const col = badge.ready ? (missile ? '#ffbd69' : READY) : WAIT;
  cx.fillStyle = 'rgba(2,9,13,.82)';
  cx.strokeStyle = picked ? '#ffffff' : col;
  cx.lineWidth = picked ? 1.6 : 1;
  cx.beginPath();
  reserveFlightBadge(x, y - h / 2, w, h);
  cx.rect(x, y - h / 2, w, h);
  cx.fill();
  cx.stroke();
  cx.fillStyle = col;
  if (missile) drawRocketIcon(cx, x + 11, y);
  cx.fillText(text, x + 5 + iconWidth, y + 0.5);
  if (!badge.ready) {
    cx.fillStyle = DOT;
    cx.beginPath();
    cx.arc(x + w - 6, y, 2.5, 0, Math.PI * 2);
    cx.fill();
  }
  return {
    kind: badge.kind,
    x: x + w / 2,
    y,
    halfW: w / 2,
    halfH: h / 2,
    squadronIds: badge.squadronIds,
  };
}
