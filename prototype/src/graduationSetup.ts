/**
 * Партия акта X «Выпускной» (`decisions/academyGraduation.ts`): обычная схватка на
 * генерируемой дуэли — со всем, что игрок собрал в меню (совет учёных, герои, корабли), —
 * против бота основных партий. Мир строит тот же `newGame`, что и схватку.
 */
import {
  GRADUATION_BOT,
  GRADUATION_BOT_HOME,
  GRADUATION_HOME,
  GRADUATION_LAYOUT,
  GRADUATION_SEED,
} from '../../decisions/academyGraduation';
import type { SetupConfig } from './matchSetup';

export function graduationSetup(base: SetupConfig): SetupConfig {
  const me = base.seats[0]!;
  return {
    ...base,
    trainingLesson: 'graduation',
    mapId: GRADUATION_LAYOUT,
    seed: GRADUATION_SEED,
    layoutSeed: GRADUATION_SEED,
    // A plain duel: no capital-capture end of the match — the act itself ends on the capital.
    modeId: 'duel',
    seats: [
      { ...me, start: GRADUATION_HOME, ai: false, team: 'A' },
      {
        id: GRADUATION_BOT,
        name: 'Crimson Hegemony',
        faction: 'crimson',
        start: GRADUATION_BOT_HOME,
        ai: true,
        team: 'B',
      },
    ],
  };
}
