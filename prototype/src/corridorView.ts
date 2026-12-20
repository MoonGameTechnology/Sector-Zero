/** Видимость коридора и срок по состоянию карты. Ступень прохода и ранг навыка независимы. */
import { isCorridorEdge } from '../../packages/shared-core/src/state/corridor';
import type { GameState } from '../../packages/shared-core/src/index';

export interface CorridorLine {
  laneId: string;
  from: string;
  to: string;
  /** Ступень: 1 — одноразовый, 2 — временный, 3 — общий. */
  tier: number;
  /** Мой ли это коридор (свой и чужой красятся по-разному). */
  mine: boolean;
  /** Пара узлов соединена только коридорами. Иначе подсвечиваем существующую дорогу. */
  passage: boolean;
  /** Пульсация одноразового прохода. */
  blink: boolean;
  /** Сколько миллисекунд осталось, или `null` — когда таймера НЕ должно быть. */
  msLeft: number | null;
}

/**
 * Коридоры, которые стоит нарисовать прямо сейчас.
 *
 * `visible` — фог-гейт: чужой коридор показывается только если ОБА его конца опознаны.
 * Иначе оверлей выдавал бы позицию чужого героя и его планы — то самое раскрытие,
 * которое мы вычищали в сводке.
 */
export function corridorLines(
  state: GameState,
  me: string,
  now: number,
  visible: (planetId: string) => boolean,
): CorridorLine[] {
  const out: CorridorLine[] = [];
  for (const lane of state.tempLanes ?? []) {
    const tier = lane.tier ?? 1;
    const mine = lane.owner === me;
    if (!mine && !(visible(lane.from) && visible(lane.to))) continue;
    out.push({
      laneId: lane.id,
      from: lane.from,
      to: lane.to,
      tier,
      mine,
      passage: isCorridorEdge(state, lane.from, lane.to),
      blink: tier === 1,
      // У одноразового таймера нет по определению: он закрывается прибытием, а не
      // часами. Срок в состоянии у него всё равно стоит (страховка от утечки лейна),
      // но показывать его игроку — врать.
      msLeft: tier === 1 ? null : Math.max(0, lane.expiresAt - now),
    });
  }
  out.sort((a, b) => (a.laneId < b.laneId ? -1 : a.laneId > b.laneId ? 1 : 0));
  return out;
}
