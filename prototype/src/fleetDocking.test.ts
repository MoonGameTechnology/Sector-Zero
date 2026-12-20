import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Fleet, GameState } from '../../packages/shared-core/src/index';
import { badgeHit, drawFleetBadges, fleetBadgeBox } from './fleetBadges';
import { activeDock, dockingAngle, prepareUndocking, hullReveal, undocking } from './fleetDocking';
import { beginFleetFrame, rememberHull } from './fleetLosses';
import { clearMapOutcomes, receiveMapOutcomes } from './mapOutcomes';

const flags = vi.hoisted(() => ({ motion: true }));
vi.mock('./mapCamera', () => ({ unworld: (p: unknown) => p, viewWidth: () => 600 }));
vi.mock('./graphicsPrefs', () => ({ motionOn: () => flags.motion, glowOn: () => false }));

const make = (id: string, count: number) =>
  ({
    id,
    owner: 'p',
    location: 'base',
    movement: null,
    battleId: null,
    units: [{ unit: 'cruiser', count }],
  }) as Fleet;
const small = make('a', 7);
const base = make('b', 13);
const merged = make('b', 20);
const state = (...fleets: Fleet[]) =>
  ({
    time: 100,
    players: { p: {} },
    strikes: [],
    battles: {},
    planets: {},
    fleets: Object.fromEntries(fleets.map((f) => [f.id, f])),
  }) as unknown as GameState;
const event = { type: 'fleet.merged', payload: { from: 'a', into: 'b', owner: 'p', at: 'base' } };
let now = 0;

function frame(fleets: Fleet[], detailed = true, clientHeight = 600) {
  const labels: string[] = [];
  const ctx = new Proxy(
    {
      globalAlpha: 1,
      canvas: { clientHeight },
      fillText: (s: string) => labels.push(s),
    },
    { get: (o, k) => Reflect.get(o, k) ?? (() => {}) },
  ) as unknown as CanvasRenderingContext2D;
  beginFleetFrame();
  const s = state(...fleets);
  prepareUndocking(s, 'p', now, detailed);
  const requests = fleets.map((fleet, i) => {
    const anchor = { x: 200, y: 200 + (fleet.location ? i * 44 : 0), ang: 0 };
    const color = '#36da84';
    rememberHull(fleet, anchor, 'cruiser', color, 1, true);
    return {
      fleet,
      anchor,
      color,
      ships: fleet.units[0]!.count,
      selected: false,
      planet: fleet.location ? { x: 270, y: 222 } : null,
      clash: 0,
      spread: 1,
    };
  });
  drawFleetBadges(ctx, requests, s, 'p', now, detailed);
  return labels;
}

beforeEach(() => {
  clearMapOutcomes();
  flags.motion = true;
  now = 100;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('Path2D', class {});
  frame([base, small]);
});
afterEach(() => {
  clearMapOutcomes();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('keeps the receiving orbit and count until contact, with no outgoing hit area', () => {
  const gone = fleetBadgeBox('a')!;
  receiveMapOutcomes(state(merged), 'p', [event]);
  now += 140;
  expect(dockingAngle(merged, Math.PI)).toBeCloseTo(Math.PI + Math.atan2(22, 70));
  expect(frame([merged])).toEqual(['7', '13']);
  expect(badgeHit(gone.cx, gone.cy, true)).toBeNull();
  const b = fleetBadgeBox('b')!;
  expect(badgeHit(b.cx, b.cy, true)?.id).toBe('b');
  expect(b.ships).toBe(20);
  now += 300;
  expect(frame([merged])).toEqual(['20']);
  now += 410;
  expect(dockingAngle(merged, Math.PI)).toBe(Math.PI);
  expect(activeDock(merged, now)).toBeUndefined();
});

it('follows into even when smaller and combines arrivals once using the live total', () => {
  const other = make('c', 4);
  frame([small, base, other]);
  const final = make('a', 24);
  const arrives = (from: string) => ({ ...event, payload: { ...event.payload, from, into: 'a' } });
  receiveMapOutcomes(state(final), 'p', [arrives('b'), arrives('b'), arrives('c')]);
  expect(activeDock(final, now)?.incoming.map((i) => i.id)).toEqual(['b', 'c']);
  expect(frame([final]).at(-1)).toBe('7');
  now += 500;
  expect(frame([final])).toEqual(['24']);
});

it('requires a confirmed local merge and both previous silhouettes', () => {
  receiveMapOutcomes(state(base, small), 'p', [event]);
  receiveMapOutcomes(state(merged), 'p', [
    { ...event, type: 'fleet.merge.pending' },
    { ...event, payload: { ...event.payload, owner: 'other' } },
    { ...event, payload: { ...event.payload, unobservedBy: 'p' } },
  ]);
  expect(activeDock(merged, now)).toBeUndefined();
  beginFleetFrame();
  receiveMapOutcomes(state(merged), 'p', [event]);
  expect(frame([merged])).toEqual(['20']);
});

it.each(['motion', 'session', 'zoom', 'combat', 'offscreen'])(
  'cancels docking on %s change',
  (mode) => {
    receiveMapOutcomes(state(merged), 'p', [event]);
    expect(activeDock(merged, now)).toBeDefined();
    if (mode === 'motion') flags.motion = false;
    if (mode === 'session') clearMapOutcomes();
    if (mode === 'zoom') frame([merged], false);
    if (mode === 'offscreen') frame([]);
    if (mode === 'combat') frame([{ ...merged, battleId: 'battle' }]);
    expect(frame([merged])).toEqual(['20']);
    expect(activeDock(merged, now)).toBeUndefined();
  },
);

const split = { type: 'fleet.split', payload: { from: 'b', to: 'a', owner: 'p', at: 'base' } };

it('opens both orbits from the displayed hull and reveals live counts once, even in reverse draw order', () => {
  frame([merged]);
  const final = state(base, small);
  receiveMapOutcomes(final, 'p', [split, split]);
  const angle = Math.atan2(-22, -70);
  expect(dockingAngle(base, angle - 0.275)).toBeCloseTo(angle);
  expect(dockingAngle(small, angle + 0.275)).toBeCloseTo(angle);
  expect(hullReveal('a', now)).toBe(0);
  expect(frame([small, base])).toEqual(['20']);
  const child = fleetBadgeBox('a')!;
  expect(badgeHit(child.cx, child.cy, true)?.id).not.toBe('a');
  expect(fleetBadgeBox('b')?.ships).toBe(13);
  now += 215;
  expect(hullReveal('a', now)).toBeGreaterThan(0);
  expect(hullReveal('a', now)).toBeLessThan(1);
  receiveMapOutcomes(final, 'p', [split]);
  expect(undocking('a')?.start).toBe(100);
  now += 400;
  expect(frame([small, base])).toEqual(['7', '13']);
  for (const f of [base, small]) {
    const box = fleetBadgeBox(f.id)!;
    expect(badgeHit(box.cx, box.cy, true)?.id).toBe(f.id);
  }
  expect(dockingAngle(small, angle + 0.275)).toBeCloseTo(angle + 0.275);
  now += 300;
  frame([base, small]);
  expect(undocking('b')).toBeUndefined();
  expect(undocking('a')).toBeUndefined();
});

it.each([true, false])(
  'separates labels on a shared lane, moving=%s, without moving either hull',
  (moving) => {
    const lane = { from: 'home', to: 'next' };
    const enRoute = (f: Fleet) =>
      ({
        ...f,
        location: null,
        movement: moving ? { ...lane, departedAt: 100, arrivesAt: 900 } : null,
        edge: moving ? null : { ...lane, t: 0.4 },
      }) as Fleet;
    const a = enRoute(small),
      b = enRoute(base);
    frame([enRoute(merged)]);
    receiveMapOutcomes(state(a, b), 'p', [{ ...split, payload: { ...split.payload, at: null } }]);
    expect(frame([b, a])).toEqual(['20']);
    now += 510;
    expect(frame([b, a])).toEqual(['13', '7']);
    const child = fleetBadgeBox('a')!,
      parent = fleetBadgeBox('b')!;
    expect(child.ship).toEqual(parent.ship);
    expect(Math.abs(child.cy - parent.cy)).toBeGreaterThan(40);
    expect(badgeHit(child.cx, child.cy, true)?.id).toBe('a');
    expect(badgeHit(parent.cx, parent.cy, true)?.id).toBe('b');
    // If two rows would extend past the viewport, keep both hit targets in view.
    for (const time of [650, 980]) {
      now = time;
      frame([b, a], true, 300);
      const left = fleetBadgeBox('b')!;
      const right = fleetBadgeBox('a')!;
      expect(Math.abs(right.cx - left.cx)).toBeGreaterThan(40);
      expect(right.y + right.h).toBeLessThanOrEqual(300);
      expect(badgeHit(right.cx, right.cy, true)?.id).toBe('a');
      expect(badgeHit(left.cx, left.cy, true)?.id).toBe('b');
    }
    expect(undocking('a')).toBeUndefined();
  },
);

it('ignores a replay, a hidden source, a foreign fleet and a split that did not survive the snapshot', () => {
  receiveMapOutcomes(state(base, small), 'p', [split]);
  expect(undocking('b')).toBeUndefined();
  frame([merged]);
  receiveMapOutcomes(state(base), 'p', [split]);
  receiveMapOutcomes(state(base, { ...small, owner: 'other' }), 'p', [split]);
  receiveMapOutcomes(state(base, small), 'p', [
    { ...split, payload: { ...split.payload, unobservedBy: 'p' } },
  ]);
  beginFleetFrame();
  receiveMapOutcomes(state(base, small), 'p', [split]);
  expect(undocking('b')).toBeUndefined();
  expect(frame([base, small])).toEqual(['13', '7']);
});

it.each(['motion', 'session', 'zoom', 'battle', 'offscreen', 'rejoin'])(
  'releases both split slots on %s',
  (mode) => {
    frame([merged]);
    receiveMapOutcomes(state(base, small), 'p', [split]);
    expect(undocking('a')).toBeDefined();
    if (mode === 'motion') flags.motion = false;
    if (mode === 'session') clearMapOutcomes();
    if (mode === 'zoom') frame([base, small], false);
    if (mode === 'battle') frame([base, { ...small, battleId: 'battle' }]);
    if (mode === 'offscreen') frame([base]);
    if (mode === 'rejoin') receiveMapOutcomes(state(merged), 'p', [event]);
    frame([base, small]);
    expect(undocking('a')).toBeUndefined();
    expect(undocking('b')).toBeUndefined();
  },
);
