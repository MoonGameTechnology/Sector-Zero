import { expect, it } from 'vitest';
import { corpCanOrder, corpLevel, corpLotState } from './corpBase';
import type { CorpInfrastructureView } from '../packages/protocol/src/corpInfrastructure';

it('reads headquarters and permissions from the wire view', () => {
  const level = { cost: 0, durationMs: 1000, headquarters: 0, influencePerDay: 0, constructionReduction: 0 };
  const b = { id: 'headquarters', nameKey: 'corp.building.headquarters', descriptionKey: 'corp.building.headquarters.desc',
    level: 1, levels: [level, level], next: { ...level, actualDurationMs: 1000 }, blocked: null };
  const v: CorpInfrastructureView = { corpId: 'c', serverNow: 0, members: 1, battles: 0, influence: 0, influencePerDay: 0,
    constructionReduction: 0, canBuild: false, construction: null, buildings: [b] };
  expect(corpLevel(v)).toBe(1);
  expect(corpLevel({ ...v, buildings: [] })).toBeNull();
  expect(corpLotState(v, b)).toBe('built');
  expect(corpCanOrder(v, b)).toBe(false);
  expect(corpCanOrder({ ...v, canBuild: true }, b)).toBe(true);
});
