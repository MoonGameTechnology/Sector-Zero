/**
 * Ветки шпиона на портрете и в досье «i» (SPM-3; решения владельца 2026-11-20, SPM-0). Опыт
 * и ранги считает ядро (`state/spyLevel.ts`, модуль `spy-levels`); здесь только то, что
 * показать.
 *
 * 1. **Цифра на портрете — сумма рангов** четырёх веток (0–20); у шпиона без рангов цифры нет.
 * 2. **Ветки — в порядке ядра** (`SPY_LINES`): Разведка, Диверсия, Кража, Контрразведка; у
 *    каждой ранг, звание и полоса опыта.
 * 3. **Полоса — путь к следующему рангу:** от порога своего ранга до порога следующего;
 *    подпись — опыт ветки и порог следующего ранга. На 5-м ранге полоса полная, порога нет.
 * 4. **Звание — по рангу ветки:** 1 Новичок, 2 Агент, 3 Оперативник, 4 Мастер, 5 Легенда; у
 *    0-го звания нет. Звание шпиона — звание его старшей ветки (при равенстве — первой).
 * 5. **«Мастер на все руки»** — все четыре ветки не ниже 3-го ранга: это звание шпиона, и
 *    портрет в золотой рамке.
 * 6. **Что дают ранги — суммой шагов ядра** (`SPY_RANK_STEP`, `SPY_GUARD_RANK_BONUS`), целые
 *    проценты, и только то, что ядро у заданий этой ветки и правда меняет: пост
 *    Контрразведки не бросает ни успеха, ни раскрытия, зато её ранг поднимает надбавку
 *    охранника к раскрытию чужого шпиона.
 * 7. **Умения 3-го и 5-го ранга** (SPM-4, SPM-5) — по карточке в ветке. До ранга карточка
 *    заперта («откроется на N-м ранге»); ранг набран, а умения в игре ещё нет — «скоро»:
 *    досье не обещает того, чего ядро не делает.
 * 8. **Ранг задания — ранг его ветки** (`spyOpRank` ядра); у перехода ранга нет.
 * 9. **Новость о росте — только хозяину шпиона:** опыт за дело — тихой строкой журнала
 *    шпионажа, новый ранг — строкой с тостом.
 */
import {
  SPY_GUARD_RANK_BONUS,
  SPY_LINES,
  SPY_MAX_RANK,
  SPY_RANK_STEP,
  SPY_RANK_THRESHOLDS,
  spyLineXp,
  spyRank,
  type SpyLine,
} from '../packages/shared-core/src/index';

/** То, что нужно из записи шпиона или перебежчика ядра. */
export type SpyGrowth = Parameters<typeof spyLineXp>[0];

/** Чем ранг ветки помогает (правило 6). */
export type SpyRankEffect = 'chance' | 'detect' | 'time' | 'price' | 'guard';

/** Правило 6: что ядро меняет у заданий ветки. Цена растёт у всех (`espionage.cost`). */
const EFFECTS: Readonly<Record<SpyLine, readonly SpyRankEffect[]>> = {
  recon: ['chance', 'detect', 'time', 'price'],
  sabotage: ['chance', 'detect', 'time', 'price'],
  theft: ['chance', 'detect', 'time', 'price'],
  counter: ['guard', 'time', 'price'],
};
/** Шаг одного ранга по каждому эффекту, целые проценты (знак — в строке локали). */
const PER_RANK: Readonly<Record<SpyRankEffect, number>> = {
  chance: SPY_RANK_STEP.chance * 100,
  detect: SPY_RANK_STEP.detect * 100,
  time: SPY_RANK_STEP.time * 100,
  price: SPY_RANK_STEP.price * 100,
  guard: SPY_GUARD_RANK_BONUS * 100,
};

/** Ранги, на которых ветка получает умение (правило 7). */
export const SPY_ABILITY_RANKS = [3, 5] as const;
/** Умения, которые ядро уже исполняет, ключом `линия.ранг`; пока ни одного (SPM-4, SPM-5). */
const LIVE_ABILITIES: ReadonlySet<string> = new Set<string>();
/** Ранг всех веток для «Мастера на все руки» (правило 5). */
export const SPY_ALL_ROUNDER_RANK = 3;

export interface SpyRankEffectView {
  effect: SpyRankEffect;
  /** Сколько дают ранги ветки сейчас, целые проценты. */
  now: number;
  /** Сколько даёт один ранг. */
  perRank: number;
}

export interface SpyAbilityView {
  rank: (typeof SPY_ABILITY_RANKS)[number];
  /** `locked` — ранг не набран; `soon` — набран, но умения в игре ещё нет; `open` — есть. */
  state: 'locked' | 'soon' | 'open';
}

export interface SpyBranchView {
  line: SpyLine;
  /** Опыт ветки, сотые. */
  xp: number;
  rank: number;
  /** Номер звания (1–5); 0 — звания нет (правило 4). */
  title: number;
  /** Порог следующего ранга; `null` — 5-й ранг (правило 3). */
  next: number | null;
  /** Доля пути к следующему рангу, 0–1; на 5-м ранге — 1. */
  fill: number;
  effects: SpyRankEffectView[];
  abilities: SpyAbilityView[];
}

export interface SpyDossierView {
  /** Сумма рангов — цифра портрета (правило 1). */
  sum: number;
  /** Звание шпиона: номер звания старшей ветки, 0 — нет (правило 4). */
  title: number;
  /** Ветка старшего звания; `null` — рангов нет. */
  titleLine: SpyLine | null;
  /** «Мастер на все руки» (правило 5). */
  allRounder: boolean;
  branches: SpyBranchView[];
}

const pct = (x: number): number => Math.round(x);

function branchOf(line: SpyLine, xp: number): SpyBranchView {
  const rank = spyRank(xp);
  const next = rank < SPY_MAX_RANK ? SPY_RANK_THRESHOLDS[rank]! : null;
  const from = rank > 0 ? SPY_RANK_THRESHOLDS[rank - 1]! : 0;
  const fill = next === null ? 1 : Math.max(0, Math.min(1, (xp - from) / (next - from)));
  return {
    line,
    xp,
    rank,
    title: rank,
    next,
    fill,
    effects: EFFECTS[line].map((effect) => ({
      effect,
      now: pct(PER_RANK[effect] * rank),
      perRank: pct(PER_RANK[effect]),
    })),
    abilities: SPY_ABILITY_RANKS.map((at) => ({
      rank: at,
      state: rank < at ? 'locked' : LIVE_ABILITIES.has(`${line}.${at}`) ? 'open' : 'soon',
    })),
  };
}

/** Правила 1–7: досье шпиона `spy`. */
export function spyDossier(spy: SpyGrowth): SpyDossierView {
  const xp = spyLineXp(spy);
  const branches = SPY_LINES.map((line) => branchOf(line, xp[line]));
  let top: SpyBranchView | null = null;
  for (const b of branches) if (b.rank > 0 && (!top || b.rank > top.rank)) top = b;
  return {
    sum: branches.reduce((n, b) => n + b.rank, 0),
    title: top?.title ?? 0,
    titleLine: top?.line ?? null,
    allRounder: branches.every((b) => b.rank >= SPY_ALL_ROUNDER_RANK),
    branches,
  };
}

/** Ранги веток, где они есть, — строка перебежчика и подобные короткие списки. */
export function spyRankList(spy: SpyGrowth): { line: SpyLine; rank: number }[] {
  return spyDossier(spy)
    .branches.filter((b) => b.rank > 0)
    .map((b) => ({ line: b.line, rank: b.rank }));
}

/** Новость о росте своего шпиона (правило 9). */
export interface SpyGrowthNews {
  key: 'log.spy.xp' | 'log.spy.rank-up';
  spyId: number;
  line: SpyLine;
  /** Опыт ветки после награды (для `log.spy.xp`). */
  xp: number;
  /** Сколько опыта принесло дело (для `log.spy.xp`). */
  gained: number;
  rank: number;
  /** Без тоста. */
  quiet: boolean;
}

const isLine = (x: unknown): x is SpyLine => typeof x === 'string' && (SPY_LINES as readonly string[]).includes(x);

/** Правило 9. `null` — событие не о росте шпиона игрока `me`. */
export function spyGrowthNews(type: string, p: Record<string, unknown>, me: string): SpyGrowthNews | null {
  if (p.owner !== me || typeof p.spyId !== 'number' || !isLine(p.line)) return null;
  const rank = typeof p.rank === 'number' ? p.rank : 0;
  if (type === 'espionage.rankUp')
    return { key: 'log.spy.rank-up', spyId: p.spyId, line: p.line, xp: 0, gained: 0, rank, quiet: false };
  if (type !== 'espionage.xp' || typeof p.xp !== 'number' || typeof p.gained !== 'number') return null;
  return { key: 'log.spy.xp', spyId: p.spyId, line: p.line, xp: p.xp, gained: p.gained, rank, quiet: true };
}
