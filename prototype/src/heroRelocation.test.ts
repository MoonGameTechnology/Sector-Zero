import { beforeEach, expect, it, vi } from 'vitest';
import type { GameState } from '../../packages/shared-core/src/index';
import {
  clearTransits,
  drawTransits,
  noteTransit,
  prepareTransits,
  transitReveal,
} from './heroRelocation';
import { paintTransit } from './heroRelocationArt';

const prefs = vi.hoisted(() => ({ motion: true, seen: true }));
vi.mock('./graphicsPrefs', () => ({ motionOn: () => prefs.motion }));
vi.mock('./heroRelocationArt', () => ({ paintTransit: vi.fn() }));
vi.mock('./fleetGeometry', () => ({ fleetAnchor: () => ({ x: 98, y: 50 }) }));
vi.mock('./mapCamera', () => ({ visible: () => true, world: (p: unknown) => p }));
vi.mock('./fleetLosses', () => ({
  lastHull: () => (prefs.seen ? { owner: 'me', point: { x: 12, y: 9 } } : undefined),
}));
const payload = { owner: 'me', heroId: 'h', fleetId: 'f', to: 'home' };
const jump = { type: 'hero.jumped', payload };
const ctx = {} as CanvasRenderingContext2D;
let state: GameState;
beforeEach(() => {
  clearTransits();
  vi.clearAllMocks();
  prefs.motion = prefs.seen = true;
  state = {
    time: 1,
    heroes: {
      h: { alive: true, owner: 'me', fleetId: 'f', cooldowns: { 'fx:jump': 50, 'fx:recall': 40 } },
    },
    fleets: { f: { owner: 'me', location: 'home' } },
    planets: { home: { position: { x: 80, y: 30 } } },
  } as unknown as GameState;
});

it.each(['hero.jumped', 'hero.recalled'])(
  'uses the last visible ship position and live destination once for %s',
  (type) => {
    const event = { type, payload };
    noteTransit(state, 'me', event, 10);
    expect(transitReveal('f', 100)).toBe(0);
    expect(transitReveal('other', 100)).toBe(1);
    noteTransit(state, 'me', event, 500);
    drawTransits(state, ctx, 810);
    expect(paintTransit).toHaveBeenCalledWith(
      ctx,
      0.8,
      type === 'hero.recalled',
      { x: 12, y: 9 },
      expect.anything(),
      { x: 98, y: 50 },
      { x: 80, y: 30 },
    );
    expect(transitReveal('f', 810)).toBeGreaterThan(0);
    expect(transitReveal('f', 940)).toBe(1);
    prepareTransits(state, 'me', 1700);
    noteTransit(state, 'me', event, 1800);
    drawTransits(state, ctx, 1900);
    expect(paintTransit).toHaveBeenCalledTimes(1);
  },
);

it('ignores snapshots, foreign or hidden casts, mismatched destinations and reduced motion', () => {
  drawTransits(state, ctx, 1);
  noteTransit(state, 'other', jump, 2);
  for (const change of [{ owner: 'other' }, { unobservedBy: 'me' }, { to: 'wrong' }])
    noteTransit(state, 'me', { ...jump, payload: { ...payload, ...change } }, 3);
  drawTransits(state, ctx, 4);
  prefs.motion = false;
  noteTransit(state, 'me', jump, 5);
  prefs.motion = true;
  noteTransit(state, 'me', jump, 6);
  drawTransits(state, ctx, 7);
  expect(paintTransit).not.toHaveBeenCalled();
});

it('does not invent a departure for an offscreen fleet and yields immediately to battle', () => {
  prefs.seen = false;
  noteTransit(state, 'me', jump, 10);
  expect(transitReveal('f', 20)).toBe(1);
  drawTransits(state, ctx, 800);
  expect(vi.mocked(paintTransit).mock.calls[0]?.[3]).toBeUndefined();
  state.fleets.f!.battleId = 'battle';
  prepareTransits(state, 'me', 810);
  drawTransits(state, ctx, 810);
  expect(paintTransit).toHaveBeenCalledTimes(1);
});
