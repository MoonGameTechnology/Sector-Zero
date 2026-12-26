import { describe, expect, it } from 'vitest';
import { planRegions, segmentDistance, type XY } from './regionalPlan';
import { mineralField } from './regionalDebris';
import type { MapNode } from './map';

function chart(kinds: string[], landmarks: { at: string; labelKey: string }[] = []) {
  const nodes: MapNode[] = kinds.map((kind, i) => ({
    x: i * 200,
    y: 0,
    id: String(i),
    sector: kind,
    links: [],
    owner: null,
  }));
  const cells = nodes.map(({ x }, idx) => ({
    idx,
    poly: [
      [x - 100, -100],
      [x + 100, -100],
      [x + 100, 100],
      [x - 100, 100],
    ] as XY[],
    tags: [-1, idx + 1, -1, idx - 1],
  }));
  return {
    nodes,
    landmarks,
    seeds: nodes.map((n) => ({ ...n, w: 1, kind: n.sector })),
    shape: { cells, boxes: new Float64Array() },
    at: { x: 0, y: 0, a: 1 },
    place: { x: 0, y: 0, scale: 1 },
    routes: [
      [
        { x: -132, y: 40 },
        { x: 160, y: 40 },
      ],
    ],
  };
}

describe('Regional art respects the chart', () => {
  it('ignores undiscovered node kinds and does not bridge an unseen veil cell', () => {
    const geo = chart(['blind_veil', 'blind_veil', 'blind_veil', 'gravity_lens', 'crystal_field']);
    expect(planRegions(geo).map((p) => [p.kind, p.sites.length])).toEqual([
      ['lens', 1],
      ['crystals', 1],
      ['veil', 3],
    ]);
    for (const i of [1, 3, 4]) geo.seeds[i]!.kind = 'unknown';
    const partial = planRegions(geo);
    expect(partial.map((p) => [p.kind, p.sites.length])).toEqual([
      ['veil', 1],
      ['veil', 1],
    ]);
    geo.nodes[1]!.sector = 'gravity_lens';
    expect(planRegions(geo)).toEqual(partial);
  });
  it('keeps radar-only sightings compact without inventing their outlines or exits', () => {
    const geo = chart(['blind_veil', 'blind_veil', 'gravity_lens']);
    geo.shape.cells.length = 0;
    const regions = planRegions(geo);
    expect(regions).toHaveLength(3);
    expect(
      regions.every((p) => p.sites.length === 1 && !p.sites[0]!.poly.length && p.radius < 100),
    ).toBe(true);
  });
  it('separates the two impassable banks and keeps ordinary rifts and dead worlds unchanged', () => {
    const geo = chart([
      'rift',
      'rift',
      'ion_storm',
      'rift',
      'rift',
      'dead_world',
      'asteroid_cluster',
    ]);
    expect(planRegions(geo)).toEqual([]);
    geo.landmarks.push(
      { at: '2', labelKey: 'data.spatial-scar' },
      { at: '5', labelKey: 'data.shard-crown' },
    );
    const members = () => planRegions(geo).map((p) => [p.kind, p.sites.map((s) => s.id).sort()]);
    expect(members()).toEqual([
      ['scar', ['0', '1']],
      ['scar', ['3', '4']],
      ['crown', ['5', '6']],
    ]);
    geo.seeds[5]!.kind = 'unknown';
    geo.seeds[2]!.kind = 'unknown';
    expect(members()).toEqual([]);
  });
  it('uses the same rocks at every zoom, keeps lanes clear and varies host sizes and ore', () => {
    const geo = chart(['crystal_field']);
    const plan = planRegions(geo)[0]!;
    const stones = mineralField(plan);
    expect(stones.length).toBeGreaterThan(100);
    expect(stones.some((s) => s.r > 21)).toBe(true);
    expect(stones.some((s) => s.r < 2)).toBe(true);
    expect(new Set(stones.map((s) => s.row)).size).toBe(4);
    expect(
      stones.every((s) =>
        plan.lanes.every(([a, b]) => segmentDistance(s.x, s.y, a, b) >= s.r * 1.35 + 9),
      ),
    ).toBe(true);
    geo.at = { x: 99, y: 47, a: 3 };
    geo.place = { x: 99, y: 47, scale: 3 };
    expect(mineralField(planRegions(geo)[0]!)).toEqual(stones);
  });
});
