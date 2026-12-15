import { LOCALE, t, tData } from '../../localization/runtime';
import { heroCardDropChance, heroCardIds, isHeroCardId, isInnateHeroCardId } from '../../packages/shared-core/src/util/heroCardSkills';
import type { GalacticHeroProgress } from '../../packages/shared-core/src/util/heroSkillPreset';
import { pursuitLevels } from '../../packages/shared-core/src/util/pursuitSkill';
import { cardProgress, collectionRarity } from './arsenalRarity';
import { collectionArt } from './collectionArt';
import { esc } from './format';
import { data } from './gameData';
import { cardRankLabel, cardStats } from './heroCardLabels';

export const arsenalSkillIds = ['pursuit', ...heroCardIds] as const;
const definition = (id: string) => data.heroPassives[id] ?? data.heroAbilities[id];
export const arsenalSkillName = (id: string) => tData(definition(id)!.name);

// The hero-stars projection repeats the account's card collection on every roster entry.
function accountCards(progress?: GalacticHeroProgress) {
  return Object.values(progress ?? {}).find(entry => entry.skillRanks !== undefined || entry.pursuitRank !== undefined);
}

function rankOf(id: string, cards: ReturnType<typeof accountCards>) {
  return id === 'pursuit' ? cards?.pursuitRank : isHeroCardId(id) ? cards?.skillRanks?.[id] : undefined;
}

export function ownedSkillCount(progress?: GalacticHeroProgress) {
  const cards = accountCards(progress);
  return cards?.skillRanks ? arsenalSkillIds.filter(id => rankOf(id, cards)).length : undefined;
}

export function skillTile(id: string, progress?: GalacticHeroProgress) {
  const cards = accountCards(progress);
  const rank = rankOf(id, cards) ?? (cards?.skillRanks ? 0 : undefined);
  const rarity = collectionRarity('skill', id);
  const meter = rank === undefined ? '' : cardProgress(rank, 4, cardRankLabel(rank) || '0');
  return `<button type="button" class="ar-tile ar-sc${rank === 0 ? ' miss' : ''}" data-ar-skill-info="${esc(id)}" style="--rar:${rarity.color}" aria-haspopup="dialog">
    <span class="ar-art">${collectionArt('skill', id)}</span>
    <span class="ar-nm">${esc(arsenalSkillName(id))}</span>${rarity.label}${meter}</button>`;
}

export function skillInfoHtml(id: string, progress?: GalacticHeroProgress) {
  const def = definition(id);
  if (!def) return '';
  const cards = accountCards(progress);
  const rank = rankOf(id, cards);
  const collectible = id === 'pursuit' || isHeroCardId(id);
  const label = cardRankLabel(rank);
  const state = label ? t('arsenal.skills.rank', { rank: label }) : cards?.skillRanks && collectible ? t('arsenal.skills.uncollected') : '';
  const innate = isInnateHeroCardId(id) ? t('arsenal.heroes.skills') : '';
  const lines = id === 'pursuit' ? pursuitLevels.map(level =>
    t('codex.row.speed') + ' +' + Math.round(level.speedBonus * 100) + '% · ' + t('fmt.hours', { n: level.hours }))
    : isHeroCardId(id) ? [1, 2, 3, 4].map(level => cardStats(id, level)) : [];
  const chance = collectible && cards?.skillRanks && heroCardDropChance(id, cards.skillRanks, cards.pursuitRank);
  const odds = chance ? t('hero.card.final-chance', { p: new Intl.NumberFormat(LOCALE, { style: 'percent', maximumFractionDigits: 6 }).format(chance) }) : '';
  const rarity = collectionRarity('skill', id);
  const next = rank ?? 0;
  const preview = (cards?.skillRanks || rank) && lines[next]
    ? `<p class="ar-skill-next"><b>${esc(t('arsenal.skills.next'))} → ${cardRankLabel(next + 1)}</b><br>${esc(lines[next]!)}</p>` : '';
  return `<header style="--rar:${rarity.color}">${collectionArt('skill', id)}<div><h3 id="ar-skill-title">${esc(arsenalSkillName(id))}</h3>
    ${rarity.label}<small>${esc([innate, state, rank === 4 ? t('build.state.max') : ''].filter(Boolean).join(' · '))}</small></div></header>
    ${preview}${collectible && rank !== 4 ? `<p>${esc(t('arsenal.skills.how'))}</p>` : ''}
    <p>${isHeroCardId(id) ? 'I · ' : ''}${esc(t(def.description ?? ''))}</p>${lines.length ? `<dl>${lines.map((line, i) =>
      `<div${i + 1 === rank ? ' class="current"' : ''}><dt>${cardRankLabel(i + 1)}</dt><dd>${esc(line)}</dd></div>`).join('')}</dl>` : ''}
    ${odds ? `<p>${esc(odds)}</p>` : ''}`;
}
