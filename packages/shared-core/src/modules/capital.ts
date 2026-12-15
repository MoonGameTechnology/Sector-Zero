/**
 * Capital — a designatable home world, the hero respawn anchor (`heroModule`
 * already falls back to `[hero.home, hero.location]` on respawn, but nothing
 * let a player CHANGE `hero.home` after match seed). Was a port of the prototype's
 * `capitalModule` (REFP-14's extraction); since CONV-4 it is the ONLY implementation —
 * the prototype deleted its copy and drives this module through `protoKernel`.
 */
import type { GameModule, HandlerContext, ActionHandler } from '../kernel/module';
import type { GameState } from '../state/gameState';
import { CAPITAL_SEAT, capitalSiteBlocker, capitolId, isCapitalFixed } from '../state/capitol';

/** The capital map (playerId → planetId); lazily initialised. */
export function capitalsOf(state: GameState): Record<string, string> {
  return (state.capital ??= {});
}
/** A player's current capital planet id, or undefined if unset. */
export function capitalOf(state: GameState, playerId: string): string | undefined {
  return state.capital?.[playerId];
}

function designate(h: HandlerContext, owner: string, planetId: string): void {
  capitalsOf(h.state)[owner] = planetId;
  // The capital is the hero respawn anchor: repoint this player's heroes' `home`.
  for (const hero of Object.values(h.state.heroes ?? {})) {
    if (hero.owner === owner) hero.home = planetId;
  }
  h.emit('capital.designated', { owner, planetId });
}

/** "Назначаемая столица": a player's capital defaults to their homeworld (seeded
 *  at match start) and can be moved to any owned inhabited world — e.g. if the old
 *  one is lost. Heroes respawn here (`heroModule`'s `[home, location]` fallback). */
export const capitalModule: GameModule = {
  id: 'capital',
  version: '1.2.0',
  setup(api) {
    api.onAction('capital.designate', (action, h) => {
      if (isCapitalFixed(h.ctx, h.state))
        return h.reject('E_CAPITAL_LOCKED');
      const p = action.payload as { planetId?: string };
      if (typeof p?.planetId !== 'string') return h.reject('E_BAD_PAYLOAD');
      const planet = h.state.planets[p.planetId];
      if (!planet) return h.reject('E_NO_PLANET');
      if (planet.owner !== action.playerId) return h.reject('E_FORBIDDEN');
      const reason = capitalSiteBlocker(h.ctx, h.state, action.playerId, planet);
      if (reason) return h.reject(reason);
      const building = capitolId(h.ctx.data);
      if (!building) return designate(h, action.playerId, planet.id);
      const order = h.capability<ActionHandler>('construction.orderBuilding');
      if (!order) return h.reject('E_UNKNOWN_ACTION');
      order({ ...action, type: 'building.construct', payload: { planetId: planet.id, building } }, h);
    });
    api.on('planet.captured', (event, h) => {
      const { from, planetId } = event.payload as { from?: string; planetId: string };
      const seats = h.state.capital;
      if (from && seats?.[from] === planetId && capitolId(h.ctx.data) && !isCapitalFixed(h.ctx, h.state))
        delete seats[from];
    });
    api.on('building.constructed', (event, h) => {
      const { owner, planetId, building } = event.payload as { owner: string; planetId: string; building: string };
      if (!h.ctx.data.buildings[building]?.traits.includes(CAPITAL_SEAT)) return;
      const p = h.state.planets[planetId];
      if (p?.owner !== owner) return;
      const old = h.state.planets[h.state.capital?.[owner] ?? ''];
      if (old && old.id !== planetId && old.owner === owner)
        old.buildings = old.buildings.filter(b => !h.ctx.data.buildings[b.type]?.traits.includes(CAPITAL_SEAT));
      designate(h, owner, planetId);
    });
  },
};
