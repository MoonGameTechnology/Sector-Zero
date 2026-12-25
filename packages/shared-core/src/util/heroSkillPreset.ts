import type { GameData } from '../data/schemas';
import type { Hero } from '../state/gameState';

import { activeHeroCardIds, isInnatePassiveCardId, type HeroCardRanks } from './heroCardSkills';

export type HeroSkillPresets = Record<string, (string | null)[]>;
const rosterGrades: Readonly<Record<string, string>> = {
  commander: 'main', ravager: 'legendary', vanguard: 'rare', warden: 'common', scientist: 'rare',
};

/** Missing stars identify heroes created under the legacy rarity-only rules. */
export function availableHeroSkillSlots(hero: Pick<Hero, 'grade' | 'stars'>, data: GameData): number {
  const ceiling = hero.grade === undefined ? 1 : data.heroGrades[hero.grade]?.skillSlots ?? 1;
  if (hero.stars === undefined) return ceiling;
  const stars = Number.isSafeInteger(hero.stars) ? Math.max(1, hero.stars) : 1;
  return Math.min(ceiling, stars);
}

export type GalacticHeroProgress = Record<string, { stars: number; skillRanks?: HeroCardRanks; pursuitRank?: number; tokens?: number; copies?: Record<number, number>; shards?: number }>;
export const galacticHeroIds = Object.keys(rosterGrades).sort();
export const galacticHeroGrade = (id: string) => Object.hasOwn(rosterGrades, id) ? rosterGrades[id] : undefined;
export function nextHeroStarCost(stars: number, ceiling: number): number | undefined {
  return Number.isInteger(stars) && stars >= 1 && stars < ceiling ? stars * 10 : undefined;
}

export function heroSkillLayout(id: string, data: GameData, grade = rosterGrades[id] ?? 'common') {
  const def = data.heroes[id];
  const active = (def?.startAbilities ?? []).filter(key => data.heroAbilities[key] && !data.heroAbilities[key]!.type.startsWith('spawn_'));
  // A natural passive is the signature. Archetypes without one lead with their signature cast.
  const innate = def?.startPassives.find(key => data.heroPassives[key] && !data.heroPassives[key]!.slotted) ?? active[0];
  const basePool = [
    ...active.filter(key => key !== innate),
    ...(def?.startPassives ?? []).filter(key => data.heroPassives[key]?.slotted),
  ];
  const pool = [...basePool];
  if (galacticHeroGrade(id)) {
    if (data.heroAbilities.pursuit) pool.push('pursuit');
    for (const key of activeHeroCardIds) {
      if (data.heroAbilities[key] && key !== innate && !pool.includes(key)) pool.push(key);
    }
  }
  const slots = data.heroGrades[grade]?.skillSlots ?? 1;
  return { innate, basePool, pool, slots, removable: slots - Number(!!innate) };
}

/** Materialize a copy once on creation/claim. A preset can select only a skill the
 * hero already owns. Perks triggered by deployment do not occupy active slots. */
export function applyHeroSkillPreset(hero: Hero, presets: HeroSkillPresets, data: GameData): void {
  if (!hero.archetype || data.heroes[hero.archetype]?.boss) return;
  const { innate, pool } = heroSkillLayout(hero.archetype, data, hero.grade ?? 'common');
  const slots = availableHeroSkillSlots(hero, data);
  const worn: string[] = [];
  if (innate) {
    if (data.heroAbilities[innate] && !hero.abilities?.includes(innate)) (hero.abilities ??= []).push(innate);
    if (hero.passives?.includes(innate) || hero.abilities?.includes(innate)) worn.push(innate);
  }
  // A deliberate hole in an open slot must not pull a default from a locked one.
  const picks = presets[hero.archetype]?.slice(0, slots - worn.length) ?? [...(hero.abilities ?? []), ...pool];
  for (const key of picks) {
    if (!presets[hero.archetype] && (key === 'pursuit' || hero.cardGrantedAbilities?.some(id => id === key))) continue;
    if (!key || worn.includes(key) || worn.length >= slots) continue;
    if (presets[hero.archetype] && !pool.includes(key)) continue;
    const active = hero.abilities?.includes(key) && data.heroAbilities[key] && !data.heroAbilities[key]!.type.startsWith('spawn_');
    const passive = hero.passives?.includes(key) && data.heroPassives[key]?.slotted;
    if (active || passive) worn.push(key);
  }
  hero.equipped = worn;
}

/** On handover, retain native abilities; card grants leave with the seat. */
export function clearHeroCards(hero: Hero): void {
  if (hero.cardGrantedAbilities) {
    const remove = new Set<string>(hero.cardGrantedAbilities);
    if (hero.abilities) hero.abilities = hero.abilities.filter(key => key === null || !remove.has(key));
    if (hero.equipped) hero.equipped = hero.equipped.filter(key => !remove.has(key));
    delete hero.cardGrantedAbilities;
  }
  delete hero.pursuit;
  delete hero.pursuitRank;
  if (hero.abilities) hero.abilities = hero.abilities.filter(id => id !== 'pursuit');
  if (hero.equipped) hero.equipped = hero.equipped.filter(id => id !== 'pursuit');
  delete hero.activeAuras;
  delete hero.activeDecoys;
  delete hero.activeReveals;
  delete hero.skillRanks;
  delete hero.fixedSignatureSlot;
}

export function claimHeroCards(hero: Hero, ranks: HeroCardRanks, data: GameData, includeInnate = true): void {
  if (!hero.archetype || !galacticHeroGrade(hero.archetype) || data.heroes[hero.archetype]?.boss) return;
  const { innate } = heroSkillLayout(hero.archetype, data);
  if (includeInnate) hero.fixedSignatureSlot = true;
  if (includeInnate && isInnatePassiveCardId(innate) && hero.passives?.includes(innate) && ranks[innate]) {
    (hero.skillRanks ??= {})[innate] = ranks[innate];
  }
  for (const id of activeHeroCardIds) {
    const rank = ranks[id];
    if (!rank || (!includeInnate && id === innate) || !data.heroAbilities[id]) continue;
    (hero.skillRanks ??= {})[id] = rank;
    if (id !== innate && !hero.abilities?.includes(id)) {
      (hero.abilities ??= []).push(id);
      (hero.cardGrantedAbilities ??= []).push(id);
    }
  }
}

export function validHeroPreset(id: string, value: unknown, data: GameData): value is (string | null)[] {
  if (!Object.hasOwn(data.heroes, id) || data.heroes[id]!.boss || !Array.isArray(value)) return false;
  const { pool, removable } = heroSkillLayout(id, data);
  const picks = value.filter(key => key !== null);
  return value.length <= removable && picks.every(key => typeof key === 'string' && pool.includes(key))
    && new Set(picks).size === picks.length;
}
