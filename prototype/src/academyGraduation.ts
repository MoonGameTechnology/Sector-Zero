/**
 * Акт X «Выпускной» — экзамен без сценария (`decisions/academyGraduation.ts`). Подсказка
 * только ставит задачу и отмечает цель — столицу бота; как её взять, игрок решает сам.
 */
import { GRADUATION_BOT_HOME } from '../../decisions/academyGraduation';
import type { LessonKit } from './academyKit';
import { worldName } from './planetName';
import type { SpotlightStep } from './spotlight';

export function graduationSteps(k: LessonKit): SpotlightStep[] {
  const { h, step, briefing, won } = k;
  return [
    briefing,
    {
      ...step('gw.graduation.capture', won, GRADUATION_BOT_HOME),
      vars: () => ({ world: worldName(h.world(), GRADUATION_BOT_HOME) }),
      // The whole match runs on this step: it keeps the act's own pace, not the ×3600 wait.
      watch: true,
    },
  ];
}
