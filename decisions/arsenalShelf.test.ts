import { describe, expect, it } from 'vitest';
import {
  ARSENAL_CATEGORIES,
  keepOpen,
  matchesSearch,
  parseCategory,
  shelfEntries,
  shelfShows,
  type ShelfEntry,
} from './arsenalShelf';

const entries: ShelfEntry[] = [
  { kind: 'material', id: 'ferro', name: 'Ферросплавы' },
  { kind: 'skill', id: 'scan', name: 'Сканирование' },
  { kind: 'hero', id: 'commander', name: 'Командир' },
  { kind: 'hull', id: 'cruiser', name: 'Крейсер' },
  { kind: 'defense', id: 'heavy', name: 'Тяжёлый щит' },
  { kind: 'weapon', id: 'targeting', name: 'Система наведения' },
  { kind: 'card', id: 'speed', name: 'Ускорение 1 ч' },
  { kind: 'utility', id: 'cargo', name: 'Грузовой отсек' },
];

describe('разделы арсенала', () => {
  it('«Все» идёт в порядке ряда разделов: карточки первыми, материалы последними', () => {
    expect(shelfEntries(entries, 'all', '').map((e) => e.id)).toEqual([
      'speed',
      'targeting',
      'heavy',
      'cargo',
      'cruiser',
      'commander',
      'ferro',
      'scan',
    ]);
  });

  it('каждый раздел — один вид предметов, карточки и во «Все», и в своей вкладке', () => {
    for (const c of ARSENAL_CATEGORIES.filter((c) => c !== 'all'))
      expect(shelfEntries(entries, c, '')).toHaveLength(1);
    expect(shelfShows('cards', 'card')).toBe(true);
    expect(shelfShows('all', 'card')).toBe(true);
    expect(shelfShows('cards', 'weapon')).toBe(false);
  });

  it('поиск сужает раздел, без регистра и разницы «е/ё»', () => {
    expect(matchesSearch('Тяжёлый щит', '  ТЯЖЕЛ ')).toBe(true);
    expect(matchesSearch('Крейсер', 'щит')).toBe(false);
    expect(matchesSearch('Крейсер', '')).toBe(true);
    expect(shelfEntries(entries, 'defense', 'щит').map((e) => e.id)).toEqual(['heavy']);
    expect(shelfEntries(entries, 'weapon', 'щит')).toEqual([]);
  });

  it('незнакомый раздел из разметки — «Все»', () => {
    expect(parseCategory('cards')).toBe('cards');
    expect(parseCategory('nope')).toBe('all');
    expect(parseCategory(undefined)).toBe('all');
  });

  it('подробности остаются на открытом предмете, если он в разделе, иначе — первый', () => {
    expect(keepOpen('b', ['a', 'b'])).toBe('b');
    expect(keepOpen('z', ['a', 'b'])).toBe('a');
    expect(keepOpen(undefined, ['a'])).toBe('a');
    expect(keepOpen('a', [])).toBeUndefined();
  });
});
