import {
  GALACTIC_LESSONS,
  TRAINING_BLOCKS,
  LANDING_TROOPS,
  LESSON_FLEET,
  lessonWon,
  nextAct,
  type GalacticLesson,
} from '../../decisions/galacticLessons';
import { ACADEMY_ACTS, isAcademyAct } from '../../packages/protocol/src/training';
import economy from '../../data/metaEconomy.json';
import { showAcademyResult } from './academyResult';
import { landingSteps } from './academyLanding';
import { spaceSteps } from './academySpace';
import { spiesSteps } from './academySpies';
import { tradeSteps } from './academyTrade';
import { empireSteps } from './academyEmpire';
import { graduationSteps } from './academyGraduation';
import { thirdSteps } from './academyThird';
import { mainFleet } from '../../decisions/academySpaceBattle';
import { aviationSteps } from './academyAviation';
import { buildCategory } from './buildScreen';
import { raidSteps } from './academyRaid';
import { landingFrigate } from '../../decisions/academyOperations';
import {
  GUIDE_ASSAULT,
  GUIDE_TARGET,
  guideBuildingOrdered,
  guideHeroFleet,
} from '../../decisions/firstMatchGuide';
import { type GameData, type GameState } from '../../packages/shared-core/src/index';
import { t } from '../../localization/runtime';
import { readLocal, writeLocal } from './localStore';
import type { Rect, SpotlightStep } from './spotlight';
import {
  aiming,
  mobileChoices,
  mobileDraft,
  selFleet,
  selSquadron,
  strikeAim,
  troopsPlan,
} from './interaction';
import { hangarBadgeRect } from './mapHangars';
import { esc } from './format';
import { worldName } from './planetName';
import { qualifications, lessonTitle } from './lessonQualifications';

import outpostArt from '../art/ships/station.webp';
import researchArt from '../art/ships/frigate.webp';
import repairArt from '../art/ships/cruiser.webp';
import flightArt from '../art/ships/strike-craft.webp';
import landingArt from '../art/ships/dropship.webp';

const blockArt = [outpostArt, researchArt, repairArt, flightArt, landingArt];
const blockKeys = [
  'gw.block.space',
  'gw.block.industry',
  'gw.block.fleet',
  'gw.block.strikes',
  'gw.block.troops',
];
export function chooseLesson(
  nick: string,
  start: (id?: GalacticLesson) => void,
  finished?: GalacticLesson,
  first = false,
): void {
  if (isAcademyAct(finished)) {
    const next = nextAct(qualifications(nick));
    showAcademyResult(
      finished,
      first,
      () => chooseLesson(nick, start),
      next && { act: next, go: () => start(next) },
    );
    return;
  }
  const done = qualifications(nick);
  const recommended = nextAct(done);
  const dialog = document.createElement('dialog');
  dialog.className = 'gw-lessons';
  dialog.setAttribute('aria-labelledby', 'gw-lessons-title');
  dialog.innerHTML = `<header class="gw-head"><div>
    <h2 id="gw-lessons-title">${esc(t('gw.lessons'))}</h2></div>
    <button class="btn-x gw-exit" aria-label="${esc(t('gw.close'))}">×</button></header>
    <div class="gw-progress"><span>${esc(finished ? t(first ? 'gw.earned' : 'gw.replayed', { name: t(lessonTitle(finished)) }) : t('gw.choice', economy.medals.academyAct))}</span>
    <span aria-label="${esc(t('gw.badges'))}">${esc(t('gw.count', { n: done.filter(isAcademyAct).length, total: ACADEMY_ACTS.length }))}</span></div>
    <div class="gw-acts"></div>
    <details class="gw-practice" ${finished && !isAcademyAct(finished) ? 'open' : ''}><summary>${esc(t('gw.practice'))}</summary><div class="gw-grid"></div></details>
    <footer><button data-lesson="full">${esc(t('gw.full'))} →</button>
    <label>${esc(t('gw.volume'))}<input type="range" min="0" max="100"></label></footer>`;
  const grid = dialog.querySelector('.gw-grid')!;
  const addTile = (pair: Element, id: GalacticLesson, art?: string) => {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'gw-tile';
    tile.dataset.lesson = id;
    const earned = done.includes(id);
    // ONB-19: the recommended next act is marked; the course runs in order.
    if (id === recommended) tile.classList.add('gw-recommended');
    tile.innerHTML = `${art ? `<img alt="" src="${art}">` : ''}<span class="gw-text">${id === recommended ? `<small class="gw-tag">${esc(t('gw.next-tag'))}</small>` : ''}<strong>${esc(t(lessonTitle(id)))}</strong>
        <span>${esc(t('gw.brief.' + id))}</span></span>
        <i aria-label="${esc(t(earned ? 'gw.earnedMark' : 'gw.enter'))}">${earned ? '✓' : '→'}</i>`;
    pair.append(tile);
  };
  const actArt = [landingArt, researchArt, repairArt, researchArt, flightArt, repairArt, researchArt, landingArt, flightArt, landingArt];
  ACADEMY_ACTS.forEach((id, i) => addTile(dialog.querySelector('.gw-acts')!, id, actArt[i]));
  const selectedBlock = TRAINING_BLOCKS.find((group) =>
    finished ? group.some((id) => id === finished) : group.some((id) => !done.includes(id)),
  );
  for (const [i, block] of TRAINING_BLOCKS.entries()) {
    const section = document.createElement('details');
    section.open = block === (selectedBlock ?? TRAINING_BLOCKS[0]);
    section.innerHTML = `<summary><img alt="" src="${blockArt[i]}"><strong>${esc(t(blockKeys[i]!))}</strong>
      <span>${block.filter((id) => done.includes(id)).length} / ${block.length}</span></summary><div class="gw-pair"></div>`;
    const pair = section.querySelector('.gw-pair')!;
    for (const id of block) addTile(pair, id);
    grid.append(section);
  }
  const volume = dialog.querySelector('input')!;
  volume.value = readLocal('void.lessonAmbience') ?? '45';
  volume.oninput = () => writeLocal('void.lessonAmbience', volume.value);
  dialog.addEventListener('click', (ev) => {
    const button = (ev.target as HTMLElement).closest('button');
    if (!button) return;
    const id = button.dataset.lesson;
    dialog.close();
    if (id === 'full') start();
    else if (GALACTIC_LESSONS.some((lesson) => lesson === id)) start(id as GalacticLesson);
  });
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
}

export interface LessonHost {
  world(): GameState;
  me: string;
  home: string;
  data: GameData;
  selected(): string | null;
  show(id: string): void;
  showFleet(location: string): void;
  anchor(id: string): Rect | null;
}

const visibleSelector = (...selectors: string[]) =>
  selectors.find((selector) =>
    Array.from(document.querySelectorAll(selector)).some((el) => el.getClientRects().length),
  ) ?? null;

const command = (name: string) =>
  visibleSelector(
    `[data-cmd="${name}"]:not(:disabled)`,
    '#mobile-sheet.expanded .mobile-close',
    '[data-cmd="more"]:not(.on)',
  );

function fleetOrders(
  id: GalacticLesson,
  h: LessonHost,
  step: (name: string, when: () => boolean, mark?: string) => SpotlightStep,
  won: () => boolean,
) {
  const ship = () =>
    id === 'first-landing'
      ? landingFrigate(h.world(), h.me)
      : id === 'flagship-support'
        ? guideHeroFleet(h.world(), h.me)
        : id === 'space-battle'
          ? // ONB-21: after the split and the merge the act follows whichever fleet is left.
            (h.world().fleets[LESSON_FLEET] ?? mainFleet(h.world(), h.me))
          : h.world().fleets[LESSON_FLEET];
  const location = () => ship()?.location ?? h.home;
  const selected = () => !!ship() && selFleet === ship()?.id;
  const fleetSelector = (): string | null => {
    const f = ship();
    if (!f) return null;
    const choice = mobileChoices.findIndex((p) => p.kind === 'fleet' && p.id === f.id);
    if (choice >= 0) return `#mobile-sheet [data-mobile="choose"][data-index="${choice}"]`;
    const atOrbit = !!f.location && h.selected() === f.location;
    return visibleSelector(
      `[data-act="selfleet"][data-arg="${CSS.escape(f.id)}"]`,
      atOrbit
        ? '#mobile-sheet:not(.expanded) [data-mobile="details"]'
        : '#mobile-sheet.expanded .mobile-close',
    );
  };
  // An order belongs to a specific fleet. If the player inspects a planet (or
  // another fleet), first guide them back to that ship through its orbit list.
  const fleetStep = (
    copy: string,
    done: () => boolean,
    control: () => string | null,
    mark?: () => Rect | null,
    show?: () => void,
  ): SpotlightStep => ({
    ...step(copy, done),
    instruction: () => (selected() ? copy : 'gw.select-fleet'),
    selector: () => (selected() ? control() : fleetSelector()),
    anchor: () => {
      if (selected()) return mark?.() ?? null;
      const orbit = ship()?.location;
      return orbit && h.selected() !== orbit && !fleetSelector() ? h.anchor(orbit) : null;
    },
    reveal: () => {
      if (!selected()) h.showFleet(location());
      else if (show) show();
      else {
        const selector = control();
        if (selector) document.querySelector(selector)?.scrollIntoView({ block: 'nearest' });
      }
    },
  });
  const selectFleet = (): SpotlightStep => ({
    ...fleetStep('gw.select-fleet', selected, () => null),
    subtle: true,
    focus: () => {
      if (!selected()) h.showFleet(location());
    },
  });
  const flyTo = (
    name: string,
    destination: string,
    enRoute: SpotlightStep[] = [],
  ): SpotlightStep[] => {
    const destinationVars = () => ({ world: worldName(h.world(), destination) });
    const arrived = () => ship()?.location === destination;
    // A fight on the approach also means the course was set: the fleet is held there.
    const flying = () =>
      arrived() ||
      (ship()?.movement?.destination ?? ship()?.movement?.to) === destination ||
      (!!ship()?.battleId && !!ship()?.edge);
    const drafted = () =>
      mobileDraft?.order === 'move' &&
      mobileDraft.fleetIds.includes(ship()?.id ?? '') &&
      mobileDraft.target.kind === 'planet' &&
      mobileDraft.target.id === destination;
    // Arming, picking and confirming all recover if the player cancels the draft
    // or changes selection between steps.
    const courseStep = (phase: string, done: () => boolean): SpotlightStep => ({
      ...fleetStep(
        name,
        done,
        () => {
          if (drafted()) return visibleSelector('[data-cmd="mobile-send"]:not(:disabled)');
          return aiming ? null : command('move');
        },
        () => (aiming && !drafted() ? h.anchor(destination) : null),
        () => h.show(destination),
      ),
      id: id + '.' + phase,
      vars: destinationVars,
    });
    return [
      courseStep('move', () => (selected() && aiming) || drafted() || flying()),
      courseStep('destination', () => drafted() || flying()),
      courseStep('confirm', flying),
      ...enRoute,
      {
        ...step('gw.flight-destination', arrived, destination),
        id: id + '.arrival',
        watch: isAcademyAct(id),
        subtle: false,
        vars: destinationVars,
        focus: () => h.show(destination),
        markerLabel: () => t('gw.objective-target', destinationVars()),
      },
    ];
  };
  const transfer = (load: boolean, copy?: string, enough?: () => boolean): SpotlightStep => {
    const name = copy ?? (load ? 'gw.load' : 'gw.unload');
    return fleetStep(
      name,
      load
        ? (enough ??
            (() => (ship()?.landing?.find((u) => u.unit === 'militia')?.count ?? 0) >= LANDING_TROOPS))
        : won,
      () => {
        if (load ? ship()?.loading?.length : ship()?.unloading?.length) return null;
        if (!troopsPlan) return command('troops');
        return visibleSelector(
          '[data-cmd="tok"]:not(:disabled)',
          `[data-cmd="tmax"][data-unit="militia"][data-dir="${load ? 1 : -1}"]:not(:disabled)`,
          `[data-cmd="tdirection"][data-direction="${load ? 'load' : 'unload'}"]`,
        );
      },
    );
  };
  return { ship, selectFleet, fleetStep, flyTo, transfer };
}

/**
 * The hints of an act, which give way once the act is won (owner's report 2026-12-03): a
 * player who takes the world some other way than the hints lead — by fleet instead of air,
 * before the spy's recon — is past every step left, and a step still waiting for its own
 * condition («разведай мир», now your own) would hold the act forever.
 */
export function lessonSteps(
  id: GalacticLesson,
  original: SpotlightStep[],
  h: LessonHost,
): SpotlightStep[] {
  const steps = lessonChain(id, original, h);
  return isAcademyAct(id)
    ? finishOnWin(steps, () => lessonWon(id, h.world(), h.me, h.data))
    : steps;
}

/** Every step that waits for the world gives way to `won` as well. */
export function finishOnWin(steps: SpotlightStep[], won: () => boolean): SpotlightStep[] {
  return steps.map((step) => {
    const advance = step.advance;
    return advance.on === 'state'
      ? { ...step, advance: { on: 'state', when: () => won() || advance.when() } }
      : step;
  });
}

function lessonChain(
  id: GalacticLesson,
  original: SpotlightStep[],
  h: LessonHost,
): SpotlightStep[] {
  const won = () => lessonWon(id, h.world(), h.me, h.data);
  const target = GUIDE_ASSAULT;
  const step = (name: string, when: () => boolean, mark?: string): SpotlightStep => ({
    id: id + '.' + name.replace(/^(?:gw\.|onb\.guide\.)/, ''),
    copy: name,
    target: null,
    advance: { on: 'state', when },
    collapsible: true,
    subtle: isAcademyAct(id),
    ...(mark ? { anchor: () => h.anchor(mark), reveal: () => h.show(mark) } : {}),
  });
  const part = (ids: string[]) =>
    original
      .filter((s) => ids.includes(s.id))
      .map((s) => ({
        ...s,
        stage: undefined,
        gate: false,
        subtle: true,
      }));
  const { ship, selectFleet, fleetStep, flyTo, transfer } = fleetOrders(id, h, step, won);
  const pickPlanet = (copy: string, at: string): SpotlightStep => {
    const chooser = () => {
      const index = mobileChoices.findIndex(
        (choice) => choice.kind === 'planet' && choice.id === at,
      );
      return index < 0 ? null : visibleSelector(`[data-mobile="choose"][data-index="${index}"]`);
    };
    return {
      ...step(copy, () => h.selected() === at, at),
      vars: () => ({ world: worldName(h.world(), at) }),
      selector: chooser,
      focus: () => h.show(at),
      anchor: () => (chooser() ? null : h.anchor(at)),
    };
  };
  const construct = (copy: string, at: string, building: string): SpotlightStep => {
    const picker = () => document.querySelector<HTMLSelectElement>('#constructor.show #cn-planet');
    const order = `#constructor.show [data-bw-go="${building}"]`;
    const planet = pickPlanet(copy, at);
    return {
      ...planet,
      advance: { on: 'state', when: () => guideBuildingOrdered(h.world(), at, h.me, building) },
      anchor: () => (!picker() && h.selected() !== at ? planet.anchor!() : null),
      selector: () => {
        const open = picker();
        if (open)
          return open.value !== at
            ? visibleSelector(
                `.gsel-pop[data-select-id="cn-planet"] [data-value="${CSS.escape(at)}"]`,
                '#cn-planet',
              )
            : visibleSelector(
                order,
                `#constructor.show [data-bwtab="${buildCategory(h.data.buildings[building]!)}"]`,
                '#constructor.show [data-pw-lane="buildings"]',
                '#constructor.show .pw-lane-back',
              );
        return h.selected() !== at
          ? planet.selector!()
          : visibleSelector(
              '[data-lift="openbuild"]',
              '[data-act="openbuild"]',
              '#mobile-sheet [data-mobile="details"]',
            );
      },
    };
  };
  const briefing: SpotlightStep = {
    id: id + '.brief',
    copy: 'gw.brief.' + id,
    target: null,
    advance: { on: 'tap' },
    holdClock: true,
  };
  const survey: SpotlightStep = {
    ...pickPlanet('gw.survey.' + id, target),
    subtle: false,
    focus: () => h.show(target),
  };
  if (id === 'air-operation') return [briefing, ...aviationSteps(h)];
  const kit = {
    ...{ id, h, step, part, ship, selectFleet, fleetStep, flyTo, transfer, pickPlanet },
    ...{ briefing, survey, won, target, command, visibleSelector },
  };
  if (id === 'space-battle') return spaceSteps(kit);
  if (id === 'third-side') return thirdSteps(kit);
  if (id === 'spies') return spiesSteps(kit);
  if (id === 'trade') return tradeSteps(kit);
  if (id === 'empire') return empireSteps(kit);
  if (id === 'graduation') return graduationSteps(kit);
  if (id === 'first-landing') return landingSteps(kit);
  if (id === 'hold-yard')
    return [
      briefing,
      survey,
      {
        ...pickPlanet('gw.radar-site', h.home),
        subtle: false,
        focus: () => h.show(h.home),
      },
      selectFleet(),
      ...flyTo('gw.escort-yard', h.home),
      ...raidSteps(h),
      construct('gw.battery', h.home, 'zonal_aa'),
      ...part(['catalog-close']),
      step(
        'gw.battery-wait',
        () => !!h.world().planets[h.home]?.buildings.some((b) => b.type === 'zonal_aa'),
      ),
      { ...step('gw.salvo', won), watch: true },
    ];
  if (id === 'flagship-support')
    return [
      briefing,
      survey,
      pickPlanet('gw.home', h.home),
      ...part([
        'hero.yard',
        'hero.pick',
      ]),
      ...part(['hero.deploy', 'hero.land']),
      step('onb.guide.hero.world', () => !!ship()),
      selectFleet(),
      ...flyTo('gw.join', target),
      { ...selectFleet(), id: id + '.escort-selected' },
      fleetStep(
        'gw.rally',
        won,
        () => visibleSelector('[data-cmd="castdo"][data-ab="rally"]') ?? command('cast'),
      ),
    ];
  if (id === 'navigation')
    return [
      ...part(['fleet', 'move', 'course', 'course-confirm']).map((s) =>
        s.id === 'fleet' ? { ...s, copy: 'gw.intro', subtle: false, focus: s.reveal } : s,
      ),
      step('gw.arrive', won),
    ];
  if (id === 'mining')
    return [construct('gw.station', GUIDE_TARGET, 'metal_station'), step('gw.station-wait', won)];
  if (id === 'science')
    return [
      ...part(['tech-menu', 'tech', 'research-tab', 'research-node', 'research']),
      step('gw.wait.science', won),
    ];
  if (id === 'shipyard')
    return [
      pickPlanet('gw.home', h.home),
      ...part([
        'details',
        'yard',
        'yard-ships',
        'ship',
        'ship-order',
        'catalog-close',
        'ship-wait',
      ]),
    ];
  if (id === 'combat')
    return [selectFleet(), ...flyTo('gw.intercept', target), step('gw.fight', won, target)];
  if (id === 'docking') return [selectFleet(), ...flyTo('gw.dock', h.home), step('gw.mend', won)];
  if (id === 'sortie' || id === 'missile') {
    const base = () => h.world().planets[h.home]!;
    const launched = () =>
      id === 'sortie'
        ? !base().hangar?.some((sq) => sq.units.some((u) => u.unit === 'bomber'))
        : (base().hangar?.find((sq) => sq.id === 'lesson-missile')?.units[0]?.count ?? 0) < 2;
    const instruction = id === 'sortie' ? 'gw.sortie' : 'gw.launch';
    const orderSelector = id === 'sortie' ? '[data-act="wingstrike"]' : '[data-act="msllaunch"]';
    return [
      {
        ...step(instruction, () => !!selSquadron || !!strikeAim || launched() || won()),
        id: id + '.hangar',
        anchor: () => hangarBadgeRect(h.home),
        reveal: () => h.show(h.home),
      },
      {
        ...step(instruction, () => !!strikeAim || launched() || won()),
        id: id + '.arm',
        selector: () =>
          document.querySelector(orderSelector)?.getBoundingClientRect().width
            ? orderSelector
            : '#mobile-sheet [data-mobile="details"]',
      },
      step(instruction, () => launched() || won(), target),
      step(id === 'sortie' ? 'gw.wait.sortie' : 'gw.wait.missile', won),
    ];
  }
  if (id === 'assault')
    return [
      selectFleet(),
      fleetStep(
        'gw.land',
        () => !!ship()?.assaultLanding || !!ship()?.battleId || won(),
        () => command('attack'),
      ),
      { ...step('gw.land', won), id: 'assault.capture' },
    ];
  return [selectFleet(), transfer(true), ...flyTo('gw.fly', target), transfer(false)];
}
