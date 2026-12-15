import type { GameState } from '../../packages/shared-core/src';
import { fixedResourceCards } from './matchRulesCatalog';
import { resourceCards, type CardStock } from '../../decisions/speedupOffer';
import { t } from '../../localization/runtime';
import { cardTile } from './inventoryCard';
import { esc } from './format';
import { ctx } from './protoKernel';
import { cardStock, cardsAvailable, requestCard } from './speedupClient';
import { serverMatchId } from './netSession';
import { stockCardName } from './stockCardName';

type ResourcePrize = CardStock & { amount: number };

export function resourceTiles(cards: readonly ResourcePrize[]): string {
  return `<div class="match-card-grid">${cards.map(card => {
    const name = stockCardName(card.id, card.hours, card.resource);
    const label = t('rescard.card.button', { n: card.amount, card: name, count: card.count });
    return `<button type="button" class="match-card-tile" data-rc-card="${esc(card.id)}" aria-label="${esc(label)}" title="${esc(label)}">${cardTile(card, card.count, '+' + card.amount)}${card.resource ? '' : '<small>' + esc(name) + '</small>'}</button>`;
  }).join('')}</div>`;
}

export function matchResourceChoices(state: GameState, me: string, resource: string) {
  return resourceCards(state, me, resource, ctx(state.time, state), cardStock(), fixedResourceCards());
}

export function shortageOffers(state: GameState, me: string, price: Record<string, number>, payNow = 1): string {
  if (!cardStock().length || !cardsAvailable() || state.match.goldActions === false) return '';
  const have = state.players[me]?.resources ?? {};
  return Object.entries(price).map(([resource, cost]) => {
    const required = cost * payNow;
    const missing = Math.ceil(required - (have[resource] ?? 0));
    if (missing <= 0 || !matchResourceChoices(state, me, resource).length) return '';
    const label = t('rescard.shortage', { resource: t('hud.resource.' + resource), n: missing });
    return `<button type="button" class="match-card-shortage btn-second" data-rc-short="${esc(resource)}" data-required="${required}">${esc(label)}</button>`;
  }).join('');
}

export function installCardShortages(state: () => GameState, player: () => string): void {
  document.addEventListener('click', event => {
    const button = (event.target as Element).closest?.<HTMLButtonElement>('[data-rc-short]');
    if (!button) return;
    event.stopPropagation();
    const resource = button.dataset.rcShort!;
    const required = Number(button.dataset.required);
    const match = serverMatchId();
    const me = player();
    const available = () => {
      const current = state();
      const missing = required - (current.players[me]?.resources[resource] ?? 0);
      return match && match === serverMatchId() && me === player() && missing > 0
        ? matchResourceChoices(current, me, resource) : [];
    };
    const cards = available();
    if (!cards.length) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'pw-template-editor';
    dialog.setAttribute('aria-labelledby', 'shortage-card-heading');
    dialog.innerHTML = `<header><b id="shortage-card-heading">${esc(button.textContent ?? '')}</b><button type="button" class="btn-x" aria-label="${esc(t('rescard.close'))}">✕</button></header>${resourceTiles(cards)}`;
    dialog.addEventListener('click', e => {
      const target = e.target as HTMLElement;
      const id = target.closest<HTMLElement>('[data-rc-card]')?.dataset.rcCard;
      if (!id && target !== dialog && !target.closest('.btn-x')) return;
      const card = id && available().find(c => c.id === id);
      dialog.close();
      if (card) requestCard(card.id, { resource }, card.hours);
    });
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
  }, true);
}
