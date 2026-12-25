import { afterEach, describe, expect, it } from 'vitest';
import type { GameState, TempLane } from '../../packages/shared-core/src/index';
import { clearCorridors, corridorFrames, noteCorridor } from './heroCorridor';

const lane: TempLane = {
  id: 'one', owner: 'A', from: 'x', to: 'y', addedLink: true, expiresAt: 60_000, speedBonus: 0.5, tier: 1,
};
const state = (tempLanes: TempLane[], linked = true) => ({
  tempLanes, planets: { x: { links: linked ? ['y'] : [] }, y: { links: linked ? ['x'] : [] } },
}) as unknown as GameState;
const frames = (world: GameState, ms: number, motion = true) =>
  corridorFrames(world, 'A', () => false, 0, ms, motion);
const event = (type: 'created' | 'expired', cast = lane) => ({
  type: 'hero.path.' + type,
  payload: { from: cast.from, to: cast.to, owner: cast.owner, laneId: cast.id },
});

afterEach(clearCorridors);

describe('«Коридор» на карте', () => {
  it('сохранённый проход виден сразу, а живое открытие отсчитывается от единственного события', () => {
    const s = state([lane]);
    expect(frames(s, 0)[0]!.age).toBeGreaterThan(1);
    noteCorridor(s, 'A', event('created'), 50, true);
    noteCorridor(s, 'A', event('created'), 125, true);
    expect(frames(s, 250)).toMatchObject([{ age: 0.2, passage: true, msLeft: null }]);
    expect(frames(s, 350, false)).toEqual(frames(s, 600, false));
    expect(frames(s, 750)[0]!.age).toBeGreaterThan(1);
  });

  it.each([true, false])('после закрытия сохраняет форму до конца вспышки, дорога осталась — %s', linked => {
    const closed = state([], linked);
    noteCorridor(closed, 'A', event('expired'), 100, true);
    expect(frames(closed, 375)).toMatchObject([{ closing: 0.275, passage: !linked, msLeft: null }]);
    expect(frames(closed, 920)).toEqual([]);
  });

  it('при наложении встречных проходов показывает одну пару врат без ложного закрытия', () => {
    const second = { ...lane, id: 'two', from: lane.to, to: lane.from, addedLink: false };
    const s = state([lane, second]);
    noteCorridor(s, 'A', event('created', second), 100, true);
    expect(frames(s, 100)).toMatchObject([{ passage: true }]);
    const remaining = state([{ ...second, addedLink: true }]);
    noteCorridor(remaining, 'A', event('expired'), 200, true);
    const [frame] = frames(remaining, 300);
    expect(frame).toMatchObject({ passage: true, laneId: 'two' });
    expect(frame!.closing).toBeUndefined();
    expect(frame!.age).toBeGreaterThan(1);
  });

  it('события соперника и предыдущей карты не оставляют следов', () => {
    const foe = { ...lane, owner: 'B' };
    const s = state([foe]);
    noteCorridor(s, 'A', event('created', foe), 0, true);
    expect(frames(s, 20)).toEqual([]);
    const closed = state([], false);
    noteCorridor(closed, 'A', event('expired', foe), 50, true);
    expect(frames(closed, 70)).toEqual([]);
    noteCorridor(closed, 'A', event('expired'), 100, true);
    clearCorridors();
    expect(frames(closed, 200)).toEqual([]);
  });
});
