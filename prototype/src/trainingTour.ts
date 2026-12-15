/** Sector Zero: short instructions over actual controls, followed by real world results.
 * Stage skipping and folding remain available; the guide never issues orders for the player. */
import {
  trainingAssaultStarted,
  trainingCourse,
  trainingRecruits,
  trainingFleet,
  trainingGridDone,
  trainingTroopsReady,
  type TrainingFleetRole,
} from '../../decisions/trainingGuide';
import {
  fleetGone,
  hullMending,
  owns,
  productionGrew,
  shipBuilt,
  squadronHome,
  trainingWon,
  type TrainingBaseline,
  type TrainingStage,
} from '../../decisions/trainingStages';
import {
  hullFraction,
  type GameData,
  type GameState,
  type PlayerId,
} from '../../packages/shared-core/src/index';
import { unitOrderRoom } from '../../packages/shared-core/src/state/construction';
import type { Rect, SpotlightStep, StepAdvance } from './spotlight';

export interface TrainingTourUi {
  mobile: boolean;
  visible(selector: string): boolean;
  productionCount?(): number;
  selectedWorld(): string | null;
  selectedFleet(): string | null;
  intent(kind: string): boolean;
  anchor(target: string): Rect | null;
  /** The hangar badge of a world or a carrier (`spot` is its id), as drawn this frame. */
  hangar(spot: string): Rect | null;
  /** The squadron picked on the map, if any. */
  selectedSquadron(): string | null;
  fleetSelector(role: TrainingFleetRole): string | null;
  /** Camera/panel navigation only: never an order or a change to the game state. */
  show(target: string): void;
}
export interface TrainingTourDeps {
  world: () => GameState;
  me: PlayerId;
  data: GameData;
  baseline: TrainingBaseline;
  ui: TrainingTourUi;
  /** Соединение противника уже введено сценарием (TRN-3): патруль, которого ещё не было,
   *  этап «Бой» не засчитывает. Нет — считаем, что всё на карте с начала. */
  introduced?: (fleetId: string) => boolean;
}

/** «Построить» мира: кнопка карточки на ПК или её копия в нижней полосе листа телефона. */
const BUILD_OPEN = '[data-act="openbuild"], [data-lift="openbuild"]';
/** Линия окна производства. На телефоне каталог другой линии закрывает список линий —
 *  тогда подсвечивается «←», и следующим кадром уже видна нужная линия. */
const LANE = (lane: string) => `#constructor [data-pw-lane="${lane}"], #constructor .pw-lane-back`;

const step = (
  stage: TrainingStage,
  id: string,
  target: string | null,
  advance: StepAdvance,
  extra: Partial<SpotlightStep> = {},
): SpotlightStep => ({
  id: `${stage}.${id}`,
  stage,
  target,
  copy: `training.guide.${stage}.${id}`,
  advance,
  collapsible: true,
  holdClock: target !== null,
  ...extra,
});

/** Шаги окна «Производство»: открыть окно, линию, раздел линии; заказать здание; закрыть. */
function productionSteps(ui: TrainingTourUi) {
  const state = (when: () => boolean): StepAdvance => ({ on: 'state', when });
  const action = (type: string): StepAdvance => ({ on: 'action', type });
  const visible = (selector: string) => state(() => ui.visible(selector));
  // Юниты заказывают в окне «Построить» (UIX-10.12): «i» мира только сообщает, вкладок
  // с каталогами в нём нет. Шаг открывает окно, второй — линию, третий — раздел линии
  // (линия открывается на разделе, где игрок был в прошлый раз).
  const yard = (stage: TrainingStage, id: string, main: 'ships' | 'infantry', unit: string) => {
    const lane = main === 'ships' ? 'ships' : 'mobilization';
    const listed = `#constructor.show [data-cnhull="${unit}"]`;
    return [
      step(stage, `${id}-yard`, BUILD_OPEN, visible('#constructor.show'), {
        copy: 'onb.guide.build.yard',
      }),
      step(
        stage,
        id,
        LANE(lane),
        state(() => ui.visible(listed) || ui.visible(`#constructor .pw-catalog[data-lane="${lane}"]`)),
        { copy: `onb.guide.yard.${main}` },
      ),
      step(stage, `${id}-section`, `#constructor [data-ctab="${main}"]`, visible(listed), {
        copy: `onb.guide.yard.${main}`,
      }),
    ];
  };
  const close = (stage: TrainingStage, id: string) =>
    step(
      stage,
      id,
      '#constructor .cn-close',
      state(() => !ui.visible('#constructor.show')),
      { copy: 'training.guide.catalog-close' },
    );
  const building = (stage: TrainingStage, id: string, type: string, upgrade = false) => [
    step(stage, `${id}-catalog`, BUILD_OPEN, visible('#constructor.show'), {
      copy: 'training.guide.build.catalog',
    }),
    step(stage, `${id}-lane`, LANE('buildings'), visible('#constructor.show [data-bwtab]'), {
      copy: 'onb.guide.yard.buildings',
    }),
    step(
      stage,
      `${id}-all`,
      '#constructor [data-bwtab="*"]',
      visible(`#constructor [data-bw-${upgrade ? 'up' : 'go'}="${type}"]`),
      { copy: 'training.guide.build.all' },
    ),
    step(
      stage,
      `${id}-order`,
      `#constructor [data-bw-${upgrade ? 'up' : 'go'}="${type}"]`,
      action(upgrade ? 'building.upgrade' : 'building.construct'),
      { copy: `training.guide.build.${type}` },
    ),
    close(stage, `${id}-close`),
  ];
  return { yard, close, building };
}

/**
 * Шаги листа телефона: «Сведения» раскрывают окно сведений, а шаг с плиткой приказа сперва
 * просит его закрыть (окно прячет ряд приказов, `14-details-window.css`). На ПК листа нет —
 * шагов тоже. Вынесено из `buildTrainingTour` (SLIM-6: функция из бюджета режется, когда её
 * трогает фича).
 */
function sheetSteps(ui: TrainingTourUi) {
  const state = (when: () => boolean): StepAdvance => ({ on: 'state', when });
  const visible = (selector: string) => state(() => ui.visible(selector));
  const details = (stage: TrainingStage, id: string) =>
    ui.mobile
      ? [
          step(
            stage,
            id,
            '#mobile-sheet [data-mobile="details"]',
            state(() => ui.intent('details')),
            { copy: 'training.guide.details' },
          ),
        ]
      : [];
  // При свёрнутом листе шаг проходит сам: условие уже выполнено.
  const orders = (stage: TrainingStage, id: string) =>
    ui.mobile
      ? [
          step(
            stage,
            `${id}-orders`,
            '#mobile-sheet .mobile-close',
            state(() => !ui.intent('details')),
            { copy: 'training.guide.orders' },
          ),
        ]
      : [];
  const commands = (stage: TrainingStage, id: string, command: string) =>
    ui.mobile
      ? [
          ...orders(stage, id),
          step(stage, id, '[data-cmd="more"]', visible(`[data-cmd="${command}"]`), {
            copy: 'training.guide.commands',
          }),
        ]
      : [];
  return { details, orders, commands };
}

function worldSelectionStep(ui: TrainingTourUi, stage: TrainingStage, id: string, planet: string): SpotlightStep {
  return step(
    stage,
    id,
    null,
    { on: 'state', when: () => ui.selectedWorld() === planet },
    {
      anchor: () => ui.anchor(planet),
      reveal: () => ui.show(`world:${planet}`),
      holdClock: true,
      copy: `training.guide.world.${planet}`,
    },
  );
}

function trainingAssaultSteps(ui: TrainingTourUi, stage: TrainingStage, id: string, planet: string, started: () => boolean): SpotlightStep[] {
  const state = (when: () => boolean): StepAdvance => ({ on: 'state', when });
  return [
    step(stage, `${id}-aim`, '[data-cmd="attack"]', state(() => ui.intent('assault') || started()),
      { copy: 'training.guide.assault.land' }),
    step(stage, `${id}-target`, null, state(() => started() || ui.intent(`assault-picked:${planet}`)),
      { copy: 'hint.pick-assault', anchor: () => ui.anchor(planet), focus: () => ui.show(planet), reveal: () => ui.show(planet), holdClock: true }),
    ...(ui.mobile ? [step(stage, `${id}-send`, '[data-cmd="mobile-send"]', state(started),
      { copy: 'training.guide.send' })] : []),
  ];
}

export function buildTrainingTour(d: TrainingTourDeps): SpotlightStep[] {
  const { me, data, baseline: b, ui } = d;
  const state = (when: () => boolean): StepAdvance => ({ on: 'state', when });
  const action = (type: string): StepAdvance => ({ on: 'action', type });
  const f = (role: TrainingFleetRole) => trainingFleet(d.world(), me, role);
  const has = (id: string) => owns(d.world(), me, id);
  const visible = (selector: string) => state(() => ui.visible(selector));
  const { yard, close, building } = productionSteps(ui);

  const fleet = (stage: TrainingStage, id: string, role: TrainingFleetRole) =>
    step(
      stage,
      id,
      null,
      state(() => !!f(role) && ui.selectedFleet() === f(role)!.id),
      {
        selector: () => ui.fleetSelector(role),
        reveal: () => ui.show(`fleet:${role}`),
        holdClock: true,
        copy: `training.guide.fleet-role.${role}`,
      },
    );
  const { details, orders, commands } = sheetSteps(ui);
  const at = (role: TrainingFleetRole, planet: string) =>
    !!f(role) && f(role)!.location === planet && !f(role)!.movement && !f(role)!.battleId;
  // Доля корпуса героя на входе в шаг «Ремонт»: проверку зовут только у текущего шага,
  // поэтому первый вызов и есть вход. Флота нет — шаг не держит тур.
  let mendFrom: number | null = null;
  const mending = (): boolean => {
    const hero = f('hero');
    if (!hero) return true;
    const share = hullFraction(hero, data);
    mendFrom ??= share;
    return hullMending(share, mendFrom);
  };
  const route = (
    stage: TrainingStage,
    id: string,
    role: TrainingFleetRole,
    planet: string,
    arrived: () => boolean,
  ) => [
    fleet(stage, `${id}-fleet`, role),
    ...orders(stage, id),
    step(
      stage,
      `${id}-move`,
      '[data-cmd="move"]',
      state(() => ui.intent('move') || trainingCourse(f(role), planet)),
      { copy: 'training.guide.move' },
    ),
    step(
      stage,
      `${id}-course`,
      null,
      state(() => trainingCourse(f(role), planet) || ui.intent(`picked:${planet}`)),
      {
        anchor: () => ui.anchor(planet),
        reveal: () => ui.show(planet),
        holdClock: true,
        copy: `training.guide.course.${planet}`,
      },
    ),
    ...(ui.mobile
      ? [
          step(
            stage,
            `${id}-send`,
            '[data-cmd="mobile-send"]',
            state(() => trainingCourse(f(role), planet)),
            { copy: 'training.guide.send' },
          ),
        ]
      : []),
    step(stage, id, null, state(arrived), { reveal: () => ui.show(planet) }),
    ...(role === 'hero' ? [fleet(stage, `${id}-arrived-fleet`, role)] : []),
  ];
  const troops = (stage: TrainingStage, id: string, n: number) => [
    fleet(stage, `${id}-fleet`, 'hero'),
    ...commands(stage, `${id}-commands`, 'troops'),
    step(
      stage,
      `${id}-menu`,
      '[data-cmd="troops"]',
      visible('[data-cmd="tmax"][data-unit="heavy_infantry"]'),
      { copy: 'training.guide.load.menu' },
    ),
    step(
      stage,
      `${id}-amount`,
      '[data-cmd="tmax"][data-unit="heavy_infantry"][data-dir="1"]',
      state(() => ui.intent('troops-ready')),
      { copy: 'training.guide.load.amount' },
    ),
    step(stage, `${id}-confirm`, '[data-cmd="tok"]', action('army.load'), {
      copy: 'training.guide.load.confirm',
    }),
    step(
      stage,
      id,
      null,
      state(() => trainingTroopsReady(f('hero'), n)),
    ),
  ];
  const assault = (stage: TrainingStage, id: string, planet: string): SpotlightStep[] => {
    const bombard: SpotlightStep[] =
      planet === 'target'
        ? [
            step(
              stage,
              `${id}-bombard`,
              '[data-cmd="bombard"]:not(.on)',
              state(() => {
                return !!f('hero')?.bombarding || has(planet);
              }),
              { copy: 'training.guide.assault.bombard' },
            ),
            step(
              stage,
              `${id}-bombard-wait`,
              null,
              state(
                () =>
                  has(planet) ||
                  !d.world().planets[planet]?.buildings.some((b) => b.type === 'fort'),
              ),
              { copy: 'training.guide.assault.bombard-wait' },
            ),
            step(
              stage,
              `${id}-bombard-stop`,
              '[data-cmd="bombard"].on',
              state(() => !f('hero')?.bombarding),
              { copy: 'training.guide.assault.bombard-stop' },
            ),
          ]
        : [];
    return [
      ...route(stage, `${id}-orbit`, 'hero', planet, () => at('hero', planet)),
      ...orders(stage, id),
      ...bombard,
      ...trainingAssaultSteps(ui, stage, id, planet, () => trainingAssaultStarted(d.world(), me, 'hero', planet)),
      step(
        stage,
        id,
        null,
        state(() => has(planet)),
        { reveal: () => ui.show(planet) },
      ),
    ];
  };
  return [
    worldSelectionStep(ui, 'prep', 'base', 'base'),
    ...details('prep', 'details'),
    fleet('prep', 'fleet', 'hero'),
    worldSelectionStep(ui, 'economy', 'base', 'base'),
    ...details('economy', 'details'),
    ...building('economy', 'mine', 'mine', true),
    step(
      'economy',
      'mine',
      null,
      state(() => productionGrew(d.world(), me, b, data)),
    ),
    ...yard('economy', 'catalog', 'ships', 'cruiser'),
    step('economy', 'ship-select', '#constructor [data-cnhull="cruiser"]', visible('#constructor.pw-fitting-open [data-cnhull="cruiser"].on'), { copy: 'onb.guide.build.equip' }),
    step('economy', 'ship-order', '#constructor [data-cnbuild]', action('unit.build')),
    close('economy', 'ship-close'),
    step(
      'economy',
      'ship',
      null,
      state(() => shipBuilt(d.world(), me, b)),
    ),
    ...(ui.mobile
      ? [
          step(
            'research',
            'more',
            '[data-phone-tab="more"]',
            visible('[data-phone-tab="science"], [data-phone-more="science"]'),
          ),
        ]
      : []),
    step(
      'research',
      'open',
      '#holo-tech, #rail-tech, [data-phone-tab="science"], [data-phone-more="science"]',
      visible('#tech.show'),
    ),
    step(
      'research',
      'space',
      '#tech [data-ttab="space"]',
      visible('#tech [data-tech="orbital_defense_grid"]'),
    ),
    step(
      'research',
      'node',
      '#tech [data-tech="orbital_defense_grid"]',
      visible('#tech [data-go="orbital_defense_grid"]'),
    ),
    step(
      'research',
      'order',
      '#tech [data-go="orbital_defense_grid"]',
      state(
        () =>
          trainingGridDone(d.world(), me) ||
          d
            .world()
            .players[me]?.technologies?.active?.some(
              (t) => t.technology === 'orbital_defense_grid',
            ) === true,
      ),
    ),
    step(
      'research',
      'grid',
      '#tech [data-tech="orbital_defense_grid"]',
      state(() => trainingGridDone(d.world(), me)),
      { holdClock: false },
    ),
    step(
      'research',
      'close',
      '#tech .tw-close',
      state(() => !ui.visible('#tech.show')),
    ),
    ...route('expand', 'neutral', 'support', 'neutral', () => at('support', 'neutral')),
    fleet('expand', 'land-fleet', 'support'),
    ...orders('expand', 'land'),
    ...trainingAssaultSteps(ui, 'expand', 'land', 'neutral', () => trainingAssaultStarted(d.world(), me, 'support', 'neutral')),
    step('expand', 'landed', null, state(() => has('neutral')),
      { copy: 'training.guide.expand.neutral', reveal: () => ui.show('neutral') }),
    step('missions', 'open', '[data-missions]', visible('#missionpanel:not([hidden])')),
    step(
      'missions',
      'close',
      '[data-missions]',
      state(() => !ui.visible('#missionpanel:not([hidden])')),
    ),
    ...route('missions', 'beacon', 'support', 'station', () => has('station')),
    fleet('fleet', 'select', 'support'),
    ...commands('fleet', 'split-commands', 'split'),
    step('fleet', 'split-open', '[data-cmd="split"]', visible('#splitdlg')),
    step(
      'fleet',
      'split-count',
      '#splitdlg [data-sx="inc"][data-n="1"]',
      visible('#splitdlg [data-sx="confirm"]:not(:disabled)'),
    ),
    step('fleet', 'split', '#splitdlg [data-sx="confirm"]', action('fleet.split')),
    ...commands('fleet', 'merge-commands', 'merge'),
    step(
      'fleet',
      'merge-open',
      '[data-cmd="merge"]',
      state(() => ui.intent('merge')),
    ),
    step(
      'fleet',
      'merge',
      null,
      ui.mobile ? state(() => ui.intent('merge-confirm')) : action('fleet.merge'),
      {
        holdClock: true,
        anchor: () => ui.anchor('fleet:support'),
        reveal: () => ui.show('station'),
      },
    ),
    ...(ui.mobile
      ? [
          step('fleet', 'merge-send', '[data-cmd="mobile-send"]', action('fleet.merge'), {
            copy: 'training.guide.send',
          }),
        ]
      : []),
    ...route(
      'battle',
      'patrol',
      'hero',
      'open_reach',
      () => (d.introduced?.('p2_patrol') ?? true) && fleetGone(d.world(), 'p2_patrol'),
    ),
    ...commands('battle', 'hero-commands', 'cast'),
    step('battle', 'hero-open', '[data-cmd="cast"]', visible('[data-cmd="castdo"]')),
    step('battle', 'hero', '[data-cmd="castdo"]:not(:disabled)', action('hero.ability')),
    ...route('retreat', 'battle', 'hero', 'target', () => !!f('hero')?.battleId),
    ...details('retreat', 'details'),
    step('retreat', 'window', '[data-act="openbattle"]', visible('#battlewin.show')),
    step(
      'retreat',
      'open',
      '[data-battle-retreat]:not(:disabled)',
      state(() => ui.intent('retreat')),
    ),
    step('retreat', 'retreat', null, action('fleet.retreat'), {
      holdClock: true,
      anchor: () => ui.anchor('open_reach'),
      reveal: () => ui.show('open_reach'),
    }),
    step(
      'retreat',
      'safe',
      null,
      state(() => at('hero', 'open_reach')),
    ),
    ...route('retreat', 'base', 'hero', 'base', () => at('hero', 'base')),
    ...details('retreat', 'repair-details'),
    // Ремонта за металл больше нет (заказ владельца 2026-11-01): у дока корпус чинится сам.
    // Шаг подсвечивает полосу корпуса и ждёт, пока она подрастёт, — часы идут.
    step('retreat', 'repair', '[data-stat="hull"]', state(mending), { holdClock: false }),
    fleet('carrier', 'select', 'carrier'),
    ...carrierStrikeSteps(d, details, orders),
    ...troops('assault', 'load', 2),
    ...assault('assault', 'outpost', 'outpost'),
    worldSelectionStep(ui, 'fortify', 'outpost', 'outpost'),
    ...details('fortify', 'details'),
    ...building('fortify', 'fort', 'fort'),
    ...building('fortify', 'defense', 'orbital_aa'),
    step(
      'fortify',
      'build',
      null,
      state(
        () =>
          has('outpost') &&
          ['fort', 'orbital_aa'].every((type) =>
            d.world().planets.outpost?.buildings.some((x) => x.type === type),
          ) &&
          (d.world().planets.outpost?.garrison ?? []).some((u) => u.count > 0),
      ),
    ),
    ...route(
      'finale',
      'rally-support',
      'support',
      'base',
      () => at('support', 'base') || !f('support'),
    ),
    ...route('finale', 'rally-hero', 'hero', 'base', () => at('hero', 'base')),
    worldSelectionStep(ui, 'finale', 'base', 'base'),
    ...details('finale', 'details'),
    ...yard('finale', 'catalog', 'infantry', 'heavy_infantry'),
    step('finale', 'recruit-select', '#constructor [data-cnhull="heavy_infantry"]', visible('#constructor.pw-fitting-open [data-cnhull="heavy_infantry"].on'), { copy: 'onb.guide.build.hire' }),
    ...trainingRecruitSteps(d),
    close('finale', 'recruit-close'),
    step(
      'finale',
      'recruit-wait',
      null,
      state(() =>
        (d.world().planets.base?.garrison ?? []).some(
          (u) => u.unit === 'heavy_infantry' && u.count >= 8,
        ),
      ),
    ),
    ...troops('finale', 'load', 8),
    ...assault('finale', 'target', 'target'),
    step(
      'finale',
      'result',
      null,
      state(() => trainingWon(d.world(), me)),
    ),
  ];
}

/**
 * «Носитель»: курс к точке на трассе, остановка, эскадра в трюме — значком ангара у плашки
 * носителя (UIX-10.14), удар по посту и возвращение эскадры. Вынесено из `buildTrainingTour`
 * (SLIM-6: функция из бюджета режется, когда её трогает фича).
 */
function carrierStrikeSteps(
  d: TrainingTourDeps,
  details: (stage: TrainingStage, id: string) => SpotlightStep[],
  orders: (stage: TrainingStage, id: string) => SpotlightStep[],
): SpotlightStep[] {
  const { me, ui } = d;
  const state = (when: () => boolean): StepAdvance => ({ on: 'state', when });
  const action = (type: string): StepAdvance => ({ on: 'action', type });
  const f = (role: TrainingFleetRole) => trainingFleet(d.world(), me, role);
  return [
  ...orders('carrier', 'move'),
  step(
    'carrier',
    'move',
    '[data-cmd="move"]',
    state(() => ui.intent('move')),
  ),
  step(
    'carrier',
    'position',
    null,
    state(() => ui.intent('carrier-course')),
    {
      holdClock: true,
      anchor: () => ui.anchor('carrier-edge'),
      reveal: () => ui.show('carrier-edge'),
    },
  ),
  ...(ui.mobile
    ? [
        step(
          'carrier',
          'send',
          '[data-cmd="mobile-send"]',
          state(() => !!f('carrier')?.movement || !!f('carrier')?.edge),
        ),
      ]
    : []),
  step(
    'carrier',
    'arrive',
    null,
    state(() => !!f('carrier')?.edge && !f('carrier')?.movement),
  ),
  // Эскадра в трюме выбирается значком ангара у плашки носителя (UIX-10.14).
  step('carrier', 'wing', null, state(() => !!ui.selectedSquadron() || ui.intent('strike')), {
    holdClock: true,
    anchor: () => ui.hangar(f('carrier')?.id ?? ''),
    reveal: () => ui.show('carrier-edge'),
  }),
  ...details('carrier', 'details'),
  step(
    'carrier',
    'strike-open',
    '[data-act="wingstrike"]',
    state(() => ui.intent('strike')),
  ),
  step('carrier', 'strike', null, action('shuttle.strike'), {
    holdClock: true,
    anchor: () => ui.anchor('outpost'),
    reveal: () => ui.show('outpost'),
  }),
  step(
    'carrier',
    'home',
    null,
    state(() => squadronHome(d.world(), me)),
  ),
  ];
}

function trainingRecruitSteps(d: TrainingTourDeps): SpotlightStep[] {
  const recruits = () => trainingRecruits(d.world(), d.me);
  const batch = () => Math.min(8 - recruits(), unitOrderRoom(d.world(), 'base', 'heavy_infantry', d.data));
  const count = () => d.ui.productionCount?.() ?? 1;
  const adjust = () => `#constructor [data-cncount="${count() < batch() ? '+' : '-'}"]`;
  const order = '#constructor.pw-fitting-open [data-cnbuild]';
  return [
    step('finale', 'recruit-quantity', null, {
      on: 'state', when: () => batch() <= 0 || count() === batch(),
    }, { holdClock: true, selector: adjust }),
    step('finale', 'recruit', null, { on: 'state', when: () => recruits() >= 8 }, {
      holdClock: false,
      selector: () => {
        if (batch() <= 0) return null;
        if (!d.ui.visible(order)) return '#constructor [data-cnhull="heavy_infantry"]';
        return count() === batch() ? order : adjust();
      },
    }),
  ];
}
