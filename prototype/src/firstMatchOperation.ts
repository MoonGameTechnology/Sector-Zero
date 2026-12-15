/** The guided first match, part two: one operation against a garrisoned world, in the order a
 * real assault needs its tools. The market comes first (it stands alone), then the hero is
 * deployed with a cargo hold, barracks train militia, a spaceport launches a bomber into the
 * hero's hold, the troops follow, and the hero flies out, strikes, casts Rally and lands.
 * Every step waits for a live fact; the guide never issues an order for the player. */
import {
  GUIDE_ABILITY,
  GUIDE_ASSAULT,
  GUIDE_TROOP,
  GUIDE_TROOPS,
  GUIDE_WING,
  guideAbilityCast,
  guideAssaultStarted,
  guideBuildingOrdered,
  guideBuilt,
  guideHero,
  guideHeroArrived,
  guideHeroCourseSet,
  guideHeroFleet,
  guideLot,
  guideStrikeFlying,
  guideTroopsAboard,
  guideTroopsHome,
  guideTroopsLoading,
  guideUnitsOrdered,
  guideWingsAboard,
  guideWingsHome,
} from '../../decisions/firstMatchGuide';
import type { GameData, GameState } from '../../packages/shared-core/src/index';
import type { Rect, SpotlightStep } from './spotlight';

export interface OperationUi {
  mobile: boolean;
  visible(selector: string): boolean;
  productionCount?(): number;
  selectedWorld(): string | null;
  selectedFleet(): string | null;
  /** Screen state the next step depends on: `details` (phone sheet open), `tab:<name>`,
   *  `spawn` (deploy aim armed), `move`, `strike`, `troops-ready`, `picked:<planet>`. */
  intent(kind: string): boolean;
  anchor(planet: string): Rect | null;
  /** The hangar badge of a world or a carrier (`spot` is its id), as drawn this frame. */
  hangar(spot: string): Rect | null;
  /** The squadron picked on the map, if any. */
  selectedSquadron(): string | null;
  /** The hero ship's row in the open world card, while the ship exists. */
  heroSelector(): string | null;
  /** Camera and window navigation only, never an order: `world:<id>` selects a world,
   *  `hero` brings up the hero ship, `market:<good>` opens the market on that good, a bare
   *  planet id moves the camera. */
  show(target: string): void;
}

export interface OperationDeps {
  world: () => GameState;
  me: string;
  home: string;
  data: GameData;
  ui: OperationUi;
}

type Stage = 'market' | 'hero' | 'ground' | 'aviation' | 'landing' | 'assault';

/** «Построить» мира: кнопка карточки на ПК или её копия в нижней полосе листа телефона. */
const BUILD_OPEN = '[data-act="openbuild"], [data-lift="openbuild"]';
/** Линия окна производства. На телефоне каталог другой линии закрывает список линий —
 *  тогда подсвечивается «←», и следующим кадром уже видна нужная линия. */
const LANE = (lane: string) => `#constructor [data-pw-lane="${lane}"], #constructor .pw-lane-back`;

const step = (
  stage: Stage,
  id: string,
  target: string | null,
  when: () => boolean,
  extra: Partial<SpotlightStep> = {},
): SpotlightStep => ({
  id: `${stage}.${id}`,
  stage,
  stageTitle: `onb.stage.${stage}`,
  target,
  copy: `onb.guide.${stage}.${id}`,
  advance: { on: 'state', when },
  collapsible: true,
  gate: target !== null,
  ...extra,
});

function productionQuantity(stage: Stage, unit: string, wanted: number, enough: () => boolean, ui: OperationUi): SpotlightStep {
  return step(stage, `${unit}-quantity`, null, () => (ui.productionCount?.() ?? 1) === wanted || enough(), {
    selector: () => `#constructor [data-cncount="${(ui.productionCount?.() ?? 1) < wanted ? '+' : '-'}"]`,
    gate: true,
    copy: wanted === GUIDE_TROOPS ? 'onb.guide.ground.quantity' : 'onb.guide.aviation.quantity',
  });
}

/** Шаги листа телефона: «Сведения» открывают окно сведений, а шаг с плиткой приказа сперва
 *  просит его закрыть. Вынесено из `buildOperationSteps` (SLIM-1: функция до 300 строк). */
function sheetSteps(ui: OperationUi) {
  const phone = (s: SpotlightStep): SpotlightStep[] => (ui.mobile ? [s] : []);
  const details = (stage: Stage, id: string) =>
    phone(
      step(stage, id, '#mobile-sheet [data-mobile="details"]', () => ui.intent('details'), {
        copy: 'onb.guide.sheet',
      }),
    );
  // Окно сведений на телефоне прячет ряд приказов (`14-details-window.css`): шаг с плиткой
  // сперва просит закрыть окно, а при свёрнутом листе проходит сам.
  const orders = (stage: Stage, id: string) =>
    phone(
      step(stage, `${id}-orders`, '#mobile-sheet .mobile-close', () => !ui.intent('details'), {
        copy: 'onb.guide.orders',
      }),
    );
  const commands = (stage: Stage, id: string, command: string) => [
    ...orders(stage, id),
    ...phone(
      step(stage, id, '[data-cmd="more"]', () => ui.visible(`[data-cmd="${command}"]`), {
        copy: 'onb.guide.commands',
      }),
    ),
  ];
  return { details, orders, commands };
}

/** Корабль героя выбирают его строкой в карточке мира, у которого он стоит. Пока открыта
 *  карточка эскадры (после погрузки страйкера или удара), строки нет и кольцу не на чем
 *  стоять: сперва мир на карте, на телефоне ещё «Сведения» (ревизия обучения 2026-11-20). */
function heroShipSteps(d: OperationDeps, stage: Stage): SpotlightStep[] {
  const { me, ui } = d;
  const fleet = () => guideHeroFleet(d.world(), me);
  const picked = () => !!fleet() && ui.selectedFleet() === fleet()!.id;
  const row = () => {
    const selector = ui.heroSelector();
    return !!selector && ui.visible(selector);
  };
  const orbit = () => fleet()?.location ?? '';
  const worldPicked = () => !!orbit() && ui.selectedWorld() === orbit();
  // После удара — строка о заправке: эскадра садится в трюм и сколько-то стоит (SHU-6.17).
  const refuel = stage === 'assault' ? (d.data.units[GUIDE_WING]?.stats.refuelMinutes ?? 0) : 0;
  return [
    step(stage, 'hero-world', null, () => picked() || row() || worldPicked(), {
      anchor: () => ui.anchor(orbit()),
      reveal: () => ui.show('hero'),
      gate: true,
      ...(refuel > 0
        ? { copy: 'onb.guide.assault.hero-world', vars: () => ({ n: refuel }) }
        : { copy: 'onb.guide.hero-world' }),
    }),
    ...(ui.mobile
      ? [
          step(stage, 'hero-details', '#mobile-sheet [data-mobile="details"]', () => picked() || row() || ui.intent('details'), {
            copy: 'onb.guide.sheet',
          }),
        ]
      : []),
    step(stage, 'hero', null, picked, {
      selector: ui.heroSelector,
      reveal: () => ui.show('hero'),
      gate: true,
      copy: 'onb.guide.hero-ship',
    }),
  ];
}

export function buildOperationSteps(d: OperationDeps): SpotlightStep[] {
  const { me, home, ui } = d;
  const w = d.world;
  // Fixed at the start of the lesson: the guild's two lots and the main hero.
  const bid = guideLot(w(), 'buy')?.id ?? '';
  const ask = guideLot(w(), 'sell')?.id ?? '';
  const hero = guideHero(w(), me)?.id ?? '';
  // Militia already in the home garrison do not count as trained in the lesson.
  const militia = guideTroopsHome(w(), home);

  const phone = (s: SpotlightStep): SpotlightStep[] => (ui.mobile ? [s] : []);
  // A window that is not on the player's phone bar lives under «More».
  const more = (stage: Stage, item: string) =>
    phone(
      step(
        stage,
        `${item}-more`,
        '[data-phone-tab="more"]',
        () => ui.visible(`[data-phone-tab="${item}"], [data-phone-more="${item}"]`),
        { copy: 'onb.guide.more' },
      ),
    );
  const { details, orders, commands } = sheetSteps(ui);
  const homeWorld = (stage: Stage) => [
    step(stage, 'home', null, () => ui.selectedWorld() === home, {
      anchor: () => ui.anchor(home),
      reveal: () => ui.show(`world:${home}`),
      gate: true,
      copy: 'onb.guide.home-again',
    }),
    ...details(stage, 'details'),
  ];
  const close = (stage: Stage, id: string) =>
    step(stage, id, '#constructor .cn-close', () => !ui.visible('#constructor.show'), {
      copy: 'onb.guide.build.close',
    });
  const building = (stage: Stage, type: string) => [
    step(
      stage,
      `${type}-catalog`,
      BUILD_OPEN,
      () => ui.visible('#constructor.show') || guideBuildingOrdered(w(), home, me, type),
      { copy: 'onb.guide.build.catalog' },
    ),
    step(
      stage,
      `${type}-lane`,
      LANE('buildings'),
      () => ui.visible('#constructor.show [data-bwtab]') || guideBuildingOrdered(w(), home, me, type),
      { copy: 'onb.guide.yard.buildings' },
    ),
    step(
      stage,
      `${type}-all`,
      '#constructor [data-bwtab="*"]',
      () =>
        ui.visible(`#constructor [data-bw-go="${type}"]`) || guideBuildingOrdered(w(), home, me, type),
      { copy: 'onb.guide.build.all' },
    ),
    step(stage, type, `#constructor [data-bw-go="${type}"]`, () =>
      guideBuildingOrdered(w(), home, me, type),
    ),
    close(stage, `${type}-close`),
    step(stage, `${type}-wait`, null, () => guideBuilt(w(), home, type)),
  ];
  // Юниты заказывают в окне «Построить» (UIX-10.12): открыть окно, затем его раздел, а
  // челнок живёт ещё и в подразделе «Шаттлы».
  const listed = (unit: string) => ui.visible(`#constructor.show [data-cnhull="${unit}"]`);
  const units = (stage: Stage, yard: 'infantry' | 'squads', unit: string, enough: () => boolean) => [
    step(stage, `${unit}-yard`, BUILD_OPEN, () => ui.visible('#constructor.show') || enough(), { copy: 'onb.guide.build.yard' }),
    step(stage, `${unit}-catalog`, LANE(yard === 'squads' ? 'shuttles' : 'mobilization'), () => listed(unit) || ui.visible(`#constructor .pw-catalog[data-lane="${yard === 'squads' ? 'shuttles' : 'mobilization'}"]`) || enough(), { copy: yard === 'squads' ? 'onb.guide.yard.squads' : 'onb.guide.yard.infantry' }),
    // Мобилизация открывается на разделе, где игрок был в прошлый раз (могли быть «Герои»).
    ...(yard === 'infantry' ? [step(stage, `${unit}-section`, '#constructor [data-ctab="infantry"]', () => listed(unit) || enough(), { copy: 'onb.guide.yard.infantry' })] : []),
    step(stage, `${unit}-select`, `#constructor [data-cnhull="${unit}"]`, () => ui.visible(`#constructor.pw-fitting-open [data-cnhull="${unit}"].on`) || enough(), { copy: yard === 'squads' ? 'onb.guide.build.equip' : 'onb.guide.build.hire' }),
    productionQuantity(stage, unit, stage === 'ground' ? GUIDE_TROOPS : 1, enough, ui),
    step(stage, unit, '#constructor [data-cnbuild]', enough),
    step(stage, `${unit}-fitting-close`, '#constructor [data-pw-fit-close]', () => !ui.visible('#constructor.pw-fitting-open') || !ui.visible('#constructor.show'), { copy: 'onb.guide.build.close' }),
    close(stage, `${unit}-close`),
  ];
  const deployed = (preparing = false) => !!guideHeroFleet(w(), me) || (preparing && !!guideHero(w(), me)?.mobilization);
  const trained = () =>
    guideTroopsHome(w(), home) + guideUnitsOrdered(w(), home, me, GUIDE_TROOP) >=
      militia + GUIDE_TROOPS || guideTroopsAboard(w(), me) >= GUIDE_TROOPS;
  const troopsReady = () =>
    guideTroopsHome(w(), home) >= militia + GUIDE_TROOPS ||
    guideTroopsAboard(w(), me) >= GUIDE_TROOPS;
  const wingOrdered = () =>
    guideWingsHome(w(), home) + guideWingsAboard(w(), me) > 0 ||
    guideUnitsOrdered(w(), home, me, GUIDE_WING) > 0;
  const owned = () => w().planets[GUIDE_ASSAULT]?.owner === me;
  const course = (stage: Stage) => [
    ...orders(stage, 'move'),
    step(
      stage,
      'move',
      '[data-cmd="move"]',
      () => ui.intent('move') || guideHeroCourseSet(w(), me),
    ),
    step(
      stage,
      'course',
      null,
      () => guideHeroCourseSet(w(), me) || ui.intent(`picked:${GUIDE_ASSAULT}`),
      {
        anchor: () => ui.anchor(GUIDE_ASSAULT),
        reveal: () => ui.show(GUIDE_ASSAULT),
        gate: true,
      },
    ),
    ...phone(
      step(stage, 'send', '[data-cmd="mobile-send"]', () => guideHeroCourseSet(w(), me), {
        copy: 'onb.guide.course-confirm',
      }),
    ),
    step(stage, 'flight', null, () => guideHeroArrived(w(), me), {
      reveal: () => ui.show(GUIDE_ASSAULT),
    }),
  ];
  return [
    // The guild buys metal and sells microelectronics: one lot each way.
    ...more('market', 'market'),
    step(
      'market',
      'open',
      '#rail-market, [data-phone-tab="market"], [data-phone-more="market"]',
      () => ui.visible('#market.show') || !guideLot(w(), 'buy'),
    ),
    step('market', 'sell', `#market [data-mktake="${bid}"]`, () => !guideLot(w(), 'buy'), {
      reveal: () => ui.show('market:metal'),
    }),
    step(
      'market',
      'tab',
      '#market [data-mtab="microelectronics"]',
      () => ui.visible(`#market [data-mktake="${ask}"]`) || !guideLot(w(), 'sell'),
    ),
    step('market', 'buy', `#market [data-mktake="${ask}"]`, () => !guideLot(w(), 'sell'), {
      reveal: () => ui.show('market:microelectronics'),
    }),
    step('market', 'close', '#market .mk-close', () => !ui.visible('#market.show')),

    // The heroes have their own window, opened from the map's top bar (HPR-1.8.3).
    step(
      'hero',
      'yard',
      '#holo-heroes, #hero-chip',
      () => ui.visible('#heroes.show') || deployed(true),
    ),
    step(
      'hero',
      'pick',
      `[data-hsel="${hero}"]`,
      () => ui.visible(`.hx-chip.sel[data-hsel="${hero}"]`) || deployed(true),
    ),
    // «Мобилизовать» closes the window and opens the map (HPR-1.8.3): the capital, ringed
    // with the hours, is tapped there.
    step('hero', 'deploy', `[data-hspawn="${hero}"]`, () => ui.intent('spawn') || deployed(true)),
    step('hero', 'land', null, () => deployed(true), {
      anchor: () => ui.anchor(home),
      reveal: () => ui.show(home),
    }),
    step('hero', 'world', null, () => deployed()),

    // Barracks, then militia from them.
    ...homeWorld('ground'),
    ...building('ground', 'barracks'),
    ...units('ground', 'infantry', GUIDE_TROOP, trained),
    step('ground', 'troops-wait', null, troopsReady),

    // A spaceport, a bomber, and the bomber aboard the hero ship.
    ...homeWorld('aviation'),
    ...building('aviation', 'spaceport'),
    ...units('aviation', 'squads', GUIDE_WING, wingOrdered),
    step(
      'aviation',
      'wing-wait',
      null,
      () => guideWingsHome(w(), home) + guideWingsAboard(w(), me) > 0 && deployed(),
    ),
    // Эскадра командуется со своей карточки: её открывает значок ангара у мира (UIX-10.14).
    step('aviation', 'wing-badge', null, () => !!ui.selectedSquadron() || guideWingsAboard(w(), me) > 0, { anchor: () => ui.hangar(home), reveal: () => ui.show(home), gate: true }),
    ...details('aviation', 'wing-details'),
    step('aviation', 'load', '[data-act="sqload"]', () =>
      !!guideHeroFleet(w(), me)?.aircraftLoading?.length || guideWingsAboard(w(), me) > 0),
    step('aviation', 'boarding-wait', null, () => guideWingsAboard(w(), me) > 0),

    // Troops into the hold, then the flight.
    ...heroShipSteps(d, 'landing'),
    ...commands('landing', 'troops-commands', 'troops'),
    step(
      'landing',
      'troops',
      '[data-cmd="troops"]',
      () =>
        ui.visible(`[data-cmd="tmax"][data-unit="${GUIDE_TROOP}"]`) ||
        guideTroopsLoading(w(), me) + guideTroopsAboard(w(), me) > 0,
    ),
    step(
      'landing',
      'troops-max',
      `[data-cmd="tmax"][data-unit="${GUIDE_TROOP}"][data-dir="1"]`,
      () =>
        ui.intent('troops-ready') || guideTroopsLoading(w(), me) + guideTroopsAboard(w(), me) > 0,
    ),
    step(
      'landing',
      'troops-ok',
      '[data-cmd="tok"]',
      () => guideTroopsLoading(w(), me) + guideTroopsAboard(w(), me) > 0,
    ),
    step('landing', 'troops-aboard', null, () => guideTroopsAboard(w(), me) >= GUIDE_TROOPS),
    ...course('landing'),

    // At the world: the strike from the hold (its squadron picked by the hangar badge beside
    // the hero ship), then the ship again for Rally, the landing.
    step('assault', 'wing', null, () => !!ui.selectedSquadron() || ui.intent('strike') || guideStrikeFlying(w(), me), { anchor: () => ui.hangar(guideHeroFleet(w(), me)?.id ?? ''), reveal: () => ui.show(GUIDE_ASSAULT), gate: true }),
    ...details('assault', 'wing-details'),
    step(
      'assault',
      'strike',
      '[data-act="wingstrike"]',
      () => ui.intent('strike') || guideStrikeFlying(w(), me),
    ),
    step('assault', 'strike-target', null, () => guideStrikeFlying(w(), me), {
      anchor: () => ui.anchor(GUIDE_ASSAULT),
      reveal: () => ui.show(GUIDE_ASSAULT),
      gate: true,
    }),
    ...heroShipSteps(d, 'assault'),
    ...commands('assault', 'cast-commands', 'cast'),
    step(
      'assault',
      'cast',
      '[data-cmd="cast"]',
      () =>
        ui.visible(`[data-cmd="castdo"][data-ab="${GUIDE_ABILITY}"]`) ||
        guideAbilityCast(w(), me, d.data),
    ),
    step('assault', 'rally', `[data-cmd="castdo"][data-ab="${GUIDE_ABILITY}"]`, () =>
      guideAbilityCast(w(), me, d.data),
    ),
    // Высадка — плитка свёрнутого листа: окно сведений, если открыто, закрывается.
    ...orders('assault', 'land'),
    step('assault', 'land', '[data-cmd="attack"]', () => ui.intent('assault') || guideAssaultStarted(w(), me)),
    step('assault', 'target', null, () => guideAssaultStarted(w(), me) || ui.intent(`assault-picked:${GUIDE_ASSAULT}`), {
      copy: 'hint.pick-assault', anchor: () => ui.anchor(GUIDE_ASSAULT), gate: true,
    }),
    ...(ui.mobile ? [step('assault', 'send', '[data-cmd="mobile-send"]', () => guideAssaultStarted(w(), me), { copy: 'training.guide.send' })] : []),
    step('assault', 'capture', null, owned, { reveal: () => ui.show(GUIDE_ASSAULT) }),
  ];
}
