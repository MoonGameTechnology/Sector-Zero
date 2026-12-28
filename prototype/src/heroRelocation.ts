import {
  getStance,
  stanceToRelation,
  heroCooldownKey,
  type DomainEvent,
  type GameState,
} from '../../packages/shared-core/src/index';
import { lastHull } from './fleetLosses';
import { fleetAnchor } from './fleetGeometry';
import { motionOn } from './graphicsPrefs';
import { mapShipZoom, visible, world } from './mapCamera';
import { smooth } from './roadClash';
import { paintTransit } from './heroRelocationArt';
import { data } from './gameData';
import { glyphScale, unitShape, unitSizeClass } from './unitGlyphs';
import type { ShipShapeId } from '../../packages/client/src/shipShapes';
import { mobilizationReveal, paintMobilization, type ArrivalMode } from './heroMobilizationArt';

interface Deployment {
  heroId: string;
  mode: ArrivalMode;
  host?: string;
  shape: ShipShapeId;
  scale: number;
}
type Transit = {
  owner: string;
  to: string;
  at: number;
} & ({ deployment: Deployment } | { recall: boolean; source: ReturnType<typeof lastHull> });
const active = new Map<string, Transit>();
const spawned = new Map<string, string>();
const deadlines = new Map<string, number>();

export function clearTransits(): void {
  active.clear();
  deadlines.clear();
  spawned.clear();
}

// The scheduled completion can be postponed or cancelled. Only hero.spawned
// confirms the actual ship, and its fleet id changes on each deployment.
function noteDeployment(s: GameState, me: string, e: DomainEvent, now: number): void {
  const p = e.payload as {
    owner?: string;
    heroId?: string;
    fleetId?: string;
    at?: string;
    beside?: string;
    unobservedBy?: string;
  };
  if (!p?.heroId || !p.fleetId || !p.at || p.owner !== me || p.unobservedBy === me) return;
  const hero = s.heroes?.[p.heroId],
    fleet = s.fleets[p.fleetId],
    planet = s.planets[p.at];
  if (
    !hero?.alive ||
    hero.owner !== me ||
    hero.fleetId !== p.fleetId ||
    fleet?.owner !== me ||
    fleet.location !== p.at ||
    !planet ||
    spawned.get(p.heroId) === p.fleetId
  )
    return;
  spawned.set(p.heroId, p.fleetId);
  if (!motionOn() || fleet.movement || fleet.edge || fleet.battleId || fleet.units.length !== 1)
    return;
  const stack = fleet.units[0];
  const def = stack && data.units[stack.unit];
  if (!stack || stack.count !== 1 || !def) return;
  const shape = unitShape(def, stack.unit, s.players[me]?.faction);
  if (!shape) return;

  // A host can itself be parked over an ally. The explicit destination wins.
  let mode: ArrivalMode;
  if (p.beside) {
    const host = s.fleets[p.beside];
    if (
      p.beside === p.fleetId ||
      host?.owner !== me ||
      host.location !== p.at ||
      host.movement ||
      host.edge ||
      host.battleId
    )
      return;
    mode = 'dash';
  } else if (planet.owner === me) mode = 'projection';
  else if (planet.owner && stanceToRelation(getStance(s, me, planet.owner)) === 'ally')
    mode = 'convergence';
  else return;
  active.set(p.fleetId, {
    owner: me,
    to: p.at,
    at: now,
    deployment: {
      heroId: p.heroId,
      mode,
      host: p.beside,
      shape,
      scale: glyphScale(unitSizeClass(def.stats.hp ?? 0)),
    },
  });
}

function stillDeploying(
  s: GameState,
  id: string,
  cue: Transit & { deployment: Deployment },
): boolean {
  const { heroId, host } = cue.deployment;
  const hero = s.heroes?.[heroId],
    fleet = s.fleets[id];
  if (
    !hero?.alive ||
    hero.fleetId !== id ||
    hero.owner !== cue.owner ||
    fleet?.units.length !== 1 ||
    fleet.units[0]?.count !== 1
  )
    return false;
  if (!host) return true;
  const f = s.fleets[host];
  return f?.owner === cue.owner && f.location === cue.to && !f.movement && !f.edge && !f.battleId;
}

export function noteTransit(s: GameState, me: string, e: DomainEvent, now: number): void {
  if (e.type === 'hero.spawned') return noteDeployment(s, me, e, now);
  if (e.type !== 'hero.recalled' && e.type !== 'hero.jumped') return;
  const p = e.payload as {
    owner?: string;
    heroId?: string;
    fleetId?: string;
    to?: string;
    unobservedBy?: string;
  };
  if (!p?.heroId || !p.fleetId || !p.to || p.owner !== me || p.unobservedBy === me) return;
  const hero = s.heroes?.[p.heroId],
    fleet = s.fleets[p.fleetId];
  if (
    !hero?.alive ||
    hero.owner !== me ||
    hero.fleetId !== p.fleetId ||
    fleet?.owner !== me ||
    fleet.location !== p.to ||
    !s.planets[p.to]
  )
    return;
  // The ability deadline is stable across duplicate deliveries. Snapshots alone never start a cue.
  const recall = e.type === 'hero.recalled';
  const until = hero.cooldowns?.[heroCooldownKey(recall ? 'recall' : 'jump')];
  const key = e.type + ':' + p.heroId;
  if (!until || until <= s.time || until <= (deadlines.get(key) ?? 0)) return;
  deadlines.set(key, until);
  active.delete(p.fleetId);
  if (!motionOn() || fleet.movement || fleet.edge || fleet.battleId) return;
  // A jump can interrupt a march. The departure node is not the ship's last position.
  const pose = lastHull(p.fleetId);
  active.set(p.fleetId, {
    owner: me,
    to: p.to,
    recall,
    at: now,
    source: pose?.owner === me ? pose : undefined,
  });
}

export function prepareTransits(s: GameState, me: string, now: number): void {
  for (const [id, cue] of active) {
    const f = s.fleets[id];
    if (
      !motionOn() ||
      now - cue.at >= 1650 ||
      cue.owner !== me ||
      f?.owner !== me ||
      f.location !== cue.to ||
      !s.planets[cue.to] ||
      f.movement ||
      f.edge ||
      f.battleId ||
      ('deployment' in cue && !stillDeploying(s, id, cue))
    )
      active.delete(id);
  }
}

export function transitReveal(id: string, now: number): number {
  const cue = active.get(id);
  if (cue && 'deployment' in cue) return mobilizationReveal(cue.deployment.mode, now - cue.at);
  return cue?.source ? smooth((now - cue.at - 684) / 238) : 1;
}

export function drawTransits(s: GameState, g: CanvasRenderingContext2D, now: number): void {
  for (const [id, cue] of active) {
    const dest = fleetAnchor(s.fleets[id]!);
    const center = world(s.planets[cue.to]!.position);
    if ('deployment' in cue) {
      const { mode, shape, scale, host } = cue.deployment;
      if (!dest || !visible(dest, 140)) continue;
      const origin = host ? fleetAnchor(s.fleets[host]!) : center;
      if (origin) paintMobilization(g, (now - cue.at) / 1000, mode, origin, dest, shape, scale * mapShipZoom());
      continue;
    }
    const start = cue.source && world(cue.source.point);
    if (
      (start && visible(start, 100)) ||
      (dest && visible(dest, 100)) ||
      (cue.recall && visible(center, 65))
    )
      paintTransit(g, (now - cue.at) / 1000, cue.recall, start, cue.source, dest, center);
  }
}
