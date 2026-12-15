/**
 * АКТ «ТОРГОВЫЙ ПУТЬ» (ONB-24) — цепочка рынка партии: нехватка → продажа излишка → покупка
 * → стройка.
 *
 * Верфи нужен металл на четыре фрегата, а на складе его мало; зато энергии с избытком.
 * Рынок партии — книга заявок (`modules/market.ts`): гильдия покупает энергию и продаёт
 * металл. Продажа приносит кредиты за вычетом комиссии 15% (она сгорает), на выручку
 * покупается металл, металл идёт в фрегаты. Контраст — эмбарго: держава Вега, с которой
 * война, продаёт металл дешевле, но закрыла его продажу вам (`resourceEmbargoes`), и
 * её лот на рынке погашен.
 *
 * Здесь только решения — ни DOM, ни текста.
 */
import {
  MARKET_COMMISSION,
  matchUnitCost,
  offerKey,
  type GameData,
  type GameState,
  type MarketOrder,
} from '../packages/shared-core/src/index';

export const TRADE_MAP = 'training-trade';
/** Торговая гильдия — вторая сторона книги заявок (как у полной операции). */
export const TRADE_GUILD = 'npc-guild';
export const TRADE_GUILD_NAME = 'Trade Guild';
/** Держава Вега: война и эмбарго на продажу вам металла. */
export const TRADE_RIVAL = 'vega';
/** Сколько фрегатов заказать — цель акта. */
export const TRADE_FRIGATES = 4;
/** Стартовая казна: металла мало, кредитов мало, энергии с избытком. */
export const TRADE_START = {
  credits: 150,
  metal: 100,
  energy: 600,
  food: 200,
  microelectronics: 150,
};
/** Лоты акта. Гильдия покупает энергию (продажа игрока) и продаёт металл (покупка игрока);
 *  Вега продаёт металл дешевле, но под эмбарго. */
export const TRADE_LOTS = {
  energyBid: {
    id: 'market:academy-energy',
    owner: TRADE_GUILD,
    side: 'buy',
    resource: 'energy',
    amount: 400,
    price: 3,
  },
  metalAsk: {
    id: 'market:academy-metal',
    owner: TRADE_GUILD,
    side: 'sell',
    resource: 'metal',
    amount: 150,
    price: 6,
  },
  rivalAsk: {
    id: 'market:academy-vega',
    owner: TRADE_RIVAL,
    side: 'sell',
    resource: 'metal',
    amount: 200,
    price: 5,
  },
} as const satisfies Record<string, MarketOrder>;

/** Лоты и эмбарго акта поверх построенного мира: книга заявок и договор Веги. Pure. */
export function tradeScenario(s: GameState, me: string): GameState {
  const next = structuredClone(s);
  next.players[TRADE_GUILD] = {
    id: TRADE_GUILD,
    name: TRADE_GUILD_NAME,
    faction: 'violet',
    status: 'defeated',
    npc: 'neutral',
    // Empty: the goods and credits of the lots are held by the lots themselves (escrow).
    resources: { credits: 0, metal: 0, food: 0, energy: 0, microelectronics: 0 },
  } as GameState['players'][string];
  next.market = [...(next.market ?? []), ...Object.values(TRADE_LOTS).map((l) => ({ ...l }))];
  next.marketSeq = (next.marketSeq ?? 0) + Object.keys(TRADE_LOTS).length;
  next.resourceEmbargoes = {
    ...next.resourceEmbargoes,
    [offerKey(TRADE_RIVAL, me)]: { metal: 'sell' },
  };
  return next;
}

const onBook = (s: GameState, id: string): boolean => (s.market ?? []).some((o) => o.id === id);

/** Энергия продана гильдии. */
export const energySold = (s: GameState): boolean => !onBook(s, TRADE_LOTS.energyBid.id);
/** Металл гильдии куплен. */
export const metalBought = (s: GameState): boolean => !onBook(s, TRADE_LOTS.metalAsk.id);

/** Сколько металла нужно на цель и сколько стоит фрегат в этой партии. */
export function frigateMetal(s: GameState, data: GameData): number {
  return matchUnitCost(s, data.units.frigate)?.metal ?? 0;
}

/** Числа «было → стало» для подсказок: нехватка, выручка и комиссия, цена покупки. */
export function tradeNumbers(s: GameState, me: string, data: GameData) {
  const res = s.players[me]?.resources ?? {};
  const need = frigateMetal(s, data) * TRADE_FRIGATES;
  const bid = TRADE_LOTS.energyBid;
  const gross = bid.amount * bid.price;
  const net = Math.floor(gross * (1 - MARKET_COMMISSION));
  const ask = TRADE_LOTS.metalAsk;
  const rival = TRADE_LOTS.rivalAsk;
  return {
    need,
    metal: Math.floor(res.metal ?? 0),
    short: Math.max(0, need - Math.floor(res.metal ?? 0)),
    credits: Math.floor(res.credits ?? 0),
    energy: bid.amount,
    gross,
    net,
    burn: gross - net,
    buy: ask.amount,
    price: ask.price,
    cost: ask.amount * ask.price,
    rival: rival.price,
    rivalAmount: rival.amount,
  };
}

/** Свои построенные фрегаты во всех флотах. */
export function frigatesOwned(s: GameState, me: string): number {
  let n = 0;
  for (const f of Object.values(s.fleets))
    if (f.owner === me) for (const u of f.units) if (u.unit === 'frigate') n += u.count;
  return n;
}

/** Акт пройден: у игрока четыре фрегата. */
export const tradeWon = (s: GameState, me: string): boolean =>
  frigatesOwned(s, me) >= TRADE_FRIGATES;
