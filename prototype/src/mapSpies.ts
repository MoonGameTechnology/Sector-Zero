/**
 * ШПИОНЫ НА КАРТЕ (SPM-1, заказ владельца 2026-11-20). Свой шпион в пути — корабль-«стелс» на
 * лейне (силуэт свой у каждого шпиона, `spyShipShapes.ts`), пунктир остатка пути по дорогам до
 * цели, кольцо у цели и плашка «позывной · сколько осталось». На посту — выноска у мира или у видимого
 * флота, вспышки у цели зависят от вида и результата операции.
 *
 * Кого и где рисовать, решает `decisions/spyMarks.ts`; здесь только холст и цели для тапа.
 * Чужих шпионов нет: в реестре игрока только свои (туман, `visibleState`). Слой зовёт
 * `drawHangarBadges` (`mapHangars.ts`) — его хозяин даёт мир, своё место и холст. Тап
 * разбирает `mapTapSelect.ts` по {@link spyAt}.
 */
import type { GameState, Spy, SpyWayPoint } from '../../packages/shared-core/src/index';
import { spyRoster as coreSpyRoster } from '../../packages/shared-core/src/index';
import type { MapLod } from '../../packages/client/src/mapLod';
import { rgba } from '../../packages/client/src/holoDraw';
import { drawSpyShip, spyShipOf } from '../../packages/client/src/spyShipShapes';
import { spyFlightRoad, spyMarks, type SpyFlashKind, type SpyFlight } from '../../decisions/spyMarks';
import { spyRoster, type RosterRow } from '../../decisions/spyRoster';
import { t } from '../../localization/runtime';
import { flashDone, flashProgress } from './flashFx';
import { motionOn } from './graphicsPrefs';
import { fleetSeen, known, memory } from './mapFog';
import { mapShipZoom, visible, world, viewWidth } from './mapCamera';
import { TAU } from './mapPalette';
import { worldName } from './planetName';
import { artScale } from './semanticZoom';
import { countdownHMS } from './format';
import { fleetBadgeBox } from './fleetBadges';
import { spyTag, spyWatch, spyPulse, covertWake } from './spyArt';
import { carrierSpies, spyDuty, spyLayer, type SpySignal } from './spyDisplay';

/** Что слою нужно от игры. */
export interface MapSpiesHost {
  world(): GameState;
  me(): string;
  ctx(): CanvasRenderingContext2D;
}

/** Цель тапа: корабль в пути или значок мира, и шпионы за ней. */
export interface SpyHit {
  kind: 'flight' | 'spot';
  x: number;
  y: number;
  halfW: number;
  halfH: number;
  spyIds: readonly number[];
}

let hits: SpyHit[] = [];
let flightLabels: SpyHit[] = [];
/** Последний виденный путь туда каждого своего шпиона: отозванный разворачивается на дороге
 *  так, как летел (`decisions/spyMarks.ts`, правило 2а). */
const outbound = new Map<number, readonly SpyWayPoint[]>();

const NAME_FONT = '700 12px ui-monospace,Menlo,monospace';
const BADGE_FONT = '700 11px ui-monospace,Menlo,monospace';
/** Базовый размер детального корпуса до приближения камеры, CSS px. */
const SHIP_PX = 26;
/** Палец ловит корабль и значок в этом полуразмере, даже если они меньше. */
const TOUCH_HALF = 22;

type Point = { x: number; y: number };
const FLASH_MS: Record<SpyFlashKind, number> = { win: 1350, fail: 1250, arrive: 950 };
const FLASHES_MAX = 8;
const flashes: {
  at: Point;
  kind: SpyFlashKind;
  signal: SpySignal;
  fleetId?: string;
  lost: boolean;
  t: number;
}[] = [];

export function clearSpyMarks(): void {
  hits = [];
  flightLabels = [];
  flashes.length = 0;
  outbound.clear();
}

/** Цели тапа этого кадра (для харнеса `game-client/spymaptest.mjs`). */
export function spyHits(): readonly SpyHit[] {
  return hits;
}

/** Виды вспышек, что сейчас горят (для харнеса). */
export function spyFlashKinds(): SpyFlashKind[] {
  return flashes.map((f) => f.kind);
}

/** Вспышка у мира `at` (позиция карты) по событию своего шпиона. */
export function flashSpy(
  at: Point | undefined,
  kind: SpyFlashKind,
  signal: SpySignal,
  fleetId?: string,
  lost = false,
): void {
  if (!at) return;
  flashes.push({ at: { x: at.x, y: at.y }, kind, signal, fleetId, lost, t: performance.now() });
  if (flashes.length > FLASHES_MAX) flashes.shift();
}

function visibleCarrier(s: GameState, id: string) {
  const box = fleetBadgeBox(id);
  const fleet = s.fleets[id];
  return fleet && box && box.owner === fleet.owner && fleetSeen(fleet) ? box : null;
}

/** Шпионы под точкой экрана: ближайшая цель этого кадра; `touch` расширяет её до пальца. */
export function spyAt(x: number, y: number, touch: boolean): readonly number[] | null {
  let best: SpyHit | null = null;
  let bestD = Infinity;
  for (const h of flightLabels.length ? hits.concat(flightLabels) : hits) {
    const hw = touch ? Math.max(h.halfW, TOUCH_HALF) : h.halfW;
    const hh = touch ? Math.max(h.halfH, TOUCH_HALF) : h.halfH;
    if (Math.abs(x - h.x) > hw || Math.abs(y - h.y) > hh) continue;
    const d = Math.hypot(x - h.x, y - h.y);
    if (d < bestD) {
      best = h;
      bestD = d;
    }
  }
  return best ? best.spyIds : null;
}

/** Нарисовать своих шпионов: корабли в пути и значки миров. `chipAfter` — правый край
 *  значка ангара мира в этом кадре (значок шпионов встаёт за ним), если он нарисован. */
export function drawSpyMarks(
  host: MapSpiesHost,
  lod: MapLod,
  chipAfter: (planetId: string) => number | undefined,
  now: number,
  nodeRadius: number,
): void {
  hits = [];
  flightLabels = [];
  const s = host.world();
  const me = host.me();
  const cx = host.ctx();
  const own = s.spies?.[me] ?? coreSpyRoster(s, me);
  for (const spy of own) if (spy.state === 'travel' && spy.way) outbound.set(spy.id, spy.way);
  const marks = spyMarks(own, s.time, outbound);
  const roster = new Map(spyRoster(own).map((r) => [r.id, r]));
  const close = lod.detail > 0.3;
  cx.save();
  cx.setLineDash([]);
  cx.textAlign = 'left';
  for (const fl of marks.flights) drawFlight(cx, s, me, fl, lod, roster.get(fl.id)?.callsign, now);
  if (lod.art > 0) {
    const tag = (ids: readonly number[], origin: Point, after?: number, carrier?: Point) => {
      const agent = ids.length === 1 ? own.find((a) => a.id === ids[0]) : undefined;
      const row = agent && roster.get(agent.id);
      drawStation(
        cx,
        origin,
        ids,
        agent,
        row,
        agent ? spyLayer(agent, s.intel?.[me], s.time) : 0,
        s.time,
        now,
        close,
        nodeRadius,
        after,
        carrier,
      );
    };
    for (const spot of marks.spots) {
      const p = s.planets[spot.planetId];
      if (!p) continue;
      const c = world(p.position);
      if (!visible(c, 0)) continue;
      if (close) {
        tag(spot.spyIds, c);
        continue;
      }
      const labelX = c.x + (lod.detail > 0 ? nodeRadius + 12 : lod.markerRadius + 6);
      const after = chipAfter(p.id);
      cx.font = NAME_FONT;
      const named = known(p.id) || memory.has(p.id);
      tag(
        spot.spyIds,
        c,
        after !== undefined ? after + 4 : named ? labelX + cx.measureText(worldName(s, p.id)).width + 8 : labelX,
      );
    }
    for (const [id, ids] of carrierSpies(own)) {
      const box = visibleCarrier(s, id);
      if (box) tag(ids, { x: box.cx, y: box.cy }, undefined, box.ship);
    }
  }
  drawFlashes(cx, s, now);
  cx.restore();
}

function fitX(preferred: number, w: number): number {
  return Math.max(w / 2 + 3, Math.min(preferred, viewWidth() - w / 2 - 3));
}

function drawStation(
  cx: CanvasRenderingContext2D,
  c: Point,
  ids: readonly number[],
  agent: Spy | undefined,
  row: RosterRow | undefined,
  layer: number,
  time: number,
  now: number,
  close: boolean,
  nodeRadius: number,
  after: number | undefined,
  carrier: Point | undefined,
): void {
  const duty = agent ? spyDuty(agent) : 'group';
  const motion = motionOn();
  let label = String(ids.length);
  let progress: number | null = null;
  if (close && row) {
    label = t(`spy.callsign.${row.callsign}`);
    if (row.until !== null) {
      label += ` · ${countdownHMS(row.until - time)}`;
      if (row.since !== null) progress = Math.max(0, Math.min(1, (time - row.since) / (row.until - row.since)));
    }
  }
  cx.font = BADGE_FONT;
  const w = Math.ceil(cx.measureText(label).width) + 34 + (close && layer ? 23 : 0);
  const right = after ?? c.x + 22;
  // Stay outside the carrier's orbit. In particular keep its hull and the world's name clear.
  const preferred = carrier
    ? c.x + Math.max(-35, Math.min(35, c.x - carrier.x))
    : right + w < viewWidth() - 3
      ? right + w / 2
      : c.x - 22 - w / 2;
  const x = fitX(preferred, w);
  const below = c.y < 62 || (carrier && c.y >= carrier.y && visible({ x, y: c.y + 62 }, 0));
  const y = after !== undefined ? c.y - 5 : c.y + (below ? 47 : -47);
  const leadRadius = carrier ? 17 : Math.max(17, nodeRadius + 4);
  if (close && !carrier) spyWatch(cx, c, duty, now, motion, leadRadius + 2);
  spyTag(cx, c, { x, y }, w, duty, label, close ? layer : 0, progress, motion ? now : 0, after === undefined, leadRadius);
  hits.push({ kind: 'spot', x, y, halfW: w / 2, halfH: 11, spyIds: ids });
}

function drawFlight(
  cx: CanvasRenderingContext2D,
  s: GameState,
  me: string,
  fl: SpyFlight,
  lod: MapLod,
  sign: number | undefined,
  now: number,
): void {
  const color = fl.home ? '#c5a6ff' : '#60ece6';
  const motion = motionOn();
  // Путь впереди по дорогам, как у флота: мимо промежуточного мира — по развилке.
  const pts = spyFlightRoad(s, fl);
  const at = pts[0];
  if (!at) return;
  const screen = pts.map((p) => world(p));
  const ship = world(at);
  const target = s.planets[fl.target];
  if (screen.length > 1) {
    cx.setLineDash([5, 5]);
    cx.lineDashOffset = motion ? -(now % 600) / 60 : 0;
    cx.lineWidth = 1.6;
    cx.strokeStyle = rgba(color, fl.home ? 0.4 : 0.75);
    cx.beginPath();
    cx.moveTo(screen[0]!.x, screen[0]!.y);
    for (let i = 1; i < screen.length; i++) cx.lineTo(screen[i]!.x, screen[i]!.y);
    cx.stroke();
  }
  cx.lineDashOffset = 0;
  if (target && !fl.home) {
    const c = world(target.position);
    if (visible(c, 40)) {
      cx.setLineDash([3, 3]);
      cx.lineWidth = 1;
      cx.strokeStyle = rgba(color, 0.8);
      cx.beginPath();
      cx.arc(c.x, c.y, 20 * artScale(lod.detail) + 6, 0, TAU);
      cx.stroke();
    }
  }
  cx.setLineDash([]);
  if (!visible(ship, 40)) return;
  // Курс — направление дороги в точке корабля; в мире без пути — нос вверх.
  const next = screen[1];
  const heading = next ? Math.atan2(next.y - ship.y, next.x - ship.x) + Math.PI / 2 : 0;
  const px = SHIP_PX * (0.6 + 0.4 * lod.detail) * mapShipZoom();
  cx.save();
  cx.translate(ship.x, ship.y);
  cx.rotate(heading);
  if (motion) covertWake(cx, px, color, now);
  cx.scale(px / 24, px / 24);
  cx.translate(-12, -12);
  cx.fillStyle = color;
  cx.strokeStyle = color;
  drawSpyShip(cx, spyShipOf(me, fl.id, fl.gen), lod.detail > 0.4);
  cx.restore();
  hits.push({
    kind: 'flight',
    x: ship.x,
    y: ship.y,
    halfW: px / 2,
    halfH: px / 2,
    spyIds: [fl.id],
  });
  if (lod.detail <= 0.3 || sign === undefined) return;
  const text = `${t(`spy.callsign.${sign}`)} · ${countdownHMS(fl.until - s.time)}`;
  cx.font = BADGE_FONT;
  const w = Math.ceil(cx.measureText(text).width) + 34;
  const ahead = next ? next.x - ship.x : 1;
  const x = fitX(ship.x + (ahead >= 0 ? -1 : 1) * (px / 2 + 6 + w / 2), w);
  const y = ship.y + (ship.y < 44 ? 1 : -1) * 31;
  spyTag(cx, ship, { x, y }, w, fl.home ? 'home' : 'travel', text, 0, null, motion ? now : 0, true);
  flightLabels.push({ kind: 'flight', x, y, halfW: w / 2, halfH: 11, spyIds: [fl.id] });
}

function drawFlashes(cx: CanvasRenderingContext2D, s: GameState, now: number): void {
  for (let i = flashes.length - 1; i >= 0; i--) {
    const f = flashes[i]!;
    const ms = FLASH_MS[f.kind];
    if (flashDone(now, f.t, ms)) {
      flashes.splice(i, 1);
      continue;
    }
    const c = f.fleetId ? visibleCarrier(s, f.fleetId)?.ship : world(f.at);
    if (!c || !visible(c, 56)) continue;
    spyPulse(cx, c, f.signal, flashProgress(now, f.t, ms), motionOn(), f.lost);
  }
}
