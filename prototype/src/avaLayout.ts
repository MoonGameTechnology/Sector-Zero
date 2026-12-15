/**
 * Corporation battles on generated boards (owner 2026-12-03, M5): «все карты, даже для битв
 * корпораций». The orchestrator picks the format's map from the pool as before; this draws
 * that board afresh for the one battle, seeded by its matchup — the same layout a player's
 * preview redraws from the state's `mapGeography.seed` (`mapPreset`).
 */
import type { GameState, MatchMap } from '../../packages/shared-core/src/index';
import { attachJunctions, type FfaLayout } from './galaxyGenerator';
import { generatedLayout } from './layoutHost';

/** The battle's layout as the orchestrator takes it (`AvaOrchestratorDeps.relayout`): the
 *  host draws the board (`drawLayout`, off its main thread), this adds how the state built
 *  from it is finished. */
export function avaLayout({ map, junctions }: FfaLayout): {
  map: MatchMap;
  dress: (state: GameState) => GameState;
} {
  return {
    map,
    // On the state just built from `map`: the route junctions join its lanes outside the
    // province mosaic, as in `newGame`.
    dress: (state) => {
      attachJunctions(state.planets, junctions);
      return { ...state, mapGeography: { version: 1, seed: map.seed, regions: map.regions } };
    },
  };
}

/** `AvaOrchestratorDeps.relayout` on the game host: the board drawn for this battle, off the
 *  host's thread; `null` for an authored board. */
export async function avaRelayout(
  mapId: string,
  seed: string,
): Promise<ReturnType<typeof avaLayout> | null> {
  const layout = await generatedLayout(mapId, seed);
  return layout && avaLayout(layout);
}
