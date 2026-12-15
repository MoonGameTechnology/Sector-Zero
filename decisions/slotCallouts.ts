/**
 * Слоты-выноски на арте корпуса в окне производства (переделка окна, шаг 2; решение
 * владельца 2026-10-10 — форма «Выноска»): точка на корпусе, рядом плитка слота, их
 * соединяет линия. Арт кораблём не перекрывается. Рисует выноски хозяин окна; здесь —
 * где стоит точка и плитка каждого отсека.
 *
 * 1. **Точки принадлежат картинке, а не корпусу.** Ключ таблицы — имя арта
 *    (`data-ship-art`: `cruiser`, `heavyCruiser`…), потому что один арт могут делить
 *    несколько корпусов, а у другой фракции у того же корпуса другая картинка.
 * 2. **Координаты — проценты картинки 3:2**, а не окна: хозяин кладёт слой выносок ровно
 *    на картинку, и точка остаётся на той же детали корабля при любом размере окна.
 * 3. **Отсек занимает точку своего типа** (оружие — у башни, защита — у брони), по порядку
 *    отсеков ядра (`loadoutBays`). Отсеку, которому своей точки не хватило, достаётся
 *    свободная точка любого типа: арт, общий с корпусом другой раскладки, выноски не теряет.
 * 4. **Точек меньше, чем отсеков, — выносок нет вовсе** (`null`), а не часть на картинке и
 *    часть в списке. Отсеки остаются списком под артом, как на арте без точек (рой, пираты).
 * 5. **Точек хватает на все отсеки, какие корпус может получить**, а не только на слоты
 *    каталога: звёзды корабля Сектора Зеро открывают слоты до `maxSlots`, звёзды героя —
 *    отсеки его корабля. Раньше точек было ровно под каталог, и купленный слот сбрасывал
 *    плитки с арта в список (замечание владельца 2026-10-12). Сторож — тест рядом: корпус
 *    игрока, которому точек не хватит, роняет гейт.
 */

/** Тип отсека — как в данных корпуса (`slots`). */
export type SlotType = 'weapon' | 'defense' | 'utility' | 'universal';

/** Точка `a` на корпусе и место `t` плитки рядом, в процентах картинки [x, y]. */
export interface SlotAnchor {
  readonly type: SlotType;
  readonly a: readonly [number, number];
  readonly t: readonly [number, number];
}

/** Выноска отсека: та же пара точек, без предпочтённого типа. */
export interface SlotCallout {
  readonly a: readonly [number, number];
  readonly t: readonly [number, number];
}

/**
 * Точки на артах корпусов, которые строит окно производства. Сняты по сетке поверх самих
 * картинок (768×512) при сборке макета окна, 2026-10-10; точки слотов за звёзды — там же,
 * 2026-10-12, плитки поставлены на фон, а не на корпус. Сначала идут точки слотов каталога:
 * купленный слот добавляет плитку, а стоявшие остаются на своих местах. Новый арт без строки
 * здесь показывает отсеки списком — правило 4.
 */
export const SLOT_ANCHORS: Readonly<Record<string, readonly SlotAnchor[]>> = {
  cruiser: [
    { type: 'weapon', a: [72, 21], t: [55, 9] },
    { type: 'defense', a: [47, 74], t: [72, 87] },
    { type: 'utility', a: [42, 31], t: [17, 19] },
    // Слоты за звёзды корабля (Сектор Зеро): до `maxSlots` отсеков.
    { type: 'weapon', a: [81, 28], t: [91, 53] },
    { type: 'defense', a: [17, 51], t: [8, 44] },
    { type: 'utility', a: [52, 33], t: [36, 10] },
  ],
  heavyCruiser: [
    { type: 'universal', a: [45, 31], t: [14, 15] },
    { type: 'universal', a: [69, 23], t: [33, 8] },
    { type: 'universal', a: [52, 66], t: [71, 88] },
    { type: 'universal', a: [87, 14], t: [91, 64] },
    // Слоты за звёзды корабля (Сектор Зеро): до `maxSlots` отсеков.
    { type: 'defense', a: [75, 60], t: [88, 88] },
    { type: 'utility', a: [15, 64], t: [8, 87] },
  ],
  frigate: [
    { type: 'defense', a: [34, 73], t: [60, 86] },
    { type: 'utility', a: [52, 32], t: [30, 12] },
    { type: 'utility', a: [81, 20], t: [86, 55] },
    { type: 'utility', a: [17, 56], t: [9, 31] },
    // Слоты за звёзды корабля (Сектор Зеро): до `maxSlots` отсеков.
    { type: 'weapon', a: [73, 18], t: [57, 10] },
    { type: 'defense', a: [72, 51], t: [88, 82] },
  ],
  scout: [
    { type: 'utility', a: [60, 30], t: [30, 14] },
    // Слоты за звёзды корабля (Сектор Зеро): до `maxSlots` отсеков.
    { type: 'weapon', a: [64, 47], t: [85, 56] },
    { type: 'weapon', a: [46, 29], t: [13, 27] },
    { type: 'defense', a: [17, 62], t: [10, 88] },
    { type: 'defense', a: [33, 73], t: [44, 90] },
    { type: 'utility', a: [55, 72], t: [70, 82] },
  ],
  picketFrigate: [
    { type: 'defense', a: [34, 74], t: [60, 87] },
    { type: 'utility', a: [38, 22], t: [11, 14] },
    { type: 'utility', a: [75, 49], t: [87, 73] },
    // Слоты за звёзды корабля (Сектор Зеро): до `maxSlots` отсеков.
    { type: 'weapon', a: [73, 18], t: [52, 11] },
    { type: 'weapon', a: [17, 57], t: [8, 38] },
    { type: 'defense', a: [60, 47], t: [62, 63] },
  ],
  transport: [
    { type: 'defense', a: [42, 30], t: [15, 16] },
    { type: 'defense', a: [60, 62], t: [79, 85] },
    { type: 'utility', a: [24, 72], t: [11, 89] },
    // Слоты за звёзды корабля (Сектор Зеро): до `maxSlots` отсеков.
    { type: 'weapon', a: [55, 22], t: [34, 12] },
    { type: 'utility', a: [88, 40], t: [92, 60] },
    { type: 'weapon', a: [47, 79], t: [62, 86] },
  ],
  fighter: [
    { type: 'weapon', a: [84, 12], t: [88, 42] },
    // Слоты за звёзды корабля (Сектор Зеро): до `maxSlots` отсеков.
    { type: 'weapon', a: [19, 21], t: [8, 12] },
    { type: 'weapon', a: [74, 78], t: [83, 66] },
    { type: 'defense', a: [40, 30], t: [28, 12] },
    { type: 'utility', a: [60, 24], t: [48, 12] },
    { type: 'defense', a: [15, 66], t: [18, 88] },
  ],
  strikeCraft: [
    { type: 'weapon', a: [38, 64], t: [20, 90] },
    // Слоты за звёзды корабля (Сектор Зеро): до `maxSlots` отсеков.
    { type: 'weapon', a: [22, 57], t: [8, 36] },
    { type: 'defense', a: [36, 30], t: [24, 12] },
    { type: 'utility', a: [80, 48], t: [89, 64] },
    { type: 'defense', a: [64, 76], t: [73, 88] },
    { type: 'utility', a: [24, 38], t: [8, 12] },
  ],
  heavyStriker: [
    { type: 'weapon', a: [35, 63], t: [19, 90] },
    // Слоты за звёзды корабля (Сектор Зеро): до `maxSlots` отсеков.
    { type: 'weapon', a: [22, 58], t: [8, 36] },
    { type: 'defense', a: [36, 28], t: [24, 12] },
    { type: 'utility', a: [82, 62], t: [90, 76] },
    { type: 'defense', a: [64, 76], t: [72, 88] },
    { type: 'utility', a: [22, 36], t: [8, 12] },
  ],
  // Корабль героя (подготовка Сектора Зеро, 2026-10-11): пять точек — на 1★ три отсека,
  // звёзды героя добавляют защиту и оружие (`HERO_SHIP_STAR_SLOTS`).
  flagshipCommand: [
    { type: 'weapon', a: [74, 24], t: [64, 9] },
    { type: 'weapon', a: [55, 38], t: [92, 47] },
    { type: 'defense', a: [33, 33], t: [8, 76] },
    { type: 'defense', a: [65, 63], t: [72, 89] },
    { type: 'utility', a: [47, 47], t: [29, 12] },
  ],
  flagshipAssault: [
    { type: 'weapon', a: [68, 26], t: [64, 9] },
    { type: 'weapon', a: [79, 32], t: [92, 47] },
    { type: 'defense', a: [25, 66], t: [8, 76] },
    { type: 'defense', a: [45, 59], t: [72, 89] },
    { type: 'utility', a: [58, 38], t: [29, 12] },
  ],
  flagshipBastion: [
    { type: 'weapon', a: [63, 34], t: [64, 9] },
    { type: 'weapon', a: [32, 64], t: [92, 47] },
    { type: 'defense', a: [21, 42], t: [8, 76] },
    { type: 'defense', a: [70, 62], t: [72, 89] },
    { type: 'utility', a: [46, 50], t: [29, 12] },
  ],
  flagshipRaider: [
    { type: 'weapon', a: [81, 22], t: [64, 9] },
    { type: 'weapon', a: [65, 37], t: [92, 47] },
    { type: 'defense', a: [36, 59], t: [8, 76] },
    { type: 'defense', a: [51, 63], t: [72, 89] },
    { type: 'utility', a: [47, 44], t: [29, 12] },
  ],
  dreadnought: [
    { type: 'weapon', a: [67, 15], t: [40, 8] },
    { type: 'weapon', a: [81, 36], t: [93, 14] },
    { type: 'defense', a: [58, 66], t: [72, 88] },
    { type: 'defense', a: [41, 80], t: [50, 96] },
    { type: 'utility', a: [45, 31], t: [18, 18] },
  ],
  // Десантный челнок своих слотов не несёт — все пять открывают звёзды корабля.
  dropship: [
    { type: 'weapon', a: [23, 40], t: [9, 60] },
    { type: 'defense', a: [83, 28], t: [85, 12] },
    { type: 'utility', a: [47, 46], t: [33, 86] },
    { type: 'weapon', a: [20, 62], t: [9, 84] },
    { type: 'defense', a: [60, 18], t: [69, 12] },
  ],
};

/**
 * Выноски для отсеков корпуса на арте `art`, по одной на отсек в его порядке; `null` —
 * рисовать их не на чем (арта нет, у арта нет точек или точек меньше, чем отсеков).
 */
export function slotCallouts(
  art: string | undefined,
  bays: readonly { readonly type: string }[],
): SlotCallout[] | null {
  const anchors = art === undefined ? undefined : SLOT_ANCHORS[art];
  if (!anchors || bays.length === 0 || bays.length > anchors.length) return null;
  const free = anchors.map(() => true);
  const take = (i: number): SlotCallout => {
    free[i] = false;
    return { a: anchors[i]!.a, t: anchors[i]!.t };
  };
  // Сначала каждый отсек ищет точку своего типа; оставшимся — первая свободная (правило 3).
  const picked: (SlotCallout | null)[] = bays.map((b) => {
    const i = anchors.findIndex((p, k) => free[k] && p.type === b.type);
    return i < 0 ? null : take(i);
  });
  return picked.map((c) => c ?? take(free.indexOf(true)));
}
