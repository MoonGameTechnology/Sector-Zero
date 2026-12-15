import { currencyHtml, currencyIcon, currencyName } from './currencyIcons';
import { t } from '../../localization/runtime';
import { wheelCurrencies, WHEEL_ODDS_BASE, type CardWheelView, type WheelKind, type WheelTier, type WheelWalletPrize, type WheelCurrency } from '../../packages/protocol/src/cardWheel';
import type { MetaMaterialView } from '../../packages/protocol/src/metaEconomyView';
import { curIc, esc, nfmt } from './format';
import { cardAmount, cardFace, cardRarity, cardResourceAmount, cardTime } from './inventoryCard';

import { shopWheelReel } from './shopWheelReel';
import { wheelMotionStyle, type WheelMotion } from './shopWheelMotion';


export function prizeSector(wheel: CardWheelView, hours?: number, currency?: WheelCurrency) {
  const size = wheel.tiers.length + (wheel.currencyPrizes?.length ? wheelCurrencies.length : 0);
  const index = currency ? wheel.tiers.length + wheelCurrencies.indexOf(currency)
    : wheel.tiers.findIndex(tier => tier.minutes === Math.round((hours ?? 0) * 60));
  return { index, size };
}

export function shopWheelHtml(
  wheel: CardWheelView,
  kind: WheelKind,
  balance: number,
  busy: boolean,
  prize?: MetaMaterialView,
  quantity = 1,
  motion?: WheelMotion,
  wallet?: WheelWalletPrize,
): string {
  const resourceMode = kind === 'resources';
  const tiers = wheel.tiers;
  const total = tiers.reduce((sum, tier) => sum + tier.weight, 0);
  const resource = prize?.card?.resource ?? wheel.resources[0]!;
  const commonUnits = tiers.every(tier => tier.resourceUnits !== undefined);
  const label = (tier: WheelTier, r: string) => resourceMode
    ? nfmt(tier.resourceUnits ?? cardResourceAmount(r, tier.minutes / 60))
    : cardTime(tier.minutes / 60);
  const { index, size } = prizeSector(wheel, prize?.card?.hours, wallet?.currency);
  const stop = Math.max(0, index) / size;
  const money = wheel.currencyPrizes ?? [];
  const cardProbability = 1 - money.reduce((sum, p) => sum + p.basisPoints, 0) * wheelCurrencies.length / WHEEL_ODDS_BASE;
  const phase = motion?.phase ?? (index >= 0 ? 'won' : 'idle');
  const locked = busy || phase === 'landing' || phase === 'spinning';
  const rim = wallet ? 'legendary' : cardRarity(prize?.card?.hours ?? 0);
  const style = motion ? wheelMotionStyle(motion) : `--stop:${stop}`;
  const options = (['speedup', 'resources'] as const)
    .map(
      (k) =>
        `<button class="btn-second" data-sh-kind="${k}" aria-pressed="${kind === k}" ${locked ? 'disabled' : ''}>${esc(t(k === 'speedup' ? 'shop.wheel.speedups' : 'shop.wheel.stock'))}</button>`,
    )
    .join('');
  const resourceHeader = wheel.resources
    .map(
      (r) =>
        `<th scope="col" aria-label="${esc(t('hud.resource.' + r))}" title="${esc(t('hud.resource.' + r))}">${curIc(r)}</th>`,
    )
    .join('');
  const odds = tiers
    .map(
      (tier) =>
        `<tr><th scope="row">${nfmt((100 * tier.weight * cardProbability) / total)}%</th><td>${tier.quantity}</td>` +
        (resourceMode && !commonUnits
          ? wheel.resources.map((r) => `<td>${label(tier, r)}</td>`).join('')
          : `<td>${esc(label(tier, resource))}</td>`) +
        '</tr>',
    )
    .join('');
  const currencyTable = money.length ? `<table><caption>${esc(t('shop.wheel.currencyOdds'))}</caption><thead><tr><th scope="col">%</th>${wheelCurrencies.map(c => `<th scope="col">${currencyIcon(c)} ${esc(currencyName(c))}</th>`).join('')}</tr></thead>
    <tbody>${money.map(p => `<tr><th scope="row">${nfmt(100 * p.basisPoints / WHEEL_ODDS_BASE)}%</th>${wheelCurrencies.map(() => `<td>${nfmt(p.amount)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '';
  const universal = prize?.card?.kind === 'resources' && !prize.card.resource;
  const result = phase === 'won' && wallet
    ? `<div class="wheel-result" role="status"><i class="wheel-currency ${wallet.currency}" aria-hidden="true">${currencyIcon(wallet.currency)}</i><b>${esc(currencyName(wallet.currency))} +${nfmt(wallet.amount)}</b></div>`
    : phase === 'won' && prize?.card
    ? `<div class="wheel-result" role="status">${cardFace(prize.card)}
    <div><b>${quantity} × ${esc(t(universal ? 'shop.wheel.universal' : resourceMode ? prize.nameKey : 'shop.wheel.speedups'))} · ${esc(cardAmount(prize.card))}</b><small>${esc(t('shop.wheel.saved'))}</small></div></div>`
    : '';
  return `<section class="shop-wheel" data-phase="${phase}" data-motion="${motion?.animated !== false}" style="${style};--prize:var(--rar-${rim})"><div class="wheel-kinds">${options}</div>
    ${shopWheelReel(wheel, kind, index, prize, wallet)}
    <button type="button" class="btn-main" data-sh-spin ${locked || balance < wheel.price ? 'disabled' : ''}>${locked ? esc(t('shop.pending')) : currencyHtml(t('shop.wheel.spin', { n: nfmt(wheel.price) }))}</button>
    ${balance < wheel.price ? `<small>${esc(t('shop.short'))} ${nfmt(wheel.price - balance)} ${currencyIcon('sovereigns')}</small>` : ''}
    ${result}<details><summary>${esc(t('shop.wheel.odds'))}</summary>${resourceMode ? `<p>${esc(t('shop.wheel.resources'))}</p>` : ''}
    <table><thead><tr><th scope="col">%</th><th scope="col" title="${esc(t('arsenal.cat.cards'))}" aria-label="${esc(t('arsenal.cat.cards'))}">×</th>${resourceMode && !commonUnits ? resourceHeader : `<th scope="col">${esc(t(resourceMode ? 'shop.wheel.stock' : 'shop.wheel.speedups'))}</th>`}</tr></thead><tbody>${odds}</tbody></table>${currencyTable}</details></section>`;
}
