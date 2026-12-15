/**
 * Акт «Третья сторона» (ONB-22) — бой нескольких сторон: залп делится между врагами,
 * враждебный флот у боя втягивается сам, мир получает тот, кто начал штурм первым.
 * Решения и прогноз — `decisions/academyThirdSide.ts`; здесь только шаги подсказки.
 */
import {
  PIRATE_FLEET,
  RIVAL,
  RIVAL_FLEET,
  atPeace,
  joinForecast,
  piratesBeaten,
} from '../../decisions/academyThirdSide';
import { LESSON_FLEET } from '../../decisions/galacticLessons';
import { staged, type LessonKit } from './academyKit';
import type { SpotlightStep } from './spotlight';

export function thirdSteps(k: LessonKit): SpotlightStep[] {
  const { h, step, fleetStep, selectFleet, flyTo, briefing, survey, won, target } = k;
  const { command, visibleSelector } = k;
  const forecast = () => {
    const s = h.world();
    const mine = s.fleets[LESSON_FLEET]?.units ?? [];
    const pirates = s.fleets[PIRATE_FLEET]?.units ?? [];
    const rival = s.fleets[RIVAL_FLEET]?.units ?? [];
    return {
      war: joinForecast(mine, pirates, rival, false, h.data).left,
      peace: joinForecast(mine, pirates, rival, true, h.data).left,
    };
  };
  const peaceButton = `#playercard.show [data-stance="peace"][data-seat="${RIVAL}"]:not(:disabled)`;
  const windowsClosed = () =>
    !document.querySelector('#diplo.show') && !document.querySelector('#playercard.show');
  return staged([
    ['target', [briefing, survey]],
    [
      'peace',
      [
        {
          ...step('gw.third.peace', () => atPeace(h.world(), h.me)),
          selector: () =>
            visibleSelector(
              peaceButton,
              `#diplo.show [data-prof="${RIVAL}"]`,
              '#rail-diplo',
              '[data-phone-tab="diplomacy"]',
              '[data-phone-more="diplomacy"]',
              '[data-phone-tab="more"]',
            ),
          vars: forecast,
          subtle: false,
        },
        {
          ...step('gw.third.close', windowsClosed),
          selector: () => visibleSelector('#playercard.show .pc-close', '#diplo.show .dp-close'),
        },
      ],
    ],
    [
      'join',
      [
        selectFleet(),
        ...flyTo('gw.third.join', target),
        {
          ...step('gw.third.fight', () => piratesBeaten(h.world()), target),
          watch: true,
          subtle: false,
        },
      ],
    ],
    [
      'land',
      [
        { ...selectFleet(), id: 'third-side.land-select' },
        { ...fleetStep('gw.third.land', won, () => command('attack')), subtle: false },
      ],
    ],
  ]);
}
