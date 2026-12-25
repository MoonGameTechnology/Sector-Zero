import { beforeEach, expect, it, vi } from 'vitest';
import type { DomainEvent, GameState } from '../../packages/shared-core/src/index';
import { clearMapOutcomes, drawMapOutcomes, receiveMapOutcomes } from './mapOutcomes';
import { beginGaugeFrame, gaugeImpact, beginHitFrame, noteHitPose, reserveHitSpace } from './fleetHits';
import { paintHit } from './fleetHitArt';
import { lossSlot, paintLossTag, type HitBox } from './fleetHitLabels';

const fog = vi.hoisted(() => ({ hidden: new Set<string>(), motion: true }));
vi.mock('./mapFog', () => ({
  battleKnown: () => true,
  known: () => true,
  fleetSeen: (f: { id: string }) => !fog.hidden.has(f.id),
}));
vi.mock('./mapCamera', () => ({ viewWidth: () => 360 }));
vi.mock('./graphicsPrefs', () => ({ motionOn: () => fog.motion, glowOn: () => false }));
vi.mock('./fleetHitArt', async (load) => ({ ...(await load<typeof import('./fleetHitArt')>()), paintHit: vi.fn() }));
vi.mock('./fleetHitLabels', async (load) => ({
  ...(await load<typeof import('./fleetHitLabels')>()),
  paintLossTag: vi.fn(),
}));

const ids = ['a', 'b', 'c', 'd', 'e'];
const positions = [
  [132, 157],
  [132, 194],
  [219, 139],
  [219, 176],
  [219, 213],
] as const;
function fixture() {
  const fleets = ids.map((id, i) => ({ id, owner: i < 2 ? 'one' : id }));
  const sides = fleets.map(({ id, owner }) => ({ owner, ref: { kind: 'fleet', fleetId: id } }));
  return {
    fleets: Object.fromEntries(fleets.map((f) => [f.id, f])),
    battles: { B: { sides } },
    planets: {},
    players: {},
  } as unknown as GameState;
}
function round(n: number, losses: number[]): DomainEvent {
  return {
    type: 'combat.round',
    payload: {
      battleId: 'B',
      location: 'P',
      round: n,
      phase: 'orbital',
      sides: losses.map((lost, i) => ({
        owner: i < 2 ? 'one' : ids[i],
        sourceIndex: i < 2 ? 2 : 0,
        impact: { lost: Math.max(0, lost), hull: lost >= 0, shield: lost < 0 },
      })),
    },
  };
}
const ctx = { canvas: { clientHeight: 420 } } as CanvasRenderingContext2D;
function frame(s: GameState, age = 400) {
  beginHitFrame();
  const blocked: HitBox[] = [{ x: 110, y: 80, w: 140, h: 30 }];
  positions.forEach(([x, y], i) => {
    const id = ids[i]!;
    if (!s.fleets[id] || fog.hidden.has(id)) return;
    noteHitPose(id, { x, y, ang: 0 }, 'cruiser', 1, '#ffffff');
    blocked.push({ x: x + (i < 2 ? -55 : 15), y: y - 11, w: 40, h: 22 });
    blocked.push({ x: x - 12, y: y - 12, w: 24, h: 24 });
  });
  for (const box of blocked) reserveHitSpace(box);
  drawMapOutcomes(s, ctx, performance.now() + age);
  return blocked;
}

beforeEach(() => {
  clearMapOutcomes();
  vi.clearAllMocks();
  fog.hidden.clear();
  fog.motion = true;
});

it('fits five distinct loss callouts around ships, counters and the clock, even for co-owned fleets', () => {
  const s = fixture();
  const hit = round(1, [2, 1, 3, 5, 12]);
  receiveMapOutcomes(s, 'one', [hit, hit]);
  const blocked = frame(s);
  expect(paintHit).toHaveBeenCalledTimes(5);
  expect(vi.mocked(paintLossTag).mock.calls.map((call) => call[3])).toEqual([2, 1, 3, 5, 12]);
  for (const [, , tag] of vi.mocked(paintLossTag).mock.calls) {
    expect(tag.x).toBeGreaterThanOrEqual(0);
    expect(tag.x + tag.w).toBeLessThanOrEqual(360);
    expect(
      blocked.some(
        (b) => b.x < tag.x + tag.w && tag.x < b.x + b.w && b.y < tag.y + tag.h && tag.y < b.y + b.h,
      ),
    ).toBe(false);
    blocked.push(tag);
  }
});

it('coalesces a batch, skips replayed rounds and expires in real time', () => {
  const s = fixture();
  receiveMapOutcomes(s, 'one', [round(1, [2]), round(2, [1]), round(1, [2])]);
  frame(s);
  expect(paintLossTag).toHaveBeenCalledTimes(1);
  expect(vi.mocked(paintLossTag).mock.calls[0]![3]).toBe(3);
  frame(s, 2300);
  expect(paintHit).toHaveBeenCalledTimes(1);
  clearMapOutcomes();
  frame(s);
  expect(paintLossTag).toHaveBeenCalledTimes(1);
});

it('uses the confirmed visible source and keeps absorption separate from hull damage', () => {
  const s = fixture();
  receiveMapOutcomes(s, 'one', [round(1, [-1, 0, 0])]);
  frame(s);
  const calls = vi.mocked(paintHit).mock.calls;
  expect(calls[0]![2]).toMatchObject({ x: 219, y: 139 });
  expect(calls[0]![3]).toMatchObject({ shield: true, hull: false });
  expect(calls[1]![3]).toMatchObject({ shield: false, hull: true });
  expect(paintLossTag).not.toHaveBeenCalled();
});

it('suppresses hidden and destroyed fleets, including after battle resolution and during playback', () => {
  const s = fixture();
  delete s.battles.B;
  delete s.fleets.b;
  fog.hidden.add('c');
  receiveMapOutcomes(s, 'one', [
    round(1, [1, 2, 3]),
    {
      type: 'battle.resolved',
      payload: { battleId: 'B', fleets: ids },
    },
  ]);
  fog.hidden.clear();
  fog.motion = false;
  frame(s);
  expect(paintHit).toHaveBeenCalledTimes(1);
  expect(vi.mocked(paintHit).mock.calls[0]![2]).toBeUndefined();
  expect(paintLossTag).toHaveBeenCalledTimes(1);
  fog.hidden.add('a');
  frame(s);
  expect(paintHit).toHaveBeenCalledTimes(1);
});

it('routes the middle leader through the gap in a three-fleet formation', () => {
  const badges = [31, 67, 103].map((y) => ({ x: 118, y, w: 38, h: 25 }));
  const hulls = [58, 80, 102].map((y) => ({ x: 88, y: y - 12, w: 24, h: 24 }));
  const box = lossSlot({ x: 100, y: 80 }, 4, [...badges, ...hulls], 300, 240, 1)!;
  expect(box.x).toBeGreaterThan(156);
  const mid = box.y + box.h / 2;
  expect(badges.every((b) => mid < b.y || mid > b.y + b.h)).toBe(true);
});

it('routes the loss leader between the round counters of three defenders', () => {
  const pose = { x: 334, y: 164 };
  const counters = [120, 164, 208].map((y) => ({
    x: (y === 164 ? 392 : 385) - 21, y: y - 19, w: 42, h: 38,
  }));
  const ships = [137, 164, 191].map((y) => ({
    x: (y === 164 ? 334 : 331) - 12, y: y - 12, w: 24, h: 24,
  }));
  const box = lossSlot(pose, 4, [...counters, ...ships], 520, 322, 1)!;
  expect(box.x).toBeGreaterThan(413);
  const mid = box.y + box.h / 2;
  expect(counters.every((b) => mid < b.y || mid > b.y + b.h)).toBe(true);
});

it('keeps the counter readable when no free label fits', () => {
  expect(lossSlot({ x: 40, y: 40 }, 3, [{ x: 0, y: 0, w: 360, h: 300 }], 360, 300)).toBeUndefined();
});

it('starts only the confirmed arc at impact, keeps the old pools across frames and clears them between matches', () => {
  const s = fixture();
  const full = { hull: { cur: 100, max: 100 }, shield: { cur: 80, max: 80 } };
  const lower = { hull: full.hull, shield: { cur: 40, max: 80 } };
  const clock = vi.spyOn(performance, 'now').mockReturnValue(2000);
  try {
    expect(gaugeImpact('a', full, 1999)).toBeNull();
    receiveMapOutcomes(s, 'one', [round(1, [-1, 0, 0])]);
    frame(s);
    beginGaugeFrame();
    const impact = gaugeImpact('a', lower, 2150)!;
    expect(impact.age).toBe(0);
    expect(impact.hit).toMatchObject({ shield: true, hull: false, before: full });
    expect(gaugeImpact('d', lower, 2150)).toBeNull();
    beginGaugeFrame();
    expect(gaugeImpact('a', lower, 2390)?.hit.before).toEqual(full);
    fog.motion = false;
    expect(gaugeImpact('a', lower, 2390)).toBeNull();
    clearMapOutcomes();
    fog.motion = true;
    expect(gaugeImpact('a', lower, 2400)).toBeNull();
  } finally {
    clock.mockRestore();
  }
});
