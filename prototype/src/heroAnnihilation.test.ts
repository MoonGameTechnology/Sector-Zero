import { afterEach, describe, expect, it } from 'vitest';
import type { DomainEvent, GameState } from '../../packages/shared-core/src/index';
import { clearFractures, drawCastBeams, fractureAt, noteFracture, pruneFractures } from './heroAnnihilation';

const world = (kind = 'dead_world', owner: string | null = null) =>
  ({ planets: { target: { kind, owner } } }) as unknown as GameState;
const visible = () => true;
const hidden = () => false;
const destroyed = { type: 'planet.destroyed', payload: { planetId: 'target', by: 'a', cause: 'annihilate' } };
const legacy = { ...destroyed, payload: { planetId: 'target', by: 'a' } };
const cast = { type: 'hero.ability.used', payload: { owner: 'a', target: 'target', type: 'annihilate' } };
const note = (event: DomainEvent, batch: DomainEvent[], me = 'a') =>
  noteFracture(world(), me, event, batch, 100, visible, true);
const frame = () => fractureAt('target', 600);

afterEach(clearFractures);

describe('«Раскол» — только опознанный результат аннигиляции', () => {
  it('наблюдателю достаточно результата без сведений о герое, повтор события не перезапускает эффект', () => {
    note(destroyed, [destroyed], 'watcher');
    noteFracture(world(), 'watcher', destroyed, [destroyed], 300, visible, true);
    expect(frame()).toMatchObject({ age: 0.5, label: 0 });
    pruneFractures(world(), 'watcher', 2400, visible, true);
    expect(frame()).toBeUndefined();
  });

  it('старый набор правил требует подтверждения самого навыка для той же планеты', () => {
    note(legacy, [legacy]);
    note(legacy, [legacy, { ...cast, payload: { ...cast.payload, target: 'elsewhere' } }]);
    note(legacy, [legacy, { ...cast, payload: { ...cast.payload, type: 'devour' } }]);
    note(legacy, [legacy, cast], 'watcher');
    note(cast, [cast]);
    expect(frame()).toBeUndefined();
    note(legacy, [legacy, cast]);
    expect(frame()?.age).toBe(0.5);
  });

  it('тип события осады имеет приоритет, повреждённое событие и отклонённый приказ не запускают вспышку', () => {
    note({ ...destroyed, payload: { ...destroyed.payload, cause: 'devour' } }, [cast]);
    note({ ...destroyed, payload: null }, []);
    noteFracture(world('planet'), 'a', destroyed, [], 100, visible, true);
    expect(frame()).toBeUndefined();
  });

  it('не проигрывает старый удар при появлении в обзоре или включении анимации', () => {
    noteFracture(world(), 'a', destroyed, [], 100, hidden, true);
    noteFracture(world(), 'a', destroyed, [], 100, visible, false);
    note({ ...destroyed, payload: { ...destroyed.payload, unobservedBy: 'a' } }, [destroyed]);
    pruneFractures(world(), 'a', 250, visible, true);
    expect(frame()).toBeUndefined();
  });

  it('обрывает эффект при потере контакта, смене игрока, захвате и отключении движения', () => {
    for (const cut of [
      () => pruneFractures(world(), 'a', 300, hidden, true),
      () => pruneFractures(world(), 'b', 300, visible, true),
      () => pruneFractures(world('dead_world', 'b'), 'a', 300, visible, true),
      () => pruneFractures(world(), 'a', 300, visible, false),
    ]) {
      note(destroyed, [destroyed]);
      expect(frame()).toBeDefined();
      cut();
      expect(frame()).toBeUndefined();
    }
  });
});

it('«Схождение» следует за кораблём героя, без подмены соседним флотом или утечки наблюдателю', () => {
  const state = world();
  state.planets.target!.position = { x: 90, y: 80 };
  const hero = { id: 'hero', owner: 'a', alive: true, fleetId: 'ship', location: 'home' };
  Object.assign(state, { heroes: { hero }, fleets: { ship: { id: 'ship', owner: 'a' } } });
  const own = { ...cast, payload: { ...cast.payload, heroId: 'hero' } };
  const points: number[] = [];
  function render(viewer: string, seen = true, x = 10) {
    drawCastBeams(state, viewer, 500, () => seen, () => ({ x, y: 0 }), visible, p => p,
      (a, b) => { expect(b).toEqual({ x: 90, y: 80 }); points.push(a.x); });
  }
  noteFracture(state, 'watcher', destroyed, [destroyed, own], 100, visible, true);
  render('watcher');
  clearFractures();
  noteFracture(state, 'a', destroyed, [destroyed, own], 100, visible, true);
  render('watcher');
  render('a', false);
  render('a');
  render('a', true, 12);
  hero.fleetId = 'other';
  render('a');
  expect(points).toEqual([10, 12]);
  clearFractures();
});
