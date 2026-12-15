/**
 * Акт «Империя» (ONB-25) — цепочка держателя многих миров: захват → освоение → лимит
 * управления → столица. Решения и числа — `decisions/academyEmpire.ts`; здесь только шаги
 * подсказки. «Капитолий» заказывается из окна производства мира (`worldOrdersPane.ts`).
 */
import {
  EMPIRE_OUTPOST,
  beyondLimit,
  capitalMoved,
  capitolOrdered,
  worldShare,
  worldTaken,
} from '../../decisions/academyEmpire';
import { CONTROL_LIMIT, INTEGRATION_HOURS } from '../../packages/shared-core/src/index';
import { LOCALE } from '../../localization/runtime';
import { staged, type LessonKit } from './academyKit';
import { worldName } from './planetName';
import type { SpotlightStep } from './spotlight';

export function empireSteps(k: LessonKit): SpotlightStep[] {
  const { id, h, step, ship, selectFleet, fleetStep, flyTo, pickPlanet } = k;
  const { briefing, survey, won, target, command, visibleSelector } = k;
  // A share in the player's own decimal mark: «12,5» in Russian, «12.5» in English.
  const pct = (n: number): string => n.toLocaleString(LOCALE, { maximumFractionDigits: 1 });
  const share = () => worldShare(h.world(), h.me, h.data, target);
  // What the capital move would give: the same state with the capital on the outpost.
  const moved = () => {
    const s = structuredClone(h.world());
    s.capital = { ...s.capital, [h.me]: EMPIRE_OUTPOST };
    return s;
  };
  const numbers = () => {
    const after = moved();
    return {
      share: pct(share()),
      integration: 25,
      days: INTEGRATION_HOURS / 24,
      limit: CONTROL_LIMIT,
      planets: Object.values(h.world().planets).filter((p) => p.owner === h.me).length,
      after: pct(Math.round(worldShare(after, h.me, h.data, target))),
      lost: beyondLimit(after, h.me, h.data).size,
    };
  };
  const picker = () => document.querySelector<HTMLSelectElement>('#constructor.show #cn-planet');
  const outpost = pickPlanet('gw.empire.capital', EMPIRE_OUTPOST);
  return staged([
    ['target', [briefing, survey]],
    [
      'assault',
      [
        selectFleet(),
        ...flyTo('gw.fly', target),
        {
          ...fleetStep(
            'gw.land',
            () => !!ship()?.assaultLanding || !!ship()?.battleId || worldTaken(h.world(), h.me),
            () => command('attack'),
          ),
          subtle: false,
        },
        {
          ...step('gw.land', () => worldTaken(h.world(), h.me), target),
          id: id + '.capture',
          watch: true,
        },
      ],
    ],
    [
      'integration',
      [
        // Read, not hunted: the numbers stay up until «Далее», the ring on the taken world.
        {
          ...briefing,
          id: id + '.share',
          copy: 'gw.empire.share',
          vars: () => ({ ...numbers(), world: worldName(h.world(), target) }),
          anchor: () => h.anchor(target),
          focus: () => h.show(target),
        },
      ],
    ],
    [
      'capital',
      [
        {
          ...outpost,
          advance: { on: 'state', when: () => capitolOrdered(h.world(), h.me) },
          vars: () => ({ ...numbers(), world: worldName(h.world(), EMPIRE_OUTPOST) }),
          subtle: false,
          anchor: () => (picker() || h.selected() === EMPIRE_OUTPOST ? null : outpost.anchor!()),
          selector: () => {
            const open = picker();
            if (open)
              return open.value !== EMPIRE_OUTPOST
                ? visibleSelector(
                    `.gsel-pop[data-select-id="cn-planet"] [data-value="${EMPIRE_OUTPOST}"]`,
                    '#cn-planet',
                  )
                : visibleSelector(
                    `#constructor.show [data-wo="capital"][data-pid="${EMPIRE_OUTPOST}"]:not(:disabled)`,
                    '#constructor.show .pw-lane-back',
                  );
            return h.selected() !== EMPIRE_OUTPOST
              ? outpost.selector!()
              : visibleSelector(
                  '[data-lift="openbuild"]',
                  '[data-act="openbuild"]',
                  '#mobile-sheet [data-mobile="details"]',
                );
          },
        },
        {
          ...step('gw.empire.close', () => !picker()),
          selector: () => visibleSelector('#constructor .cn-close'),
        },
        // A pure wait (no mark, no watch) runs the lesson clock at ×3600 (`lessonPace.ts`).
        step('gw.empire.wait', () => capitalMoved(h.world(), h.me)),
        { ...step('gw.empire.done', won, target), vars: numbers, watch: true },
      ],
    ],
  ]);
}
