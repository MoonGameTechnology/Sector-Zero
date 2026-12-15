import { sequentialUnitOrders } from './matchRulesCatalog';
import { MAX_WAITING_ORDERS, unitOrderRoom } from '../../packages/shared-core/src/state/construction';
import { productionRequirements } from '../../decisions/productionRequirements';
import { matchUnitHours, type GameState } from '../../packages/shared-core/src/index';
import { t } from '../../localization/runtime';
import { data } from './gameData';
import { completedUnitSpend } from './economy';
import { cost, displayUnit, esc, fmtDur } from './format';
import { catalogPortraitHtml } from './shipArt';
import { productionInfoButton, productionRequirementsHtml } from './productionRequirementsView';

/** Older network matches keep the batch price and duration of their pinned engine. */
export function unitOrderQuote(state: GameState, world: string, unit: string, count: number) {
  if (!sequentialUnitOrders()) return { max: 20, periods: 1, payNow: count };
  const max = unitOrderRoom(state, world, unit, data);
  return { max, periods: count, payNow: max > MAX_WAITING_ORDERS ? 1 : 0 };
}

export function productionCatalogHeading(section?: string): string {
  const labels: Record<string, string> = {
    ships: 'production.catalog.ships', support: 'yard.tab.support',
    infantry: 'production.catalog.infantry', vehicles: 'production.catalog.vehicles',
  };
  const ground = section === 'infantry' || section === 'vehicles';
  const title = section === 'squads' || section === 'missiles'
    ? ''
    : `<h2>${t(labels[section ?? 'ships'] ?? 'production.catalog.ships')}</h2>`;
  return `<header class="pw-catalog-heading">${title}${ground ? '' : `<button class="cn-tplbtn" data-cntpl>${t('production.templates')}</button>`}</header>`;
}

/** Catalog cards use real match prices and the shared structural requirement readers. */
export function productionCatalogTile(state: GameState, me: string, world: string, id: string, selected: string, selectedCount = 1): string {
  const unit = data.units[id]!;
  const ground = unit.domain === 'ground';
  const art = catalogPortraitHtml('u', id, data);
  const title = `<b>${esc(displayUnit(id))}</b>`;
  const missile = !!unit.warhead;
  const count = missile && selected === id ? selectedCount : 1;
  const price = completedUnitSpend(state, { unit: id, count, modules: [] });
  const resources = state.players[me]?.resources ?? {};
  const needs = productionRequirements(state, me, world, data, 'unit', id);
  const arsenal = state.players[me]?.arsenal;
  const order = unitOrderQuote(state, world, id, count);
  const blocked = !!needs.technology || !!needs.facilityCode ||
    (!ground && arsenal !== undefined && !arsenal.hulls.includes(id)) ||
    (missile && count > order.max) || Object.entries(price).some(([key, n]) => n * order.payNow / count > (resources[key] ?? 0));
  const quantity = missile
    ? `<div class="cn-step pw-missile-count" role="group" aria-label="${t('production.quantity')}"><button data-missile-step="-" data-missile-count="${esc(id)}"${count <= 1 ? ' disabled' : ''}>−</button><span>${count}</span><button data-missile-step="+" data-missile-count="${esc(id)}"${count >= order.max ? ' disabled' : ''}>+</button></div>`
    : '';
  const action = `<button class="cn-hbtn${id === selected ? ' on' : ''}" ${missile ? 'data-missile-order' : 'data-cnhull'}="${esc(id)}"${blocked ? ' disabled' : ''}>${t(missile ? 'hud.build' : ground ? 'production.hire' : 'production.equip')}</button>`;
  const requirements = productionRequirementsHtml(state, me, world, 'unit', id, false, count);
  const quote = `<div class="pw-catalog-quote">${cost(price)}<small>${fmtDur(order.periods * matchUnitHours(state, unit.buildTimeHours))}</small></div>`;
  // Ships and ground units share one card: the requirement block sits over the portrait, so a
  // locked unit says what it needs where the eye already is (the shipyard layout, everywhere).
  const name = ground ? `<b>${esc(displayUnit(id))}<small>${t('production.stat.hp')} ${unit.stats.hp}</small></b>` : title;
  return `<article class="pw-hull-tile pw-catalog-tile"><div class="pw-catalog-visual">${art}${requirements}</div>${name}<div>${quote}${quantity}</div><div class="pw-catalog-actions">${action}${productionInfoButton('unit', id)}</div></article>`;
}
