/**
 * Акт «Бой в космосе» (ONB-21) — цепочка двух рычагов флота: «обороняйся несколькими
 * флотами, нападай одним». Правила и прогноз — `decisions/academySpaceBattle.ts`; здесь
 * только шаги подсказки по живому интерфейсу. Числа прогноза пузырь берёт из того же
 * движка раундов, что у живого боя.
 */
import {
  SPACE_GUARD,
  SPACE_RAID,
  fleetsAt,
  oneOrTwo,
  ownFleets,
  raidBeaten,
  unitsAt,
  type Outcome,
} from '../../decisions/academySpaceBattle';
import { t } from '../../localization/runtime';
import { staged, type LessonKit } from './academyKit';
import { fleetAnchor } from './fleetGeometry';
import { merging, mobileDraft, selFleet, splitState } from './interaction';
import type { SpotlightStep } from './spotlight';

/** Сколько кораблей отделить: два флота по 8 и 7 — оба в пределе 10. */
export const SPACE_SPLIT_TAKE = 7;

export function spaceSteps(k: LessonKit): SpotlightStep[] {
  const { h, step, fleetStep, selectFleet, flyTo, briefing, survey, won, target } = k;
  const { command, visibleSelector } = k;
  const home = h.home;
  const verdict = (o: Outcome): string =>
    o.win ? t('gw.space.win', { n: o.left }) : t('gw.space.loss');
  const defense = () => {
    const raid = h.world().fleets[SPACE_RAID];
    const o = oneOrTwo(unitsAt(h.world(), h.me, home, h.data), raid?.units ?? [], false, h.data);
    return { one: o.one.left, two: o.two.left };
  };
  const attack = () => {
    const guard = h.world().fleets[SPACE_GUARD];
    const o = oneOrTwo(unitsAt(h.world(), h.me, home, h.data), guard?.units ?? [], true, h.data);
    return { one: verdict(o.one), two: verdict(o.two) };
  };
  const taken = () => Object.values(splitState?.take ?? {}).reduce((n, v) => n + (v ?? 0), 0);
  const split = () => fleetsAt(h.world(), h.me, home).length >= 2;
  // Merged means one fleet left anywhere: a fleet that merely flew off is not a merge.
  const merged = () => raidBeaten(h.world(), h.me) && ownFleets(h.world(), h.me).length === 1;
  // The selected fleet merges into the one the player taps: the other fleet is the mark.
  const other = () => fleetsAt(h.world(), h.me, home).find((f) => f.id !== selFleet);
  const otherMark = () => {
    const f = other();
    const at = f ? fleetAnchor(f) : null;
    return at ? { left: at.x - 22, top: at.y - 22, width: 44, height: 44 } : null;
  };
  return staged([
    ['target', [briefing, survey]],
    [
      'split',
      [
        selectFleet(),
        {
          ...fleetStep('gw.space.split', split, () => {
            if (!splitState) return command('split');
            return taken() < SPACE_SPLIT_TAKE
              ? visibleSelector('#splitdlg [data-sx="inc"]:not(:disabled)')
              : visibleSelector('#splitdlg [data-sx="confirm"]:not(:disabled)');
          }),
          vars: () => ({ ...defense(), take: SPACE_SPLIT_TAKE }),
          subtle: false,
        },
      ],
    ],
    [
      'defend',
      [
        {
          ...step('gw.space.defend', () => raidBeaten(h.world(), h.me), home),
          watch: true,
          subtle: false,
          focus: () => h.show(home),
        },
      ],
    ],
    [
      'merge',
      [
        { ...selectFleet(), id: 'space-battle.merge-select' },
        {
          ...fleetStep(
            'gw.space.merge',
            merged,
            () => {
              if (mobileDraft?.order === 'merge')
                return visibleSelector('[data-cmd="mobile-send"]:not(:disabled)');
              return merging ? null : command('merge');
            },
            () => (merging && mobileDraft?.order !== 'merge' ? otherMark() : null),
          ),
          vars: attack,
          subtle: false,
        },
      ],
    ],
    [
      'attack',
      [...flyTo('gw.space.attack', target), { ...step('gw.space.storm', won), watch: true }],
    ],
  ]);
}
