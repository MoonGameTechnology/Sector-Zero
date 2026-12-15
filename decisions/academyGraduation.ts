/**
 * АКТ X «ВЫПУСКНОЙ» (резолюция владельца 2026-12-03) — экзамен без сценария: дуэль против
 * бота основных партий на маленькой карте. Подсказка ведёт только к цели; всё остальное
 * игрок делает сам тем, чему научили акты I–IX.
 *
 * Карта — генерируемая дуэль (`duel-1`) с постоянным зерном: у каждого прохождения одна
 * и та же галактика. Игрок стартует с первого места, бот — со второго; стороны разные,
 * поэтому партия начинается войной.
 *
 * Здесь только решения — ни DOM, ни текста.
 */
import type { GameState } from '../packages/shared-core/src/index';
import { lessonForMap } from '../packages/protocol/src/training';

/** Id карты акта: по нему клиент узнаёт урок (`lessonForMap`). */
export const GRADUATION_MAP = 'training-graduation';
/** Генерируемая карта, на которой играется акт, и её зерно. */
export const GRADUATION_LAYOUT = 'duel-1';
export const GRADUATION_SEED = 'academy-graduation';
/** Родные миры: игрок — первое место дуэли, бот — второе. */
export const GRADUATION_HOME = 'home_1';
export const GRADUATION_BOT_HOME = 'home_2';
/** Место бота — то же, что у соперника обычной схватки. */
export const GRADUATION_BOT = 'p2';

/** Акт пройден: столица бота — родной мир второго места — взята игроком. Считается по
 *  миру, а не по `state.capital`: без фиксированных столиц ядро снимает столицу с
 *  захваченного мира (`capitalModule`). */
export const graduationWon = (s: GameState, me: string): boolean =>
  s.planets[GRADUATION_BOT_HOME]?.owner === me;

/** Карта урока, которая целиком помещается на экран: камера держит её всю, как сцену.
 *  Дуэль акта X — обычная карта схватки, и камера открывает её так же, как схватку. */
export const stageLessonMap = (mapId: string | undefined): boolean => {
  const id = lessonForMap(mapId);
  return id !== undefined && id !== 'graduation';
};
