/**
 * Приказ флоту, который грузит или выгружает десант (жалоба владельца 2026-10-17).
 *
 * Вылет снимает идущую погрузку (`army.ts`: улёт — кнопка «отменить»), и раньше это
 * случалось молча по любому приказу: игрок жал «лететь», а час погрузки пропадал. Теперь
 * такой приказ сперва спрашивает, что делать: поставить его в план флота ПОСЛЕ погрузки
 * или сбросить погрузку и лететь сразу.
 *
 * 1. **Занят тот, у кого есть ЗАЯВКА** — погрузка или выгрузка (`fleet.loading` /
 *    `fleet.unloading`). Обе снимаются вылетом одинаково, поэтому и спрашивают одинаково.
 * 2. **Свободные флоты выбора не ждут ответа.** Окно касается только занятых: остальные
 *    уходят по приказу сразу, как и без окна.
 * 3. **«После погрузки» — шаг плана флота, а не память вкладки.** План (`order.chain`)
 *    гонит хост, и его драйвер ждёт, пока флот свободен, а флот с заявкой не свободен
 *    (`fleetIdle`). Так отложенный приказ переживает закрытую вкладку и офлайн.
 * 4. **Уже составленный план не теряется:** новый приказ встаёт ПЕРЕД ним, как и прямой
 *    приказ флоту, после которого план возобновляется. Длина режется по пределу ядра.
 * 5. **Точку на лейне в план не поставить** — шаг плана умеет только мир. Для такого
 *    приказа остаётся выбор «сбросить и лететь».
 * 6. **Сколько ждать — по самой поздней заявке**, округлённо вверх до минуты: окно
 *    не должно обещать «0 мин», пока погрузка ещё идёт.
 * 7. **Высадка штурмом — тоже заявка** (заказ владельца 2026-11-01: «отмена высадки — так
 *    же, как с погрузкой»). Вылет её отменяет, десант остаётся на борту, поэтому приказ
 *    спрашивает так же. Окно говорит о ВЫСАДКЕ, если высаживается хоть один флот выбора:
 *    из двух отмен она дороже — полтора часа под огнём ПКО, а не час у своего мира.
 * 8. **Переоснащение героя в столице — тоже заявка** (резолюция владельца 2026-12-09, HPR-1.6.1:
 *    «надо как с погрузкой»). Вылет её снимает и возвращает цену, «после переоснащения» ждёт
 *    конца. Окно говорит о ПЕРЕОСНАЩЕНИИ, если занятые только им и заняты — без погрузки и
 *    высадки, у которых слова свои.
 */
import type { ChainStep } from '../packages/shared-core/src/index';

/** Флот в том виде, в каком его различает окно: только заявки. */
export interface LoadingFleetLike {
  id: string;
  loading?: readonly { doneAt: number }[];
  aircraftLoading?: readonly { doneAt: number }[];
  unloading?: readonly { doneAt: number }[];
  /** Идущая высадка штурмом (правило 7). */
  assaultLanding?: { doneAt: number };
  /** Идущее переоснащение корабля героя (правило 8). */
  refit?: { doneAt: number };
}

/** Ждёт ли флот конца погрузки, выгрузки или высадки (правила 1, 7). */
export function isLoadingBusy(f: LoadingFleetLike): boolean {
  return !!f.aircraftLoading?.length || (f.loading?.length ?? 0) > 0 || (f.unloading?.length ?? 0) > 0 || !!f.assaultLanding || !!f.refit;
}

/** Разбор выбора: кого спросить, кто летит сразу, сколько минут ждать, высаживается ли
 *  кто-то из занятых и заняты ли они одним переоснащением (правила 2, 6, 7, 8). */
export function splitByLoading(
  fleets: readonly LoadingFleetLike[],
  now: number,
): { busy: string[]; free: string[]; minutesLeft: number; landing: boolean; refit: boolean } {
  const busy: string[] = [];
  const free: string[] = [];
  let doneAt = now;
  let landing = false;
  let refit = false;
  let cargo = false;
  for (const f of fleets) {
    if (!isLoadingBusy(f)) {
      free.push(f.id);
      continue;
    }
    busy.push(f.id);
    const claims = [...(f.loading ?? []), ...(f.aircraftLoading ?? []), ...(f.unloading ?? [])];
    if (claims.length) cargo = true;
    for (const c of claims) doneAt = Math.max(doneAt, c.doneAt);
    if (f.refit) {
      refit = true;
      doneAt = Math.max(doneAt, f.refit.doneAt);
    }
    if (f.assaultLanding) {
      landing = true;
      doneAt = Math.max(doneAt, f.assaultLanding.doneAt);
    }
  }
  return {
    busy,
    free,
    minutesLeft: busy.length ? Math.max(1, Math.ceil((doneAt - now) / 60_000)) : 0,
    landing,
    refit: refit && !cargo && !landing,
  };
}

/** Приказ, который окно умеет отложить: курс в мир или штурм мира. */
export type DeferredOrder = { kind: 'move'; to: string } | { kind: 'assault'; to: string };

/** План флота с отложенным приказом во главе (правила 3–4). `max` — предел шагов ядра. */
export function afterLoadSteps(
  order: DeferredOrder,
  existing: readonly ChainStep[],
  max: number,
): ChainStep[] {
  const head: ChainStep[] =
    order.kind === 'assault'
      ? [{ kind: 'move', to: order.to }, { kind: 'assault' }]
      : [{ kind: 'move', to: order.to }];
  return [...head, ...existing].slice(0, max);
}
