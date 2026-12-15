import { describe, it, expect } from 'vitest';
import { buildTrainingTour } from './trainingTour';
import { trainingUiFixture } from './trainingTour.fixture';
import { SpotlightTour, type SpotlightView } from './spotlight';
import { data } from './gameData';
import { trainingState } from '../../packages/client/src/gameData';
import { TRAINING_STAGES, trainingBaseline } from '../../decisions/trainingStages';
import { ru } from '../../localization/ru';
import { en } from '../../localization/en';

const world = () => trainingState(data);
const steps = (mobile = false) =>
  buildTrainingTour({
    world,
    me: 'p1',
    data,
    baseline: trainingBaseline(world(), 'p1', data),
    ui: trainingUiFixture(mobile),
  });

describe('пошаговый полигон Sector Zero', () => {
  it('opens fitting even when the catalog hull is already selected', () => {
    const ui = trainingUiFixture();
    let fitting = false;
    ui.visible = selector => !selector.includes('.pw-fitting-open') || fitting;
    const all = buildTrainingTour({ world, me: 'p1', data,
      baseline: trainingBaseline(world(), 'p1', data), ui });
    for (const id of ['economy.ship-select', 'finale.recruit-select']) {
      const selection = all.find(s => s.id === id)!;
      expect(selection.advance.on === 'state' && selection.advance.when()).toBe(false);
    }
    fitting = true;
    for (const id of ['economy.ship-select', 'finale.recruit-select']) {
      const selection = all.find(s => s.id === id)!;
      expect(selection.advance.on === 'state' && selection.advance.when()).toBe(true);
    }
  });
  it('fits the first recruitment batch into the available production slots', () => {
    const s = world();
    s.planets.base!.garrison = [];
    const ui = trainingUiFixture();
    let count = 1;
    ui.productionCount = () => count;
    const quantity = buildTrainingTour({ world: () => s, me: 'p1', data,
      baseline: trainingBaseline(s, 'p1', data), ui })
      .find(step => step.id === 'finale.recruit-quantity')!;
    expect(quantity.selector?.()).toContain('data-cncount="+"');
    expect(quantity.advance.on === 'state' && quantity.advance.when()).toBe(false);
    count = 6;
    expect(quantity.advance.on === 'state' && quantity.advance.when()).toBe(true);
    count = 7;
    expect(quantity.selector?.()).toContain('data-cncount="-"');
    expect(quantity.advance.on === 'state' && quantity.advance.when()).toBe(false);
  });

  it('teaches upgrading the seeded mine instead of ordering a duplicate', () => {
    const order = steps().find((s) => s.id === 'economy.mine-order')!;
    expect(order.target).toBe('#constructor [data-bw-up="mine"]');
    const tour = new SpotlightTour([order], { locate: () => null, render: () => {} });
    tour.start();
    tour.notifyAction('building.construct');
    expect(tour.active).toBe(true);
    tour.notifyAction('building.upgrade');
    expect(tour.active).toBe(false);
  });

  it('сохраняет двенадцать этапов и проверку каждого действия', () => {
    const all = steps(true);
    expect([...new Set(all.map((s) => s.stage))]).toEqual([...TRAINING_STAGES]);
    expect(new Set(all.map((s) => s.id)).size).toBe(all.length);
    expect(all.every((s) => s.advance.on !== 'tap')).toBe(true);
    expect(all.filter((s) => s.target || s.anchor || s.selector).length).toBeGreaterThan(75);
  });
  it('каждая инструкция переведена; кнопки телефона не попадают на ПК', () => {
    for (const s of steps(true)) {
      expect(ru[s.copy], s.copy).toBeTruthy();
      expect(en[s.copy], s.copy).toBeTruthy();
    }
    expect(steps().some((s) => s.target?.includes('mobile-send'))).toBe(false);
    expect(steps(true).some((s) => s.target?.includes('mobile-send'))).toBe(true);
  });
  it('пропуск и сворачивание работают при недоступной цели, а пауза отпускается', () => {
    const views: (SpotlightView | null)[] = [];
    const t = new SpotlightTour(steps(), { locate: () => null, render: (v) => views.push(v) });
    t.start();
    expect(t.holdsClock).toBe(true);
    t.tap();
    expect(views.at(-1)?.step.id).toBe('prep.base');
    t.collapse();
    expect(t.holdsClock).toBe(false);
    t.reopen();
    expect(t.holdsClock).toBe(true);
    t.skipStage();
    expect(views.at(-1)?.stage?.id).toBe('economy');
    t.skip();
    expect(t.holdsClock).toBe(false);
    expect(t.active).toBe(false);
  });
  it('пауза не останавливает ожидание строительства, исследования и погрузки', () => {
    const waits = [
      'economy.mine',
      'economy.ship',
      'research.grid',
      'assault.load',
      'finale.load',
      'retreat.battle',
      'retreat.repair', // корпус у дока чинится со временем — часы должны идти
    ];
    for (const id of waits) expect(steps().find((s) => s.id === id)?.holdClock, id).toBe(false);
  });
  it('обстрел не завершается после первого попадания: ждёт разрушения форта', () => {
    const s = world();
    const all = buildTrainingTour({
      world: () => s,
      me: 'p1',
      data,
      baseline: trainingBaseline(s, 'p1', data),
      ui: trainingUiFixture(),
    });
    const wait = all.find((x) => x.id === 'finale.target-bombard-wait')!;
    expect(wait.holdClock).toBe(false);
    if (wait.advance.on !== 'state') throw new Error('expected a state check');
    const fort = s.planets.target!.buildings.find((b) => b.type === 'fort')!;
    fort.hp = 1;
    expect(wait.advance.when()).toBe(false);
    s.planets.target!.buildings = s.planets.target!.buildings.filter((b) => b !== fort);
    expect(wait.advance.when()).toBe(true);
  });
  it('ремонт у дока: шаг смотрит на полосу корпуса и ждёт её роста, а не кнопку за металл', () => {
    // Ремонта за металл больше нет (заказ владельца 2026-11-01): кнопки `dockrepair` нет
    // ни на ПК, ни на телефоне, а приказ `fleet.repair` гейт не принимает.
    for (const mobile of [false, true]) {
      const repair = steps(mobile).find((s) => s.id === 'retreat.repair')!;
      expect(repair.target).toBe('[data-stat="hull"]');
      expect(repair.advance.on).toBe('state');
      expect(steps(mobile).some((s) => s.target?.includes('dockrepair'))).toBe(false);
    }
  });
  it('на телефоне плитка приказа ждёт закрытого окна сведений: оно прячет ряд приказов', () => {
    // Окно сведений (заказ владельца 2026-11-18) прячет ряд приказов. Шаг с плиткой «Курс»,
    // «Ещё» или «Бомбардировка» идёт за шагом «закройте окно», и между ними окно никто не
    // открывает; при свёрнутом листе такой шаг проходит сам.
    const all = steps(true);
    const tile = /^\[data-cmd="(move|more|bombard)"/;
    const tiles = all.flatMap((s, i) => (s.target && tile.test(s.target) ? [i] : []));
    expect(tiles.length).toBeGreaterThan(5);
    for (const i of tiles) {
      const before = all.slice(0, i).reverse();
      const guard = before.findIndex((s) => s.id.endsWith('-orders'));
      const opened = before.findIndex((s) => s.target === '#mobile-sheet [data-mobile="details"]');
      expect(guard, all[i]!.id).toBeGreaterThanOrEqual(0);
      expect(opened < 0 || opened > guard, all[i]!.id).toBe(true);
    }
    const guard = all.find((s) => s.id.endsWith('-orders'))!;
    expect(guard.advance.on === 'state' && guard.advance.when()).toBe(true);
    expect(steps().some((s) => s.id.endsWith('-orders'))).toBe(false);
  });
  it('неверный приказ не завершает разделение флота', () => {
    const split = steps().find((s) => s.id === 'fleet.split')!;
    const t = new SpotlightTour([split], { locate: () => null, render: () => {} });
    t.start();
    t.notifyAction('fleet.move');
    expect(t.active).toBe(true);
    t.notifyAction('fleet.split');
    expect(t.active).toBe(false);
  });
});
