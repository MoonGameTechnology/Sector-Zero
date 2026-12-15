export type WheelKind = 'speedup' | 'resources';

export interface WheelTier {
  minutes: number;
  resourceUnits?: number;
  weight: number;
  quantity: number;
}

export type WheelCurrency = 'sovereigns' | 'warrants';
export interface WheelWalletPrize { currency: WheelCurrency; amount: number }
export const wheelCurrencies: readonly WheelCurrency[] = ['sovereigns', 'warrants'];
export const WHEEL_ODDS_BASE = 10_000;

export interface CardWheelView {
  price: number;
  universal?: boolean;
  currencyPrizes?: Array<{ amount: number; basisPoints: number }>;
  tiers: WheelTier[];
  resources: string[];
}

function durationId(minutes: number): string {
  return minutes < 60 ? minutes + 'm' : minutes / 60 + 'h';
}

export function wheelUniversalId(minutes: number): string {
  return 'card_resources_' + durationId(minutes);
}

export function wheelSpeedId(minutes: number): string {
  return 'card_speed_' + durationId(minutes);
}

export function wheelResourceId(resource: string, minutes: number): string {
  return 'card_' + resource + '_' + minutes + 'm';
}
