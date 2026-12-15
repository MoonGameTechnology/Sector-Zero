import { t } from '../../localization/runtime';
import type { Treaty, TreatySide } from '../../packages/shared-core/src/state/treaties';
import { isTradeTreaty } from '../../packages/shared-core/src/state/tradeIncome';
import type { GameState } from '../../packages/shared-core/src/index';
import { netIncome } from './economy';
import { curIc, esc, round1 } from './format';

const statusKey: Record<Treaty['status'], string> = {
  active: 'treaty.active',
  pending: 'treaty.pending',
  declined: 'treaty.declined',
  ended: 'treaty.ended',
  completed: 'treaty.completed',
  replaced: 'treaty.replaced',
  withdrawn: 'treaty.withdrawn',
};
export function treatyButton(op: string, label: string, id?: number): string {
  if (op === 'accept' || op === 'decline')
    return `<button type="button" class="${op === 'accept' ? 'dp-acc' : 'btn-x'}" data-treaty="${op}" data-id="${id}" title="${esc(label)}" aria-label="${esc(label)}">${op === 'accept' ? '✓' : '✕'}</button>`;
  return `<button type="button" data-treaty="${op}" ${id === undefined ? '' : `data-id="${id}"`}>${esc(label)}</button>`;
}
export function treatyTerms(
  side: TreatySide,
  place: (id: string) => string,
  rates?: Record<string, number>,
): string {
  const lines: string[] = [];
  if (side.territory) lines.push(place(side.territory));
  if (side.passage) {
    const area = side.passage.provinces?.map(place).join(', ') ?? t('treaty.all');
    lines.push(
      t('treaty.transit') + ' · ' + area,
      t(side.passage.landing ? 'treaty.landing' : 'treaty.no-landing'),
    );
  }
  if (side.payment)
    lines.push(`${side.payment.amount} ${t('hud.resource.' + side.payment.resource)}`);
  if (side.shares?.length)
    return side.shares
      .map(
        ({ resource, percent }) =>
          `<div class="tr-flow" aria-label="${esc(t('hud.resource.' + resource))}">${curIc(resource)} ${t('treaty.share', { p: percent })}
    ${rates?.[resource] !== undefined ? `<b>≈ ${round1(rates[resource]!)}${t('res.per.hour')}</b>` : ''}</div>`,
      )
      .join('');
  return lines.map((line) => `<div>${esc(line)}</div>`).join('') || '—';
}
export function treatyCard(
  row: Treaty,
  me: string,
  place: (id: string) => string,
  otherName: string,
  state: GameState,
  history = false,
): string {
  const mine = row.from === me;
  let outgoingRates = row.rates?.[mine ? 'give' : 'request'];
  if (!mine && row.status === 'pending' && row.request.shares?.length) {
    const domestic = netIncome(state, me);
    outgoingRates = Object.fromEntries(
      row.request.shares.map(({ resource, percent }) => [
        resource,
        (Math.max(0, domestic[resource] ?? 0) * percent) / 100,
      ]),
    );
  }
  const status =
    row.status === 'pending'
      ? mine
        ? t('diplo.menu.wait', { who: otherName })
        : t('diplo.menu.your-turn')
      : t(statusKey[row.status]);
  const btn = (op: string, key: string) => treatyButton(op, t(key), row.id);
  const controls =
    row.status === 'active'
      ? btn('end', 'treaty.end')
      : row.status !== 'pending'
        ? ''
        : mine
          ? btn('withdraw', 'treaty.withdraw')
          : (row.give.payment || row.request.payment ? '' : btn('accept', 'diplo.offer.accept')) +
            (history && !row.give.territory ? btn('counter', 'treaty.counter') : '') +
            btn('decline', 'diplo.offer.decline');
  return `<article class="tr-card"><header><strong>${t(row.give.territory ? 'treaty.transfer' : isTradeTreaty(row) ? 'treaty.trade' : row.give.payment || row.request.payment ? 'treaty.title' : 'treaty.passage')} №${row.id}</strong><small>${esc(status)}</small></header>
    <dl><dt>${t('treaty.receive')}</dt><dd>${treatyTerms(mine ? row.request : row.give, place, row.rates?.[mine ? 'request' : 'give'])}</dd>
    <dt>${t('treaty.give')}</dt><dd>${treatyTerms(mine ? row.give : row.request, place, outgoingRates)}</dd></dl>
    <footer>${controls}</footer></article>`;
}
