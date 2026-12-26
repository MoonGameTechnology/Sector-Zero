import { afterEach, expect, it, vi } from 'vitest';
import { SPHERE_PERIOD_MS, sphereFrame } from '../../packages/client/src/holoSphere';
import { irradiatedRelief } from './irradiatedArt';
import { relicPulse, relicRelief } from './relicWorldArt';
import { fortressArmour } from './fortressWorldArt';
import { crystallineRelief } from './crystallineArt';
import { oceanicSky } from './oceanicArt';
import { planetNoise, WIDTH } from './planetTexture';
import { lavaPulse, volcanicRelief } from './volcanicArt';
import { drawPlanetSurface, planetFrame, surfaceFor, type Surface } from './planetSurface';

afterEach(() => vi.unstubAllGlobals());

it('surfaces repeat only after all eight meridian cycles', () => {
  const turn = SPHERE_PERIOD_MS;
  expect(sphereFrame(turn / 8)).toBe(sphereFrame(0));
  expect(planetFrame(turn / 8)).not.toBe(planetFrame(0));
  for (const t of [-400, 0, 9600, 22000]) {
    expect(planetFrame(t)).toBe(planetFrame(t + turn));
  }
});

it('caches a stationary globe, changes owner tint and recycles its surfaces', () => {
  const uploads: Uint8ClampedArray[] = [];
  const createElement = vi.fn(() => {
    const canvas = {
      getContext: () => ({
        canvas,
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(4 * w * h) }),
        putImageData: (img: ImageData) => uploads.push(img.data.slice()),
      }),
    };
    return canvas;
  });
  vi.stubGlobal('document', { createElement });
  const ctx = { globalAlpha: 0.4, drawImage: vi.fn() };
  const paint = (ms: number, color = '#3ad17a', type: Surface = 'terran') =>
    drawPlanetSurface(
      ctx as unknown as CanvasRenderingContext2D,
      color,
      48,
      62,
      20,
      ms,
      0.65,
      type,
    );
  expect(paint(0)).toBe(true);
  expect(ctx.globalAlpha).toBe(0.4);
  expect(ctx.drawImage.mock.calls[0]!.slice(5)).toEqual([28, 42, 40, 40]);
  paint(0);
  paint(SPHERE_PERIOD_MS);
  expect(uploads).toHaveLength(1);
  expect(uploads[0]![3]).toBe(0);
  paint(0, '#ff4444');
  const green = uploads[0]!,
    red = uploads[1]!;
  expect(green.some((v, i) => i % 4 === 1 && v > red[i]!)).toBe(true);
  expect(green.some((v, i) => i % 4 === 0 && v < red[i]!)).toBe(true);
  expect(green.every((v, i) => i % 4 !== 3 || v === red[i])).toBe(true);
  paint(SPHERE_PERIOD_MS / 8);
  expect(green.some((v, i) => v !== uploads[2]![i])).toBe(true);
  paint(0, '#3ad17a', 'barren');
  paint(SPHERE_PERIOD_MS, '#3ad17a', 'barren');
  expect(uploads).toHaveLength(4);
  const cratered = uploads[3]!;
  expect(cratered.every((v, i) => i % 4 !== 3 || green[i] === v)).toBe(true);
  expect(cratered.some((v, i) => v !== green[i])).toBe(true);
  paint(SPHERE_PERIOD_MS / 8, '#3ad17a', 'barren');
  expect(cratered.some((v, i) => v !== uploads[4]![i])).toBe(true);
  paint(0, '#ff4444', 'barren');
  expect(cratered.some((v, i) => i % 4 === 0 && v < uploads[5]![i]!)).toBe(true);
  paint(0, '#3ad17a', 'oceanic');
  paint(SPHERE_PERIOD_MS, '#3ad17a', 'oceanic');
  expect(uploads).toHaveLength(7);
  const ocean = uploads[6]!;
  expect(ocean.some((v, i) => v !== green[i])).toBe(true);
  expect(ocean.some((v, i) => v !== cratered[i])).toBe(true);
  expect(ocean.every((v, i) => i % 4 !== 3 || green[i] === v)).toBe(true);
  paint(0, '#3ad17a', 'volcanic');
  paint(SPHERE_PERIOD_MS, '#3ad17a', 'volcanic');
  expect(uploads).toHaveLength(8);
  const volcanic = uploads[7]!;
  expect(volcanic.some((v, i) => i % 4 === 0 && v > 200 && v > volcanic[i + 1]! + 50)).toBe(true);
  expect(volcanic.every((v, i) => i % 4 !== 3 || green[i] === v)).toBe(true);
  paint(0, '#3ad17a', 'crystalline');
  paint(SPHERE_PERIOD_MS, '#3ad17a', 'crystalline');
  expect(uploads).toHaveLength(9);
  const crystalline = uploads[8]!;
  expect(crystalline.every((v, i) => i % 4 !== 3 || green[i] === v)).toBe(true);
  expect(crystalline.some((v, i) => i % 4 === 2 && v > 180 && v > crystalline[i - 2]! + 75)).toBe(
    true,
  );
  paint(SPHERE_PERIOD_MS / 4, '#3ad17a', 'crystalline');
  expect(crystalline.some((v, i) => i % 4 === 2 && Math.abs(v - uploads[9]![i]!) > 65)).toBe(true);
  paint(0, '#3ad17a', 'fortress_world');
  paint(SPHERE_PERIOD_MS, '#3ad17a', 'fortress_world');
  expect(uploads).toHaveLength(11);
  const armour = uploads[10]!;
  expect(armour.every((v, i) => i % 4 !== 3 || green[i] === v)).toBe(true);
  expect(armour.some((v, i) => i % 4 === 0 && v > 150 && v > armour[i + 2]! + 80)).toBe(true);
  paint(SPHERE_PERIOD_MS / 4, '#3ad17a', 'fortress_world');
  expect(armour.some((v, i) => i % 4 === 0 && Math.abs(v - uploads[11]![i]!) > 80)).toBe(true);
  paint(0, '#3ad17a', 'relic_world');
  paint(SPHERE_PERIOD_MS, '#3ad17a', 'relic_world');
  expect(uploads).toHaveLength(13);
  const relic = uploads[12]!;
  expect(relic.every((v, i) => i % 4 !== 3 || green[i] === v)).toBe(true);
  expect(relic.some((v, i) => i % 4 === 2 && v > 220 && v > relic[i - 2]! + 100)).toBe(true);
  paint(SPHERE_PERIOD_MS / 4, '#3ad17a', 'relic_world');
  expect(relic.some((v, i) => i % 4 === 2 && Math.abs(v - uploads[13]![i]!) > 100)).toBe(true);
  paint(0, '#3ad17a', 'irradiated');
  paint(SPHERE_PERIOD_MS, '#3ad17a', 'irradiated');
  expect(uploads).toHaveLength(15);
  const irradiated = uploads[14]!;
  expect(irradiated.every((v, i) => i % 4 !== 3 || green[i] === v)).toBe(true);
  expect(
    irradiated.some(
      (v, i) => i % 4 === 0 && v > 150 && v > irradiated[i + 2]! + 70 && irradiated[i + 1]! >= v,
    ),
  ).toBe(true);
  paint(SPHERE_PERIOD_MS / 4, '#3ad17a', 'irradiated');
  expect(irradiated.some((v, i) => i % 4 === 0 && Math.abs(v - uploads[15]![i]!) > 90)).toBe(true);
  for (let t = 0; t < SPHERE_PERIOD_MS; t += 96) paint(t);
  expect(createElement.mock.calls.length).toBeLessThanOrEqual(64);
});

it('turns the clouds even in surface coordinates and restores them on rewind', () => {
  const sky = oceanicSky(planetNoise());
  const still = sky(0).slice();
  const next = sky(WIDTH / 4);
  expect(next.every(Number.isFinite)).toBe(true);
  expect(next.some((v, i) => Math.abs(v - still[i]!) > 0.3)).toBe(true);
  expect(sky(0).every((v, i) => v === still[i])).toBe(true);
});

it('keeps the plates fixed while heat pulses locally over the rotation', () => {
  const { heat, halo, rock, phase } = volcanicRelief(planetNoise());
  for (const band of [heat, halo, rock]) expect(band.every((v) => v >= 0 && v <= 1)).toBe(true);
  const core = heat.findIndex((v) => v > 0.9);
  expect(core).toBeGreaterThanOrEqual(0);
  expect(heat.some((v) => v < 0.001)).toBe(true);
  const start = phase[core]!;
  expect(lavaPulse(start, 0)).toEqual(lavaPulse(start, WIDTH));
  expect(lavaPulse(start, 0)).not.toEqual(lavaPulse(start, WIDTH / 8));
});

it('assigns gas giants independently of camera, draw order or player and preserves them on reload', () => {
  const nodes = Array.from({ length: 300 }, (_, i) => ({ id: 'node-' + i, x: i * 33.1, y: i * 7 }));
  const pick = (n: (typeof nodes)[number]) => surfaceFor('gas_giant', 'ffa20', n);
  const variants = nodes.map(pick);
  expect([...new Set(variants)].sort()).toEqual(['gasBands', 'gasRings', 'gasVortex']);
  expect(
    [...nodes]
      .reverse()
      .map((n) => pick({ ...n }))
      .reverse(),
  ).toEqual(variants);
  expect(nodes.some((n, i) => pick({ ...n, x: n.x + 32 }) !== variants[i])).toBe(true);
  expect(nodes.some((n, i) => surfaceFor('gas_giant', 'ffa50', n) !== variants[i])).toBe(true);
  expect(surfaceFor(undefined, 'ffa20', nodes[0]!)).toBeUndefined();
});

it('caches the three giant atmospheres separately and draws the rings around the globe only', async () => {
  vi.resetModules();
  const { drawPlanetSurface: drawFresh } = await import('./planetSurface');
  const images: Uint8ClampedArray[] = [];
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(4 * w * h) }),
        putImageData: (image: ImageData) => images.push(image.data.slice()),
      }),
    }),
  });
  const order: string[] = [];
  const stack: number[] = [];
  const noop = () => {};
  const ctx = {
    globalAlpha: 0.75,
    save: () => stack.push(ctx.globalAlpha),
    restore: () => {
      ctx.globalAlpha = stack.pop()!;
    },
    translate: noop,
    rotate: noop,
    beginPath: noop,
    arc: noop,
    clip: noop,
    ellipse: noop,
    moveTo: noop,
    scale: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
    fill: () => order.push('ring'),
    stroke: () => expect(ctx.globalAlpha).toBeLessThanOrEqual(0.375),
    drawImage: () => order.push('disc'),
  };
  for (const type of ['gasBands', 'gasVortex', 'gasRings', 'gasRings'] as const) {
    drawFresh(ctx as unknown as CanvasRenderingContext2D, '#31da77', 24, 24, 16, 96, 0.5, type);
    expect(ctx.globalAlpha).toBe(0.75);
  }
  expect(order).toEqual(['disc', 'disc', 'ring', 'disc', 'ring', 'ring', 'disc', 'ring']);
  expect(images).toHaveLength(3);
  for (let i = 0; i < 3; i++)
    expect(images[i]!.some((v, j) => v !== images[(i + 1) % 3]![j])).toBe(true);
});

it('keeps discrete crystal outcrops on both hemispheres independent of other surface generators', () => {
  const noise = planetNoise();
  const { sparkle } = crystallineRelief(noise);
  for (let i = 0; i < 100; i++) noise.rand();
  const next = crystallineRelief(noise);
  expect(sparkle.every((v, i) => v === next.sparkle[i])).toBe(true);
  for (const half of [0, 1]) {
    const facets = sparkle.filter(
      (v, i) => v > 120 && Math.floor((i % WIDTH) / (WIDTH / 2)) === half,
    );
    expect(facets.length).toBeGreaterThan(50);
    expect(facets.length).toBeLessThan(sparkle.length * 0.05);
  }
});

it('keeps fortress lighting in isolated seams and hatches on both hemispheres', () => {
  const { steel, lamps } = fortressArmour(planetNoise());
  expect(steel.some((v) => v > 115)).toBe(true);
  expect(steel.some((v) => v < 25)).toBe(true);
  for (const half of [0, 1]) {
    const on = lamps.filter((v, i) => v > 128 && Math.floor((i % WIDTH) / (WIDTH / 2)) === half);
    expect(on.length).toBeGreaterThan(50);
    expect(on.length).toBeLessThan(lamps.length * 0.03);
  }
  expect(surfaceFor('space_fortress', 'ffa20', { id: 'node', x: 0, y: 0 })).toBeUndefined();
});

it('keeps gate cores inside the bronze rings and repeats their pulse after a full turn', () => {
  const { bronze, energy } = relicRelief(planetNoise());
  const center = Math.round((0.572 * WIDTH) / 2) * WIDTH + Math.round(0.392 * WIDTH);
  expect(energy[center]).toBeGreaterThan(180);
  expect(bronze[center]).toBe(0);
  expect(bronze.slice(center + 10, center + 22).some((v) => v > 90)).toBe(true);
  expect(energy.filter((v) => v > 150).length).toBeLessThan(energy.length * 0.02);
  expect(relicPulse(7)).toEqual(relicPulse(WIDTH + 7));
  expect(relicPulse(7)).not.toEqual(relicPulse(WIDTH / 2 + 7));
});

it('keeps glowing crater rims local to both hemispheres regardless of other generators', () => {
  const noise = planetNoise();
  const { ember, fallout, rock } = irradiatedRelief(noise);
  for (let i = 0; i < 200; i++) noise.rand();
  const next = irradiatedRelief(noise);
  expect(ember.every((v, i) => v === next.ember[i])).toBe(true);
  expect(rock.every((v) => v >= 0 && v <= 1)).toBe(true);
  for (const half of [0, 1]) {
    const visible = (v: number, i: number) =>
      v > 80 && Math.floor((i % WIDTH) / (WIDTH / 2)) === half;
    const rims = ember.filter(visible).length;
    expect(rims).toBeGreaterThan(50);
    expect(rims).toBeLessThan(ember.length * 0.03);
    expect(fallout.filter(visible).length).toBeGreaterThan(rims);
  }
});
