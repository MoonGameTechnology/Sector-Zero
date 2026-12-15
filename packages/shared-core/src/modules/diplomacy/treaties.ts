import { hoursToMs } from '../../action/types';
import { transferableTerritory } from '../../state/territoryTransfer';
import type { ModuleSetupApi, HandlerContext, ActionHandler } from '../../kernel/module';
import { getStance, pairKey, offerKey, pairHas, offerInvolves } from '../../state/diplomacy';
import {
  embargoSchema,
  goodsBlocked,
  treatySchema,
  type TreatySide,
  type Treaty,
} from '../../state/treaties';
import {
  activeTradeTreaties,
  isTradeTreaty,
  remainingShare,
  type DomesticIncome,
} from '../../state/tradeIncome';
import { isTradable } from '../../data/marketGoods';
import { isForkSite } from '../../state/forkSite';
import { knownOwner } from '../../state/knownOwner';

function seats(h: HandlerContext, from: string, to: string): void {
  if (
    from === to ||
    h.state.players[from]?.status !== 'active' ||
    h.state.players[to]?.status !== 'active'
  )
    h.reject('E_FORBIDDEN');
}
function terms(
  h: HandlerContext,
  side: TreatySide,
  owner: string,
  viewer: string,
  disclosed?: readonly string[] | null,
): void {
  const provinces = side.passage?.provinces;
  if (
    provinces &&
    (new Set(provinces).size !== provinces.length ||
      provinces.some(
        (id) =>
          isForkSite(h.state.planets[id]) ||
          ((viewer === owner ? h.state.planets[id]?.owner : knownOwner(h.state, viewer, id)) !==
            owner &&
            !disclosed?.includes(id)),
      ))
  )
    h.reject('E_BAD_PAYLOAD');
  if (side.payment) h.reject('E_BAD_PAYLOAD');
  const shares = side.shares ?? [];
  if (
    new Set(shares.map((x) => x.resource)).size !== shares.length ||
    shares.some((x) => !isTradable(h.ctx.data, x.resource) || x.resource === 'credits')
  )
    h.reject('E_BAD_PAYLOAD');
}
function validateSupply(
  h: HandlerContext,
  row: Pick<Treaty, 'give' | 'request'>,
  from: string,
  to: string,
  accepted: boolean,
): void {
  if (!isTradeTreaty(row)) return;
  if (row.give.passage || row.request.passage) h.reject('E_BAD_PAYLOAD');
  const others = activeTradeTreaties(h.state).filter(
    (r) => pairKey(r.from, r.to) !== pairKey(from, to),
  );
  for (const [side, owner, partner] of [
    [row.give, from, to],
    [row.request, to, from],
  ] as const) {
    for (const { resource, percent } of side.shares ?? []) {
      if ((owner === from || accepted) && percent > remainingShare(others, owner, resource))
        h.reject('E_TRADE_SHARE');
      if (goodsBlocked(h.state, owner, partner, resource)) h.reject('E_EMBARGO');
    }
  }
}
function quote(
  h: HandlerContext,
  owner: string,
  side: TreatySide,
): Record<string, number> | undefined {
  if (!side.shares) return;
  const domestic = h.capability<DomesticIncome>('economy.domesticIncome')?.(h, owner);
  if (!domestic) return;
  return Object.fromEntries(
    side.shares.map((x) => [
      x.resource,
      (Math.max(0, domestic[x.resource] ?? 0) * x.percent) / 100,
    ]),
  );
}
function validateTransfer(h: HandlerContext, owner: string, id: string): void {
  if ((h.state.players[owner]?.territoryTransferReadyAt ?? 0) > h.ctx.now)
    h.reject('E_TERRITORY_TRANSFER_COOLDOWN');
  if (!transferableTerritory(h.ctx.data, h.state, owner, id))
    h.reject('E_TERRITORY_TRANSFER_BLOCKED');
}

export function closeTreaties(rows: Treaty[] = []): void {
  for (const row of rows) {
    if (row.status === 'active' || row.status === 'pending') row.status = 'ended';
  }
}
export function registerTreaties(api: ModuleSetupApi): void {
  api.on('planet.captured', (event, h) => {
    const { planetId } = event.payload as { planetId: string };
    for (const history of Object.values(h.state.treaties ?? {}))
      for (const row of history)
        if (row.status === 'pending' && row.give.territory === planetId) row.status = 'ended';
  });
  api.on('player.eliminated', (event, h) => {
    const { playerId } = event.payload as { playerId: string };
    for (const [key, rows] of Object.entries(h.state.treaties ?? {}))
      if (pairHas(key, playerId)) closeTreaties(rows);
    const rules = h.state.resourceEmbargoes;
    if (rules) {
      for (const key of Object.keys(rules)) if (offerInvolves(key, playerId)) delete rules[key];
      if (!Object.keys(rules).length) delete h.state.resourceEmbargoes;
    }
  });
  const treatyAction: ActionHandler = (action, h) => {
    const parsed = treatySchema.safeParse(action.payload);
    if (!parsed.success) return h.reject('E_BAD_PAYLOAD');
    const p = parsed.data;
    const from = action.playerId;
    const to = p.target;
    seats(h, from, to);
    if (getStance(h.state, from, to) === 'war') return h.reject('E_FORBIDDEN');
    const key = pairKey(from, to);
    const rows = h.state.treaties?.[key] ?? [];
    const transfer = action.type === 'diplomacy.transfer';
    if (transfer && (h.state.players[from]?.ai || h.state.players[to]?.ai ||
      h.state.players[from]?.npc || h.state.players[to]?.npc)) return h.reject('E_FORBIDDEN');
    if (p.op === 'offer') {
      const trade = isTradeTreaty(p);
      const old = rows.find(row => row.status === 'pending' &&
        !!row.give.territory === transfer && isTradeTreaty(row) === trade);
      if (old?.id !== p.replaces) return h.reject('E_NO_OFFER');
      if (transfer) {
        if (!p.give.territory || Object.keys(p.give).length !== 1 || Object.keys(p.request).length ||
          p.replaces !== undefined) return h.reject('E_BAD_PAYLOAD');
        validateTransfer(h, from, p.give.territory);
      } else if (p.give.territory || p.request.territory || !(p.give.passage || p.request.passage || trade)) {
        return h.reject('E_BAD_PAYLOAD');
      }
      terms(h, p.give, from, from);
      const disclosed = old?.from === to ? old.give.passage?.provinces : undefined;
      terms(h, p.request, to, from, disclosed);
      validateSupply(h, p, from, to, false);
      if (old) old.status = 'replaced';
      const id = (rows.at(-1)?.id ?? 0) + 1;
      // Retain the current agreement even after a long run of unsuccessful negotiations.
      if (rows.length >= 32) {
        const expired = rows.findIndex(row => row.status !== 'active' && row.status !== 'pending');
        if (expired < 0) return h.reject('E_FORBIDDEN');
        rows.splice(expired, 1);
      }
      const rates = quote(h, from, p.give);
      rows.push({
        id,
        from,
        to,
        at: h.ctx.now,
        give: p.give,
        request: p.request,
        ...(rates && { rates: { give: rates } }),
        status: 'pending',
      });
      (h.state.treaties ??= {})[key] = rows;
    } else {
      const row = rows.find((row) => row.id === p.id);
      if (!row || !!row.give.territory !== transfer || row.status !== (p.op === 'end' ? 'active' : 'pending'))
        return h.reject('E_NO_OFFER');
      if (p.op === 'end') row.status = 'ended';
      else if (p.op === 'withdraw' && row.from === from) row.status = 'withdrawn';
      else if (p.op === 'decline' && row.to === from) row.status = 'declined';
      else if (p.op === 'accept' && row.to === from && row.give.territory) {
        const planetId = row.give.territory;
        validateTransfer(h, row.from, planetId);
        row.status = 'completed';
        h.state.players[row.from]!.territoryTransferReadyAt = h.ctx.now + hoursToMs(h.ctx, 24);
        h.state.planets[planetId]!.owner = from;
        h.emit('planet.captured', { planetId, owner: from, from: row.from, via: 'transfer' });
      } else if (p.op === 'accept' && row.to === from) {
        terms(h, row.give, row.from, row.from);
        terms(h, row.request, row.to, row.to);
        validateSupply(h, row, row.from, row.to, true);
        const previous = rows.find(
          (r) => r.status === 'active' && isTradeTreaty(r) === isTradeTreaty(row),
        );
        if (previous) previous.status = 'replaced';
        if (isTradeTreaty(row))
          row.rates = {
            give: quote(h, row.from, row.give) ?? {},
            request: quote(h, row.to, row.request) ?? {},
          };
        row.status = 'active';
      } else return h.reject('E_FORBIDDEN');
    }
    h.emit('diplomacy.treaty.changed', { from, to, op: p.op });
  };
  api.onAction('diplomacy.treaty', treatyAction);
  api.onAction('diplomacy.transfer', treatyAction);
  api.onAction('diplomacy.embargo', (action, h) => {
    const parsed = embargoSchema.safeParse(action.payload);
    if (!parsed.success) return h.reject('E_BAD_PAYLOAD');
    const { target, changes } = parsed.data;
    const from = action.playerId;
    seats(h, from, target);
    if (
      changes.some((c) => !isTradable(h.ctx.data, c.resource)) ||
      new Set(changes.map((c) => c.resource)).size !== changes.length
    )
      return h.reject('E_BAD_PAYLOAD');
    const key = offerKey(from, target);
    const all = h.state.resourceEmbargoes ?? {};
    const rules = all[key] ?? {};
    for (const { resource, mode } of changes) {
      if (mode === 'off') delete rules[resource];
      else rules[resource] = mode;
    }
    if (Object.keys(rules).length) all[key] = rules;
    else delete all[key];
    if (Object.keys(all).length) h.state.resourceEmbargoes = all;
    else delete h.state.resourceEmbargoes;
    h.emit('diplomacy.embargo.changed', { from, to: target });
  });
}
