import { currencyArt } from './currencyIcons';
import { wheelCurrencies, type CardWheelView, type WheelKind, type WheelWalletPrize } from '../../packages/protocol/src/cardWheel';
import type { MetaMaterialView } from '../../packages/protocol/src/metaEconomyView';
import { cardAmount, cardRarity, cardSpriteIndex, inventoryArt } from './inventoryCard';
import { esc, nfmt } from './format';

export function shopWheelReel(wheel: CardWheelView, kind: WheelKind, index: number,
  prize?: MetaMaterialView, wallet?: WheelWalletPrize): string {
  const cells = wheel.tiers.map((tier, i) => {
    const card = i === index && prize?.card ? prize.card : {
      kind, hours: tier.minutes / 60, resource: kind === 'resources' ? wheel.resources[i % wheel.resources.length] : undefined, units: tier.resourceUnits,
    };
    const amount = cardAmount(card);
    return `<span class="reel-slot"><span class="ar-face" data-rarity="${cardRarity(card.hours)}"><i style="background-position:${cardSpriteIndex(card) * 100 / 6}% center"></i><b>${esc(amount)}</b></span></span>`;
  });
  if (wheel.currencyPrizes?.length) for (const currency of wheelCurrencies) {
    const amount = wallet?.currency === currency ? wallet.amount : wheel.currencyPrizes[0]!.amount;
    cells.push(`<span class="reel-slot"><span class="ar-face" data-rarity="legendary"><img src="${esc(currencyArt[currency])}" alt=""><b>${nfmt(amount)}</b></span></span>`);
  }
  // One deck before the pointer and enough copies for the braking distance and both visible edges.
  return `<div class="wheel-frame" aria-hidden="true" style="--size:${cells.length};--reel-art:url('${esc(inventoryArt)}')"><div class="reel-track">${cells.join('').repeat(7)}</div><i class="reel-cursor"></i><i class="reel-pulse"></i></div>`;
}
