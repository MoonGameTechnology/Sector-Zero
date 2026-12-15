import type { GameState } from './gameState';

/** One execution at its actual price and fee. Separate fills of a partial order stay separate. */
export interface MarketFill {
  at: number;
  seller: string;
  buyer: string;
  resource: string;
  amount: number;
  price: number;
  fee: number;
}

export function projectMarketHistory(view: GameState, viewer: string): void {
  if (!view.marketHistory) return;
  view.marketHistory = view.marketHistory.filter(
    (fill) => fill.buyer === viewer || fill.seller === viewer,
  );
  if (!view.marketHistory.length) delete view.marketHistory;
}
