import { t } from '../../localization/runtime';
import type { GameState } from '../../packages/shared-core/src/index';
import { curIc, esc, gameDay, clockHM } from './format';
import { seatNick } from './seatNicks';
import { houseDisplayName } from './setupSeats';

export function resourceFilters(
  goods: readonly string[],
  selected: string,
  attr: 'data-mhistorygood' | 'data-mtab',
  all = false,
): string {
  const button = (key: string, label: string, icon: string) =>
    `<button type="button" class="mk-tab${key === selected ? ' on' : ''}" ${attr}="${esc(key)}" aria-pressed="${key === selected}" aria-label="${esc(label)}" title="${esc(label)}">${icon}</button>`;
  return (
    '<div class="mk-tabs res-filters">' +
    (all ? button('', t('news.filter.all'), esc(t('news.filter.all'))) : '') +
    goods.map((key) => button(key, t('hud.resource.' + key), curIc(key))).join('') +
    '</div>'
  );
}

export function historyHtml(state: GameState, me: string, good: string, limit: number): string {
  const rows = (state.marketHistory ?? []).filter(
    (r) => (r.buyer === me || r.seller === me) && (!good || r.resource === good),
  );
  if (!rows.length) return `<p class="mk-empty">${t('market.history.empty')}</p>`;
  let day = -1;
  const money = (n: number) => `${Number(n.toFixed(2))} ${curIc('credits')}`;
  return (
    rows
      .slice(-limit)
      .reverse()
      .map((r, index) => {
        const next = gameDay(r.at),
          group = next !== day ? `<h3>${t('hud.day', { d: next })}</h3>` : '';
        day = next;
        const sale = r.seller === me,
          peer = sale ? r.buyer : r.seller;
        const total = r.price * r.amount,
          paid = sale ? total - r.fee : total;
        return `${group}<details class="mk-fill" data-fill="${rows.length - 1 - index}"><summary><time>${clockHM(r.at)}</time><span><b>${t(sale ? 'market.side.sell' : 'market.side.buy')}</b><small>${esc(seatNick(peer) ?? houseDisplayName(state.players[peer]?.name ?? peer))}</small></span><span>${curIc(r.resource)} ${Number(r.amount)}<small>${sale ? '+' : '−'}${money(paid)}</small></span></summary>
    <dl><dt>${t('market.history.unit')}</dt><dd>${money(r.price)}</dd><dt>${t('market.history.total')}</dt><dd>${money(total)}</dd>
    ${sale ? `<dt>${t('market.history.fee', { p: Number(((100 * r.fee) / total).toFixed(2)) })}</dt><dd>−${money(r.fee)}</dd>` : ''}
    <dt>${t(sale ? 'market.history.received' : 'market.history.paid')}</dt><dd>${money(paid)}</dd></dl></details>`;
      })
      .join('') +
    (rows.length > limit ? `<button data-older-fills>${t('market.history.more')}</button>` : '')
  );
}
