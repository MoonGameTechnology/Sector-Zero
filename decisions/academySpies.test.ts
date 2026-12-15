import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { composeGameDataBundle } from '../packages/shared-core/src/data/loadGameData';
import { parseGameData, type GameData } from '../packages/shared-core/src/index';
import { SPIES_GARRISON, SPIES_HOME_TROOPS, reconTerms, troopsNeeded } from './academySpies';
import { LANDING_TROOPS } from './galacticLessons';

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const data: GameData = parseGameData(
  composeGameDataBundle((name) => JSON.parse(readFileSync(path.join(dataDir, name), 'utf8'))),
);

describe('акт «Тайная война» (ONB-23)', () => {
  it('десант акта I и даже «на одного больше гарнизона» мир не берут, дома хватает на верный', () => {
    const need = troopsNeeded(SPIES_GARRISON, SPIES_HOME_TROOPS, data)!;
    expect(need).toBeGreaterThan(SPIES_GARRISON + 1);
    expect(need).toBeGreaterThan(LANDING_TROOPS);
    expect(need).toBeLessThanOrEqual(SPIES_HOME_TROOPS);
  });

  it('ранг Разведки: шанс +3%, время −4%, цена +15%', () => {
    expect(reconTerms(0)).toEqual({ chance: 60, hours: 12, price: 1500 });
    expect(reconTerms(1)).toEqual({ chance: 63, hours: 11.5, price: 1725 });
  });

  it('гарнизона, который не взять всем ополчением дома, нет — ответ null', () => {
    expect(troopsNeeded(SPIES_HOME_TROOPS * 2, SPIES_HOME_TROOPS, data)).toBeNull();
  });
});
