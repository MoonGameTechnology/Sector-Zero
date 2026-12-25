/** Cosmetic fire between rounds. At most two overlapping pairs, even in a crowded battle. */
import type { Hostility } from '../../decisions/battleForecast';
import { blitGlow, rgba } from '../../packages/client/src/holoDraw';
import { phaseOfId } from './pulseFx';

export interface CombatShip {
  x: number;
  y: number;
  owner: string;
  attacking: boolean;
  color: string;
}

type Canvas = CanvasRenderingContext2D;
const PAIR_MS = 910;
// Includes the last shot, its flight and the fading glint. Never replay a backlog.
const BURST_MS = 760;
const REPLY_MS = [460, 290, 540, 160, 360];
const BURST = [3, 2, 2, 3, 1];

// Rotate through participants in battle entry order. Screen colours only describe
// their relationship to the viewer. Two defenders cannot initiate an exchange.
export function exchangePair(ships: readonly CombatShip[], hostile: Hostility, turn: number) {
  const n = ships.length;
  if (n < 2 || !ships.some((ship) => ship.attacking)) return undefined;
  const offset = Math.floor(turn / n);
  for (let i = 0; i < n; i++) {
    const index = (turn + i) % n;
    const a = ships[index]!;
    for (let j = 0; j < n - 1; j++) {
      const b = ships[(index + 1 + ((offset + j) % (n - 1))) % n]!;
      if (!(a.attacking || b.attacking) || !hostile(a.owner, b.owner)) continue;
      if (Math.hypot(b.x - a.x, b.y - a.y) < 14) continue;
      return a.attacking ? { from: a, to: b } : { from: b, to: a };
    }
  }
  return undefined;
}

function ray(
  g: Canvas,
  x: number,
  y: number,
  endX: number,
  endY: number,
  color: string,
  width: number,
) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(endX, endY);
  g.stroke();
}

function flicker(
  g: Canvas,
  x: number,
  y: number,
  color: string,
  age: number,
  seed: number,
  glow: boolean,
) {
  const k = (1 - age / 215) ** 2;
  if (glow) blitGlow(g, 2, color, x, y, 13, 0.75 * k);
  ray(g, x - 1.6 * k, y, x + 1.6 * k, y, rgba('#eeffff', k), 1.4);
  for (let i = 0; i < 3; i++) {
    const theta = (i === 0 ? 1.84 : i === 1 ? 4.37 : 3.47) + Math.sin(seed + i) * 0.5;
    const d = (1 - k) * (i === 2 ? 10 : 14);
    const u = Math.cos(theta),
      v = Math.sin(theta);
    ray(
      g,
      x + u * d,
      y + v * d,
      x + u * (d + 3 * k),
      y + v * (d + 3 * k),
      rgba(i === 2 ? '#e1fcff' : color, k),
      0.96,
    );
  }
}

// A glint just short of the hull. Shield cells, damage arcs and casualty
// counters belong exclusively to fleetHits and its confirmed combat.round.
function burst(g: Canvas, a: CombatShip, b: CombatShip, age: number, seed: number, glow: boolean) {
  if (age < 0 || age > BURST_MS) return;
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const distance = Math.hypot(dx, dy);
  const compact = distance < 45;
  const start = Math.min(13, distance * 0.28);
  const end = distance - Math.min(15, distance * 0.31);
  const span = end - start;
  const travel = 128 + Math.min(distance, 155) * 0.95;
  const count = compact ? 1 : BURST[seed % BURST.length]!;
  g.save();
  g.translate(a.x, a.y);
  g.rotate(Math.atan2(dy, dx));
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  g.setLineDash([]);
  for (let i = 0; i < count; i++) {
    const dt = age - i * (94 + 17 * (seed % 3));
    if (dt < 0 || dt >= travel + 215) continue;
    const y = compact ? 0 : 2.4 + (i % 2 ? 1.95 : -1.95);
    const target = compact ? 0 : 3 + Math.sin(seed * 2 + i * 3) * 6;
    if (dt < 123 && !compact) {
      const f = (1 - dt / 123) ** 2;
      if (glow) blitGlow(g, 2, a.color, start, y, 11, 0.93 * f);
      ray(g, start, y - 2 * f, start, y + 2 * f, rgba('#d9fffd', 0.98 * f), 1.3);
    }
    const progress = dt / travel;
    const head = Math.min(progress, 1);
    const length = Math.min(0.35, 19 / span);
    const tail = Math.max(0, progress - length);
    if (tail < head) {
      const core = (tail + head) / 2;
      const light = Math.min(1, ((head - tail) / length) * 1.6);
      const x0 = start + span * tail,
        y0 = y + (target - y) * tail;
      const x1 = start + span * head,
        y1 = y + (target - y) * head;
      if (glow && !compact) {
        ray(g, x0, y0, x1, y1, rgba(a.color, 0.13 * light), 3.25);
        blitGlow(g, 2, a.color, x1, y1, 8, 0.71 * light);
      }
      ray(g, x0, y0, x1, y1, rgba(a.color, 0.78 * light), 1.25);
      ray(
        g,
        start + span * core,
        y + (target - y) * core,
        x1,
        y1,
        rgba('#f1fffe', 0.78 * light),
        0.78,
      );
    }
    if (dt >= travel && !compact) flicker(g, end, target, a.color, dt - travel, seed + i * 2, glow);
  }
  g.restore();
}

export function paintExchange(
  g: Canvas,
  ships: readonly CombatShip[],
  hostile: Hostility,
  id: string,
  clock: number,
  moving: boolean,
  glow: boolean,
  alpha: number,
) {
  if (ships.length < 2 || alpha <= 0) return;
  // Shift by a full period so the trailing reply also has a non-negative turn.
  const time = clock + PAIR_MS * (1 + phaseOfId(id));
  const turn = moving ? Math.floor(time / PAIR_MS) : 0;
  const current = exchangePair(ships, hostile, turn);
  if (!current) return;
  g.save();
  g.globalAlpha *= alpha;
  if (!moving) {
    // Give each side a stationary half of the same dotted link.
    const { from, to } = current;
    g.setLineDash([5, 6]);
    const x = (from.x + to.x) / 2,
      y = (from.y + to.y) / 2;
    for (const a of [from, to]) ray(g, a.x, a.y, x, y, rgba(a.color, 0.55), 1.4);
  } else {
    const age = time % PAIR_MS;
    burst(g, current.from, current.to, age, turn * 2, glow);
    const reply = age - REPLY_MS[turn % REPLY_MS.length]!;
    if (reply >= 0) burst(g, current.to, current.from, reply, turn * 2 + 1, glow);
    const previous = turn - 1;
    const lastAge = age + PAIR_MS - REPLY_MS[previous % REPLY_MS.length]!;
    if (lastAge < BURST_MS) {
      const last = exchangePair(ships, hostile, previous);
      if (last) burst(g, last.to, last.from, lastAge, previous * 2 + 1, glow);
    }
  }
  g.restore();
}
