import type { GameState, Hero, PlanetId } from './gameState';
import { fleetPositionAt } from './fleetPosition';
import type { GameData } from '../data/schemas';

/**
 * Shared pure hero/battle reads for the hero-family modules (`hero`,
 * `heroEffects`). They live in the neutral state layer so a provider module
 * never has to import another module for them (invariant #3) — and so the
 * semantics can't fork across copies (a `heroNode` clone with swapped
 * parameters used to live in heroEffects).
 */

/** Герой, ведущий этот флот (его корабль), если он там есть.
 *
 *  Живёт в `state/`, а не в модуле героев, ПОТОМУ ЧТО читателей двое и они в разных
 *  модулях: `hero.ts` привязывает смерть к герою, `fleetOps.ts` держит на слиянии
 *  инвариант «каждый герой ведёт свой флот». Модуль модулю не импортируется
 *  (инвариант #3), а чистый читатель по состоянию — не модуль.
 *
 *  Порядок обхода стабилен по вставке; `undefined`-гард держит частый безгеройский
 *  случай без аллокаций — это ходит на каждом `fleet.transit`/`arrived` и на обоих
 *  сигналах смерти. */
export function heroByFleet(state: GameState, fleetId: string): Hero | undefined {
  if (state.heroes === undefined) return undefined;
  return Object.values(state.heroes).find((hero) => hero.fleetId === fleetId);
}

/** Пал ли БОСС насовсем (PVR-4.7): архетип `boss` и корабль потерян. Смерть босса
 *  окончательна — возрождения нет ни по таймеру, ни приказом, — поэтому такого героя не
 *  поднимают, не оснащают и не учат. Читателей двое: модуль героев (гейт `hero.spawn`)
 *  и бот, который иначе слал бы заведомо отбиваемые приказы. */
export function bossFallen(hero: Hero, data: Pick<GameData, 'heroes'>): boolean {
  return (
    hero.alive === false &&
    hero.archetype !== undefined &&
    data.heroes[hero.archetype]?.boss === true
  );
}

export function heroNode(state: GameState, hero: Hero): PlanetId {
  if (hero.fleetId) {
    const loc = state.fleets[hero.fleetId]?.location;
    if (typeof loc === 'string') return loc;
  }
  return hero.location;
}

/** Ranges follow the ship on the same road and clock as sensors, including a parked edge. */
export function heroPosition(state: GameState, hero: Hero, now: number) {
  const fleet = hero.fleetId ? state.fleets[hero.fleetId] : undefined;
  return fleet ? fleetPositionAt(state, fleet, now) : state.planets[hero.location]?.position;
}

/** Legacy scenarios have only a home. A lost capital is never a friendly dock. */
export function heroCapital(state: GameState, hero: Hero) {
  const at = state.capital?.[hero.owner] ?? hero.home;
  return at && state.planets[at]?.owner === hero.owner ? at : undefined;
}

/** Road battles use a province node for their label, but the fleet is on the road. */
export function auraRecipientPosition(state: GameState, at: PlanetId, now: number, fleetId?: string) {
  const fleet = fleetId ? state.fleets[fleetId] : undefined;
  return fleet && (fleet.edge || fleet.movement)
    ? fleetPositionAt(state, fleet, now)
    : state.planets[at]?.position;
}
