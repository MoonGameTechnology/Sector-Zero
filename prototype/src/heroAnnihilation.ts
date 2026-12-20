import type { DomainEvent, Fleet, GameState } from '../../packages/shared-core/src/index';
import { smooth } from './roadClash';

interface Origin {
  hero: string;
  fleet?: string;
  location: string;
}
const active = new Map<string, { at: number; viewer: string; origin?: Origin }>();
const lifetime = 2200;

export function clearFractures(): void {
  active.clear();
}

// Previous rulesets emitted the same destruction event for both skills. Only the
// caster can correlate it with a private ability event. Never guess from a snapshot.
function ownCast(batch: readonly DomainEvent[], planetId: string, player: string) {
  for (const event of batch) {
    if (event.type !== 'hero.ability.used') continue;
    const p = event.payload as { owner?: string; type?: string; target?: string; heroId?: string };
    if (p?.owner === player && p.type === 'annihilate' && p.target === planetId) return p;
  }
  return undefined;
}

export function noteFracture(
  s: GameState, me: string, event: DomainEvent, batch: readonly DomainEvent[],
  now: number, known: (id: string) => boolean, motion: boolean,
): void {
  if (!motion || event.type !== 'planet.destroyed') return;
  const p = event.payload as { planetId?: string; by?: string; cause?: string; unobservedBy?: string };
  const id = p?.planetId;
  if (!id || p.unobservedBy === me || !known(id) || s.planets[id]?.kind !== 'dead_world') return;
  const cast = p.by === me ? ownCast(batch, id, me) : undefined;
  if (p.cause !== 'annihilate' && !(p.cause === undefined && cast)) return;
  if (active.has(id)) return;
  const hero = cast?.heroId && s.heroes?.[cast.heroId];
  const origin = hero && hero.alive && hero.owner === me
    ? { hero: hero.id, fleet: hero.fleetId, location: hero.location } : undefined;
  active.set(id, { at: now, viewer: me, origin });
  if (active.size > 24) active.delete(active.keys().next().value!);
}

export function pruneFractures(
  state: GameState, me: string, now: number, known: (id: string) => boolean, motion: boolean,
): void {
  if (!active.size) return;
  if (!motion) return clearFractures();
  for (const [id, cue] of active) {
    const planet = state.planets[id];
    if (cue.viewer !== me || now - cue.at >= lifetime || !known(id) || planet?.kind !== 'dead_world' || planet.owner) {
      active.delete(id);
    }
  }
}

export function fractureAt(id: string, now: number) {
  const cue = active.get(id);
  if (!cue) return;
  const age = Math.max(0, now - cue.at) / 1000;
  return { age, label: smooth((age - 1.45) / 0.57) };
}

type Point = { x: number; y: number };

/** Use the actual displayed ship, including orbital motion. The event, not proximity,
 *  identifies the caster. An observer with just planet.destroyed sees only the impact. */
export function drawCastBeams(
  s: GameState, me: string, now: number,
  seen: (fleet: Fleet) => boolean, anchor: (fleet: Fleet) => Point | null,
  known: (id: string) => boolean, world: (p: Point) => Point,
  paint: (from: Point, to: Point, age: number) => void,
): void {
  for (const [id, cue] of active) {
    const { origin } = cue;
    const age = (now - cue.at) / 1000;
    if (!origin || cue.viewer !== me || age < 0 || age > 1 || !known(id)) continue;
    const hero = s.heroes?.[origin.hero], target = s.planets[id];
    if (!target || !hero?.alive || hero.owner !== me || hero.fleetId !== origin.fleet) continue;
    if (origin.fleet) {
      const fleet = s.fleets[origin.fleet];
      const at = fleet && fleet.owner === me && seen(fleet) && anchor(fleet);
      if (at) paint(at, world(target.position), age);
    } else {
      const home = s.planets[origin.location];
      if (home && hero.location === home.id && known(home.id)) paint(world(home.position), world(target.position), age);
    }
  }
}
