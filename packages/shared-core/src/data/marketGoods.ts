import type { GameData } from './schemas';

/** Catalogs predating the market whitelist allow all declared resources. */
export function marketGoods(data: GameData): string[] {
  return data.market.goods.length ? data.market.goods : data.resources;
}
export function isTradable(data: GameData, resource: string): boolean {
  return marketGoods(data).includes(resource);
}
