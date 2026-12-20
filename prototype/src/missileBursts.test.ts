import { beforeEach, expect, it, vi } from 'vitest';
import type { DomainEvent } from '../../packages/shared-core/src/index';
import { FLAK_LIFE_MS, INTERCEPT_ARRIVAL } from './flakTiers';
import {
  clearMissileBursts,
  drawMissileBursts,
  hasInterceptBurst,
  interceptLock,
  receiveMissileBursts,
  rememberMissileApproach,
} from './missileBursts';
import { paintMissileBurst } from './missileBurstArt';
import { drawMissile } from '../../packages/client/src/ordnanceView';

vi.mock('../../packages/client/src/ordnanceView', () => ({ drawMissile: vi.fn() }));

const prefs = vi.hoisted(() => ({ motion: true, offset: 0 }));
vi.mock('./graphicsPrefs', () => ({ motionOn: () => prefs.motion, glowOn: () => false }));
vi.mock('./mapCamera', () => ({
  visible: () => true,
  cam: { scale: 2 },
  world: (p: { x: number; y: number }) => ({ x: p.x + prefs.offset, y: p.y }),
}));
vi.mock('./missileBurstArt', async (original) => ({
  ...(await original<typeof import('./missileBurstArt')>()),
  paintMissileBurst: vi.fn(),
}));

const point = { x: 23, y: 17 };
const ctx = {} as CanvasRenderingContext2D;
const make = (extra: Record<string, unknown> = {}): DomainEvent => ({
  type: 'missile.burst',
  payload: {
    owner: 'p',
    missileId: 'm',
    unit: 'shard_missile',
    outcome: 'impact',
    point,
    ...extra,
  },
});
beforeEach(() => {
  clearMissileBursts();
  prefs.motion = true;
  prefs.offset = 0;
  vi.clearAllMocks();
});

it('paints a salvo once at the confirmed point using the current camera and last visible direction', () => {
  rememberMissileApproach('m', { x: 23, y: 3 }, point, point, '#fff');
  receiveMissileBursts([make(), make({ missileId: 'm2' }), make()], 'p', 100);
  prefs.offset = 4;
  drawMissileBursts(ctx, 200);
  expect(paintMissileBurst).toHaveBeenCalledTimes(1);
  expect(paintMissileBurst).toHaveBeenCalledWith(
    ctx,
    { x: 27, y: 17 },
    'shard_missile',
    true,
    100,
    Math.PI / 2,
    1,
    true,
  );
  drawMissileBursts(ctx, 2000);
  receiveMissileBursts([make()], 'p', 2200);
  drawMissileBursts(ctx, 2200);
  expect(paintMissileBurst).toHaveBeenCalledTimes(1);
});

it('breakup coincides with the existing trace reaching the missile, not the defended planet', () => {
  const at = 100 + FLAK_LIFE_MS * INTERCEPT_ARRIVAL;
  rememberMissileApproach('m', { x: 1, y: 17 }, point, { x: 13, y: 17 }, '#faf');
  receiveMissileBursts([make({ outcome: 'intercept', unit: 'nuclear_missile' })], 'p', 100);
  expect(hasInterceptBurst(point)).toBe(true);
  expect(interceptLock(point, (100 + at) / 2)).toEqual({ x: 18, y: 17 });
  expect(interceptLock(point, at + 1)).toBeUndefined();
  drawMissileBursts(ctx, (100 + at) / 2);
  expect(drawMissile).toHaveBeenCalledWith(
    ctx,
    { x: 18, y: 17 },
    { x: 19, y: 17 },
    '#faf',
    'nuclear_missile',
    undefined,
    1,
    expect.any(Function),
  );
  expect(paintMissileBurst).not.toHaveBeenCalled();
  drawMissileBursts(ctx, at);
  expect(drawMissile).toHaveBeenCalledTimes(1);
  expect(paintMissileBurst).toHaveBeenCalledWith(
    ctx,
    point,
    'nuclear_missile',
    false,
    0,
    0,
    1,
    true,
  );
  clearMissileBursts();
  expect(hasInterceptBurst(point)).toBe(false);
  receiveMissileBursts([make({ outcome: 'shuttle' })], 'p', at);
  drawMissileBursts(ctx, at + 1);
  expect(paintMissileBurst).toHaveBeenLastCalledWith(
    ctx,
    point,
    'shard_missile',
    false,
    1,
    0,
    1,
    true,
  );
});

it('never replays blind, malformed, disabled or previous-match effects', () => {
  receiveMissileBursts(
    [
      make({ owner: 'q' }),
      make({ unobservedBy: 'p' }),
      make({ point: { x: NaN, y: 0 } }),
      make({ outcome: 'missed' }),
      { type: 'missile.missed', payload: { missileId: 'm' } },
      { type: 'missileDefense.fired', payload: { destroyed: false } },
    ],
    'p',
    100,
  );
  drawMissileBursts(ctx, 200);
  prefs.motion = false;
  receiveMissileBursts([make()], 'p', 200);
  prefs.motion = true;
  drawMissileBursts(ctx, 250);
  receiveMissileBursts([make({ missileId: 'new' })], 'p', 300);
  clearMissileBursts();
  drawMissileBursts(ctx, 301);
  expect(paintMissileBurst).not.toHaveBeenCalled();
});

it('caps large batches and uses the cheaper draw path', () => {
  receiveMissileBursts(
    Array.from({ length: 60 }, (_, x) => make({ missileId: 'm' + x, point: { x, y: 1 } })),
    'p',
    0,
  );
  drawMissileBursts(ctx, 100);
  expect(paintMissileBurst).toHaveBeenCalledTimes(20);
  expect(vi.mocked(paintMissileBurst).mock.calls.every((args) => args[7] === false)).toBe(true);
});
