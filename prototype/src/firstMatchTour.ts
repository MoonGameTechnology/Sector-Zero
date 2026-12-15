/** The first Galactic War match: every instruction names an actual control or map target.
 * The host supplies live facts; a click or an unrelated order cannot complete a task.
 * The starter scout cannot capture provinces, so research and build a frigate first.
 * After the first sector the lesson goes on to the operation (`firstMatchOperation.ts`). */
import { GUIDE_QUEUE_TECH } from '../../decisions/firstMatchGuide';
import { mapGestures } from '../../decisions/mapGestures';
import { buildOperationSteps, type OperationDeps } from './firstMatchOperation';
import type { Rect, SpotlightStep } from './spotlight';

export interface FirstMatchDeps {
  mouse: () => boolean;
  cardLayout: () => boolean;
  homeOpened: () => boolean;
  panelOpen: () => boolean;
  /** Раскрыт ли свёрнутый блок окна «i» мира (`buildings`, `grp:economy`). */
  foldOpen: (key: string) => boolean;
  mineCardOpen: () => boolean;
  mineOrdered: () => boolean;
  mineImproved: () => boolean;
  dossierClosed: () => boolean;
  techOpen: () => boolean;
  techAccessible: () => boolean;
  spaceTabOpen: () => boolean;
  /** The frigate's node card is open, so its «Research» button is on screen. */
  techNodeOpen: () => boolean;
  researchStarted: () => boolean;
  /** The follow-up's card is open: its «＋ В очередь» is on screen. */
  queueNodeOpen: () => boolean;
  /** Where the follow-up is pressed: its link in the open frigate card, else its tile. */
  queueSelector: () => string;
  /** The follow-up stands in the research queue (or has started from it). */
  queued: () => boolean;
  researchDone: () => boolean;
  /** Раздел кораблей окна «Построить» открыт: фрегат виден. */
  shipListOpen: () => boolean;
  catalogOpen: () => boolean;
  shipCardOpen: () => boolean;
  shipOrdered: () => boolean;
  hasShip: () => boolean;
  fleetSelected: () => boolean;
  moveArmed: () => boolean;
  courseSet: () => boolean;
  coursePicked: () => boolean;
  capturedWorld: () => boolean;
  homeAnchor: () => Rect | null;
  /** The star (or black hole) nearest home, as drawn this frame; `null` off screen. */
  starAnchor: () => Rect | null;
  /** Camera only: bring that star into view. */
  showStar: () => void;
  fleetSelector: () => string | null;
  targetAnchor: () => Rect | null;
  showHome: () => void;
  showFleet: () => void;
  showTarget: () => void;
  /** The second half of the lesson: market, hero, troops, aviation and the assault. */
  operation: OperationDeps;
}

/** The chapters of the first half; the operation names its own. */
type BasicsStage = 'economy' | 'research' | 'fleet' | 'finale';

export function buildFirstMatchTour(d: FirstMatchDeps): SpotlightStep[] {
  const step = (
    id: string,
    target: string | null,
    when: () => boolean,
    extra: Partial<SpotlightStep> = {},
  ): SpotlightStep => ({
    id,
    target,
    copy: `onb.guide.${id}`,
    advance: { on: 'state', when },
    collapsible: true,
    gate: target !== null,
    ...extra,
  });
  const tap = (id: string): SpotlightStep => ({
    id,
    target: null,
    copy: `onb.guide.${id}`,
    advance: { on: 'tap' },
    collapsible: true,
  });
  const chapter = (stage: BasicsStage, steps: SpotlightStep[]): SpotlightStep[] =>
    steps.map((s) => ({ ...s, stage, stageTitle: `onb.stage.${stage}` }));
  const economy: SpotlightStep[] = [
    tap('welcome'),
    { ...tap('nav'), hands: true, gestures: mapGestures(d.mouse()) },
    step('home', null, d.homeOpened, { anchor: d.homeAnchor, reveal: d.showHome, gate: true }),
    ...(d.cardLayout()
      ? [step('details', '#mobile-sheet [data-mobile="details"]', d.panelOpen)]
      : []),
    // Постройки «i» свёрнуты, и группы внутри тоже (UIX-10.12).
    step('buildings-open', '[data-act="dossier"][data-arg="buildings"]', () =>
      d.foldOpen('buildings'),
    ),
    step('economy-open', '[data-act="dossier"][data-arg="grp:economy"]', () =>
      d.foldOpen('grp:economy'),
    ),
    step('mine', '[data-codex^="b:mine:"]', d.mineCardOpen),
    step('mine-order', '#codex [data-cx-upg="mine"]', d.mineOrdered, { inDialog: true }),
    step('mine-close', '#codex .cx-close', d.dossierClosed, { inDialog: true }),
    step('mine-wait', null, d.mineImproved),
  ];
  const research: SpotlightStep[] = [
    ...(d.cardLayout() ? [step('tech-menu', '[data-phone-tab="more"]', d.techAccessible)] : []),
    step(
      'tech',
      '#holo-tech, #rail-tech, [data-phone-tab="science"], [data-phone-more="science"]',
      d.techOpen,
    ),
    step('research-tab', '#tech [data-ttab="space"]', d.spaceTabOpen),
    // Узел открывает окошко, «Исследовать» живёт в нём (TT-5).
    step('research-node', '#tech [data-tech="frigate_design"]', () => d.techNodeOpen() || d.researchStarted()),
    step('research', '#tech [data-go="frigate_design"]', d.researchStarted),
    // RQ-1: пока фрегат исследуется, следующая тема встаёт в очередь и начнётся сама. Часы
    // стоят: тема урока исследуется за секунды, и иначе очередь стала бы не нужна раньше,
    // чем игрок до неё дойдёт (ревизия обучения 2026-11-20).
    step('queue-node', null, () => d.queueNodeOpen() || d.queued(), {
      selector: d.queueSelector,
      gate: true,
      holdClock: true,
    }),
    step('queue-add', `#tech [data-q="${GUIDE_QUEUE_TECH}"]`, d.queued, { holdClock: true }),
    step('research-wait', '#tech [data-tech="frigate_design"]', d.researchDone, { gate: false }),
    step('research-close', '#tech .tw-close', () => !d.techOpen()),
  ];
  const fleet: SpotlightStep[] = [
    // Корабли заказывают в окне «Построить», его раздел кораблей — вторым шагом.
    step('yard', '[data-act="openbuild"], [data-lift="openbuild"]', d.catalogOpen),
    // На телефоне каталог другой линии закрывает список: тогда подсвечивается «←».
    step('yard-ships', '#constructor [data-pw-lane="ships"], #constructor .pw-lane-back', d.shipListOpen),
    step('ship', '#constructor [data-pw-info="unit:frigate"]', d.shipCardOpen),
    step('ship-order', '#codex [data-build="unit:frigate"]', d.shipOrdered, { inDialog: true }),
    step('catalog-close', '#constructor .cn-close', () => !d.catalogOpen()),
    step('ship-wait', null, d.hasShip),
    // Звёзды, чёрные дыры и их кольца непроходимы: камера сама показывает ближайшую звезду.
    // Карты без светил шаг пропускают (`optional`), урок не обрывается.
    { ...tap('stars'), anchor: d.starAnchor, focus: d.showStar, reveal: d.showStar, optional: true },
    step('fleet', null, d.fleetSelected, {
      selector: d.fleetSelector,
      reveal: d.showFleet,
      gate: true,
    }),
    step('move', '[data-cmd="move"]', d.moveArmed),
    step('course', null, () => d.courseSet() || d.coursePicked(), {
      focus: () => { if (d.moveArmed()) d.showTarget(); },
      anchor: () => d.moveArmed() ? d.targetAnchor() : null,
      selector: () => d.moveArmed() ? null : d.fleetSelected() ? '[data-cmd="move"]' : d.fleetSelector(),
      reveal: () => d.moveArmed() ? d.showTarget() : d.showFleet(),
      instruction: () => d.moveArmed() ? 'onb.guide.course' : 'gw.again',
      gate: true,
    }),
    ...(d.cardLayout() ? [step('course-confirm', '[data-cmd="mobile-send"]', d.courseSet)] : []),
    step('capture', null, d.capturedWorld, { reveal: d.showTarget }),
    tap('score'),
  ];
  return [
    ...chapter('economy', economy),
    ...chapter('research', research),
    ...chapter('fleet', fleet),
    ...buildOperationSteps(d.operation),
    ...chapter('finale', [tap('done')]),
  ];
}
