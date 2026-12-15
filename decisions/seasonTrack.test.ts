import { describe, expect, it } from 'vitest';
import type { MetaSeasonView } from '../packages/protocol/src/metaEconomyView';
import {
  bigLevel,
  cellState,
  currentSeason,
  daysLeft,
  levelProgress,
  nextBig,
  premiumBacklog,
  rewardKind,
} from './seasonTrack';

const milestone = (level: number, over: Partial<MetaSeasonView['milestones'][number]> = {}) => ({
  level,
  free: 'f',
  premium: 'p',
  freeClaimed: false,
  premiumClaimed: false,
  choices: [],
  freeReward: { labelKey: 'f', materials: { ferroalloys: 3 } },
  premiumReward: { labelKey: 'p', warrants: 100 },
  ...over,
});

const season = (over: Partial<MetaSeasonView> = {}): MetaSeasonView => ({
  id: 's',
  nameKey: 'n',
  startsAt: 0,
  endsAt: 10 * 24 * 60 * 60 * 1000,
  levels: 50,
  xpPerLevel: 200,
  xp: 3520,
  level: 18,
  premium: false,
  active: true,
  started: true,
  archived: false,
  contracts: [],
  milestones: Array.from({ length: 50 }, (_, i) => milestone(i + 1, { freeClaimed: i + 1 <= 18 })),
  ...over,
});

describe('экран сезона', () => {
  it('показывает выбранный сезон, иначе начатый и идущий, иначе идущий', () => {
    const a = season({ id: 'a', active: false, started: false, archived: true });
    const b = season({ id: 'b', active: false, started: false });
    const c = season({ id: 'c', active: false, started: true });
    expect(currentSeason([a, b, c])?.id).toBe('c');
    expect(currentSeason([a, b])?.id).toBe('b');
    expect(currentSeason([a, { ...b, active: true }])?.id).toBe('b');
    expect(currentSeason([a])?.id).toBe('a');
    expect(currentSeason([])).toBeUndefined();
  });

  it('ячейка: получена, ждёт, закрыта пропуском или впереди', () => {
    const s = season();
    expect(cellState(s, s.milestones[0]!, 'free')).toBe('claimed');
    expect(cellState(s, s.milestones[0]!, 'premium')).toBe('locked');
    expect(cellState(s, { ...s.milestones[9]!, freeClaimed: false }, 'free')).toBe('ready');
    expect(cellState(s, s.milestones[30]!, 'free')).toBe('future');
    expect(cellState({ ...s, premium: true }, s.milestones[30]!, 'premium')).toBe('future');
  });

  it('награда рисуется главной частью: медаль, модуль, выбор, косметика, ⌖, карточка, материалы', () => {
    const card = (id: string) => id.startsWith('card_');
    expect(rewardKind({ labelKey: 'x', medal: 2, module: 'm' }, card)).toEqual({ kind: 'medal', amount: 2 });
    expect(rewardKind({ labelKey: 'x', module: 'm', cosmetic: 'c' }, card).kind).toBe('module');
    expect(rewardKind({ labelKey: 'x', choices: ['a', 'b', 'c'] }, card)).toEqual({ kind: 'choice', amount: 3 });
    expect(rewardKind({ labelKey: 'x', cosmetic: 'c' }, card).kind).toBe('cosmetic');
    expect(rewardKind({ labelKey: 'x', warrants: 50 }, card)).toEqual({ kind: 'warrants', amount: 50 });
    expect(rewardKind({ labelKey: 'x', materials: { card_speed_1h: 1 } }, card)).toEqual({
      kind: 'card',
      amount: 1,
      card: 'card_speed_1h',
    });
    expect(rewardKind({ labelKey: 'x', goalMaterials: true }, card).kind).toBe('goal');
    expect(rewardKind({ labelKey: 'x', materials: { a: 3, b: 2 } }, card)).toEqual({ kind: 'materials', amount: 5 });
  });

  it('крупное: каждый 10-й уровень и медаль; следующее крупное — впереди текущего', () => {
    const s = season();
    s.milestones[24] = milestone(25, { freeReward: { labelKey: 'm', medal: 3 } });
    expect(bigLevel(s.milestones[19]!)).toBe(true);
    expect(bigLevel(s.milestones[24]!)).toBe(true);
    expect(bigLevel(s.milestones[20]!)).toBe(false);
    expect(nextBig(s)?.level).toBe(20);
    expect(nextBig({ ...s, level: 20 })?.level).toBe(25);
  });

  it('пропуск откроет сразу все пройденные уровни; купленный — ноль', () => {
    expect(premiumBacklog(season())).toBe(18);
    expect(premiumBacklog(season({ premium: true }))).toBe(0);
  });

  it('прогресс уровня, а на последнем — прогресс к ящику', () => {
    expect(levelProgress(season())).toEqual({ got: 120, need: 200, crate: false });
    expect(
      levelProgress(season({ level: 50, overflow: { xp: 400, reward: { labelKey: 'c' }, crates: 2, progress: 150 } })),
    ).toEqual({ got: 150, need: 400, crate: true });
    expect(daysLeft(season(), 9.5 * 24 * 60 * 60 * 1000)).toBe(1);
    expect(daysLeft(season(), 99 * 24 * 60 * 60 * 1000)).toBe(0);
  });
});
