/**
 * Вспышки и залпы карты (REFM-234) — прямой тест владельца на живом мире прототипа.
 *
 * Жизнь, затухание и радиусы — `flashFx.ts`, вид залпа по тиру — `flakTiers.ts`, у них свои
 * тесты. Здесь — то, что собирается только вместе: дверь ставит вспышку в очередь, кадр
 * рисует её в той точке экрана, где стоит её мир, своим цветом и размером на своём отрезке
 * жизни, а погасшую снимает. Холст поддельный и записывает вызовы вместе с цветом и шириной
 * линии в момент вызова; мир, камера и палитра — настоящие. Часы `performance.now` и клетку
 * провинции из выпечки слоя карты подставляет тест. Каждый тест — свежая загрузка модулей.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

import type { GameState } from '../../packages/shared-core/src/index';
import { rgba } from '../../packages/client/src/holoDraw';
import { toBake } from '../../decisions/mapLayerView';
import { LANDING_FLASH_MS, landingBurst } from '../../decisions/troopTransferEffects';
import { AA_SHOTS_MAX } from './fireEffects';
import { FLAK_LIFE_MS, INTERCEPT_ARRIVAL, flakBurstRadius, flakDashOffset, flakLook, type FlakTier } from './flakTiers';
import { fadeOf, growRadius, noticeRing, waveRadius } from './flashFx';

interface Call {
  name: string;
  args: unknown[];
  stroke: unknown;
  fill: unknown;
  width: unknown;
}

/** Холст, чей контекст записывает каждый вызов с цветом и шириной линии в момент вызова. */
function fakeCanvas() {
  const calls: Call[] = [];
  const props: Record<string, unknown> = { globalAlpha: 1, lineWidth: 1, strokeStyle: '#000', fillStyle: '#000' };
  const ctx = new Proxy(props, {
    get(target, name) {
      if (typeof name !== 'string') return undefined;
      if (name in target) return target[name];
      return (...args: unknown[]) => {
        calls.push({ name, args, stroke: target.strokeStyle, fill: target.fillStyle, width: target.lineWidth });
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
  await import('./mapCamera');
  await import('./game');
  vi.unstubAllGlobals();
}, 60_000);
beforeEach(() => {
  vi.resetModules();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type XY = { x: number; y: number };

/** Клетка провинции в координатах выпечки: квадрат со стороной 100 у центра мира. */
const square = (c: XY): Array<[number, number]> => [
  [c.x - 50, c.y - 50],
  [c.x + 50, c.y - 50],
  [c.x + 50, c.y + 50],
  [c.x - 50, c.y + 50],
];

async function boot() {
  vi.stubGlobal('__PLAYER_BUILD__', false);
  const game = await import('./game');
  const world: GameState = game.newGame({
    seats: [
      { id: 'p1', name: 'A', faction: 'azure', start: game.START_CANDIDATES[0]!, ai: false },
      { id: 'p2', name: 'B', faction: 'crimson', start: game.START_CANDIDATES[1]!, ai: false },
    ],
  });
  const env = { world, now: 10_000, polys: {} as Record<string, Array<[number, number]>> };
  vi.spyOn(performance, 'now').mockImplementation(() => env.now);
  // Сдвиг и масштаб выпечки берутся у слоя карты: здесь — нарочно не единичные.
  const view = { k: 2, tx: 30, ty: -40 };
  vi.doMock('./mapLayer', () => ({
    mapView: view,
    provincePolygon: (id: string) => env.polys[id],
  }));
  const frame = fakeCanvas();
  const nodes = (await import('./mapCatalog')).mapNodesFromState(world);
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
  const palette = await import('./mapPalette');
  vi.spyOn(palette, 'blitGlow').mockImplementation(() => {});
  palette.initMapPalette({ world: () => env.world, me: () => 'p1', ctx: () => frame.ctx, dpr: () => 1 } as never);
  const fx = await import('./mapEffects');
  const sound = vi.fn();
  fx.initMapEffects({ sound, world: () => env.world, ctx: () => frame.ctx });
  const home = Object.values(world.planets).find((p) => p.owner === 'p1')!;
  const next = world.planets[home.links![0]!]!;
  /** Экранная точка мира. */
  const at = (p: XY) => camera.world(p);
  return { sound, fx, camera, palette, env, frame, view, home, next, at };
}

/** Есть ли дуга радиуса `r` с центром в `c` (с точностью до 1e-6). */
const arcAt = (calls: Call[], c: XY, r: number) =>
  calls.some(
    (k) =>
      k.name === 'arc' &&
      Math.abs((k.args[0] as number) - c.x) < 1e-6 &&
      Math.abs((k.args[1] as number) - c.y) < 1e-6 &&
      Math.abs((k.args[2] as number) - r) < 1e-6,
  );

const FAR = { x: 1e7, y: 1e7 };

describe('REFM-234 — залпы огня', () => {
  it('озвучивает видимый залп один раз и хлопок только при уничтожении', async () => {
    const { fx, env, home, next, sound } = await boot();
    for (const [tier, destroyed] of [['pointDefense', false], ['missileDefense', false], ['missileDefense', true]] as const) {
      fx.addFlak({ tier, from: home.position, to: next.position, at: env.now, destroyed });
      fx.drawFlak(); fx.drawFlak();
      env.now += FLAK_LIFE_MS * INTERCEPT_ARRIVAL + 1;
      fx.drawFlak(); fx.drawFlak();
      fx.clearFlak();
    }
    fx.addFlak({ tier: 'missileDefense', from: FAR, to: FAR, destroyed: true, at: env.now });
    fx.drawFlak();
    expect(sound.mock.calls.flat()).toEqual(['flakBurst', 'interceptorLaunch', 'interceptorLaunch', 'interceptorHit']);
  });

  it.each([false, true])('ПРО сначала летит и только потом вспыхивает; кольцо при уничтожении=%s', async destroyed => {
    const { fx, env, frame, home, next } = await boot();
    fx.addFlak({ tier: 'missileDefense', from: home.position, to: next.position, at: env.now, destroyed });
    const arrival = INTERCEPT_ARRIVAL * FLAK_LIFE_MS;
    env.now += arrival * 0.75;
    fx.drawFlak();
    // Four lock arcs and a curved trail before contact, no detonation.
    expect(frame.named('arc').filter(c => c.args[2] === 13)).toHaveLength(4);
    expect(frame.named('lineTo').length).toBeGreaterThan(10);
    frame.calls.length = 0;
    env.now += arrival * 0.25 + 30;
    fx.drawFlak();
    expect(frame.named('arc').filter(c => (c.args[2] as number) > 5)).toHaveLength(destroyed ? 1 : 0);
  });

  it('ПВО чередует две точки выстрела, ПКО заряжается и выпускает два кольца', async () => {
    const { fx, env, frame, home, next } = await boot();
    const shot = { from: home.position, to: next.position, at: env.now };
    fx.addFlak({ ...shot, tier: 'pointDefense' });
    env.now += 120;
    fx.drawFlak();
    const heads = frame.named('stroke').filter(c => c.stroke === '#ecfff7' && c.width === 1.42);
    expect(heads).toHaveLength(3);
    fx.clearFlak();
    frame.calls.length = 0;
    fx.addFlak({ ...shot, tier: 'orbital', at: env.now });
    env.now += 105;
    fx.drawFlak();
    expect(frame.named('arc').some(c => c.args[2] === 15)).toBe(true);
    expect(frame.named('ellipse')).toHaveLength(0);
    frame.calls.length = 0;
    env.now += 270;
    fx.drawFlak();
    expect(frame.named('ellipse')).toHaveLength(3);
  });

  it('ПКО следует за значком на орбите, но не за скрытым или ушедшим флотом', async () => {
    const { fx, env, frame, home, next, at } = await boot();
    const f = Object.values(env.world.fleets)[0]!;
    f.location = home.id;
    f.movement = null;
    const visible = vi.spyOn(await import('./mapFog'), 'fleetSeen').mockReturnValue(true);
    const anchor = vi.spyOn(await import('./fleetGeometry'), 'fleetAnchor');
    const center = at(home.position);
    fx.addFlak({ from: home.position, to: home.position, targetFleetId: f.id, tier: 'orbital', at: env.now, hit: 'shield' });
    env.now += 480;
    for (const dy of [21, 33]) {
      anchor.mockReturnValue({ x: center.x, y: center.y + dy, ang: 0 });
      frame.calls.length = 0;
      fx.drawFlak();
      expect(frame.named('arc').find(c => c.stroke === '#6ac9ff')?.args.slice(0, 2)).toEqual([center.x, center.y + dy]);
      env.now += 20;
    }
    anchor.mockClear();
    visible.mockReturnValue(false);
    fx.drawFlak();
    visible.mockReturnValue(true);
    f.location = next.id;
    fx.drawFlak();
    expect(anchor).not.toHaveBeenCalled();
  });

  it('при отключённом движении остаётся только короткая отметка залпа', async () => {
    const { fx, env, frame, home, next } = await boot();
    (await import('./graphicsPrefs')).setMotion(false);
    fx.addFlak({ from: home.position, to: next.position, at: env.now, tier: 'orbital' });
    env.now += 105;
    fx.drawFlak();
    expect(frame.named('ellipse')).toHaveLength(0);
    expect(frame.named('arc')).toHaveLength(1);
    expect(frame.named('lineTo')).toHaveLength(0);
  });

  it('залп: трасса от источника к цели видом своего тира и вспышка у цели; погасший уходит из очереди', async () => {
    const { fx, env, frame, home, next, at } = await boot();
    for (const tier of ['close', 'intercept', 'strike'] as FlakTier[]) {
      frame.calls.length = 0;
      fx.addFlak({ from: { ...home.position }, to: { ...next.position }, at: env.now, tier });
      env.now += FLAK_LIFE_MS / 2; // середина жизни
      fx.drawFlak();
      const look = flakLook(tier);
      const fade = fadeOf(0.5);
      expect(frame.named('moveTo')[0]!.args).toEqual([at(home.position).x, at(home.position).y]);
      expect(frame.named('lineTo')[0]!.args).toEqual([at(next.position).x, at(next.position).y]);
      const stroke = frame.named('stroke')[0]!;
      expect([stroke.stroke, stroke.width]).toEqual([rgba(look.color, look.alpha * fade), look.width]);
      expect(frame.named('setLineDash')[0]!.args).toEqual([[...look.dash]]);
      expect(frame.props.lineDashOffset).toBe(flakDashOffset(FLAK_LIFE_MS / 2));
      expect(arcAt(frame.calls, at(next.position), flakBurstRadius(look, 0.5))).toBe(true);
      expect(frame.named('fill')[0]!.fill).toBe(rgba(look.burstColor, 0.8 * fade));
      // Отгорел — снят и больше не рисуется.
      env.now += FLAK_LIFE_MS / 2;
      frame.calls.length = 0;
      fx.drawFlak();
      expect(fx.aaShots).toHaveLength(0);
      expect(frame.named('stroke')).toHaveLength(0);
    }
  });

  it('залп целиком за экраном не рисуется, но живёт до конца; виден хоть один конец — рисуется', async () => {
    const { fx, env, frame, home } = await boot();
    fx.addFlak({ from: FAR, to: FAR, at: env.now, tier: 'orbital' });
    fx.drawFlak();
    expect(frame.named('stroke')).toHaveLength(0);
    expect(fx.aaShots).toHaveLength(1);
    fx.addFlak({ from: FAR, to: { ...home.position }, at: env.now, tier: 'close' });
    fx.drawFlak();
    expect(frame.named('stroke')).toHaveLength(1);
  });

  it('очередь залпов ограничена — старые уходят первыми; смена партии её очищает', async () => {
    const { fx, home } = await boot();
    for (let i = 0; i < AA_SHOTS_MAX + 3; i++) fx.addFlak({ from: home.position, to: home.position, at: i, tier: 'close' });
    expect(fx.aaShots).toHaveLength(AA_SHOTS_MAX);
    expect(fx.aaShots[0]!.at).toBe(3);
    fx.clearFlak();
    expect(fx.aaShots).toHaveLength(0);
  });
});

describe('REFM-234 — вспышки на карте', () => {
  it('захват: клетка заливается цветом нового хозяина, волна идёт из центра мира в выпечке и гаснет', async () => {
    const { fx, env, frame, view, palette, next, at } = await boot();
    const c = toBake(view, at(next.position).x, at(next.position).y);
    env.polys[next.id] = square(c);
    fx.flashProvince(next.id, 'p2');
    env.now += 750; // середина жизни волны (1,5 с)
    fx.drawCaptureFlashes(env.now);
    const col = palette.ownerColor('p2');
    const fade = fadeOf(0.5);
    expect(frame.named('fill')[0]!.fill).toBe(rgba(col, 0.3 * fade));
    expect(frame.named('clip')).toHaveLength(1);
    expect(arcAt(frame.calls, c, waveRadius(0.5, Math.hypot(50, 50), 1.25))).toBe(true);
    expect(frame.named('stroke').map((k) => k.stroke)).toEqual([rgba(col, 0.85 * fade), rgba(col, 0.9 * fade)]);
    // Повторный захват начинает волну заново: та же середина жизни — с нового момента.
    fx.flashProvince(next.id, 'p1');
    env.now += 750;
    frame.calls.length = 0;
    fx.drawCaptureFlashes(env.now);
    expect(frame.named('fill')[0]!.fill).toBe(rgba(palette.ownerColor('p1'), 0.3 * fade));
    // Отгорела — снята.
    env.now += 750;
    frame.calls.length = 0;
    fx.drawCaptureFlashes(env.now);
    expect(fx.captureFlashes.size).toBe(0);
    expect(frame.calls).toHaveLength(0);
  });

  it('захват без клетки в выпечке не рисуется и не теряется', async () => {
    const { fx, env, frame, next } = await boot();
    fx.flashProvince(next.id, 'p2');
    fx.drawCaptureFlashes(env.now);
    expect(frame.calls).toHaveLength(0);
    expect(fx.captureFlashes.has(next.id)).toBe(true);
  });

  it('мины: кольцо у узла или у точки на дороге, растёт и гаснет; за экраном — не рисуется', async () => {
    const { fx, env, frame, home, next, at } = await boot();
    fx.flashMines(next.id, undefined);
    const road = { x: (home.position.x + next.position.x) / 2, y: (home.position.y + next.position.y) / 2 };
    fx.flashMines(home.id, road);
    fx.flashMines('nowhere', FAR);
    env.now += 600; // середина жизни (1,2 с)
    fx.drawMineFlashes(env.now);
    const r = waveRadius(0.5, 60, 1);
    expect(arcAt(frame.calls, at(next.position), r)).toBe(true);
    expect(arcAt(frame.calls, at(road), r)).toBe(true);
    expect(frame.named('arc')).toHaveLength(2);
    expect(frame.named('stroke').every((k) => k.stroke === `rgba(255,179,71,${0.9 * fadeOf(0.5)})` && k.width === 3)).toBe(true);
    env.now += 600;
    fx.drawMineFlashes(env.now);
    expect(fx.mineFlashes.size).toBe(0);
  });

  it('переход по ссылке плана: пунктирное кольцо над миром сжимается к нему и гаснет', async () => {
    const { fx, env, frame, palette, next, at } = await boot();
    fx.drawGoFlash(env.now);
    expect(frame.calls).toHaveLength(0);
    fx.flashGo(next.id);
    env.now += 400; // четверть жизни (1,6 с)
    fx.drawGoFlash(env.now);
    const k = fadeOf(0.25);
    expect(arcAt(frame.calls, at(next.position), growRadius(14, 10, 1 - k))).toBe(true);
    expect(frame.named('setLineDash')[0]!.args).toEqual([[4, 4]]);
    expect(frame.named('stroke')[0]!.stroke).toBe(rgba(palette.LOCK, 0.25 + 0.55 * k));
    env.now += 1200;
    fx.drawGoFlash(env.now);
    expect(fx.goFlash).toBeNull();
  });

  it('малая вспышка: точка копируется, кольцо растёт и гаснет за 200 мс; пустая точка не ставится; очередь — 16', async () => {
    const { fx, env, frame, palette, home, at } = await boot();
    fx.noticeFlash(null);
    fx.noticeFlash(undefined);
    expect(fx.noticeFlashes).toHaveLength(0);
    const p = { ...home.position };
    fx.noticeFlash(p);
    p.x += 500; // источник двигается — вспышка стоит, где встала
    env.now += 100;
    fx.drawNoticeFlashes(env.now);
    const ring = noticeRing(0.5, true, 12, 10);
    expect(arcAt(frame.calls, at(home.position), ring.r)).toBe(true);
    expect(frame.named('stroke')[0]!.stroke).toBe(rgba(palette.LOCK, 0.9 * ring.alpha));
    env.now += 100;
    fx.drawNoticeFlashes(env.now);
    expect(fx.noticeFlashes).toHaveLength(0);
    // За экраном — не рисуется.
    frame.calls.length = 0;
    fx.noticeFlash(FAR);
    fx.drawNoticeFlashes(env.now);
    expect(frame.calls).toHaveLength(0);
    fx.noticeFlashes.length = 0;
    for (let i = 0; i < 20; i++) fx.noticeFlash({ x: i, y: 0 });
    expect(fx.noticeFlashes).toHaveLength(16);
    expect(fx.noticeFlashes[0]!.at.x).toBe(4);
  });

  it('высадка: поверхность мира вспыхивает цветом штурма, кольцо уходит наружу и гаснет за 600 мс', async () => {
    const { fx, env, frame, palette, home, at } = await boot();
    fx.flashLanding(null);
    expect(fx.noticeFlashes).toHaveLength(0);
    fx.flashLanding(home.position);
    env.now += LANDING_FLASH_MS / 2; // малая вспышка за это время уже погасла бы
    fx.drawNoticeFlashes(env.now);
    const burst = landingBurst(0.5, true);
    const c = at(home.position);
    expect(arcAt(frame.calls, c, burst.glow)).toBe(true);
    expect(arcAt(frame.calls, c, burst.ring)).toBe(true);
    expect(frame.named('fill')[0]!.fill).toBe(rgba(palette.ASSAULT_TONE, 0.3 * burst.alpha));
    expect(frame.named('stroke')[0]!.stroke).toBe(rgba(palette.ASSAULT_TONE, 0.9 * burst.alpha));
    // Без движения кольцо стоит на середине разлёта и только гаснет.
    const prefs = await import('./graphicsPrefs');
    prefs.setMotion(false);
    frame.calls.length = 0;
    fx.drawNoticeFlashes(env.now);
    expect(arcAt(frame.calls, c, landingBurst(0.5, false).ring)).toBe(true);
    prefs.setMotion(true);
    env.now += LANDING_FLASH_MS / 2;
    fx.drawNoticeFlashes(env.now);
    expect(fx.noticeFlashes).toHaveLength(0);
  });
});

describe('REFM-234 — стык вспышек с main.ts', () => {
  const MAIN = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
  // Установка партии — у жизненного цикла матча (`matchLifecycle.ts`, REFM-219).
  const LIFE = readFileSync(new URL('./matchLifecycle.ts', import.meta.url), 'utf8');
  const SRC = readFileSync(new URL('./mapEffects.ts', import.meta.url), 'utf8');
  // События партии разбирает лента (`eventFeed.ts`, REFM-230): залпы, захваты и мины она
  // ставит теми же дверями.
  const FEED = readFileSync(new URL('./eventFeed.ts', import.meta.url), 'utf8');
  const init = /initMapEffects\(\{([\s\S]*?)\n\}\);/.exec(MAIN)?.[1] ?? '';

  it('хуки — мир и кадр', () => {
    for (const hook of ['world: () => s,', 'ctx: () => cx,']) expect(init, hook).toContain(hook);
  });

  it('очереди вспышек живут только в модуле: события и смена партии пишут их дверями', () => {
    expect(MAIN).not.toMatch(/\b(aaShots|captureFlashes|mineFlashes|goFlash|noticeFlashes)\b/);
    expect(MAIN).not.toMatch(/\bfunction (drawFlak|drawCaptureFlashes|drawMineFlashes|drawGoFlash|drawNoticeFlashes|noticeFlash)\(/);
    expect(FEED).not.toMatch(/\b(aaShots|captureFlashes|mineFlashes|goFlash|noticeFlashes)\b/);
    // Источники визуальных залпов: ПКО, перехват, корабельное ПВО, удар шаттлов и ПРО.
    expect(FEED.match(/\baddFlak\(\{/g)).toHaveLength(5);
    // Захват — событие и предпросмотр волны в инструментах разработчика.
    expect(FEED.match(/\bflashProvince\(/g)).toHaveLength(1);
    expect(MAIN.match(/\bflashProvince\(/g)).toHaveLength(1);
    expect(FEED).toContain('flashMines(at, p.position as { x: number; y: number } | undefined);');
    expect(FEED).toContain('if (p.owner === ME) flashLanding(s.planets[p.planetId as string]?.position);');
    const install = /export function installMatch\([^)]*\): void \{([\s\S]*?)\n\}/.exec(LIFE)?.[1];
    expect(install).toContain('clearFlak();');
    expect(MAIN).toContain('ring: flashGo,');
  });

  it('кадр зовёт рисовалки модуля', () => {
    // Волна захвата ложится на поверхность карты в пространстве выпечки (`mapSurface.ts`, REFM-235).
    const surface = readFileSync(new URL('./mapSurface.ts', import.meta.url), 'utf8');
    expect(surface).toContain('drawCaptureFlashes(now);');
    for (const call of [
      'drawGoFlash(now);',
      'drawNoticeFlashes(now);',
      'drawFlak();',
      'drawMineFlashes(now);',
    ])
      expect(MAIN, call).toContain(call);
  });

  it('модуль не тянет `main.ts`, робот телефона считает вспышки у модуля', () => {
    expect(SRC).not.toMatch(/from '\.\/main'/);
  });
});
