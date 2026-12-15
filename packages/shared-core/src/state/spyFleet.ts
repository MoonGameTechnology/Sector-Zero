import type { GameState } from './gameState';
import type { GameData } from '../data/schemas';
import { isMineFleet } from './minefields';
import { isMissileFleet } from './ordnance';
import { isVisibleTo } from './visibility';
import { coalitionOf } from './coalition';

/** Only an identified enemy ship in port can be chosen for a rendezvous. */
export function boardableFleet(
  state: GameState,
  data: GameData,
  owner: string,
  port: string,
  id: string,
  arrived = false,
): boolean {
  const fleet = state.fleets[id];
  return (
    !!fleet &&
    fleet.location === port &&
    fleet.owner !== owner &&
    !coalitionOf(state, owner)?.members.includes(fleet.owner) &&
    !isMineFleet(fleet, data) &&
    !isMissileFleet(fleet, data) &&
    (arrived || isVisibleTo(state, owner, { fleetId: id }, data))
  );
}
