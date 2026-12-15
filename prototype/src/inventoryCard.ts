import type { Rarity } from '../../packages/shared-core/src/data/schemas';
import { resourceForHours } from '../../packages/shared-core/src/util/timeValue';
import type { MetaMaterialView } from '../../packages/protocol/src/metaEconomyView';
import { t } from '../../localization/runtime';
import inventoryArt from '../art/cards/inventory.webp';
import { data } from './gameData';
import { esc, nfmt } from './format';

type Card = NonNullable<MetaMaterialView['card']>;
export { inventoryArt };
const spriteNames = ['metal', 'credits', 'food', 'energy', 'microelectronics', 'supply', 'speedup'];

/** Visual tiers follow the card's reference hours, also for legacy cards. */
export function cardRarity(hours: number): Rarity {
  if (hours >= 12) return 'legendary';
  if (hours >= 6) return 'mythic';
  if (hours >= 1) return 'unique';
  return 'simple';
}

export function cardTime(hours: number): string {
  return hours >= 1
    ? t('arsenal.card.hours', { n: nfmt(hours) })
    : t('arsenal.card.minutes', { n: Math.round(hours * 60) });
}

export const cardResourceAmount = (resource: string, hours: number): number =>
  Math.floor(resourceForHours(resource, hours, data.timeValue));

export function cardAmount(card: Card): string {
  if (card.kind === 'resources' && card.units !== undefined) return nfmt(card.units);
  return card.resource ? nfmt(cardResourceAmount(card.resource, card.hours)) : cardTime(card.hours);
}

export function cardSpriteIndex(card: Card): number {
  const subject = card.kind === 'speedup' ? 'speedup' : (card.resource ?? 'supply');
  const index = spriteNames.indexOf(subject);
  return index < 0 ? spriteNames.indexOf('supply') : index;
}

export function cardFace(card: Card, big = false, amount = cardAmount(card)): string {
  const rarity = cardRarity(card.hours);
  return `<span class="ar-face ${card.kind}${big ? ' big' : ''}" data-rarity="${rarity}" title="${esc(t('rarity.' + rarity))}"><span class="ar-card-picture" aria-hidden="true"><img src="${esc(inventoryArt)}" alt="" style="left:-${100 * cardSpriteIndex(card)}%"></span><b>${esc(amount)}</b></span>`;
}

export function cardTile(card: Card, count: number, amount = cardAmount(card)): string {
  return cardFace(card, false, amount) + `<span class="match-card-count">×${nfmt(count)}</span>`;
}
