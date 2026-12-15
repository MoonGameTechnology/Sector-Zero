/**
 * Акт «Тайная война» (ONB-23) — цепочка разведки: переход шпиона → разведка → ранг после
 * провала → десант по числу гарнизона. Решения и числа — `decisions/academySpies.ts`; здесь
 * только шаги подсказки по окну шпионов, открытому кнопкой «Шпионы» карточки мира.
 */
import {
  SPY_ID,
  enoughTroops,
  garrisonSize,
  reconOpen,
  reconRank,
  reconRunning,
  reconTerms,
  spyPosted,
  troopsNeeded,
  actSpy,
} from '../../decisions/academySpies';
import { LANDING_TROOPS, LESSON_FLEET } from '../../decisions/galacticLessons';
import { staged, type LessonKit } from './academyKit';
import type { SpotlightStep } from './spotlight';

export function spiesSteps(k: LessonKit): SpotlightStep[] {
  const { id, h, step, ship, selectFleet, fleetStep, flyTo, transfer, pickPlanet } = k;
  const { briefing, survey, target, command, visibleSelector } = k;
  const me = () => h.me;
  const spyWindowOpen = () => !!document.querySelector('#spywin.show');
  // The spy's task is given from the world card: «Шпионы» opens the roster aimed at this
  // world, so no map pick is needed. Phone tiles pick the task first, then «Отправить».
  const spyOrder = (copy: string, task: string, done: () => boolean): SpotlightStep => {
    const planet = pickPlanet(copy, target);
    return {
      ...planet,
      advance: { on: 'state', when: done },
      subtle: false,
      anchor: () => (spyWindowOpen() || h.selected() === target ? null : planet.anchor!()),
      selector: () => {
        if (spyWindowOpen())
          return visibleSelector(
            '#spywin [data-spy-yes]',
            `#spywin [data-spy-task="${task}"]:not(:disabled)`,
            `#spywin [data-spy-go="${task}"]:not(:disabled)`,
            `#spywin [data-spy-sel="${task}"]`,
            `#spywin [data-spy-assign="${SPY_ID}"]`,
          );
        if (h.selected() !== target) return planet.selector!();
        return visibleSelector(
          '[data-act="spyagents"]',
          '#mobile-sheet:not(.expanded) [data-mobile="details"]',
        );
      },
    };
  };
  const rank = () => reconRank(h.world(), me());
  const terms = () => {
    const was = reconTerms(0);
    const now = reconTerms(rank());
    return {
      rank: rank(),
      ...now,
      chance0: was.chance,
      hours0: was.hours,
      price0: was.price,
    };
  };
  const landing = () => {
    const garrison = garrisonSize(h.world());
    return {
      garrison,
      one: LANDING_TROOPS,
      more: garrison + 1,
      need: troopsNeeded(garrison, garrison * 3, h.data) ?? garrison * 3,
    };
  };
  const travelling = () => actSpy(h.world(), me())?.state === 'travel';
  const posted = () => spyPosted(h.world(), me());
  const tried = () => reconRunning(h.world(), me()) || reconOpen(h.world(), me()) || rank() > 0;
  const known = () => reconOpen(h.world(), me());
  return staged([
    ['target', [briefing, survey]],
    [
      'spy-move',
      [
        spyOrder('gw.spies.move', 'relocate', () => travelling() || posted() || tried()),
        // Pure waits (no mark, no watch) run the lesson clock at ×3600 (`lessonPace.ts`).
        step('gw.spies.arrive', () => posted() || tried()),
      ],
    ],
    [
      'recon',
      [
        { ...spyOrder('gw.spies.recon', 'recon', tried), vars: () => reconTerms(0) },
        {
          ...step('gw.spies.wait', () => !reconRunning(h.world(), me())),
          vars: () => reconTerms(rank()),
        },
      ],
    ],
    [
      'rank',
      [
        {
          ...spyOrder('gw.spies.retry', 'recon', () => reconRunning(h.world(), me()) || known()),
          vars: terms,
        },
        {
          ...step('gw.spies.wait', known),
          id: id + '.wait-retry',
          vars: () => reconTerms(rank()),
        },
      ],
    ],
    [
      'load',
      [
        selectFleet(),
        {
          ...transfer(true, 'gw.spies.load', () => enoughTroops(h.world(), LESSON_FLEET, h.data)),
          vars: landing,
          subtle: false,
        },
      ],
    ],
    ['flight', flyTo('gw.fly', target)],
    [
      'assault',
      [
        { ...selectFleet(), id: id + '.assault-select' },
        {
          ...fleetStep(
            'gw.land',
            () => !!ship()?.assaultLanding || !!ship()?.battleId || k.won(),
            () => command('attack'),
          ),
          subtle: false,
        },
        { ...step('gw.land', k.won, target), id: id + '.capture', watch: true },
      ],
    ],
  ]);
}
