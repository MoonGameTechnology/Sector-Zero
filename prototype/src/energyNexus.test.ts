import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildTerrainEnvironment } from '../../decisions/terrainEnvironment';
import type { MapLod } from '../../packages/client/src/mapLod';
import { drawEnergyFields, energyStyle } from './energyNexus';
import * as art from './energyNexusArt';
import type { MapLayerGeometry } from './mapLayer';
import type { XY } from './regionalPlan';
import { known, memory, surveyed } from './mapFog';
import { motionOn } from './graphicsPrefs';

vi.mock('./mapFog', () => ({
  known: vi.fn(),
  memory: { get: vi.fn() },
  surveyed: vi.fn(),
}));
vi.mock('./graphicsPrefs', () => ({ motionOn: vi.fn(), glowOn: () => true }));
vi.mock('./holographicSurface', () => ({ clipGlassSurface: vi.fn() }));

const node = { id: 'lights_224', x: 0, y: 0 };
const poly: XY[] = [
  [-180, -180],
  [180, -180],
  [180, 180],
  [-180, 180],
];
const nexus = { kind: 'dense_nebula', planetType: 'energy_nexus' };
const world = { mapId: 'ffa-20', planets: { lights_224: nexus } };
const box = { x: -350, y: -350, width: 700, height: 700 };
const scene = buildTerrainEnvironment({
  cells: [{ id: node.id, kind: nexus.kind, poly, known: true }],
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe('Энергетические узлы', () => {
  it('выбор общий для всех наблюдателей, не зависит от владельца и порядка открытия', () => {
    const nodes = Array.from({ length: 60 }, (_, i) => ({
      ...node,
      id: 'n' + i,
      x: 17 * i,
      owner: 'p1',
    }));
    const looks = nodes.map((n) => energyStyle(world.mapId, n));
    expect(new Set(looks)).toEqual(new Set(['plasma', 'magnetic', 'ion']));
    expect(
      nodes
        .map((n) => ({ ...n, owner: 'p2' }))
        .reverse()
        .map((n) => energyStyle(world.mapId, n))
        .reverse(),
    ).toEqual(looks);
    expect(nodes.map((n) => energyStyle('duel-1', n))).not.toEqual(looks);
    expect(nodes.map((n) => energyStyle(world.mapId, { ...n, y: n.y + 25 }))).not.toEqual(looks);
  });

  it('заряд следует по волокнам разрешённого газа, выходя за границы ячейки', () => {
    const field = art.energyStrands(scene, node, poly, box, 'plasma');
    expect(field.length).toBeGreaterThan(0);
    expect(field.some((f) => f.forks.length > 1)).toBe(true);
    const points = scene.tiles.flatMap((t) =>
      t.features
        .filter((f) => f.family === 'nebula')
        .flatMap((f) => f.paths.flatMap((p) => p.points)),
    );
    const real = new Set(points.map((p) => p.join(',')));
    expect(field.every((f) => f.points.every((p) => real.has(p.join(','))))).toBe(true);
    expect(
      field.some((f) => f.points.some(([x, y]) => Math.abs(x) > 180 || Math.abs(y) > 180)),
    ).toBe(true);
    expect(art.energyStrands(scene, node, poly, box, 'ion').map((f) => f.points)).toEqual(
      field.map((f) => f.points),
    );
    expect(art.energyStrands({ ...scene, tiles: [] }, node, poly, box, 'magnetic')).toEqual([]);
  });

  function setup() {
    const paint = vi.fn();
    const make = vi.spyOn(art, 'makeEnergyArt').mockReturnValue(paint);
    const g = {
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      globalAlpha: 1,
    } as unknown as CanvasRenderingContext2D;
    const geo = {
      at: { x: 0, y: 0, a: 1 },
      place: { x: 0, y: 0, scale: 1 },
      seeds: [{ kind: nexus.kind }],
      nodes: [node],
      shape: { cells: [{ idx: 0, poly }] },
      environment: scene,
    } as unknown as MapLayerGeometry;
    const lod = { art: 1, detail: 1 } as MapLod;
    const draw = (s = world) => drawEnergyFields(g, geo, s, box, lod, 4321, false);
    vi.mocked(motionOn).mockReturnValue(true);
    return { geo, make, paint, draw };
  }

  it('скрытые данные, запись без типа и радарная точка без провинции не дают засветки', () => {
    const { draw, make, geo } = setup();
    vi.mocked(known).mockReturnValue(false);
    draw();
    vi.mocked(surveyed).mockReturnValue({ at: 1 });
    draw();
    vi.mocked(surveyed).mockReturnValue({ ...nexus, at: 1 });
    vi.mocked(memory.get).mockReturnValue({ environment: { kind: 'dense_nebula' } } as ReturnType<
      typeof memory.get
    >);
    draw();
    vi.mocked(memory.get).mockReturnValue(undefined);
    drawEnergyFields(
      {} as CanvasRenderingContext2D,
      { ...geo, shape: { ...geo.shape, cells: [] } },
      world,
      box,
      { art: 1 } as MapLod,
      123,
      false,
    );
    expect(make).not.toHaveBeenCalled();
  });

  it('только у опознанного узла есть движение, старая разведка не читает живой тип', () => {
    const { draw, make, paint, geo } = setup();
    const plain = {
      ...world,
      planets: { lights_224: { kind: 'dense_nebula', planetType: 'barren' } },
    };
    vi.mocked(known).mockReturnValue(true);
    draw(plain);
    expect(make).not.toHaveBeenCalled();
    draw();
    expect(paint.mock.calls[0]![1]).toBe(4321);
    vi.mocked(motionOn).mockReturnValue(false);
    draw();
    vi.mocked(motionOn).mockReturnValue(true);
    vi.mocked(known).mockReturnValue(false);
    vi.mocked(surveyed).mockReturnValue({ ...nexus, at: 1 });
    draw(plain);
    vi.mocked(surveyed).mockReturnValue(undefined);
    vi.mocked(memory.get).mockReturnValue({ environment: nexus } as ReturnType<typeof memory.get>);
    draw(plain);
    expect(paint.mock.calls.map((c) => c[1])).toEqual([4321, 0, 0, 0]);
    expect(make).toHaveBeenCalledOnce();
    geo.environment = { ...scene, clipPolygons: [] };
    draw();
    expect(make).toHaveBeenCalledTimes(2);
  });
});
