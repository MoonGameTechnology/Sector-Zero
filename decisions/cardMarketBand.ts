/**
 * Коридор цены карточки на аукционе глазами клиента (TEC-9, продажа карточек — заказ владельца
 * 2026-11-26). Сервер (`packages/server/src/cardMarket.ts`) отбивает лот вне коридора кодом
 * `E_PRICE_BAND`; клиент считает тот же коридор заранее, чтобы форма предлагала цену внутри него
 * и называла границы до отправки. Формула одна: номинал = часы × ⌖ за эталонный час ×
 * количество, коридор — 50–150% номинала, минимум 1 ⌖. Совпадение с серверной функцией держит
 * тест рядом.
 */

export const CARD_BAND_FLOOR = 0.5;
export const CARD_BAND_CEILING = 1.5;

/** Номинал `quantity` карточек на `hours` часов в ⌖. */
export function cardFaceValue(hours: number, quantity: number, warrantsPerHour: number): number {
  return hours * warrantsPerHour * quantity;
}

/** Допустимая ОБЩАЯ цена лота из `quantity` карточек. */
export function cardMarketBand(
  hours: number,
  quantity: number,
  warrantsPerHour: number,
): { min: number; max: number } {
  const face = cardFaceValue(hours, quantity, warrantsPerHour);
  const min = Math.max(1, Math.ceil(face * CARD_BAND_FLOOR - 1e-9));
  return { min, max: Math.max(min, Math.floor(face * CARD_BAND_CEILING + 1e-9)) };
}

/** Цена, которую форма ставит по умолчанию: номинал, вниз до целого, но не ниже коридора. */
export function cardDefaultPrice(hours: number, quantity: number, warrantsPerHour: number): number {
  const band = cardMarketBand(hours, quantity, warrantsPerHour);
  return Math.min(band.max, Math.max(band.min, Math.floor(cardFaceValue(hours, quantity, warrantsPerHour))));
}
