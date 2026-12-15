import type { Action, GameData, GameState } from '../packages/shared-core/src/index';
import { GUIDE_ASSAULT } from './firstMatchGuide';

export const airGroups = ['interceptor', 'bomber', 'heavy_striker', 'landing_shuttle'] as const;
export type AirGroup = (typeof airGroups)[number];
export const airGroupId = (unit: AirGroup) => 'academy-' + unit;
export const raidWing = 'academy-intruder';

/** Launch the real opposing sortie once the player has placed air cover over the port. */
export function airRaid(s: GameState, me: string): Action | undefined {
  const port = s.planets.home_1;
  const enemy = s.planets[GUIDE_ASSAULT];
  const raider = enemy?.hangar?.find((q) => q.id === raidWing);
  if (
    !port ||
    port.owner !== me ||
    enemy?.owner !== 'patrol' ||
    !raider ||
    (raider.readyAt ?? 0) > s.time
  )
    return;
  const patrol = s.strikes?.find(
    (f) =>
      f.owner === me &&
      f.squadronId === airGroupId('interceptor') &&
      f.target.kind === 'point' &&
      f.leg !== 'back',
  );
  if (
    !patrol ||
    Math.hypot(patrol.to.x - port.position.x, patrol.to.y - port.position.y) >
      (patrol.patrol?.radius ?? 0)
  )
    return;
  return {
    id: raidWing + '-' + s.time,
    type: 'shuttle.strike',
    issuedAt: s.time,
    playerId: enemy.owner,
    payload: { planetId: enemy.id, squadronId: raidWing, targetPlanetId: port.id },
  };
}

export function airObjective(s: GameState, me: string, data: GameData, unit: AirGroup): boolean {
  const id = airGroupId(unit);
  const airport = s.planets.home_1;
  const returned = airport?.owner === me && airport.hangar?.some((q) => q.id === id && !!q.readyAt);
  const near = s.planets[GUIDE_ASSAULT];
  switch (unit) {
    case 'interceptor':
      return (
        !!returned &&
        !near?.hangar?.some((q) => q.id === raidWing) &&
        !s.strikes?.some((f) => f.squadronId === raidWing)
      );
    case 'bomber':
      return (
        !!returned &&
        !!near &&
        (near.owner === me ||
          near.garrison.reduce(
            (hp, u) => hp + (u.hp ?? u.count * data.units[u.unit]!.stats.hp!),
            0,
          ) < data.units.militia!.stats.hp!)
      );
    case 'heavy_striker': {
      const relay = s.planets.relay;
      return (
        !!returned &&
        !!relay &&
        (relay.buildings.find((b) => b.type === 'radar')?.hp ?? 0) < data.buildings.radar!.hp
      );
    }
    case 'landing_shuttle':
      return (
        near?.owner === me && near.garrison.some((u) => u.unit === 'drop_infantry' && u.count > 0)
      );
  }
}
