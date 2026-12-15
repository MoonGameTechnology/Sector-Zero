/**
 * Акт I «Первый десант» — эталон цепочки механик (ONB-20, решение владельца 2026-12-01):
 * наука → корпус → трюм → десант → захват → плацдарм. Звенья (`staged`) называет пузырь,
 * числа трюма берутся из данных, а выжившие первого штурма идут во второй десант.
 */
import { GUIDE_TARGET, guideUnitsOrdered } from '../../decisions/firstMatchGuide';
import { LANDING_TROOPS, LESSON_RELAY } from '../../decisions/galacticLessons';
import { staged, type LessonKit } from './academyKit';
import { worldName } from './planetName';
import type { SpotlightStep } from './spotlight';

export function landingSteps(k: LessonKit): SpotlightStep[] {
  const { id, h, step, part, ship, selectFleet, fleetStep, flyTo, transfer, pickPlanet } = k;
  const { briefing, survey, won, target, command, visibleSelector } = k;
  const fitting = '#constructor.show.pw-fitting-open';
  // ONB-20: the hold in numbers from the game data — the frigate's own place and what the
  // Cargo Bay adds — so the player sees why the module, not just that it is asked for.
  const hold = {
    base: h.data.units.frigate?.stats.cargoCapacity ?? 0,
    bonus: h.data.modules.cargo_bay?.effects?.stats?.cargoCapacity ?? 0,
    troops: LANDING_TROOPS,
  };
  const survivors = () =>
    h.world().planets[target]?.garrison.find((u) => u.unit === 'militia')?.count ?? 0;
  const firstCaptured = () => h.world().planets[target]?.owner === h.me;
  const ordered = () =>
    !!ship() || guideUnitsOrdered(h.world(), h.home, h.me, 'frigate', 'cargo_bay') > 0;
  return staged([
    ['target', [briefing, survey]],
    [
      'science',
      [
        ...part(['tech-menu', 'tech', 'research-tab', 'research-node', 'research']),
        step(
          'gw.wait.science',
          () => !!h.world().players[h.me]?.technologies?.completed.includes('frigate_design'),
        ),
        ...part(['research-close']),
      ],
    ],
    [
      'cargo',
      [
        pickPlanet('gw.home', h.home),
        ...part(['details', 'yard', 'yard-ships']),
        {
          ...step(
            'gw.fit-cargo',
            () => !!visibleSelector(fitting + ' [data-cnrm="cargo_bay"]') || ordered(),
          ),
          vars: () => hold,
          // The link of the chain is read, not hunted for: the numbers stay on screen.
          subtle: false,
          selector: () =>
            visibleSelector(
              fitting + ' [data-cnmod="cargo_bay"]',
              fitting + ' .cn-bay[data-cnsel="1"]',
              fitting + ' [data-cnsel="1"]',
              '#constructor.show [data-cnhull="frigate"]',
            ),
        },
        {
          ...step('onb.guide.ship-order', ordered),
          id: id + '.order',
          subtle: true,
          target: fitting + ' [data-cnbuild]',
        },
        ...part(['catalog-close']),
        step('onb.guide.ship-wait', () => !!ship()),
      ],
    ],
    [
      'load',
      [selectFleet(), { ...transfer(true, 'gw.load-landing'), vars: () => hold, subtle: false }],
    ],
    [
      'flight',
      flyTo(
        'gw.fly',
        target,
        h.world().planets[GUIDE_TARGET]
          ? [
              {
                ...step('gw.province-route', () => h.world().planets[GUIDE_TARGET]?.owner === h.me),
                watch: true,
                subtle: false,
                focus: () => h.show(GUIDE_TARGET),
                anchor: () => h.anchor(GUIDE_TARGET),
                vars: () => ({ world: worldName(h.world(), GUIDE_TARGET) }),
              },
              {
                ...briefing,
                id: 'first-landing.province-taken',
                copy: 'gw.province-taken',
                vars: () => ({ world: worldName(h.world(), GUIDE_TARGET) }),
              },
            ]
          : [],
      ),
    ],
    [
      'assault',
      [
        fleetStep(
          'gw.land',
          () => !!ship()?.assaultLanding || !!ship()?.battleId || firstCaptured(),
          () => command('attack'),
        ),
        { ...step('gw.land', firstCaptured), id: id + '.capture', watch: true },
      ],
    ],
    [
      'second',
      [
        {
          ...step('gw.second-landing', won),
          objectiveLabel: 'gw.objective-target',
          subtle: false,
          watch: true,
          vars: () => ({ world: worldName(h.world(), LESSON_RELAY), n: survivors() }),
          reveal: () => h.show(LESSON_RELAY),
        },
      ],
    ],
  ]);
}
