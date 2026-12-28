import type { Fleet, GameState, Planet, PlanetId } from './gameState';
import { isProvinceSite } from './forkSite';
import { fleetNodeAt } from './fleetPosition';

/** Campaign art maps these two existing terrains to the veil and lens. New runs
 * share their sensor rules without replacing terrain, combat or movement stats. */
export function isBlindVeil(state: GameState, planet: Planet | undefined): boolean {
  return planet?.kind === 'blind_veil' || (state.match.terrainSensors === true && planet?.kind === 'nebula');
}

export function isGravityLens(state: GameState, planet: Planet | undefined): boolean {
  return planet?.kind === 'gravity_lens' || (state.match.terrainSensors === true && planet?.kind === 'ion_storm');
}

/** A fleet on an edge, departing or approaching has no lens bonus. */
export function lensFactor(state: GameState, fleet: Fleet): number {
  if (!fleet.location || fleet.movement || fleet.edge) return 1;
  return isGravityLens(state, state.planets[fleet.location]) ? 1.5 : 1;
}

/** Провинции карты — миры, которые проекция не прячет ни от кого (площадку крепости `fork`
 *  видит только тот, кто её уже видел), в порядке id: равные расстояния решает порядок. */
export function publicProvinces(state: GameState): PlanetId[] {
  return Object.keys(state.planets)
    .sort()
    .filter((id) => isProvinceSite(state.planets[id]!));
}

/** Ближайший к точке мир из `ids`; при равенстве — первый по порядку. */
export function nearestOf(
  ids: readonly PlanetId[],
  state: GameState,
  at: { x: number; y: number },
): PlanetId | null {
  let best: PlanetId | null = null;
  let bestD = Infinity;
  for (const id of ids) {
    const p = state.planets[id]!.position;
    const d = (p.x - at.x) ** 2 + (p.y - at.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = id;
    }
  }
  return best;
}

/** Use the same province assignment as anonymous air contacts. */
export function pointInVeil(state: GameState, at: { x: number; y: number }): boolean {
  const id = nearestOf(publicProvinces(state), state, at);
  return id !== null && isBlindVeil(state, state.planets[id]);
}

export function inVeil(state: GameState, fleet: Fleet): boolean {
  const id = fleetNodeAt(state, fleet, state.time);
  return id !== null && isBlindVeil(state, state.planets[id]);
}
