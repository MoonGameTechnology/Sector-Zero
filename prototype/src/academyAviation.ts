import { airGroups, airGroupId, airObjective } from '../../decisions/academyAviation';
import { GUIDE_ASSAULT } from '../../decisions/firstMatchGuide';
import { LESSON_RELAY } from '../../decisions/galacticLessons';
import { t } from '../../localization/runtime';
import type { LessonHost } from './galacticLessons';
import { mobileChoices, selSquadron, strikeAim } from './interaction';
import { hangarBadgeRect } from './mapHangars';
import { worldName } from './planetName';
import type { SpotlightStep } from './spotlight';

export function aviationSteps(h: LessonHost): SpotlightStep[] {
  return airGroups.map((unit) => {
    const id = airGroupId(unit);
    const patrol = unit === 'interceptor';
    const target = patrol ? h.home : unit === 'heavy_striker' ? LESSON_RELAY : GUIDE_ASSAULT;
    const flight = () => h.world().strikes?.find((f) => f.squadronId === id && f.owner === h.me);
    const armed = () =>
      strikeAim?.squadronId === id && !!strikeAim.patrol === patrol && !strikeAim.relocate;
    const vars = () => ({ world: worldName(h.world(), target) });
    const selector = () => {
      if (flight() || armed()) return null;
      const choice = mobileChoices.findIndex((p) => p.kind === 'squadron' && p.id === id);
      const controls =
        selSquadron === id
          ? [
              `[data-act="${patrol ? 'wingpatrol' : 'wingstrike'}"][data-arg="${id}"]`,
              '[data-mobile="details"]',
            ]
          : [
              `[data-mobile="choose"][data-index="${choice}"]`,
              `[data-act="sqpick"][data-arg="${id}"]`,
            ];
      return (
        controls.find((q) =>
          [...document.querySelectorAll(q)].some((el) => el.getClientRects().length),
        ) ?? null
      );
    };
    return {
      id: 'air-operation.' + unit,
      copy: 'gw.air.' + unit,
      instruction: () => (flight() ? 'gw.air.watch' : 'gw.air.' + unit),
      target: null,
      vars,
      watch: true,
      advance: { on: 'state', when: () => airObjective(h.world(), h.me, h.data, unit) },
      focus: () => h.show(h.home),
      reveal: () => h.show(armed() || flight() ? target : h.home),
      selector,
      anchor: () => {
        if (flight() || armed()) return h.anchor(target);
        return selector() ? null : hangarBadgeRect(h.home);
      },
      markerLabel: () => (flight() || armed() ? t('gw.objective-target', vars()) : ''),
    };
  });
}
