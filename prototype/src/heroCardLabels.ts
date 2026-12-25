import { t, tData, LOCALE } from '../../localization/runtime';
import { heroCardValues, isHeroCardId, isInnatePassiveCardId, passiveCardValues, vanguardEscort, type HeroCardId, type HeroCardRanks } from '../../packages/shared-core/src/util/heroCardSkills';
import { data } from './gameData';

const numerals = ['I', 'II', 'III', 'IV'] as const;

export function cardRankLabel(rank: number | undefined): string {
  return numerals[(rank ?? 0) - 1] ?? '';
}

export function cardName(id: HeroCardId): string {
  return tData((isInnatePassiveCardId(id) ? data.heroPassives[id]! : data.heroAbilities[id]!).name);
}

export function escortText(id: HeroCardId): string {
  return id === 'vanguard_impulse' ? t('hero.card.escort', {
    bonus: Math.round(vanguardEscort.bonus * 100), radius: vanguardEscort.radius,
  }) : '';
}

export function cardRewardLabel(card: { id: HeroCardId; rank: number }): string | undefined {
  const grade = cardRankLabel(card.rank);
  if (!isHeroCardId(card.id) || !grade) return undefined;
  const effect = card.rank === 4 && escortText(card.id);
  return cardName(card.id) + ' · ' + (effect || grade);
}

const statLabel: Record<HeroCardId, string> = {
  rally: 'production.stat.attack', bulwark: 'dossier.stat.def.name', corridor: 'codex.row.speed',
  scan: 'auction.duration', decoy_signal: 'auction.duration', recall: 'codex.row.cooldown',
  annihilate: 'codex.row.range', warp_jump: 'codex.row.range',
  rally_beacon: 'production.stat.attack', vanguard_impulse: 'codex.row.speed', field_lab: 'loadout.stat.salvage',
};

/** Identical rank values to the cast, including half-hours and catalogue base range. */
export function cardStatSteps(id: HeroCardId): string[] {
  const passive = isInnatePassiveCardId(id);
  const values = passive ? passiveCardValues(id, data.heroPassives[id]!) : heroCardValues(id, data.heroAbilities[id]!);
  return values.map(value => {
    let text = value.toLocaleString(LOCALE);
    if (id === 'field_lab') text = '+' + t('battle.win.point-value', { n: Math.round(value * 100) });
    else if (passive || id === 'rally' || id === 'bulwark' || id === 'corridor') text = '+' + Math.round(value * 100) + '%';
    if (id === 'scan' || id === 'decoy_signal' || id === 'recall') text = t('fmt.hours', { n: text });
    return text;
  });
}

export function cardStats(id: HeroCardId, rank?: number): string {
  const steps = cardStatSteps(id);
  const stats = t(statLabel[id]) + ' · ' + (rank === undefined
    ? steps.map((text, i) => numerals[i] + ' ' + text).join(' / ') : steps[rank - 1]);
  const escort = (rank === undefined || rank === 4) && escortText(id);
  return escort ? stats + '. ' + escort : stats;
}

export function activeCardRank(id: string, ranks?: HeroCardRanks): number | undefined {
  return isHeroCardId(id) && cardRankLabel(ranks?.[id]) ? ranks?.[id] : undefined;
}

/** Catalogue descriptions quote rank I. Keep those numbers labelled beside a ranked cast. */
export function cardDescription(id: string, description: string, ranks?: HeroCardRanks): string {
  const rank = activeCardRank(id, ranks);
  return rank && rank > 1 && isHeroCardId(id)
    ? `I · ${description} ${cardRankLabel(rank)} · ${cardStats(id, rank)}`
    : description;
}
