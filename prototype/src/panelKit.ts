import type { MedalBadge } from '../../decisions/unitMedals';
/**
 * Кирпичики боковой панели: кнопка, шапка карточки, вкладка, колонки (REFM-35).
 *
 * Панель собирается строкой и уходит в `innerHTML`, поэтому КАЖДОЕ значение, пришедшее
 * из данных или состояния, обязано пройти экранирование — иначе имя мира или юнита
 * становится разметкой (CWE-79). Здесь это правило выполняется в одном месте, а не в
 * трёхстах строках шаблонов.
 *
 * Второе правило, которое легко потерять при правке вёрстки: **недоступная кнопка
 * помечается `disabled`, а не прячется.** Игрок должен видеть, что действие существует,
 * и узнать из досье, почему оно сейчас не работает.
 */
import { esc } from './format';

/** Кнопка действия панели — вторичная (UIX-11.2): главная у карточки своя. `ok = false` →
 *  видна, но нажать нельзя. */
export function actionButton(
  act: string,
  arg: string,
  label: string,
  ok: boolean,
  desc?: string,
): string {
  const d = desc ? ` data-desc="${esc(desc)}"` : '';
  return `<button class="b btn-second" data-act="${esc(act)}" data-arg="${esc(arg)}"${d} ${ok ? '' : 'disabled'}>${esc(label)}</button>`;
}

/** Обернуть секцию так, чтобы многоколоночная раскладка ПК не разорвала её по колонкам. */
export function block(inner: string): string {
  return `<div class="block">${inner}</div>`;
}

/** Разложить секции в отзывчивое тело панели: рядом на широком экране, стопкой на телефоне. */
export function pcols(blocks: readonly string[]): string {
  return `<div class="pcols">${blocks.map(block).join('')}</div>`;
}

/**
 * Шапка карточки. `compact` — ПК-раскладка: однострочная шапка обрезает подпись, поэтому
 * пробелы вокруг разделителей убираются и в строку влезает больше. `titleAct` делает имя
 * кнопкой (Bytro-стиль: тап по имени открывает сводку) — без него это просто заголовок,
 * и прочие панели не меняются. `badge` — короткая метка рядом с именем (очки победы мира);
 * это готовая разметка, собранная вызывающим из экранированных частей. `subLive` — хвост
 * подписи с живым отсчётом (`.pn-timer`, его патчит `updatePanelLive`), тоже готовая
 * разметка: отсчёт в тексте подписи менял бы разметку листа каждый кадр, и лист
 * пересобирался бы вместе с кнопками под курсором.
 */
/** Разделитель компактной шапки: тонкие пробелы вместо обычных. Совсем без пробелов
 *  «Планета·Земная» читалось одним словом (аудит 2026-12-09, находка 18). */
export const TIGHT_DOT = '\u2009·\u2009';

export function cardHeader(
  color: string,
  title: string,
  sub: string,
  opts: { compact?: boolean; titleAct?: string; badge?: string; subLive?: string } = {},
): string {
  const fit = (text: string): string => (opts.compact ? text.replace(/ · /g, TIGHT_DOT) : text);
  const tt = opts.titleAct
    ? `<button class="ptitle-btn" data-act="${esc(opts.titleAct)}" data-arg="">${esc(title)} ▸</button>`
    : `<b>${esc(title)}</b>`;
  return `<div class="phead">
    <span class="pflag" style="background:${color}"></span>
    <div class="ptitle">${tt}<span>${esc(fit(sub))}${fit(opts.subLive ?? '')}</span></div>${opts.badge ?? ''}
    <button class="pclose btn-x" data-act="close" data-arg="">✕</button>
  </div>`;
}

/** Вкладка карточки мира со счётчиком. Активная помечается классом, а не исчезновением.
 *  Ноль не пишется (UIX-10.6): пустую вкладку видно по отсутствию числа, а сама вкладка
 *  говорит «нет» словами. */
export function tabButton(
  tab: string,
  label: string,
  count: number,
  active: boolean,
  desc?: string,
): string {
  const d = desc ? ` data-desc="${esc(desc)}"` : '';
  const n = count > 0 ? `<b>${count}</b>` : '';
  return `<button class="ptab${active ? ' on' : ''}" data-act="tab" data-arg="${esc(tab)}"${d}>${label}${n}</button>`;
}

/** Как показать одну строку состава: иконка, подпись и к какому домену относится юнит. */
export interface UnitRowView {
  icon: string;
  name: string;
  domain: string;
}

/**
 * Строки состава (гарнизон, трюм, десант). Пустой список говорит об этом СЛОВАМИ:
 * пустое место в панели читается как поломка, а не как «здесь никого».
 *
 * Строка — КНОПКА той же формы, что и строка здания (`catalogTile.builtTileHtml`), и это
 * решение подачи, а не совпадение вёрстки: у зданий тап по строке открывает карточку
 * кодекса, а удержание — подпись. Состав раньше был мёртвым `div`, и игрок, привыкший
 * тыкать в здание, по флоту и земле не получал ничего. Общий контейнер `blist` держит их
 * одним столбиком; `data-codex` — путь к карточке, `data-name` — то, что покажет
 * удержание.
 *
 * VET-5: строка несёт ЗНАЧКИ МЕДАЛЕЙ стека, если они есть. Решение «что показать» —
 * в `/decisions/unitMedals.ts` (глиф, подпись, порядок), сюда приходит уже готовое: этот
 * файл рисует, а не решает. У стека без заслуги строка не меняется ни на пиксель — «нет
 * медалей» отдельным сообщением не пишется, потому что это верно для трёх четвертей
 * списка и место под него отбиралось бы у самого состава.
 */
export function unitRows(
  stacks: ReadonlyArray<{ unit: string; count: number }>,
  view: (unit: string) => UnitRowView,
  emptyLabel: string,
  medals?: (stack: { unit: string; count: number }) => ReadonlyArray<MedalBadge>,
): string {
  if (!stacks.length) return `<div class="row dim">${esc(emptyLabel)}</div>`;
  const rows = stacks
    .map((st) => {
      const v = view(st.unit);
      const key = `u:${esc(st.unit)}`;
      const badges = medalBadgesHtml(medals?.(st) ?? []);
      return (
        `<button class="asset-row unit" data-codex="${key}" data-desc="${key}" data-name="${esc(v.name)}">` +
        `<span class="bicon">${v.icon}</span>` +
        `<b>${st.count}× ${esc(v.name)}</b>` +
        badges +
        `<span class="dim">${esc(v.domain)}</span>` +
        `</button>`
      );
    })
    .join('');
  return `<div class="blist">${rows}</div>`;
}

/** Награды стека на строке состава и на плитке эскадры. */
export function medalBadgesHtml(badges: readonly MedalBadge[]): string {
  return badges.map(m =>
    `<span class="umedal g${m.grade}" title="${esc(m.title)}" aria-label="${esc(m.title)}">${m.glyph}</span>`,
  ).join('');
}
