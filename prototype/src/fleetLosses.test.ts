import { beforeEach, expect, it, vi } from 'vitest';
import type { Fleet, GameState } from '../../packages/shared-core/src/index';
import { clearMapOutcomes, drawMapOutcomes, receiveMapOutcomes } from './mapOutcomes';
import { lostHullPoint, beginFleetFrame, lossAtPlanet, rememberHull } from './fleetLosses';
import { paintFleetLoss } from './fleetLossArt';

const flags = vi.hoisted(() => ({ motion: true, known: true, offset: 0 }));
vi.mock('./mapCamera', () => ({
  visible: () => true,
  unworld: ({ x, y }: { x: number; y: number }) => ({ x: x - flags.offset, y }),
  world: ({ x, y }: { x: number; y: number }) => ({ x: x + flags.offset, y }),
}));
vi.mock('./mapFog', () => ({ known: () => flags.known, fleetSeen: () => true }));
vi.mock('./graphicsPrefs', () => ({ motionOn: () => flags.motion }));
vi.mock('./fleetLossArt', () => ({ LOSS_MS: 1800, paintFleetLoss: vi.fn() }));
const s = { fleets: {}, battles: {}, planets: {} } as GameState;
const ctx = {} as CanvasRenderingContext2D;
const death = { type: 'fleet.destroyed', payload: { owner: 'red', fleetId: 'f' } };
const unit = { type: 'unit.died', payload: { ...death.payload, at: 'p', count: 1 } };
const last = { ...unit, payload: { ...unit.payload, fleetLost: true } };
function seen(id = 'f', owner = 'red') {
  rememberHull(
    { id, owner } as Fleet,
    { x: 28, y: 62, ang: 1 },
    'heavyCruiser',
    '#ff695c',
    1,
    true,
  );
}
function draw(ms = 80) {
  drawMapOutcomes(s, ctx, performance.now() + ms);
}
beforeEach(() => {
  clearMapOutcomes();
  vi.clearAllMocks();
  Object.assign(flags, { motion: true, known: true, offset: 0 });
  beginFleetFrame();
  seen();
});

it('uses the last drawn silhouette, heading and world position exactly once across repeated batches', () => {
  receiveMapOutcomes(s, 'blue', [last]);
  receiveMapOutcomes(s, 'blue', [last]);
  flags.offset = 15;
  draw();
  expect(paintFleetLoss).toHaveBeenCalledTimes(1);
  expect(paintFleetLoss).toHaveBeenCalledWith(
    ctx,
    expect.objectContaining({ shape: 'heavyCruiser', angle: 1 }),
    { x: 43, y: 62 },
    expect.any(Number),
    true,
  );
  draw(1900);
  expect(paintFleetLoss).toHaveBeenCalledTimes(1);
});
it('shows both sides of a mutual loss and clears on match switch', () => {
  seen('g', 'blue');
  receiveMapOutcomes(s, 'blue', [
    unit,
    death,
    { ...death, payload: { fleetId: 'g', owner: 'blue' } },
  ]);
  draw();
  expect(paintFleetLoss).toHaveBeenCalledTimes(2);
  clearMapOutcomes();
  receiveMapOutcomes(s, 'blue', [last]);
  draw();
  expect(paintFleetLoss).toHaveBeenCalledTimes(2);
});
it('ignores a merger, partial damage, spent missiles, wrong owner, lost visibility and stale frames', () => {
  receiveMapOutcomes(s, 'red', [
    unit,
    { ...death, type: 'fleet.merged' },
    { ...death, payload: { ...death.payload, spent: true } },
  ]);
  receiveMapOutcomes(s, 'green', [{ ...death, payload: { ...death.payload, owner: 'green' } }]);
  receiveMapOutcomes({ ...s, fleets: { f: { id: 'f' } as Fleet } }, 'red', [death]);
  flags.known = false;
  receiveMapOutcomes(s, 'blue', [unit, death]);
  beginFleetFrame();
  receiveMapOutcomes(s, 'blue', [last]);
  draw();
  expect(paintFleetLoss).not.toHaveBeenCalled();
});
it('drops pending particles when motion is disabled and never replays them', () => {
  receiveMapOutcomes(s, 'red', [death]);
  flags.motion = false;
  draw();
  flags.motion = true;
  draw();
  expect(paintFleetLoss).not.toHaveBeenCalled();
});

it('keeps the name below the planet during breakup, but never moves it for a road interception', () => {
  for (const road of [true, false]) {
    const f = {
      id: 'f',
      owner: 'red',
      battleId: 'b',
      location: 'p',
      edge: road ? { from: 'p', to: 'q', t: 0.4 } : null,
    } as Fleet;
    rememberHull(f, { x: 28, y: 62, ang: 1 }, 'cruiser', '#ff695c', 1, true);
    receiveMapOutcomes(s, 'blue', [last]);
    expect(lossAtPlanet('p')).toBe(!road);
    expect(lossAtPlanet('q')).toBe(false);
    draw(1900);
    expect(lossAtPlanet('p')).toBe(false);
  }
});

it('holds the last visible hull until the planetary railgun reaches it', () => {
  receiveMapOutcomes(s, 'blue', [
    { type: 'aa.fired', payload: { planetId: 'p', fleetId: 'f', tier: 'orbital' } }, last,
  ]);
  expect(lostHullPoint('f')).toEqual({ x: 28, y: 62 });
  draw(260);
  expect(vi.mocked(paintFleetLoss).mock.calls[0]?.[3]).toBe(0);
  draw(520);
  expect(vi.mocked(paintFleetLoss).mock.calls[1]?.[3]).toBeGreaterThan(0);
  clearMapOutcomes();
  expect(lostHullPoint('f')).toBeUndefined();
});
