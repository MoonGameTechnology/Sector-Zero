import { describe, expect, it } from 'vitest';
import { ACADEMY_ACTS, GALACTIC_LESSONS, nextAct, readQualifications } from './galacticLessons';

describe('Galactic War qualifications', () => {
  it('retains only distinct known qualifications', () => {
    expect(readQualifications('["air","other","air"]')).toEqual(['sortie', 'missile']);
    expect(readQualifications(null)).toEqual([]);
    expect(readQualifications('{')).toEqual([]);
    expect(readQualifications('{}')).toEqual([]);
    expect(readQualifications(JSON.stringify([...GALACTIC_LESSONS].reverse()))).toEqual(
      GALACTIC_LESSONS,
    );
  });
});

describe('nextAct — рекомендованный путь (ONB-19)', () => {
  it('новичку — первый акт курса', () => {
    expect(nextAct([])).toBe(ACADEMY_ACTS[0]);
  });

  it('следующий — первый непройденный по порядку курса, упражнения не в счёт', () => {
    expect(nextAct([ACADEMY_ACTS[0], 'navigation', 'mining'])).toBe(ACADEMY_ACTS[1]);
    // Пройденный вне порядка акт не сдвигает рекомендацию через пропущенный.
    expect(nextAct([ACADEMY_ACTS[1]])).toBe(ACADEMY_ACTS[0]);
  });

  it('все акты пройдены — следующего нет', () => {
    expect(nextAct([...ACADEMY_ACTS])).toBeUndefined();
  });
});
