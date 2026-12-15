/**
 * Таблица «Итоги партии» на экране итогов (макет владельца 2026-12-02): кто на каком месте и
 * что стоит в колонке отметок у каждой строки.
 *
 * Почему так:
 *  — место считается по очкам, а не по порядку ключей в снимке: тот же порядок, что у строки
 *    «место N из M» в шапке, иначе шапка и таблица разошлись бы;
 *  — в большом матче (20 сторон) таблица не помещается на экран телефона, а игроку нужны две
 *    вещи: кто наверху и кто рядом с ним. Поэтому сверх `full` строк остаются лидеры и соседи
 *    игрока, а остальное — на поле боя;
 *  — кнопка «Отметить» стоит только там, где сервер разрешил отметку (`targets`): клиент не
 *    гадает, кто давал приказы и у кого перезарядка. Для перезарядки сервер называет момент,
 *    панель показывает целые дни вверх, чтобы «через 0 д» не обещало то, что ещё закрыто.
 */
import type { MatchLikesView } from '../packages/protocol/src/matchLikes';

export interface StandingRow {
  seat: string;
  place: number;
  total: number;
  provinces: number;
  me: boolean;
}

type Scores = Record<string, { total?: number; controlledPlanets?: number } | undefined>;

/** Сколько строк показывается целиком; больше — лидеры и соседи. */
export const STANDINGS_FULL = 6;
/** Лидеров в сокращённой таблице. */
const LEADERS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Стороны по очкам, лучшие первыми; равные — в порядке снимка. */
export function rankSeats(scores: Scores): string[] {
  return Object.keys(scores).sort((a, b) => (scores[b]?.total ?? 0) - (scores[a]?.total ?? 0));
}

/** Таблица: все стороны, а в матче больше `full` — лидеры и соседи игрока по месту. */
export function standingRows(
  scores: Scores,
  me: string,
  full = STANDINGS_FULL,
): { rows: StandingRow[]; of: number; trimmed: boolean } {
  const ranked = rankSeats(scores);
  const mine = ranked.indexOf(me);
  const keep =
    ranked.length <= full
      ? ranked.map((_, i) => i)
      : [...new Set([...Array(LEADERS).keys(), mine - 1, mine, mine + 1])]
          .filter((i) => i >= 0 && i < ranked.length)
          .sort((a, b) => a - b);
  const rows = keep.map((i) => {
    const seat = ranked[i]!;
    return {
      seat,
      place: i + 1,
      total: Math.round(scores[seat]?.total ?? 0),
      provinces: scores[seat]?.controlledPlanets ?? 0,
      me: seat === me,
    };
  });
  return { rows, of: ranked.length, trimmed: rows.length < ranked.length };
}

/** Что стоит в колонке отметок у строки. */
export type LikeCell =
  | { kind: 'received'; n: number }
  | { kind: 'liked' }
  | { kind: 'can' }
  | { kind: 'cooldown'; days: number }
  | { kind: 'none' };

export function likeCell(
  view: MatchLikesView | null,
  seat: string,
  me: string,
  now: number,
): LikeCell {
  if (!view) return { kind: 'none' };
  if (seat === me) return view.received > 0 ? { kind: 'received', n: view.received } : { kind: 'none' };
  if (view.given.includes(seat)) return { kind: 'liked' };
  if (!view.open) return { kind: 'none' };
  if (view.targets.includes(seat)) return { kind: 'can' };
  const until = view.cooldown?.[seat];
  return until !== undefined && until > now
    ? { kind: 'cooldown', days: Math.ceil((until - now) / DAY_MS) }
    : { kind: 'none' };
}
