/**
 * Экран «Сезон» (макет владельца 2026-11-26, резолюция в `docs/economy-roadmap.md`): какой сезон
 * показать, в каком состоянии ячейка дорожки, чем нарисовать награду и что крупное впереди.
 * Награды выдаёт сервер сам при достижении уровня; экран только показывает.
 */
import type {
  MetaSeasonRewardView,
  MetaSeasonView,
} from '../packages/protocol/src/metaEconomyView';

/** Сезон экрана: выбранная дорожка, иначе начатая и идущая, иначе идущая, иначе первая. */
export function currentSeason(seasons: readonly MetaSeasonView[]): MetaSeasonView | undefined {
  return (
    seasons.find((s) => s.active) ??
    seasons.find((s) => s.started && !s.archived) ??
    seasons.find((s) => !s.archived) ??
    seasons[0]
  );
}

export type CellState = 'claimed' | 'ready' | 'locked' | 'future';

/** Ячейка дорожки: получена; уровень есть, но награда ждёт (выбор чертежа); закрыта
 *  пропуском; ещё впереди. */
export function cellState(
  season: Pick<MetaSeasonView, 'level' | 'premium'>,
  milestone: Pick<MetaSeasonView['milestones'][number], 'level' | 'freeClaimed' | 'premiumClaimed'>,
  track: 'free' | 'premium',
): CellState {
  if (track === 'free' ? milestone.freeClaimed : milestone.premiumClaimed) return 'claimed';
  if (track === 'premium' && !season.premium) return 'locked';
  return season.level >= milestone.level ? 'ready' : 'future';
}

export type RewardKind =
  | 'medal'
  | 'module'
  | 'choice'
  | 'cosmetic'
  | 'warrants'
  | 'card'
  | 'goal'
  | 'materials';

/** Чем нарисовать награду: главная её часть по ценности (медаль, модуль, выбор, косметика,
 *  ⌖, карточка, материалы цели, материалы) и число для подписи, если оно есть. */
export function rewardKind(
  grant: MetaSeasonRewardView,
  isCard: (materialId: string) => boolean,
): { kind: RewardKind; amount?: number; card?: string } {
  if (grant.medal) return { kind: 'medal', amount: grant.medal };
  if (grant.module) return { kind: 'module' };
  if (grant.choices?.length) return { kind: 'choice', amount: grant.choices.length };
  if (grant.cosmetic) return { kind: 'cosmetic' };
  if (grant.warrants) return { kind: 'warrants', amount: grant.warrants };
  const materials = Object.entries(grant.materials ?? {});
  const card = materials.find(([id]) => isCard(id));
  if (card) return { kind: 'card', amount: card[1], card: card[0] };
  if (grant.goalMaterials) return { kind: 'goal' };
  return { kind: 'materials', amount: materials.reduce((n, [, q]) => n + q, 0) };
}

/** Крупная ячейка: каждый 10-й уровень и медаль сезона. */
export const bigLevel = (
  milestone: Pick<MetaSeasonView['milestones'][number], 'level' | 'freeReward' | 'premiumReward'>,
): boolean =>
  milestone.level % 10 === 0 || !!milestone.freeReward?.medal || !!milestone.premiumReward?.medal;

/** Ближайшая крупная награда впереди (или текущая, если ещё не получена). */
export function nextBig(season: MetaSeasonView): MetaSeasonView['milestones'][number] | undefined {
  return season.milestones.find((m) => bigLevel(m) && m.level > season.level);
}

/** Сколько наград пропуска откроется сразу при покупке: уровни уже пройдены. */
export function premiumBacklog(season: MetaSeasonView): number {
  if (season.premium) return 0;
  return season.milestones.filter((m) => m.level <= season.level && !m.premiumClaimed).length;
}

/** Опыт до следующего уровня: сколько набрано и сколько нужно; на последнем уровне —
 *  прогресс к ящику снабжения, если он есть. */
export function levelProgress(season: MetaSeasonView): { got: number; need: number; crate: boolean } {
  if (season.level >= season.levels) {
    const o = season.overflow;
    return o ? { got: o.progress, need: o.xp, crate: true } : { got: 0, need: 0, crate: false };
  }
  return { got: season.xp % season.xpPerLevel, need: season.xpPerLevel, crate: false };
}

/** Дней до конца сезона, целыми, не меньше нуля. */
export function daysLeft(season: Pick<MetaSeasonView, 'endsAt'>, now: number): number {
  return Math.max(0, Math.ceil((season.endsAt - now) / (24 * 60 * 60 * 1000)));
}
