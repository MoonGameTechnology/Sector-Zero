import type { GameState } from '../../packages/shared-core/src/index';
import type { ShipShapeId } from '../../packages/client/src/shipShapes';
import { glowOn, motionOn } from './graphicsPrefs';
import { fleetSeen } from './mapFog';
import { viewWidth } from './mapCamera';
import { reserveFlightBadge } from './flightTag';
import { impactTravel, paintHit, type HitPose, type Impact } from './fleetHitArt';
import { lossSlot, paintLossTag, type HitBox } from './fleetHitLabels';
import type { Pool } from './fleetSummary';

export interface RoundSide {
  owner: string | null;
  sourceIndex?: number;
  impact?: Impact;
}
type Readout = { hull: Pool; shield: Pool };
const lastFrame = new Map<string, Readout>();

interface Hit extends Impact {
  before?: Readout;
  at: number;
  source?: string;
}
const hits = new Map<string, Hit>();
const rounds = new Map<string, number>();
const poses = new Map<string, HitPose>();
const blocked: HitBox[] = [];
const LIFE = 2000;

export function clearFleetHits(): void {
  hits.clear();
  lastFrame.clear();
  rounds.clear();
  beginHitFrame();
}

// A resolved battle retains the original orbital side order in its result.
// Names, colours and the nearest opponent cannot identify a shooter in a melee.
export function noteFleetRound(
  s: GameState,
  battleId: string,
  round: number,
  sides: RoundSide[],
  ending: string[] | undefined,
  at: number,
): void {
  if ((rounds.get(battleId) ?? -1) >= round) return;
  rounds.delete(battleId);
  rounds.set(battleId, round);
  if (rounds.size > 128) rounds.delete(rounds.keys().next().value!);
  const battle = s.battles[battleId];
  const visible = sides.map(({ owner }, i) => {
    const ref = battle?.sides[i]?.ref;
    const id = battle ? (ref?.kind === 'fleet' ? ref.fleetId : undefined) : ending?.[i];
    const f = id && s.fleets[id];
    return f && f.owner === owner && fleetSeen(f) ? id : undefined;
  });
  for (const [i, side] of sides.entries()) {
    const id = visible[i],
      hit = side.impact;
    // A terminal loss has no surviving target. The separate breakup owns that visual.
    if (!id || !hit || !(hit.shield || hit.hull || hit.lost > 0)) continue;
    const old = hits.get(id);
    const batch = old && at === old.at ? old : undefined;
    hits.set(id, {
      at,
      before: batch?.before ?? lastFrame.get(id),
      source:
        batch?.source ?? (side.sourceIndex === undefined ? undefined : visible[side.sourceIndex]),
      shield: hit.shield || !!batch?.shield,
      hull: hit.hull || !!batch?.hull,
      lost: Math.max(0, hit.lost) + (batch?.lost ?? 0),
    });
    if (hits.size > 48) hits.delete(hits.keys().next().value!);
  }
}

/** Keep the cosmetic exchange quiet while the confirmed hit plays. */
export function fleetHitAge(id: string, now: number): number {
  const hit = hits.get(id);
  return hit ? now - hit.at : Infinity;
}

// A split, cargo transfer or repair can change both pools without a hit.
// Only combat.round arms a pulse. Never carry old readings across fog or sessions.
export function beginGaugeFrame(): void {
  lastFrame.clear();
}

export function gaugeImpact(id: string, pools: Readout, now: number) {
  lastFrame.set(id, pools);
  const hit = hits.get(id);
  const target = poses.get(id);
  if (!hit || !target || !motionOn() || now - hit.at > 1100) return null;
  const source = hit.source ? poses.get(hit.source) : undefined;
  return { hit, age: now - hit.at - impactTravel(target, source, hit) };
}

// Reuse the actual poses and obstacles from this frame, including moving formations.
// No second pass over the world and no cached positions through fog.
export function beginHitFrame(): void {
  poses.clear();
  blocked.length = 0;
}
export function reserveHitSpace(box: HitBox): void {
  if (hits.size) blocked.push(box);
}
export function reserveHitBadges(badges: ReadonlyMap<string, HitBox>): void {
  if (hits.size) for (const box of badges.values()) blocked.push(box);
}
export function noteHitPose(
  id: string,
  anchor: { x: number; y: number; ang: number },
  shape: ShipShapeId,
  scale: number,
  color: string,
): void {
  if (!hits.size) return;
  poses.set(id, { ...anchor, shape, scale, color });
  const r = Math.max(12, 12 * scale);
  blocked.push({ x: anchor.x - r, y: anchor.y - r, w: 2 * r, h: 2 * r });
}

export function drawFleetHits(s: GameState, g: CanvasRenderingContext2D, now: number): void {
  if (!hits.size) return;
  const moving = motionOn();
  for (const [id, hit] of hits) {
    const age = now - hit.at;
    const f = s.fleets[id];
    if (age >= LIFE || !f || !fleetSeen(f)) {
      hits.delete(id);
      continue;
    }
    const target = poses.get(id);
    if (!target || age < 0) continue;
    const source = hit.source ? poses.get(hit.source) : undefined;
    paintHit(g, target, source, hit, age, moving, glowOn() && hits.size <= 6);
  }
  for (const [id, hit] of hits) {
    const pose = poses.get(id);
    const age = now - hit.at - (moving ? 150 : 0);
    if (!pose || !hit.lost || age < 0) continue;
    const from = hit.source && poses.get(hit.source);
    const outward = from && Math.abs(from.x - pose.x) > 8 ? Math.sign(pose.x - from.x) : undefined;
    const box = lossSlot(pose, hit.lost, blocked, viewWidth(), g.canvas.clientHeight, outward);
    if (!box) continue;
    blocked.push(box);
    reserveFlightBadge(box.x, box.y, box.w, box.h);
    paintLossTag(g, pose, box, hit.lost, age, moving);
  }
}
