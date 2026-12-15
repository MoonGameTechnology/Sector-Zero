import { describe, expect, it } from 'vitest';
import { CORP_FRAMES, CORP_MARKS, emblemCode, emblemParts, emblemRequirements, CORP_EMBLEMS, corpEmblemId, isCorpEmblemId } from './corpIdentity';

describe('corporate insignia contract', () => {
  it('retains the twenty original fallback identifiers', () => {
    expect(CORP_EMBLEMS).toHaveLength(20);
    expect(new Set(CORP_EMBLEMS).size).toBe(20);
    for (const id of CORP_EMBLEMS) expect(isCorpEmblemId(id)).toBe(true);
  });

  it('round-trips every mark and frame and checks both unlock requirements', () => {
    const ids = new Set();
    for (const mark of CORP_MARKS) for (const frame of CORP_FRAMES) {
      const id = emblemCode(mark, frame);
      expect(isCorpEmblemId(id)).toBe(true);
      expect(emblemParts(id)).toEqual([mark, frame]);
      ids.add(id);
    }
    expect(ids.size).toBe(320);
    expect(emblemRequirements('cosmos.star')).toEqual(['soviet_retrofuturism']);
    expect(emblemRequirements('sunbird.royal')).toEqual(['ava_first_victory', 'imperial']);
    for (const id of ['wolf.', '.star', 'wolf.hex', 'wolf.royal.extra', 'wolf.constructor'])
      expect(isCorpEmblemId(id)).toBe(false);
  });

  it('legacy records have stable defaults; a saved selection overrides the default', () => {
    const first = corpEmblemId('persistent-corporation');
    expect(corpEmblemId('persistent-corporation')).toBe(first);
    expect(CORP_EMBLEMS).toContain(first);
    expect(corpEmblemId('persistent-corporation', 'phoenix')).toBe('phoenix');
    const defaults = new Set(Array.from({ length: 100 }, (_, i) => corpEmblemId(`corp-${i}`)));
    expect(defaults.size).toBe(20);
  });

  it('never treats remotely supplied paths, markup or object keys as a mark', () => {
    for (const value of [
      null,
      {},
      [],
      '__proto__',
      'constructor',
      '<svg>',
      'https://evil.test/icon.svg',
      'FALCON',
    ]) {
      expect(isCorpEmblemId(value)).toBe(false);
      expect(corpEmblemId('legacy', value)).toBe(corpEmblemId('legacy'));
    }
  });
});
