/** Множители цен партии (`MatchMap.pricing`, `util/pricing.ts`). */
export interface MatchPricing {
  /** Множитель цены по ресурсу: строка каталога × множитель. Нет ресурса ⇒ ×1. */
  cost?: Record<string, number>;
  /** Additional resource multipliers for buildable ship hulls only. Applied before
   *  rounding, together with `cost`; no entry means the original match price. */
  shipCost?: Record<string, number>;
  /** Multiplier on each rounded resource price of a ground unit, including shuttle payloads. */
  groundUnitCost?: number;
  /** Множитель сроков постройки и исследования. Нет ⇒ ×1. */
  hours?: number;
  /** Construction and upgrade price multiplier for new matches. */
  buildingCost?: number;
  /** Research price multiplier on top of `cost` (TT-5.1): research pays off only if it costs
   *  less than the army it competes with. No field means ×1. */
  researchCost?: number;
  /** Additional construction/upgrade/repair multiplier, pinned at match creation. */
  buildingHours?: number;
  /** Additional unit production/mobilization multiplier. No field means ×1. */
  unitHours?: number;
  /** Множитель стартового запаса места по ресурсу. Нет ресурса ⇒ ×1. */
  start?: Record<string, number>;
}
