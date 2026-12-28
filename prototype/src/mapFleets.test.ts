/**
 * Флоты карты и их бои (REFM-235, часть 2) — прямой тест владельца на живом мире прототипа.
 *
 * Что показать, решают чистые модели (`battleMark.ts`, `orbitRing.ts`, `unitGlyphs.ts`,
 * `fleetTally.ts`, `decisions/fleetHolds.ts`, `decisions/heroIdentity.ts`), и у них свои
 * тесты. Здесь — то, что собирается только вместе: мир, туман, камера и геометрия флотов дают
 * холсту ровно тот корпус, то кольцо орбиты, тот значок боя и ту трассу огня, что обещают
 * модели, своим цветом и в той точке экрана, где стоит флот. Холст поддельный и записывает
 * вызовы вместе с цветом, шириной линии, прозрачностью, шрифтом и пунктиром в момент вызова;
 * мир, туман, камера, геометрия флотов, палитра и выбор — настоящие. Каждый тест — свежая
 * загрузка модулей.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

import type { Battle, Fleet, GameState } from '../../packages/shared-core/src/index';
import { rgba } from '../../packages/client/src/holoDraw';
import { MIN_SCALE, maxScaleForBounds } from '../../packages/client/src/camera';
import { mapLod, type MapLod } from '../../packages/client/src/mapLod';
import { battleBadgePoint } from '../../decisions/battleTap';
import { isEmplacementFleet } from '../../decisions/emplacement';
import { orbitSeats } from '../../decisions/orbitSeats';
import { bracketStrokes } from './mapShapes';
import { ORBIT_R_MAX } from './orbitRing';
import { phaseOfId } from './pulseFx';

interface Call {
  name: string;
  args: unknown[];
  stroke: unknown;
  fill: unknown;
  width: unknown;
  alpha: unknown;
  font: unknown;
  dash: unknown;
  offset: unknown;
  /** Матрица холста `[a, b, c, d, e, f]` в момент вызова. */
  matrix: number[];
}

/** Градиент поддельного холста — один на всех: кадр и эталон сравниваются по значению. */
const GRADIENT = { addColorStop() {} };
/** Экранная матрица: без поворотов и сдвигов. */
const SCREEN = [1, 0, 0, 1, 0, 0];

/** Холст, чей контекст записывает каждый вызов с цветом, шириной, прозрачностью, шрифтом и
 *  матрицей. `save`/`restore` держат стек состояния, как настоящий холст; `translate`,
 *  `rotate` и `scale` умножают матрицу, `setTransform` ставит её, `getTransform` отдаёт. */
function fakeCanvas() {
  const calls: Call[] = [];
  const props: Record<string, unknown> = {
    globalAlpha: 1,
    lineWidth: 1,
    strokeStyle: '#000',
    fillStyle: '#000',
    font: '',
    lineDashOffset: 0,
  };
  let dash: unknown = [];
  let m = SCREEN;
  /** Матрица, умноженная справа на `[a, b, c, d, e, f]`, — как у настоящего холста. */
  const times = ([a, b, c, d, e, f]: number[]) => {
    const [ma, mb, mc, md, me, mf] = m as [number, number, number, number, number, number];
    m = [ma * a! + mc * b!, mb * a! + md * b!, ma * c! + mc * d!, mb * c! + md * d!, ma * e! + mc * f! + me, mb * e! + md * f! + mf];
  };
  const stack: Array<[Record<string, unknown>, unknown, number[]]> = [];
  const ctx = new Proxy(props, {
    get(target, name) {
      if (typeof name !== 'string') return undefined;
      if (name in target) return target[name];
      if (name === 'getContextAttributes') return () => ({});
      return (...args: unknown[]) => {
        const n = args as number[];
        if (name === 'setLineDash') dash = args[0];
        if (name === 'translate') times([1, 0, 0, 1, n[0]!, n[1]!]);
        if (name === 'rotate') times([Math.cos(n[0]!), Math.sin(n[0]!), -Math.sin(n[0]!), Math.cos(n[0]!), 0, 0]);
        if (name === 'scale') times([n[0]!, 0, 0, n[1]!, 0, 0]);
        if (name === 'setTransform') m = n.slice(0, 6);
        if (name === 'save') stack.push([{ ...target }, dash, m]);
        if (name === 'restore') {
          const top = stack.pop();
          if (top) {
            Object.assign(target, top[0]);
            dash = top[1];
            m = top[2];
          }
        }
        calls.push({
          name,
          args,
          stroke: target.strokeStyle,
          fill: target.fillStyle,
          width: target.lineWidth,
          alpha: target.globalAlpha,
          font: target.font,
          dash,
          offset: target.lineDashOffset,
          matrix: m,
        });
        if (name.startsWith('create')) return GRADIENT;
        if (name === 'measureText') return { width: 40 };
        if (name === 'getTransform') return { a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] };
        return undefined;
      };
    },
    set(target, name, value) {
      target[name as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  const named = (name: string) => calls.filter((c) => c.name === name);
  return { ctx, calls, props, named };
}

/** Портрет героя — картинка страницы: здесь она поддельная и сразу готова. */
class FakeImage {
  complete = true;
  naturalWidth = 512;
  naturalHeight = 512;
  src = '';
}

beforeAll(async () => {
  vi.stubGlobal('__PLAYER_BUILD__', false);
  vi.stubGlobal('document', { createElement: () => fakeCanvas().ctx, getElementById: () => null });
  await import('./mapFleets');
  await import('./game');
  vi.unstubAllGlobals();
}, 60_000);
beforeEach(() => {
  vi.resetModules();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

type XY = { x: number; y: number };
const MONO = 'ui-monospace,Menlo,monospace';
const HOUR = 3_600_000;

/** Детализация карты: по умолчанию — крупная карта во всей красе. */
const LOD = (over: Partial<MapLod> = {}): MapLod =>
  ({ scale: 1, art: 1, detail: 1, provinceDetail: 1, showFleetCounts: true, markerRadius: 3, ...over }) as MapLod;

async function boot() {
  vi.stubGlobal('__PLAYER_BUILD__', false); // туман читает профиль сборки
  vi.stubGlobal('Path2D', class {}); // корпуса кораблей — пути холста
  vi.stubGlobal('Image', FakeImage);
  // Композер «Приказ» вешает меню точки на страницу: здесь страницы нет.
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, getContext: () => fakeCanvas().ctx }),
    getElementById: () => null,
    body: { classList: { remove() {}, add() {} } },
  });
  const game = await import('./game');
  const world: GameState = game.newGame({
    seats: [
      { id: 'p1', name: 'A', faction: 'azure', start: game.START_CANDIDATES[0]!, ai: false },
      { id: 'p2', name: 'B', faction: 'crimson', start: game.START_CANDIDATES[1]!, ai: false },
    ],
  });
  const frame = fakeCanvas();
  const nodes = (await import('./mapCatalog')).mapNodesFromState(world);
  const env = {
    world,
    clock: 1234,
    holographic: false,
    sectorType: (id: string) => game.SECTOR_TYPES[nodes.find((n) => n.id === id)?.sector ?? ''],
  };
  const camera = await import('./mapCamera');
  camera.initMapCamera({
    vw: () => 1600,
    vh: () => 900,
    mobile: () => false,
    console: () => false,
    world: () => env.world,
    me: () => 'p1',
  } as never);
  camera.frameMap(nodes);
  camera.setView({ scale: 1, x: 0, y: 0 });
  const fog = await import('./mapFog');
  const { sightCircles } = await import('../../packages/shared-core/src/index');
  fog.initMapFog({
    world: () => env.world,
    me: () => 'p1',
    net: () => false,
    contacts: () => [],
    sight: () => sightCircles(env.world, 'p1', game.data),
    planets: () => Object.values(env.world.planets),
  });
  fog.refreshVision();
  const geo = await import('./fleetGeometry');
  geo.initFleetGeometry({
    world: () => env.world,
    me: () => 'p1',
    now: () => env.world.time,
    lod: () => LOD(),
    forkMarks: () => [],
    orbits: () => orbitSeats(Object.values(env.world.fleets), (g) => isEmplacementFleet(g, game.data)),
  });
  const palette = await import('./mapPalette');
  palette.initMapPalette({ world: () => env.world, me: () => 'p1', ctx: () => frame.ctx, dpr: () => 1 } as never);
  const overlays = await import('./mapOverlays');
  overlays.initMapOverlays({ ctx: () => frame.ctx } as never);
  (await import('./chainComposer')).initChainComposer({
    world: () => env.world,
    me: () => 'p1',
    note: () => {},
    nodes: () => nodes,
    capturable: () => true,
    touchTap: () => false,
    screenPoint: (p) => p,
    invalidateCmdBar: () => {},
    invalidatePanel: () => {},
  });
  const queries = await import('./worldQueries');
  queries.initWorldQueries({ world: () => env.world, me: () => 'p1' } as never);
  const fleets = await import('./mapFleets');
  fleets.initMapFleets({
    world: () => env.world,
    me: () => 'p1',
    ctx: () => frame.ctx,
    clock: () => env.clock,
    holographic: () => env.holographic,
    sectorType: (id) => env.sectorType(id),
  });
  const interaction = await import('./interaction');
  const prefs = await import('./graphicsPrefs');
  const glyphs = await import('./unitGlyphs');
  const { emblemTally } = await import('./fleetTally');
  const { isWingUnit } = await import('./planetSummary');
  const holo = await import('./holographicEffects');
  const shapes = await import('../../packages/client/src/shipShapes');
  const { t } = await import('../../localization/runtime');
  const home = Object.values(world.planets).find((p) => p.owner === 'p1')!;
  const next = world.planets[home.links![0]!]!; // опознанный нейтральный сосед
  const far = world.planets[Object.values(world.fleets).find((f) => f.owner === 'p2')!.location!]!; // чужая столица в тумане
  /** Экранная точка мира. */
  const at = (p: XY) => camera.world(p);
  /** Флот по id. */
  const fleet = (id: string) => env.world.fleets[id]!;
  /** Положить флот в мир (новый или поверх прежнего). */
  const putFleet = (f: Fleet) => {
    env.world = { ...env.world, fleets: { ...env.world.fleets, [f.id]: f } };
  };
  /** Изменить флот. */
  const patchFleet = (id: string, extra: Partial<Fleet>) => putFleet({ ...fleet(id), ...extra });
  /** Убрать флоты, кроме перечисленных. */
  const keepFleets = (...ids: string[]) => {
    env.world = { ...env.world, fleets: Object.fromEntries(ids.map((id) => [id, fleet(id)])) };
  };
  /** Положить бой в мир. */
  const putBattle = (b: Battle) => {
    env.world = { ...env.world, battles: { ...env.world.battles, [b.id]: b } };
  };
  /** Корабли в счёте флота: крыло на борту в счёт не входит. */
  const ships = (f: Fleet) => emblemTally(f.units, [], (u) => isWingUnit(u, game.data)).ships;
  /** Масштаб корпуса доминанта. */
  const hullScale = (f: Fleet) => {
    const dom = glyphs.dominantUnit(f.units, game.data)!;
    return glyphs.glyphScale(glyphs.unitSizeClass(dom.def.stats.hp ?? 0));
  };
  /** Дыхание флота — тем же законом, что у карты. */
  const breath = (f: Fleet, now: number, period: number, base: number, amp: number) =>
    prefs.fxBreath(now, { period, base, amp, phase: phaseOfId(f.id) });
  return {
    fleets, camera, fog, geo, palette, overlays, holo, shapes, interaction, prefs, glyphs, queries, game, env, frame,
    home, next, far, at, fleet, putFleet, patchFleet, keepFleets, putBattle, ships, hullScale, breath, t,
  };
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
/** Вызов `name` с аргументами `args` (числа — с точностью до 1e-6). */
const call = (calls: Call[], fn: string, ...args: unknown[]) =>
  calls.find(
    (k) =>
      k.name === fn &&
      args.every((a, i) => (typeof a === 'number' ? near(k.args[i] as number, a) : k.args[i] === a)),
  );
/** Дуга радиуса `r` с центром в `c`. */
const arcAt = (calls: Call[], c: XY, r: number) => call(calls, 'arc', c.x, c.y, r);
/** Индекс переноса начала координат в точку `c`. */
const translateAt = (calls: Call[], c: XY) =>
  calls.findIndex((k) => k.name === 'translate' && near(k.args[0] as number, c.x) && near(k.args[1] as number, c.y));
/** Уголки цели вокруг `c` радиуса `r` (`mapOverlays.targetBrackets`). */
const bracketsAt = (calls: Call[], c: XY, r: number) => {
  const i = translateAt(calls, c);
  if (i < 0) return false;
  const first = bracketStrokes(r, 6)[0]!.from;
  return calls.slice(i).some((k) => k.name === 'moveTo' && near(k.args[0] as number, first.x) && near(k.args[1] as number, first.y));
};
/** Outer discs, independent of cargo and effects. */
const badges = (calls: Call[]) =>
  calls.filter(k => k.name === 'arc' && k.args[2] === 18.3).map(k => k.args as number[]);
/** Заливка корпуса — внешний контур силуэта. */
const hulls = (calls: Call[]) => calls.filter((k) => k.name === 'fill' && k.args[1] === 'evenodd');
/** Портреты героев: прямоугольник кадра на экране. */
const portraits = (calls: Call[]) =>
  calls.filter((k) => k.name === 'drawImage' && k.args.length === 9).map((k) => (k.args as number[]).slice(5));

describe('REFM-235 — флоты на карте', () => {
  it('свой флот на орбите: корпус доминанта носом по курсу, кольцо щита, счёт под флотом, портрет героя над ним', async () => {
    const { fleets, frame, palette, geo, glyphs, shapes, game, env, fleet, ships, hullScale } = await boot();
    const f = fleet('p1-1');
    fleets.drawFleets(0, LOD());
    const A = geo.fleetAnchor(f)!;
    const col = palette.ownerColor('p1');
    const k = hullScale(f);
    // Корпус — в точке флота, нос по курсу.
    const i = translateAt(frame.calls, A);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(frame.calls[i + 1]!.name).toBe('rotate');
    expect(frame.calls[i + 1]!.args[0]).toBeCloseTo(A.ang + Math.PI / 2);
    // Доминант — флагман: щит у него всегда, кольцо идёт за силуэтом.
    const dom = glyphs.dominantUnit(f.units, game.data)!;
    expect(glyphs.glyphHalo(glyphs.unitArchetype(dom.def), false)).toBe(true);
    const halo = call(frame.calls, 'arc', 0, 0, 12.5 * k + 2)!;
    expect([halo.stroke, halo.width, halo.dash]).toEqual([rgba(col, 0.7), 1.1, [2.6, 2.8]]);
    // Полный корпус, без контура схемы.
    expect(call(frame.calls, 'scale', k, k)).toBeTruthy();
    expect(call(frame.calls, 'scale', k * 0.8, k * 0.8)).toBeUndefined();
    const [hull] = hulls(frame.calls);
    expect([hull!.fill, hull!.stroke, hull!.alpha]).toEqual([rgba(col, 0.24), rgba(col, 0.95), 1]);
    // Силуэт — того корпуса, что у доминанта, а не общий крейсер.
    const shape = glyphs.unitShape(dom.def, dom.unit, env.world.players.p1?.faction)!;
    expect(shape).not.toBe('cruiser');
    expect(frame.named('stroke').filter((c) => c.width === shapes.shipStrokes(shape).detail)).toHaveLength(1);
    const ref = fakeCanvas();
    shapes.drawShipShape(ref.ctx, shape, true);
    expect(hull!.args[0]).toBe(ref.named('fill')[0]!.args[0]);
    // Счёт: у флота с героем бейдж висит прямо под флотом, а не от мира наружу.
    const [x,y] = badges(frame.calls)[0]!;
    expect([x,y]).toEqual([A.x, A.y + 58]);
    const count = call(frame.calls, 'fillText', String(ships(f)), x, y! + .7)!;
    expect([count.fill, count.font, count.alpha]).toEqual(['#f3fcff', `700 16px ${MONO}`, 1]);
    // Портрет героя — над флотом, в экранных пикселях.
    expect(portraits(frame.calls)).toEqual([[A.x - 29, A.y - 98, 58, 58]]);
  });

  it('увеличивает корабли всех размеров со щитом и рамкой, сохраняя точку флота', async () => {
    const { fleets, camera, geo, frame, interaction, fleet, patchFleet, hullScale, home } = await boot();
    const max = maxScaleForBounds(camera.mapBounds());
    interaction.pickFleets(['p1-1'], () => true);
    for (const unit of ['scout', 'cruiser', 'hero']) {
      patchFleet('p1-1', { units: [{ unit, count: 1 }] });
      const f = fleet('p1-1');
      const position = geo.fleetPos(f);
      for (const [fraction, zoom] of [[0.5, 1], [0.75, 1.09], [1, 1.18]] as const) {
        camera.centerOn(home.position, max * fraction);
        frame.calls.length = 0;
        fleets.drawFleets(0, LOD());
        const k = hullScale(f) * zoom;
        expect(call(frame.calls, 'scale', k, k), unit).toBeTruthy();
        if (unit === 'hero') expect(call(frame.calls, 'arc', 0, 0, 12.5 * k + 2)).toBeTruthy();
        expect(bracketsAt(frame.calls, geo.fleetAnchor(f)!, 15 * zoom)).toBe(true);
        expect(geo.fleetPos(f)).toEqual(position);
      }
    }
  });

  it('круг движется вместе с орбитой, трюм видит только владелец, выбор доступен по кругу', async () => {
    const { fleets, frame, geo, env, interaction, home, at, fleet, patchFleet } = await boot();
    const { badgeHit } = await import('./fleetBadges');
    env.world = { ...env.world, heroes: {} };
    const f = fleet('p1-1');
    fleets.drawFleets(0, LOD());
    const A = geo.fleetAnchor(f)!;
    const pc = at(home.position);
    const [x, y] = badges(frame.calls)[0]!;
    const len = Math.hypot(A.x - pc.x, A.y - pc.y);
    expect(x).toBeCloseTo(A.x + (A.x - pc.x) / len * 58);
    expect(y).toBeCloseTo(A.y + (A.y - pc.y) / len * 58);
    expect(portraits(frame.calls)).toEqual([]);
    const bars = () => frame.named('fillRect').filter((c) => c.fill === '#293e4d').length;
    expect(bars()).toBe(1);
    expect(badgeHit(x!, y!, true)).toEqual({id:f.id, index:-1});
    expect(badgeHit(x!, y!+24, false)?.id).toBe(f.id);
    for (const [lod, pick] of [[1.9, []], [1, ['p1-1']], [1, ['p1-1', 'p1-9']]] as const) {
      frame.calls.length = 0;
      interaction.pickFleets(pick, () => true);
      fleets.drawFleets(0, LOD({ scale: lod }));
      expect(bars()).toBe(1);
      expect(frame.named('fillText').some(c => String(c.args[0]).includes('/'))).toBe(false);
    }
    frame.calls.length = 0;
    patchFleet('p1-1', { owner: 'p2' });
    fleets.drawFleets(0, LOD({ scale: 1.9 }));
    expect(bars()).toBe(0);
    expect(fleets.fleetBadgeBox(f.id)?.model.cargo).toBeNull();
    expect(fleets.fleetBadgeBox(f.id)?.model.effects).toEqual([]);
  });

  it('аура меряет от узла, даёт отдельный значок и перестаёт действовать при выходе из зоны', async () => {
    const { fleets, env, home, patchFleet, frame, geo, fleet } = await boot();
    const { badgeHit } = await import('./fleetBadges');
    const id = 'p1-1';
    env.world = { ...env.world, forcedMarch: { [id]: true } };
    const effect = {
      kind: 'aura' as const, skill: 'rally' as const, heroId: 'h1', bonus: 0.1,
      until: env.world.time + 1000, remaining: 1000,
    };
    const ring = { ...home.position, radius: 1, kind: 'aura' as const };
    const fields = [{ ring, effect }];
    fleets.drawFleets(0, LOD(), fields);
    const box = () => fleets.fleetBadgeBox(id)!;
    expect(geo.fleetAnchor(fleet(id))).not.toMatchObject(home.position);
    expect(box().model.effects.map(e => e.kind)).toEqual(['aura', 'march', 'wear']);
    expect(frame.named('fillText').some(c => c.args[0] === '+1')).toBe(false);
    expect(badgeHit(box().cx - 18, box().cy - 29, true)).toEqual({ id, index: 0 });
    expect(badgeHit(box().cx, box().cy, false)).toEqual({ id, index: -1 });
    ring.x += 2;
    fleets.drawFleets(1, LOD(), fields);
    expect(box().model.effects.map(e => e.kind)).toEqual(['march', 'wear']);
    ring.x -= 2;
    fleets.drawFleets(2, LOD(), fields);
    expect(box().model.effects[0]).toBe(effect);
    patchFleet(id, { owner: 'p2' });
    fleets.drawFleets(3, LOD(), fields);
    expect(box().model.effects).toEqual([]);
  });

  it('обновляет подсказку под неподвижной мышью и закрывает её при исчезновении эффекта', async () => {
    const { fleets, env, patchFleet } = await boot();
    const { showGaugeTip } = await import('./fleetBadges');
    const id = 'p1-1';
    env.world = { ...env.world, forcedMarch: { [id]: true } };
    fleets.drawFleets(0, LOD());
    const node = { textContent: '', style: {}, setAttribute() {}, remove: vi.fn(), offsetWidth: 140, offsetHeight: 40 };
    vi.stubGlobal('document', { ...document, createElement: () => node, body: { appendChild() {} } });
    vi.stubGlobal('innerWidth', 1600);
    vi.stubGlobal('innerHeight', 900);
    const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0 }) } as HTMLCanvasElement;
    showGaugeTip({ id, index: 0 }, canvas, false);
    const initial = node.textContent;
    expect(initial).not.toBe('');
    env.world = { ...env.world, forcedMarch: {} };
    patchFleet(id, { retreatHasteUntil: env.world.time + HOUR });
    fleets.drawFleets(1, LOD());
    expect(node.textContent).not.toBe(initial);
    expect(node.remove).not.toHaveBeenCalled();
    patchFleet(id, { retreatHasteUntil: env.world.time });
    fleets.drawFleets(2, LOD());
    expect(node.remove).toHaveBeenCalledOnce();
  });

  it('щит рисует кольцо вокруг силуэта и не у флагмана; крыло на борту в счёт кораблей не входит', async () => {
    const { fleets, frame, game, glyphs, fleet, putFleet, keepFleets, hullScale } = await boot();
    const shielded = { unit: 'cruiser', count: 2, modules: ['shield_booster'] };
    expect(glyphs.unitArchetype(game.data.units.cruiser!)).not.toBe('flagship');
    putFleet({ ...fleet('p1-1'), id: 'p1-sh', units: [shielded] });
    keepFleets('p1-sh');
    fleets.drawFleets(0, LOD());
    const halo = (calls: Call[]) => calls.some((c) => c.name === 'arc' && c.args[0] === 0 && c.args[1] === 0);
    expect(call(frame.calls, 'arc', 0, 0, 12.5 * hullScale(fleet('p1-sh')) + 2)).toBeTruthy();
    // Без щита и не флагман — кольца нет; два крейсера и три перехватчика на борту — «2».
    frame.calls.length = 0;
    putFleet({ ...fleet('p1-sh'), id: 'p1-wing', units: [{ unit: 'cruiser', count: 2 }, { unit: 'interceptor', count: 3 }] });
    keepFleets('p1-wing');
    fleets.drawFleets(0, LOD());
    expect(halo(frame.calls)).toBe(false);
    const [bx, by] = badges(frame.calls)[0]!;
    expect(call(frame.calls, 'fillText', '2', bx!, by! + .7)).toBeTruthy();
  });

  it('флот у мира за краем экрана рисуется, пока его место на кольце — в пределах запаса', async () => {
    const { fleets, frame, geo, camera, env, game, home, fleet, keepFleets } = await boot();
    keepFleets('p1-1');
    expect(fleet('p1-1').location).toBe(home.id);
    // Кольцо во всю ширину — край, который обязан покрыть отбор флотов за экраном: вблизи
    // раздутие упирается в потолок, а зазор до соседа велик.
    geo.initFleetGeometry({
      world: () => env.world,
      me: () => 'p1',
      now: () => env.world.time,
      lod: () => LOD({ scale: 9 }),
      forkMarks: () => [],
      orbits: () =>
        orbitSeats(Object.values(env.world.fleets), (g) => isEmplacementFleet(g, game.data)),
    });
    camera.setView({ scale: 6, x: 0, y: 0 });
    const r = geo.orbitRingRadius(home);
    expect(r).toBe(ORBIT_R_MAX);
    const base = camera.world(home.position);
    // Мир ниже края экрана, место флота на «12 часах»: последний пиксель запаса и пиксель за ним.
    for (const [below, drawn] of [
      [120 + r - 1, true],
      [120 + r + 1, false],
    ] as const) {
      frame.calls.length = 0;
      camera.setView({ scale: 6, x: 800 - base.x, y: 900 + below - base.y });
      const A = geo.fleetAnchor(fleet('p1-1'))!;
      expect(A.y).toBeCloseTo(900 + below - r, 6);
      fleets.drawFleets(0, LOD({ scale: 9 }));
      expect(translateAt(frame.calls, A) >= 0, `${below}`).toBe(drawn);
    }
  });

  it('чужой флот в тумане не рисуется; опознанный — цветом владельца', async () => {
    const { fleets, frame, palette, geo, fleet, putFleet, next, far } = await boot();
    const enemy = fleet('p2-1');
    fleets.drawFleets(0, LOD());
    expect(translateAt(frame.calls, geo.fleetAnchor(enemy)!)).toBe(-1);
    expect(far.id).toBe(enemy.location);
    // Тот же флот у опознанного соседа.
    frame.calls.length = 0;
    putFleet({ ...enemy, location: next.id });
    fleets.drawFleets(0, LOD());
    const A = geo.fleetAnchor(fleet('p2-1'))!;
    expect(translateAt(frame.calls, A)).toBeGreaterThanOrEqual(0);
    const col = palette.ownerColor('p2');
    expect(hulls(frame.calls).some((c) => c.fill === rgba(col, 0.24))).toBe(true);
  });

  it('выбранный флот — в уголках цели; флот с планом — дышащее пунктирное кольцо', async () => {
    const { fleets, frame, palette, geo, env, interaction, fleet, putFleet, home, next, breath } = await boot();
    const f = fleet('p1-1');
    const A = geo.fleetAnchor(f)!;
    fleets.drawFleets(500, LOD());
    expect(bracketsAt(frame.calls, A, 15)).toBe(false);
    expect(arcAt(frame.calls, A, 12.5)).toBeUndefined();
    frame.calls.length = 0;
    interaction.pickFleets(['p1-1'], () => true);
    env.world = { ...env.world, orders: { 'p1-1': { steps: [{ kind: 'move', to: 'C0R2' }] } } } as GameState;
    fleets.drawFleets(500, LOD());
    expect(bracketsAt(frame.calls, A, 15)).toBe(true);
    const ring = arcAt(frame.calls, A, 12.5)!;
    expect([ring.stroke, ring.width, ring.dash]).toEqual([
      rgba(palette.ownerColor('p1'), 0.3 + 0.4 * breath(f, 500, 300, 0.5, 0.5)),
      1.3,
      [4, 4],
    ]);
    // Выбор набором (рамкой) — те же уголки.
    frame.calls.length = 0;
    interaction.pickFleets(['p1-1', 'p1-9'], () => true);
    fleets.drawFleets(500, LOD());
    expect(bracketsAt(frame.calls, A, 15)).toBe(true);
    // План чужого флота не показывается.
    frame.calls.length = 0;
    putFleet({ ...fleet('p2-1'), location: next.id });
    env.world = { ...env.world, orders: { 'p2-1': { steps: [{ kind: 'move', to: home.id }] } } } as GameState;
    fleets.drawFleets(500, LOD());
    const B = geo.fleetAnchor(fleet('p2-1'))!;
    expect(translateAt(frame.calls, B)).toBeGreaterThanOrEqual(0);
    expect(arcAt(frame.calls, B, 12.5)).toBeUndefined();
  });

  it('показывает искры только у своего идущего форс-маршем флота, пока разрешено движение', async () => {
    const { env, home, next, frame, prefs, fleets, patchFleet } = await boot();
    const id = 'p1-1';
    const movement = { from: home.id, to: next.id, departedAt: 0, arrivesAt: HOUR };
    env.world = { ...env.world, time: HOUR / 2, heroes: {} };
    patchFleet(id, { location: null, movement });
    prefs.setMotion(true);
    const sparks = (clock: number, detail = 1) => {
      env.clock = clock;
      frame.calls.length = 0;
      fleets.drawFleets(clock, LOD({ detail }));
      return frame.calls.flatMap((c, i) =>
        c.name === 'stroke' && (c.stroke === '#398bff' || c.stroke === '#ffc278')
          ? [{ color: c.stroke, pos: frame.calls[i - 1]!.args }] : []);
    };
    expect(sparks(0)).toEqual([]);
    env.world = { ...env.world, forcedMarch: { [id]: true } };
    sparks(100);
    const active = sparks(500);
    expect(active.map(x => x.color)).toEqual(expect.arrayContaining(['#398bff', '#ffc278']));
    expect(frame.named('save')).toHaveLength(1);
    expect(sparks(500)).toEqual(active);
    expect(sparks(600)).not.toEqual(active);
    env.world = { ...env.world, forcedMarch: {} };
    sparks(700);
    expect(sparks(1050)).toEqual([]);
    env.world = { ...env.world, forcedMarch: { [id]: true } };
    expect(sparks(1100, 0)).toEqual([]);
    prefs.setMotion(false);
    expect(sparks(1200)).toEqual([]);
    prefs.setMotion(true);
    expect(sparks(1500).length).toBeGreaterThan(0);
    patchFleet(id, { owner: 'p2' });
    expect(sparks(1600)).toEqual([]);
    patchFleet(id, { owner: 'p1', movement: null, location: home.id });
    expect(sparks(1700)).toEqual([]);
  });

  it('на дальней карте — четыре точки позади по курсу; бомбардировка — луч к миру', async () => {
    const { fleets, frame, palette, geo, env, home, next, at, fleet, patchFleet, breath } = await boot();
    env.world = { ...env.world, time: HOUR / 2 };
    patchFleet('p1-1', { location: null, movement: { from: home.id, to: next.id, departedAt: 0, arrivesAt: HOUR } });
    const f = fleet('p1-1');
    fleets.drawFleets(700, LOD({ detail: 0 }));
    const A = geo.fleetAnchor(f)!;
    const col = palette.ownerColor('p1');
    const engine = breath(f, 700, 120, 0.55, 0.45);
    for (let i = 1; i <= 4; i++) {
      const dot = arcAt(
        frame.calls,
        { x: A.x - Math.cos(A.ang) * i * (8 + engine * 2), y: A.y - Math.sin(A.ang) * i * (8 + engine * 2) },
        2.8 - 0.35 * i,
      );
      expect(dot?.fill, `точка ${i}`).toBe(rgba(col, 0.33 - 0.055 * i));
    }
    // Стоит у мира и бомбит его — луч от флота к миру.
    frame.calls.length = 0;
    env.world.planets[home.id] = { ...home, owner: null };
    patchFleet('p1-1', { location: home.id, movement: null, orbit: 'near', bombarding: true, units: [{ unit: 'cruiser', count: 1 }] });
    fleets.drawFleets(700, LOD());
    const B = geo.fleetAnchor(fleet('p1-1'))!;
    const pc = at(home.position);
    const ray = frame.calls.findIndex((c) => c.name === 'moveTo' && near(c.args[0] as number, B.x) && near(c.args[1] as number, B.y));
    expect(call(frame.calls.slice(ray), 'lineTo', pc.x, pc.y)).toBeTruthy();
    const beam = frame.calls.slice(ray).find((c) => c.name === 'stroke')!;
    expect(beam.stroke).toMatch(/^rgba\(255,90,77,/);
    expect(beam.width).toBe(1);
    const trail = [1,2,3,4].map(i => rgba(col, .33 - .055*i));
    expect(frame.named('arc').some(c => trail.includes(String(c.fill)))).toBe(false);
  });

  it('повторяет огонь до отмены приказа и учитывает состав флота, видимость и настройки движения', async () => {
    const { env, home, far, frame, prefs, fleet, fleets, patchFleet } = await boot();
    const id = 'p1-1';
    env.world.planets[home.id] = { ...home, owner: null };
    patchFleet(id, { location: home.id, orbit: 'near', bombarding: true, units: [{ unit: 'cruiser', count: 1 }] });
    const trace = (elapsed: number) => {
      env.clock = elapsed + 6000 - phaseOfId(id) * 1000;
      frame.calls.length = 0;
      fleets.drawFleets(env.clock, LOD());
      return frame.calls.flatMap((c, i) => c.name === 'stroke' && c.stroke === '#fff3ce' ? [frame.calls[i - 1]!.args] : []);
    };
    prefs.setMotion(true);
    const first = trace(150);
    expect(first.length).toBeGreaterThan(0);
    expect(trace(270)).not.toEqual(first);
    expect(trace(1350)).toEqual(first);
    prefs.setMotion(false);
    expect(trace(150)).toEqual([]);
    prefs.setMotion(true);
    patchFleet(id, { bombarding: false });
    expect(trace(150)).toEqual([]);
    patchFleet(id, { bombarding: true, units: [{ unit: 'scout', count: 1 }] });
    expect(trace(150)).toEqual([]);
    patchFleet(id, { units: [...fleet(id).units, { unit: 'cruiser', count: 1 }] });
    expect(trace(150)).toEqual(first);
    patchFleet(id, { location: far.id });
    expect(trace(150)).toEqual([]);
  });

  it('LOD: на схеме — контур того же корпуса и голый счёт, рамка выбора меньше; портрет только у выбранного', async () => {
    const { fleets, frame, palette, geo, interaction, fleet, hullScale, ships } = await boot();
    const f = fleet('p1-1');
    const A = geo.fleetAnchor(f)!;
    const k = hullScale(f);
    const col = palette.ownerColor('p1');
    fleets.drawFleets(0, LOD({ detail: 0 }));
    const i = translateAt(frame.calls, A);
    expect(frame.calls[i + 1]!.name).toBe('rotate');
    expect(frame.calls[i + 1]!.args[0]).toBeCloseTo(A.ang + Math.PI / 2);
    expect(call(frame.calls, 'scale', k * 0.8, k * 0.8)?.alpha).toBe(1);
    expect(call(frame.calls, 'scale', k, k)).toBeUndefined();
    expect(hulls(frame.calls).map((c) => c.fill)).toEqual([rgba(col, 0.28)]);
    expect(frame.named('stroke').filter((c) => c.args[0] instanceof Path2D)).toHaveLength(1);
    const [badge] = badges(frame.calls);
    expect(frame.named('fillRect').some(c => c.fill === '#293e4d')).toBe(false);
    expect(call(frame.calls, 'fillText', String(ships(f)), badge![0]!, badge![1]! + .7)).toBeTruthy();
    expect(portraits(frame.calls)).toEqual([]);
    expect(bracketsAt(frame.calls, A, 12)).toBe(false);
    // Выбранный — в уголках поменьше и с портретом; в группе — тоже.
    for (const pick of [['p1-1'], ['p1-1', 'p1-9']]) {
      frame.calls.length = 0;
      interaction.pickFleets(pick, () => true);
      fleets.drawFleets(0, LOD({ detail: 0 }));
      expect(bracketsAt(frame.calls, A, 12), pick.join()).toBe(true);
      expect(portraits(frame.calls)).toHaveLength(1);
    }
    // Наполовину: контур и полный корпус проступают друг через друга, счёт — во всю силу.
    frame.calls.length = 0;
    interaction.pickFleets([], () => true);
    fleets.drawFleets(0, LOD({ detail: 0.5 }));
    expect(call(frame.calls, 'scale', k * 0.8, k * 0.8)?.alpha).toBe(0.5);
    expect(call(frame.calls, 'scale', k, k)?.alpha).toBe(0.5);
    expect(frame.named('fillText').find((c) => c.args[0] === String(ships(f)))?.alpha).toBe(1);
    expect(portraits(frame.calls)).toHaveLength(1);
    // Портрет проступает с детализации 0.45.
    frame.calls.length = 0;
    fleets.drawFleets(0, LOD({ detail: 0.45 }));
    expect(portraits(frame.calls)).toHaveLength(1);
    frame.calls.length = 0;
    fleets.drawFleets(0, LOD({ detail: 0.42 }));
    expect(portraits(frame.calls)).toEqual([]);
  });

  it('скрывает плашку и её прямоугольник на предельном отдалении и возвращает при приближении', async () => {
    const { fleets, frame, geo, interaction, fleet } = await boot();
    const id = 'p1-1';
    const anchor = geo.fleetAnchor(fleet(id))!;
    interaction.pickFleets([id], () => true);
    const zoomedIn = mapLod(200, MIN_SCALE + 0.01);

    fleets.drawFleets(0, zoomedIn);
    expect(fleets.fleetBadgeBox(id)).not.toBeNull();

    frame.calls.length = 0;
    fleets.drawFleets(0, mapLod(200, MIN_SCALE));
    expect(badges(frame.calls)).toEqual([]);
    expect(fleets.fleetBadgeBox(id)).toBeNull();
    expect(hulls(frame.calls).length).toBeGreaterThan(0);
    expect(bracketsAt(frame.calls, anchor, 12)).toBe(true);

    frame.calls.length = 0;
    fleets.drawFleets(0, zoomedIn);
    expect(badges(frame.calls).length).toBeGreaterThan(0);
    expect(fleets.fleetBadgeBox(id)).not.toBeNull();
  });

  it('два героя у одного мира: второй портрет встаёт над первым, а не на него', async () => {
    const { fleets, frame, env, fleet, putFleet } = await boot();
    putFleet({ ...fleet('p1-1'), id: 'p1-2' });
    const hero2 = env.world.heroes!['hero:p1:2']!;
    env.world = { ...env.world, heroes: { ...env.world.heroes, [hero2.id]: { ...hero2, fleetId: 'p1-2' } } };
    fleets.drawFleets(0, LOD());
    const [a, b] = portraits(frame.calls);
    expect(a && b).toBeTruthy();
    const overlap = a![0]! < b![0]! + 58 + 4 && b![0]! < a![0]! + 58 + 4 && a![1]! < b![1]! + 68 + 4 && b![1]! < a![1]! + 68 + 4;
    expect(overlap).toBe(false);
    // Следующий кадр собирает хитбоксы заново: портреты стоят там же, а не уползают выше.
    frame.calls.length = 0;
    fleets.drawFleets(0, LOD());
    expect(portraits(frame.calls)).toEqual([a, b]);
  });

  it('крепость — одно сооружение, без счёта; мина и ракета — не флоты карты', async () => {
    const { fleets, frame, geo, home, fleet, putFleet, keepFleets } = await boot();
    putFleet({ ...fleet('p1-1'), id: 'p1-fort', units: [{ unit: 'fortress_guns', count: 1 }] });
    keepFleets('p1-fort');
    fleets.drawFleets(0, LOD());
    expect(translateAt(frame.calls, geo.fleetAnchor(fleet('p1-fort'))!)).toBeGreaterThanOrEqual(0);
    expect(badges(frame.calls)).toEqual([]);
    frame.calls.length = 0;
    fleets.drawFleets(0, LOD({ detail: 0 }));
    expect(badges(frame.calls)).toEqual([]);
    frame.calls.length = 0;
    putFleet({ ...fleet('p1-fort'), id: 'p1-mine', location: home.id, units: [{ unit: 'mine', count: 1 }] });
    keepFleets('p1-mine');
    fleets.drawFleets(0, LOD());
    expect(frame.named('translate')).toEqual([]);
  });

  it('засада: флот на развилке — пунктирный ромб цвета владельца под корпусом', async () => {
    const { fleets, frame, palette, geo, env, fleet, patchFleet } = await boot();
    const core = await import('../../packages/shared-core/src/index');
    let edge: { from: string; to: string; t: number } | undefined;
    for (const p of Object.values(env.world.planets))
      for (const to of p.links ?? [])
        if (!edge && core.forkToward(env.world, p.id, to)) edge = { from: p.id, to, t: core.forkTAtStart(env.world, p.id, to) };
    expect(edge).toBeTruthy();
    patchFleet('p1-1', { location: null, movement: null, edge });
    fleets.drawFleets(0, LOD());
    const A = geo.fleetAnchor(fleet('p1-1'))!;
    const col = rgba(palette.ownerColor('p1'), 0.85);
    const mark = frame.calls.findIndex((c) => c.name === 'stroke' && c.stroke === col);
    expect(mark).toBeGreaterThanOrEqual(0);
    expect(mark).toBeLessThan(translateAt(frame.calls, A));
  });

  it('корпус крутится в своих координатах, а следующий флот и бейдж начинают с экрана; save() — один на слой', async () => {
    // save() на каждый флот оставлял в куче браузера мусор, который на слабом телефоне при
    // быстром зуме валил вкладку. Теперь блоки возвращают холст сами, и здесь проверено, что
    // поворот корпуса не утекает ни в бейдж, ни в соседний флот.
    const { fleets, frame, geo, env, home, next, fleet, putFleet, keepFleets } = await boot();
    env.world = { ...env.world, heroes: {} };
    keepFleets('p1-1');
    putFleet({ ...fleet('p1-1'), id: 'p1-a', location: next.id });
    putFleet({ ...fleet('p1-1'), id: 'p1-b', location: home.id });
    const anchors = ['p1-1', 'p1-a', 'p1-b'].map((id) => geo.fleetAnchor(fleet(id))!);
    const screen = (calls: Call[]) => calls.every((k) => k.matrix.every((v, i) => near(v, SCREEN[i]!)));
    for (const detail of [1, 0.5, 0]) {
      frame.calls.length = 0;
      fleets.drawFleets(0, LOD({ detail }));
      // Каждый корпус переносится в свою точку от экранной матрицы — и контур схемы, и полный.
      for (const A of anchors) {
        const moves = frame.calls.filter((k) => k.name === 'translate' && near(k.args[0] as number, A.x) && near(k.args[1] as number, A.y));
        expect(moves.length, `${detail}`).toBe(detail === 0.5 ? 2 : 1);
        expect(moves.every((k) => k.matrix.every((v, i) => near(v, [1, 0, 0, 1, A.x, A.y][i]!))), `${detail}`).toBe(true);
      }
      const badgeCalls = frame.calls.filter((k) => k.name === 'arc' && k.args[2] === 18.3);
      expect(badgeCalls, `${detail}`).toHaveLength(3);
      expect(screen(badgeCalls), `${detail}`).toBe(true);
      expect(screen(frame.named('fillText')), `${detail}`).toBe(true);
      expect(frame.named('save'), `${detail}`).toHaveLength(1);
      expect(frame.calls.at(-1)!.matrix, `${detail}`).toEqual(SCREEN);
    }
  });
});

describe('REFM-235 — орбиты', () => {
  it('кольцо орбиты у мира со стоящим флотом: пунктир бежит по часам, тает с детализацией', async () => {
    const { fleets, frame, geo, home, next, far, at } = await boot();
    fleets.drawOrbitRings(400, 1);
    const pc = at(home.position);
    const rr = geo.orbitRingRadius(home);
    const ring = arcAt(frame.calls, pc, rr)!;
    expect([ring.dash, ring.offset, ring.stroke, ring.width, ring.alpha]).toEqual([[2, 5], 2, rgba('#7df0d0', 0.4), 1.3, 1]);
    // Пустая орбита соседа и столица врага в тумане — без кольца.
    expect(arcAt(frame.calls, at(next.position), geo.orbitRingRadius(next))).toBeUndefined();
    expect(arcAt(frame.calls, at(far.position), geo.orbitRingRadius(far))).toBeUndefined();
    frame.calls.length = 0;
    fleets.drawOrbitRings(400, 0.5);
    expect(arcAt(frame.calls, pc, rr)?.alpha).toBe(0.5);
    frame.calls.length = 0;
    fleets.drawOrbitRings(400, 0);
    expect(frame.named('arc')).toEqual([]);
  });

  it('флот в пути орбиты не держит; узел без орбиты — только укреплённым', async () => {
    const { fleets, frame, geo, env, home, next, at, patchFleet } = await boot();
    const pc = at(home.position);
    const rr = geo.orbitRingRadius(home);
    const type = env.sectorType(home.id)!;
    expect(type.orbit).toBeTruthy();
    env.sectorType = () => ({ ...type, orbit: false });
    const g = env.world.planets[home.id]!;
    const setHome = (extra: object) => {
      env.world = { ...env.world, planets: { ...env.world.planets, [home.id]: { ...g, ...extra } } };
    };
    setHome({ garrison: [], buildings: [] });
    fleets.drawOrbitRings(0, 1);
    expect(arcAt(frame.calls, pc, rr)).toBeUndefined();
    setHome({ garrison: [{ unit: 'militia', count: 1 }], buildings: [] });
    fleets.drawOrbitRings(0, 1);
    expect(arcAt(frame.calls, pc, rr)).toBeTruthy();
    frame.calls.length = 0;
    setHome({ garrison: [], buildings: [{ type: 'starfort', level: 1, hp: 100 }] });
    fleets.drawOrbitRings(0, 1);
    expect(arcAt(frame.calls, pc, rr)).toBeTruthy();
    // Флот в пути — даже если снимок ещё держит его у мира отправления.
    for (const location of [null, home.id]) {
      frame.calls.length = 0;
      patchFleet('p1-1', { location, movement: { from: home.id, to: next.id, departedAt: 0, arrivesAt: HOUR } });
      fleets.drawOrbitRings(0, 1);
      expect(frame.named('arc'), String(location)).toEqual([]);
    }
  });
});

describe('REFM-235 — бои', () => {
  it('встречный курс разводит только видимые корпуса, без сигнала боя и изменения координат', async () => {
    const { env, home, next, patchFleet, fleet, geo, hullScale } = await boot();
    const { spaceApproaches, rememberApproach, clashBadgeSide, roadClash } = await import('./roadClash');
    const { pairKey } = await import('../../packages/shared-core/src/index');
    const now = env.world.time;
    const leg = { departedAt: now - 500, arrivesAt: now + 500 };
    patchFleet('p1-1', { location: null, movement: { ...leg, from: next.id, to: home.id } });
    patchFleet('p2-1', { location: null, movement: { ...leg, from: home.id, to: next.id } });
    const a = fleet('p1-1'), b = fleet('p2-1');
    const key = pairKey(a.owner, b.owner);
    env.world = { ...env.world, diplomacy: { [key]: 'peace' } };
    const origin = geo.fleetOriginPx(a)!;
    for (const f of [a, b]) rememberApproach(f.id, geo.fleetAnchor(f)!.ang);
    const space = (seen: (f: Fleet) => boolean, t: number, zoom = 1) =>
      spaceApproaches(env.world, [a, b], 1, seen, geo.fleetOriginPx, () => t, zoom);
    space(() => true, 0.499);
    expect(geo.fleetAnchor(a)).toMatchObject(origin);
    env.world = { ...env.world, diplomacy: { [key]: 'war' } };
    space(f => f === a, 0.499);
    expect(geo.fleetAnchor(a)).toMatchObject(origin);
    space(() => true, 0.499);
    const anchor = geo.fleetAnchor(a)!;
    expect(Math.hypot(anchor.x - origin.x, anchor.y - origin.y)).toBeCloseTo(11.5 * hullScale(a));
    space(() => true, 0.499, 1.18);
    const close = geo.fleetAnchor(a)!;
    expect(Math.hypot(close.x - origin.x, close.y - origin.y)).toBeCloseTo(11.5 * hullScale(a) * 1.18);
    expect(clashBadgeSide(a) * clashBadgeSide(b)).toBe(-1);
    expect(roadClash('clash')).toBeUndefined();
    expect(geo.fleetOriginPx(a)).toEqual(origin);
    space(() => true, 0.501);
    expect(geo.fleetAnchor(a)).toMatchObject(origin);
  });

  async function roadFight(moving: boolean) {
    const b = await boot();
    const { env, home, next, patchFleet, fleet, fleets, fog, geo, putBattle, frame, keepFleets } = b;
    keepFleets('p1-1', 'p2-1');
    env.world.diplomacy = { 'p1|p2': 'war' };
    const edge = { from: home.id, to: next.id, t: 0.3 };
    const ids = ['p1-1', 'p2-1'];
    const battle: Battle = {
      id: 'clash', phase: 'orbital', location: home.id, round: 0, nextRoundAt: HOUR,
      sides: ids.map((id, i) => ({
        ref: { kind: 'fleet', fleetId: id }, owner: fleet(id).owner, role: i ? 'defender' : 'attacker',
      })),
    };
    let heading = 0;
    if (moving) {
      // The first ship is approaching AGAINST the canonical direction of the pinned edge.
      patchFleet('p1-1', { location: null, movement: {
        from: next.id, to: home.id, departedAt: env.world.time - 690, arrivesAt: env.world.time + 310,
      } });
      fleets.drawBattles(50, 1);
      fleets.drawFleets(50, LOD());
      heading = geo.fleetAnchor(fleet('p1-1'))!.ang;
    }
    for (const id of ids) patchFleet(id, { location: null, movement: null, battleId: battle.id, edge });
    putBattle(battle);
    fog.refreshVision();
    const center = geo.fleetOriginPx(fleet('p1-1'))!;
    const draw = (age: number) => {
      frame.calls.length = 0;
      fleets.drawBattles(100 + age, 1);
      return geo.fleetAnchor(fleet('p1-1'))!;
    };
    return { ...b, battle, center, heading, draw };
  }

  it('перехват: касание по курсу, один импульс, рамка и плавный переход в обычный бой', async () => {
    const { fleet, fleets, geo, frame, center, heading, hullScale, draw, patchFleet } = await roadFight(true);
    const { battleScreenPoint } = await import('./roadClash');
    const distance = (a: XY) => Math.hypot(a.x - center.x, a.y - center.y);
    const a = draw(0);
    expect(Math.cos(a.ang - heading)).toBeCloseTo(1);
    expect(distance(a)).toBeCloseTo(11.5 * hullScale(fleet('p1-1')));
    const other = geo.fleetAnchor(fleet('p2-1'))!;
    expect(Math.cos(a.ang - other.ang)).toBeCloseTo(-1);
    expect(geo.fleetOriginPx(fleet('p2-1'))).toEqual(center);
    expect(battleScreenPoint('clash', center)).toBeNull();
    draw(100);
    expect(frame.named('arc').length).toBeGreaterThan(1);
    fleets.drawBattleTracers(200);
    expect(frame.named('setLineDash')).toEqual([]);
    patchFleet('p1-1', {}); // fresh snapshot
    const half = draw(570);
    expect(distance(half)).toBeCloseTo(distance(a) + 8);
    expect(frame.named('strokeRect').some(c => c.stroke === '#ffae87')).toBe(true);
    fleets.drawFleets(670, LOD());
    const left = fleets.fleetBadgeBox('p1-1')!;
    const right = fleets.fleetBadgeBox('p2-1')!;
    expect(left.x + left.w <= right.x || right.x + right.w <= left.x).toBe(true);
    draw(1100);
    const rising = battleScreenPoint('clash', center)!;
    expect(rising.y).toBeLessThan(center.y);
    expect(frame.named('fillText')[0]!.alpha).toBeLessThan(1);
    const end = draw(2000);
    expect(distance(end)).toBeCloseTo(distance(a) + 16);
    expect(battleScreenPoint('clash', center)!.y).toBeLessThan(rising.y);
    expect(frame.named('strokeRect')).toEqual([]);
    expect(frame.named('fillText')[0]!.alpha).toBe(1);
    expect(geo.fleetOriginPx(fleet('p1-1'))).toEqual(center);
    fleets.drawBattleTracers(2100);
    expect(frame.named('translate').some(c => c.args[0] === end.x && c.args[1] === end.y)).toBe(true);
  });

  it('вход во время боя и отключённое движение сразу дают конечный строй без повтора', async () => {
    const { draw, prefs, frame, env, fleet, geo } = await roadFight(false);
    const { clearMapOutcomes, receiveMapOutcomes } = await import('./mapOutcomes');
    const end = draw(0);
    expect(frame.named('fillText')[0]!.alpha).toBe(1);
    const start = () => {
      const clock = vi.spyOn(performance, 'now').mockReturnValue(500);
      receiveMapOutcomes(env.world, 'p1', [{ type: 'battle.started', payload: { battleId: 'clash' } }]);
      clock.mockRestore();
    };
    start();
    expect(draw(100)).toEqual(end);
    clearMapOutcomes();
    prefs.setMotion(false);
    start();
    expect(draw(200)).toEqual(end);
    prefs.setMotion(true);
    expect(draw(300)).toEqual(end);
    clearMapOutcomes();
    expect(geo.fleetAnchor(fleet('p1-1'))).toMatchObject(geo.fleetOriginPx(fleet('p1-1'))!);
    start();
    expect(draw(400)).not.toEqual(end);
    const { planetClash, planetInCombat } = await import('./planetClash');
    expect(planetClash('clash')).toBeUndefined();
    expect(planetInCombat(env.world.battles.clash!.location)).toBe(false);
    env.world = { ...env.world, battles: {} };
    expect(draw(500)).toMatchObject(geo.fleetOriginPx(fleet('p1-1'))!);
  });

  async function planetFight() {
    const b = await boot();
    const { env, home, next, patchFleet, fleet, fleets, fog, geo, putBattle, frame, keepFleets } = b;
    const { receiveMapOutcomes } = await import('./mapOutcomes');
    const { planetClash, planetInCombat } = await import('./planetClash');
    const ids = ['p1-1', 'p2-1'];
    keepFleets(...ids);
    patchFleet('p1-1', { location: home.id });
    patchFleet('p2-1', { location: null, movement: {
      from: next.id, to: home.id, departedAt: env.world.time - 999, arrivesAt: env.world.time + 1,
    } });
    fog.refreshVision();
    fleets.drawBattles(99, 1);
    fleets.drawFleets(99, LOD());
    const before = geo.fleetAnchor(fleet('p1-1'))!;
    const battle: Battle = {
      id: 'planet', phase: 'orbital', location: home.id, round: 1, nextRoundAt: HOUR,
      sides: ids.map((id, i) => ({
        ref: { kind: 'fleet', fleetId: id }, owner: fleet(id).owner, role: i ? 'attacker' : 'defender',
      })),
    };
    for (const id of ids) patchFleet(id, { location: home.id, movement: null, battleId: battle.id });
    putBattle(battle);
    fog.refreshVision();
    const event = (type = 'battle.started', at = 100) => {
      const clock = vi.spyOn(performance, 'now').mockReturnValue(at);
      receiveMapOutcomes(env.world, 'p1', [{ type, payload: { battleId: battle.id } }]);
      clock.mockRestore();
    };
    const draw = (age: number) => {
      frame.calls.length = 0;
      fleets.drawBattles(100 + age, 1);
      return planetClash(battle.id);
    };
    return { ...b, event, draw, before, battle, planetInCombat };
  }

  it('импульс в центре планеты и плавный выход из прежних позиций меняют только картинку', async () => {
    const { event, draw, before, geo, fleet, frame, home, at, planetInCombat, battle } = await planetFight();
    const center = at(home.position);
    const attacker = fleet('p2-1'), defender = fleet('p1-1');
    event();
    expect(draw(0)).toMatchObject({ spread: 0, links: 0, label: 0, rise: 0 });
    expect(planetInCombat(home.id)).toBe(true);
    expect(geo.fleetAnchor(attacker)).toMatchObject(center);
    expect(geo.fleetAnchor(defender)).toEqual(before);
    expect(draw(445)?.spread).toBeCloseTo(0.5);
    expect(frame.named('arc').some(k => k.matrix[4] === center.x && k.matrix[5] === center.y)).toBe(true);
    expect(geo.fleetAnchor(attacker)!.x - center.x).toBeCloseTo(geo.orbitRingRadius(home) / 2);
    expect(geo.fleetOriginPx(attacker)).toEqual(center);
    expect(geo.fleetOriginPx(defender)).toEqual(center);
    expect(geo.battleAnchor(battle)).toEqual(home.position);
    event('battle.joined', 600);
    expect(draw(770)).toMatchObject({ spread: 1, label: 0, age: 770 });
    const settled = geo.fleetAnchor(attacker);
    expect(draw(1380)).toBeUndefined();
    expect(geo.fleetAnchor(attacker)).toEqual(settled);
    expect(frame.named('fillText')[0]!.alpha).toBe(1);
    expect(planetInCombat(home.id)).toBe(true);
    event('battle.started', 1600);
    expect(draw(1500)).toBeUndefined();
  });

  it('загрузка боя, потеря видимости и отключённое движение не оставляют отложенной волны', async () => {
    const { draw, event, prefs, env, battle, home, planetInCombat } = await planetFight();
    const { clearMapOutcomes } = await import('./mapOutcomes');
    const { preparePlanetClashes } = await import('./planetClash');
    expect(draw(0)).toBeUndefined();
    event();
    expect(draw(10)).toBeUndefined();
    clearMapOutcomes();
    prefs.setMotion(false);
    event();
    expect(draw(20)).toBeUndefined();
    prefs.setMotion(true);
    expect(draw(30)).toBeUndefined();
    clearMapOutcomes();
    event();
    expect(draw(40)).toBeDefined();
    preparePlanetClashes(env.world, 150, true, () => true, f => f.owner === 'p1');
    expect(planetInCombat(home.id)).toBe(false);
    expect(draw(60)).toBeUndefined();
    clearMapOutcomes();
    event();
    env.world = { ...env.world, battles: { [battle.id]: { ...battle, phase: 'ground' } } };
    expect(draw(70)).toBeUndefined();
    expect(planetInCombat(home.id)).toBe(false);
  });

  /** Бой у своей столицы: свой флот против чужого. */
  async function battleAtHome(extra: Partial<Battle> = {}) {
    const b = await boot();
    const { env, home, fleet, putFleet, patchFleet, putBattle } = b;
    env.world.diplomacy = { 'p1|p2': 'war' };
    putFleet({ ...fleet('p2-1'), id: 'p2-9', location: home.id, battleId: 'b1' });
    patchFleet('p1-1', { battleId: 'b1' });
    const battle: Battle = {
      id: 'b1', location: home.id, phase: 'orbital', round: 0, nextRoundAt: env.world.time + 2 * HOUR,
      sides: [
        { ref: { kind: 'fleet', fleetId: 'p1-1' }, owner: 'p1', role: 'attacker' },
        { ref: { kind: 'fleet', fleetId: 'p2-9' }, owner: 'p2', role: 'defender' },
      ], ...extra,
    };
    putBattle(battle);
    const point = () => battleBadgePoint(b.at(b.geo.battleAnchor(env.world.battles.b1!)!));
    return { ...b, battle, point };
  }

  it('бой: волна над точкой схватки и отсчёт до раунда; высадка — своей волной, цветом и словом', async () => {
    const { fleets, frame, env, queries, overlays, t, point, putBattle, battle } = await battleAtHome();
    const c = point();
    /** Волна боя — ровно как её рисует `drawBattlePulse`. */
    const pulse = (phase: 'orbital' | 'ground') => {
      const at = frame.calls.length;
      overlays.drawBattlePulse(c.x, c.y, (400 / 900) % 1, phase);
      return frame.calls.splice(at);
    };
    const left = queries.timeLeft(env.world.time + 2 * HOUR);
    fleets.drawBattles(400, 1);
    const drawn = frame.calls.splice(0);
    const orbital = pulse('orbital');
    expect(drawn.slice(0, orbital.length)).toEqual(orbital);
    const label = call(drawn, 'fillText', `${t('map.badge.orbit')} · ${left}`, c.x, c.y - 28)!;
    expect([label.fill, label.font, label.alpha]).toEqual(['#ff8a7d', `700 10px ${MONO}`, 1]);
    putBattle({ ...battle, phase: 'ground' });
    fleets.drawBattles(400, 0.5);
    const landing = frame.calls.splice(0);
    const ground = pulse('ground');
    expect(landing.slice(0, ground.length)).toEqual(ground);
    expect(ground).not.toEqual(orbital);
    const g = call(landing, 'fillText', `${t('map.badge.landing')} · ${left}`, c.x, c.y - 28)!;
    expect([g.fill, g.alpha]).toEqual(['#f5cf6b', 0.5]);
    // На схеме и без назначенного раунда — волна без отсчёта.
    for (const [b, detail] of [[battle, 0], [{ ...battle, nextRoundAt: undefined }, 1]] as const) {
      putBattle(b as Battle);
      fleets.drawBattles(400, detail);
      expect(frame.named('arc').length).toBeGreaterThan(0);
      expect(frame.named('fillText')).toEqual([]);
      frame.calls.length = 0;
    }
  });

  it('голографическая карта: голограмма боя на часах карты в своей фазе, отсчёт выше; последняя секунда стягивает кольцо', async () => {
    const { fleets, frame, env, prefs, holo, point, putBattle, battle } = await battleAtHome();
    env.holographic = true;
    const c = point();
    /** Голограмма боя — ровно как её рисует `drawHolographicBattle`. */
    const hologram = (phase: 'orbital' | 'ground', detail: number, flash: number) => {
      const ref = fakeCanvas();
      holo.drawHolographicBattle(ref.ctx, c.x, c.y, 1234, phase, prefs.glowOn(), detail, flash);
      return ref.calls;
    };
    const drawn = (detail = 1) => {
      frame.calls.length = 0;
      fleets.drawBattles(0, detail);
      return frame.calls.slice();
    };
    const orbital = hologram('orbital', 1, 0);
    let calls = drawn();
    expect(calls.slice(0, orbital.length)).toEqual(orbital);
    expect(calls.slice(orbital.length).find((k) => k.name === 'fillText')!.args.slice(1)).toEqual([c.x, c.y - 51]);
    putBattle({ ...battle, phase: 'ground' });
    const ground = hologram('ground', 1, 0);
    expect(drawn().slice(0, ground.length)).toEqual(ground);
    // На схеме — одно кольцо и без отсчёта.
    putBattle(battle);
    expect(drawn(0)).toEqual(hologram('orbital', 0, 0));
    // До раунда 0,3 с из 1,2 — кольцо стянуто на три четверти.
    putBattle({ ...battle, nextRoundAt: env.world.time + 300 });
    const flash = hologram('orbital', 1, 0.75);
    calls = drawn();
    expect(calls.slice(0, flash.length)).toEqual(flash);
    expect(flash).not.toEqual(orbital.slice(0, flash.length));
    // Раунд уже наступил или не назначен — вспышки нет.
    for (const nextRoundAt of [env.world.time, undefined]) {
      putBattle({ ...battle, nextRoundAt });
      calls = drawn();
      expect(calls.slice(0, orbital.length), String(nextRoundAt)).toEqual(orbital);
    }
  });

  it('за экраном ничего: ни флотов с портретами, ни колец орбит, ни боёв, ни трасс', async () => {
    const { fleets, frame, camera } = await battleAtHome();
    camera.setView({ scale: 1, x: 100_000, y: 100_000 });
    fleets.drawFleets(0, LOD());
    fleets.drawOrbitRings(0, 1);
    fleets.drawBattles(0, 1);
    fleets.drawBattleTracers(0);
    // Слой флотов бережёт состояние холста раз на кадр — это не рисование.
    expect(frame.calls.filter((k) => !['save', 'getTransform', 'restore'].includes(k.name))).toEqual([]);
  });

  it('бой в тумане не виден вовсе', async () => {
    const { fleets, frame, far, patchFleet, putBattle } = await boot();
    patchFleet('p2-1', { battleId: 'b2' });
    putBattle({ id: 'b2', location: far.id, phase: 'orbital', sides: [], round: 0, nextRoundAt: HOUR } as Battle);
    fleets.drawBattles(0, 1);
    expect(frame.calls).toEqual([]);
  });

  it('очереди идут в обе стороны по часам анимации, без урона и даже без отсчёта', async () => {
    const { env, fleets, frame, geo, prefs, fleet, camera, home } = await battleAtHome({ nextRoundAt: undefined });
    camera.centerOn(home.position, 6);
    const before = JSON.stringify(env.world);
    const a = geo.fleetAnchor(fleet('p1-1'))!, b = geo.fleetAnchor(fleet('p2-9'))!;
    prefs.setGlowFx(false);
    for (let t = 0; t < 3000; t += 33) {
      env.clock = t;
      fleets.drawBattleTracers(t);
    }
    expect(call(frame.calls, 'translate', a.x, a.y)).toBeDefined();
    expect(call(frame.calls, 'translate', b.x, b.y)).toBeDefined();
    expect(frame.named('stroke').length).toBeGreaterThan(30);
    expect(frame.named('drawImage')).toEqual([]);
    expect(frame.named('fillText')).toEqual([]);
    expect(JSON.stringify(env.world)).toBe(before);
  });

  it('без движения пунктир остаётся между противниками и не меняется со временем', async () => {
    const { env, fleets, frame, geo, fleet, prefs, palette } = await battleAtHome();
    prefs.setMotion(false);
    const a = geo.fleetAnchor(fleet('p1-1'))!, b = geo.fleetAnchor(fleet('p2-9'))!;
    fleets.drawBattleTracers(400);
    expect(frame.named('moveTo').map(c => c.args)).toEqual([[a.x, a.y], [b.x, b.y]]);
    expect(frame.named('stroke').map(c => c.stroke)).toEqual(['p1','p2'].map(id => rgba(palette.ownerColor(id), 0.55)));
    expect(frame.named('stroke')[0]?.dash).toEqual([5,6]);
    const frozen = frame.calls.splice(0);
    env.clock += 3500;
    fleets.drawBattleTracers(3900);
    expect(frame.calls).toEqual(frozen);
  });

  it('попадание забирает акцент, а после него перестрелка возобновляется', async () => {
    const { env, fleets, frame } = await battleAtHome();
    const { noteFleetRound, clearFleetHits } = await import('./fleetHits');
    try {
      noteFleetRound(env.world,'b1',1,[
        { owner: 'p1' }, { owner: 'p2', sourceIndex: 0, impact: { shield: true, hull: false, lost: 0 } },
      ], undefined, 1000);
      fleets.drawBattleTracers(1150);
      fleets.drawBattleTracers(2200);
      expect(frame.calls).toEqual([]);
      for (let t=2500; t<4000; t+=50) {
        env.clock = t;
        fleets.drawBattleTracers(t);
      }
      expect(frame.named('stroke').length).toBeGreaterThan(0);
    } finally { clearFleetHits(); }
  });

  it('только действующий космический бой и видимые участники с враждебными приказами', async () => {
    const { env, fleets, frame, prefs, patchFleet, putBattle, battle, home, next, far } = await battleAtHome();
    prefs.setMotion(false);
    const draws = () => {
      frame.calls.length = 0;
      fleets.drawBattleTracers(400);
      return frame.named('stroke').length;
    };
    expect(draws()).toBe(2);
    env.world.diplomacy = { 'p1|p2': 'peace' };
    expect(draws()).toBe(0);
    env.world.diplomacy = {};
    putBattle({ ...battle, phase: 'ground' });
    expect(draws()).toBe(0);
    putBattle({ ...battle, sides: battle.sides.map(side => ({...side, stance: 'defense'})) });
    expect(draws()).toBe(0);
    putBattle(battle);
    patchFleet('p2-9', { location: far.id });
    expect(draws()).toBe(0);
    patchFleet('p2-9', { location: null, movement: { from: home.id, to: next.id, departedAt: 0, arrivesAt: HOUR } });
    expect(draws()).toBe(0);
    patchFleet('p2-9', { location: home.id, movement: null, battleId: null });
    expect(draws()).toBe(0);
    const units = env.world.fleets['p2-9']!.units;
    patchFleet('p2-9', { battleId: battle.id, units: [] });
    expect(draws()).toBe(0);
    patchFleet('p2-9', { units });
    expect(draws()).toBe(2);
    env.world.match.status = 'ended';
    expect(draws()).toBe(0);
  });
});

describe('REFM-235 — стык флотов с main.ts', () => {
  const MAIN = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
  const FLEETS = readFileSync(new URL('./mapFleets.ts', import.meta.url), 'utf8');

  it('хуки — мир, место, кадр, часы и вид голограммы, тип сектора', () => {
    const init = MAIN.slice(MAIN.indexOf('initMapFleets({'), MAIN.indexOf('});', MAIN.indexOf('initMapFleets({')));
    for (const hook of ['world: () => s', 'me: () => ME', 'ctx: () => cx', 'clock: () => hologramTime', 'holographic: holographicMapOn', 'sectorType: sectorTypeOf'])
      expect(init, hook).toContain(hook);
  });

  it('флоты и бои живут только в модуле; кадр зовёт их над мирами и под контактами радара', () => {
    expect(MAIN).not.toMatch(/heroPortraitHits|ROUND_FLASH_MS|function roundFlash|const stationed/);
    const order = ['drawBattles(now, detail);', 'drawFlak();', 'drawWorlds(now, lod);', 'drawOrbitRings(now, detail);', 'drawBattleTracers(now);', 'drawFleets(now, lod, auras);', 'drawRadarContacts(now);'].map((s) => MAIN.indexOf(s));
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('модуль не тянет `main.ts`', () => {
    expect(FLEETS).not.toMatch(/from '\.\/main'/);
  });
});
