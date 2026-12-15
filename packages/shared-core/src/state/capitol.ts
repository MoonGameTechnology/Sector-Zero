import type { Context } from '../action/types';
import type { GameData } from '../data/schemas';
import type { GameState, Planet } from './gameState';
import { allowedBuildings, hasOrbit } from './sectorKind';

export const CAPITAL_SEAT = 'capitalSeat';

export function capitolId(data: GameData): string | undefined {
  return Object.keys(data.buildings).find(id => data.buildings[id]!.traits.includes(CAPITAL_SEAT));
}

export function isCapitalFixed(ctx: Context, state: GameState): boolean {
  const victory = ctx.config?.victory;
  return !!victory?.capitalCapture && !victory.scripted && !state.pve;
}

export function capitalSiteBlocker(ctx: Context, state: GameState, owner: string, planet: Planet) {
  if (!hasOrbit(ctx.data, planet) || allowedBuildings(ctx.data, planet) !== undefined) return 'E_NOT_INHABITED';
  if (state.capital?.[owner] !== planet.id && isCapitalFixed(ctx, state)) return 'E_CAPITAL_LOCKED';
  return null;
}

/** Called only when creating a match; a captured or destroyed building must stay gone. */
export function seedCapitols(state: GameState, data: GameData): void {
  const type = capitolId(data);
  if (!type) return;
  const seats = state.capital ??= {};
  for (const p of Object.values(state.planets)) {
    if (p.owner && p.buildings.some(b => b.type === type)) seats[p.owner] ??= p.id;
  }
  for (const [owner, id] of Object.entries(seats)) {
    const p = state.planets[id];
    if (p?.owner === owner && !p.buildings.some(b => b.type === type))
      p.buildings.push({ type, level: 1, hp: data.buildings[type]!.hp });
  }
}
