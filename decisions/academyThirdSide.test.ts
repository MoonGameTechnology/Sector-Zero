import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { composeGameDataBundle } from '../packages/shared-core/src/data/loadGameData';
import { parseGameData, type GameData, type GameState } from '../packages/shared-core/src/index';
import {
  PIRATE_FLEET,
  RIVAL,
  RIVAL_FLEET,
  THIRD_MAP,
  THIRD_OWN,
  THIRD_PIRATES,
  THIRD_RIVAL,
  joinForecast,
  rivalSortie,
} from './academyThirdSide';

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const data: GameData = parseGameData(
  composeGameDataBundle((name) => JSON.parse(readFileSync(path.join(dataDir, name), 'utf8'))),
);

describe('акт «Третья сторона» (ONB-22)', () => {
  const mine = [{ unit: 'frigate', count: THIRD_OWN }];
  const pirates = [{ unit: 'pirate_cruiser', count: THIRD_PIRATES }];
  const rival = [{ unit: 'frigate', count: THIRD_RIVAL }];

  it('третьим врагом игрок теряет флот, а пираты стоят', () => {
    const war = joinForecast(mine, pirates, rival, false, data);
    expect(war.left).toBe(0);
    expect(war.piratesLeft).toBeGreaterThan(0);
  });

  it('в мире с Вегой пиратский залп делится на двоих, и игрок побеждает', () => {
    const peace = joinForecast(mine, pirates, rival, true, data);
    expect(peace.piratesLeft).toBe(0);
    expect(peace.left).toBeGreaterThan(0);
  });

  it('Вега выходит на пиратов один раз и только на своей карте', () => {
    const s = {
      mapId: THIRD_MAP,
      time: 0,
      fleets: {
        [RIVAL_FLEET]: { id: RIVAL_FLEET, owner: RIVAL, location: 'relay', units: rival },
        [PIRATE_FLEET]: { id: PIRATE_FLEET, owner: 'patrol', location: 'world_1', units: pirates },
      },
    } as unknown as GameState;
    expect(rivalSortie(s, 'relay')).toMatchObject({ playerId: RIVAL, type: 'fleet.move' });
    const gone = {
      ...s,
      fleets: { ...s.fleets, [RIVAL_FLEET]: { ...s.fleets[RIVAL_FLEET]!, location: null } },
    } as unknown as GameState;
    expect(rivalSortie(gone, 'relay')).toBeUndefined();
    expect(rivalSortie({ ...s, mapId: 'training-space-battle' }, 'relay')).toBeUndefined();
  });
});
