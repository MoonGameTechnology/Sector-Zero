import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AVA_MAP_IDS, isAvaMap, MAP_IDS, mapPreset, mapNodesFromState, refreshNodeSectors, scoreLimitFor } from './mapCatalog';
import { data } from './gameData';
import { newGame, networkSeats } from './matchSetup';
import { effectiveVictoryRules, laneRoadLength, parseMatchMap, visibleState, type GameState } from '../../packages/shared-core/src/index';
import { regionKey } from '../../decisions/regionName';
import { ru } from '../../localization/ru';
import { en } from '../../localization/en';

/** Province kinds no lane enters (`data/sectorKinds.json`): stars, holes and their rings. */
const CLOSED = new Set(
  Object.entries(
    JSON.parse(readFileSync(new URL('../../data/sectorKinds.json', import.meta.url), 'utf8')) as Record<
      string,
      { traversable?: boolean }
    >,
  )
    .filter(([, k]) => k.traversable === false)
    .map(([kind]) => kind),
);

describe('Frontier 50', () => {
  it('keeps 50 starts two provinces apart, three provinces inside the rim, and bases buffered', () => {
    const map = mapPreset('frontier-50');
    const nodes = new Map(map.nodes.map((n) => [n.id, n]));
    expect(map.starts).toHaveLength(50);
    expect(new Set(map.starts).size).toBe(50);
    expect(nodes.size).toBe(831);
    expect(nodes.size).toBeLessThanOrEqual(1675 / 2);
    const distances = (start: string) => {
      const d = new Map([[start, 0]]);
      const queue = [start];
      for (const id of queue)
        for (const next of nodes.get(id)!.links) {
          if (!d.has(next)) {
            d.set(next, d.get(id)! + 1);
            queue.push(next);
          }
        }
      return d;
    };
    for (const n of nodes.values())
      for (const id of n.links) expect(nodes.get(id)!.links).toContain(n.id);
    for (const start of map.starts) {
      const d = distances(start);
      expect(d.size).toBe(nodes.size - 1);
      expect(nodes.get(start)!.sector).toBe('planet');
      for (const other of map.starts)
        if (other !== start) expect(d.get(other)).toBeGreaterThanOrEqual(3);
      for (const edge of map.boundary) expect(d.get(edge)).toBeGreaterThanOrEqual(3);
    }
    for (const kind of ['pirate_base', 'neutral_base']) {
      const bases = map.nodes.filter((n) => n.sector === kind);
      expect(bases).toHaveLength(6);
      for (const base of bases) {
        expect(base.links.length).toBeGreaterThan(0);
        for (const id of base.links) {
          expect(map.starts).not.toContain(id);
          expect(['pirate_base', 'neutral_base', 'black_hole']).not.toContain(
            nodes.get(id)!.sector,
          );
        }
      }
    }
    const hole = map.nodes.filter((n) => n.sector === 'black_hole');
    expect(hole).toHaveLength(1);
    expect(hole[0]).toMatchObject({ x: 5000, y: 5000, links: [], owner: null });
  });

  it('seeds 50 playable seats plus 12 NPCs and survives JSON restoration', () => {
    const seats = networkSeats('ffa', 'frontier-50');
    expect(seats).toHaveLength(50);
    const state = newGame({ mapId: 'frontier-50', seats });
    expect(Object.values(state.players).filter((p) => !p.npc)).toHaveLength(50);
    expect(Object.values(state.players).filter((p) => p.npc && p.ai)).toHaveLength(12);
    expect(new Set(seats.map((s) => s.start)).size).toBe(50);
    const restored = JSON.parse(JSON.stringify(state));
    expect(mapNodesFromState(restored).map((n) => [n.id, n.x, n.y, n.links])).toEqual(
      mapPreset('frontier-50').nodes.map((n) => [n.id, n.x, n.y, n.links]),
    );
    expect(scoreLimitFor(restored)).toBeGreaterThan(scoreLimitFor(newGame()));
  });

  it('offers duel, FFA for 4, 20 and 50, 2v2 and 3v3 but preserves existing 100-seat snapshots', () => {
    expect(MAP_IDS).toEqual(['duel-1', 'ffa-4', 'team-2v2', 'team-3v3', 'ffa-14', 'ffa-20', 'ffa-50']);
    const old = newGame({ mapId: 'frontier-100', seats: networkSeats('ffa', 'frontier-100') });
    expect(Object.keys(old.planets)).toHaveLength(1675);
    expect(mapPreset('frontier-100').starts).toHaveLength(100);
    expect(mapNodesFromState(JSON.parse(JSON.stringify(old)))).toHaveLength(1675);
    expect(scoreLimitFor(old)).toBe(15000);
    expect(mapPreset('frontier-50').scoreLimit).toBe(7500);
  });

  it('preserves the existing map and rejects unknown presets', () => {
    expect(mapPreset().starts).toHaveLength(10);
    expect(newGame().mapId).toBe('nexus');
    expect(() => mapPreset('missing')).toThrow('E_UNKNOWN_MAP');
  });
});

// CORP-5: битву корпораций сервер заводит на карте из пула AvA, и клиент обязан её знать —
// иначе в списке партий вместо названия стоит id карты, а полоса очков считает до чужого порога.
describe('corporation battle maps (CORP-5, CORP-8)', () => {
  it('knows every map the server picks for a battle: a published map with its own threshold', () => {
    const catalog = JSON.parse(
      readFileSync(new URL('../../data/avaFormats.json', import.meta.url), 'utf8'),
    ) as { formats: Array<{ maps: Array<{ id: string }> }> };
    const picked = [...new Set(catalog.formats.flatMap((f) => f.maps.map((m) => m.id)))].sort();
    expect(picked).toEqual(['ffa-20', 'team-2v2', 'team-3v3']);
    for (const mapId of picked) expect(MAP_IDS).toContain(mapId);
  });

  it('still knows the authored AvA maps a battle raised before CORP-8 is played on', () => {
    const dir = new URL('../../data/maps/', import.meta.url);
    const picked = readdirSync(dir)
      .filter((name) => name.endsWith('.json'))
      .map((name) => parseMatchMap(JSON.parse(readFileSync(new URL(name, dir), 'utf8'))))
      .filter((map) => map.avaEligible)
      .map((map) => map.id)
      .sort();
    expect([...AVA_MAP_IDS].sort()).toEqual(picked);
    for (const mapId of AVA_MAP_IDS) {
      expect(isAvaMap(mapId)).toBe(true);
      expect(scoreLimitFor({ mapId })).toBe(effectiveVictoryRules().scoreLimit);
    }
    expect(isAvaMap('duel-1')).toBe(false);
  });
});

describe('published match maps', () => {
  it.each([
    ['duel-1', 2],
    ['ffa-4', 4],
  ] as const)('%s has the same valid geometry locally and online', (id, capacity) => {
    const preset = mapPreset(id);
    const seats = networkSeats('5v5', id); // The environment cannot override map capacity.
    expect(seats).toHaveLength(capacity);
    expect(new Set(seats.map((s) => s.start)).size).toBe(capacity);
    const online = newGame({ mapId: id, seats });
    const local = newGame({ mapId: id, seats: seats.map((s, i) => ({ ...s, ai: i !== 0 })) });
    expect(local.planets).toEqual(online.planets);
    expect(Object.keys(online.players)).toHaveLength(capacity);
    expect(Object.keys(online.capital ?? {})).toHaveLength(capacity);
    expect(online.version.data).not.toBe('0.1.0');
    for (const seat of seats) {
      const home = online.planets[seat.start]!;
      expect(home.owner).toBe(seat.id);
      expect(home.kind).toBe('planet');
      expect(home.links!.length).toBeGreaterThanOrEqual(2);
      expect(home.buildings.some((b) => b.type === 'shipyard' && b.level === 2)).toBe(true);
    }
    for (const node of preset.nodes) {
      expect([...online.planets[node.id]!.links!].sort()).toEqual([...node.links].sort());
      expect(online.planets[node.id]!.terrain).toBe(preset.map!.sectors[node.id]!.terrain);
    }
    expect(Object.values(online.diplomacy!)).toEqual(
      Array((capacity * (capacity - 1)) / 2).fill(id === 'duel-1' ? 'war' : 'peace'),
    );
    expect(
      mapNodesFromState(JSON.parse(JSON.stringify(online)))
        .map((n) => n.id)
        .sort(),
    ).toEqual(preset.nodes.map((n) => n.id).sort());
  });

  it.each(['duel-1', 'ffa-4'] as const)('%s has distinct start surroundings and fair opening access', (id) => {
    const map = mapPreset(id);
    const nodes = new Map(map.nodes.map((n) => [n.id, n]));
    const state = newGame({ mapId: id, seats: networkSeats('ffa', id) });
    const distances = (start: string, blocked?: string) => {
      const d = new Map([[start, 0]]);
      const queue = [start];
      for (const current of queue)
        for (const next of nodes.get(current)!.links) {
          if (next !== blocked && !d.has(next)) {
            d.set(next, d.get(current)! + 1);
            queue.push(next);
          }
        }
      return d;
    };
    // Different topology/terrain around each home, not a repeated quadrant with jitter.
    const profile = (node: string, depth: number): string => {
      const n = nodes.get(node)!;
      return depth === 0 ? n.sector
        : `${n.sector}(${n.links.map((next) => profile(next, depth - 1)).sort().join(',')})`;
    };
    expect(new Set(map.starts.map((start) => profile(start, 2))).size).toBe(map.starts.length);
    expect(map.map!.paths).toBeUndefined(); // All lanes come from the real mosaic.
    // Both keep open space between their star systems (owner 2026-11-19: «мало пустого
    // космического пространства», then «И ФФА на 4 тоже придумай и сделай»).
    expect(map.nodes.some((n) => n.sector === 'empty')).toBe(true);
    const openingLengths: number[] = [];
    // Stars and their rings are closed provinces (no lanes): every OTHER province is reachable.
    const passable = map.nodes.filter((n) => n.links.length > 0).length;
    expect(nodes.size - passable).toBe(map.nodes.filter((n) => CLOSED.has(n.sector)).length);
    for (const start of map.starts) {
      const d = distances(start);
      expect(d.size).toBe(passable);
      const worlds = nodes.get(start)!.links.filter((n) => nodes.get(n)!.sector === 'planet');
      expect(worlds).toHaveLength(2);
      for (const world of worlds) {
        expect(map.starts).not.toContain(world);
        expect(state.planets[world]!.planetType).toBe('terran');
        expect(state.planets[world]!.garrison).toEqual([{ unit: 'militia', count: 2 }]);
        openingLengths.push(laneRoadLength(state, start, world));
      }
      for (const other of map.starts)
        if (other !== start) expect(d.get(other)).toBeGreaterThanOrEqual(5);
    }
    // The two starting conquests take similar travel distances at every seat.
    expect(Math.max(...openingLengths) / Math.min(...openingLengths)).toBeLessThan(1.15);
    const kits = map.starts.map((start) => map.map!.sectors[start]!);
    for (const kit of kits) {
      expect(kit.buildings).toEqual(kits[0]!.buildings);
      expect(kit.garrison).toEqual(kits[0]!.garrison);
      expect(map.map!.slots[kit.owner!]!.resources).toEqual(
        map.map!.slots[kits[0]!.owner!]!.resources,
      );
    }
    // No single province is the only connection between two parts of either map.
    for (const blocked of nodes.keys()) {
      if (nodes.get(blocked)!.links.length === 0) continue;
      const start = map.nodes.find((n) => n.id !== blocked && n.links.length > 0)!.id;
      expect(distances(start, blocked).size).toBe(passable - 1);
    }
    if (id === 'ffa-4')
      expect(networkSeats('ffa', id).every((s) => s.team === undefined)).toBe(true);
  });

  it.each(['duel-1', 'ffa-4'] as const)('%s has named areas, varied worlds and rare wrecks', (id) => {
    const map = mapPreset(id).map!;
    const sectors = Object.values(map.sectors);
    expect(map.regions.flatMap((r) => r.sectors).sort()).toEqual(Object.keys(map.sectors).sort());
    const missing = map.regions.map((r) => regionKey(id, r.id)).filter((key) => !(key in ru) || !(key in en));
    expect(missing).toEqual([]);
    // Wrecks are a rare find, not a terrain to repeat (owner, 2026-10-14): one graveyard
    // and one debris field at most.
    expect(sectors.filter((s) => s.kind === 'graveyard').length).toBeLessThanOrEqual(1);
    expect(sectors.filter((s) => s.kind === 'debris_field').length).toBeLessThanOrEqual(1);
    // Opening worlds stay temperate; the rest of the map shows other world types.
    expect(new Set(sectors.map((s) => s.planetType).filter((t) => t && t !== 'terran')).size)
      .toBeGreaterThanOrEqual(id === 'duel-1' ? 2 : 8);
  });
});

describe('узел, узнанный после входа в сетевую партию', () => {
  // Находка партии 84596298: геометрия строится по первому снимку, мир под туманом встаёт в
  // неё пустой точкой и остаётся ею после разведки — сфера разведанного мира не появляется.
  const full = newGame({ mapId: 'ffa-20', seats: networkSeats('ffa', 'ffa-20') });
  const fogged = (): GameState => JSON.parse(JSON.stringify(visibleState(full, 'p1', data))) as GameState;
  const nodes = mapNodesFromState(fogged());
  const sectorOf = Object.fromEntries(nodes.map((n) => [n.id, n.sector]));
  const hidden = nodes.filter((n) => n.sector === 'empty' && (full.planets[n.id]?.kind ?? 'empty') !== 'empty');

  it('получает тип и вид планеты из снимка после разведки', () => {
    expect(hidden.length).toBeGreaterThan(1);
    const [scouted] = hidden;
    const truth = full.planets[scouted!.id]!;
    const later = fogged();
    later.planets[scouted!.id] = { ...later.planets[scouted!.id]!, kind: truth.kind, planetType: truth.planetType };
    expect(refreshNodeSectors(nodes, sectorOf, later)).toBe(true);
    expect(scouted!.sector).toBe(truth.kind);
    expect(sectorOf[scouted!.id]).toBe(truth.kind);
    expect(scouted!.type).toBe(truth.planetType);
    // мир, о котором снимок молчит, туман не раскрывает: он остаётся пустой точкой
    expect(hidden.slice(1).every((n) => n.sector === 'empty')).toBe(true);
    // и уже узнанный тип не забывается, когда следующий снимок о мире молчит
    expect(refreshNodeSectors(nodes, sectorOf, fogged())).toBe(false);
    expect(scouted!.sector).toBe(truth.kind);
  });
});
