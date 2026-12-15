import type { GameState, ScheduledEvent } from '../state/gameState';
import type {
  Action,
  AdvanceFailure,
  AdvanceResult,
  ApplyResult,
  Context,
  DomainEvent,
} from '../action/types';
import { Rejection } from '../action/types';
import { Rng } from '../rng/rng';
import { deepClone } from '../util/clone';
import { DRAFT_RECORDS, HOLE } from '../util/draft';
import type {
  ActionHandler,
  EventHandler,
  GameModule,
  HandlerContext,
  HookFn,
  HookQuery,
  HookTrace,
  HookTraceStep,
  ModuleManifest,
  ModuleSetupApi,
} from './module';

/** A registered pipeline step. The module id rides along only for `traceHooks`: the
 *  pipeline itself never reads it. */
interface HookEntry {
  module: string;
  fn: HookFn<unknown>;
}

type StepResult =
  | { ok: true; state: GameState; events: DomainEvent[] }
  | { ok: false; code: string };

/** Fail-secure guard against a runaway event chain within a single step (e.g. a
 *  trait that re-triggers itself). Hitting it rejects the step (OWASP A10). */
const MAX_EVENTS_PER_STEP = 10_000;

/** Fail-secure guard against a runaway timeline (e.g. a recurring event that
 *  reschedules itself at the same instant). Caps the number of timeline steps a
 *  single `advanceTo` will take. */
const MAX_ADVANCE_STEPS = 100_000;

/** The reserved event the kernel emits for each contiguous span of continuous
 *  time, so modules can accrue rate-based quantities (resources) by formula. */
const TIME_ADVANCED = 'time.advanced';

/**
 * Где остановить мир внутри отрезка. Перед каждым отрезком `time.advanced` ядро спрашивает
 * конвейер хука `time.stop` (база `Infinity`, аргументы `{ from, to }`): подписчик, которому
 * нужен шаг мира раньше `to`, возвращает меньший миг — свой, если он раньше пришедшего. Миг
 * в `(from, to]` режет отрезок там, и на этот миг идёт шаг с событием `time.stopped { at }`:
 * после событий очереди, назначенных на тот же миг, как шёл бы поиск, поставленный в очередь
 * заранее. Подписчик не пишет в состояние: он только читает мир на начало отрезка.
 *
 * Зачем. Шаг мира — это отрезок времени для всех модулей: экономика, туман, счёт. Событие в
 * очереди режет время, даже если ничего не меняет. Ракетная мина, рядом с которой стоит
 * чужой флот, раньше ставила поиск в очередь каждую игровую минуту, и на FFA-20 к 22-му дню
 * такие пустые поиски давали семь шагов мира из десяти. Внутри отрезка мир меняется только
 * со временем (позиции идут по своим записям), поэтому миг, когда поиск что-то найдёт, можно
 * узнать заранее и остановить мир ровно там, а не каждую минуту.
 */
const TIME_STOP = 'time.stop';
const TIME_STOPPED = 'time.stopped';

/** Earliest scheduled event with `at <= now`. The `scheduled` array is kept
 *  sorted by `(at, seq)`, so this is O(1) — just check the head. */
function earliestDue(scheduled: readonly ScheduledEvent[], now: number): ScheduledEvent | null {
  const first = scheduled[0];
  return first !== undefined && first.at <= now ? first : null;
}

/** Binary-search insertion point in a `(at, seq)`-sorted scheduled array. */
function scheduledInsertPos(arr: readonly ScheduledEvent[], at: number, seq: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const m = arr[mid]!;
    if (m.at < at || (m.at === at && m.seq < seq)) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * Черновик шага приказа. Ключ верхнего уровня копируется при первом обращении к нему, а не
 * весь мир заранее. Приказ обычно читает флоты, миры и очередь событий, а туман, герои и
 * досье не трогает, хотя копия всего мира на FFA-20 к 22-му дню стоит ~3 мс. Отказ и
 * вопрос «можно ли?» (`canApply`) этим и обходятся: их черновик выбрасывают. Ключ, к
 * которому обратились, это та же глубокая копия, что при копии целиком, поэтому шаг видит
 * тот же мир, а состояние вызывающего не меняется (инвариант №2).
 *
 * Записи сущностей по id (`ENTITY_RECORDS`) копируются так же, но по одной сущности:
 * заказ стройки читает свой мир, а не все 320 миров карты. Записи простых значений
 * (`VALUE_RECORDS`) читаются без копии и копируются целиком при первой записи.
 */
function lazyDraft(state: GameState): GameState {
  const base = state as unknown as Record<string, unknown>;
  const draft: Record<string, unknown> = {};
  for (const key of Object.keys(base)) {
    const value = base[key];
    lazyProp(draft, key, () =>
      !isRecord(value)
        ? deepClone(value)
        : ENTITY_RECORDS.has(key)
          ? lazyRecord(value)
          : VALUE_RECORDS.has(key)
            ? valueRecord(value)
            : deepClone(value),
    );
  }
  DRAFT_BASE.set(draft, base);
  return draft as unknown as GameState;
}

/**
 * Записи мира, которые черновик приказа копирует по одной сущности. Копия всех миров на
 * FFA-20 к 22-му дню стоит 2,3 мс, тумана 1,1 мс, флотов 0,3 мс, и проверка одного заказа
 * стройки платила её, чтобы прочитать один мир. Перечень явный: остальные ключи мелкие, и
 * копия целиком дешевле обёртки.
 */
const ENTITY_RECORDS: ReadonlySet<string> = new Set<keyof GameState>([
  'players',
  'planets',
  'fleets',
  'battles',
  'fog',
  'surveyed',
  'provinceOwners',
  'heroes',
  'treaties',
  'resourceEmbargoes',
]);

/**
 * Записи, где под ключом лежит простое значение (строка стойки, `true` договора, id
 * столицы), а не объект. Стойки на FFA-50 — 2278 пар, и любой приказ, спросивший
 * «враг ли он?», копировал их все: ~8 мс кадра на ×10. Читать такую запись можно прямо из
 * входа: изменить значение в ней можно только записью в саму запись, а её ловит `Proxy`.
 */
const VALUE_RECORDS: ReadonlySet<string> = new Set<keyof GameState>([
  'diplomacy',
  'diplomacyOffers',
  'mapShares',
  'mapShareOffers',
  'capital',
]);

/** Запись простых значений → то, что она сейчас есть: вход или её копия после записи. */
const VALUES = new WeakMap<object, () => Record<string, unknown>>();
/** Ленивый черновик → состояние вызывающего. */
const DRAFT_BASE = new WeakMap<object, Record<string, unknown>>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Запись с теми же ключами в том же порядке, где сущность копируется при первом чтении.
 * Места заполнены `HOLE`, а `Proxy` подменяет его копией: ключи, `in`, запись и удаление
 * идут в сами места, поэтому порядок ключей тот же, что у копии целиком. Геттер на каждую
 * сущность обходился вчетверо дороже: замыкания на все 320 миров.
 */
function lazyRecord(base: Record<string, unknown>): Record<string, unknown> {
  const slots: Record<string, unknown> = {};
  for (const id of Object.keys(base)) slots[id] = HOLE;
  const record = new Proxy(slots, {
    get(target, id) {
      const value: unknown = Reflect.get(target, id);
      if (value !== HOLE) return value;
      const copy = deepClone(base[id as string]);
      target[id as string] = copy;
      return copy;
    },
  });
  DRAFT_RECORDS.set(record, { slots, base });
  return record;
}

/**
 * Запись простых значений ({@link VALUE_RECORDS}): чтение, ключи и `in` идут во вход, первая
 * запись или удаление снимает копию и дальше всё идёт в неё. Цель `Proxy` — пустой свой
 * объект, а не вход: вход бывает заморожен, и `Proxy` над ним не смел бы отдать значение
 * копии. Свойства поэтому отдаются настраиваемыми.
 */
function valueRecord(base: Record<string, unknown>): Record<string, unknown> {
  let own: Record<string, unknown> | null = null;
  const read = (): Record<string, unknown> => own ?? base;
  const write = (): Record<string, unknown> => (own ??= deepClone(base));
  const record = new Proxy<Record<string, unknown>>(
    {},
    {
      get: (_target, key) => Reflect.get(read(), key),
      has: (_target, key) => Reflect.has(read(), key),
      ownKeys: () => Reflect.ownKeys(read()),
      getOwnPropertyDescriptor: (_target, key) => {
        const prop = Reflect.getOwnPropertyDescriptor(read(), key);
        if (prop) prop.configurable = true;
        return prop;
      },
      set: (_target, key, value) => Reflect.set(write(), key, value),
      deleteProperty: (_target, key) => Reflect.deleteProperty(write(), key),
      defineProperty: (_target, key, prop) => Reflect.defineProperty(write(), key, prop),
    },
  );
  VALUES.set(record, read);
  return record;
}

/** Свойство `key`, которое при первом чтении становится значением `make()`, а при записи до
 *  чтения становится записанным. Место свойства в порядке ключей не меняется. */
function lazyProp(target: Record<string, unknown>, key: string, make: () => unknown): void {
  const settle = (value: unknown): unknown => {
    Object.defineProperty(target, key, {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
    return value;
  };
  Object.defineProperty(target, key, {
    enumerable: true,
    configurable: true,
    get: () => settle(make()),
    set: settle,
  });
}

/**
 * Принятый приказ: черновик становится обычным объектом. Ключи и сущности, которых шаг не
 * коснулся, переходят в новое состояние как есть, общими с состоянием вызывающего. Это
 * безопасно, потому что ядро во вход не пишет (инвариант №2): следующий шаг снова копирует
 * то, к чему обратится. Копия нетронутого стоила принятому приказу копии всего мира, на
 * FFA-20 к 22-му дню ~3 мс за приказ. Так же делит сущности `applyDelta` у сетевого клиента.
 */
function settledDraft(draft: GameState): GameState {
  const target = draft as unknown as Record<string, unknown>;
  const base = DRAFT_BASE.get(target)!;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(target)) {
    const prop = Object.getOwnPropertyDescriptor(target, key)!;
    if (prop.get) {
      out[key] = base[key]; // шаг его не тронул
      continue;
    }
    const record = isRecord(prop.value) ? DRAFT_RECORDS.get(prop.value) : undefined;
    const values = isRecord(prop.value) ? VALUES.get(prop.value) : undefined;
    out[key] = record ? settledRecord(record.slots, record.base) : values ? values() : prop.value;
  }
  return out as unknown as GameState;
}

function settledRecord(
  slots: Record<string, unknown>,
  base: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const id of Object.keys(slots)) {
    const value = slots[id];
    out[id] = value === HOLE ? base[id] : value;
  }
  return out;
}

/** Следующий приказ связки (`canApplyAll`) идёт по черновику предыдущего: тот уже копия,
 *  и его выбросят. */
function ownDraft(state: GameState): GameState {
  return state;
}

/**
 * The immutable microkernel: state container boundary, action dispatcher, world
 * clock, event bus, hook pipelines, capability registry and seeded RNG wiring
 * (docs/modulesystem.md). Compiled once from an ordered list of modules, it then
 * only ever reads its own tables — so `applyAction` and `advanceTo` stay pure
 * functions of their inputs.
 */
export class Kernel {
  private readonly actionHandlers = new Map<string, ActionHandler>();
  private readonly eventSubs = new Map<string, EventHandler[]>();
  private readonly hooks = new Map<string, HookEntry[]>();
  private readonly capabilities = new Map<string, unknown>();
  readonly manifest: ModuleManifest;

  constructor(modules: readonly GameModule[]) {
    const manifest: ModuleManifest = { modules: [] };

    // Deterministic ordering (invariant #6) needs no bookkeeping: setup runs
    // synchronously module-by-module in array order, so every subscriber/hook
    // list is pushed — and therefore executes — in exactly that order.
    modules.forEach((module) => {
      const api: ModuleSetupApi = {
        onAction: (type, handler) => {
          if (this.actionHandlers.has(type)) {
            throw new Error(`Duplicate action handler for "${type}" (module "${module.id}")`);
          }
          this.actionHandlers.set(type, handler);
        },
        on: (eventType, handler) => {
          const list = this.eventSubs.get(eventType) ?? [];
          list.push(handler);
          this.eventSubs.set(eventType, list);
        },
        hook: (name, fn) => {
          const list = this.hooks.get(name) ?? [];
          list.push({ module: module.id, fn: fn as HookFn<unknown> });
          this.hooks.set(name, list);
        },
        provideCapability: (name, impl) => {
          if (this.capabilities.has(name)) {
            throw new Error(`Duplicate capability "${name}" (module "${module.id}")`);
          }
          this.capabilities.set(name, impl);
        },
      };
      module.setup(api);
      manifest.modules.push({ id: module.id, version: module.version });
    });

    this.manifest = manifest;
  }

  /**
   * The pure reducer (docs/roadmap.md, first step): same (state, action,
   * context) always yields the same result. The input state is never mutated;
   * all work happens on a clone, committed only on success.
   *
   * The result shares every entity the order did not touch with the input (see
   * {@link settledDraft}), so neither of them may be edited in place afterwards.
   *
   * In the real-time flow the server first calls `advanceTo(state, now)` to
   * bring the world to the present, then `applyAction` to apply the player's
   * intent at that instant.
   */
  applyAction(state: GameState, action: Action, ctx: Context): ApplyResult {
    const out = this.apply(state, action, ctx, lazyDraft);
    return out.ok ? { ok: true, state: settledDraft(out.state), events: out.events } : out;
  }

  /** The order's step on a draft made by `draft` from `state` (see {@link lazyDraft}).
   *  A success hands back that draft as is. */
  private apply(
    state: GameState,
    action: Action,
    ctx: Context,
    draft: (state: GameState) => GameState,
  ): ApplyResult {
    const handler = this.actionHandlers.get(action.type);
    // Fail-secure: an unknown action type is rejected, never silently ignored. The check
    // is on the handler being callable, not merely present: `action.type` can arrive from
    // a message (the solo worker, `simHost.ts`), and CodeQL's
    // js/unvalidated-dynamic-method-call accepts only a `typeof` guard on such a lookup.
    if (typeof handler !== 'function') {
      return { ok: false, code: 'E_UNKNOWN_ACTION' };
    }
    // Terminal gate (BF-34): once the match is decided, the world is frozen — a
    // player intent must not keep mutating (and persisting) a finished game. A
    // future victory-lap grace window would relax THIS check; the fail-secure
    // default is to reject. advanceTo freezes scheduled work at the same boundary.
    if (state.match.status === 'ended') {
      return { ok: false, code: 'E_MATCH_ENDED' };
    }
    // Monotonic time guard: the server clock must not move backwards mid-match.
    if (ctx.now < state.time) {
      return { ok: false, code: 'E_TIME_BACKWARDS' };
    }
    // A due-but-unfired scheduled event must not be jumped over (bug-hunt MAJOR):
    // stamping the draft at ctx.now would strand a PAST event in the queue, and the
    // next advanceTo would fire it with a rewound clock and re-accrue an already-
    // lived span (resource inflation). The real-time flow advances first; a gap
    // here means the catch-up is lagging — reject transiently, caller advances.
    if (state.scheduled.some((e) => e.at < ctx.now)) {
      return { ok: false, code: 'E_TIME_GAP' };
    }

    const outcome = this.runOn(draft(state), ctx, ctx.now, (h) => handler(action, h), false);
    if (!outcome.ok) {
      return { ok: false, code: outcome.code };
    }
    return { ok: true, state: outcome.state, events: outcome.events };
  }

  /**
   * RULES-1 — «можно ли?» ЗАРАНЕЕ. Возвращает код отказа (`E_*`) или `null`, если
   * действие legально прямо сейчас.
   *
   * ПОЧЕМУ ЭТО НЕ ВТОРОЕ ОПИСАНИЕ ПРАВИЛ. Это тот же `applyAction`: прогон идёт по
   * тем же обработчикам, результат выбрасывается, остаётся вердикт. Дублирования нет
   * ПО ПОСТРОЕНИЮ — не по договорённости и не по комментарию «зеркалит точно» (такой
   * комментарий у нас уже протух молча и стоил бесконечных отказов в интерфейсе).
   *
   * Зачем: редьюсер отвечает только постфактум, а интерфейсу нужно погасить кнопку и
   * назвать причину ДО действия, а автоматике (покадровые циклы, ИИ, драйверы) — не
   * издавать заведомо отвергаемый приказ. Раньше каждый такой потребитель переводил
   * правила руками, и переводы разъезжались.
   *
   * Границы, важные для вызывающего:
   *  · это вопрос ПРАВИЛ ИГРЫ. Сессия, `clientSeq`, идемпотентность живут в
   *    `@void/action-layer` и сюда не входят — «можно по правилам» ≠ «принято сервером»;
   *  · ответ относится к переданному состоянию. Клиент под туманом видит проекцию, и
   *    его вердикт — подсказка, а не решение: авторитет остаётся у сервера;
   *  · чистота: состояние не мутируется (внутри `applyAction` работа идёт на клоне),
   *    поэтому спрашивать можно сколько угодно и в любом порядке.
   */
  canApply(state: GameState, action: Action, ctx: Context): string | null {
    const out = this.apply(state, action, ctx, lazyDraft);
    return out.ok ? null : out.code;
  }

  /**
   * RULES-3. «Прошла бы вся эта ПОСЛЕДОВАТЕЛЬНОСТЬ?» — первый код отказа или `null`,
   * если проходит целиком. Каждый следующий приказ спрашивается по ЧЕРНОВИКУ, который
   * оставили предыдущие: состояние вызывающего не меняется (`applyAction` возвращает
   * новое, инвариант #2).
   *
   * Зачем отдельно от `canApply`. Автоматика издаёт не одиночные приказы, а связки:
   * авто-штурм — «встать на низкую орбиту → штурм». Штурм нелегален с дальней орбиты,
   * поэтому вопрос об одном лишь штурме вернёт `E_WRONG_ORBIT` про мир ДО первого
   * действия связки — и приказ не будет выдан никогда. Вопрос об одной лишь орбите
   * пропустит связку, у которой обречена вторая половина, и та применится: орбита
   * прошла, штурм отбит, и так каждое пробуждение. Без этого входа каждый драйвер
   * решал задачу сам и заводил свою копию правил — то, что RULES-1 закрывал.
   *
   * Пустая последовательность — `null` («нечему отказывать»): вызывающий сам решает,
   * издавать ли ничто.
   */
  canApplyAll(state: GameState, actions: readonly Action[], ctx: Context): string | null {
    let draft = state;
    for (const action of actions) {
      const out = this.apply(draft, action, ctx, draft === state ? lazyDraft : ownDraft);
      if (!out.ok) return out.code;
      draft = out.state;
    }
    return null;
  }

  /**
   * «ПОЧЕМУ число такое?» — конвейер хука, разобранный по вкладчикам: для каждого
   * запроса итог (`value`) и те подписчики, что его сдвинули (`steps`, модуль + «было →
   * стало»), в порядке манифеста. `null` — один из подписчиков бросил: разбор с дырой
   * выдал бы чужой итог за настоящий, поэтому отказ целиком (инвариант #4).
   *
   * Тот же принцип, что у `canApply` (RULES-1): это не второе описание правил, а те же
   * подписчики на том же `HandlerContext`, что видит обработчик, — итог совпадает с
   * `h.hook` по построению. Зачем: интерфейс показывает игроку атаку и скорость флота
   * С УЧЁТОМ технологий, фракции, героя и местности и называет, кто их поднял или
   * опустил. Сами надбавки — приватные константы модулей; переписанные в интерфейсе,
   * они разошлись бы с боем молча, при первой же правке баланса.
   *
   * Работает на клоне (как любой шаг), состояние вызывающего не меняется. Все запросы
   * идут одним шагом — один клон на пачку, а не на каждый конвейер.
   */
  traceHooks(state: GameState, queries: readonly HookQuery[], ctx: Context): HookTrace[] | null {
    const traces: HookTrace[] = [];
    const out = this.runStep(state, ctx, ctx.now, (h) => {
      for (const query of queries) {
        const steps: HookTraceStep[] = [];
        let value: unknown = query.base;
        for (const entry of this.hooks.get(query.name) ?? []) {
          const before = value;
          value = entry.fn(value, query.args ?? null, h);
          if (!Object.is(before, value)) steps.push({ module: entry.module, before, after: value });
        }
        traces.push({ name: query.name, base: query.base, value, steps });
      }
    });
    return out.ok ? traces : null;
  }

  /**
   * Advances the world clock to `ctx.now`, firing every scheduled event due in
   * between, in chronological (`at`, then `seq`) order. This is what makes the
   * game real-time: durations are scheduled events, and the server "sleeps"
   * until the next one (docs/architecture.md §4.1).
   *
   * Between consecutive event instants the kernel emits a `time.advanced`
   * { from, to } event covering that exact span, so modules accrue continuous
   * quantities (resource production) by formula rather than by ticking. The
   * spans are contiguous and cover [state.time, now], stopping after the atomic
   * step that ends the match. No later scheduled step may change a decided world.
   *
   * A scheduled event whose handler throws is dropped into `failures` (dead-
   * lettered) and the timeline keeps moving — the world never gets stuck.
   *
   * Сначала ход идёт одной копией мира (`advanceInPlace`): шаги правят её на месте, а
   * не копируют всё состояние каждый раз. Шаг отказал — копия выброшена, и тот же ход
   * идёт заново по шагу на копию (`advanceStepwise`), где отказ шага откатывается сам.
   */
  advanceTo(state: GameState, ctx: Context): AdvanceResult {
    if (ctx.now < state.time) {
      return { ok: false, code: 'E_TIME_BACKWARDS' };
    }
    if (state.match.status === 'ended') {
      return { ok: true, state, events: [], failures: [] };
    }
    return this.advanceInPlace(state, ctx) ?? this.advanceStepwise(state, ctx);
  }

  /**
   * Тот же ход, что у `advanceStepwise`, но на ОДНОЙ копии мира на весь вызов. Копия
   * всего состояния на каждый шаг была главной ценой шага: на FFA-20 к 22-му дню
   * состояние весит ~0,8 МБ, а шагов за кадр — десятки. Состояние вызывающего не
   * трогается (копия снимается один раз в начале, инвариант №2).
   *
   * Шаг здесь не откатить: прежнего мира уже нет. Поэтому первый же отказ шага
   * (`h.reject`, исключение, переполнение событий) возвращает `null`, и вызывающий
   * повторяет ход по шагу на копию — с тем же итогом, что был всегда, и с тем же
   * списком `failures`. В живых партиях шаги не отказывают, и повтор не случается.
   *
   * Чем шаг на месте мог бы разойтись с шагом на копии: копия шага разрывала общие
   * ссылки. Полезная нагрузка события, отданная наружу или в таймер, — тоже объект
   * обработчика, поэтому в конце шага нагрузки событий шага и его таймеров снимаются
   * копией, как их видел бы шаг на копии.
   */
  private advanceInPlace(state: GameState, ctx: Context): AdvanceResult | null {
    const draft = deepClone(state);
    if (draft.scheduled.length > 1) {
      draft.scheduled.sort((a, b) => a.at - b.at || a.seq - b.seq);
    }
    const events: DomainEvent[] = [];
    // Остановка, чей шаг ещё впереди: он идёт после событий, назначенных на тот же миг.
    let halt: number | null = null;
    let guard = 0;
    while (draft.match.status !== 'ended') {
      if (++guard > MAX_ADVANCE_STEPS) {
        return { ok: true, state: draft, events, failures: [], partial: true };
      }
      const next = earliestDue(draft.scheduled, ctx.now);
      if (next && next.at <= draft.time) {
        draft.scheduled.shift();
        const stepTime = Math.max(next.at, draft.time);
        const step = this.runOn(draft, ctx, stepTime, (h) => h.emit(next.type, next.payload), true);
        if (!step.ok) return null;
        events.push(...step.events);
        continue;
      }
      if (halt !== null) {
        const at = halt;
        halt = null;
        const step = this.runOn(draft, ctx, at, (h) => h.emit(TIME_STOPPED, { at }), true);
        if (!step.ok) return null;
        events.push(...step.events);
        continue;
      }
      const end = next ? next.at : ctx.now;
      if (!(end > draft.time)) break;
      const from = draft.time;
      const stop = this.stopWithin(draft, ctx, from, end);
      if (stop === undefined) return null;
      const to = stop ?? end;
      const span = this.runOn(draft, ctx, to, (h) => h.emit(TIME_ADVANCED, { from, to }), true);
      if (!span.ok) return null;
      events.push(...span.events);
      halt = stop;
      // Последний отрезок до `now` завершает ход, как и раньше: то, что его шаги поставили в
      // очередь на этот же миг, ждёт следующего хода. Отрезок с остановкой — не последний.
      if (!next && halt === null && draft.time >= ctx.now) break;
    }
    return { ok: true, state: draft, events, failures: [] };
  }

  /** The original advance: every step on its own clone, so a failing step is rolled
   *  back and dead-lettered. Runs when {@link advanceInPlace} meets a failing step. */
  private advanceStepwise(state: GameState, ctx: Context): AdvanceResult {
    // Normalize: ensure the scheduled array is (at, seq)-sorted so that
    // earliestDue is O(1).  After this initial sort the kernel's sorted
    // insert (binary-search splice) keeps the invariant for all new events.
    let committed: GameState =
      state.scheduled.length > 1
        ? {
            ...state,
            scheduled: [...state.scheduled].sort((a, b) => a.at - b.at || a.seq - b.seq),
          }
        : state;
    const events: DomainEvent[] = [];
    const failures: AdvanceFailure[] = [];
    // Остановка, чей шаг ещё впереди: он идёт после событий, назначенных на тот же миг.
    let halt: number | null = null;
    let guard = 0;

    while (committed.match.status !== 'ended') {
      if (++guard > MAX_ADVANCE_STEPS) {
        // Hit the per-call work bound before reaching `now`. Rather than discard the
        // (fully deterministic) progress made so far and wedge the room on every
        // retry, YIELD it as a partial advance: `committed` holds exactly the first
        // MAX_ADVANCE_STEPS steps in (at, seq) order, and the caller continues from
        // `committed.time`. A genuine same-instant runaway leaves `committed.time`
        // unmoved, which the caller detects (no progress) and surfaces — the kernel
        // just refuses to hang or to lose work.
        return { ok: true, state: committed, events, failures, partial: true };
      }

      const next = earliestDue(committed.scheduled, ctx.now);
      if (halt !== null && !(next && next.at <= committed.time)) {
        committed = this.stopStep(committed, ctx, halt, events, failures);
        halt = null;
        continue;
      }
      if (next) {
        // Accrue continuous time up to the event FIRST, then loop to re-read the
        // head. `accrue` emits `time.advanced`, whose handlers may legitimately
        // schedule new (possibly earlier) events — so the captured `next` must NOT
        // be carried across the accrue boundary, or we'd drop the fresher head and
        // dispatch a stale one (events out of (at, seq) order). Once accrued, the
        // head is due at the current instant and handled by the branch below.
        if (next.at > committed.time) {
          [committed, halt] = this.accrue(committed, ctx, next.at, events, failures);
          continue;
        }
        // Head is due now (at === committed.time): remove it (index 0 in sorted
        // order) before dispatch so a failing handler cannot wedge the timeline.
        // Clamp the step instant to the committed clock: an event stranded in the
        // PAST (a host that jumped the clock over it, or an old persisted state)
        // fires LATE, never rewinding time — a rewound step would re-accrue a span
        // the economy already settled.
        const stepTime = Math.max(next.at, committed.time);
        const base: GameState = {
          ...committed,
          scheduled: committed.scheduled.slice(1),
        };
        const step = this.runStep(base, ctx, stepTime, (h) => h.emit(next.type, next.payload));
        if (step.ok) {
          committed = step.state;
          events.push(...step.events);
        } else {
          failures.push({ at: stepTime, type: next.type, code: step.code });
          committed = { ...base, time: stepTime };
        }
        continue;
      }

      // No more due events — accrue the final span up to the target time. A `time.stop`
      // inside it ends the span early, and the loop goes on from there.
      if (ctx.now > committed.time) {
        [committed, halt] = this.accrue(committed, ctx, ctx.now, events, failures);
        if (halt !== null) continue;
      }
      break;
    }

    return { ok: true, state: committed, events, failures };
  }

  /** Emits a `time.advanced` span [committed.time, end] as one atomic step — or a shorter
   *  one up to a `time.stop`, whose instant comes back second: its `time.stopped` step runs
   *  once the events due on that instant have fired ({@link stopStep}). */
  private accrue(
    committed: GameState,
    ctx: Context,
    end: number,
    events: DomainEvent[],
    failures: AdvanceFailure[],
  ): [GameState, number | null] {
    const from = committed.time;
    const stop = this.stopWithin(committed, ctx, from, end);
    if (stop === undefined) failures.push({ at: from, type: TIME_STOP, code: 'E_INTERNAL' });
    const to = stop ?? end;
    const seg = this.runStep(committed, ctx, to, (h) => h.emit(TIME_ADVANCED, { from, to }));
    if (seg.ok) {
      events.push(...seg.events);
      return [seg.state, stop ?? null];
    }
    failures.push({ at: to, type: TIME_ADVANCED, code: seg.code });
    return [{ ...committed, time: to }, stop ?? null];
  }

  /** The `time.stopped` step of a stop at `at` ({@link TIME_STOP}). */
  private stopStep(
    committed: GameState,
    ctx: Context,
    at: number,
    events: DomainEvent[],
    failures: AdvanceFailure[],
  ): GameState {
    const step = this.runStep(committed, ctx, at, (h) => h.emit(TIME_STOPPED, { at }));
    if (step.ok) {
      events.push(...step.events);
      return step.state;
    }
    failures.push({ at, type: TIME_STOPPED, code: step.code });
    return committed;
  }

  /**
   * Миг внутри отрезка `(from, end]`, где мир надо остановить ({@link TIME_STOP}), или `null`,
   * если нигде. `undefined` — подписчик хука упал: ход на месте отдаёт работу пошаговому, а
   * тот записывает отказ и идёт без остановки (мир не застревает, инвариант №4).
   *
   * Подписчик видит мир на начало отрезка, а писать ему нечем: `emit`, `schedule`, `reject`
   * и кости здесь отказывают.
   */
  private stopWithin(
    state: GameState,
    ctx: Context,
    from: number,
    end: number,
  ): number | null | undefined {
    const entries = this.hooks.get(TIME_STOP);
    if (!entries) return null;
    const refuse = (): never => {
      throw new Rejection('E_READ_ONLY');
    };
    const h: HandlerContext = {
      state,
      ctx: ctx.now === from ? ctx : { ...ctx, now: from },
      rng: new AbsentRng(),
      emit: refuse,
      schedule: refuse,
      reject: refuse,
      hook: <T>(name: string, baseValue: T, args?: unknown): T => {
        let value: unknown = baseValue;
        for (const entry of this.hooks.get(name) ?? []) value = entry.fn(value, args ?? null, h);
        return value as T;
      },
      capability: <T>(name: string): T | undefined => this.capabilities.get(name) as T | undefined,
    };
    let at: unknown = Infinity;
    try {
      for (const entry of entries) at = entry.fn(at, { from, to: end }, h);
    } catch {
      return undefined;
    }
    return typeof at === 'number' && at > from && at <= end ? at : null;
  }

  /**
   * Runs one atomic unit of work on a clone of `base`: build the handler
   * context, run `run`, drain emitted events in deterministic FIFO order, then
   * commit (persist RNG progress, stamp `stepTime`). On any error nothing is
   * committed and a code is returned (fail-secure, no detail leak). RNG consumed
   * by a failed step is discarded with the clone — so a step is all-or-nothing.
   */
  private runStep(
    base: GameState,
    ctx: Context,
    stepTime: number,
    run: (h: HandlerContext) => void,
  ): StepResult {
    return this.runOn(deepClone(base), ctx, stepTime, run, false);
  }

  /**
   * The step itself, on `draft` IN PLACE. {@link runStep} hands it a fresh clone;
   * {@link advanceInPlace} hands it the one copy of the whole advance and sets
   * `snapshot`: the step's event payloads and its new timers' payloads are then
   * replaced by copies at the end, so later steps cannot reach them through a
   * reference the handler kept — as with a clone per step.
   */
  private runOn(
    draft: GameState,
    ctx: Context,
    stepTime: number,
    run: (h: HandlerContext) => void,
    snapshot: boolean,
  ): StepResult {
    // Кости шага. Их может НЕ БЫТЬ, и это законное состояние, а не порча: `visibleState`
    // ВЫРЕЗАЕТ поток RNG из проекции под туманом (клиент с ним прокрутил бы будущие бои
    // вперёд сервера), а сетевой клиент этот же кернел зовёт — через `canApply`, чтобы
    // погасить недоступные приказы. Раньше здесь было `new Rng(draft.rng)` до `try`, и
    // отсутствие костей давало не отказ, а TypeError НАРУЖУ — мимо fail-secure (инвариант
    // #4) и мимо всех, кто ждал `{ ok: false }`. У клиента это убивало цикл отрисовки
    // насмерть (карта замирала на первом же выделении флота), у сервера обрушило бы шаг.
    const rng = draft.rng === undefined ? new AbsentRng() : new Rng(draft.rng);
    const emitted: DomainEvent[] = [];
    const timers: ScheduledEvent[] = [];
    let processed = 0;

    // Handlers see the time of THIS step (the event/segment instant), not the
    // final advance target — so `ctx.now` and `state.time` always agree.
    const stepCtx: Context = ctx.now === stepTime ? ctx : { ...ctx, now: stepTime };

    const h: HandlerContext = {
      state: draft,
      ctx: stepCtx,
      rng,
      emit: (type, payload) => {
        emitted.push({ type, payload: payload ?? null });
      },
      schedule: (at, type, payload) => {
        // Fail-secure (invariant #4): a non-finite instant would corrupt the (at,seq)
        // sort (NaN defeats every comparison → an immortal zombie event the dead-
        // letter never sees) and break GameState JSON round-trips (NaN/Infinity →
        // null in JSONB). Reject the whole step atomically instead.
        if (!Number.isFinite(at)) {
          throw new Rejection('E_BAD_SCHEDULE');
        }
        // Clamp against THIS step's instant, not draft.time (which is only stamped
        // to stepTime at the end of runStep — during the handler it's still the
        // previous committed time, which would let an event land in the past).
        const safeAt = at < stepTime ? stepTime : at;
        const seq = draft.scheduleSeq++;
        const event: ScheduledEvent = { id: `evt:${seq}`, at: safeAt, type, payload: payload ?? null, seq };
        // Sorted insert keeps the array in (at, seq) order so earliestDue is O(1).
        const pos = scheduledInsertPos(draft.scheduled, safeAt, seq);
        draft.scheduled.splice(pos, 0, event);
        if (snapshot) timers.push(event);
      },
      hook: <T>(name: string, baseValue: T, args?: unknown): T => {
        const entries = this.hooks.get(name);
        if (!entries) {
          return baseValue; // No contributor → base default. Never a crash.
        }
        let value: unknown = baseValue;
        for (const entry of entries) {
          value = entry.fn(value, args ?? null, h);
        }
        return value as T;
      },
      capability: <T>(name: string): T | undefined => {
        return this.capabilities.get(name) as T | undefined;
      },
      reject: (code: string): never => {
        throw new Rejection(code);
      },
    };

    try {
      run(h);
      // Drain emitted events in deterministic FIFO order: `emitted` doubles as the
      // work queue (handlers may append while we walk), consumed by a read index —
      // O(1) per event where `shift()` re-indexed the whole tail (O(n²) worst case).
      let head = 0;
      while (head < emitted.length) {
        if (++processed > MAX_EVENTS_PER_STEP) {
          return { ok: false, code: 'E_EVENT_OVERFLOW' };
        }
        const event = emitted[head++]!;
        const subs = this.eventSubs.get(event.type);
        if (!subs) {
          continue; // Nobody listening → event harmlessly fades.
        }
        for (const sub of subs) {
          sub(event, h);
        }
      }
    } catch (err) {
      if (err instanceof Rejection) {
        return { ok: false, code: err.code };
      }
      // A10: any unexpected error becomes a safe rejection; no detail leaks out.
      return { ok: false, code: 'E_INTERNAL' };
    }

    // Косточек не было — не выдумываем их и на выходе: состояние остаётся ровно таким же
    // безрандомным, каким пришло (иначе проекция под туманом обзавелась бы потоком,
    // которого сервер ей не давал).
    if (draft.rng !== undefined) draft.rng = rng.getState();
    draft.time = stepTime;
    if (snapshot) {
      for (const timer of timers) timer.payload = deepClone(timer.payload);
      return {
        ok: true,
        state: draft,
        events: emitted.map((e) => ({ type: e.type, payload: deepClone(e.payload) })),
      };
    }
    return { ok: true, state: draft, events: emitted };
  }
}

/**
 * Кости, которых нет. Шаг на состоянии БЕЗ потока RNG (проекция под туманом — см.
 * `visibleState`) обязан отвечать вердиктом, а не падать: проверка правил, которая
 * до костей не дотягивается, честно даёт свой ответ, а та, что дотянулась, получает
 * ЧЕСТНЫЙ отказ `E_NO_RNG` вместо тихо подсунутого чужого потока. Подделывать поток
 * нельзя: чужие кости — это молча разошедшееся с сервером предсказание боя.
 *
 * Все броски идут через `nextUint32`, поэтому перекрыт ровно он. `nextInt` с пустым
 * диапазоном до броска не доходит и остаётся рабочим — это не бросок, а тождество.
 */
class AbsentRng extends Rng {
  constructor() {
    super({ a: 0, b: 0, c: 0, d: 0 });
  }
  override nextUint32(): number {
    throw new Rejection('E_NO_RNG');
  }
}

/** Builds a kernel from an ordered list of modules (order = priority). */
export function createKernel(modules: readonly GameModule[]): Kernel {
  return new Kernel(modules);
}
