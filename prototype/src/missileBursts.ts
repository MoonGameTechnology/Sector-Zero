import type { DomainEvent } from '../../packages/shared-core/src/index';
import { drawMissile } from '../../packages/client/src/ordnanceView';
import { FLAK_LIFE_MS, INTERCEPT_ARRIVAL } from './flakTiers';
import { motionOn } from './graphicsPrefs';
import { cam, visible, world } from './mapCamera';
import { burstDuration, paintMissileBurst } from './missileBurstArt';

type Point = { x: number; y: number };
type Approach = { heading: number; position: Point; color: string };
interface Burst {
  point: Point;
  unit: string;
  outcome: 'impact' | 'intercept' | 'shuttle';
  approach?: Approach;
  start: number;
}

const cues: Burst[] = [];
const approaches = new Map<string, Approach>();
const played = new Set<string>();
const MAX_CUES = 20;
const TRACE_TIME = FLAK_LIFE_MS * INTERCEPT_ARRIVAL;

export function clearMissileBursts(): void {
  cues.length = 0;
  approaches.clear();
  played.clear();
}

/** The direction of a hidden launch is never included in the event. */
export function resetMissileApproaches(): void {
  approaches.clear();
}
export function rememberMissileApproach(
  id: string,
  from: Point,
  to: Point,
  position: Point,
  color: string,
): void {
  approaches.set(id, { heading: Math.atan2(to.y - from.y, to.x - from.x), position, color });
}

function samePoint(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}

function approachPoint(cue: Burst, now: number): Point | undefined {
  if (!cue.approach || now >= cue.start || cue.outcome !== 'intercept') return;
  const k = Math.min(1, (cue.start - now) / TRACE_TIME);
  return world({
    x: cue.point.x + (cue.approach.position.x - cue.point.x) * k,
    y: cue.point.y + (cue.approach.position.y - cue.point.y) * k,
  });
}

/** Only an approach seen on the last frame may move the reticle off the hit point. */
export function interceptLock(point: Point, now: number): Point | undefined {
  const cue = cues.find(c => c.outcome === 'intercept' && samePoint(point, c.point) && c.start > now);
  return cue && approachPoint(cue, now);
}

/** Preserve the old fallback on servers without a typed burst. */
export function hasInterceptBurst(point: Point): boolean {
  return cues.some((c) => c.outcome === 'intercept' && samePoint(point, c.point));
}

/** Only an addressed, confirmed outcome can generate a visual. A lost contact,
 * a missed shot and damage to a missile which keeps flying are all silent. */
export function receiveMissileBursts(events: readonly DomainEvent[], me: string, at: number): void {
  for (const event of events) {
    if (event.type !== 'missile.burst') continue;
    const p = event.payload as Partial<Burst> & {
      missileId?: string;
      owner?: string;
      unobservedBy?: string;
    };
    if (!p || p.owner !== me || p.unobservedBy === me) continue;
    const { missileId, unit, point, outcome } = p;
    if (
      !missileId ||
      typeof missileId !== 'string' ||
      typeof unit !== 'string' ||
      !point ||
      !Number.isFinite(point.x) ||
      !Number.isFinite(point.y) ||
      (outcome !== 'impact' && outcome !== 'intercept' && outcome !== 'shuttle')
    )
      continue;
    if (played.has(missileId)) continue;
    played.add(missileId);
    if (played.size > 256) played.delete(played.values().next().value!);
    if (!motionOn()) continue;
    const start = at + (outcome === 'intercept' ? TRACE_TIME : 0);
    // Coincident missiles in a salvo share one flash. Avoid additive overexposure.
    if (
      cues.some(
        (c) =>
          c.unit === unit &&
          c.outcome === outcome &&
          Math.abs(c.start - start) < 80 &&
          samePoint(c.point, point),
      )
    )
      continue;
    cues.push({ point, unit, outcome, start, approach: approaches.get(missileId) });
    if (cues.length > MAX_CUES) cues.shift();
  }
}

export function drawMissileBursts(g: CanvasRenderingContext2D, now: number): void {
  if (!cues.length) return;
  if (!motionOn()) {
    cues.length = 0;
    return;
  }
  const scale = Math.min(1, Math.max(0.42, cam.scale / 1.6));
  const detail = scale >= 0.8 && cues.length <= 6;
  for (let i = cues.length - 1; i >= 0; i--) {
    const cue = cues[i]!;
    const age = now - cue.start,
      hit = cue.outcome === 'impact';
    if (age < 0) {
      // The server already removed the hull. Finish just the last visible segment
      // until the blue trace catches it. Never invent a path for a hidden launch.
      const at = approachPoint(cue, now);
      if (cue.approach && at) {
        const { heading, color } = cue.approach;
        if (visible(at, 24))
          drawMissile(
            g,
            at,
            { x: at.x + Math.cos(heading), y: at.y + Math.sin(heading) },
            color,
            cue.unit,
            undefined,
            1,
            () => {},
          );
      }
      continue;
    }
    if (age >= burstDuration(cue.unit, hit)) {
      cues.splice(i, 1);
      continue;
    }
    const p = world(cue.point);
    if (visible(p, 125))
      paintMissileBurst(g, p, cue.unit, hit, age, cue.approach?.heading ?? 0, scale, detail);
  }
}
