/**
 * =============================================================================
 *  ONB-1 · Guide-mark (spotlight) engine — the reusable onboarding primitive.
 * =============================================================================
 *  A data-described chain of steps that walks a player around the live HUD:
 *  dim the screen, cut a hole over one element, float a hint bubble, and wait
 *  for the step's `advance` condition — a tap («Далее/Понятно»), a real game
 *  ACTION of a given type, or a game-STATE predicate turning true.
 *
 *  This file is DOM-FREE on purpose: the state machine takes screen rects from
 *  a host and hands back a view to paint, so it runs (and is unit-tested) in
 *  plain Node. The browser adapter lives in `spotlightDom.ts`; ONB-2/3 reuse
 *  BOTH (the same engine, the same overlay) — see docs/onboarding-roadmap.md.
 *
 *  Design rules that the tests pin:
 *   - advance only on the step's own condition (a `fleet.move` step ignores
 *     other actions; a `tap` step ignores actions entirely);
 *   - «Пропустить обучение» ends the WHOLE chain, at any step;
 *   - a missing target is graceful, never a crash — a `tap` step with no target
 *     to point at either skips (`optional`) or SAFE-STOPs (required); an
 *     `action`/`state` step keeps waiting for its condition, highlight or not;
 *   - re-query the selector every `refresh()` so a panel that re-renders its
 *     nodes (and moves/recreates the target) keeps the highlight glued to it.
 */
import type { DomainEvent } from '../../packages/shared-core/src/index';
import type { MapGesture } from '../../decisions/mapGestures';

/** A screen-space rectangle, as produced by `Element.getBoundingClientRect()`. */
export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** How a step hands control to the next one. */
export type StepAdvance =
  | { on: 'tap' } // player presses «Далее/Понятно»
  | { on: 'action'; type: string } // player issues a game action of this type
  | { on: 'state'; when: () => boolean }; // a game-state predicate becomes true

/** Which side of the target the hint bubble sits on (`auto` = host decides). */
export type Placement = 'top' | 'bottom' | 'left' | 'right' | 'auto';

/** One guide step, described by data. */
export interface SpotlightStep {
  id: string;
  /** Training simulation pauses while the player reads or finds this control. */
  holdClock?: boolean;
  onEvents?(events: readonly DomainEvent[]): void;
  /** Keep travel and incoming attacks visible at the act’s normal simulation speed. */
  watch?: boolean;
  /** Show the target ring first; the player can request the full instruction. */
  subtle?: boolean;
  instruction?: () => string;
  /** CSS selector of the element to highlight, or `null` for a centred bubble. */
  target: string | null;
  /** Live canvas target, in screen coordinates. Recomputed after camera movement. */
  anchor?: () => Rect | null;
  markerLabel?: () => string;
  /** Selector whose identity is created during play (for example a newly built fleet). */
  selector?: () => string | null;
  /** Bring the target back into view without issuing a game order. */
  reveal?: () => void;
  /** Bring the target into view on its own as the step starts, before it is looked for: a
   *  map point the player is not looking at yet (a star to read about) is shown, not hunted
   *  for. Camera only, never an order. */
  focus?: () => void;
  /** Live values of the copy's `{name}` slots (a duration taken from the game data). */
  vars?: () => Record<string, string | number>;
  /** Keep the instruction visible inside the build dossier. */
  inDialog?: boolean;
  /** Label for a new objective. Announce it on entry and keep the named objective accessible when folded. */
  objectiveLabel?: string;
  /** Allow hiding the hint while keeping progress tracking active. */
  collapsible?: boolean;
  /** Locale key (msgid) of the bubble copy — resolved through `t()` at paint. */
  copy: string;
  advance: StepAdvance;
  placement?: Placement;
  /** For a `tap` step whose target is absent: skip it instead of safe-stopping the
   *  tour. No effect on `action`/`state` steps — those always wait for their
   *  condition (their highlight is best-effort regardless). */
  optional?: boolean;
  /** Шаг-подсказка, которую надо попробовать руками: экран остаётся живым, хотя шаг
   *  закрывается кнопкой «Далее». Причины — `tourGate.ts`, правило 5. */
  hands?: boolean;
  /** Плитки жестов под строкой подсказки — анимация вместо описания жеста (UIX-8.1).
   *  Какие и в каком порядке, решает `decisions/mapGestures.ts`. */
  gestures?: readonly MapGesture[];
  /** Этап, к которому шаг относится (учебный полигон, TRN-2): несколько шагов составляют
   *  один этап §14.4. «Пропустить этап» уводит к первому шагу следующего этапа. Нет поля —
   *  обычное обучение без этапов. */
  stage?: string;
  /** Ключ локали названия этапа; без него — `training.stage.<stage>` учебного полигона. */
  stageTitle?: string;
  /** Запереть экран на цели этого шага: нажать можно ТОЛЬКО подсвеченное место.
   *  Ставится там, где цель и есть то, что просят нажать; шаги, где до места ещё надо
   *  добраться (выбрать флот, открыть панель), оставляют HUD свободным. Правила и
   *  причины — `tourGate.ts`. */
  gate?: boolean;
}

/** The snapshot the host paints for the current step. */
export interface SpotlightView {
  step: SpotlightStep;
  index: number; // 0-based position in the chain
  count: number; // total steps
  target: Rect | null; // located rect, or null (no target / not in DOM)
  /** Этап шага: его номер среди этапов цепочки и сколько их всего. Нет — шаг без этапа. */
  stage?: { id: string; index: number; count: number };
  /** Подсказка свёрнута игроком: оверлей не рисуется, остаётся кнопка «Подсказка»,
   *  а шаг по-прежнему засчитывается по делу. */
  collapsed: boolean;
}

/** The browser (or a fake, in tests) the engine drives. */
export interface SpotlightHost {
  /** Screen rect of the selector's element, or `null` when it is not present. */
  locate(selector: string): Rect | null;
  /** Paint the current view, or clear the overlay when passed `null`. */
  render(view: SpotlightView | null): void;
}

/** Why (and how far) a tour ended. Exactly one of the three flags is true. */
export interface TourResult {
  completed: boolean; // walked off the end of the chain
  skipped: boolean; // player pressed «Пропустить»
  stopped: boolean; // safe-stopped (a required target was missing)
  reachedStep: number; // furthest step index entered (-1 if none)
}

export type TourEnd = (result: TourResult) => void;

export interface TourObserver {
  enter(step: SpotlightStep, index: number): void;
  skipStage(): void;
}

/**
 * The step machine. Construct with a chain + a host; `start()` it, then feed it
 * `tap()`, `notifyAction(type)` and `refresh()` (the last one also polls `state`
 * advances and re-locates the target so the highlight survives re-renders).
 */
export class SpotlightTour {
  private i = -1;
  private reached = -1;
  private running = false;
  private folded = false;
  /** Этапы цепочки по порядку первого появления. */
  private readonly stages: string[] = [];

  constructor(
    private readonly steps: readonly SpotlightStep[],
    private readonly host: SpotlightHost,
    private readonly onEnd?: TourEnd,
    private readonly observer?: TourObserver,
  ) {
    for (const step of steps) if (step.stage !== undefined && !this.stages.includes(step.stage)) this.stages.push(step.stage);
  }

  get active(): boolean {
    return this.running;
  }

  get holdsClock(): boolean {
    return this.running && !this.folded && this.current.holdClock === true;
  }

  /** Current step index (0-based), or -1 before `start()` / after the end. */
  get index(): number {
    return this.running ? this.i : -1;
  }

  /** Этап текущего шага; нет — тур не идёт или шаг без этапа (сценарий полигона, TRN-3). */
  get stage(): string | undefined {
    return this.running ? this.current.stage : undefined;
  }


  /** Begin at step `from` (the first by default). An empty chain finishes immediately. */
  start(from = 0): void {
    if (this.running) return;
    if (this.steps.length === 0) {
      this.end({ completed: true, skipped: false, stopped: false, reachedStep: -1 });
      return;
    }
    this.running = true;
    this.enter(Math.min(Math.max(0, Math.trunc(from) || 0), this.steps.length - 1));
  }

  /** «Далее/Понятно» — advances a `tap` step; ignored otherwise. Свёрнутая подсказка
   *  кнопки не показывает, поэтому и не листается. */
  tap(): void {
    if (this.running && !this.folded && this.current.advance.on === 'tap') this.next();
  }

  /** «Пропустить этап» — к первому шагу следующего этапа; за последним — конец обучения
   *  как пройденного (игрок дошёл до конца цепочки). У шага без этапа — как «Далее». */
  skipStage(): void {
    if (!this.running) return;
    try { this.observer?.skipStage(); } catch { /* Observation never blocks the guide. */ }
    const stage = this.current.stage;
    let j = this.i + 1;
    while (stage !== undefined && j < this.steps.length && this.steps[j]!.stage === stage) j++;
    if (j >= this.steps.length) {
      this.end({ completed: true, skipped: false, stopped: false, reachedStep: this.reached });
      return;
    }
    this.enter(j);
  }

  /** «Свернуть» — убрать подсказку с экрана, не прерывая обучения. */
  collapse(): void {
    if (!this.running) return;
    this.folded = true;
    this.paint();
  }

  /** «Подсказка» — показать свёрнутую подсказку снова. */
  reopen(): void {
    if (!this.running) return;
    this.folded = false;
    this.paint();
  }

  /** A game action fired — advances a matching `action` step. */
  notifyAction(type: string): void {
    if (!this.running) return;
    const adv = this.current.advance;
    if (adv.on === 'action' && adv.type === type) this.next();
  }

  /**
   * Re-locate the current target and repaint; also polls a `state` advance. The
   * host calls this on its animation frame / on DOM mutations / on resize, so
   * the highlight tracks a re-rendered node and state steps advance on their own.
   */
  refresh(): void {
    if (!this.running) return;
    if (this.current.advance.on === 'state' && this.current.advance.when()) {
      this.next();
      return;
    }
    this.paint();
  }

  /** «Пропустить обучение» — ends the whole chain from any step. */
  skip(): void {
    if (this.running)
      this.end({ completed: false, skipped: true, stopped: false, reachedStep: this.reached });
  }

  // --- internals -------------------------------------------------------------

  private get current(): SpotlightStep {
    // `i` is only ever set by enter(), which bounds it to a real step before use
    return this.steps[this.i]!;
  }

  /** Move onto step `i`, resolving its target (or skipping/stopping if absent). */
  private enter(i: number): void {
    this.i = i;
    if (i > this.reached) this.reached = i;
    const step = this.current;
    try { this.observer?.enter(step, i); } catch { /* Observation never blocks the guide. */ }
    if (step.objectiveLabel || step.holdClock) this.folded = false;
    step.focus?.();
    // A step whose selector isn't in the DOM right now can't be highlighted. For a
    // `tap` step there's nothing to wait for BUT the (missing) target, so `optional`
    // slides past it and a required one safe-stops (never a hole over nothing, never
    // a throw). An `action`/`state` step must still WAIT for its condition — the
    // highlight is best-effort, so it just paints a bubble and re-queries the target
    // each refresh (a panel that renders its node a frame later is picked up then).
    if (
      step.advance.on === 'tap' &&
      (step.target !== null || step.selector !== undefined || step.anchor !== undefined) &&
      this.targetRect(step) === null
    ) {
      if (step.optional) {
        this.next();
        return;
      }
      this.end({ completed: false, skipped: false, stopped: true, reachedStep: this.reached });
      return;
    }
    // A `state` step may already be satisfied on arrival — honour it at once.
    if (step.advance.on === 'state' && step.advance.when()) {
      this.next();
      return;
    }
    this.paint();
  }

  /** Advance to the next step, or finish when the chain is exhausted. */
  private next(): void {
    if (this.i + 1 >= this.steps.length) {
      this.end({ completed: true, skipped: false, stopped: false, reachedStep: this.reached });
      return;
    }
    this.enter(this.i + 1);
  }

  private targetRect(step: SpotlightStep): Rect | null {
    const selector = step.selector?.() ?? step.target;
    return step.anchor?.() ?? (selector === null ? null : this.host.locate(selector));
  }

  private paint(): void {
    const step = this.current;
    const target = this.targetRect(step);
    const stage =
      step.stage === undefined
        ? undefined
        : { id: step.stage, index: this.stages.indexOf(step.stage), count: this.stages.length };
    this.host.render({
      step,
      index: this.i,
      count: this.steps.length,
      target,
      ...(stage ? { stage } : {}),
      collapsed: this.folded,
    });
  }

  private end(result: TourResult): void {
    this.running = false;
    this.folded = false;
    this.i = -1;
    this.host.render(null);
    this.onEnd?.(result);
  }
}

// --- pure geometry (shared by the DOM adapter, kept here so it's tested) ------

export interface Viewport {
  width: number;
  height: number;
}

/**
 * The four dim panels that frame a highlighted rect (padded by `pad`), in
 * order [top, bottom, left, right]. Together they cover the whole viewport
 * EXCEPT the padded target, so the element shows (and stays clickable) through
 * the gap — a cut-out built from four solid rects rather than a real hole.
 */
export function frameRects(target: Rect, vp: Viewport, pad = 6): Rect[] {
  const l = Math.max(0, target.left - pad);
  const tp = Math.max(0, target.top - pad);
  const r = Math.min(vp.width, target.left + target.width + pad);
  const b = Math.min(vp.height, target.top + target.height + pad);
  return [
    { left: 0, top: 0, width: vp.width, height: tp }, // above
    { left: 0, top: b, width: vp.width, height: Math.max(0, vp.height - b) }, // below
    { left: 0, top: tp, width: l, height: Math.max(0, b - tp) }, // left of
    { left: r, top: tp, width: Math.max(0, vp.width - r), height: Math.max(0, b - tp) }, // right of
  ];
}

export type Arrow = 'up' | 'down' | 'left' | 'right' | 'none';

export interface BubblePlacement {
  left: number;
  top: number;
  arrow: Arrow;
}

/**
 * Where to put the hint bubble and which way its arrow points. With no target
 * the bubble is centred (no arrow). `auto` picks the side with the most room
 * (below unless the target hugs the bottom); an explicit side is honoured but
 * still clamped fully on-screen.
 */
export function placeBubble(
  target: Rect | null,
  vp: Viewport,
  bubble: { width: number; height: number },
  placement: Placement = 'auto',
  gap = 14,
): BubblePlacement {
  const clampX = (x: number): number => Math.max(gap, Math.min(x, vp.width - bubble.width - gap));
  const clampY = (y: number): number => Math.max(gap, Math.min(y, vp.height - bubble.height - gap));
  if (!target) {
    return {
      left: clampX((vp.width - bubble.width) / 2),
      top: clampY((vp.height - bubble.height) / 2),
      arrow: 'none',
    };
  }
  const cx = target.left + target.width / 2;
  const cy = target.top + target.height / 2;
  const below = target.top + target.height;
  const side =
    placement === 'auto'
      ? below + gap + bubble.height <= vp.height
        ? 'bottom'
        : 'top'
      : placement;
  switch (side) {
    case 'top':
      return {
        left: clampX(cx - bubble.width / 2),
        top: clampY(target.top - gap - bubble.height),
        arrow: 'down',
      };
    case 'left':
      return {
        left: clampX(target.left - gap - bubble.width),
        top: clampY(cy - bubble.height / 2),
        arrow: 'right',
      };
    case 'right':
      return {
        left: clampX(target.left + target.width + gap),
        top: clampY(cy - bubble.height / 2),
        arrow: 'left',
      };
    case 'bottom':
    default:
      return { left: clampX(cx - bubble.width / 2), top: clampY(below + gap), arrow: 'up' };
  }
}

/**
 * Where the «Подсказка» button moves when it covers the step's target: the top edge of
 * its new place, above the target if it fits there, else below it. `null` — it covers
 * nothing and stays where the stylesheet puts it. Only the top edge is ever set: the
 * phone pins the button by `top`, and a `bottom` set beside it stretched the button over
 * half the screen (owner's report 2026-12-03).
 */
export function chipShift(
  chip: Rect,
  target: Rect,
  viewportHeight: number,
  gap = 8,
): number | null {
  const covers =
    chip.left < target.left + target.width &&
    chip.left + chip.width > target.left &&
    chip.top < target.top + target.height &&
    chip.top + chip.height > target.top;
  if (!covers) return null;
  const above = target.top - gap - chip.height;
  if (above >= 0) return above;
  return Math.min(target.top + target.height + gap, Math.max(0, viewportHeight - chip.height));
}
