/**
 * Разделы «Арсенала» хаба по образцу аукциона (макет владельца 2026-11-25): одна сетка
 * плиток, внизу ряд разделов, сверху поиск.
 *
 * 1. **Раздел — фильтр одной сетки, а не своя страница.** «Все» показывает всё подряд в
 *    порядке ряда разделов: карточки, модули по отсекам, корабли, герои, материалы. Каждый
 *    другой раздел — ровно один вид предметов. Карточки ускорения и ресурсов (TEC-5) живут
 *    в своей вкладке и во «Все» тоже (решение владельца 2026-11-25): это часть коллекции
 *    аккаунта, а не сырьё «Снабжения».
 * 2. **Поиск — по видимому имени**, без учёта регистра и разницы «е/ё», и сужает текущий
 *    раздел, а не сбрасывает его: игрок, который ищет «щит» в «Защите», хочет щиты.
 * 3. **Подробности следуют за разделом.** Открыт предмет, которого в разделе нет, —
 *    подробности переходят на первый предмет раздела, иначе справа висела бы карточка
 *    невидимого предмета.
 */

/** Ряд разделов слева направо. */
export const ARSENAL_CATEGORIES = [
  'all',
  'cards',
  'weapon',
  'defense',
  'utility',
  'hulls',
  'heroes',
  'materials',
  'skills',
] as const;
export type ArsenalCategory = (typeof ARSENAL_CATEGORIES)[number];

/** Вид предмета в сетке: модуль — по своему отсеку. */
export type ShelfKind = 'card' | 'weapon' | 'defense' | 'utility' | 'hull' | 'hero' | 'scientist' | 'skill' | 'material';

/** Порядок видов во «Все» — тот же, что у ряда разделов. */
const ORDER: readonly ShelfKind[] = [
  'card',
  'weapon',
  'defense',
  'utility',
  'hull',
  'hero',
  'scientist',
  'material',
  'skill',
];

const OF: Record<Exclude<ArsenalCategory, 'all'>, ShelfKind> = {
  cards: 'card',
  weapon: 'weapon',
  defense: 'defense',
  utility: 'utility',
  hulls: 'hull',
  heroes: 'hero',
  materials: 'material',
  skills: 'skill',
};

/** Правило 1: показывает ли раздел этот вид предметов. */
export function shelfShows(category: ArsenalCategory, kind: ShelfKind): boolean {
  return category === 'all' || OF[category] === kind || (category === 'heroes' && kind === 'scientist');
}

/** Строка раздела из разметки: незнакомая — «Все», а не пустой экран. */
export function parseCategory(raw: string | undefined): ArsenalCategory {
  return (ARSENAL_CATEGORIES as readonly string[]).includes(raw ?? '')
    ? (raw as ArsenalCategory)
    : 'all';
}

/** Ключ сравнения для поиска: регистр и «ё» не различаются, пробелы по краям не в счёт. */
export function searchKey(text: string): string {
  return text.trim().toLowerCase().replace(/ё/g, 'е');
}

/** Правило 2: подходит ли имя под запрос. Пустой запрос подходит всему. */
export function matchesSearch(name: string, query: string): boolean {
  const q = searchKey(query);
  return q === '' || searchKey(name).includes(q);
}

export interface ShelfEntry {
  kind: ShelfKind;
  id: string;
  name: string;
}

/** Что сетка рисует: предметы раздела под запросом, во «Все» — в порядке ряда разделов. */
export function shelfEntries(
  entries: readonly ShelfEntry[],
  category: ArsenalCategory,
  query: string,
): ShelfEntry[] {
  return ORDER.flatMap((kind) =>
    shelfShows(category, kind)
      ? entries.filter((e) => e.kind === kind && matchesSearch(e.name, query))
      : [],
  );
}

/** Правило 3: оставить открытый предмет или перейти на первый в разделе. `undefined` —
 *  в разделе ничего нет. */
export function keepOpen<T>(open: T | undefined, shown: readonly T[]): T | undefined {
  return open !== undefined && shown.includes(open) ? open : shown[0];
}
