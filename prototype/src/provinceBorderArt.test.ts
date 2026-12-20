import { describe, expect, it } from 'vitest';
import { classifyBorders, computePowerCells, type TerritorySeed } from '../../packages/client/src/territory';
import { frontierLoops } from './provinceBorderArt';

describe('province frontiers', () => {
  const clip: [number, number][] = [[0, 0], [100, 0], [100, 100], [0, 100]];
  function board(owners: Array<string | null>) {
    const seeds: TerritorySeed[] = owners.map((owner, i) => ({
      x: 25 + (i % 2) * 50, y: 25 + Math.floor(i / 2) * 50, w: 0, owner, kind: 'planet',
    }));
    return classifyBorders(computePowerCells(seeds, clip), seeds);
  }
  it('uses the map edge for clipping only, leaves internal divisions and neutral territory alone', () => {
    const borders = board(['a', 'a', null, null]);
    const loops = frontierLoops(borders, 'a');
    expect(loops).toHaveLength(1);
    expect(loops[0]!.filter(edge => edge.paint).map(edge => edge.segment)).toEqual(
      expect.arrayContaining(borders.ownedFront.get('a')!.filter(([x, y, u, v]) => x !== u || y !== v)),
    );
    expect(loops[0]!.filter(edge => edge.paint)).toHaveLength(2);
    expect(loops[0]!.filter(edge => !edge.paint)).toHaveLength(4);
    expect(frontierLoops(borders, 'a')).toBe(loops);
    expect(frontierLoops(board([null, null, null, null]), 'a')).toEqual([]);
  });
  it('keeps both sides of a contested edge and never draws a line between disconnected regions', () => {
    const borders = board(['a', 'b', 'b', 'a']);
    for (const owner of ['a', 'b']) {
      const edges = frontierLoops(borders, owner).flat();
      expect(edges.filter(edge => edge.paint)).toHaveLength(4);
      for (const loop of frontierLoops(borders, owner)) {
        loop.forEach((edge, i) => {
          expect(edge.segment.slice(2)).toEqual(loop[(i + 1) % loop.length]!.segment.slice(0, 2));
        });
      }
    }
  });
});
