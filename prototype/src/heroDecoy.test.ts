import { afterEach, expect, it, vi } from 'vitest';
import type { GameState } from '../../packages/shared-core/src/index';
import { clearDecoyCasts, decoyMarks, noteDecoyCast } from './heroDecoy';
import { paintDecoy } from './heroDecoyArt';

vi.mock('./graphicsPrefs', () => ({ glowOn: () => false }));
const point = { x: -180, y: 80 };
const signal = { at: 'target', signature: 8, until: 9000 };
const event = { type: 'hero.decoyed', payload: { ...signal, owner: 'me', heroId: 'h' } };
const state = {
  time: 100,
  planets: { target: { position: point }, home: { position: { x: 50, y: 50 } } },
  heroes: { h: { id: 'h', owner: 'me', alive: true, location: 'home', activeDecoys: [signal] } },
} as unknown as GameState;
const marks = (now: number, motion = true) => decoyMarks(state, 'me', state.time, now, motion);
afterEach(clearDecoyCasts);

it('pins the private marker to the target without requiring sight or a contact', () => {
  expect(marks(0)).toMatchObject([{ point, remaining: 8900 }]);
  expect(marks(0)[0]!.age).toBeUndefined();
  noteDecoyCast(state, 'me', event, 100, true);
  expect(decoyMarks(state, 'other', 100, 200, true)).toEqual([]);
  expect(decoyMarks(state, 'me', signal.until, 200, true)).toEqual([]);
  expect(decoyMarks({ ...state, planets: {} }, 'me', 100, 200, true)).toEqual([]);
  for (const change of [{ alive: false }, { activeDecoys: [] }]) {
    const s = { ...state, heroes: { h: { ...state.heroes!.h!, ...change } } };
    expect(decoyMarks(s, 'me', 100, 200, true)).toEqual([]);
  }
});

it('animates only the matching confirmed signal, once per cast', () => {
  for (const change of [
    { at: 'home' },
    { signature: 7 },
    { until: 9001 },
    { heroId: 'other' },
    { owner: 'other' },
    { unobservedBy: 'me' },
  ])
    noteDecoyCast(state, 'me', { ...event, payload: { ...event.payload, ...change } }, 100, true);
  expect(marks(150)[0]!.age).toBeUndefined();
  noteDecoyCast(state, 'me', event, 200, true);
  noteDecoyCast(state, 'me', event, 500, true);
  expect(marks(700)[0]!.age).toBeCloseTo(0.5);
  expect(marks(2400)[0]!.age).toBeUndefined();
  noteDecoyCast(state, 'me', event, 2500, true);
  expect(marks(2700)[0]!.age).toBeUndefined();
});

it('keeps a still marker after disabling motion and clears cast state on reentry', () => {
  noteDecoyCast(state, 'me', event, 100, true);
  expect(marks(200, false)).toEqual(marks(900, false));
  expect(marks(1000)[0]!.age).toBeUndefined();
  clearDecoyCasts();
  noteDecoyCast(state, 'me', event, 1200, true);
  expect(marks(1300)[0]!.age).toBeCloseTo(0.1);
  clearDecoyCasts();
  expect(marks(1400)[0]!.age).toBeUndefined();
});

it('draws the echo without glow and balances canvas state', () => {
  const calls: string[] = [];
  const ctx = new Proxy(
    { globalAlpha: 1 },
    { get: (o, k) => Reflect.get(o, k) ?? (() => calls.push(String(k))) },
  ) as unknown as CanvasRenderingContext2D;
  noteDecoyCast(state, 'me', event, 0, true);
  for (const now of [10, 240, 760, 1100, 1900, 2600]) paintDecoy(ctx, point, marks(now)[0]!);
  expect(calls).toContain('stroke');
  expect(calls).not.toContain('createRadialGradient');
  expect(calls.filter((s) => s === 'save')).toHaveLength(
    calls.filter((s) => s === 'restore').length,
  );
});
