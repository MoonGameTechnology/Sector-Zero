import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { composeGameDataBundle } from '../packages/shared-core/src/data/loadGameData';
import { parseGameData, type GameData, type GameState } from '../packages/shared-core/src/index';
import {
  SPACE_FLEET_SIZE,
  SPACE_GUARD_SHIPS,
  SPACE_MAP,
  SPACE_RAID,
  SPACE_RAID_SHIPS,
  mainFleet,
  oneOrTwo,
  spaceRaid,
  splitUnits,
} from './academySpaceBattle';
import { GUIDE_ASSAULT } from './firstMatchGuide';

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const data: GameData = parseGameData(
  composeGameDataBundle((name) => JSON.parse(readFileSync(path.join(dataDir, name), 'utf8'))),
);
const frigates = (count: number) => [{ unit: 'frigate', count }];

describe('акт «Бой в космосе» — два рычага флота (ONB-21)', () => {
  it('деление поровну, раненый состав остаётся раненым', () => {
    expect(splitUnits(frigates(15), 2)).toEqual([frigates(8), frigates(7)]);
    expect(splitUnits([{ unit: 'frigate', count: 10, hp: 150 }], 2)).toEqual([
      [{ unit: 'frigate', count: 5, hp: 75 }],
      [{ unit: 'frigate', count: 5, hp: 75 }],
    ]);
  });

  it('в обороне два флота сохраняют больше, чем один', () => {
    const raid = [{ unit: 'pirate_frigate', count: SPACE_RAID_SHIPS }];
    const { one, two } = oneOrTwo(frigates(SPACE_FLEET_SIZE), raid, false, data);
    expect(one.win && two.win).toBe(true);
    expect(two.left).toBeGreaterThan(one.left);
  });

  it('в атаке на обороняющегося один флот побеждает, два — проигрывают', () => {
    const guard = [{ unit: 'pirate_cruiser', count: SPACE_GUARD_SHIPS }];
    const { one, two } = oneOrTwo(frigates(11), guard, true, data);
    expect(one.win).toBe(true);
    expect(two.win).toBe(false);
  });

  it('главный флот — самый крупный живой, где бы он ни был', () => {
    const s = {
      fleets: {
        a: { id: 'a', owner: 'p1', location: null, units: frigates(9) },
        b: { id: 'b', owner: 'p1', location: 'home_1', units: frigates(2) },
        c: { id: 'c', owner: 'patrol', location: 'home_1', units: frigates(30) },
      },
    } as unknown as GameState;
    expect(mainFleet(s, 'p1')?.id).toBe('a');
  });

  it('налёт стартует только после деления и только один раз', () => {
    const base = {
      mapId: SPACE_MAP,
      time: 0,
      fleets: {
        f1: { id: 'f1', owner: 'p1', location: 'home_1', units: frigates(15) },
        [SPACE_RAID]: {
          id: SPACE_RAID,
          owner: 'patrol',
          location: GUIDE_ASSAULT,
          units: frigates(1),
        },
      },
    } as unknown as GameState;
    expect(spaceRaid(base, 'p1', 'home_1')).toBeUndefined();
    const split = {
      ...base,
      fleets: {
        ...base.fleets,
        f2: { id: 'f2', owner: 'p1', location: 'home_1', units: frigates(7) },
      },
    } as unknown as GameState;
    expect(spaceRaid(split, 'p1', 'home_1')).toMatchObject({
      playerId: 'patrol',
      type: 'fleet.move',
      payload: { fleetId: SPACE_RAID, to: 'home_1' },
    });
    const flying = {
      ...split,
      fleets: { ...split.fleets, [SPACE_RAID]: { ...split.fleets[SPACE_RAID]!, movement: {} } },
    } as unknown as GameState;
    expect(spaceRaid(flying, 'p1', 'home_1')).toBeUndefined();
    expect(spaceRaid({ ...split, mapId: 'training-hold-yard' }, 'p1', 'home_1')).toBeUndefined();
  });
});
