import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GameState } from '../../packages/shared-core/src/index';
import { clearMapOutcomes, receiveMapOutcomes } from './mapOutcomes';
import { drawTransits, prepareTransits, transitReveal } from './heroRelocation';
import { paintMobilization } from './heroMobilizationArt';

const prefs = vi.hoisted(() => ({ motion: true }));
vi.mock('./graphicsPrefs', () => ({ motionOn: () => prefs.motion, glowOn: () => false }));
vi.mock('./heroMobilizationArt', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./heroMobilizationArt')>()),
  paintMobilization: vi.fn(),
}));
vi.mock('./fleetGeometry', () => ({
  fleetAnchor: (f: { id: string }) => ({ x: f.id === 'guard' ? 20 : 67, y: 50, ang: -0.5 }),
}));
vi.mock('./mapCamera', () => ({ visible: () => true, world: (p: unknown) => p, mapShipZoom: () => 1.18 }));
const payload = { owner: 'me', heroId: 'h', fleetId: 'f', at: 'p' };
const ctx = {} as CanvasRenderingContext2D;
let state: GameState;
afterEach(() => {
  vi.restoreAllMocks();
  clearMapOutcomes();
});
function spawn(extra: Record<string, string> = {}) {
  receiveMapOutcomes(state, 'me', [{ type: 'hero.spawned', payload: { ...payload, ...extra } }]);
}
function frame(ms: number) {
  const now = 1000 + ms;
  prepareTransits(state, 'me', now);
  drawTransits(state, ctx, now);
  return transitReveal('f', now);
}

beforeEach(() => {
  clearMapOutcomes();
  vi.clearAllMocks();
  prefs.motion = true;
  vi.spyOn(performance, 'now').mockReturnValue(1000);
  state = {
    time: 1,
    players: { me: {} },
    heroes: { h: { alive: true, owner: 'me', fleetId: 'f' } },
    fleets: {
      f: { id: 'f', owner: 'me', location: 'p', units: [{ unit: 'hero', count: 1 }] },
      guard: { id: 'guard', owner: 'me', location: 'p', units: [{ unit: 'cruiser', count: 6 }] },
    },
    planets: { p: { owner: 'me', position: { x: 80, y: 30 } } },
    diplomacy: { 'ally|me': 'alliance' },
  } as unknown as GameState;
});

it.each([
  ['me', false, 'projection', 1010],
  ['me', true, 'dash', 710],
  ['ally', true, 'dash', 710],
  ['ally', false, 'convergence', 760],
] as const)(
  'chooses by the confirmed destination (%s, beside fleet %s)',
  (owner, beside, mode, delay) => {
    state.planets.p!.owner = owner;
    const original = structuredClone(state);
    spawn(beside ? { beside: 'guard' } : {});
    expect(frame(500)).toBe(0);
    expect(paintMobilization).toHaveBeenCalledWith(
      ctx,
      0.5,
      mode,
      beside ? { x: 20, y: 50, ang: -0.5 } : { x: 80, y: 30 },
      { x: 67, y: 50, ang: -0.5 },
      'flagshipCommand',
      1.18,
    );
    expect(transitReveal('guard', 1500)).toBe(1);
    expect(frame(delay + 145)).toBeCloseTo(0.5);
    expect(frame(delay + 300)).toBe(1);
    expect(frame(1700)).toBe(1);
    vi.mocked(performance.now).mockReturnValue(3000);
    spawn(beside ? { beside: 'guard' } : {});
    expect(transitReveal('f', 3050)).toBe(1);
    expect(state).toEqual(original);
  },
);

it('does not anticipate success from timers or play for a foreign, unseen or cancelled deployment', () => {
  receiveMapOutcomes(
    state,
    'me',
    ['hero.mobilization.started', 'hero.mobilization.complete', 'hero.mobilization.cancelled'].map(
      (type) => ({ type, payload }),
    ),
  );
  spawn({ owner: 'ally' });
  spawn({ unobservedBy: 'me' });
  spawn({ at: 'elsewhere' });
  expect(frame(500)).toBe(1);
  expect(paintMobilization).not.toHaveBeenCalled();
});
it('ends immediately if the host leaves and never substitutes another fleet', () => {
  spawn({ beside: 'guard' });
  expect(frame(50)).toBe(0);
  delete state.fleets.guard;
  expect(frame(100)).toBe(1);
  expect(paintMobilization).toHaveBeenCalledTimes(1);
});
it('shows the ship immediately in battle, when motion is disabled and after switching sessions', () => {
  prefs.motion = false;
  spawn();
  prefs.motion = true;
  spawn();
  expect(frame(25)).toBe(1);
  clearMapOutcomes();
  spawn();
  state.fleets.f!.battleId = 'b';
  expect(frame(25)).toBe(1);
  clearMapOutcomes();
  expect(frame(25)).toBe(1);
  expect(paintMobilization).not.toHaveBeenCalled();
});
it('does not mark a neutral as an ally or trace a foreign host', () => {
  state.planets.p!.owner = 'neutral';
  spawn();
  expect(frame(10)).toBe(1);
  clearMapOutcomes();
  state.fleets.guard!.owner = 'ally';
  spawn({ beside: 'guard' });
  expect(frame(10)).toBe(1);
  expect(paintMobilization).not.toHaveBeenCalled();
});
