/**
 * Куда герой выходит на карту (HPR-1.8.3, заказ владельца 2026-12-09): «Мобилизовать»
 * открывает карту, мир выбирается тапом, и на каждом подходящем мире видно, сколько часов
 * займёт выход. Один список на три места — окно героя (можно ли нажать), прицел карты
 * (какие миры обвести) и тап (что отправить), чтобы кольцо не обещало приказа, который
 * ядро отвергнет (`hero.spawn` → `destination` в `modules/hero/deployment.ts`).
 */
import {
  getStance,
  isForkSite,
  matchUnitHours,
  stanceToRelation,
  type GameState,
  type Hero,
} from '../../packages/shared-core/src/index';
import { heroFlagshipUnit } from '../../packages/shared-core/src/state/heroFlagship';
import { data } from './gameData';
import { worldName } from './planetName';

/** Свои миры, куда «Мобилизовать» шлёт героя: только те, где строят; столица первой. */
export function heroWorlds(state: GameState, me: string): string[] {
  const capital = state.capital?.[me];
  return Object.values(state.planets)
    .filter((p) => p.owner === me && !isForkSite(p) && data.sectorKinds[p.kind ?? 'planet']?.buildable === true)
    .map((p) => p.id)
    .sort((a, b) => (a === capital ? -1 : b === capital ? 1 : worldName(state, a).localeCompare(worldName(state, b))));
}

/** Миры под тап: свои (`heroWorlds`) и, если герой несёт навык высадки, миры союзников. */
export function heroDeployWorlds(state: GameState, me: string, hero: Hero): string[] {
  const own = heroWorlds(state, me);
  const lands = (hero.abilities ?? []).some((a) => a !== null && data.heroAbilities[a]?.type === 'spawn_allied');
  if (!lands) return own;
  const allied = Object.values(state.planets)
    .filter((p) => p.owner !== null && p.owner !== me && !isForkSite(p) &&
      stanceToRelation(getStance(state, me, p.owner)) === 'ally')
    .map((p) => p.id);
  return [...own, ...allied];
}

/** Часы выхода — время постройки флагмана по правилам партии; вне основных правил герой
 *  выходит сразу, и часов нет. */
export function heroDeployHours(state: GameState, hero: Hero): number | null {
  if (state.techRules?.ruleset !== 'main') return null;
  return matchUnitHours(state, data.units[heroFlagshipUnit(hero, data)]?.buildTimeHours || 10);
}
