import { describe, expect, it } from 'vitest';
import { battleHostility } from '../../decisions/battleForecast';
import { parseGameData } from '../../packages/shared-core/src/data/schemas';
import { createInitialState } from '../../packages/shared-core/src/state/gameState';
import { pairKey } from '../../packages/shared-core/src/state/diplomacy';
import { visibleState } from '../../packages/shared-core/src/state/visibility';
import { exchangePair, type CombatShip } from './fleetExchange';

const ship = (i: number, attacking = true): CombatShip => ({
  x: i * 36,
  y: 0,
  owner: 'p' + i,
  attacking,
  color: '#ff4455',
});
const data = parseGameData({
  version: 'test',
  resources: ['metal'],
  factions: {},
  events: {},
  technologies: {},
  buildings: {},
  units: {},
});
function scene() {
  const s = createInitialState({ seed: 'relations', version: { data: 'test', manifest: '1' } });
  for (const id of ['me', 'p1', 'p2']) {
    s.players[id] = { id, name: id, status: 'active', resources: {}, faction: 'same' };
  }
  return s;
}

describe('exchangePair', () => {
  it.each(['war', 'peace', 'pact', 'alliance'] as const)(
    'two enemies of the viewer, mutual stance %s',
    (stance) => {
      const s = scene();
      s.diplomacy = { [pairKey('p1', 'p2')]: stance };
      const hostile = battleHostility(visibleState(s, 'me', data));
      expect(hostile('me', 'p1') && hostile('me', 'p2')).toBe(true);
      const ships = [ship(1), ship(2)];
      for (let i = 0; i < 8; i++) expect(!!exchangePair(ships, hostile, i)).toBe(stance === 'war');
    },
  );

  it('only exchanges with an attacker and a distinct opposing owner', () => {
    const hostile = battleHostility(scene());
    const a = ship(1),
      b = ship(2, false);
    expect(exchangePair([ship(1, false), b], hostile, 0)).toBeUndefined();
    expect(exchangePair([a, { ...a, x: 200 }], hostile, 0)).toBeUndefined();
    expect(exchangePair([a, { ...b, x: a.x }], hostile, 0)).toBeUndefined();
    expect(exchangePair([b, a], hostile, 0)).toEqual({ from: a, to: b });
    expect(exchangePair([b], hostile, 0)).toBeUndefined();
  });

  it('cycles five sides, skips non-hostile neighbours and sees diplomacy changes immediately', () => {
    const s = scene(),
      ships = [1, 2, 3, 4, 5].map((i) => ship(i));
    s.diplomacy = { 'p1|p2': 'alliance', 'p1|p4': 'pact', 'p1|p5': 'peace' };
    const hostile = battleHostility(s),
      pairs = new Set();
    for (let t = 0; t < 20; t++) {
      const pair = exchangePair(ships, hostile, t)!;
      expect(hostile(pair.from.owner, pair.to.owner)).toBe(true);
      pairs.add([pair.from.owner, pair.to.owner].sort().join('|'));
    }
    expect(pairs.size).toBe(7);
    expect(exchangePair(ships, hostile, 0)?.to).toBe(ships[2]);
    s.diplomacy['p1|p2'] = 'war';
    expect(exchangePair(ships, hostile, 0)?.to).toBe(ships[1]);
  });
});
