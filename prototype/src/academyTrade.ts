/**
 * Акт «Торговый путь» (ONB-24) — цепочка рынка партии: нехватка металла → продажа излишка
 * энергии (комиссия 15% сгорает) → покупка металла (лот Веги под эмбарго) → четыре фрегата.
 * Решения и числа — `decisions/academyTrade.ts`; здесь только шаги подсказки.
 */
import { guideUnitsOrdered } from '../../decisions/firstMatchGuide';
import {
  TRADE_FRIGATES,
  TRADE_LOTS,
  energySold,
  metalBought,
  tradeNumbers,
  tradeWon,
} from '../../decisions/academyTrade';
import { staged, type LessonKit } from './academyKit';
import type { SpotlightStep } from './spotlight';

export function tradeSteps(k: LessonKit): SpotlightStep[] {
  const { id, h, step, part, pickPlanet, briefing, visibleSelector } = k;
  const numbers = () => tradeNumbers(h.world(), h.me, h.data);
  const marketOpen = () => !!document.querySelector('#market.show');
  const openMarket = () =>
    visibleSelector(
      '#rail-market',
      '[data-phone-tab="market"]',
      '[data-phone-more="market"]',
      '[data-phone-tab="more"]',
    );
  // A lot is taken from its good's tab: the tab first, then the lot's button.
  const lot = (copy: string, good: string, lotId: string, done: () => boolean): SpotlightStep => ({
    ...step(copy, done),
    vars: numbers,
    subtle: false,
    selector: () => {
      if (!marketOpen()) return openMarket();
      return visibleSelector(
        `#market [data-mktake="${lotId}"]:not(:disabled)`,
        `#market [data-mtab="${good}"]:not(.on)`,
      );
    },
  });
  const fitting = '#constructor.show.pw-fitting-open';
  const count = () => Number(document.querySelector('#constructor .cn-sv')?.textContent ?? 1);
  const ordered = () =>
    tradeWon(h.world(), h.me) ||
    guideUnitsOrdered(h.world(), h.home, h.me, 'frigate') >= TRADE_FRIGATES;
  return staged([
    ['target', [briefing, { ...briefing, id: id + '.need', copy: 'gw.trade.need', vars: numbers }]],
    [
      'sell',
      [lot('gw.trade.sell', 'energy', TRADE_LOTS.energyBid.id, () => energySold(h.world()))],
    ],
    [
      'buy',
      [
        lot('gw.trade.buy', 'metal', TRADE_LOTS.metalAsk.id, () => metalBought(h.world())),
        {
          ...step('gw.trade.close', () => !marketOpen()),
          selector: () => visibleSelector('#market .mk-close'),
        },
      ],
    ],
    [
      'build',
      [
        pickPlanet('gw.home', h.home),
        ...part(['details', 'yard', 'yard-ships']),
        {
          ...step('gw.trade.order', ordered),
          vars: () => ({ n: TRADE_FRIGATES }),
          subtle: false,
          selector: () => {
            if (!document.querySelector(fitting))
              return visibleSelector('#constructor.show [data-cnhull="frigate"]');
            if (count() < TRADE_FRIGATES)
              return visibleSelector(`${fitting} [data-cncount="+"]:not(:disabled)`);
            return visibleSelector(`${fitting} [data-cnbuild]:not(:disabled)`);
          },
        },
        ...part(['catalog-close']),
        // A pure wait (no mark, no watch) runs the lesson clock at ×3600 (`lessonPace.ts`).
        {
          ...step('gw.trade.wait', () => tradeWon(h.world(), h.me)),
          vars: () => ({ n: TRADE_FRIGATES }),
        },
      ],
    ],
  ]);
}
