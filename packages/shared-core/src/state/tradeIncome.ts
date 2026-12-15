import type { HandlerContext } from '../kernel/module';
import type { GameState } from './gameState';
import type { Treaty, TreatySide } from './treaties';
import { goodsBlocked } from './treaties';

export type DomesticIncome = (h: HandlerContext, owner: string) => Record<string, number>;

export const isTradeTreaty = (row: Pick<Treaty, 'give' | 'request'>): boolean =>
  !!(row.give.shares?.length || row.request.shares?.length);

export function activeTradeTreaties(state: GameState): Treaty[] {
  return Object.keys(state.treaties ?? {})
    .sort()
    .flatMap((key) =>
      state.treaties![key]!.filter((row) => row.status === 'active' && isTradeTreaty(row)),
    );
}

export function remainingShare(rows: readonly Treaty[], owner: string, resource: string): number {
  let total = 100;
  for (const row of rows) {
    const side = row.from === owner ? row.give : row.to === owner ? row.request : undefined;
    total -= side?.shares?.find((s) => s.resource === resource)?.percent ?? 0;
  }
  return total;
}

/** All legs read the same domestic net before any money or goods change hands. */
export function tradeTransfers(
  state: GameState,
  rows: readonly Treaty[],
  net: (owner: string, resource: string) => number,
  apply: (
    row: Treaty,
    leg: 'give' | 'request',
    from: string,
    to: string,
    resource: string,
    amount: number,
  ) => void,
): void {
  for (const row of rows) {
    for (const leg of ['give', 'request'] as const) {
      const from = leg === 'give' ? row.from : row.to;
      const to = leg === 'give' ? row.to : row.from;
      const side: TreatySide = row[leg];
      for (const { resource, percent } of side.shares ?? []) {
        const amount = goodsBlocked(state, from, to, resource)
          ? 0
          : Math.max(0, net(from, resource)) * (percent / 100);
        apply(row, leg, from, to, resource, amount);
      }
    }
  }
}

export function addTradeRates(
  state: GameState,
  owner: string,
  rates: Record<string, number>,
): Record<string, number> {
  for (const row of activeTradeTreaties(state)) {
    if (row.from !== owner && row.to !== owner) continue;
    for (const leg of ['give', 'request'] as const) {
      const from = leg === 'give' ? row.from : row.to,
        to = from === row.from ? row.to : row.from;
      for (const [resource, rate] of Object.entries(row.rates?.[leg] ?? {})) {
        if (!goodsBlocked(state, from, to, resource))
          rates[resource] = (rates[resource] ?? 0) + (owner === from ? -rate : rate);
      }
    }
  }
  return rates;
}
