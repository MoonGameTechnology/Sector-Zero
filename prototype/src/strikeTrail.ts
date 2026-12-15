/**
 * ВЫЛЕТ НА КАРТЕ (остаток SHU-3.1) — где сейчас летящая эскадра и по какой линии.
 *
 * Первая половина кирпича дала игроку ангар и прицел, но САМ ВЫЛЕТ оставался невидим:
 * `state.strikes` не читал в прототипе никто. Игрок отправлял удар и узнавал исход из
 * журнала — не видя ни пути, ни того, что машины ещё в воздухе. Здесь живут решения
 * трассы; рисование (канва) — у наложений карты `mapOverlays.ts`, как у маршрутов флотов.
 *
 * 1. **Трасса только у своего.** `visibleState` снимает чужие `strikes` целиком, а соло
 *    гоняет ПОЛНОЕ состояние и обязано повторить серверный фильтр сам — правило 5
 *    `eventVisibility.ts`. Покажи соло больше, чем сеть, и игрок выучит неверную картину
 *    мира. Чужая эскадра в обзоре видна, но не трассой: в полёте — значком по курсу из
 *    `sortiesSeenBy` ядра (`drawSeenSorties`), висящий патруль — кругом и составом из
 *    `patrolsSeenBy` (SHU-6.10, `drawSeenPatrols`). Под одним радаром — отметкой `air`.
 * 2. **Концы берутся ЖИВЫЕ, а не из снимка.** База — её нынешняя точка: носитель волен
 *    уйти, пока челноки летят, и ядро на обратной ноге меряет путь ровно так же
 *    (`basePosition` в момент разворота). Дальний конец — `strike.to`: у удара по МИРУ
 *    это снимок, снятый на вылете (мир не двигается), у ПОГОНИ за флотом (SHU-4.4) —
 *    живой прицел, который ядро правит каждым пересчётом.
 * 2а. **У погони начало отрезка не база, а `strike.at`** — точка последнего пересчёта.
 *    Курс правится на ходу, поэтому «база → цель» нарисовало бы прямую туда, где эскадра
 *    никогда не была. Ту же развилку и по той же причине держит `strikePosition` ядра:
 *    оборона стреляет по той же точке, которую видит игрок.
 * 3. **Ход идёт по ВРЕМЕНИ МИРА** (`state.time`), а не по часам кадра: то же время, по
 *    которому ядро назначило прибытие, — иначе значок разъедется с моментом удара.
 * 4. **Нулевая длительность не делит на ноль**: вылет, которому ядро дало срок в один
 *    тик, стоит в конце пути, а не в NaN.
 * 5. **Нога решает НАПРАВЛЕНИЕ.** `out` идёт база → цель, `back` — цель → база. Без
 *    разворота значок на обратной ноге полз бы вспять: доля пройденного времени у обеих
 *    ног считается от своего `departedAt`. Висящий ПАТРУЛЬ (`patrol`, SHU-6.2) никуда не
 *    идёт: его нога — точка патруля, и значок стоит над ней, где его бьёт и ядро.
 * 6. **Погибший корабль — там, где его видели последним.** Носитель или корабль, к
 *    которому шёл перелёт (SHU-6.4), сбит, пока эскадра летела: ядро ведёт её к
 *    последней точке корабля (`baseAt`, его `homePosition`) и там решает, где сесть, —
 *    трасса идёт туда же (`strikeHome`). Нет ни базы, ни её последней точки — трассы
 *    нет: рисовать линию в никуда нечестно, у неё не будет второго конца.
 */
import type { ShuttleStrike, StrikeBase, UnitStack } from '../../packages/shared-core/src/index';

/** База вылета размеченным адресом — как у прицела из ангара. */
export function strikeFrom(st: ShuttleStrike): { planetId: string } | { fleetId: string } {
  return st.base.kind === 'planet' ? { planetId: st.base.id } : { fleetId: st.base.id };
}

/** Точка на карте (мировые координаты). */
export interface XY {
  x: number;
  y: number;
}

/** Где сейчас база вылета. Передаётся снаружи: положение носителя в пути интерполирует
 *  рисующий (`fleetPos`), и второй копии этой математики здесь не нужно. */
export type BasePos = (base: StrikeBase) => XY | null;

/** Одна трасса: отрезок и значок эскадры на нём. */
export interface StrikeTrail {
  id: string;
  /** Начало ноги — с учётом разворота (правило 5). */
  from: XY;
  /** Конец ноги. */
  to: XY;
  /** Где эскадра в эту секунду. */
  at: XY;
  leg: ShuttleStrike['leg'];
  arrivesAt: number;
  attack?: true;
  patrolRadius?: number;
  /** Сколько бортов идёт — подпись значка. */
  machines: number;
  /** Own, already visibility-filtered hulls for the shared map silhouette resolver. */
  units: readonly UnitStack[];
  /** id эскадры: позывной значка строится из него той же функцией, что имя карточки в
   *  порту, — одно соединение зовётся на карте и в панели одинаково. */
  squadronId: string;
}

/** Доля пройденного пути в [0,1] (правила 3–4). */
export function strikeProgress(strike: ShuttleStrike, now: number): number {
  const span = strike.arrivesAt - strike.departedAt;
  if (span <= 0) return 1;
  const k = (now - strike.departedAt) / span;
  return k < 0 ? 0 : k > 1 ? 1 : k;
}

/**
 * КОНЦЫ НОГИ, по которой идёт вылет: `[откуда, куда]` с учётом разворота (правило 5) и
 * якоря погони (правило 2а). Отдельной функцией, потому что читателей ДВА — трасса ниже
 * и вспышка зенитного залпа в `main.ts`, которой нужна точка одного вылета. Две копии
 * этих двух строк разъехались бы ровно там, где их разъезд не виден: залп рисовался бы
 * по призраку старого курса, пока трасса идёт по живому.
 */
export function strikeLeg(
  strike: Pick<ShuttleStrike, 'leg' | 'to' | 'at'>,
  home: XY,
): [XY, XY] {
  if (strike.leg === 'back') return [strike.to, home];
  if (strike.leg === 'patrol') return [strike.to, strike.to];
  return [strike.at ?? home, strike.to];
}

/** Где для вылета ДОМ — база, к которой он вернётся, а у погибшего корабля последняя
 *  точка, где его видели (правило 6). Читателей два, как у `strikeLeg`: трасса и вспышки
 *  огня по вылету в `main.ts`. */
export function strikeHome(
  strike: Pick<ShuttleStrike, 'base' | 'baseAt'>,
  basePos: BasePos,
): XY | null {
  return basePos(strike.base) ?? strike.baseAt ?? null;
}

/** Точка на отрезке по доле пути. */
function lerp(a: XY, b: XY, k: number): XY {
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

/** Трассы, которые карта имеет право показать этому игроку. */
export function strikeTrails(
  strikes: readonly ShuttleStrike[] | undefined,
  opts: { me: string; now: number; basePos: BasePos; hostileLanding?: (id: string) => boolean },
): StrikeTrail[] {
  const out: StrikeTrail[] = [];
  for (const st of strikes ?? []) {
    if (st.owner !== opts.me) continue; // правило 1
    const home = strikeHome(st, opts.basePos); // правила 2 и 6
    if (!home) continue; // правило 6
    const [from, to] = strikeLeg(st, home); // правила 5 и 2а
    const k = strikeProgress(st, opts.now);
    const attack = st.leg === 'out' && (st.target.kind === 'fleet' ||
      (st.target.kind === 'planet' && (!st.cargo?.length || opts.hostileLanding?.(st.target.id))));
    out.push({
      id: st.id,
      from,
      to,
      at: lerp(from, to, k),
      leg: st.leg,
      ...(attack ? { attack: true as const } : {}),
      arrivesAt: st.arrivesAt,
      ...(st.leg === 'patrol' && st.patrol ? { patrolRadius: st.patrol.radius } : {}),
      machines: st.units.reduce((n: number, u) => n + Math.max(0, u.count), 0),
      units: st.units,
      squadronId: st.squadronId,
    });
  }
  return out;
}
