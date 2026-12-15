/**
 * ОПИСАНИЯ ГЕРОЯ НАЗЫВАЮТ СВОИ ЧИСЛА — И ЭТО ТЕ ЖЕ ЧИСЛА, ЧТО В ДАННЫХ (TXT-4).
 *
 * Описание способности и пассивки выводится как есть, `t(desc)` без
 * подстановки, поэтому величина эффекта живёт прямо в строке локали. Раньше половина
 * этих строк не называла величину вовсе («Временный щит: +оборона своим флотам рядом
 * с героем»). Тест держит две вещи сразу: число в тексте есть, и оно совпадает с
 * `heroAbilities.json` / `heroPassives.json`, так что правка баланса без правки текста
 * краснеет здесь, а не доезжает до игрока неверной цифрой.
 */
import { describe, expect, it } from 'vitest';
import abilities from './heroAbilities.json';
import passives from './heroPassives.json';
import { ru } from '../localization/ru';
import { en } from '../localization/en';

type Params = Record<string, number>;
interface AbilityDef {
  name: string;
  description?: string;
  range: number;
  params: Params;
}
interface PassiveDef {
  description?: string;
  params: Params;
}

const ABILITIES = abilities as unknown as Record<string, AbilityDef>;
const PASSIVES = passives as unknown as Record<string, PassiveDef>;

const PERCENT = new Set(['combatBonus', 'defenseBonus', 'bonus', 'weakPointBonus', 'evasionBonus']);
/** Служебные параметры, у которых нет величины для игрока. */
const SKIP = new Set(['tier']);

/** Какие токены обязан содержать текст для набора параметров. */
function expectedTokens(params: Params): string[] {
  const out: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (SKIP.has(key) || value === 0) continue;
    out.push(PERCENT.has(key) ? `${Math.round(value * 100)}%` : String(value));
  }
  return out;
}

/** Число стоит в тексте отдельным токеном: «42» не засчитывается внутри «420». */
function hasToken(text: string, token: string): boolean {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\d.])${escaped}(?![\\d])`).test(text);
}

const LOCALES = [
  ['ru', ru],
  ['en', en],
] as const;

describe('TXT-4: описания героя называют свои числа из данных', () => {
  it('способность: величины, радиусы, длительности и дальность из heroAbilities.json', () => {
    const missing: string[] = [];
    for (const [id, def] of Object.entries(ABILITIES)) {
      if (!def.description) continue;
      const tokens = [
        ...expectedTokens(def.params),
        ...(def.range > 0 ? [String(def.range)] : []),
      ];
      for (const [locale, messages] of LOCALES) {
        const text = messages[def.description] ?? '';
        for (const token of tokens) if (!hasToken(text, token)) missing.push(`${locale} ${id}: ${token}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('пассивка: бонус и радиус из heroPassives.json', () => {
    const missing: string[] = [];
    for (const [id, def] of Object.entries(PASSIVES)) {
      if (!def.description) continue;
      for (const [locale, messages] of LOCALES) {
        const text = messages[def.description] ?? '';
        for (const token of expectedTokens(def.params)) {
          if (!hasToken(text, token)) missing.push(`${locale} ${id}: ${token}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
