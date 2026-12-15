/**
 * Задания шпиона в окне «Дать задание» (вкладка «Шпионаж», заказ владельца 2026-11-10).
 * Само правило, можно ли отправить шпиона, решает ядро (`espionageModule`); здесь только
 * порядок карточек и то, какие из них погасить, чтобы игрок не нажимал заведомо
 * отвергнутое.
 *
 * 1. **Порядок от безобидного к агрессивному.** Карточки идут слева направо, сверху
 *    вниз: передислоцироваться, контрразведка, разведка, кража технологий, кража
 *    ресурсов, срыв стройки, подрыв экономики, саботаж.
 * 2. **Передислоцироваться можно на любой мир, кроме того, где шпион уже стоит.**
 *    Ничейный мир тоже годится: шпион просто ждёт там следующего задания.
 * 3. Пока шпион не прибыл к выбранной цели, окно предлагает только внедрение.
 * 4. **Разведка идёт и на ничейный мир** (SPY-24): без бросков, суточное окно.
 * 5. **Контрразведка нужна миру с владельцем.** Своему или чужому (решение владельца
 *    2026-11-10: «оставь контрразведку на вражеской планете»), но не ничейному.
 * 6. **Остальные задания только против чужого мира.** Свой, ничейный и мир участника
 *    своей коалиции гасят их: ядро такую попытку отвергнет.
 * 7. Когда мир не выбран, операция относится к текущему месту агента.
 * 8. **Хозяин, каким его знает игрок, выбыл из игры — только разведка и переезд.**
 *    Сведения в тумане старые: мир помнится за игроком, который с тех пор выбыл. Ловить
 *    шпиона там некому, поэтому разведка идёт без бросков, а остальное ядро отвергнет
 *    (`E_NO_PLAYER`), контрразведку тоже.
 * 9. **На ПК задание выбирается цифрой 1–8 по порядку карточек** (заказ владельца
 *    2026-11-20: кнопки игровые). Читается место клавиши (`KeyboardEvent.code`), а не
 *    символ, как у остальных клавиш ПК (`hotkeys.ts`, правило 1): верхний ряд и цифровой
 *    блок. С Ctrl, Alt или ⌘ и автоповтор не считаются.
 */
import type { SpyOp } from '../packages/shared-core/src/index';

/** Задание шпиона: операция ядра или переход на другой мир. */
export type SpyTask = SpyOp | 'relocate';

/** Правило 1: порядок карточек. */
export const SPY_TASKS: readonly SpyTask[] = [
  'relocate',
  'counter',
  'recon',
  'research',
  'theft',
  'delay',
  'disrupt',
  'sabotage',
];

/** Что карточке нужно знать о выбранном мире. */
export interface TaskWorld {
  /** Хозяин мира, каким его знает игрок; `null` — ничейный, `undefined` — игрок не знает
   *  (правило 3). */
  owner: string | null | undefined;
  /** Хозяин мира состоит в одной коалиции с игроком. */
  coalitionMate: boolean;
  /** Хозяин мира выбыл из игры (правило 8). */
  ownerOut: boolean;
}

/** Почему карточка серая. `null` — задание можно дать. */
export type TaskBlock =
  'station' | 'here' | 'unscouted' | 'no-owner' | 'owner-out' | 'own-world' | 'coalition' | null;

/** Правила 2–8. `world` — выбранный мир (`null`, пока не выбран), `here` — шпион уже
 *  стоит на этом мире. */
export function taskBlock(
  task: SpyTask,
  world: TaskWorld | null,
  me: string,
  here: boolean,
): TaskBlock {
  if (task === 'relocate') return here ? 'here' : null;
  if (!world) return null;
  if (world.owner === undefined) return task === 'recon' ? null : 'unscouted';
  if (world.owner === null) return task === 'recon' ? null : 'no-owner';
  if (world.ownerOut) return task === 'recon' ? null : 'owner-out';
  if (task === 'counter') return null;
  if (world.owner === me) return 'own-world';
  return world.coalitionMate ? 'coalition' : null;
}

/** Правило 9: задание по нажатой клавише; `null` — клавиша не выбирает задание. */
export function taskOfKey(press: {
  code: string;
  ctrl: boolean;
  alt: boolean;
  meta: boolean;
  repeat: boolean;
}): SpyTask | null {
  if (press.ctrl || press.alt || press.meta || press.repeat) return null;
  const m = /^(?:Digit|Numpad)([1-9])$/.exec(press.code);
  return m ? (SPY_TASKS[Number(m[1]) - 1] ?? null) : null;
}
