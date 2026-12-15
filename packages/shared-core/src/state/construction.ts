import type { GameData } from '../data/schemas';
import type { GameState } from './gameState';
import { type BuildLane, orderLane, unitLane } from './buildLane';
import { mobilizationBusy, queuedHeroCount } from './mobilization';

export const MAX_WAITING_ORDERS = 5;

export function waitingSlots(state: GameState, world: string, lane: BuildLane, data: GameData): number {
  const waiting = (state.planets[world]?.buildQueue ?? []).filter(q => orderLane(data, q) === lane).length;
  const heroes = lane === 'mobilization' ? queuedHeroCount(state, world) : 0;
  return Math.max(0, MAX_WAITING_ORDERS - waiting - heroes);
}

/** An idle lane starts one item immediately. An unpaid waiting head keeps FIFO priority. */
export function unitOrderRoom(state: GameState, world: string, unit: string, data: GameData): number {
  if (!state.planets[world]) return 0;
  const lane = unitLane(data.units[unit]);
  const free = waitingSlots(state, world, lane, data);
  if (free < MAX_WAITING_ORDERS) return free;
  const busy = lane === 'mobilization' ? mobilizationBusy(state, world, data) : state.scheduled.some(e => {
    if (e.type !== 'construction.complete') return false;
    const p = e.payload as CompletePayload;
    return p.planetId === world && orderLane(data, p) === lane;
  });
  return busy ? free : free + 1;
}

export interface BuildUnitPayload {
  planetId: string;
  unit: string;
  count?: number;
  /** Ship modules to install on the built stack (loadout). Validated against the
   *  hull's slots at order time, paid for up-front, then LOCKED onto the stack —
   *  there is no refit action. Absent/empty = a bare hull. */
  modules?: string[];
  /** Десантный челнок (трейт `lander`, SHU-5.2): какой наземный юнит он несёт. Цена и
   *  срок заказа — челнок плюс этот юнит, условия его постройки проверяются здесь же. */
  troop?: string;
}
/** Payload of the internal `construction.complete` schedule (we author it, so
 *  it is well-formed; the handler still guards types and is fail-secure). */
export interface CompletePayload {
  /** Accepted full duration, with match pricing applied; retained on pause/resume. */
  durationHours?: number;
  kind?: 'building' | 'unit' | 'upgrade';
  planetId?: string;
  playerId?: string;
  building?: string;
  unit?: string;
  count?: number;
  level?: number;
  modules?: string[];
  moduleSnapshot?: { stars: Record<string, number>; rarity: Record<string, string> };
  /** Наземный юнит десантного челнока (SHU-5.2). */
  troop?: string;
  /** RULES-2.1: instance uid for upgrade completion (when maxPerPlanet > 1). */
  uid?: string;
  /** Scheduled event seq (for uid generation). */
  seq?: number;
}
