import type { GameData } from '../data/schemas';
import type { GameState, PlayerArsenal } from '../state/gameState';

/** Only the shipyard projects battle stock into its ordinary loadout editor.
 * Personal rolls, solo games, flagships and stations never see those definitions. */
export function shipyardData(data: GameData, arsenal?: PlayerArsenal): GameData {
  if (!arsenal?.corporate?.length || !data.corporateModules) return data;
  const modules = { ...data.modules };
  for (const copy of arsenal.corporate) {
    const def = data.corporateModules[copy.defId];
    if (def && copy.battles > 0) modules[copy.defId] = def;
  }
  return { ...data, modules };
}

export function shipyardModules(arsenal: PlayerArsenal): Set<string> {
  const ids = new Set(arsenal.modules);
  for (const copy of arsenal.corporate ?? []) if (copy.battles > 0) ids.add(copy.defId);
  return ids;
}

/** One copy covers any number of builds by the same fighter. Reserving takes
 * place inside the accepted order so a stale second client cannot double-spend.
 * The copy stays reserved until settlement even if its first order is cancelled. */
export function reserveBattleCopies(
  state: GameState,
  arsenal: PlayerArsenal,
  ids: readonly string[],
): void {
  const copies = arsenal.corporate;
  if (!copies) return;
  for (const id of ids) {
    if (copies.some((c) => c.defId === id && !c.shared)) continue;
    const picked = copies.find((c) => c.defId === id && c.battles > 0);
    if (!picked) continue;
    picked.shared = false;
    for (const seat of Object.values(state.players)) {
      const other = seat.arsenal;
      if (!other?.corporate || other === arsenal) continue;
      const at = other.corporate.findIndex((c) => c.itemId === picked.itemId && c.shared);
      if (at >= 0) other.corporate.splice(at, 1);
    }
  }
}

export function markBattleCopiesUsed(
  arsenal: PlayerArsenal | undefined,
  ids?: readonly string[],
): void {
  if (!arsenal?.corporate || !ids) return;
  for (const id of ids) {
    const copy = arsenal.corporate.find((c) => c.defId === id && !c.shared);
    if (copy) copy.used = true;
  }
}
