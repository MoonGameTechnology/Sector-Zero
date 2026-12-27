/**
 * Миры карты (REFM-235) — прямой тест владельца на живом мире прототипа.
 *
 * Что показать, решают чистые модели (`fogView.ts`, `kindBadge.ts`, `buildChips.ts`,
 * `nodeCallout.ts`, `semanticZoom.ts`, `radarSources.ts`, `decisions/regionName.ts`), и у
 * них свои тесты. Здесь — то, что собирается только вместе: мир, туман и камера дают холсту
 * ровно то искусство узла, ту метку тумана и ту подпись, что обещают модели, своим цветом и
 * в той точке экрана, где стоит мир. Холст поддельный и записывает вызовы вместе с цветом,
 * шириной линии, прозрачностью, шрифтом и пунктиром в момент вызова; мир, туман, камера,
 * геометрия флотов, палитра, выбор и дороги — настоящие. Каждый тест — свежая загрузка
 * модулей.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

import type { Fleet, GameState, Planet } from '../../packages/shared-core/src/index';
import { rgba } from '../../packages/client/src/holoDraw';
import type { MapLod } from '../../packages/client/src/mapLod';
import { BADGE_R, badgeBob, badgeCenterY, badgeLook, badgeTether } from './kindBadge';
import { chipFontPx, chipGlyph, chipMetrics, chipXs, chipY } from './buildChips';
import { STALE_ALPHA } from '../../decisions/worldLook';
import { asteroidsFor, bracketStrokes, polyPoints } from './mapShapes';
import { phaseAt } from './pulseFx';
import type { MapNode } from './game';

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
  comp: unknown;
}

/** Холст, чей контекст записывает каждый вызов с цветом, шириной, прозрачностью и шрифтом.
 *  `save`/`restore` держат стек состояния, как настоящий холст: прозрачность слоя не должна
 *  утекать в следующий кадр теста. */
function fakeCanvas() {
  const calls: Call[] = [];
  const props: Record<string, unknown> = {
    globalAlpha: 1,
    lineWidth: 1,
    strokeStyle: '#000',
    fillStyle: '#000',
    font: '',
    lineDashOffset: 0,
    globalCompositeOperation: 'source-over',
  };
  let dash: unknown = [];
  const stack: Array<[Record<string, unknown>, unknown]> = [];
  const ctx = new Proxy(props, {
    get(target, name) {
      if (typeof name !== 'string') return undefined;
      if (name in target) return target[name];
      if (name === 'getContextAttributes') return () => ({});
      return (...args: unknown[]) => {
        if (name === 'setLineDash') dash = args[0];
        if (name === 'save') stack.push([{ ...target }, dash]);
        if (name === 'restore') {
          const top = stack.pop();
          if (top) {
            Object.assign(target, top[0]);
            dash = top[1];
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
          comp: target.globalCompositeOperation,
        });
        if (name.startsWith('create')) return { addColorStop() {} };
        if (name === 'measureText') return { width: 40 };
        if (name === 'getLineDash') return dash;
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

beforeAll(async () => {
  vi.stubGlobal('__PLAYER_BUILD__', false);
  vi.stubGlobal('document', { createElement: () => fakeCanvas().ctx, getElementById: () => null });
  await import('./mapWorlds');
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

/** Детализация карты: по умолчанию — крупная карта во всей красе. */
const LOD = (over: Partial<MapLod> = {}): MapLod =>
  ({ scale: 1, art: 1, detail: 1, provinceDetail: 1, showFleetCounts: true, markerRadius: 3, ...over }) as MapLod;

async function boot() {
  vi.stubGlobal('__PLAYER_BUILD__', false); // туман читает профиль сборки
  vi.stubGlobal('Path2D', class {}); // корпуса кораблей — пути холста
  // Спрайты свечения и сфер — холсты страницы: здесь они поддельные.
  const sprite = () => ({ width: 0, height: 0, getContext: () => fakeCanvas().ctx });
  vi.stubGlobal('document', { createElement: sprite, getElementById: () => null });
  const game = await import('./game');
  const world: GameState = game.newGame({
    seats: [
      { id: 'p1', name: 'A', faction: 'azure', start: game.START_CANDIDATES[0]!, ai: false },
      { id: 'p2', name: 'B', faction: 'crimson', start: game.START_CANDIDATES[1]!, ai: false },
    ],
  });
  const frame = fakeCanvas();
  const catalog = await import('./mapCatalog');
  const env = {
    world,
    nodes: catalog.mapNodesFromState(world) as MapNode[],
    clock: 1234,
    holographic: false,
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
  camera.frameMap(env.nodes);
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
    orbits: () => [],
  } as never);
  const palette = await import('./mapPalette');
  palette.initMapPalette({ world: () => env.world, me: () => 'p1', ctx: () => frame.ctx, dpr: () => 1 } as never);
  (await import('./mapOverlays')).initMapOverlays({ ctx: () => frame.ctx } as never);
  // Дальность радара мира — у радара (REFM-239): ему нужны мир и своё место.
  (await import('./mapRadar')).initMapRadar({ world: () => env.world, me: () => 'p1' } as never);
  const worlds = await import('./mapWorlds');
  const sectorOf = (id: string) => env.nodes.find((n) => n.id === id)?.sector ?? '';
  worlds.initMapWorlds({
    world: () => env.world,
    me: () => 'p1',
    nodes: () => env.nodes,
    ctx: () => frame.ctx,
    clock: () => env.clock,
    holographic: () => env.holographic,
    sectorType: (id) => game.SECTOR_TYPES[sectorOf(id)],
  });
  const interaction = await import('./interaction');
  const prefs = await import('./graphicsPrefs');
  const { worldName } = await import('./planetName');
  const { t, tData } = await import('../../localization/runtime');
  const icons = await import('./icons');
  const home = Object.values(world.planets).find((p) => p.owner === 'p1')!;
  const next = world.planets[home.links![0]!]!; // опознанный нейтральный сосед
  /** Узел карты по id. */
  const node = (id: string) => env.nodes.find((n) => n.id === id)!;
  /** Экранная точка мира. */
  const at = (p: XY) => camera.world(p);
  /** Дыхание цвета владельца у узла — тем же законом, что у карты. */
  const pulse = (n: MapNode, now: number) =>
    prefs.fxBreath(now, { period: 620, base: 0.64, amp: 0.36, phase: phaseAt(n.x, n.y) });
  /** Сменить тип сектора узла. */
  const asSector = (id: string, sector: string) => {
    env.nodes = env.nodes.map((n) => (n.id === id ? { ...n, sector } : n));
  };
  /** Изменить мир в узле. */
  const patchPlanet = (id: string, extra: Partial<Planet>) => {
    env.world = { ...env.world, planets: { ...env.world.planets, [id]: { ...env.world.planets[id]!, ...extra } } };
  };
  const name = (id: string) => worldName(env.world, id);
  return {
    worlds, camera, fog, geo, palette, interaction, prefs, game, env, frame, home, next,
    node, at, pulse, asSector, patchPlanet, name, t, tData, icons, catalog,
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
/** Кэшированный диск свечения радиуса `r` с центром в `c` (`holoDraw.blitGlow`). */
const glowAt = (calls: Call[], c: XY, r: number) => {
  const rad = Math.max(4, Math.round(r));
  return calls.find(
    (k) => k.name === 'drawImage' && k.args.length === 5 && near(k.args[1] as number, c.x - rad) &&
      near(k.args[2] as number, c.y - rad) && near(k.args[3] as number, rad * 2),
  );
};
/** Уголки цели вокруг `c` радиуса `r` (`mapOverlays.targetBrackets`). */
const bracketsAt = (calls: Call[], c: XY, r: number) => {
  const i = calls.findIndex((k) => k.name === 'translate' && near(k.args[0] as number, c.x) && near(k.args[1] as number, c.y));
  if (i < 0) return false;
  const first = bracketStrokes(r, 6)[0]!.from;
  const move = calls.slice(i).find((k) => k.name === 'moveTo');
  return !!move && near(move.args[0] as number, first.x) && near(move.args[1] as number, first.y);
};

describe('REFM-235 — мир на карте', () => {
  it('свой мир: аура, кольцо радара, ряд построек, сфера, засечки, бейдж типа и выноска с гарнизоном', async () => {
    const { worlds, palette, frame, home, node, at, pulse, name, t, icons, game } = await boot();
    worlds.drawWorlds(0, LOD());
    const n = node(home.id);
    const c = at(n);
    const R = 13;
    const col = palette.ownerColor('p1');
    expect(glowAt(frame.calls, c, R + 20)?.alpha).toBeCloseTo(0.13);
    // Кольцо радара: пунктир на часах голограммы, дышит цветом владельца.
    const ring = arcAt(frame.calls, c, R + 14 + 2 * pulse(n, 0))!;
    expect([ring.dash, ring.offset, ring.width]).toEqual([[3, 5], -1234 / 240, 0.75]);
    expect(ring.stroke).toBe(rgba(col, 0.12 + 0.05 * pulse(n, 0)));
    // Пунктир кольца не уходит дальше: save() на кольцо больше нет, его возвращают руками.
    const [, nextStroke] = frame.calls.slice(frame.calls.indexOf(ring)).filter((k) => k.name === 'stroke');
    expect([nextStroke!.dash, nextStroke!.offset]).toEqual([[], 0]);
    // Ряд построек: плитки по центру под узлом, значок — цветом владельца.
    const xs = chipXs(home.buildings.length, c.x, 1);
    const by = chipY(c.y, R, 1);
    const { half } = chipMetrics(1);
    home.buildings.forEach((b, i) => {
      expect(call(frame.calls, 'rect', xs[i]! - half, by - half, half * 2, half * 2)?.stroke).toBe(rgba(col, 0.55));
      const glyph = call(frame.calls, 'fillText', chipGlyph(icons.BUILD_ICON[b.type]), xs[i]!, by + 0.5)!;
      expect([glyph.fill, glyph.font]).toEqual([rgba(col, 0.9), `${chipFontPx(1)}px ${MONO}`]);
    });
    // Проволочная сфера мира: кадр атласа в квадрат 2R, приглушённая на обзорном зуме.
    const sphere = frame.named('drawImage').find((k) => k.args.length === 9)!;
    expect(sphere.args.slice(5)).toEqual([c.x - R, c.y - R, 2 * R, 2 * R]);
    expect(sphere.alpha).toBeCloseTo(0.65);
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
      expect(call(frame.calls, 'moveTo', c.x + dx * (R - 3), c.y + dy * (R - 3)), `засечка ${dx},${dy}`).toBeTruthy();
      expect(call(frame.calls, 'lineTo', c.x + dx * (R + 5), c.y + dy * (R + 5))).toBeTruthy();
    }
    // Бейдж типа висит над узлом и тянет к нему луч проектора.
    const bob = badgeCenterY(c.y - R, badgeBob(0, n.x, n.y));
    const tether = badgeTether(c.y - R, bob);
    expect(call(frame.calls, 'moveTo', c.x, tether.from)?.dash).toEqual([...badgeLook().tetherDash]);
    expect(call(frame.calls, 'lineTo', c.x, tether.to)).toBeTruthy();
    // Капсула: заливка и обод одним радиусом.
    const capsule = frame.named('arc').filter((k) => arcAt([k], { x: c.x, y: bob }, BADGE_R));
    expect(capsule).toHaveLength(2);
    expect(capsule[0]!.fill).toBe(rgba(game.SECTOR_TYPES.planet!.color, badgeLook().fillAlpha));
    expect(call(frame.calls, 'fillText', icons.KIND_ICON.planet, c.x, bob + 0.5)?.font).toBe(`700 15px ${MONO}`);
    // Выноска: имя ярко, вторая строка — гарнизон словами и значки построек.
    const title = call(frame.calls, 'fillText', name(home.id), c.x + R + 12, c.y - 1)!;
    expect([title.fill, title.font, title.alpha]).toEqual([col, `700 12px ${MONO}`, 1]);
    const g = home.garrison.reduce((a, st) => a + st.count, 0);
    const stats = [t('map.callout.garrison', { n: g }), home.buildings.map((b) => icons.BUILD_ICON[b.type]).join('')].join('  ');
    const line = call(frame.calls, 'fillText', stats, c.x + R + 12, c.y + 12)!;
    expect([line.fill, line.font]).toEqual([rgba('#96d2cd', 0.82), `11px ${MONO}`]);
  });

  it('нейтральный мир: аура тусклее, имя нейтральным цветом, без радара нет кольца, без построек нет ряда', async () => {
    const { worlds, palette, frame, next, node, at, pulse, name, t } = await boot();
    worlds.drawWorlds(0, LOD());
    const n = node(next.id);
    const c = at(n);
    const R = 13;
    expect(glowAt(frame.calls, c, R + 20)?.alpha).toBeCloseTo(0.045);
    expect(arcAt(frame.calls, c, R + 14 + 2 * pulse(n, 0))).toBeUndefined();
    expect(frame.named('rect').some((k) => near(k.args[1] as number, chipY(c.y, R, 1) - chipMetrics(1).half) && Math.abs((k.args[0] as number) - c.x) < 20)).toBe(false);
    expect(call(frame.calls, 'fillText', name(next.id), c.x + R + 12, c.y - 1)?.fill).toBe('#9fc9c4');
    const g = next.garrison.reduce((a, st) => a + st.count, 0);
    expect(call(frame.calls, 'fillText', t('map.callout.garrison', { n: g }), c.x + R + 12, c.y + 12)).toBeTruthy();
    expect(palette.ownerColor(null)).not.toBe(palette.ownerColor('p1'));
  });

  it('форт — шестигранник вокруг мира; выбранный мир — в уголках цели', async () => {
    const { worlds, palette, frame, home, next, node, at, interaction, patchPlanet } = await boot();
    patchPlanet(home.id, { buildings: [...home.buildings, { type: 'fort', level: 1, hp: 10 }] });
    interaction.pickWorld(next.id);
    worlds.drawWorlds(0, LOD());
    const c = at(node(home.id));
    const hex = polyPoints(c.x, c.y, 13 + 6, 6, Math.PI / 6);
    expect(call(frame.calls, 'moveTo', hex[0]!.x, hex[0]!.y)).toBeTruthy();
    const stroke = frame.calls.findIndex((k) => k.name === 'moveTo' && near(k.args[0] as number, hex[0]!.x) && near(k.args[1] as number, hex[0]!.y));
    expect(frame.calls.slice(stroke).find((k) => k.name === 'stroke')?.stroke).toBe(rgba(palette.ownerColor('p1'), 0.5));
    expect(bracketsAt(frame.calls, at(node(next.id)), 13 + 10)).toBe(true);
    expect(bracketsAt(frame.calls, c, 13 + 10)).toBe(false);
  });

  it('LOD: на отдалении узел мельче, бейдж и ряд построек гаснут, подпись чужого тает, своя — остаётся', async () => {
    const { worlds, frame, home, next, node, at, name, icons } = await boot();
    worlds.drawWorlds(0, LOD({ detail: 0.4 }));
    const ns = 0.45 + 0.55 * 0.4;
    const R = 13 * ns;
    const mine = call(frame.calls, 'fillText', name(home.id), at(node(home.id)).x + R + 12, at(node(home.id)).y - 1)!;
    expect(mine.alpha).toBeCloseTo(0.9);
    const theirs = call(frame.calls, 'fillText', name(next.id), at(node(next.id)).x + R + 12, at(node(next.id)).y - 1)!;
    expect(theirs.alpha).toBeCloseTo(0.4);
    // Ряд построек — по своему масштабу; бейдж — прозрачностью детализации.
    const c = at(node(home.id));
    expect(call(frame.calls, 'fillText', chipGlyph(icons.BUILD_ICON[home.buildings[0]!.type]), chipXs(home.buildings.length, c.x, ns)[0]!, chipY(c.y, R, ns) + 0.5)?.alpha).toBeCloseTo(0.4);
    expect(frame.named('fillText').find((k) => k.args[0] === icons.KIND_ICON.planet)?.alpha).toBeCloseTo(0.4);
    // Аура, сфера и бейдж — по масштабу узла.
    expect(glowAt(frame.calls, c, R + 20 * ns)?.alpha).toBeCloseTo(0.13);
    expect(frame.named('drawImage').find((k) => k.args.length === 9)?.args.slice(5)).toEqual([c.x - R, c.y - R, 2 * R, 2 * R]);
    const n = node(home.id);
    const bob = badgeCenterY(c.y - R, badgeBob(0, n.x, n.y));
    expect(call(frame.calls, 'fillText', icons.KIND_ICON.planet, c.x, bob + 0.5)).toBeTruthy();
    // Совсем мелкий узел: кегль значков постройки упирается в пол.
    frame.calls.length = 0;
    worlds.drawWorlds(0, LOD({ detail: 0.1 }));
    const tiny = 0.45 + 0.55 * 0.1;
    expect(chipFontPx(tiny)).not.toBe(chipFontPx(1));
    expect(frame.named('fillText').find((k) => k.args[0] === chipGlyph(icons.BUILD_ICON[home.buildings[0]!.type]))?.font).toBe(`${chipFontPx(tiny)}px ${MONO}`);
    // Детализация ноль: чужой мир молчит, бейджей и рядов нет.
    frame.calls.length = 0;
    worlds.drawWorlds(0, LOD({ detail: 0 }));
    const R0 = 13 * 0.45;
    expect(call(frame.calls, 'fillText', name(next.id), at(node(next.id)).x + R0 + 12, at(node(next.id)).y - 1)).toBeUndefined();
    expect(call(frame.calls, 'fillText', name(home.id), c.x + R0 + 12, c.y - 1)?.alpha).toBeCloseTo(0.9);
    expect(frame.named('fillText').filter((k) => k.args[0] === icons.KIND_ICON.planet || k.font === `${chipFontPx(0.45)}px ${MONO}`)).toEqual([]);
    // Вторая строка выноски на нуле не пишется даже у своего.
    expect(frame.named('fillText').filter((k) => k.font === `10px ${MONO}`)).toEqual([]);
  });

  it('голографическая карта: бейджа типа нет, материал сектора несёт точку, мир — сферу', async () => {
    const { worlds, env, palette, frame, home, next, node, at, asSector, icons } = await boot();
    env.holographic = true;
    asSector(next.id, 'nebula');
    worlds.drawWorlds(0, LOD());
    expect(frame.named('fillText').some((k) => Object.values(icons.KIND_ICON).includes(k.args[0] as string))).toBe(false);
    const dot = arcAt(frame.calls, at(node(next.id)), 2.4)!;
    expect(dot.fill).toBe(rgba(palette.ownerColor(null), 0.7));
    const c = at(node(home.id));
    expect(frame.named('drawImage').find((k) => k.args.length === 9)?.args.slice(5)).toEqual([c.x - 13, c.y - 13, 26, 26]);
  });

  it('звезда — своя провинция: каркас её класса; зона вспышек снова точка', async () => {
    const { worlds, env, frame, next, node, at, asSector, patchPlanet } = await boot();
    env.holographic = true;
    asSector(next.id, 'star');
    patchPlanet(next.id, { kind: 'star', terrain: 'red_giant', owner: null });
    worlds.drawWorlds(0, LOD());
    const c = at(node(next.id));
    // The wire sphere of a red giant (1.5 × the base radius of 20) and its corona round the node.
    const near = (r: number) =>
      frame.named('lineTo').filter((k) => Math.hypot((k.args[0] as number) - c.x, (k.args[1] as number) - c.y) < r);
    expect(near(20 * 2.2).length).toBeGreaterThan(40);
    expect(arcAt(frame.calls, c, 2.4)).toBeUndefined();
    // A flare zone is terrain again: its survey point, no star.
    frame.calls.length = 0;
    asSector(next.id, 'solar_flare');
    patchPlanet(next.id, { kind: 'solar_flare', terrain: 'solar_flare_zone' });
    worlds.drawWorlds(0, LOD());
    expect(arcAt(frame.calls, c, 2.4)).toBeDefined();
    expect(near(20 * 2.2).length).toBeLessThan(40);
  });
});

describe('REFM-235 — схема и области', () => {
  it('схема: искусство узлов гаснет, имена своих миров остаются цветом владельца у кольца схемы', async () => {
    const { worlds, palette, frame, home, next, node, at, name } = await boot();
    worlds.drawWorlds(0, LOD({ art: 0, detail: 0 }));
    const c = at(node(home.id));
    expect(frame.named('fillText').map((k) => k.args)).toEqual([[name(home.id), c.x + 3 + 6, c.y - 1]]);
    const label = frame.named('fillText')[0]!;
    expect([label.fill, label.font, label.alpha]).toEqual([palette.ownerColor('p1'), `700 12px ${MONO}`, 1]);
    expect(frame.named('drawImage')).toEqual([]);
    // Наполовину погасшее искусство: имя схемы светит оставшейся долей.
    frame.calls.length = 0;
    worlds.drawWorlds(0, LOD({ art: 0.25, detail: 0 }));
    expect(call(frame.calls, 'fillText', name(home.id), c.x + 9, c.y - 1)?.alpha).toBeCloseTo(0.75);
    expect(call(frame.calls, 'fillText', name(next.id), at(node(next.id)).x + 9, at(node(next.id)).y - 1)).toBeUndefined();
    // Искусство гаснет на четверть — имя схемы светит на четверть, искусство узла — на три.
    frame.calls.length = 0;
    worlds.drawWorlds(0, LOD({ art: 0.75 }));
    expect(call(frame.calls, 'fillText', name(home.id), c.x + 9, c.y - 1)?.alpha).toBeCloseTo(0.25);
    expect(glowAt(frame.calls, c, 13 + 20)?.alpha).toBeCloseTo(0.13 * 0.75);
    // Полная детализация — подписи схемы нет.
    frame.calls.length = 0;
    worlds.drawWorlds(0, LOD());
    expect(call(frame.calls, 'fillText', name(home.id), c.x + 9, c.y - 1)).toBeUndefined();
  });

  it('имена областей проступают при отдалении и гаснут вблизи; карта без областей молчит', async () => {
    const { worlds, env, camera, frame, game, catalog, prefs, fog } = await boot();
    worlds.drawWorlds(0, LOD({ art: 0, provinceDetail: 0.5 }));
    // У Фронтира областей нет: обводку (`strokeText`) получают только подписи миров.
    expect(frame.named('strokeText').filter((k) => !frame.named('fillText').some((f) => f.args[0] === k.args[0]))).toEqual([]);
    const { provingGroundState, mapRegions } = await import('../../packages/client/src/gameData');
    const { regionLabels } = await import('../../decisions/regionName');
    env.world = provingGroundState(game.data);
    fog.refreshVision();
    env.nodes = catalog.mapNodesFromState(env.world) as MapNode[];
    camera.frameMap(env.nodes);
    camera.setView({ scale: 1, x: 0, y: 0 });
    const labels = regionLabels(env.world.mapId, mapRegions(env.world.mapId), (id) => env.world.planets[id]?.position)
      .filter((l) => camera.visible(camera.world(l), 240));
    expect(labels.length).toBeGreaterThan(0);
    frame.calls.length = 0;
    worlds.drawWorlds(0, LOD({ art: 0, provinceDetail: 0.5 }));
    for (const l of labels) {
      const c = camera.world(l);
      const text = l.text.toUpperCase();
      const halo = call(frame.calls, 'strokeText', text, c.x, c.y)!;
      expect([halo.stroke, halo.width, halo.alpha]).toEqual(['rgba(4,10,12,.35)', 2, 0.5]);
      const ink = call(frame.calls, 'fillText', text, c.x, c.y)!;
      expect([ink.fill, ink.font]).toEqual(['rgba(200,226,236,.5)', '300 12px ui-sans-serif, system-ui, sans-serif']);
    }
    const regionText = new Set(labels.map((label) => label.text.toUpperCase()));
    // Обводка у подписей миров своя (находка 16 аудита 2026-12-09); здесь считаем области.
    const regionHalo = () => frame.named('strokeText').filter((k) => regionText.has(String(k.args[0])));
    expect(regionHalo()).toHaveLength(labels.length);
    const worldText = frame.named('fillText').filter((call) => !regionText.has(String(call.args[0])));
    expect(worldText.length).toBeGreaterThan(0);
    frame.calls.length = 0;
    prefs.setRegionNames(false);
    try {
      worlds.drawWorlds(0, LOD({ art: 0, provinceDetail: 0.5 }));
      expect(regionHalo()).toEqual([]);
      expect(frame.named('fillText')).toEqual(worldText);
    } finally {
      prefs.setRegionNames(true);
    }
    // Имя области за экраном не пишется.
    frame.calls.length = 0;
    camera.setView({ scale: 1, x: 1e6, y: 1e6 });
    worlds.drawWorlds(0, LOD({ art: 0, provinceDetail: 0.5 }));
    expect(regionHalo()).toEqual([]);
    camera.setView({ scale: 1, x: 0, y: 0 });
    frame.calls.length = 0;
    worlds.drawWorlds(0, LOD({ art: 0, provinceDetail: 1 }));
    expect(regionHalo()).toEqual([]);
  });

  it('на общем плане над территорией крупно пишется имя игрока, а имена миров уходят', async () => {
    const { worlds, frame, palette, home, name, env } = await boot();
    // Владелец — как его знает зритель: его отдаёт слой карты (`knownOwner`).
    vi.stubGlobal('document', { createElement: () => fakeCanvas().ctx, getElementById: () => ({ addEventListener() {} }) });
    (await import('./mapLayer')).initMapLayer({ world: () => env.world, me: () => 'p1' } as never);
    worlds.drawWorlds(0, LOD({ art: 0, detail: 0, provinceDetail: 0 }));
    const names = frame.named('fillText');
    expect(names.some((k) => k.args[0] === name(home.id))).toBe(false);
    const empire = frame.named('strokeText');
    expect(empire.length).toBeGreaterThan(0);
    const ink = names.find((k) => k.args[0] === empire[0]!.args[0])!;
    expect(ink.fill).toBe(palette.ownerColor('p1'));
    // Вблизи имени игрока нет.
    frame.calls.length = 0;
    worlds.drawWorlds(0, LOD({ art: 0, detail: 0, provinceDetail: 0.5 }));
    expect(frame.named('fillText').some((k) => k.args[0] === empire[0]!.args[0])).toBe(false);
  });

  it('за экраном не рисуется ничего', async () => {
    const { worlds, camera, frame } = await boot();
    camera.setView({ scale: 1, x: 1e6, y: 1e6 });
    worlds.drawWorlds(0, LOD());
    worlds.drawWorlds(0, LOD({ art: 0.5, detail: 0 }));
    expect(frame.calls.filter((k) => !['save', 'restore', 'getLineDash'].includes(k.name))).toEqual([]);
  });
});

describe('REFM-235 — туман', () => {
  it('никогда не виденный — кольцо и «?» только вблизи; на схеме — кольцо схемы', async () => {
    const { worlds, env, fog, frame, node, at } = await boot();
    const dark = env.nodes.find((n) => !fog.known(n.id) && n.sector === 'planet' && !fog.memory.has(n.id))!;
    const c = at(node(dark.id));
    worlds.drawWorlds(0, LOD({ detail: 0.5 }));
    expect(arcAt(frame.calls, c, 3 + (6 - 3) * 0.5)?.stroke).toBe('rgba(125,161,176,0.5)');
    const mark = call(frame.calls, 'fillText', '?', c.x, c.y + 3)!;
    expect([mark.alpha, mark.fill]).toEqual([0.5, 'rgba(125,161,176,0.65)']);
    // Метка тумана — и всё: ни ауры, ни сферы, ни подписи мира.
    const ns = 0.45 + 0.55 * 0.5;
    expect(glowAt(frame.calls, c, 13 * ns + 20 * ns)).toBeUndefined();
    expect(frame.named('drawImage').some((k) => k.args.length === 9 && near(k.args[5] as number, c.x - 13 * ns))).toBe(false);
    frame.calls.length = 0;
    worlds.drawWorlds(0, LOD({ detail: 0, art: 0.5 }));
    const ring = arcAt(frame.calls, c, 3)!;
    expect([ring.stroke, ring.width]).toEqual(['#506773', 0.85]);
    expect(frame.named('fillText').some((k) => k.args[0] === '?')).toBe(false);
  });

  it('никогда не виденный, куда залетал корабль, — тот же знак и тип провинции рядом', async () => {
    const { worlds, env, fog, frame, node, at, tData, game } = await boot();
    const dark = env.nodes.find((n) => !fog.known(n.id) && n.sector === 'planet' && !fog.memory.has(n.id))!;
    const c = at(node(dark.id));
    const type = tData(game.SECTOR_TYPES.graveyard!.name);
    worlds.drawWorlds(0, LOD({ detail: 0.5 }));
    expect(frame.named('fillText').some((k) => k.args[0] === type)).toBe(false);
    env.world = { ...env.world, surveyed: { p1: { [dark.id]: { kind: 'graveyard', at: 0 } } } };
    frame.calls.length = 0;
    worlds.drawWorlds(0, LOD({ detail: 0.5 }));
    expect(call(frame.calls, 'fillText', '?', c.x, c.y + 3)).toBeTruthy();
    const label = call(frame.calls, 'fillText', type, c.x + 10, c.y + 3)!;
    expect([label.fill, label.alpha]).toEqual(['rgba(150,210,205,0.45)', 0.5]);
    // Тип узнан, мир — нет: ни сферы, ни имени.
    expect(frame.named('drawImage').some((k) => k.args.length === 9 && near(k.args[5] as number, c.x - 13 * (0.45 + 0.55 * 0.5)))).toBe(false);
  });

  it('помнимый — нарисован, как его разведали: по снимку, приглушён, неподвижен, с пометкой «старые данные»', async () => {
    const { worlds, env, fog, palette, frame, node, at, name, patchPlanet, t, icons } = await boot();
    const dark = env.nodes.find((n) => !fog.known(n.id) && n.sector === 'planet')!;
    patchPlanet(dark.id, { owner: 'p2', buildings: [{ type: 'mine', level: 1, hp: 20 }], garrison: [{ unit: 'militia', count: 5 }] });
    fog.rememberScan([dark.id]);
    // Мир с тех пор сменил хозяина, лишился шахты и гарнизона: память этого не знает.
    patchPlanet(dark.id, { owner: null, buildings: [], garrison: [] });
    const c = at(node(dark.id));
    const R = 13;
    const col = palette.ownerColor('p2');
    const sphereOf = () => frame.named('drawImage').find((k) => k.args.length === 9 && near(k.args[5] as number, c.x - R))!;
    worlds.drawWorlds(0, LOD());
    const sphere = sphereOf();
    expect(sphere.args.slice(5)).toEqual([c.x - R, c.y - R, 2 * R, 2 * R]);
    expect(sphere.alpha).toBeCloseTo(0.65 * STALE_ALPHA);
    // Имя — цветом прежнего владельца, вторая строка — гарнизон и постройки снимка.
    const title = call(frame.calls, 'fillText', name(dark.id), c.x + R + 12, c.y - 1)!;
    expect([title.fill, title.alpha]).toEqual([col, STALE_ALPHA]);
    const stats = [t('map.callout.garrison', { n: 5 }), icons.BUILD_ICON.mine, t('map.fog.old')].join('  ');
    expect(call(frame.calls, 'fillText', stats, c.x + R + 12, c.y + 12)?.alpha).toBeCloseTo(STALE_ALPHA);
    // Постройка снимка — плиткой под миром, как у живого.
    expect(call(frame.calls, 'fillText', chipGlyph(icons.BUILD_ICON.mine), chipXs(1, c.x, 1)[0]!, chipY(c.y, R, 1) + 0.5)).toBeTruthy();
    // Снимок не дышит и не вращается: кадр сферы тот же на любых часах.
    const frozen = sphere.args.slice(1, 3);
    env.clock = 98765;
    frame.calls.length = 0;
    worlds.drawWorlds(0, LOD());
    expect(sphereOf().args.slice(1, 3)).toEqual(frozen);
  });

  it('«Раскол» сменяет сферу на обломки только после аннигиляции', async () => {
    const { env, worlds, frame, next, asSector, patchPlanet, node, at, prefs } = await boot();
    const { receiveMapOutcomes, clearMapOutcomes } = await import('./mapOutcomes');
    prefs.setMotion(true);
    prefs.setGlowFx(false);
    const id = next.id;
    asSector(id, 'dead_world');
    patchPlanet(id, { kind: 'dead_world', owner: null, buildings: [], garrison: [] });
    const center = at(node(id));
    const event = (cause: string) => ({ type: 'planet.destroyed', payload: { planetId: id, by: 'p2', cause } });
    const draw = (ms: number) => {
      frame.calls.length = 0;
      worlds.drawWorlds(ms, LOD());
      return frame.calls.some(c => c.name === 'stroke' && c.stroke === '#ffb94b');
    };
    const start = performance.now();
    receiveMapOutcomes(env.world, 'p1', [event('devour')]);
    expect(draw(start + 450)).toBe(false);
    receiveMapOutcomes(env.world, 'p1', [event('annihilate')]);
    const cast = performance.now();
    expect(draw(cast + 430)).toBe(true);
    expect(call(frame.calls, 'translate', center.x, center.y)).toBeTruthy();
    expect(draw(cast + 1080)).toBe(true);
    expect(draw(cast + 2400)).toBe(false);
    expect(frame.calls.some(c => c.name === 'drawImage' && c.args[1] === -54)).toBe(true);
    receiveMapOutcomes(env.world, 'p1', [event('annihilate')]);
    clearMapOutcomes();
    expect(draw(performance.now() + 430)).toBe(false);
  });

  it('помнимый тихий сектор без гарнизона пишет только «старые данные»', async () => {
    const { worlds, env, fog, frame, node, at, name, asSector, patchPlanet, t } = await boot();
    const dark = env.nodes.find((n) => !fog.known(n.id) && n.sector === 'planet')!;
    asSector(dark.id, 'dead_world');
    patchPlanet(dark.id, { kind: 'dead_world', owner: null, buildings: [], garrison: [] });
    fog.rememberScan([dark.id]);
    const c = at(node(dark.id));
    worlds.drawWorlds(0, LOD());
    expect(call(frame.calls, 'fillText', name(dark.id), c.x + 51, c.y - 1)).toBeTruthy();
    expect(call(frame.calls, 'fillText', t('map.fog.old'), c.x + 51, c.y + 11)?.alpha).toBeCloseTo(STALE_ALPHA);
  });
});

describe('REFM-235 — искусство секторов', () => {
  it('чёрная дыра и пустота — без подписи; поле астероидов — камни, ступица и подпись вида сектора', async () => {
    const { worlds, palette, frame, next, node, at, pulse, asSector, patchPlanet, name, tData, game, interaction } = await boot();
    const n = node(next.id);
    const c = at(n);
    asSector(next.id, 'black_hole');
    worlds.drawWorlds(0, LOD({ detail: 0.5 }));
    const half = 0.45 + 0.55 * 0.5;
    const hole = arcAt(frame.calls, c, 20 * half)!;
    expect(hole.fill).toBe('#020207');
    expect(arcAt(frame.calls, c, 20 * half * 1.12)?.stroke).toBe('rgba(217,204,255,0.9)');
    expect(call(frame.calls, 'ellipse', c.x, c.y, 20 * half * 1.9, 20 * half * 1.9 * 0.3, -0.25)).toBeTruthy();
    expect(frame.named('fillText').some((k) => k.args[0] === name(next.id))).toBe(false);
    frame.calls.length = 0;
    asSector(next.id, 'empty');
    worlds.drawWorlds(0, LOD());
    const { VOID_COLOR } = await import('./sideColors');
    expect(call(frame.calls, 'moveTo', c.x + 1.5, c.y)?.stroke).toBe(rgba(VOID_COLOR, 0.5));
    expect(arcAt(frame.calls, c, 1)?.fill).toBe(rgba(VOID_COLOR, 0.6));
    expect(frame.named('fillText').some((k) => k.args[0] === name(next.id))).toBe(false);
    frame.calls.length = 0;
    asSector(next.id, 'asteroid');
    interaction.pickWorld(next.id);
    worlds.drawWorlds(9000, LOD());
    expect(bracketsAt(frame.calls, c, 15)).toBe(true);
    const col = palette.ownerColor(null);
    for (const rk of asteroidsFor(n.id, n.x, n.y)) {
      expect(call(frame.calls, 'translate', c.x + rk.dx, c.y + rk.dy)).toBeTruthy();
      expect(call(frame.calls, 'rotate', rk.rot + 1)).toBeTruthy();
    }
    expect(arcAt(frame.calls, c, 4.2)?.fill).toBe(rgba(col, 0.92));
    expect(arcAt(frame.calls, c, 7.5 + 0.6 * pulse(n, 9000))?.stroke).toBe(rgba(col, 0.75));
    expect(call(frame.calls, 'fillText', name(next.id), c.x + 16, c.y - 1)?.fill).toBe('rgba(150,190,196,0.5)');
    expect(call(frame.calls, 'fillText', tData(game.SECTOR_TYPES.asteroid!.name), c.x + 16, c.y + 11)).toBeTruthy();
    // У поля астероидов нет мира: ни ауры, ни подписи мира.
    expect(glowAt(frame.calls, c, 13 + 20)).toBeUndefined();
    // Своё плотное скопление — подпись цветом владельца, вид сектора — из данных.
    frame.calls.length = 0;
    asSector(next.id, 'asteroid_cluster');
    patchPlanet(next.id, { owner: 'p1' });
    worlds.drawWorlds(9000, LOD());
    expect(call(frame.calls, 'fillText', name(next.id), c.x + 16, c.y - 1)?.fill).toBe(rgba(palette.ownerColor('p1'), 0.72));
    expect(call(frame.calls, 'fillText', tData(game.SECTOR_TYPES.asteroid_cluster!.name), c.x + 16, c.y + 11)).toBeTruthy();
  });

  it('разлом, туманность, буря, вспышка, кладбище, мёртвый мир и незнакомый тип — каждый своим знаком', async () => {
    const { worlds, palette, frame, next, node, at, pulse, asSector, game, t } = await boot();
    const n = node(next.id);
    const c = at(n);
    const R = 13;
    const p = pulse(n, 0);
    const kc = (sector: string) => game.SECTOR_TYPES[sector]!.color;
    const draw = (sector: string) => {
      frame.calls.length = 0;
      asSector(next.id, sector);
      worlds.drawWorlds(0, LOD());
    };
    draw('rift');
    for (const side of [-1, 1]) expect(call(frame.calls, 'moveTo', c.x - R * 0.3 + side * 2, c.y - R)?.stroke).toBe('#c7a0ed');
    draw('nebula');
    expect(call(frame.calls, 'moveTo', c.x, c.y - R * 0.85)?.fill).toBe(rgba(kc('nebula'), 0.12 + 0.08 * p));
    expect(call(frame.calls, 'moveTo', c.x, c.y - R * 0.85 * 0.55)?.stroke).toBe(rgba(kc('nebula'), 0.3));
    expect(arcAt(frame.calls, c, 2)?.fill).toBe(rgba(kc('nebula'), 0.7 + 0.3 * p));
    // Не мир — подпись приглушена, а вторая строка есть, пока в секторе стоит гарнизон.
    const g = next.garrison.reduce((a, st) => a + st.count, 0);
    const stats = call(frame.calls, 'fillText', t('map.callout.garrison', { n: g }), c.x + R + 12, c.y + 11)!;
    expect([stats.fill, stats.font]).toEqual([rgba('#96d2cd', 0.6), `10px ${MONO}`]);
    draw('dense_nebula');
    expect(call(frame.calls, 'moveTo', c.x, c.y - R * 0.85)?.stroke).toBe(rgba(kc('dense_nebula'), 0.7));
    for (const [sector, spikes] of [['ion_storm', 5], ['solar_flare', 8]] as const) {
      draw(sector);
      const tip = call(frame.calls, 'moveTo', c.x, c.y - R * 0.9)!;
      expect(tip.fill).toBe(rgba(kc(sector), 0.1 + 0.06 * p));
      const i = frame.calls.indexOf(tip);
      const rest = frame.calls.slice(i + 1, frame.calls.findIndex((k, j) => j > i && k.name === 'closePath'));
      expect(rest.filter((k) => k.name === 'lineTo')).toHaveLength(spikes * 2 - 1);
      const inner = rest[0]!;
      const a = (1 / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
      expect(inner.args).toEqual([c.x + Math.cos(a) * R * 0.4, c.y + Math.sin(a) * R * 0.4]);
      expect(arcAt(frame.calls, c, 2)?.fill).toBe(rgba(kc(sector), 0.7 + 0.3 * p));
    }
    draw('graveyard');
    expect(arcAt(frame.calls, c, 3)?.fill).toBe(rgba(kc('graveyard'), 0.5 + 0.2 * p));
    expect(arcAt(frame.calls, c, 7)?.stroke).toBe(rgba(kc('graveyard'), 0.4));
    expect(call(frame.calls, 'moveTo', c.x + 5, c.y)?.stroke).toBe(rgba(kc('graveyard'), 0.5));
    const r0 = 5 + 2 * Math.sin(0.7 * 3.7);
    expect(call(frame.calls, 'moveTo', c.x + Math.cos(0.7) * r0, c.y + Math.sin(0.7) * r0)).toBeTruthy();
    draw('dead_world');
    expect(call(frame.calls, 'translate', c.x, c.y)).toBeTruthy();
    expect(frame.calls.some(k => k.name === 'drawImage' && k.args[1] === -54)).toBe(true);
    draw('wormhole');
    const hex = polyPoints(c.x, c.y, R * 0.7, 6, Math.PI / 6);
    // Незнакомого типа в данных нет — знак красится цветом владельца.
    expect(call(frame.calls, 'moveTo', hex[0]!.x, hex[0]!.y)?.fill).toBe(rgba(palette.ownerColor(null), 0.08));
    expect(arcAt(frame.calls, c, 2)?.fill).toBe(rgba(palette.ownerColor(null), 0.5 + 0.2 * p));
  });

  it('станция: каркас и корпус с полосой ядра; корпус не ложится второй раз, если его рисует юнит крепости', async () => {
    const { worlds, palette, frame, next, node, at, asSector, patchPlanet, game, env, geo } = await boot();
    const c = at(node(next.id));
    const R = 13;
    const col = palette.ownerColor('p1');
    const full = game.hpOfLevel('starfort', 1);
    asSector(next.id, 'void_station');
    patchPlanet(next.id, { owner: 'p1', buildings: [{ type: 'starfort', level: 1, hp: full * 0.3 }] });
    worlds.drawWorlds(0, LOD());
    for (const dy of [-3, 3]) expect(call(frame.calls, 'ellipse', c.x, c.y + dy, R, R * 0.45)?.stroke).toBe(rgba(col, 0.7));
    expect(call(frame.calls, 'translate', c.x - 12, c.y - 12)).toBeTruthy();
    expect(call(frame.calls, 'fillRect', c.x - 12, c.y - 22, 24, 3)?.fill).toBe('rgba(2,9,13,.7)');
    // Ядро ниже трети — полоса красная.
    expect(call(frame.calls, 'fillRect', c.x - 12, c.y - 22, 24 * 0.3, 3)?.fill).toBe(rgba('#ff5a4d', 0.9));
    frame.calls.length = 0;
    patchPlanet(next.id, { buildings: [{ type: 'starfort', level: 1, hp: full * 0.8 }] });
    const guns = { id: 'fg', owner: 'p1', location: next.id, units: [{ unit: 'fortress_guns', count: 1 }] } as Fleet;
    env.world = { ...env.world, fleets: { ...env.world.fleets, fg: guns } };
    expect(Math.hypot(geo.fleetAnchor(guns)!.x - c.x, geo.fleetAnchor(guns)!.y - c.y)).toBeLessThan(4);
    worlds.drawWorlds(0, LOD());
    expect(call(frame.calls, 'translate', c.x - 12, c.y - 12)).toBeUndefined();
    expect(call(frame.calls, 'fillRect', c.x - 12, c.y - 22, 24 * 0.8, 3)?.fill).toBe(rgba(col, 0.9));
    // Каркас — по масштабу узла.
    frame.calls.length = 0;
    worlds.drawWorlds(0, LOD({ detail: 0.5 }));
    const ns = 0.45 + 0.55 * 0.5;
    for (const dy of [-3, 3]) expect(call(frame.calls, 'ellipse', c.x, c.y + dy * ns, R * ns, R * ns * 0.45)).toBeTruthy();
  });
});

it('moves a neighboring base label and its missile hit area off the selected world', async () => {
  const { worlds, camera, geo, frame, home, next, interaction, env, at, name, patchPlanet } = await boot();
  const { missileWorldLabelAt } = await import('./mapWorldLabels');
  const focus = at(home.position);
  // A pirate base to the left of the selected home, as in chapter I on a phone.
  const neighbor = { x: focus.x - 55, y: focus.y - 4 };
  const position = camera.unworld(neighbor);
  patchPlanet(next.id, { position, kind: 'pirate_base', buildings: [], garrison: [] });
  env.nodes = env.nodes.filter((n) => n.id === home.id || n.id === next.id)
    .map((n) => n.id === next.id ? { ...n, sector: 'pirate_base', ...position } : n);
  const title = name(next.id);
  const offset = camera.mapArtSizes(1).nodeRadius + 12;
  worlds.drawWorlds(0, LOD());
  expect(call(frame.calls, 'fillText', title, neighbor.x + offset, neighbor.y - 1)).toBeTruthy();
  frame.calls.length = 0;
  interaction.pickWorld(home.id);
  interaction.arm('strikeAim', { from: { planetId: home.id }, squadronId: 'aim', missile: 1 });
  worlds.drawWorlds(0, LOD());
  const y = neighbor.y + geo.orbitRingRadius(env.world.planets[next.id]!) + 25;
  // The fake canvas measures this name at 40 px.
  expect(call(frame.calls, 'fillText', title, neighbor.x - 20, y)).toBeTruthy();
  expect(call(frame.calls, 'fillText', name(home.id), focus.x + offset, focus.y - 1)).toBeTruthy();
  expect(missileWorldLabelAt(neighbor.x - 10, y)).toBe(next.id);
  expect(missileWorldLabelAt(focus.x, focus.y)).toBeUndefined();
});

describe('REFM-235 — крепости на развилках', () => {
  it('своя — силуэтом поменьше; чужая неопознанная — нет; выбранная площадка и развилка — в уголках', async () => {
    const { worlds, palette, frame, home, env, at, interaction, game } = await boot();
    const { forkSiteId } = await import('../../packages/shared-core/src/index');
    const { roadDrawingOf } = await import('./mapLayer');
    const R = 13;
    const site = (owner: string, dx: number): Planet => ({
      ...home,
      id: forkSiteId(home.id, dx),
      owner,
      fork: { province: home.id, trail: dx },
      position: { x: home.position.x + dx * 40, y: home.position.y + 60 },
      buildings: [{ type: 'starfort', level: 1, hp: game.hpOfLevel('starfort', 1) }],
    }) as Planet;
    const mine = site('p1', 1);
    const foe = site('p2', 2);
    env.world = { ...env.world, planets: { ...env.world.planets, [mine.id]: mine, [foe.id]: foe } };
    // Развилка с соседкой на той же провинции: рамка встаёт у своей тропы, а не у первой.
    const marks = roadDrawingOf(env.world).marks;
    const mark = marks.find((m, i) => marks.findIndex((o) => o.province === m.province) !== i)!;
    expect(mark).toBeTruthy();
    interaction.pickWorld(mine.id);
    worlds.drawWorlds(0, LOD());
    const c = at(mine.position);
    expect(call(frame.calls, 'ellipse', c.x, c.y - 3, R * 0.7, R * 0.7 * 0.45)?.stroke).toBe(rgba(palette.ownerColor('p1'), 0.7));
    expect(bracketsAt(frame.calls, c, R)).toBe(true);
    const f = at(foe.position);
    expect(call(frame.calls, 'ellipse', f.x, f.y - 3, R * 0.7, R * 0.7 * 0.45)).toBeUndefined();
    // Развилка без крепости — рамкой у её ромба.
    frame.calls.length = 0;
    interaction.pickFork({ province: mark.province, trail: mark.trail });
    worlds.drawWorlds(0, LOD());
    expect(bracketsAt(frame.calls, at(mark.at), 10)).toBe(true);
    const first = marks.find((m) => m.province === mark.province)!;
    expect(bracketsAt(frame.calls, at(first.at), 10)).toBe(false);
    // Искусства нет вовсе — нет и крепостей.
    frame.calls.length = 0;
    worlds.drawWorlds(0, LOD({ art: 0, detail: 0 }));
    expect(frame.named('ellipse')).toEqual([]);
    expect(frame.named('translate')).toEqual([]);
  });
});

describe('REFM-235 — стык миров с main.ts', () => {
  const MAIN = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
  const SRC = readFileSync(new URL('./mapWorlds.ts', import.meta.url), 'utf8');
  const init = /initMapWorlds\(\{([\s\S]*?)\n\}\);/.exec(MAIN)?.[1] ?? '';

  it('хуки — мир, место, узлы, кадр, часы и вид голограммы, тип сектора', () => {
    for (const hook of [
      'world: () => s,',
      'me: () => ME,',
      'nodes: () => MAP,',
      'ctx: () => cx,',
      'clock: () => hologramTime,',
      'holographic: holographicMapOn,',
      'sectorType: sectorTypeOf,',
    ])
      expect(init, hook).toContain(hook);
  });

  it('миры живут только в модуле; кадр зовёт засветку и миры между дальномером радара и орбитами флотов', () => {
    expect(MAIN).not.toMatch(/\bfunction (poly|drawFogMarker|drawRegionLabels)\(/);
    expect(MAIN).not.toMatch(/\bconst (drawStationArt|fortressUnits)\b/);
    expect(MAIN).not.toMatch(/sweepPaint|sweepShows/);
    const range = MAIN.indexOf('drawRadarRange(now);');
    const glow = MAIN.indexOf('drawSweepAfterglow(lod);');
    const worlds = MAIN.indexOf('drawWorlds(now, lod);');
    const orbits = MAIN.indexOf('drawOrbitRings(now, detail);');
    expect(range).toBeGreaterThan(-1);
    expect(glow).toBeGreaterThan(range);
    expect(worlds).toBeGreaterThan(glow);
    expect(orbits).toBeGreaterThan(worlds);
  });

  it('модуль не тянет `main.ts`', () => {
    expect(SRC).not.toMatch(/from '\.\/main'/);
  });
});

describe('REFM-235 — засветка развёртки', () => {
  // Развёртку крутит радар (`mapRadar.ts`): здесь её заменяет ручка теста — идёт ли луч и
  // насколько он сейчас светит в точке узла.
  const sweep = { on: true, glow: 0.5 };
  beforeEach(() => {
    sweep.on = true;
    sweep.glow = 0.5;
    vi.doMock('./mapRadar', async (orig) => ({
      ...(await orig<object>()),
      get sweepOn() {
        return sweep.on;
      },
      sweepGlow: () => sweep.glow,
    }));
  });
  afterEach(() => {
    vi.doUnmock('./mapRadar');
  });

  it('луч зажигает опознанный мир цветом владельца, помнимый — нейтрально, невиданный — никак', async () => {
    const { worlds, env, fog, palette, frame, home, next, node, at, patchPlanet } = await boot();
    const dark = env.nodes.filter((n) => !fog.known(n.id) && n.sector === 'planet');
    const remembered = dark[0]!;
    const unseen = dark[1]!;
    // И опознанный сосед, и помнимый мир — чужие: цвет владельца выдаёт только опознанный.
    patchPlanet(next.id, { owner: 'p2' });
    patchPlanet(remembered.id, { owner: 'p2' });
    fog.rememberScan([remembered.id]);
    worlds.drawSweepAfterglow(LOD());
    /** Спрайт свечения цвета `col` — тот же кэш, что у карты. */
    const sprite = (col: string) => {
      palette.blitGlow(col, 0, 0, 24, 1);
      return frame.named('drawImage').at(-1)!.args[0];
    };
    const own = glowAt(frame.calls, at(node(home.id)), 24)!;
    const foe = glowAt(frame.calls, at(node(next.id)), 24)!;
    const memory = glowAt(frame.calls, at(node(remembered.id)), 24)!;
    expect([own.alpha, own.comp]).toEqual([0.42 * 0.5, 'lighter']);
    expect(glowAt(frame.calls, at(node(unseen.id)), 24)).toBeUndefined();
    expect(own.args[0]).toBe(sprite(palette.ownerColor('p1')));
    expect(foe.args[0]).toBe(sprite(palette.ownerColor('p2')));
    expect(memory.args[0]).toBe(sprite('#6f8a93'));
    expect(palette.ownerColor('p2')).not.toBe('#6f8a93');
  });

  it('без развёртки, на схеме, без света в точке и за экраном — засветки нет', async () => {
    const { worlds, camera, frame } = await boot();
    const glows = () => frame.named('drawImage').length;
    sweep.on = false;
    worlds.drawSweepAfterglow(LOD());
    expect(glows()).toBe(0);
    sweep.on = true;
    worlds.drawSweepAfterglow(LOD({ art: 0 }));
    expect(glows()).toBe(0);
    sweep.glow = 0.02; // слабее порога засветки
    worlds.drawSweepAfterglow(LOD());
    expect(glows()).toBe(0);
    sweep.glow = 0.5;
    camera.setView({ scale: 1, x: 100_000, y: 100_000 });
    worlds.drawSweepAfterglow(LOD());
    expect(glows()).toBe(0);
    camera.setView({ scale: 1, x: 0, y: 0 });
    worlds.drawSweepAfterglow(LOD());
    expect(glows()).toBeGreaterThan(0);
  });
});

describe('Мёртвый мир — пояс обломков', () => {
  it('двигает весь пояс перед плитами и за ними и оставляет разлёт без кольца', async () => {
    await boot();
    const { paintDeadWorld } = await import('./deadWorldArt');
    function draw(time: number, red = false) {
      const frame = fakeCanvas();
      paintDeadWorld(frame.ctx, { x: 0, y: 0 }, 1, red, undefined, time, undefined, { k: 1, tx: 0, ty: 0 }, 0);
      const at = frame.calls.findIndex(c => c.name === 'drawImage' && c.args[1] === -54);
      expect(at).toBeGreaterThan(0);
      const chips = (calls: Call[]) => calls.filter(c => c.name === 'fillRect' || c.name === 'drawImage').map(c => c.args);
      return [chips(frame.calls.slice(0, at)), chips(frame.calls.slice(at + 1))];
    }
    const start = draw(1);
    expect(start.flat()).toHaveLength(99);
    for (const half of start) expect(half.length).toBeGreaterThan(40);
    expect(draw(1)).toEqual(start);
    const later = draw(6);
    expect(later.flat()).toHaveLength(99);
    expect(later[0]).not.toEqual(start[0]);
    expect(later[1]).not.toEqual(start[1]);
    expect(draw(6, true)).toEqual([[], []]);
    expect(draw(0)).toEqual([[], []]); // на остановленных часах обе половины уже в спрайте
  });

  it('следует часам карты, остаётся статичным при отключении движения и в памяти разведки', async () => {
    const { env, worlds, frame, next, asSector, patchPlanet, prefs, fog } = await boot();
    const art = await import('./deadWorldArt');
    const paint = vi.spyOn(art, 'paintDeadWorld');
    const dark = env.nodes.find(n => !fog.known(n.id) && n.sector === 'planet')!;
    try {
      for (const id of [next.id, dark.id]) {
        asSector(id, 'dead_world');
        patchPlanet(id, { kind: 'dead_world', owner: null, buildings: [], garrison: [] });
      }
      fog.rememberScan([dark.id]);
      for (const motion of [true, false]) {
        paint.mockClear();
        frame.calls.length = 0;
        prefs.setMotion(motion);
        env.clock = 6700;
        worlds.drawWorlds(9100, LOD());
        const times = paint.mock.calls.map(args => args[5]);
        expect(times).toContain(0);
        expect(times.includes(6.7)).toBe(motion);
      }
    } finally {
      paint.mockRestore();
    }
  });

  it('на крупном зуме сохраняет и камни, и пыль рядом с миром, с отсечением по границе', async () => {
    await boot();
    const { paintDeadWorld } = await import('./deadWorldArt');
    const frame = fakeCanvas();
    paintDeadWorld(frame.ctx, { x: 12, y: 8 }, 1.4, false, undefined, 2,
      [[-500, -500], [500, -500], [500, 500], [-500, 500]], { k: 2, tx: 12, ty: 8 }, 0);
    const clip = frame.calls.findIndex(c => c.name === 'clip');
    expect(clip).toBeGreaterThan(0);
    expect(frame.named('lineTo')[0]!.args).toEqual([-1000, -1000]);
    const cloud = frame.calls.slice(clip + 1, frame.calls.findIndex(c => c.name === 'rotate' && c.args[0] === -0.43));
    expect(cloud.filter(c => c.name === 'fillRect').length).toBeGreaterThan(90);
    const rocks = cloud.filter(c => c.name === 'translate');
    expect(rocks.length).toBeGreaterThan(30);
    expect(rocks.every(c => Math.hypot(Number(c.args[0]), Number(c.args[1])) <= 1.4 * 93)).toBe(true);
    expect(frame.props.globalAlpha).toBe(1);
  });
});
