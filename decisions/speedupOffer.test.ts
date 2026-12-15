import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  parseGameData,
  type Context,
  type GameData,
  type GameState,
} from '../packages/shared-core/src/index';
import { cardOffer, resourceCards, resourceOffer, speedupAnswerFinal, speedupOffer, type CardStock } from './speedupOffer';

/** TEC-3.2: what the player is offered at a running queue. 10 ◆ per hour, +10% per hour,
 *  K = 1.5, the last 5 minutes free. */
const data: GameData = parseGameData({
  version: '0.1.0',
  resources: ['metal'],
  units: {},
  factions: {},
  buildings: {},
  technologies: {},
  events: {},
  timeValue: {
    referenceHour: { metal: 10 },
    weights: { metal: 1 },
    sovereignsPerHour: 10,
    warrantsPerHour: 4,
    speedupCap: 1.5,
    escalation: 0.1,
    freeFinishMinutes: 5,
  },
});
const HOUR = 3_600_000;
const ctx = (now: number): Context => ({ now, data });

function world(usedHours = 0): GameState {
  const s = createInitialState({ seed: 'so', version: { data: '0.1.0', manifest: '1' } });
  return {
    ...s,
    players: {
      p1: {
        id: 'p1',
        name: 'p1',
        faction: 'x',
        status: 'active',
        resources: {},
        ...(usedHours ? { speedup: { usedHours, day: 1, dayHours: usedHours } } : {}),
      },
    },
  };
}

describe('speedupOffer (TEC-3.2)', () => {
  it('the last free minutes are a free finish, even without a wallet', () => {
    expect(speedupOffer(world(), 'p1', 4 / 60, ctx(24 * HOUR), false)).toEqual({ kind: 'finish' });
    expect(speedupOffer(world(), 'p1', 5 / 60, ctx(24 * HOUR), true)).toEqual({ kind: 'finish' });
  });

  it.each([1, 2, 24])('offers twelve real hours at room speed ×%i', (rate) => {
    const offer = speedupOffer(world(), 'p1', 20 * rate, ctx(30 * rate * HOUR), true, rate);
    expect(offer).toMatchObject({ kind: 'buy', hours: 12 * rate, realHours: 12, finish: false, leftHours: 15 });
  });

  it('combines room-clock speed with the independently pinned kernel duration scale', () => {
    const offer = speedupOffer(world(), 'p1', 80, { ...ctx(80 * HOUR), config: { timeScale: 2 } }, true, 3);
    expect(offer).toMatchObject({ hours: 72, realHours: 12 });
  });

  it('finishes the remaining real time and prices only the part before the free tail', () => {
    const offer = speedupOffer(world(), 'p1', 0.5, ctx(24 * HOUR), true, 2);
    expect(offer).toMatchObject({ kind: 'buy', hours: 0.5 - 5 / 60, realHours: 0.25, price: 5, finish: true });
    expect(speedupOffer(world(), 'p1', 5.1 / 60, ctx(24 * HOUR), true)).toMatchObject({ kind: 'buy', finish: true });
  });

  it('the step is capped by the budget and floored to a minute', () => {
    // Six hours in: budget 3 h, 2 h 50.5 min used → 9.5 min left → 9 min.
    const offer = speedupOffer(world(2 + 50.5 / 60), 'p1', 6, ctx(6 * HOUR), true);
    expect(offer).toMatchObject({ kind: 'buy', hours: 9 / 60, leftHours: 0 });
  });

  it('a spent budget is said, not hidden; gold off or no wallet sells nothing', () => {
    expect(speedupOffer(world(3), 'p1', 6, ctx(6 * HOUR), true)).toEqual({ kind: 'spent' });
    const noGold = world();
    noGold.match.goldActions = false;
    expect(speedupOffer(noGold, 'p1', 6, ctx(24 * HOUR), true)).toEqual({ kind: 'none' });
    expect(speedupOffer(world(), 'p1', 6, ctx(24 * HOUR), false)).toEqual({ kind: 'none' });
    expect(speedupOffer(world(), 'p1', 0, ctx(24 * HOUR), true)).toEqual({ kind: 'none' });
  });

  it('the remaining budget is floored to 10 minutes', () => {
    // Ten hours in: budget 5 h, 1 h 47 min used → 3 h 13 min → 3 h 10 min.
    const offer = speedupOffer(world(1 + 47 / 60), 'p1', 6, ctx(10 * HOUR), true);
    expect(offer.kind === 'buy' && Math.round(offer.leftHours * 60)).toBe(190);
  });
});

describe('resourceOffer (TEC-4)', () => {
  it('an hour of the resource at the speed-up price', () => {
    // 10 metal per hour, weight 1 → 1 ЭЧ = 10 metal; the first hour costs 11 ◆.
    expect(resourceOffer(world(), 'p1', 'metal', ctx(24 * HOUR), true)).toEqual({ hours: 1, amount: 10, price: 11, leftHours: 12 });
  });

  it('the rest of the budget when less than an hour is left', () => {
    expect(resourceOffer(world(2.5), 'p1', 'metal', ctx(6 * HOUR), true)).toMatchObject({ hours: 0.5, amount: 5 });
  });

  it('nothing without a wallet, gold, budget or a priced resource', () => {
    expect(resourceOffer(world(), 'p1', 'metal', ctx(24 * HOUR), false)).toBeNull();
    expect(resourceOffer(world(3), 'p1', 'metal', ctx(6 * HOUR), true)).toBeNull();
    expect(resourceOffer(world(), 'p1', 'credits', ctx(24 * HOUR), true)).toBeNull();
    const noGold = world();
    noGold.match.goldActions = false;
    expect(resourceOffer(noGold, 'p1', 'metal', ctx(24 * HOUR), true)).toBeNull();
  });
});

describe('cards (TEC-6)', () => {
  const stock: CardStock[] = [
    { id: 'card_speed_15m', kind: 'speedup', hours: 0.25, count: 2 },
    { id: 'card_speed_1h', kind: 'speedup', hours: 1, count: 1 },
    { id: 'card_speed_8h', kind: 'speedup', hours: 8, count: 1 },
    { id: 'card_resources_1h', kind: 'resources', hours: 1, count: 3 },
    { id: 'card_resources_4h', kind: 'resources', hours: 4, count: 0 },
  ];

  it('the longest speed-up card that fits the queue, else the shortest', () => {
    expect(cardOffer(world(), 'p1', 6, ctx(24 * HOUR), stock)?.id).toBe('card_speed_1h');
    expect(cardOffer(world(), 'p1', 10, ctx(24 * HOUR), stock)?.id).toBe('card_speed_8h');
    expect(cardOffer(world(), 'p1', 0.2, ctx(24 * HOUR), stock)?.id).toBe('card_speed_15m');
  });

  it('no card in the free minutes, without gold or budget, or without cards', () => {
    expect(cardOffer(world(), 'p1', 4 / 60, ctx(24 * HOUR), stock)).toBeNull();
    expect(cardOffer(world(3), 'p1', 6, ctx(6 * HOUR), stock)).toBeNull();
    const noGold = world();
    noGold.match.goldActions = false;
    expect(cardOffer(noGold, 'p1', 6, ctx(24 * HOUR), stock)).toBeNull();
    expect(cardOffer(world(), 'p1', 6, ctx(24 * HOUR), [])).toBeNull();
  });

  it('resource cards that fit the budget, with what they give', () => {
    expect(resourceCards(world(), 'p1', 'metal', ctx(24 * HOUR), stock)).toEqual([
      { id: 'card_resources_1h', kind: 'resources', hours: 1, count: 3, amount: 10 },
    ]);
    expect(resourceCards(world(2.5), 'p1', 'metal', ctx(6 * HOUR), stock)).toEqual([]);
    expect(resourceCards(world(), 'p1', 'credits', ctx(24 * HOUR), stock)).toEqual([]);
    expect(resourceCards(world(), 'p1', 'metal', ctx(24 * HOUR), [
      { id: 'card_metal_5m', kind: 'resources', hours: 5 / 60, resource: 'metal', units: 100, count: 3 },
    ])[0]?.amount).toBe(100);
  });
});

describe('speedup answers', () => {
  it('only an unknown answer is retried with the same request id', () => {
    expect(speedupAnswerFinal(503)).toBe(false);
    expect(speedupAnswerFinal(0)).toBe(false);
    expect(speedupAnswerFinal(401)).toBe(false);
    for (const status of [200, 400, 403, 404, 409, 429]) expect(speedupAnswerFinal(status)).toBe(true);
  });
});
