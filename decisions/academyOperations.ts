import {
  buildingLevel,
  type Action,
  type GameData,
  type GameState,
} from '../packages/shared-core/src/index';
import { GUIDE_ASSAULT, guideHero, guideHeroFleet } from './firstMatchGuide';

export function landingFrigate(s: GameState, me: string) {
  return Object.values(s.fleets).find(
    (f) =>
      f.owner === me &&
      f.units.some((u) => u.unit === 'frigate' && u.modules?.includes('cargo_bay')),
  );
}

export function raidRepelled(s: GameState) {
  return (
    !s.planets[GUIDE_ASSAULT]?.hangar?.some((q) => q.id === 'academy-raid') &&
    !s.strikes?.some((strike) => strike.owner === 'patrol') &&
    !!s.fleets['lesson-fleet']?.pdCooldownUntil
  );
}

/** Dispatch once when the player's preparations are ready. The actual order consumes
 *  the squadron, so another render or an accelerated clock cannot repeat the wave. */
export function academyThreat(s: GameState, me: string): Action | undefined {
  if (s.mapId !== 'training-hold-yard') return;
  const base = s.planets[GUIDE_ASSAULT];
  const home = s.planets.home_1;
  const escort = s.fleets['lesson-fleet'];
  if (
    base?.owner !== 'patrol' ||
    home?.owner !== me ||
    escort?.owner !== me ||
    escort.location !== home.id
  )
    return;
  const launch = (id: string, type: string, count?: number): Action => ({
    id,
    playerId: 'patrol',
    issuedAt: s.time,
    type,
    payload: {
      planetId: base.id,
      squadronId: id,
      targetPlanetId: home.id,
      ...(count ? { count } : {}),
    },
  });
  if (base.hangar?.some((q) => q.id === 'academy-raid'))
    return launch('academy-raid', 'shuttle.strike');
  if (
    raidRepelled(s) &&
    home.buildings.some((b) => b.type === 'zonal_aa') &&
    base.hangar?.some((q) => q.id === 'academy-salvo')
  )
    return launch('academy-salvo', 'missile.launch', 3);
  return undefined;
}

export function yardDefended(s: GameState, data: GameData) {
  const yard = s.planets.home_1?.buildings.find((b) => b.type === 'shipyard');
  return (
    raidRepelled(s) &&
    !!yard &&
    yard.hp === buildingLevel(data.buildings.shipyard!, yard.level).hp &&
    s.planets.home_1!.buildings.some((b) => b.type === 'zonal_aa') &&
    !s.planets[GUIDE_ASSAULT]?.hangar?.some((q) => q.id === 'academy-salvo') &&
    !Object.values(s.fleets).some((f) => f.owner === 'patrol' && f.flight)
  );
}

export function squadronSupported(s: GameState, me: string) {
  const hero = guideHero(s, me);
  const flagship = guideHeroFleet(s, me);
  return (
    !!hero &&
    flagship?.location === GUIDE_ASSAULT &&
    Object.values(s.fleets).some(
      (f) =>
        f.owner === me && f.location === GUIDE_ASSAULT && f.units.some((u) => u.unit === 'frigate'),
    ) &&
    !!hero.activeAuras?.some((a) => !a.defensive && a.bonus > 0 && a.until > s.time)
  );
}
