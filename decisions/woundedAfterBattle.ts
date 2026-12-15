/**
 * Когда у игрока впервые появился раненый наземный отряд — миг для вставки о госпитале
 * (ревизия обучения 2026-11-20, этап 3).
 *
 * 1. **Раны наземных отрядов не проходят сами.** После боя выжившие гарнизон, плацдарм и
 *    десант держат свой `hp`, пока их не вылечит госпиталь (`combat.ts`, решение владельца
 *    2026-11-01). Стек, который бой не задел, пула `hp` не получает: раненый — тот, у кого он
 *    есть.
 * 2. **Смотрим только миры, где в этом пакете кончился наземный бой.** Обход всех миров
 *    карты на каждом пакете событий стоил бы кадра на карте на сто игроков, а рана без
 *    наземного боя не появляется.
 * 3. **Свои отряды на том мире — три места:** гарнизон своего мира, свой плацдарм на нём и
 *    десант своих флотов на его орбите (их и лечит госпиталь мира, `maintenance.ts`).
 */

interface Stack {
  readonly count: number;
  readonly hp?: number;
}

/** Срез мира, который нужен решению: миры с их отрядами и флоты с десантом. */
export interface WoundedWorld {
  readonly planets: Readonly<
    Record<
      string,
      | {
          readonly owner: string | null;
          readonly garrison: readonly Stack[];
          readonly beachheads?: readonly { readonly owner: string; readonly units: readonly Stack[] }[];
        }
      | undefined
    >
  >;
  readonly fleets: Readonly<
    Record<string, { readonly owner: string | null; readonly location: string | null; readonly landing?: readonly Stack[] } | undefined>
  >;
}

const wounded = (stacks: readonly Stack[] | undefined): boolean =>
  !!stacks?.some((s) => s.count > 0 && s.hp !== undefined);

/** Есть ли у `me` раненый наземный отряд на мире, где в пакете `events` кончился
 *  наземный бой (правила 1–3). */
export function woundedAfterGroundBattle(
  events: readonly { readonly type: string; readonly payload: unknown }[],
  state: WoundedWorld,
  me: string,
): boolean {
  for (const e of events) {
    if (e.type !== 'battle.resolved') continue;
    const p = e.payload as { phase?: unknown; location?: unknown };
    if (p.phase !== 'ground' || typeof p.location !== 'string') continue;
    const at = p.location;
    const planet = state.planets[at];
    if (planet?.owner === me && wounded(planet.garrison)) return true;
    if (wounded(planet?.beachheads?.find((b) => b.owner === me)?.units)) return true;
    for (const f of Object.values(state.fleets))
      if (f?.owner === me && f.location === at && wounded(f.landing)) return true;
  }
  return false;
}
