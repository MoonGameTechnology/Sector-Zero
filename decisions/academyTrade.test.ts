import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { composeGameDataBundle } from '../packages/shared-core/src/data/loadGameData';
import { parseGameData, type GameData, type GameState } from '../packages/shared-core/src/index';
import { goodsBlocked } from '../packages/shared-core/src/state/treaties';
import {
  TRADE_FRIGATES,
  TRADE_GUILD,
  TRADE_LOTS,
  TRADE_RIVAL,
  TRADE_START,
  energySold,
  frigatesOwned,
  metalBought,
  tradeNumbers,
  tradeScenario,
  tradeWon,
} from './academyTrade';

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const data: GameData = parseGameData(
  composeGameDataBundle((name) => JSON.parse(readFileSync(path.join(dataDir, name), 'utf8'))),
);

const world = (): GameState =>
  ({
    time: 0,
    players: { me: { id: 'me', resources: { ...TRADE_START } } },
    fleets: {},
    planets: {},
  }) as unknown as GameState;

describe('акт «Торговый путь» (ONB-24)', () => {
  it('кладёт лоты и эмбарго Веги, не трогая входное состояние', () => {
    const s = world();
    const next = tradeScenario(s, 'me');
    expect(s.market).toBeUndefined();
    expect(next.market?.map((o) => o.id)).toEqual(Object.values(TRADE_LOTS).map((o) => o.id));
    expect(next.players[TRADE_GUILD]?.status).toBe('defeated');
    expect(goodsBlocked(next, TRADE_RIVAL, 'me', 'metal')).toBe(true);
    expect(goodsBlocked(next, TRADE_GUILD, 'me', 'metal')).toBe(false);
  });

  it('без продажи металл не купить, после продажи — хватает на цель', () => {
    const n = tradeNumbers(tradeScenario(world(), 'me'), 'me', data);
    expect(n.short).toBeGreaterThan(0);
    expect(n.credits).toBeLessThan(n.cost);
    expect(n.net).toBe(Math.floor(n.gross * 0.85));
    expect(n.burn).toBe(n.gross - n.net);
    expect(n.credits + n.net).toBeGreaterThanOrEqual(n.cost);
    expect(n.metal + n.buy).toBeGreaterThanOrEqual(n.need);
    expect(n.rival).toBeLessThan(n.price);
  });

  it('сделки и победа читаются из состояния', () => {
    const s = tradeScenario(world(), 'me');
    expect(energySold(s)).toBe(false);
    expect(metalBought(s)).toBe(false);
    const sold = { ...s, market: [] } as GameState;
    expect(energySold(sold)).toBe(true);
    expect(metalBought(sold)).toBe(true);
    const fleet = (count: number) =>
      ({
        ...s,
        fleets: { f: { id: 'f', owner: 'me', units: [{ unit: 'frigate', count }] } },
      }) as unknown as GameState;
    expect(frigatesOwned(fleet(3), 'me')).toBe(3);
    expect(tradeWon(fleet(TRADE_FRIGATES - 1), 'me')).toBe(false);
    expect(tradeWon(fleet(TRADE_FRIGATES), 'me')).toBe(true);
  });
});
