/**
 * ПРИКАЗ, КОТОРЫЙ ЕСТЬ, НО СЕЙЧАС НЕ ПРОЙДЁТ (заказ владельца 2026-11-26: «когда механика
 * позволяет что-то выполнить, но какие-то условия мешают, кнопку нужно видеть, помеченной,
 * и чтобы вылезала памятка, что за условия блокируют действие»).
 *
 * У каждой кнопки приказа три состояния, и решает их одна функция на место, а не разметка:
 *
 * 1. **Скрыта** (`null`) — приказа у объекта нет вообще: у эскадры без ракет нет «Пуска»,
 *    одиночку не делят, патруль не умеет машина без радиуса. Показывать такую кнопку значило
 *    бы обещать механику, которой у объекта нет.
 * 2. **Готова** (`READY`) — ядро примет приказ сейчас.
 * 3. **Заблокирована** (`{ key, vars }`) — приказ у объекта есть, но мешает условие, которое
 *    игрок может снять: заправка, бой, нет места в трюме, носителей у мира два. Кнопка видна,
 *    помечена, а нажатие называет причину — ключ локали и числа к нему.
 *
 * Порядок проверок — от того, что игрок исправит быстрее или что объясняет больше: бой базы
 * раньше заправки (после боя заправка всё равно идёт), «нет места» раньше чисел.
 *
 * Здесь только решение: ни DOM, ни текста — ключ и числа, текст в `/localization`.
 */

/** Почему приказ сейчас не пройдёт: ключ локали и подстановки. */
export interface OrderWhy {
  key: string;
  vars?: Record<string, number | string>;
}

/** Приказ готов. */
export const READY = 'ready' as const;

/** Скрыт (`null`), готов (`READY`) или заблокирован с причиной. */
export type OrderGate = null | typeof READY | OrderWhy;

const why = (key: string, vars?: OrderWhy['vars']): OrderWhy => (vars ? { key, vars } : { key });

/** Заблокирован ли приказ (а не скрыт и не готов). */
export function isBlocked(gate: OrderGate): gate is OrderWhy {
  return gate !== null && gate !== READY;
}

/** Что известно о базе эскадры на стоянке. `refuelLeft` — оставшийся срок заправки
 *  СТРОКОЙ (её форматирует вызывающий), `null` — заправлена. */
export interface ParkedBase {
  /** Ракетная эскадра: пускается, а не вылетает, и не заправляется. */
  missiles: boolean;
  /** База (мир или носитель) в бою. */
  baseBattle: boolean;
  refuelLeft: string | null;
}

/** Что мешает вылету с этой базы; `null` — ничего. Общее для удара, патруля, перелёта. */
function departureBlock(b: ParkedBase): OrderWhy | null {
  if (b.baseBattle) return why('order.why.base-battle');
  if (!b.missiles && b.refuelLeft !== null) return why('order.why.refuel', { time: b.refuelLeft });
  return null;
}

/** Всё, что карточка эскадры на стоянке знает о своих приказах. */
export interface ParkedFacts extends ParkedBase {
  /** Машина умеет патрулировать (есть радиус и срок). */
  patrolKind: boolean;
  /** На борту наземный десант — с ним в патруль не уходят. */
  cargo: boolean;
  /** Сколько своих баз, куда эскадра может перелететь. */
  relocateSpots: number;
  /** Сколько машин в эскадре. */
  machines: number;
  /** На борту десант разных родов — отделить один борт нельзя. */
  mixedCargo: boolean;
  /** Сколько других эскадр того же рода на этой базе. */
  mergePartners: number;
  /** Из них уже заправленных. */
  mergeReady: number;
}

/** Ворота приказов эскадры на стоянке. */
export interface ParkedGates {
  strike: OrderGate;
  patrol: OrderGate;
  relocate: OrderGate;
  launch: OrderGate;
  split: OrderGate;
  merge: OrderGate;
}

export function parkedSquadronGates(f: ParkedFacts): ParkedGates {
  const go = departureBlock(f);
  const flies = !f.missiles;
  return {
    strike: flies ? go ?? READY : null,
    patrol: flies && f.patrolKind ? go ?? (f.cargo ? why('order.why.patrol-cargo') : READY) : null,
    relocate: flies
      ? go ?? (f.relocateSpots > 0 ? READY : why('order.why.no-base'))
      : null,
    launch: f.missiles ? go ?? READY : null,
    // Одиночку не делят: из одной машины второй эскадры не выйдет — приказа нет.
    split: f.machines > 1 ? (f.mixedCargo ? why('order.why.mixed-cargo') : READY) : null,
    // Сливать не с кем — приказа нет; есть с кем, но все заправляются — блок.
    merge:
      f.mergePartners > 0
        ? go ?? (f.mergeReady > 0 ? READY : why('order.why.partners-refuel'))
        : null,
  };
}

/** Перегрузка эскадры из порта мира на свой носитель у этого мира. */
export interface LoadFacts {
  /** Свои носители у мира (с ангаром), какие бы ни были. */
  carriers: number;
  /** Единственный носитель в бою. */
  carrierBattle: boolean;
  /** Единственный носитель в пути. */
  carrierMoving: boolean;
  /** Сколько мест нужно эскадре и сколько свободно у носителя. */
  need: number;
  free: number;
}

/** «На борт»: нет носителя у мира — приказа нет; иначе готов или заблокирован. */
export function loadGate(f: LoadFacts): OrderGate {
  if (f.carriers === 0) return null;
  if (f.carriers > 1) return why('order.why.many-carriers', { n: f.carriers });
  if (f.carrierBattle) return why('order.why.carrier-battle');
  if (f.carrierMoving) return why('order.why.carrier-moving');
  if (f.free < f.need) return why('order.why.no-room', { need: f.need, free: f.free });
  return READY;
}

/** Выгрузка эскадры с носителя в порт мира. */
export interface UnloadFacts {
  battle: boolean;
  moving: boolean;
  /** Носитель стоит у своего мира. */
  atOwnWorld: boolean;
  /** У мира есть порт (ангар). */
  port: boolean;
}

/** «В порт»: у эскадры на носителе приказ есть всегда; мешают бой, путь и место стоянки. */
export function unloadGate(f: UnloadFacts): OrderGate {
  if (f.battle) return why('order.why.carrier-battle');
  if (f.moving) return why('order.why.carrier-moving');
  if (!f.atOwnWorld) return why('order.why.not-own-world');
  if (!f.port) return why('order.why.no-port');
  return READY;
}

/** Эскадра в воздухе. */
export interface AloftFacts {
  returning: boolean;
  patrolKind: boolean;
  cargo: boolean;
  relocateSpots: number;
  canSplit: boolean;
}

export interface AloftGates {
  strike: OrderGate;
  patrol: OrderGate;
  relocate: OrderGate;
  split: OrderGate;
  recall: OrderGate;
}

/** Повернувшая домой не бьёт и не отзывается (уже летит домой), но кнопки видны с причиной. */
export function aloftSquadronGates(f: AloftFacts): AloftGates {
  const back = f.returning ? why('order.why.returning') : null;
  return {
    strike: back ?? READY,
    patrol: f.patrolKind ? back ?? (f.cargo ? why('order.why.patrol-cargo') : READY) : null,
    relocate: f.relocateSpots > 0 ? READY : why('order.why.no-base'),
    split: f.canSplit ? READY : null,
    recall: back ?? READY,
  };
}

/** Кнопки ряда в порядке показа: готовые раньше заблокированных (стабильно внутри групп) —
 *  на телефоне видны первые две, и рабочий приказ не должен уехать под «Ещё». */
export function readyFirst<T>(items: readonly T[], blocked: (item: T) => boolean): T[] {
  return [...items.filter((i) => !blocked(i)), ...items.filter((i) => blocked(i))];
}
