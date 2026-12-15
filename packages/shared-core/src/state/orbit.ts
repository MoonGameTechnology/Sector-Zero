import { getStance } from './diplomacy';
import { hasOrbit, isBombardable } from './sectorKind';
import { isMineFleet } from './minefields';
import { peek, peekValues } from '../util/draft';
import type { GameData } from '../data/schemas';
import type { Fleet, GameState, PlanetId, PlayerId, UnitStack } from './gameState';

/** Read the hull capability from the match catalogue, including for previously pinned matches. */
export function canShellFromOrbit(stack: UnitStack, data: GameData): boolean {
  const hull = data.units[stack.unit];
  return stack.count > 0 && !!hull && hull.orbitalBombardment !== false;
}

/**
 * THE one predicate for "this fleet is actively shelling the world below"
 * (GDD §7.4) — shared by the orbital module (damage) and the economy /
 * construction freeze (via {@link bombardedPlanets}), so the rule can't fork.
 *
 * A fleet shells only when ALL hold:
 *  - the province HAS an orbital layer (`sectorKinds[kind].orbit`) — only a planet
 *    and a space fortress can be shelled from above; an asteroid field, a nebula,
 *    a dead world or a debris junction cannot. The check lives HERE, in the shared
 *    predicate, and not only in the `fleet.bombard` gate: damage and freeze read
 *    this one function, so a rule enforced at the action alone would fork the
 *    moment any other path flipped `bombarding` or a province's `kind`;
 *  - at least one surviving hull can shell under this match’s catalogue;
 *  - bombardment is switched on and the fleet sits on the NEAR orbit of a world;
 *  - it is NOT pinned in a melee (`battleId`): a pinned fleet is busy fighting —
 *    it neither shells nor freezes the planet (bug-hunt MAJOR: a relief fleet
 *    must lift the siege it engages, not shield the bombarder);
 *  - the world is neutral OR `hostile(fleet.owner, planet.owner)` — an owner
 *    mismatch alone is not enough for owned worlds; own and allied worlds
 *    are not targets. Neutral worlds must take damage when the order is accepted.
 *
 * `hostile` is injected because the projection differs by layer: a module passes
 * combat's capability-aware `isHostile(h, …)`; pure state readers fall back to
 * the D1 stance read (`war`) — the capability's base mapping is the same, so the
 * two agree whenever no module overrides the projection.
 */
export function isActivelyBombarding(
  state: GameState,
  fleet: Fleet,
  hostile: (a: PlayerId, b: PlayerId) => boolean,
  data: GameData,
): boolean {
  if (!fleet.bombarding || fleet.battleId || fleet.orbit !== 'near' || fleet.location === null) {
    return false;
  }
  // Мина не обстреливает (ревью #1411): безоружный отряд морозил бы производство мира.
  // Приказ `fleet.bombard` мине уже не отдать, но правило живёт и в общем предикате —
  // по той же причине, по которой здесь стоят вид провинции и крепость.
  if (isMineFleet(fleet, data) || !fleet.units.some(stack => canShellFromOrbit(stack, data))) {
    return false;
  }
  const planet = peek(state.planets, fleet.location);
  if (planet === undefined || !hasOrbit(data, planet)) {
    return false;
  }
  // Решение владельца 16: крепость не обстреливают — по ней приходят в бой. Проверка
  // стоит ЗДЕСЬ, в общем предикате, а не у каждого читателя: он же питает и урон, и
  // заморозку производства, и разойтись они не должны (об этом сказано выше).
  if (!isBombardable(data, planet)) {
    return false;
  }
  return planet.owner === null || hostile(fleet.owner, planet.owner);
}

/** The D1 fallback hostility read: only an explicit `war` stance is hostile —
 *  the same base mapping the `diplomacy` capability projects. */
function stanceHostile(state: GameState): (a: PlayerId, b: PlayerId) => boolean {
  return (a, b) => getStance(state, a, b) === 'war';
}

/**
 * Builds the set of all currently-bombarded planet ids in one O(fleets) pass.
 * Callers that check bombardment for multiple planets (economy, construction)
 * call this once and then use `Set.has` — O(1) per planet instead of the
 * previous O(fleets) per planet. Per-fleet rule: {@link isActivelyBombarding}.
 */
export function bombardedPlanets(state: GameState, data: GameData): Set<PlanetId> {
  const set = new Set<PlanetId>();
  const hostile = stanceHostile(state);
  for (const fleet of peekValues(state.fleets)) {
    if (isActivelyBombarding(state, fleet, hostile, data)) {
      set.add(fleet.location as PlanetId);
    }
  }
  return set;
}

/**
 * The fleets bombarding one planet right now, sorted by id — the per-fleet rule is
 * {@link isActivelyBombarding}, hostility the same `war`-stance read as
 * {@link bombardedPlanets}. For the client's bombardment timer, which needs each
 * shelling fleet (its power and owner), not just the yes/no of {@link isBombarded}.
 */
export function bombardersOf(state: GameState, planetId: PlanetId, data: GameData): Fleet[] {
  const hostile = stanceHostile(state);
  const out: Fleet[] = [];
  for (const fleet of peekValues(state.fleets)) {
    if (fleet.location === planetId && isActivelyBombarding(state, fleet, hostile, data)) {
      out.push(fleet);
    }
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Is a planet currently being bombarded? True when a hostile fleet sits on its
 * NEAR orbit with bombardment switched on (GDD §7.4). A pure query on state —
 * shared by economy (production is frozen) and construction (no new orders, and
 * in-flight builds are paused) so the rule lives in one place.
 *
 * For bulk checks (iterating many planets) prefer `bombardedPlanets(state)` to
 * avoid an O(fleets) scan per planet.
 */
export function isBombarded(state: GameState, planetId: PlanetId, data: GameData): boolean {
  const hostile = stanceHostile(state);
  return peekValues(state.fleets).some(
    (fleet) => fleet.location === planetId && isActivelyBombarding(state, fleet, hostile, data),
  );
}
