import { describe, expect, it } from 'vitest';
import { corpConstructionProgress, parseCorpInfrastructure } from './corpInfrastructure';
import type { CorpInfrastructureView } from '../packages/protocol/src/corpInfrastructure';

// A wire fixture keeps the pure parser tests independent of the multiplayer server.
function fixture(): CorpInfrastructureView {
  const level = {cost: 0, durationMs: 1000, headquarters: 0, influencePerDay: 0, constructionReduction: 0};
  return {corpId: 'corp', members: 0, battles: 0, serverNow: 0, influence: 0, influencePerDay: 0, constructionReduction: 0, canBuild: true, construction: null, buildings: [{id: 'headquarters', nameKey: 'corp.building.headquarters.name', descriptionKey: 'corp.building.headquarters.desc', level: 0, levels: [level], next: {...level, actualDurationMs: 1000}, blocked: null}]};
}

describe('corporation infrastructure presentation', () => {
  it('rejects broken responses and never enables an unknown purchase', () => {
    const valid = fixture();
    expect(parseCorpInfrastructure(valid)).not.toBe(null);
    for (const input of [
      null,
      {},
      { ...valid, influence: -1 },
      { ...valid, buildings: [null] },
      { ...valid, construction: { buildingId: 'unknown' } },
      { ...valid, buildings: [{ ...valid.buildings[0], blocked: 'E_FUTURE' }] },
    ]) {
      expect(parseCorpInfrastructure(input)).toBe(null);
    }
  });

  it('countdown reaches zero without granting a level locally', () => {
    const data = fixture();
    data.construction = {
      buildingId: 'headquarters',
      level: 1,
      cost: 0,
      startedAt: 0,
      completesAt: 1000,
    };
    expect(corpConstructionProgress(data, 500)).toEqual({ percent: 50, remainingMs: 500 });
    expect(corpConstructionProgress(data, 5000)).toEqual({ percent: 100, remainingMs: 0 });
    expect(corpConstructionProgress(data, -100)).toEqual({ percent: 0, remainingMs: 1000 });
    expect(data.buildings[0]?.level).toBe(0);
  });
});
