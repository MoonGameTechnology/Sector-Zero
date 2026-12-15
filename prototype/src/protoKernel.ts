import { networkConfig, networkProbe } from './matchRulesCatalog';
import { mapPreset, victoryFor } from './mapCatalog';
/**
 * The game client's kernel assembly point (REFP-21) — the ordered module list, the
 * compiled kernel, the match config (`SCORE_LIMIT`), and the two pure step helpers
 * (`advance`/`order`) both hosts drive the world with. Extracted from `game.ts` as a
 * pure move: module ORDER is the determinism contract (invariant #6) — do not
 * reorder here without understanding replay invalidation. `game.ts` re-exports
 * everything for `main.ts`/`netserver.ts`/tests (until REFP-28).
 */
import {
  GAME_MODULES,
  CONTROL_LIMIT,
  controlLimitBonus,
  uncontrolledPlanets,
  createKernel,
  resolveMatchConfig,
  type GameModule,
  type HookQuery,
  type HookTrace,
  type GameState,
  type Action,
  type Context,
  type MatchConfig,
  type DomainEvent,
} from '../../packages/shared-core/src/index';
import { data } from './gameData';

// Состав и порядок модулей — общий с каноническим сервером список ядра (SLIM-4,
// `packages/shared-core/src/gameModules.ts`); правка там поднимает версию манифеста.
export const MODULES: GameModule[] = GAME_MODULES;

export const kernel = createKernel(MODULES);

// Win at 1100 of the board's ~2410 base points (30 planets×50 + 91 provinces×10). Set
// below the ~60% domination line so a decisive-but-not-total lead — a fistful of planets
// plus built-up infrastructure — can win the SCORE race first, making the score/building
// system (scoreValue) meaningful instead of vestigial vs conquest. Tunable single source
// of truth, also read by the HUD score readout.
export const SCORE_LIMIT = mapPreset().scoreLimit;

/**
 * Режим ТЕКУЩЕГО матча (PVR-1.1). Лежит здесь, а не в `GameState`, потому что
 * `matchMode.ts` формулирует это прямо: режим потребляется ОДИН раз, при рождении матча,
 * и «подменить его нечем» — у сервера тот же факт живёт приватным полем комнаты, а у
 * клиента комната и есть этот модуль (матч на вкладку всегда один).
 *
 * `undefined` — обычная соло-партия: конфиг едет без `modeId`, и модули, вооружаемые
 * режимом (`pve`), остаются инертными ровно как до этого кирпича.
 */
let matchModeId: string | undefined;

/** Вооружить матч режимом (или снять режим, `undefined`). Незнакомый id — ОТКАЗ на месте,
 *  а не тихий откат к базовым правилам: матч, который считает себя PvE, а исполняется по
 *  базовым правилам, — это ровно та подмена правил под матчем, которую `matchMode.ts`
 *  отвергает (fail-secure, инвариант №4). Зовётся при установке матча, до первого хода
 *  часов, поэтому ниже `ctx` уже может не перепроверять. */
export function setMatchMode(modeId: string | undefined): void {
  if (modeId !== undefined && !data.modes[modeId]) throw new Error('E_UNKNOWN_MODE');
  matchModeId = modeId;
}

/** Режим, под которым идёт текущий матч (или `undefined` — обычная партия). Читают
 *  те, кому нужны ЕГО данные, а не правила: окно усиления забега берёт отсюда пул
 *  (PVR-1.4). Правила по-прежнему разворачивает `ctx` — второго дома у них нет. */
export function matchMode(): string | undefined {
  return matchModeId;
}

/**
 * Темп перемещения ТЕКУЩЕГО матча (PVR-2.3): множитель на все скорости карты. Лежит рядом
 * с режимом по той же причине — это правило, которое матч получает при рождении. Ставит
 * его ХОСТ забега, а не режим: онлайн-партия на том же `pve_waves` летает на ×1.
 */
let matchTravelSpeed = 1;

/** Задать темп перемещения матча (`1` — обычный). Зовётся при установке матча, до первого
 *  хода часов; каждая оценка пути на клиенте читает его через тот же `ctx`, что и ядро. */
export function setMatchTravelSpeed(factor: number): void {
  matchTravelSpeed = factor;
}

/**
 * Сила ветерана в ТЕКУЩЕМ матче (VET-6): пережитые бои дают урон и корпус. Та же посадка,
 * что у темпа: правило ставит ХОСТ забега, а не режим — резолюция владельца 2026-09-24
 * «в сетевой только награда, а в Sector Zero — урон, корпус и выплата». Песочница и
 * обучение идут без неё, как сетевая партия.
 */
let matchVeteranPower = false;

/** Дать ли ветерану силу в бою в этом матче. Зовётся там же, где темп забега. */
export function setMatchVeteranPower(on: boolean): void {
  matchVeteranPower = on;
}

/**
 * Босс штурма в ТЕКУЩЕМ матче (PVR-4.7): Левиафан приходит с последней волной. Правило
 * снова ставит ХОСТ, а не режим — резолюция владельца 2026-09-24: босс только у матёрого
 * (сильного) Роя Sector Zero, а у сетевой партии на том же `pve_waves` сложности нет вовсе.
 */
let matchPveBoss = false;

/** Звать ли босса в этот матч. Зовётся там же, где темп забега. */
export function setMatchPveBoss(on: boolean): void {
  matchPveBoss = on;
}

export function ctx(now: number, state?: Pick<GameState, 'mapId'>): Context {
  const pinned = networkConfig();
  if (pinned) return { now, data, config: pinned };
  const config: MatchConfig = {
    timeScale: 1,
    // Порог и захват карты — если режим своих не объявил: учебный полигон (§14.9) кончается
    // взятием миров противника, и порог «по размеру карты» не должен закончить его раньше.
    victory:
      matchModeId !== undefined && data.modes[matchModeId]?.victory?.scoreLimit !== undefined
        ? {}
        : victoryFor(state ?? {}),
    ...(matchModeId !== undefined ? { modeId: matchModeId } : {}),
    ...(matchTravelSpeed !== 1 ? { travelSpeedFactor: matchTravelSpeed } : {}),
    ...(matchVeteranPower ? { veteranPower: true } : {}),
    ...(matchPveBoss ? { pveBoss: true } : {}),
  };
  // Единственный дом правила «режим → правила»: пресет победы режима подстилается ПОД
  // победу матча, свою копию слоения здесь не заводим. Отказать он может только на
  // незнакомом режиме, а его отверг `setMatchMode`.
  const resolved = resolveMatchConfig(data, config);
  return { now, data, config: resolved.ok ? resolved.config : config };
}

export interface StepOut {
  state: GameState;
  events: DomainEvent[];
  error?: string;
}

/** Advance the world to `now`, collecting events. */
export function advance(state: GameState, now: number): StepOut {
  if (now <= state.time) return { state, events: [] };
  // Chain partial catch-ups (mirrors matchRoom.computeAdvance): a long-idle world
  // may exceed MAX_ADVANCE_STEPS per call; stopping short would leave due events in
  // the queue and `order()` would then hit the kernel's E_TIME_GAP guard. A chunk
  // that makes NO progress (same-instant runaway) breaks out — the frame loop
  // retries next tick rather than spinning here.
  let cur = state;
  const events: StepOut['events'] = [];
  for (let i = 0; i < 10; i++) {
    const r = kernel.advanceTo(cur, ctx(now, cur));
    if (!r.ok) return { state: cur, events, error: r.code };
    const progressed = r.state.time > cur.time;
    cur = r.state;
    events.push(...r.events);
    if (!r.partial || !progressed) break;
  }
  return { state: cur, events };
}

/** Apply a player order at the current world time (advancing first if needed). */
export function order(state: GameState, action: Action, now: number): StepOut {
  const advanced = advance(state, now);
  const r = kernel.applyAction(advanced.state, action, ctx(Math.max(now, advanced.state.time), advanced.state));
  if (!r.ok) return { state: advanced.state, events: advanced.events, error: r.code };
  return { state: r.state, events: [...advanced.events, ...r.events] };
}

/**
 * RULES-1 — «можно ли?» по правилам игры: код отказа (`E_*`) или `null`.
 *
 * Тот же вердикт, что вернул бы `order()`, но без применения — и БЕЗ второго описания
 * правил: под капотом `kernel.canApply`, то есть буквально те же обработчики модулей.
 * Спрашивают отсюда интерфейс (гасит кнопку и печатает причину) и автоматика
 * (покадровые циклы, драйверы), чтобы не издавать заведомо отвергаемый приказ.
 *
 * Спрашивается на `state.time`, а не на «сейчас»: вопрос про МИР В ЕГО ЧАСЕ. Спросить
 * на будущем `now` значило бы сперва прокрутить время (advance) — то есть изменить мир
 * ради вопроса, чего проба делать не должна. Гейты `E_TIME_*` при этом заведомо чисты.
 */
export function canOrder(state: GameState, action: Action): string | null {
  const remote = networkProbe(action);
  if (remote !== undefined) return remote ?? networkUnitControlBlocker(state, action);
  // Память ответов на ОДНО состояние. Ключ — сам объект состояния: `GameState`
  // неизменяем по инварианту №2 (редьюсер возвращает новый объект, а не правит старый),
  // поэтому «другой мир» — это всегда другая ссылка, и устареть ответ не может.
  // Без памяти проба стоила бы дорого не из-за себя, а из-за частоты: панель собирает
  // HTML каждый кадр (dirty-check сравнивает уже готовую строку), и меню стройки
  // спрашивало бы ядро семь раз в кадр — ~2 мс, 12% бюджета, за один только серый цвет.
  if (memoState !== state) {
    memoState = state;
    memo.clear();
  }
  // Разделитель — `\u0000` ЭКРАНИРОВАННЫМ, а не сырым байтом. Символ выбран верно (в
  // id, типе и JSON он не встречается, так что склейка ключа однозначна), но записанный
  // в файл как есть он делает файл БИНАРНЫМ для инструментов: `file` зовёт его `data`,
  // а `grep` молча пропускает с «binary file matches» — то есть поиск по репозиторию
  // этот файл не видит. Строка на рантайме та же самая, escape меняет только исходник.
  const key = `${action.playerId}\u0000${action.type}\u0000${JSON.stringify(action.payload)}`;
  const hit = memo.get(key);
  if (hit !== undefined) return hit;
  const verdict = kernel.canApply(state, action, ctx(state.time, state));
  memo.set(key, verdict);
  return verdict;
}
const controlBySnapshot = new WeakMap<GameState, Map<string, Set<string>>>();
function networkUnitControlBlocker(state: GameState, action: Action): 'E_NOT_CONTROLLED' | null {
  if (action.type !== 'unit.build') return null;
  const planetId = (action.payload as { planetId?: unknown } | undefined)?.planetId;
  return typeof planetId === 'string' && outsideControlFor(state, action.playerId).has(planetId)
    ? 'E_NOT_CONTROLLED' : null;
}

export function outsideControlFor(state: GameState, playerId: string): ReadonlySet<string> {
  let byPlayer = controlBySnapshot.get(state);
  if (!byPlayer) controlBySnapshot.set(state, (byPlayer = new Map()));
  let outside = byPlayer.get(playerId);
  if (!outside) {
    const limit = CONTROL_LIMIT + controlLimitBonus(state.players[playerId], data);
    outside = uncontrolledPlanets(state, data, playerId, state.modeId ?? networkConfig()?.modeId ?? matchModeId, limit);
    byPlayer.set(playerId, outside);
  }
  return outside;
}

let memoState: GameState | null = null;
const memo = new Map<string, string | null>();

/**
 * RULES-3 — «прошла бы вся СВЯЗКА приказов?»: первый код отказа или `null`.
 *
 * Тот же вопрос, что `canOrder`, но про последовательность — `kernel.canApplyAll`.
 * Нужен автоматике, которая издаёт связки, а не одиночные приказы: авто-штурм — это
 * «встать на низкую орбиту → штурм», и спросить можно только про пару целиком. Про
 * один штурм ответом был бы `E_WRONG_ORBIT` (орбита ещё не выставлена), про одну
 * орбиту — «можно», после чего применилась бы половина обречённой связки.
 *
 * Без памяти: связки спрашивают драйверы (раз в тик), а не покадровый рендер, и ключ
 * по массиву действий стоил бы дороже самой пробы.
 */
export function canOrderAll(state: GameState, actions: readonly Action[]): string | null {
  if (networkConfig()) return actions.map(action => canOrder(state, action)).find(code => code) ?? null;
  return kernel.canApplyAll(state, actions, ctx(state.time, state));
}

/**
 * «Почему число такое?» — конвейеры хуков, разобранные по вкладчикам (`kernel.traceHooks`).
 * Спрашивает окно флота: атака, скорость и входящий урон с надбавками и их источниками.
 * Спрашивается на `state.time` по той же причине, что и `canOrder`.
 */
export function traceHooks(state: GameState, queries: readonly HookQuery[]): HookTrace[] | null {
  return kernel.traceHooks(state, queries, ctx(state.time, state));
}
