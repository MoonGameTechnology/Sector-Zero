/**
 * ВЕТКИ ГЕРОЕВ ПРИПАРКОВАНЫ, А НЕ УДАЛЕНЫ (HERO-11, заказ владельца 2026-09-22).
 *
 * Разделение на трансгуманизм и псионику убрано ИЗ ИГРЫ, но не из репозитория: каждый
 * архетип, у которого ветка была, хранит её под ключом `parkedBranch`, которого схема
 * НЕ знает — zod такой ключ молча отбрасывает. Узлы дерева навыков тоже несли ветки, но
 * дерево снято целиком (HPR-1.7.1), и сторожить у него больше нечего.
 *
 * Парковка держится на ДВУХ утверждениях, и оба нужны:
 *  1. в шипнутом каталоге не осталось ЖИВОЙ ветки — иначе разделение тихо вернулось бы
 *     половиной;
 *  2. припаркованные значения все на месте и совпадают с тем, что было до парковки —
 *     иначе «пока убрать» незаметно превратилось бы в «удалить». Распарковка —
 *     переименование ключа, и список ниже ровно то, во что переименовывать.
 */
import { describe, expect, it } from 'vitest';
import heroes from './heroes.json';
import { shippedGameData } from './bundle';

/** Что было до парковки — дословно. Распарковка обязана вернуть ровно это. */
const PARKED_ARCHETYPES: Record<string, string> = {
  commander: 'transhuman',
  ravager: 'psionic',
  vanguard: 'transhuman',
  warden: 'psionic',
};

const parked = (v: unknown): string | undefined =>
  typeof (v as { parkedBranch?: unknown }).parkedBranch === 'string'
    ? (v as { parkedBranch: string }).parkedBranch
    : undefined;

describe('HERO-11 — разделение на ветки убрано из игры', () => {
  it('ни один шипнутый архетип не несёт живой ветки', () => {
    const data = shippedGameData();
    expect(Object.entries(data.heroes).filter(([, d]) => d.branch !== undefined)).toEqual([]);
  });

  it('припаркованные значения не потеряны — распарковка возвращает ровно то, что было', () => {
    const gotArch = Object.fromEntries(
      Object.entries(heroes as Record<string, unknown>)
        .map(([id, d]) => [id, parked(d)])
        .filter(([, b]) => b !== undefined),
    );
    expect(gotArch).toEqual(PARKED_ARCHETYPES);
  });

  it('`parkedBranch` не просочился в загруженный каталог — схема его не знает', () => {
    const data = shippedGameData();
    for (const def of Object.values(data.heroes)) {
      expect(Object.hasOwn(def, 'parkedBranch')).toBe(false);
    }
  });
});
