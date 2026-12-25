import type { Fleet, GameState } from '../../packages/shared-core/src/index';
import { anchoredPopover } from '../../decisions/anchoredPopover';
import { fleetVeteranGrade } from '../../decisions/veteranMark';
import type { HitBox } from './fleetHitLabels';
import { beginGaugeFrame, gaugeImpact, reserveHitBadges } from './fleetHits';
import { reserveFlightBadge } from './flightTag';
import { data } from './gameData';
import { glowOn } from './graphicsPrefs';
import { viewWidth } from './mapCamera';
import type { AuraEffect } from './heroAura';
import { ICON_DELAY, paintAuraHull } from './heroAuraArt';
import { effectText, gaugeReading, type FleetGauge } from './fleetGauge';
import {
  activeDock,
  clearDocking,
  finishDockFrame,
  smoothStep,
  undocking,
  type DockBadge,
} from './fleetDocking';
import { paintDeparture, paintDocking, paintRelease } from './fleetDockingArt';
import { drawGauge, drawGaugeTether, ICON_STEP, ICON_Y } from './fleetGaugeArt';

type Point = { x: number; y: number };
export interface GaugeRequest {
  fleet: Fleet;
  auras?: AuraEffect[];
  anchor: Point;
  planet: Point | null;
  ships: number;
  selected: boolean;
  color: string;
  clash: number;
  spread: number;
}
type Badge = HitBox & DockBadge & { reveal?: number; effectOpacity?: number };
const boxes = new Map<string, Badge>();
export function fleetBadgeBox(id: string): Badge | null {
  return boxes.get(id) ?? null;
}

function position(q: GaugeRequest, model: FleetGauge, vw: number, vh: number, now: number): Badge {
  const { anchor: a, planet, clash, spread } = q;
  const dx = planet ? a.x - planet.x : 0;
  const dy = planet ? a.y - planet.y : 1;
  const len = Math.hypot(dx, dy);
  const reach = 58;
  const half = model.effects.length >= 3 ? 27 : 21;
  const up = model.effects.length ? 38 : 19;
  const down = model.cargo ? 27 : 19;
  const side = Math.abs(clash);
  // Slide outward with the planet arrival animation. On the road the two
  // counters separate horizontally with the ships, even at first contact.
  // Turn along the shorter arc instead of dragging the label through the ship
  // when an incoming fleet takes the upper slot of the formation.
  const turn = len ? Math.atan2(dx, dy) * spread : 0;
  let cx = a.x + reach * (Math.sin(turn) * (1 - side) + clash);
  let cy = a.y + reach * Math.cos(turn) * (1 - side);
  if (a.x >= 0 && a.x <= vw) cx = Math.max(half + 3, Math.min(vw - half - 3, cx));
  if (a.y >= 0 && a.y <= vh) cy = Math.max(up + 3, Math.min(vh - down - 3, cy));
  if (Math.hypot(cx - a.x, cy - a.y) < 38) {
    cy = a.y + (a.y < vh / 2 ? reach : -reach);
  }
  // Stagger close neighbours vertically. At the edge of the overlap the
  // correction starts at zero so the tether follows the orbit continuously.
  const split = undocking(q.fleet.id);
  const partner = split && boxes.get(split.from === q.fleet.id ? split.to : split.from);
  for (const other of boxes.values()) {
    const overlap = other.w / 2 + half + 4 - Math.abs(cx - other.cx);
    if (overlap <= 0) continue;
    const top = other.y - down - 3;
    const bottom = other.y + other.h + up + 3;
    if (cy <= top || cy >= bottom) continue;
    const above = bottom + down > vh || (cy < other.cy && top > up);
    const target = above ? top : bottom;
    // At a split both rings start together. Ease in the normal collision
    // offset instead of jumping to the next free row in the very first frame.
    const stagger =
      split && partner === other
        ? split.location
          ? smoothStep((now - split.start - 315) / 200)
          : smoothStep((now - split.start - 90) / 320)
        : 1;
    if (Math.hypot(cx - a.x, target - a.y) <= 37) {
      // Fleets on the same road can share a hull position. Near the bottom
      // edge there is no second row below it. Keep both circles selectable.
      if (!planet && !other.planet && Math.hypot(other.ship.x - a.x, other.ship.y - a.y) < 22) {
        const shift = other.w / 2 + half + 4;
        const x = other.cx + (other.cx + shift + half + 3 <= vw ? shift : -shift);
        cx += (x - cx) * stagger;
      }
      continue;
    }
    cy += (target - cy) * Math.min(1, overlap / 9) * stagger;
  }
  return {
    x: cx - half,
    y: cy - up,
    w: 2 * half,
    h: up + down,
    cx,
    cy,
    model,
    ship: a,
    planet,
    ships: q.ships,
    owner: q.fleet.owner,
  };
}

/** Paint after all poses are known. A source may follow the target in fleet order. */
export function drawFleetBadges(
  g: CanvasRenderingContext2D,
  requests: GaugeRequest[],
  s: GameState,
  me: string,
  now: number,
  detailed: boolean,
): void {
  boxes.clear();
  beginGaugeFrame();
  const vw = viewWidth();
  const vh = g.canvas?.clientHeight || Infinity;
  let accents = 0;
  for (const q of requests) {
    const f = q.fleet;
    const base = gaugeReading(s, f, me, data, detailed);
    // Membership can change between snapshots as the fleet crosses a moving radius.
    const model = q.auras ? { ...base, effects: [...q.auras, ...base.effects] } : base;
    if (q.auras) {
      for (const aura of q.auras) {
        if (aura.age !== undefined && accents++ < 12) paintAuraHull(g, q.anchor, aura, glowOn());
      }
    }
    boxes.set(f.id, position(q, model, vw, vh, now));
  }
  finishDockFrame(boxes, detailed);
  // Paint every tether below the counters. When two fleets share a lane
  // the longer tether otherwise cuts straight through the nearer number.
  const alpha = g.globalAlpha;
  for (const q of requests) {
    const id = q.fleet.id;
    const box = boxes.get(id)!;
    const split = undocking(id);
    if (split) {
      const age = now - split.start;
      box.effectOpacity = 1 - smoothStep(age / 135) + smoothStep((age - 523) / 167);
      if (id === split.to) {
        const origin = boxes.get(split.from)!;
        const distance = Math.hypot(box.cx - origin.cx, box.cy - origin.cy);
        box.reveal = Math.min(
          smoothStep((age - 177) / 205),
          smoothStep((distance - 20) / 23) + smoothStep((age - 400) / 120),
        );
        g.globalAlpha = alpha * box.reveal;
      }
    }
    drawGaugeTether(g, box.cx, box.cy, q.anchor, q.color, q.selected);
    if (box.reveal !== undefined) g.globalAlpha = alpha;
  }
  for (const q of requests) {
    const f = q.fleet;
    const box = boxes.get(f.id)!;
    const model = box.model;
    const dock = detailed && f.owner === me ? activeDock(f, now) : undefined;
    let transition = dock && paintDocking(g, dock, box, now, glowOn());
    const split = undocking(f.id);
    if (split) {
      const age = now - split.start;
      if (f.id === split.from) {
        transition = paintRelease(g, split.home, box, age, glowOn());
      } else {
        paintDeparture(g, boxes.get(split.from)!, box, age, glowOn());
      }
    }
    const k = box.reveal ?? 1;
    if (!k) continue;
    if (k < 1) {
      const size = 0.2 + 0.8 * k;
      g.save();
      g.globalAlpha *= 1 - (1 - k) ** 2;
      g.translate(box.cx, box.cy);
      g.scale(size, size);
      g.translate(-box.cx, -box.cy);
    }
    drawGauge(
      g,
      box.cx,
      box.cy,
      null,
      transition?.ships ?? q.ships,
      q.color,
      transition?.model ?? model,
      q.selected,
      fleetVeteranGrade(f.units, data),
      gaugeImpact(f.id, model, now),
      glowOn(),
      transition?.pop,
      box.effectOpacity,
    );
    if (k < 1) g.restore();
    reserveFlightBadge(box.x, box.y, box.w, box.h);
  }
  reserveHitBadges(boxes);
  if (tip) refreshGaugeTip();
}

interface BadgeHit {
  id: string;
  index: number;
}
export function badgeHit(x: number, y: number, touch: boolean): BadgeHit | null {
  let best: BadgeHit | null = null;
  let distance = Infinity;
  for (const [id, b] of boxes) {
    if ((b.reveal ?? 1) < 0.2) continue;
    const dx = x - b.cx,
      dy = y - b.cy;
    const n = (b.effectOpacity ?? 1) < 0.5 ? 0 : Math.min(3, b.model.effects.length);
    if (n && Math.abs(dy + ICON_Y) <= (touch ? 12 : 9)) {
      const i = Math.round(dx / ICON_STEP + (n - 1) / 2);
      if (i >= 0 && i < n) {
        const e = b.model.effects[i]!;
        const group = i === 2 && b.model.effects.length > 3;
        if (group || e.kind !== 'aura' || e.age === undefined || e.age > ICON_DELAY)
          return { id, index: i };
      }
    }
    const d = Math.hypot(dx, dy);
    if (
      d < distance &&
      (d <= (touch ? 22 : 19) || (b.model.cargo && Math.abs(dx) <= 21 && dy >= 18 && dy <= 27))
    ) {
      best = { id, index: -1 };
      distance = d;
    }
  }
  return best;
}

interface GaugeTip extends BadgeHit {
  node: HTMLElement;
  canvas: HTMLCanvasElement;
  timer: number;
  effects?: FleetGauge['effects'];
}
let tip: GaugeTip | null = null;
export function dismissGaugeTip(): void {
  if (!tip) return;
  clearTimeout(tip.timer);
  tip.node.remove();
  tip = null;
}
export function clearFleetBadges(): void {
  clearDocking();
  boxes.clear();
  dismissGaugeTip();
}
export function showGaugeTip(
  hit: BadgeHit | null,
  canvas: HTMLCanvasElement,
  touch: boolean,
): void {
  if (tip && hit && tip.id === hit.id && tip.index === hit.index) return refreshGaugeTip();
  dismissGaugeTip();
  if (!hit || hit.index < 0) return;
  if (!boxes.get(hit.id)?.model.effects[hit.index]) return;
  const node = document.createElement('div');
  node.className = 'termtip';
  node.setAttribute('role', 'tooltip');
  node.style.pointerEvents = 'none';
  node.style.whiteSpace = 'pre-line';
  document.body.appendChild(node);
  tip = { ...hit, node, canvas, timer: touch ? window.setTimeout(dismissGaugeTip, 4000) : 0 };
  refreshGaugeTip();
}

// Refresh from the same cached reading as the icon, even with a stationary pointer.
// Retain the original timeout on touch and skip DOM work for unchanged text.
function refreshGaugeTip(): void {
  if (!tip) return;
  const { id, index, node, canvas } = tip;
  const box = boxes.get(id);
  if (!box?.model.effects[index] || (box.effectOpacity ?? 1) < 0.5) return dismissGaugeTip();
  if (box.model.effects === tip.effects) return;
  tip.effects = box.model.effects;
  const items = tip.effects.slice(index, index === 2 ? undefined : index + 1);
  const text = items.map(effectText).join('\n');
  if (node.textContent === text) return;
  node.textContent = text;
  const r = canvas.getBoundingClientRect();
  const at = anchoredPopover(
    { left: r.left + box.x, top: r.top + box.y, width: box.w, height: box.h },
    { width: node.offsetWidth, height: node.offsetHeight },
    { width: innerWidth, height: innerHeight },
  );
  node.style.left = at.left + 'px';
  node.style.top = at.top + 'px';
}
