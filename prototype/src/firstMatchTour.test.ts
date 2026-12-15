import { describe, expect, it } from 'vitest';
import { buildFirstMatchTour } from './firstMatchTour';
import { firstMatchFixture, operationFixture } from './firstMatchTour.fixture';
import { SpotlightTour, type TourResult } from './spotlight';

const host = { locate: () => ({ left: 20, top: 20, width: 100, height: 40 }), render: () => {} };

describe('guided first match', () => {
  it('sets the batch quantity before ordering and resets it for aviation', () => {
    const { deps } = firstMatchFixture();
    let count = 1;
    deps.operation.ui.productionCount = () => count;
    const steps = buildFirstMatchTour(deps);
    const ground = steps.find(s => s.id === 'ground.militia-quantity')!;
    const wing = steps.find(s => s.id === 'aviation.bomber-quantity')!;
    expect(ground.selector?.()).toContain('data-cncount="+"');
    expect(ground.advance?.on === 'state' && ground.advance.when()).toBe(false);
    count = 4;
    expect(ground.advance?.on === 'state' && ground.advance.when()).toBe(true);
    expect(wing.selector?.()).toContain('data-cncount="-"');
    expect(wing.advance?.on === 'state' && wing.advance.when()).toBe(false);
    count = 1;
    expect(wing.advance?.on === 'state' && wing.advance.when()).toBe(true);
  });
  it('opens the collapsed buildings and their economy group before the mine (UIX-10.12)', () => {
    const { deps, facts, folds } = firstMatchFixture();
    facts.homeOpened = true;
    folds.clear();
    const steps = buildFirstMatchTour(deps);
    const tour = new SpotlightTour(steps, host);
    tour.start();
    tour.tap();
    tour.tap();
    expect(steps[tour.index]?.id).toBe('buildings-open');
    folds.add('buildings');
    tour.refresh();
    expect(steps[tour.index]?.id).toBe('economy-open');
    folds.add('grp:economy');
    tour.refresh();
    expect(steps[tour.index]?.id).toBe('mine');
  });
  it('requires each real task, including research and capture by the frigate', () => {
    const { facts, deps } = firstMatchFixture();
    const steps = buildFirstMatchTour(deps);
    let result: TourResult | undefined;
    const tour = new SpotlightTour(steps, host, (r) => {
      result = r;
    });
    const at = () => steps[tour.index]!.id;
    tour.start();
    tour.tap();
    tour.tap();
    expect(at()).toBe('home');
    const advance = (key: keyof typeof facts, expected: string) => {
      facts[key] = true;
      tour.refresh();
      expect(at()).toBe(expected);
    };
    advance('homeOpened', 'mine');
    advance('mineCardOpen', 'mine-order');
    tour.notifyAction('building.upgrade');
    tour.tap();
    tour.refresh();
    expect(at()).toBe('mine-order'); // another world's order is not the task
    advance('mineOrdered', 'mine-close');
    advance('dossierClosed', 'mine-wait');
    advance('mineImproved', 'tech');
    advance('techOpen', 'research-tab');
    advance('spaceTabOpen', 'research-node');
    advance('techNodeOpen', 'research');
    advance('researchStarted', 'queue-node');
    advance('queueNodeOpen', 'queue-add');
    advance('queued', 'research-wait');
    advance('researchDone', 'research-close');
    facts.techOpen = false;
    tour.refresh();
    expect(at()).toBe('yard');
    advance('catalogOpen', 'yard-ships');
    advance('shipListOpen', 'ship');
    advance('shipCardOpen', 'ship-order');
    tour.notifyAction('unit.build');
    expect(at()).toBe('ship-order'); // a scout or ground troop does not count
    advance('shipOrdered', 'catalog-close');
    facts.catalogOpen = false;
    tour.refresh();
    expect(at()).toBe('ship-wait');
    advance('hasShip', 'fleet');
    advance('fleetSelected', 'move');
    advance('moveArmed', 'course');
    tour.notifyAction('fleet.move');
    expect(at()).toBe('course'); // wrong fleet/destination does not count
    advance('courseSet', 'capture');
    tour.tap();
    tour.refresh();
    expect(result).toBeUndefined();
    advance('capturedWorld', 'score');
    tour.tap();
    // The first sector leads straight into the operation; its chapters are walked by real
    // orders in `firstMatchWalkthrough.test.ts`. Here: each chapter can be skipped on its
    // own, and skipping them all still ends on the closing step, not past it.
    expect(at()).toBe('market.open');
    const chapters: string[] = [];
    while (steps[tour.index]?.stage !== 'finale') {
      chapters.push(steps[tour.index]!.stage!);
      tour.skipStage();
    }
    expect(chapters).toEqual(['market', 'hero', 'ground', 'aviation', 'landing', 'assault']);
    expect(at()).toBe('done');
    expect(result).toBeUndefined();
    tour.tap();
    expect(result?.completed).toBe(true);
  });

  it('holds the clock while the follow-up research goes into the queue', () => {
    const { deps } = firstMatchFixture();
    const steps = buildFirstMatchTour(deps);
    const held = steps.filter((s) => s.holdClock).map((s) => s.id);
    expect(held).toEqual(['queue-node', 'queue-add']);
    expect(steps.find((s) => s.id === 'queue-add')?.target).toBe('#tech [data-q="cruiser_design"]');
  });

  it('shows the nearest star by camera before the frigate flies, and skips it on a map without one', () => {
    const { facts, deps } = firstMatchFixture();
    let shown = 0;
    let onScreen = false;
    const steps = buildFirstMatchTour({
      ...deps,
      starAnchor: () => (onScreen ? { left: 100, top: 100, width: 44, height: 44 } : null),
      showStar: () => {
        shown += 1;
        onScreen = true;
      },
    });
    const at = (tour: SpotlightTour) => steps[tour.index]!.id;
    const tour = new SpotlightTour(steps, host);
    tour.start();
    // Every task done at once: the tour cascades to the windows it waits to see closed.
    const toShipWait = (f: typeof facts, t: SpotlightTour, keep: (keyof typeof facts)[]) => {
      for (const key of Object.keys(f) as (keyof typeof f)[]) if (!keep.includes(key)) f[key] = true;
      t.tap();
      t.tap();
      t.refresh();
      f.techOpen = false;
      t.refresh();
      f.catalogOpen = false;
      t.refresh();
    };
    toShipWait(facts, tour, ['hasShip', 'fleetSelected']);
    expect(at(tour)).toBe('ship-wait');
    expect(shown).toBe(0);
    facts.hasShip = true;
    tour.refresh();
    expect(at(tour)).toBe('stars');
    expect(shown).toBe(1);
    tour.tap();
    expect(at(tour)).toBe('fleet');
    // Без светила на карте — шаг пропущен, урок идёт дальше (`optional`).
    const bare = firstMatchFixture();
    const plain = buildFirstMatchTour(bare.deps);
    const next = new SpotlightTour(plain, host);
    next.start();
    toShipWait(bare.facts, next, ['fleetSelected']);
    expect(plain[next.index]!.id).toBe('fleet');
  });

  it('names every chapter, from the economy to the debrief', () => {
    const { deps } = firstMatchFixture();
    const steps = buildFirstMatchTour(deps);
    const stages = [...new Set(steps.map((s) => s.stage))];
    expect(stages).toEqual([
      'economy',
      'research',
      'fleet',
      'market',
      'hero',
      'ground',
      'aviation',
      'landing',
      'assault',
      'finale',
    ]);
    expect(steps.every((s) => s.stageTitle === `onb.stage.${s.stage}`)).toBe(true);
    expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length);
  });

  it('teaches the phone details sheet and destination confirmation explicitly', () => {
    const { deps } = firstMatchFixture();
    const steps = buildFirstMatchTour({ ...deps, mouse: () => false, cardLayout: () => true });
    expect(steps.find((s) => s.id === 'details')?.target).toContain('details');
    expect(steps.find((s) => s.id === 'course-confirm')?.target).toContain('mobile-send');
    expect(steps.find((s) => s.id === 'nav')?.gestures?.[0]?.anim).toBe('pinch');
  });

  it('on a phone the operation finds windows under More and orders under the fleet More', () => {
    const { deps } = firstMatchFixture();
    const ids = (mobile: boolean) =>
      buildFirstMatchTour({ ...deps, operation: operationFixture(mobile) }).map((s) => s.id);
    const phoneOnly = ids(true).filter((id) => !ids(false).includes(id));
    expect(phoneOnly).toEqual([
      'market.market-more',
      'ground.details',
      'aviation.details',
      'aviation.wing-details',
      'landing.hero-details',
      'landing.troops-commands-orders',
      'landing.troops-commands',
      'landing.move-orders',
      'landing.send',
      'assault.wing-details',
      'assault.hero-details',
      'assault.cast-commands-orders',
      'assault.cast-commands',
      'assault.land-orders',
      'assault.send',
    ]);
  });

  it('can collapse, reopen and skip while a task is still pending, without completion', () => {
    const { deps } = firstMatchFixture();
    let result: TourResult | undefined;
    const tour = new SpotlightTour(buildFirstMatchTour(deps), host, (r) => {
      result = r;
    });
    tour.start();
    tour.tap();
    tour.tap();
    tour.collapse();
    tour.refresh();
    tour.reopen();
    expect(tour.index).toBe(2);
    tour.skip();
    expect(result).toMatchObject({ skipped: true, completed: false });
  });
});
