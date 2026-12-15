import type { DomainEvent, Fleet, GameState } from '../../packages/shared-core/src/index';
import { clearAircraftImpacts, drawAircraftImpacts, receiveAircraftImpacts } from './aircraftImpacts';
import { fleetAnchor } from './fleetGeometry';
import { data } from './gameData';
import { clearGroundRounds, rememberGroundRound } from './groundRoundFeedback';
import { motionOn } from './graphicsPrefs';
import { BUILD_ICON } from './icons';
import { unworld, visible, world } from './mapCamera';
import { battleKnown, fleetSeen, known } from './mapFog';
import { LAUNCH_ARRIVAL, paintMapOutcome, type MapOutcome } from './paintMapOutcome';
import { isWingUnit } from './planetSummary';
import { unitShape } from './unitGlyphs';
import { clearRoadClashes, noteBattleStart } from './roadClash';

type Point = { x: number; y: number };
const LAUNCH_LIFE = 1400;
interface Cue {
  fx: MapOutcome;
  node: string;
  fleetId?: string;
  lastPoint?: Point;
  at: number;
}
const cues: Cue[] = [];
const seenInBattle = new Map<string, { battle: string; point: Point }>();
interface RoundSide {
  owner: string | null;
  impact?: { hull: boolean; shield: boolean; lost: number };
}

export function rememberFightingFleet(f: Fleet, anchor: Point): void {
  if (!f.battleId) return;
  const old = seenInBattle.get(f.id);
  if (old?.battle === f.battleId) {
    old.point = unworld(anchor);
    return;
  }
  seenInBattle.set(f.id, { battle: f.battleId, point: unworld(anchor) });
  if (seenInBattle.size > 128) seenInBattle.delete(seenInBattle.keys().next().value!);
}

export function clearMapOutcomes(): void {
  cues.length = 0;
  seenInBattle.clear();
  clearRoadClashes();
  clearGroundRounds();
  clearAircraftImpacts();
}

/** The fleet card always shows the server total. Its map badge lands with the arriving silhouette. */
export function mapHullCount(fleetId: string, total: number, now: number): number {
  if (!cues.length || !motionOn()) return total;
  let pending = 0;
  for (const cue of cues) {
    if (
      cue.fleetId === fleetId &&
      cue.fx.kind === 'launch' &&
      now - cue.at < LAUNCH_LIFE * LAUNCH_ARRIVAL
    )
      pending += cue.fx.count;
  }
  return Math.max(0, total - pending);
}

function add(cue: Cue): void {
  cues.push(cue);
  if (cues.length > 48) cues.shift();
}

export function receiveMapOutcomes(s: GameState, me: string, events: DomainEvent[]): void {
  const at = performance.now();
  receiveAircraftImpacts(s, me, events, at);
  const endings = new Map<string, string[]>();
  for (const e of events) {
    if (e.type === 'battle.started') {
      const { battleId } = e.payload as { battleId: string };
      if (s.battles[battleId]?.phase === 'orbital') noteBattleStart(battleId, at);
    }
    if (e.type !== 'battle.resolved') continue;
    const p = e.payload as { battleId: string; fleets?: string[] };
    if (p.fleets) endings.set(p.battleId, p.fleets);
  }
  for (const e of events) {
    if (e.type === 'combat.round') {
      const p = e.payload as {
        battleId: string;
        location: string;
        phase: string;
        round: number;
        sides?: RoundSide[];
      };
      const battle = s.battles[p.battleId];
      if (
        !p.sides ||
        !(battle ? battleKnown(battle) : known(p.location) || p.sides.some((v) => v.owner === me))
      )
        continue;
      if (p.phase === 'ground') {
        rememberGroundRound(
          p.battleId,
          p.sides.map((v) => ({ owner: v.owner, lost: v.impact?.lost })),
          p.round,
        );
        if (known(p.location)) add({ fx: { kind: 'ground' }, node: p.location, at });
        continue;
      }
      for (const [i, side] of p.sides.entries()) {
        const hit = side.impact;
        if (!hit || !(hit.shield || hit.hull)) continue;
        const ref = battle?.sides[i];
        const fleetId = battle
          ? ref?.owner === side.owner && ref.ref.kind === 'fleet'
            ? ref.ref.fleetId
            : undefined
          : endings.get(p.battleId)?.[i];
        if (!fleetId) continue;
        const f = s.fleets[fleetId],
          seen = seenInBattle.get(fleetId);
        if (
          f
            ? f.owner !== side.owner || !fleetSeen(f)
            : seen?.battle !== p.battleId || !known(p.location)
        )
          continue;
        add({
          fx: { kind: 'orbital', shield: hit.shield, hull: hit.hull },
          node: p.location,
          fleetId,
          lastPoint: seen?.battle === p.battleId ? seen.point : undefined,
          at,
        });
      }
    } else if (e.type === 'planet.bombarded' || e.type === 'bombard.volley') {
      const p = e.payload as { planetId: string; fleetId?: string; buildingsHit?: string[] };
      const f = p.fleetId && s.fleets[p.fleetId];
      if (!f || f.location !== p.planetId || !known(p.planetId) || !fleetSeen(f)) continue;
      const types = new Set(p.buildingsHit);
      add({
        fx: {
          kind: 'bombard',
          glyphs: [...types]
            .slice(0, 3)
            .map((id) => BUILD_ICON[id] ?? '▣')
            .join(' '),
        },
        node: p.planetId,
        fleetId: f.id,
        at,
      });
    } else if (e.type === 'ship.launched' || e.type === 'unit.built') {
      const p = e.payload as {
        owner: string;
        planetId: string;
        unit: string;
        count: number;
        fleetId?: string;
      };
      const f = p.fleetId && s.fleets[p.fleetId],
        def = data.units[p.unit];
      if (p.owner !== me || !f || f.owner !== me || def?.domain !== 'space' || !(p.count > 0))
        continue;
      const site = s.planets[p.planetId],
        anchor = fleetAnchor(f);
      if (!site || !known(site.id) || !anchor || isWingUnit(p.unit, data)) continue;
      const berth = world(site.position);
      // A bulk advance can already have delivered this rally wave to another system.
      if (Math.hypot(anchor.x - berth.x, anchor.y - berth.y) > 160) continue;
      const shape = unitShape(def, p.unit, s.players[me]?.faction);
      if (shape)
        add({ fx: { kind: 'launch', shape, count: p.count }, node: p.planetId, fleetId: f.id, at });
    }
  }
}

export function drawMapOutcomes(s: GameState, ctx: CanvasRenderingContext2D, now: number): void {
  drawAircraftImpacts(ctx, now);
  for (let i = cues.length - 1; i >= 0; i--) {
    const cue = cues[i]!,
      t = Math.max(0, now - cue.at) / (cue.fx.kind === 'launch' ? LAUNCH_LIFE : 900);
    if (t >= 1) {
      cues.splice(i, 1);
      continue;
    }
    const site = s.planets[cue.node];
    const fleet = cue.fleetId && s.fleets[cue.fleetId];
    if (fleet && !fleetSeen(fleet)) continue;
    const anchor = fleet
      ? fleetAnchor(fleet)
      : cue.lastPoint && known(cue.node)
        ? world(cue.lastPoint)
        : null;
    const node = site && world(site.position);
    if (cue.fx.kind !== 'orbital' && (!node || !known(cue.node))) continue;
    if (cue.fx.kind !== 'ground' && !anchor) continue;
    const end = cue.fx.kind === 'launch' || cue.fx.kind === 'orbital' ? anchor : node;
    const start = cue.fx.kind === 'launch' ? node : anchor;
    if (end && visible(end, 56)) paintMapOutcome(ctx, cue.fx, start ?? end, end, t, motionOn());
  }
}
