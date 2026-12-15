/**
 * Общее для актов академии (ONB-20): звенья цепочки и набор помощников, которые акт получает
 * от `lessonSteps` (`galacticLessons.ts`). Свой модуль у каждого большого акта — чтобы
 * `lessonSteps` не рос (SLIM-1) и чтобы модули актов не импортировали друг друга.
 */
import type { GalacticLesson } from '../../decisions/galacticLessons';
import type { Fleet } from '../../packages/shared-core/src/index';
import type { LessonHost } from './galacticLessons';
import type { SpotlightStep } from './spotlight';

/** ONB-20: an act's steps grouped into stages — the links of its chain. The bubble counts
 *  links («Этап 3 из 7: Фрегат с трюмом»), not the clicks between them. */
export function staged(
  stages: ReadonlyArray<readonly [string, readonly SpotlightStep[]]>,
): SpotlightStep[] {
  return stages.flatMap(([stage, steps]) =>
    steps.map((s) => ({ ...s, stage, stageTitle: 'gw.stage.' + stage })),
  );
}

/** Помощники шагов, общие для всех уроков (`lessonSteps`). */
export interface LessonKit {
  id: GalacticLesson;
  h: LessonHost;
  /** Шаг, засчитанный по состоянию мира; `mark` — мир, который он отмечает. */
  step(name: string, when: () => boolean, mark?: string): SpotlightStep;
  /** Шаги первого урока по их id — путь по интерфейсу без своего текста. */
  part(ids: string[]): SpotlightStep[];
  /** Корабль урока. */
  ship(): Fleet | undefined;
  selectFleet(): SpotlightStep;
  fleetStep(
    copy: string,
    done: () => boolean,
    control: () => string | null,
    mark?: () => import('./spotlight').Rect | null,
    show?: () => void,
  ): SpotlightStep;
  flyTo(name: string, destination: string, enRoute?: SpotlightStep[]): SpotlightStep[];
  /** Погрузка или высадка; `enough` — когда погрузки хватит (по умолчанию — десант акта I). */
  transfer(load: boolean, copy?: string, enough?: () => boolean): SpotlightStep;
  pickPlanet(copy: string, at: string): SpotlightStep;
  briefing: SpotlightStep;
  survey: SpotlightStep;
  won(): boolean;
  /** Мир-цель акта. */
  target: string;
  /** Видимая кнопка приказа флота или путь к ней. */
  command(name: string): string | null;
  /** Первый видимый из селекторов. */
  visibleSelector(...selectors: string[]): string | null;
}
