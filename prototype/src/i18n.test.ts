import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ru } from '../../localization/ru';
import { en } from '../../localization/en';
import { dataKey } from '../../localization';
import { pluralCategories } from '../../localization/core';
import { composeGameDataBundle } from '../../packages/shared-core/src/index';
import { GLOSSARY } from './codexIndex';
import { data } from './gameData';
import { INTROS } from './intros';
import { FIRST_GOALS } from './firstGoals';
import { HUD_ORIENTATION_TOUR } from './onboardingTour';
import { buildFirstMatchTour } from './firstMatchTour';
import { firstMatchFixture } from './firstMatchTour.fixture';
import { refusalKeyOf } from '../../decisions/refusalText';
import { PHONE_EDGE_LABEL, PHONE_ITEMS } from '../../decisions/phoneNav';

/** Тур первого матча строится из предикатов хоста — для разбора копии они не важны. */
const TOUR_DEPS_STUB = firstMatchFixture().deps;

// Гейт локализации. Текст живёт в /localization, в коде — только ключи
// (`t('err.no-capacity')`). Эти тесты держат три инварианта:
//   1. локали не расходятся — у ru.ts и en.ts один и тот же набор ключей;
//   2. ключ из кода существует, а ключ из локали не осиротел;
//   3. в коде нет русского текста — только ключи (мост совместимости снят).
// Без них непереведённая строка молча уезжает в прод по-русски, а опечатка в ключе
// показывается игроку как `err.no-capaciti`.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** Читаем исходник БЕЗ строк-комментариев: doc-шапки показывают примеры вызовов
 *  (`t('fleet.eta', { n: 3 })`), и без этого они попали бы в разбор как настоящие. */
const read = (p: string): string =>
  readFileSync(path.join(repoRoot, p), 'utf8')
    .split('\n')
    .filter((ln) => !/^\s*(\/\/|\*|\/\*)/.test(ln))
    .join('\n');
const hasCyrillic = (s: string): boolean => /[А-Яа-яЁё]/.test(s);

/** Модули ядра — источник кодов отказа, которые видит игрок (LOC-7). Читается КАТАЛОГ,
 *  а не список: новый модуль попадает под гейт сам, без правки теста. */
const coreModuleFiles = (): string[] =>
  readdirSync(path.join(repoRoot, 'packages/shared-core/src/modules'))
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .map((f) => `packages/shared-core/src/modules/${f}`);

/** Ключ = строчные сегменты через точку, минимум два: `err.no-capacity`. Старый
 *  msgid под это не подходит (кириллица, пробелы, заглавные), поэтому по одному
 *  виду литерала однозначно понятно, ключ это или мост. */
const KEY_RE = /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+$/;

/** Every `/localization` consumer's source: prototype, PWA and host email adapter.
 *  They read the same catalogs; orphan/leak checks must include all consumers. */
const srcFiles = (): string[] => [
  ...readdirSync(path.join(repoRoot, 'prototype/src'))
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .map((f) => `prototype/src/${f}`),
  ...readdirSync(path.join(repoRoot, 'packages/client/src'))
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .map((f) => `packages/client/src/${f}`),
  // Общие решения обоих клиентов (`decisions/README.md`): текста они не хранят, но
  // ключи `t(...)` в них законны — значит папка обязана быть видна и проверке на
  // русские литералы, и учёту используемых ключей, иначе ключ отсюда прочтётся как
  // мёртвый, а забытая строка проедет мимо гейта.
  ...readdirSync(path.join(repoRoot, 'decisions'))
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .map((f) => `decisions/${f}`),
  'prototype/src/platform/cloudflare.ts',
];

/** Шипнутый каталог — ВТОРОЙ источник живых ключей, наравне с исходниками (CONV-12c).
 *  Часть полей контента (`description` технологий, способностей, фракций…) хранит не
 *  текст, а КЛЮЧ: потребитель зовёт `t(def.description)`. Пока каталог был TS-литералом
 *  `prototypeData.ts`, эти ключи попадали в учёт вместе с остальными исходниками; после
 *  переезда на `data/*.json` их надо читать оттуда, иначе 79 живых ключей прочтутся как
 *  мёртвые. Значения в JSON в двойных кавычках, поэтому общий разбор литералов их видит. */
const catalogFiles = (): string[] =>
  readdirSync(path.join(repoRoot, 'data'))
    .filter((f) => f.endsWith('.json'))
    .map((f) => `data/${f}`);

/** Первый строковый аргумент каждого `t(…)` / `tData(…)`. Идём посимвольно (regex
 *  ломается на `{placeholders}` / апострофах / переносах): на вызове читаем литерал,
 *  уважая экранирование. Вызов с переменной или шаблоном пропускается — такие ключи
 *  собираются в рантайме и покрыты списком DYNAMIC ниже. */
function extractCallArgs(src: string, fn: 't' | 'tData'): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < src.length - 1; i++) {
    if (fn === 'tData' ? !src.startsWith('tData(', i) : !(src[i] === 't' && src[i + 1] === '('))
      continue;
    const prev = i > 0 ? src[i - 1]! : ' ';
    if (/[A-Za-z0-9_$.]/.test(prev)) continue; // часть более длинного идентификатора
    let j = i + (fn === 'tData' ? 6 : 2);
    while (j < src.length && /\s/.test(src[j]!)) j++;
    const q = src[j];
    if (q !== "'" && q !== '"' && q !== '`') continue;
    j++;
    let lit = '';
    while (j < src.length) {
      const c = src[j]!;
      if (c === '\\') {
        lit += c + (src[j + 1] ?? '');
        j += 2;
        continue;
      }
      if (c === q) break;
      lit += c;
      j++;
    }
    if (q === '`' && lit.includes('${')) continue; // шаблон — ключ собирается в рантайме
    out.add(unescape_(lit));
  }
  return out;
}

const unescape_ = (lit: string): string =>
  lit
    .replace(/\\'/g, "'")
    .replace(/\\"/g, '"')
    .replace(/\\`/g, '`')
    .replace(/\\n/g, '\n')
    .replace(/\\\\/g, '\\');

/** Ключи, которых НЕТ в коде литералом — они собираются из идентификатора в рантайме.
 *  Каждая запись объясняет, кто их строит; иначе тест на сирот снесёт живой перевод. */
const markupFiles = [
  'prototype/build.mjs',
  'prototype/startupScreens.mjs',
];

/** Ключи статичной разметки (`prototype/build.mjs`): `data-i18n="hub.play"` и
 *  атрибутные близнецы `-title` / `-ph` / `-aria`. Возвращает ЗНАЧЕНИЕ атрибута, а
 *  `null` — для старой формы без значения (ключ брался из текста узла): такой слот
 *  localizeStaticDom больше не переводит, поэтому он обязан всплыть как провал. */
function staticMarkupKeys(): Array<string | null> {
  const src = markupFiles.map(read).join('\n');
  const out: Array<string | null> = [];
  for (const tag of src.match(/<[a-z]+\b[^>]*>/g) ?? [])
    for (const marker of ['data-i18n', 'data-i18n-title', 'data-i18n-ph', 'data-i18n-aria'])
      if (new RegExp(`${marker}(?![-\\w])`).test(tag))
        out.push(new RegExp(`${marker}="([^"]*)"`).exec(tag)?.[1] ?? null);
  return out;
}

/** ШИПНУТЫЙ игровой контент — `data/*.json`, собранные тем же композером, что и в
 *  проде (`composeGameDataBundle`, CP0.3). Это НЕ каталог прототипа: его читают
 *  `packages/client`, сервер И прототип — каталог с CONV-12b один. Пары
 *  `[«каталог.id», name]` по всем record-каталогам бандла; `units.json` имён не несёт
 *  вовсе (юниты слагаются из id — это отдельная проверка выше) и честно даёт пусто. */
function shippedNames(): Array<[string, string]> {
  const bundle = composeGameDataBundle((name) =>
    JSON.parse(readFileSync(path.join(repoRoot, 'data', name), 'utf8')),
  ) as Record<string, unknown>;
  const out: Array<[string, string]> = [];
  for (const [table, items] of Object.entries(bundle)) {
    if (!items || typeof items !== 'object' || Array.isArray(items)) continue;
    for (const [id, def] of Object.entries(items as Record<string, unknown>)) {
      const name = (def as { name?: unknown } | null)?.name;
      if (typeof name === 'string') out.push([`${table}.${id}`, name]);
    }
  }
  // Имена игроков в картах (`data/maps/*.json` → `players[].name`): их показывает
  // `houseDisplayName` через тот же `tData()`. Гейт их не видел, и у Роя и пиратов глав
  // Sector Zero ключей не было: игрок читал «Swarm Collective» на любой локали.
  const maps = path.join(repoRoot, 'data/maps');
  for (const file of readdirSync(maps).filter((f) => f.endsWith('.json'))) {
    const map = JSON.parse(readFileSync(path.join(maps, file), 'utf8')) as {
      players?: Record<string, { name?: unknown }>;
    };
    for (const [id, player] of Object.entries(map.players ?? {}))
      if (typeof player?.name === 'string') out.push([`maps/${file}.players.${id}`, player.name]);
  }
  return out;
}

/** Имена шипнутого контента, у которых ключа `data.*` ещё нет. Список ОБЯЗАН
 *  сокращаться: запись, для которой ключ уже появился, валит тест — иначе allowlist
 *  тихо зарастает и гейт превращается в декорацию.
 *  Заведён 2026-08-06 (AUD-4) на 24 записях; фракции (6) сняты в AUD-14 — у них имена
 *  совпадали в обоих каталогах, так что решать было нечего. Остаток (14) держала
 *  развилка CONV-12: у прототипа и канона для одних и тех же зданий были РАЗНЫЕ имена
 *  (`Metal Mine` против `Metal Extractor I`), и «просто завести ключ» требовало сперва
 *  решить, какое имя каноническое.
 *  2026-09-08, CONV-12a — список ПУСТ. Развилка решена: канон принял имена прототипа
 *  (шесть записей закрылись сами — ключи под эти имена давно есть), а остальные восемь
 *  оказались не решением, а просто ненаписанным текстом, и он написан. Список остаётся
 *  в коде намеренно: он — механизм, а не запись. Первая же сущность в `data/*.json`
 *  без ключа `data.*` уронит тест, и допустить её сюда можно будет только осознанно. */
const DATA_KEY_GAPS = new Set<string>([]);

const DYNAMIC: Array<{ prefix: string; built_by: string }> = [
  { prefix: 'gw.lesson.', built_by: 'lessonTitle(GalacticLesson)' },
  { prefix: 'gw.brief.', built_by: 'short lesson objectives keyed by GalacticLesson' },
  { prefix: 'gw.survey.', built_by: 'inspect the objective of each academy act' },
  { prefix: 'gw.air.', built_by: 'aviationSteps selects the instruction for each aircraft type' },
  { prefix: 'gw.result.', built_by: 'completed academy act outcome' },
  { prefix: 'gw.stage.', built_by: 'staged() names the links of an academy act (ONB-20)' },
  { prefix: 'report.reason.', built_by: 'Player report category selected in the form or returned by the server' },
  { prefix: 'report.measure.', built_by: 'Game measure returned by the moderation ledger' },
  { prefix: 'report.state.', built_by: 'Player-visible case state' },
  {
    prefix: 'spy.callsign.',
    built_by: 'spyWindow.ts: callsignIndex(id, gen) → позывной; checked by spyWindow.test.ts',
  },
  {
    prefix: 'spy.task.',
    built_by: 'spyWindow.ts: SPY_TASKS → name/desc; checked by spyWindow.test.ts',
  },
  {
    prefix: 'spy.block.',
    built_by: 'spyWindow.ts: TaskBlock → причина серой карточки; checked by spyWindow.test.ts',
  },
  {
    prefix: 'spy.status.',
    built_by: 'spyWindow.ts: SpyStatus → чем занят шпион; checked by spyWindow.test.ts',
  },
  {
    prefix: 'spy.line.',
    built_by: 'spyDossier.ts: SPY_LINES → имя ветки шпиона; checked by spyWindow.test.ts',
  },
  {
    prefix: 'spy.rank.title.',
    built_by: 'spyDossier.ts: ранг ветки 1–5 → звание; checked by spyWindow.test.ts',
  },
  {
    prefix: 'spy.effect.',
    built_by: 'spyDossier.ts: SpyRankEffect → что даёт ранг; checked by spyWindow.test.ts',
  },
  {
    prefix: 'spy.ability.',
    built_by: 'spyDossier.ts: ветка × ранг 3/5 → умение и его состояние; checked by spyWindow.test.ts',
  },
  {
    prefix: 'onb.guide.',
    built_by: 'firstMatchTour.ts: step id → copy; checked by tourCopy.test.ts',
  },
  {
    prefix: 'onb.stage.',
    built_by:
      'firstMatchTour.ts / firstMatchOperation.ts: chapter id → stage title; checked by tourCopy.test.ts',
  },
  {
    prefix: 'meta.material.',
    built_by: 'metaEconomyScreen.ts: server meta economy material catalog nameKey',
  },
  { prefix: 'meta.season.', built_by: 'metaEconomyScreen.ts: server season catalog nameKey' },
  { prefix: 'meta.card.', built_by: 'metaEconomyScreen.ts: server card catalog nameKey (TEC-5)' },
  {
    prefix: 'meta.reward.',
    built_by: 'metaEconomyScreen.ts: server season milestone localization keys',
  },
  {
    prefix: 'commerce.offer.',
    built_by: 'metaEconomyScreen.ts: Commerce offer nameKey and contentsKey',
  },
  {
    prefix: 'shop.offer.',
    built_by:
      'shopScreen.ts: store offer id of a set; completeness checked by the catalogue test below',
  },
  {
    prefix: 'profile.portrait.',
    built_by:
      'profileStudio.ts: static portrait index 1..40; completeness checked by profileStudio.test.ts',
  },
  {
    prefix: 'profile.medal.',
    built_by: 'profileStudio.ts: PROFILE_MEDALS ids; completeness checked by profileStudio.test.ts',
  },
  {
    prefix: 'profile.metric.',
    built_by:
      'profileStudio.ts: PROFILE_MEDALS metrics; completeness checked by profileStudio.test.ts',
  },
  { prefix: 'err.', built_by: 'errText() — из кода отказа ядра: E_NO_CAPACITY → err.no-capacity' },
  { prefix: 'data.', built_by: 'tData() через dataKey() — из имени в data/*.json' },
  { prefix: 'hud.resource.', built_by: 'renderHud() — из id ресурса в chip()' },
  {
    prefix: 'rarity.',
    built_by: 'карточка предмета Sector Zero — из ступени редкости модуля (PVR-6.4)',
  },
  {
    prefix: 'swarm.journal.tier.',
    built_by: 'swarmDossierHtml() — из уверенности строки журнала (PVR-4.5)',
  },
  {
    prefix: 'setup.pve.difficulty.',
    built_by: 'runDifficultyKey() в /decisions — из значения сложности забега (PVR-2.1)',
  },
  {
    prefix: 'sector-zero.shop.grants.',
    built_by:
      'shop() в sectorZeroPreparation.ts — из `kind` товара (module/skill) либо из `grants` ресурса (research/warrants), SZE-3.1',
  },
  {
    prefix: 'medal.',
    built_by:
      'medalsOf() в ядре строит `medal.<линия>.<степень>` из данных `data/medalGrades.json`, ' +
      'medalBadges() в /decisions добавляет `medal.<линия>` для подписи (VET-3/VET-5)',
  },
  {
    prefix: 'ally.kind.',
    built_by:
      'allyBoxHtml() в allyScreen.ts — из вида приказа союзнику (guard/attack/scout, PVR-7.5)',
  },
  {
    prefix: 'ally.step.',
    built_by:
      'allyBoxHtml() — из шага плана операции союзника (`decisions/allyOperation.ts`, PVR-7.5)',
  },
  {
    prefix: 'ally.reason.',
    built_by: 'allyBoxHtml() — из причины плана операции союзника (`AllyOpReason`, PVR-7.5)',
  },
  {
    prefix: 'chain.',
    built_by:
      'панель задач строит подпись шага главной цепочки главы из `ChapterStep.key` (`decisions/chapterChain.ts`, PVR-7.5)',
  },
  {
    prefix: 'mission.',
    built_by:
      'строка задач в main.ts берёт ключ из `id` задачи, объявленной в карте ' +
      '(`data/maps/*.json` → `objectives[].id`, PVR-5.2): идентификатор задачи И ЕСТЬ ' +
      'ключ локализации, поэтому в коде его не встретить литералом',
  },
  {
    prefix: 'event.',
    built_by:
      'свиток журнала в main.ts строит `event.<id правила>` из `effect.applied` — ' +
      'id приезжает из data/events.json, kebab-case вместо подчёркиваний',
  },
  {
    prefix: 'province.',
    built_by:
      'provinceKey() в /decisions/provinceName.ts — из id карты и узла (PVR-6.19); ' +
      'полноту и отсутствие сирот держит decisions/provinceName.test.ts',
  },
  {
    prefix: 'region.',
    built_by:
      'regionKey() в /decisions/regionName.ts — из id карты и области (M2.15); ' +
      'полноту держит data/provingGround.test.ts',
  },
  {
    prefix: 'boss.',
    built_by:
      'задача, журнал, осада и итоги забега строят ' +
      '`boss.<архетип>.<task|spawned|slain|siege|siege-broken|devoured>` из ' +
      'архетипа босса (`data.modes[].pve.boss.hero`, PVR-4.7): у имени босса свой падеж ' +
      'в каждой фразе, подстановкой его не собрать; наличие держит `runBoss.test.ts`',
  },
  {
    prefix: 'training.stage.',
    built_by:
      'счётчик этапов подсказки (spotlightDom.ts) — `training.stage.<этап>` из поля `stage` шага ' +
      '(TRN-2); полноту держит prototype/src/trainingTour.test.ts',
  },
  {
    prefix: 'training.guide.',
    built_by:
      'buildTrainingTour() — `training.guide.<этап>.<шаг>` из id шага (TRN-2); ' +
      'полноту держит prototype/src/trainingTour.test.ts',
  },
];
const isDynamic = (k: string): boolean => DYNAMIC.some((d) => k.startsWith(d.prefix));

describe('локализация — ключи', () => {
  it('ru.ts и en.ts описывают ровно один и тот же набор ключей', () => {
    const onlyRu = Object.keys(ru)
      .filter((k) => !(k in en))
      .sort();
    const onlyEn = Object.keys(en)
      .filter((k) => !(k in ru))
      .sort();
    expect({ onlyRu, onlyEn }).toEqual({ onlyRu: [], onlyEn: [] });
  });

  it('в исходнике локали нет дублей ключей', () => {
    // В собранном объекте дубль невидим (побеждает последняя запись), а «мёртвый»
    // ранний текст тихо живёт в файле и путает правки (чистка 2026-07 сняла 20
    // таких записей в каждой локали). tsc словари не проверяет — держим тут.
    for (const file of ['localization/ru.ts', 'localization/en.ts']) {
      const seen = new Map<string, number>();
      for (const m of readFileSync(path.join(repoRoot, file), 'utf8').matchAll(
        /^ {2}'([^']+)':/gm,
      )) {
        seen.set(m[1]!, (seen.get(m[1]!) ?? 0) + 1);
      }
      const dupes = [...seen].filter(([, n]) => n > 1).map(([k]) => k);
      expect({ file, dupes }).toEqual({ file, dupes: [] });
    }
  });

  it('ключи, лежащие в полях игрового каталога, заведены в локали', () => {
    // Каталог хранит в части полей (`description` у технологий, способностей, фракций)
    // не текст, а КЛЮЧ — он уходит в `t()` переменной, поэтому разбор литералов его не
    // видит. Опечатка здесь доехала бы до игрока сырым ключом: ровно так на экране
    // совета учёных светилось `sci.overseer.name`.
    // `hook` — ИДЕНТИФИКАТОР эффекта (`fleet.speed`), а не ключ: по форме он от ключа
    // неотличим, но переводится через таблицу `HERO_HOOK_RU` → `hero.hook.*`.
    const NOT_A_KEY = new Set(['hook']);
    const bad: string[] = [];
    const walk = (node: unknown, path: string): void => {
      if (!node || typeof node !== 'object') return;
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (typeof v === 'string') {
          if (!NOT_A_KEY.has(k) && KEY_RE.test(v) && !(v in ru)) bad.push(`${path}.${k}: ${v}`);
        } else walk(v, `${path}.${k}`);
      }
    };
    walk(data, 'data');
    expect(bad.sort()).toEqual([]);
  });

  it('каталог снабжения и известное содержимое магазина переведены', () => {
    const catalog = JSON.parse(
      readFileSync(path.join(repoRoot, 'data/metaEconomy.json'), 'utf8'),
    ) as Record<string, unknown>;
    const keys: string[] = [];
    const walk = (node: unknown): void => {
      if (!node || typeof node !== 'object') return;
      for (const [field, value] of Object.entries(node as Record<string, unknown>)) {
        if ((field === 'nameKey' || field === 'labelKey') && typeof value === 'string')
          keys.push(value);
        else walk(value);
      }
    };
    walk(catalog);
    const products = (catalog.commerce as { products: Record<string, unknown> }).products;
    for (const id of Object.keys(products))
      keys.push(`commerce.offer.${id}.name`, `commerce.offer.${id}.contents`);
    // Наборы модулей и материалов магазин называет по id товара (`shopScreen.ts`, storeTitle).
    const store = (
      catalog.store as { offers: Record<string, { modules?: string[]; materials?: unknown }> }
    ).offers;
    for (const [id, offer] of Object.entries(store))
      if ((offer.modules?.length ?? 0) > 1 || offer.materials) keys.push(`shop.offer.${id}.name`);
    expect(keys.filter((key) => !(key in ru) || !(key in en))).toEqual([]);
  });

  it('каждый ключ из кода заведён в локали', () => {
    const missing: string[] = [];
    for (const f of srcFiles())
      for (const lit of extractCallArgs(read(f), 't'))
        if (KEY_RE.test(lit) && !(lit in ru)) missing.push(`${f}: ${lit}`);
    expect(missing.sort()).toEqual([]);
  });

  it('каждый отказ ЯДРА назван словами в обеих локалях', () => {
    // `errText()` (`decisions/refusalText.ts`) ВЫВОДИТ ключ из кода отказа, а не берёт
    // его из таблицы. Это намеренно — новый код требует ровно одной правки, текста в
    // локали, — но плата в том, что забытая запись ничего не ломает: игрок просто видит
    // сам код словами («hangar full», «lane busy»). Так и жило: из 116 кодов, которыми
    // модули ядра отбивают приказ, текст был у 51 (LOC-7; FORT-1.4 закрыл до этого
    // крепость и поднял счёт с 49).
    //
    // Список кодов не переписан сюда руками, а ЧИТАЕТСЯ из исходников: новый
    // `h.reject()` без текста обязан валить гейт, а не ждать, пока его увидят на экране.
    // Мерка — именно `reject('E_*')`: подстрочный поиск `E_[A-Z0-9_]+` ловит хвосты
    // обычных констант (`CHANCE_MIN` → «E_MIN») и намеряет вдвое больше несуществующего.
    const codes = new Set<string>();
    for (const file of coreModuleFiles())
      for (const m of read(file).matchAll(/reject\('(E_[A-Z0-9_]+)'\)/g)) codes.add(m[1]!);
    expect(codes.size).toBeGreaterThan(100); // разбор не должен молча опустеть
    // Отказы, которые модуль не бросает сам, а получает из хука: `construction.requirement`
    // (`technology.ts`) запирает постройку до исследования — им заперты и форт, и
    // орбитальное ПКО (ORB-1). Хук отдаёт код значением, поэтому разбор его не видит.
    codes.add('E_TECH_LOCKED');
    // Тот же хук у лимита управления (`control.ts`, BAL-19): юниты на планете вне лимита.
    codes.add('E_NOT_CONTROLLED');
    // И у освоения (`integration.ts`, BAL-19): юниты на взятой планете, пока она осваивается.
    codes.add('E_INTEGRATING');
    const missing = [...codes]
      .map((code) => [code, refusalKeyOf(code)] as const)
      .filter(([, key]) => !(key in ru) || !(key in en))
      .map(([code, key]) => `${code} → ${key}`);
    expect(missing.sort()).toEqual([]);
  });

  it('каждое тёмное событие названо словами в обеих локалях', () => {
    // Ключ журнала СТРОИТСЯ из id правила (`event.${id}`), а значит проверка «ключ из
    // кода заведён в локали» его не видит: в исходнике нет литерала, который она ищет.
    // Прикрыт он здесь — со стороны ДАННЫХ. Без этого теста новое правило в
    // data/events.json уезжает к игроку голым ключом (`event.solar-flare`), и гейт
    // молчит, потому что формально всё на месте: и allowlist `event.`, и сам вызов.
    const keys = Object.keys(data.events).map((id) => `event.${id.replace(/_/g, '-')}`);
    expect(keys.length).toBeGreaterThan(0); // разбор не должен молча опустеть
    const missing = keys.filter((k) => !(k in ru) || !(k in en)).sort();
    expect(missing).toEqual([]);
  });

  it('статичная разметка переведена ключами, старой формы не осталось', () => {
    const keys = staticMarkupKeys();
    expect(keys.length).toBeGreaterThan(100); // разбор разметки не должен молча опустеть
    // `null` = `data-i18n` без значения: старая форма, где ключом был текст узла.
    expect(keys.filter((k) => k === null)).toEqual([]);
    const bad = keys.filter((k): k is string => k !== null).filter((k) => !(k in ru));
    expect([...new Set(bad)].sort()).toEqual([]);
  });

  it('каждый ключ локали используется (нет осиротевших переводов)', () => {
    // Ищем ключ в КАВЫЧКАХ, а не подстрокой: подстрочный поиск считал живым любой
    // ключ, чей текст встречается внутри другого литерала, и так мост годами
    // держал десятки мёртвых записей.
    const hay = [
      ...srcFiles().map(read),
      ...catalogFiles().map(read),
      ...markupFiles.map(read),
    ].join('\n');
    const quoted = new Set([
      ...[...hay.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)].map((m) => m[1]!),
      ...[...hay.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].map((m) => m[1]!),
    ]);
    const orphans = Object.keys(ru)
      .filter((k) => !isDynamic(k) && !quoted.has(k))
      .sort();
    expect(orphans).toEqual([]);
  });

  it('в коде нет русского текста — только ключи', () => {
    // Инвариант, ради которого этап 2 и делался: мост совместимости снят, поэтому
    // русский литерал в `t()`/`tData()` больше НЕ переведётся — он доедет до
    // игрока как есть. Проверяем оба вызова во всех исходниках прототипа.
    const leaks: string[] = [];
    for (const f of srcFiles()) {
      const src = read(f);
      for (const fn of ['t', 'tData'] as const)
        for (const lit of extractCallArgs(src, fn))
          if (hasCyrillic(lit)) leaks.push(`${f}: ${fn}(${JSON.stringify(lit)})`);
    }
    expect(leaks.sort()).toEqual([]);
  });

  it('в английских значениях не осталось русского', () => {
    const leaks = Object.entries(en)
      .filter(([, v]) => hasCyrillic(v))
      .map(([k]) => k);
    expect(leaks).toEqual([]);
  });

  it('слово при числе дано во всех формах своего языка (UIX-5.3)', () => {
    // `{n|корабль|корабля|кораблей}` — формы в порядке категорий языка
    // (`localization/core.ts`). Две формы в русском промолчали бы и показали «3 кораблей»,
    // лишняя — это чаще всего потерянная или лишняя черта. Последнюю категорию («other»,
    // у русского — дробные) можно не писать: её заменит последняя форма.
    const bad: string[] = [];
    let seen = 0;
    for (const [id, table] of [
      ['ru', ru],
      ['en', en],
    ] as const) {
      const cats = pluralCategories(id).length;
      for (const [key, text] of Object.entries(table))
        for (const m of text.matchAll(/\{\w+((?:\|[^|{}]*)+)\}/g)) {
          seen++;
          const forms = m[1]!.slice(1).split('|');
          if (
            forms.length < Math.max(2, cats - 1) ||
            forms.length > cats ||
            forms.some((f) => !f.trim())
          )
            bad.push(`${id} ${key}: ${m[0]}`);
        }
    }
    expect(seen).toBeGreaterThan(40); // разбор не должен молча опустеть
    expect(bad.sort()).toEqual([]);
  });

  it('таблицы копии отдают ключи, а не текст', () => {
    // Эти таблицы — чистые модули с копией: ключ уходит в `t()` ПЕРЕМЕННОЙ, поэтому
    // разбор литералов его не видит, и опечатка доехала бы до игрока как
    // `codex.term.fog.bodi`. Проверяем состав напрямую.
    const TABLES: Array<[string, string[]]> = [
      ['GLOSSARY', GLOSSARY.flatMap((g) => [g.titleKey, g.bodyKey])],
      ['INTROS', INTROS.flatMap((c) => [c.titleKey, c.bodyKey])],
      ['FIRST_GOALS', FIRST_GOALS.map((g) => g.labelKey)],
      ['HUD_ORIENTATION_TOUR', HUD_ORIENTATION_TOUR.map((s) => s.copy)],
      ['PHONE_NAV', [...Object.values(PHONE_EDGE_LABEL), ...PHONE_ITEMS.map((item) => item.label)]],
      ['firstMatchTour', buildFirstMatchTour(TOUR_DEPS_STUB).map((s) => s.copy)],
    ];
    const bad: string[] = [];
    for (const [name, keys] of TABLES) {
      expect(keys.length, `${name} не должна молча опустеть`).toBeGreaterThan(3);
      for (const k of keys) if (!KEY_RE.test(k) || !(k in ru)) bad.push(`${name}: ${k}`);
    }
    expect(bad.sort()).toEqual([]);
  });

  it('у каждого юнита есть переведённое имя', () => {
    // displayUnit() показывает юнита как tData(id с пробелами) → data.<слаг>.
    // dataKey() — единственный мост между таблицей юнитов и локалью, поэтому
    // переименование id здесь всплывает как потерянный перевод, а не как
    // английское имя, тихо просочившееся в русский интерфейс.
    // CONV-12c: раньше id доставались РЕГУЛЯРКОЙ из исходника `prototypeData.ts` —
    // единственного тогда каталога прототипа. Файл снесён, и разбирать текст больше
    // незачем: список берётся из загруженного каталога напрямую, что и точнее
    // (регулярка молча промахнулась бы на смене форматирования), и честнее — тест
    // смотрит на то, чем игра реально играет.
    const ids = Object.keys(data.units);
    expect(ids.length).toBeGreaterThan(5); // каталог не должен молча опустеть
    const missing = ids.map((id) => dataKey(id.replace(/_/g, ' '))).filter((k) => !(k in ru));
    expect(missing).toEqual([]);
  });

  // --- шипнутый бандл (`data/*.json`) ------------------------------------------
  // До AUD-4 гейт смотрел ТОЛЬКО каталог прототипа, поэтому 28 кириллических имён в
  // `data/*.json` жили годами зелёными (AUD-3). Эти три теста закрывают ту дыру: два
  // жёстких правила о самом имени (обойти их нечем — allowlist на них не действует) и
  // покрытие ключами с сокращающимся списком известных пробелов.
  //
  // CONV-12c: рядом стоял ЧЕТВЁРТЫЙ тест — «у каждого имени в каталоге ПРОТОТИПА есть
  // ключ `data.*`». Он существовал ровно потому, что каталогов было два: тот проверял
  // рукописный `prototypeData.ts`, эти — бандл. Каталог теперь один, и тот тест стал
  // не просто дублем, а ОСЛАБЛЕННЫМ дублем: он смотрел пять таблиц вместо всех и
  // только локаль `ru` вместо обеих. Снят вместе со вторым каталогом — держать рядом
  // две проверки одного факта хуже, чем одну, тем более когда слабая зелёная.

  it('имя шипнутого контента не схлопывается в голый `data.`', () => {
    // `dataKey()` вырезает всё, кроме `[a-z0-9]`. Имя без единого такого символа даёт
    // ключ `data.` — перевод недостижим на ЛЮБОЙ локали, включая русскую: игрок везде
    // видит исходную строку. Это тот самый отказ, ради которого кирпич и делался.
    const names = shippedNames();
    expect(names.length, 'разбор бандла не должен молча опустеть').toBeGreaterThan(50);
    const collapsed = names.filter(([, name]) => dataKey(name) === 'data.').map(([at]) => at);
    expect(collapsed.sort()).toEqual([]);
  });

  it('в именах шипнутого контента нет кириллицы', () => {
    // Не дубль проверки выше, а её недостающая половина: `dataKey('Мина II')` даёт
    // `data.ii` — ключ не голый, но перевод всё равно недостижим, а промах ещё и
    // маскируется под живой ключ. Правило простое: имя игровых ДАННЫХ английское,
    // русский текст живёт в локали (CLAUDE.md, раздел «Локализация»).
    const leaks = shippedNames()
      .filter(([, name]) => hasCyrillic(name))
      .map(([at, name]) => `${at}: ${name}`);
    expect(leaks.sort()).toEqual([]);
  });

  it('у каждого имени шипнутого контента есть ключ `data.*` — кроме известных пробелов', () => {
    // Покрытие проверяется по ОБЕИМ локалям: ключ только в `ru` показал бы англоязычному
    // игроку русский текст (запасной путь рантайма), а это ровно тот тихий промах,
    // который гейт и обязан ловить.
    const uncovered = new Set<string>();
    const named = new Map<string, string>(); // ключ → где встретился (для сообщения)
    for (const [at, name] of shippedNames()) {
      const k = dataKey(name);
      named.set(k, at);
      if (!(k in ru) || !(k in en)) uncovered.add(k);
    }
    const fresh = [...uncovered]
      .filter((k) => !DATA_KEY_GAPS.has(k))
      .map((k) => `${named.get(k)} → ${k}`);
    expect(fresh.sort(), 'новая сущность без перевода — заведите ключ в ru.ts и en.ts').toEqual([]);

    // Обратная половина: без неё список никогда не сократится. Запись, для которой ключ
    // уже появился (или чьё имя переименовали), обязана уйти из DATA_KEY_GAPS в том же
    // PR — иначе allowlist зарастает мёртвыми строками, как это было с мостом LOC-2.
    const stale = [...DATA_KEY_GAPS].filter((k) => !uncovered.has(k));
    expect(stale.sort(), 'ключ появился или имя ушло — снимите запись из DATA_KEY_GAPS').toEqual(
      [],
    );
  });
});
