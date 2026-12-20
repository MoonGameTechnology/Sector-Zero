import { afterEach, expect, it, vi } from 'vitest';
import type { Fleet, GameState } from '../../packages/shared-core/src/index';
import { abilityRings } from './abilityRings';
import {
  clearScanCasts,
  noteScanCast,
  prepareScans,
  rememberScanFleet,
  scanAge,
  scanFront,
  scanSeconds,
} from './heroScan';
import { paintScanContact, paintScanRing } from './heroScanArt';

const prefs = vi.hoisted(() => ({ glow: false }));
vi.mock('./graphicsPrefs', () => ({ glowOn: () => prefs.glow }));
const pos = { x: 100, y: 120 };
const zone = { center: 'target', radius: 50, until: 9000 };
const event = { type: 'hero.revealed', payload: { ...zone, heroId: 'h', owner: 'me' } };
const hero = { alive: true, owner: 'me', activeReveals: [zone] };
const state = {
  time: 100,
  planets: { target: { position: pos }, known: { position: pos }, old: { position: pos } },
  remembered: ['old'],
  heroes: { h: hero },
  fleets: Object.fromEntries(
    ['near', 'atEdge', 'already', 'masked', 'outside', 'fighting', 'own'].map((id) => [
      id,
      {
        id,
        owner: id === 'own' ? 'me' : 'other',
        battleId: id === 'fighting' ? 'b' : null,
      },
    ]),
  ),
} as unknown as GameState;
const rings = abilityRings(state, 'me', state.time, { hero: () => null, node: () => pos });
const ring = rings[0]!;
const at = (f: Fleet) =>
  f.id === 'masked'
    ? null
    : {
        x: pos.x + (f.id === 'atEdge' ? 50 : f.id === 'outside' ? 50.1 : 25),
        y: pos.y,
      };
function before() {
  prepareScans(state, 'me', [], 90, true, new Set(['known']), at);
  rememberScanFleet('already');
}
function frame(now: number, motion = true) {
  prepareScans(state, 'me', rings, now, motion, new Set(['known', 'target', 'old']), at);
}
afterEach(clearScanCasts);

it('uses the pinned radius, reveals new contacts in distance order and leaves known objects alone', () => {
  before();
  noteScanCast(state, 'me', event, 100, true);
  frame(100);
  expect(scanAge('worlds', 'target', 320)).toBeCloseTo(0);
  for (const id of ['old', 'known']) expect(scanAge('worlds', id, 100)).toBeUndefined();
  for (const id of ['outside', 'masked', 'own', 'already', 'fighting'])
    expect(scanAge('contacts', id, 100)).toBeUndefined();
  const delay = -scanAge('contacts', 'near', 100)!;
  expect(scanFront(delay)).toBeCloseTo(0.5);
  expect(scanAge('contacts', 'atEdge', 2110)).toBeCloseTo(0);
  expect(scanAge('contacts', 'near', 2110)).toBeUndefined();
  frame(2220);
  expect(scanAge('contacts', 'already', 2220)).toBeUndefined();
  expect(scanAge('contacts', 'atEdge', 2220)).toBeCloseTo(0.11);
  frame(3000);
  expect(scanSeconds(ring, 3000)).toBeUndefined();
});

it('does not replay the entrance on a snapshot, duplicate, preference change or session switch', () => {
  before();
  frame(100);
  expect(scanSeconds(ring, 100)).toBeUndefined();
  noteScanCast(state, 'me', event, 200, true);
  frame(250);
  noteScanCast(state, 'me', event, 300, true);
  expect(scanSeconds(ring, 400)).toBeCloseTo(0.2);
  frame(500, false);
  frame(600);
  expect(scanSeconds(ring, 600)).toBeUndefined();
  clearScanCasts();
  noteScanCast(state, 'me', event, 100, false);
  noteScanCast(state, 'me', event, 200, true);
  frame(300);
  expect(scanSeconds(ring, 300)).toBeUndefined();
  clearScanCasts();
  noteScanCast(state, 'me', event, 400, true);
  clearScanCasts();
  frame(500);
  expect(scanSeconds(ring, 500)).toBeUndefined();
});

it('requires a matching private cast and cancels all contacts if the zone disappears', () => {
  before();
  for (const change of [
    { owner: 'other' },
    { center: 'known' },
    { heroId: 'unknown' },
    { radius: 100 },
    { until: 100 },
    { unobservedBy: 'me' },
  ])
    noteScanCast(state, 'me', { ...event, payload: { ...event.payload, ...change } }, 100, true);
  noteScanCast(
    { ...state, heroes: { h: { ...state.heroes!.h!, alive: false } } },
    'me',
    event,
    100,
    true,
  );
  expect(scanSeconds(ring, 100)).toBeUndefined();
  noteScanCast(state, 'me', event, 200, true);
  frame(200);
  expect(scanAge('contacts', 'near', 200)).toBeLessThan(0);
  prepareScans(state, 'me', [], 250, true, new Set(), at);
  expect(scanAge('contacts', 'near', 250)).toBeUndefined();
  expect(scanSeconds(ring, 250)).toBeUndefined();
});

it('keeps the dashed boundary without motion, limits glow and never draws a negative radius', () => {
  const calls: string[] = [];
  const ctx = new Proxy(
    {
      globalAlpha: 1,
      arc: (_x: number, _y: number, r: number) => expect(r).toBeGreaterThanOrEqual(0),
      setLineDash: (dash: number[]) => {
        if (dash.length) calls.push('dash');
      },
      createRadialGradient: () => {
        calls.push('gradient');
        return { addColorStop: () => {} };
      },
    },
    { get: (o, k) => Reflect.get(o, k) ?? (() => calls.push(String(k))) },
  ) as unknown as CanvasRenderingContext2D;
  paintScanRing(ctx, pos, 220);
  expect(calls).toContain('dash');
  for (const t of [0.23, 0.3, 1.1, 2.0, 2.7]) paintScanRing(ctx, pos, 17, t);
  paintScanContact(ctx, pos, 0.22);
  expect(calls).not.toContain('gradient');
  prefs.glow = true;
  paintScanRing(ctx, pos, 160, 1);
  expect(calls).toContain('gradient');
  expect(calls.filter((s) => s === 'save')).toHaveLength(
    calls.filter((s) => s === 'restore').length,
  );
});
