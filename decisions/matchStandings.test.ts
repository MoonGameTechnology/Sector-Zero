import { describe, expect, it } from 'vitest';
import type { MatchLikesView } from '../packages/protocol/src/matchLikes';
import { likeCell, rankSeats, standingRows } from './matchStandings';

const DAY = 24 * 60 * 60 * 1000;

describe('таблица итогов партии', () => {
  it('место по очкам, а не по порядку снимка; счёт целый, провинции из снимка', () => {
    const scores = {
      p1: { total: 120.4, controlledPlanets: 4 },
      p2: { total: 300, controlledPlanets: 9 },
      p3: { total: 50 },
    };
    expect(rankSeats(scores)).toEqual(['p2', 'p1', 'p3']);
    const { rows, of, trimmed } = standingRows(scores, 'p1');
    expect(rows).toEqual([
      { seat: 'p2', place: 1, total: 300, provinces: 9, me: false },
      { seat: 'p1', place: 2, total: 120, provinces: 4, me: true },
      { seat: 'p3', place: 3, total: 50, provinces: 0, me: false },
    ]);
    expect(of).toBe(3);
    expect(trimmed).toBe(false);
  });

  it('большой матч: лидеры и соседи игрока, остальное не показано', () => {
    const scores = Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [`p${i + 1}`, { total: 2000 - i * 10 }]),
    );
    const mid = standingRows(scores, 'p7');
    expect(mid.rows.map((r) => r.place)).toEqual([1, 2, 3, 6, 7, 8]);
    expect(mid.trimmed).toBe(true);
    expect(mid.of).toBe(20);
    // Игрок рядом с лидерами — повторов нет.
    expect(standingRows(scores, 'p3').rows.map((r) => r.place)).toEqual([1, 2, 3, 4]);
    // Последний — без соседа снизу.
    expect(standingRows(scores, 'p20').rows.map((r) => r.place)).toEqual([1, 2, 3, 19, 20]);
  });
});

describe('колонка отметок', () => {
  const view: MatchLikesView = {
    open: true,
    remaining: 2,
    given: ['p2'],
    targets: ['p3'],
    cooldown: { p5: 10 * DAY },
    received: 3,
  };
  const now = DAY / 2;

  it('своя строка — сколько получено; отмеченный, доступный и на перезарядке', () => {
    expect(likeCell(view, 'p1', 'p1', now)).toEqual({ kind: 'received', n: 3 });
    expect(likeCell({ ...view, received: 0 }, 'p1', 'p1', now)).toEqual({ kind: 'none' });
    expect(likeCell(view, 'p2', 'p1', now)).toEqual({ kind: 'liked' });
    expect(likeCell(view, 'p3', 'p1', now)).toEqual({ kind: 'can' });
    // 9,5 дня — «через 10 д»: обещать раньше, чем откроется, нельзя.
    expect(likeCell(view, 'p5', 'p1', now)).toEqual({ kind: 'cooldown', days: 10 });
    // Бот, ИИ, не дававший приказов — пусто.
    expect(likeCell(view, 'p4', 'p1', now)).toEqual({ kind: 'none' });
  });

  it('отметки закрыты — кнопок и перезарядок нет, отмеченные остаются; нет данных — пусто', () => {
    const closed = { ...view, open: false };
    expect(likeCell(closed, 'p3', 'p1', now)).toEqual({ kind: 'none' });
    expect(likeCell(closed, 'p5', 'p1', now)).toEqual({ kind: 'none' });
    expect(likeCell(closed, 'p2', 'p1', now)).toEqual({ kind: 'liked' });
    expect(likeCell(null, 'p3', 'p1', now)).toEqual({ kind: 'none' });
    // Перезарядка уже прошла, а сервер ещё не перечитан — не «через 0 д».
    expect(likeCell(view, 'p5', 'p1', 11 * DAY)).toEqual({ kind: 'none' });
  });
});
