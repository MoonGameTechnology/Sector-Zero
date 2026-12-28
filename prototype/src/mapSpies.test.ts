import { afterEach, expect, it, vi } from 'vitest';
import type { GameState, Spy } from '../../packages/shared-core/src/index';
import type { MapLod } from '../../packages/client/src/mapLod';
import { clearSpyMarks, drawSpyMarks, flashSpy, spyAt, spyFlashKinds, spyHits } from './mapSpies';
import { spyPulse } from './spyArt';
import type { SpySignal } from './spyDisplay';

const env = vi.hoisted(() => ({ seen: true, badge: true, motion: true, zoom: 1 }));
vi.mock('./fleetBadges', () => ({
  fleetBadgeBox: () => (env.badge ? { owner: 'other', cx: 300, cy: 100, ship: { x: 222, y: 145 } } : null),
}));
vi.mock('./mapFog', () => ({ fleetSeen: () => env.seen, known: () => true, memory: new Map() }));
vi.mock('./mapCamera', () => ({
  viewWidth: () => 320,
  world: (p: unknown) => p,
  visible: () => true,
  mapShipZoom: () => env.zoom,
}));
vi.mock('./graphicsPrefs', () => ({ motionOn: () => env.motion, fxBlur: () => 0 }));
vi.mock('./planetName', () => ({ worldName: () => 'N' }));
vi.mock('./format', () => ({ countdownHMS: () => '1:00:00' }));

const home = { x: 200, y: 250 };
const scout: Spy = { id: 1, gen: 0, location: 'N', state: 'work', op: 'recon', fleetId: 'F', mission: 18 };
function canvas() {
  const translate = vi.fn();
  const rotate = vi.fn();
  const scale = vi.fn();
  const fillText = vi.fn();
  const radii: number[] = [];
  const ctx = new Proxy(
    {
      translate,
      rotate,
      scale,
      fillText,
      measureText: (s: string) => ({ width: s.length * 7 }),
      arc: (...args: number[]) => {
        radii.push(args[2]!);
        expect(args.length).toBeGreaterThanOrEqual(5);
        expect(args.every(Number.isFinite)).toBe(true);
      },
    },
    {
      get: (target, key) => Reflect.get(target, key) ?? (() => {}),
    },
  ) as unknown as CanvasRenderingContext2D;
  return { ctx, translate, rotate, scale, fillText, radii };
}

function paint(spies: Spy[], detail = 1, ms = 0, nodeRadius = 13) {
  const { ctx, ...ink } = canvas();
  const state = {
    time: 500,
    planets: { N: { id: 'N', position: home }, E: { id: 'E', position: { x: 100, y: 250 } } },
    fleets: { F: { owner: 'other' } },
    spies: { me: spies, other: [{ ...scout, id: 10 }] },
  } as unknown as GameState;
  drawSpyMarks(
    { world: () => state, me: () => 'me', ctx: () => ctx },
    { art: 1, detail, markerRadius: 8 } as MapLod,
    () => undefined,
    performance.now() + ms,
    nodeRadius,
  );
  return ink;
}

afterEach(() => {
  clearSpyMarks();
  vi.unstubAllGlobals();
  env.seen = env.badge = env.motion = true;
  env.zoom = 1;
});

it('scales the spy and its hit box together without moving it along the route', () => {
  vi.stubGlobal('Path2D', class {});
  const flight: Spy = {
    ...scout,
    state: 'travel',
    from: 'E',
    fleetId: undefined,
    departedAt: 0,
    arrivesAt: 1000,
  };
  paint([flight]);
  const [base] = spyHits();
  expect(base).toMatchObject({ kind: 'flight', x: 150, y: 250, halfW: 13, halfH: 13 });
  expect(spyAt(164, 250, false)).toBeNull();
  env.zoom = 1.15;
  const { scale } = paint([flight]);
  const px = 26 * env.zoom;
  expect(scale).toHaveBeenCalledWith(px / 24, px / 24);
  expect(spyHits()[0]).toEqual({ ...base, halfW: px / 2, halfH: px / 2 });
  expect(spyAt(164, 250, false)).toEqual([1]);
});

it('attaches both the tap and the pulse to a visible carrier, never its last port', () => {
  flashSpy(home, 'arrive', 'arrive', 'F');
  const paint1 = paint([scout], 1, 150);
  const [hit] = spyHits();
  expect(hit!.x + hit!.halfW).toBeLessThan(320);
  expect(spyAt(hit!.x, hit!.y, false)).toEqual([1]);
  expect(paint1.translate).toHaveBeenCalledWith(222, 145);
  expect(paint1.translate).not.toHaveBeenCalledWith(home.x, home.y);
  env.seen = false;
  expect(paint([scout]).translate).not.toHaveBeenCalled();
  expect(spyAt(hit!.x, hit!.y, true)).toBeNull();
  env.seen = true;
  env.badge = false;
  expect(paint([scout]).translate).not.toHaveBeenCalled();
  expect(spyHits()).toHaveLength(0);
});

it('keeps the surveillance arcs outside a zoomed planet', () => {
  const agent = { ...scout, fleetId: undefined };
  expect(paint([agent]).radii).toContain(19);
  expect(paint([agent], 1, 0, 20).radii).toContain(26);
});

it('switches between a timed callout and a compact group without stale taps or pulses', () => {
  const agent = { ...scout, fleetId: undefined, departedAt: 0, arrivesAt: 1000 };
  expect(paint([agent]).fillText.mock.calls[0]![0]).toContain('1:00:00');
  const ink = paint([{ ...agent, id: 2 }, agent], 0);
  expect(ink.fillText.mock.calls[0]![0]).toBe('2');
  const hit = spyHits()[0]!;
  expect(spyAt(hit.x, hit.y, true)).toEqual([1, 2]);
  for (let i = 0; i < 12; i++) flashSpy(home, 'win', 'scan');
  expect(spyFlashKinds()).toHaveLength(8);
  clearSpyMarks();
  expect(spyAt(hit.x, hit.y, true)).toBeNull();
  expect(spyFlashKinds()).toEqual([]);
  flashSpy(home, 'fail', 'alarm');
  paint([], 1, 2000);
  expect(spyFlashKinds()).toEqual([]);
});

const signals: SpySignal[] = ['scan', 'strike', 'transfer', 'guard', 'alarm', 'arrive', 'fail'];
it.each(signals)('keeps %s geometry still with motion disabled', (kind) => {
  const pose = (t: number, motion: boolean) => {
    const { ctx, rotate, translate } = canvas();
    spyPulse(ctx, home, kind, t, motion, true);
    return [rotate.mock.calls, translate.mock.calls];
  };
  expect(pose(0.1, false)).toEqual(pose(0.6, false));
  pose(0.2, true);
});
