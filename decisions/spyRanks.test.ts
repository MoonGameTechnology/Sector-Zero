import { describe, expect, it } from 'vitest';
import { spyDossier, spyGrowthNews, spyRankList } from './spyRanks';

describe('ветки шпиона — досье «i» (SPM-3)', () => {
  it('правила 1–2: новичок — четыре ветки в порядке ядра, сумма 0, званий нет', () => {
    const d = spyDossier({});
    expect(d.branches.map((b) => [b.line, b.rank, b.title])).toEqual([
      ['recon', 0, 0],
      ['sabotage', 0, 0],
      ['theft', 0, 0],
      ['counter', 0, 0],
    ]);
    expect([d.sum, d.title, d.titleLine, d.allRounder]).toEqual([0, 0, null, false]);
  });

  it('правило 3: полоса — путь от порога своего ранга к следующему; на 5-м полная', () => {
    const d = spyDossier({ lines: { recon: 0.5, sabotage: 4.5, theft: 15, counter: 99 } });
    const [recon, sabotage, theft, counter] = d.branches;
    expect([recon!.rank, recon!.next, recon!.fill]).toEqual([0, 1, 0.5]);
    // 2-й ранг на 3 очках, 3-й на 6: 4,5 — середина пути
    expect([sabotage!.rank, sabotage!.next, sabotage!.fill]).toEqual([2, 6, 0.5]);
    expect([theft!.rank, theft!.next, theft!.fill]).toEqual([5, null, 1]);
    expect([counter!.rank, counter!.next, counter!.fill]).toEqual([5, null, 1]);
  });

  it('правило 4: звание шпиона — звание старшей ветки, при равенстве первой', () => {
    expect(spyDossier({ lines: { theft: 6, counter: 3 } })).toMatchObject({ sum: 5, title: 3, titleLine: 'theft' });
    expect(spyDossier({ lines: { counter: 6, sabotage: 6 } })).toMatchObject({ title: 3, titleLine: 'sabotage' });
  });

  it('правило 5: «Мастер на все руки» — все четыре ветки от 3-го ранга', () => {
    expect(spyDossier({ lines: { recon: 6, sabotage: 6, theft: 6, counter: 6 } }).allRounder).toBe(true);
    expect(spyDossier({ lines: { recon: 15, sabotage: 15, theft: 15, counter: 5.99 } }).allRounder).toBe(false);
  });

  it('правило 6: что дают ранги — сумма шагов ядра и только то, что ядро меняет', () => {
    const d = spyDossier({ lines: { theft: 6, counter: 15 } });
    expect(d.branches[2]!.effects).toEqual([
      { effect: 'chance', now: 9, perRank: 3 },
      { effect: 'detect', now: 9, perRank: 3 },
      { effect: 'time', now: 12, perRank: 4 },
      { effect: 'price', now: 45, perRank: 15 },
    ]);
    // пост контрразведки не бросает ни успеха, ни раскрытия: ранг поднимает охрану
    expect(d.branches[3]!.effects).toEqual([
      { effect: 'guard', now: 10, perRank: 2 },
      { effect: 'time', now: 20, perRank: 4 },
      { effect: 'price', now: 75, perRank: 15 },
    ]);
  });

  it('правило 7: умение 3-го и 5-го ранга заперто до ранга, после — «скоро», а не «открыто»', () => {
    const states = (xp: number) => spyDossier({ lines: { recon: xp } }).branches[0]!.abilities;
    expect(states(3)).toEqual([
      { rank: 3, state: 'locked' },
      { rank: 5, state: 'locked' },
    ]);
    expect(states(6)).toEqual([
      { rank: 3, state: 'soon' },
      { rank: 5, state: 'locked' },
    ]);
    expect(states(15).map((a) => a.state)).toEqual(['soon', 'soon']);
  });

  it('старый сейв: один пул опыта читается как опыт ветки задания', () => {
    expect(spyDossier({ xp: 6, op: 'research' }).branches[2]).toMatchObject({ line: 'theft', rank: 3 });
    expect(spyDossier({ xp: 6 }).branches[0]).toMatchObject({ line: 'recon', rank: 3 });
  });

  it('короткий список — только ветки с рангом', () => {
    expect(spyRankList({ lines: { recon: 0.75, counter: 3 } })).toEqual([{ line: 'counter', rank: 2 }]);
    expect(spyRankList({})).toEqual([]);
  });
});

describe('ветки шпиона — новость о росте (правило 9)', () => {
  const xp = { owner: 'me', spyId: 2, line: 'theft', xp: 3.3, gained: 0.3, rank: 2 };
  it('опыт — тихая строка, новый ранг — с тостом', () => {
    expect(spyGrowthNews('espionage.xp', xp, 'me')).toEqual({
      key: 'log.spy.xp',
      spyId: 2,
      line: 'theft',
      xp: 3.3,
      gained: 0.3,
      rank: 2,
      quiet: true,
    });
    expect(spyGrowthNews('espionage.rankUp', { owner: 'me', spyId: 2, line: 'theft', rank: 2 }, 'me')).toMatchObject({
      key: 'log.spy.rank-up',
      rank: 2,
      quiet: false,
    });
  });

  it('чужой шпион, чужое событие и битая запись — не новость', () => {
    expect(spyGrowthNews('espionage.xp', xp, 'other')).toBeNull();
    expect(spyGrowthNews('espionage.detected', xp, 'me')).toBeNull();
    expect(spyGrowthNews('espionage.xp', { ...xp, line: 'trade' }, 'me')).toBeNull();
    expect(spyGrowthNews('espionage.xp', { ...xp, gained: undefined }, 'me')).toBeNull();
  });
});
