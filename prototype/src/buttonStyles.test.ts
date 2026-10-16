// Три стиля кнопок (UIX-11.1): главная — действие, ради которого карточка открыта, вторичная —
// остальные действия, тихая — переход и пояснение. Вид кнопка берёт классом `.btn-main`,
// `.btn-second`, `.btn-quiet` (лист `build.mjs`), а правило экрана задаёт ей только размер и
// место. Сторож держит обе половины на переведённых экранах — карточке флота (телефон и ПК),
// производстве и науке (UIX-11.1), карточке мира, разделении флота, окне боя, рынке, штабе
// героев, корпорации, итоге партии, входе и обозревателе партий (UIX-11.2), настройке схватки
// и заставке входа в партию (UIX-16.1):
// разметка ставит класс, а лист не красит кнопку поверх него. Правило с id в селекторе
// перебило бы класс, и кнопка тихо вернулась бы к своему цвету.
import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { setLocale } from '../../localization/runtime';
import { cargoSplit, splitSlots } from '../../decisions/splitPlan';
import type { BattleModel } from '../../packages/client/src/matchHud';
import { battleWindowHtml } from './battleScreen';
import { chainStripHtml } from './chainPlanner';
import { endScreenHtml, type MatchEnd } from './endScreen';
import { newGame } from './game';
import { commandWindowHtml } from './holographicUi';
import { mobileOrderBar } from './mobileHud';
import { actionButton } from './panelKit';
import { splitDialogHtml, splitRows } from './splitDialog';
import { troopsMenuHtml, troopsModel } from './troopsMenu';

beforeAll(() => setLocale('ru'));

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');
const BUILD = read('../build.mjs');
const GAME = /const css = `([\s\S]*?)\n`;/.exec(BUILD)?.[1] ?? '';
if (!GAME) throw new Error('Game CSS template not found');
const SHEETS: Record<string, string> = {
  'build.mjs': GAME,
  'bridge-shell.css': read('../bridge-shell.css'),
  'holographic.css': read('../holographic.css'),
  'mobile-console.css': read('../mobile-console.css'),
  'mobile-strategy.css': read('../mobile-strategy.css'),
};
const STYLES = ['btn-main', 'btn-second', 'btn-quiet'];

/** Правила листа целиком: селектор (все строки) и тело. Комментарии вырезаны. */
function rules(sheet: string): { sel: string; body: string }[] {
  const text = sheet.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...text.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map((m) => ({
    sel: m[1]!.replace(/\s+/g, ' ').trim(),
    body: m[2]!,
  }));
}

const GAME_RULES = rules(GAME);

/** Запятые верхнего уровня: `:is(a,b)` — одна часть, а не две. */
function parts(sel: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of sel) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/** Последнее звено селектора — то, что правило красит. */
function subject(part: string): string {
  let depth = 0;
  let cut = 0;
  for (let i = 0; i < part.length; i++) {
    const ch = part[i]!;
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (depth === 0 && (ch === ' ' || ch === '>' || ch === '+' || ch === '~')) cut = i + 1;
  }
  return part.slice(cut).trim();
}

/** Кнопка переведённого экрана: ряд приказов флота, «Сведения» листа телефона, главные
 *  кнопки науки и производства, кнопки карточки мира, разделения флота, окна боя, итога
 *  партии, входа и обозревателя партий. Крестик окна ПК — не приказ и рисуется как крестики
 *  окон; раскрывашки окна боя («Состав», «Эффекты», «Правила») — строки списка, а не кнопки
 *  действия; «×2 за ролик» на итоге горит золотом наград, как ролик в кошельке хаба. */
function converted(part: string): boolean {
  const s = subject(part);
  if (s.includes('holo-command-close')) return false;
  if (/^\.es-btn\b/.test(s)) return !s.includes('.ad');
  // Вход и обозреватель партий; «Мои партии» хаба — те же кнопки `.mbtn`.
  if (/#(connect|hub)\b/.test(part) && /(^|[(,\s])\.(cnew|cbtn|mbtn|cback|clink)\b/.test(s))
    return true;
  if (
    /^\.(tt-take|tt-mbtn|bw-take|cn-build|bw-open|mk-go|mk-btn|hx-btn|hx-dbtn|cbtn2|ctoggle)\b/.test(
      s,
    )
  )
    return true;
  if (/^button\.b(?![-\w])/.test(s)) return true;
  // Настройка схватки и заставка входа в партию (UIX-16.1): ряд кнопок внизу, сегменты карт
  // и «Создать сетевую игру».
  if (/#(setup|seatpick)(?![-\w])/.test(part) && /^\.(sgo|scancel|smapchip)\b/.test(s)) return true;
  if (/^#setup-network-create\b/.test(s)) return true;
  if (part.includes('#splitdlg') && /^(button|\.cbtn)\b/.test(s)) return true;
  if (/#battlewinbody (\.bw-(actions|orders) )?button\b/.test(part) || s.includes('bw-attack'))
    return true;
  if (part.includes('#cmdbar') && /^(button|\[data-cmd|\.holo-command-details)/.test(s))
    return true;
  return part.includes('.mobile-quick') && s.startsWith('button');
}

/** Свойства вида. Подложка (`background-color`) разрешена: липкой кнопке нужна плотная.
 *  Рамка целиком (`border: 1px solid …`) красит её так же, как `border-color`; снять рамку
 *  (`border: 0`) — можно. */
const LOOK =
  /(?<![-\w])(background|background-image|color|border-color|box-shadow|opacity|font|font-weight|font-family|border(?=:\s*(?!0\b|none\b))):/;

describe('три стиля кнопок (UIX-11.1)', () => {
  it('классы стилей заданы токенами, без своих цветов', () => {
    const own = GAME_RULES.filter((r) => STYLES.some((c) => r.sel.includes(`.${c}`)));
    expect(own.length).toBeGreaterThan(5);
    for (const c of STYLES) expect(own.some((r) => r.sel === `.${c}`)).toBe(true);
    const raw = own.filter((r) => /#[0-9a-f]{3,8}\b|rgba?\(/i.test(r.body)).map((r) => r.sel);
    expect(raw).toEqual([]);
  });

  it.each(Object.keys(SHEETS))('%s: правило экрана не красит переведённую кнопку', (name) => {
    const painted = rules(SHEETS[name]!)
      .filter((r) => parts(r.sel).some(converted) && LOOK.test(r.body))
      .map((r) => `${r.sel} { ${LOOK.exec(r.body)![1]} }`);
    expect(painted).toEqual([]);
  });

  it('настройка схватки: «Начать» — главная, «Назад» — тихая, карты — вторичные (UIX-16.1)', () => {
    const marks: Array<[string, string]> = [
      ['setupgo', 'btn-main'],
      ['setupcancel', 'btn-quiet'],
      ['setup-network-create', 'btn-second'],
      ['seatpick-retry', 'btn-main'],
      ['seatpick-cancel', 'btn-quiet'],
    ];
    for (const [id, style] of marks)
      expect(BUILD).toMatch(new RegExp(`<button id="${id}" class="[^"]*\\b${style}\\b`));
    expect(read('./setupScreen.ts')).toContain('class="smapchip btn-second');
  });

  it('главные кнопки науки и производства — .btn-main', () => {
    const src = ['techTree.ts', 'buildScreen.ts', 'shipyard.ts']
      .map((f) => read(`./${f}`))
      .join('\n');
    const tags = [...src.matchAll(/<button class="(tt-take|tt-mbtn|bw-take|cn-build)[^"]*"/g)].map(
      (m) => m[0],
    );
    expect(tags.length).toBeGreaterThanOrEqual(10);
    expect(tags.filter((tag) => !tag.includes('btn-main'))).toEqual([]);
  });

  it('ряд приказов: «Курс» — главная, остальные — вторичные, состояние добавляется к стилю', () => {
    // Ряд команд живёт у своего владельца (`cmdBar.ts`, REFM-226).
    const bar = read('./cmdBar.ts');
    const fn = bar.slice(bar.indexOf('function cmdBtn('), bar.indexOf('function renderChainBar('));
    expect(fn).toContain("cmd === 'move' ? 'btn-main' : 'btn-second'");
    expect(
      [...fn.matchAll(/<button data-cmd="\$\{cmd\}" class="([^"]*)"/g)].map((m) => m[1]),
    ).toEqual(['${look}', '${look}']);
    expect(bar).toMatch(/data-cmd="castdo" class="btn-second"/);
    expect(bar).toMatch(
      /data-cmd="retrset" data-at="\$\{at\}" class="btn-second\$\{on \? ' on' : ''\}"/,
    );
  });

  const unstyled = (html: string): string[] =>
    [...html.matchAll(/<button\b[^>]*>/g)]
      .map((m) => m[0])
      .filter((tag) => !STYLES.some((c) => new RegExp(`class="[^"]*\\b${c}\\b`).test(tag)));

  it('полоска «Приказ»: «Отправить» — главная, «Отмена» — вторичная красная', () => {
    const html = chainStripHtml({
      fleets: 1,
      count: 2,
      cap: 8,
      canUndo: true,
      canHome: true,
      clearMode: false,
      canSend: true,
      overwrite: false,
    });
    expect(unstyled(html)).toEqual([]);
    expect(html).toMatch(/data-cmd="chsend" class="btn-main"/);
    expect(html).toMatch(/data-cmd="chexit" class="btn-second danger"/);
  });

  it('приказ на телефоне: «Отправить» — главная, «Отмена» — вторичная', () => {
    for (const html of [mobileOrderBar('Курс', 'LETHE-5'), mobileOrderBar('Курс', null, true)]) {
      expect(unstyled(html)).toEqual([]);
      expect(html).toMatch(/data-cmd="(mobile-send|pick)" class="btn-main"/);
    }
  });

  it('десант: шаг — вторичная, «до упора» — тихая, «Подтвердить» — главная', () => {
    const html = troopsMenuHtml(
      troopsModel({
        units: [
          {
            unit: 'militia',
            garrison: 5,
            garrisonAll: 5,
            hold: 0,
            holdAll: 0,
            queued: 0,
            reserved: 0,
            cargoSize: 1,
          },
        ],
        capacity: 8,
        used: 0,
        reservedCargo: 0,
        plan: { militia: 1 },
      }),
      { icon: () => '', name: (u) => u },
    );
    expect(unstyled(html)).toEqual([]);
    expect(html).toContain('data-cmd="tok" class="cbtn btn-main"');
    expect(html).toContain('data-cmd="tcancel" class="cbtn btn-quiet"');
  });

  it('окно флота на ПК: «Подробнее о флоте» — тихая, крестик — свой', () => {
    const html = commandWindowHtml('', 'PALADIN 2', 'LETHE-5');
    expect(unstyled(html).map((tag) => /class="([^"]*)"/.exec(tag)?.[1])).toEqual([
      'holo-command-close btn-x',
    ]);
    expect(html).toContain('class="holo-command-details btn-quiet"');
  });

  it('карточка мира: «Постройки» и «Юниты» — главные, крепость — вторичная, путь в науку — тихий', () => {
    const main = read('./main.ts');
    const tags = [...main.matchAll(/<button class="bw-open[^"]*" data-act="(\w+)"/g)].map(
      (m) => `${m[1]}:${m[0].match(/btn-\w+/)?.[0]}`,
    );
    expect(tags).toEqual([
      'openunits:btn-main',
      'openbuild:btn-main',
      'fortress:btn-second',
      'opentech:btn-quiet',
      'forkfortress:btn-main',
      'opentech:btn-quiet',
    ]);
    expect(actionButton('ping', '', 'Метка', true)).toContain('class="b btn-second"');
  });

  it('разделение флота: шаги — вторичные, «Разделить» — главная, «Отмена» — тихая', () => {
    const units = [{ unit: 'cruiser', count: 3 }];
    const key = splitSlots(units)[0]!.key;
    const html = splitDialogHtml(
      {
        fleetId: 'f1',
        rows: splitRows(splitSlots(units), { [key]: 1 }),
        cargo: cargoSplit(
          [],
          {},
          () => 0,
          () => 1,
        ),
      },
      { icon: () => '', name: (u) => u, moduleName: (m) => m },
    );
    expect(unstyled(html)).toEqual([]);
    expect(html).toMatch(/data-sx="confirm" class="cbtn btn-main"/);
    expect(html).toMatch(/data-sx="cancel" class="cbtn btn-quiet"/);
  });

  it('окно боя: «Атаковать всеми» — главная, отход и атака стороны — вторичные', () => {
    const side = (owner: string, role: 'attacker' | 'defender', mine: boolean) => ({
      owner,
      ownerName: owner,
      ownerFaction: 'x',
      kind: 'fleet' as const,
      units: [{ unit: 'cruiser', count: 3 }],
      mine,
      role,
      ref: { kind: 'fleet' as const, fleetId: `${owner}-1` },
    });
    const sides = [side('p1', 'defender', true), side('p2', 'attacker', false)];
    const m = {
      kind: 'battle',
      id: 'b1',
      location: 'L',
      phase: 'orbital',
      round: 1,
      nextRoundAt: 9000,
      sides,
      attacker: sides[1],
      defender: sides[0],
    } as unknown as BattleModel;
    const html = battleWindowHtml(m, ['p1-1']);
    const toggles = /class="bw-(expand|effect-toggle|more|rules-toggle)\b|class="ptile/;
    expect(unstyled(html).filter((tag) => !toggles.test(tag))).toEqual([]);
    expect(html).toMatch(/class="b bw-attack btn-main" data-battle-attack-all/);
    expect(html).toMatch(/class="b btn-second" data-battle-retreat-all/);
    expect(html).toMatch(/class="b bw-attack btn-second" data-battle-attack=/);
    expect(html).toMatch(/class="b btn-second" data-battle-retreat=/);
  });

  it('рынок, штаб героев, корпорация: у каждой кнопки действия — стиль, главная — одна на форму', () => {
    const src = ['marketScreen.ts', 'heroStaff.ts', 'corpScreen.ts', 'corpBuildingsView.ts']
      .map((f) => read(`./${f}`))
      .join('\n');
    const tags = [
      ...src.matchAll(/<button class="(mk-go|mk-btn|hx-btn|hx-dbtn|cbtn2)[^"]*"[^>]*/g),
    ].map((m) => m[0]);
    expect(tags.length).toBeGreaterThanOrEqual(30);
    expect(tags.filter((tag) => !STYLES.some((c) => tag.includes(c)))).toEqual([]);
    const main = tags
      .filter((tag) => tag.includes('btn-main'))
      .map((tag) => /data-(\w+)/.exec(tag)?.[1]);
    expect(main).toEqual(['mkgo', 'hspawn', 'hskill', 'corpact', 'corpact']);
    expect(src).toContain('class="cbtn2 btn-main" data-corpact="create"');
    expect(src).toContain('class="cbtn2 wide btn-main" data-corpact="build"');
    expect(src).toMatch(/class="hx-btn btn-quiet" data-hunequip=/);
    expect(src).toContain('class="mk-btn btn-second danger" data-mkcancel=');
  });

  it('итог партии: «Ещё раз» или повтор главы — главная, меню — вторичная, таблица — тихая', () => {
    const end: MatchEnd = { won: true, draw: false, why: '', xp: 0, levelUp: null };
    const view = { net: false, worldsFallback: 0, fmtStamp: () => '' };
    const run = {
      attempt: 1,
      chapter: 'pve-1',
      won: true,
      waves: 10,
      totalWaves: 10,
      base: 12,
      objectives: [],
      bonus: 0,
      total: 12,
      warrants: 40,
      unlocked: 0,
    };
    const looks = (html: string): string[] =>
      [...html.matchAll(/<button class="es-btn([^"]*)" data-es="(\w+)"/g)].map(
        (m) => `${m[2]}:${STYLES.find((c) => m[1]!.includes(c)) ?? m[1]!.trim()}`,
      );
    expect(looks(endScreenHtml(newGame(), 'p1', end, view))).toEqual([
      'again:btn-main',
      'menu:btn-second',
      'board:btn-quiet',
    ]);
    const ran = endScreenHtml(
      newGame(),
      'p1',
      { ...end, runReward: 12, runSummary: run },
      {
        ...view,
        double: { research: 12, warrants: 40 },
      },
    );
    expect(looks(ran)).toEqual([
      'double:ad',
      'replay:btn-main',
      'again:btn-second',
      'menu:btn-second',
      'board:btn-quiet',
    ]);
  });

  it('вход: одна главная на шаг, «назад» и восстановление — тихие', () => {
    const markup = BUILD.slice(
      BUILD.indexOf('<div id="connect">'),
      BUILD.indexOf('<div class="cfoot">'),
    );
    const tags = [
      ...markup.matchAll(
        /<button id="([\w-]+)"[^>]*class="(cnew|cbtn|mbtn|cback|clink)\b([^"]*)"/g,
      ),
    ].map((m) => `${m[1]}:${STYLES.find((c) => m[3]!.includes(c)) ?? '—'}`);
    expect(tags.sort()).toEqual(
      [
        'cnew:btn-main',
        'clogin:btn-second',
        'cwgo:btn-second',
        'crback:btn-quiet',
        'crgo:btn-main',
        'crrecover:btn-quiet',
        'crecback:btn-quiet',
        'crecgo:btn-main',
        'cresetgo:btn-main',
        'cback:btn-quiet',
        'cgo:btn-second',
        'match-create-go:btn-main',
        'ctest:—',
      ].sort(),
    );
    // Строки обозревателя и «Мои партии» рисует их владелец (REFM-217).
    const browser = read('./matchBrowser.ts');
    expect(browser).toContain('<button class="mbtn btn-second" id="msolo-go">');
    expect(browser).toContain("join.className = 'mbtn btn-second';");
    expect(browser).toContain("arch.className = 'mbtn btn-quiet';");
    expect(browser).toContain("open.className = 'mbtn btn-second';");
    expect(browser).toContain("copy.className = 'mbtn btn-quiet';");
  });

  it('выбранная вкладка — токенами, без мятной заливки', () => {
    const sels = [
      '.tt-tab.on',
      '.bw-tab.on',
      '.rk-tab.on',
      '.cx-lv.on',
      '#connect .mtab.active',
      '#connect .mfbtn.active',
    ];
    for (const sel of sels) {
      const body = GAME_RULES.find((r) => r.sel === sel)?.body ?? '';
      expect(body, sel).toContain('var(--sf-sel)');
      expect(body, sel).not.toMatch(/#4fe0b0|--grn/);
    }
  });
});

// Крестик ✕ — закрыть окно, панель, плашку или убрать строку списка. Заказ владельца
// 2026-10-12: «все кнопки крестик обвести красным, чтоб выделялись из общего фона». Вид у всех
// один и берётся классом `.btn-x`, как у трёх стилей выше: правило экрана задаёт крестику
// размер и место, а рамку и цвет не трогает. Иначе забытый или перекрашенный крестик снова
// теряется на фоне окна.
describe('крестик ✕ — красная рамка классом .btn-x', () => {
  const X_SHEETS: Record<string, string> = {
    ...SHEETS,
    'profile.css': read('../profile.css'),
    'sector-zero.css': read('../sector-zero.css'),
  };
  const sources: Record<string, string> = { 'build.mjs': BUILD };
  for (const f of readdirSync(new URL('./', import.meta.url), { recursive: true })) {
    const name = String(f);
    if (name.endsWith('.ts') && !name.endsWith('.test.ts')) sources[name] = read(`./${name}`);
  }
  /** Кнопка, вся надпись которой — крестик: глиф или вектор меню Sector Zero. */
  const CROSS =
    /<button\b[^>]*>(?:✕|×|<svg\b[^>]*><path d="M2\.5 2\.5l7 7M9\.5 2\.5l-7 7"\/><\/svg>)<\/button>/g;
  const tags = Object.entries(sources).flatMap(([file, src]) =>
    [...src.matchAll(CROSS)].map((m) => ({ file, tag: m[0].slice(0, m[0].indexOf('>') + 1) })),
  );
  /** Крестики, собранные через `createElement`: переменная и её `className`. */
  const made = Object.entries(sources).flatMap(([file, src]) =>
    [...src.matchAll(/(\w+)\.textContent = '(?:✕|×)'/g)].map((m) => ({
      file,
      el: m[1]!,
      cls: new RegExp(`${m[1]}\\.className = '([^']*)'`).exec(src)?.[1] ?? '',
    })),
  );

  it('у каждого крестика — класс .btn-x', () => {
    expect(tags.length).toBeGreaterThanOrEqual(25);
    // «Отмена» приказа и исключение из корпорации уже красные: это кнопки `.danger`.
    const bare = tags.filter(({ tag }) => !/class="[^"]*\b(btn-x|danger)\b/.test(tag));
    expect(bare).toEqual([]);
    expect(made.length).toBeGreaterThanOrEqual(2);
    expect(made.filter((x) => !/\bbtn-x\b/.test(x.cls))).toEqual([]);
  });

  it('вид крестика задан токенами: красная рамка', () => {
    const own = GAME_RULES.filter((r) => /^\.btn-x(:[\w-]+)?$/.test(r.sel));
    expect(own.map((r) => r.sel)).toContain('.btn-x');
    expect(own.find((r) => r.sel === '.btn-x')!.body).toMatch(/border:1px solid var\(--red\)/);
    expect(own.filter((r) => /#[0-9a-f]{3,8}\b|rgba?\(/i.test(r.body)).map((r) => r.sel)).toEqual(
      [],
    );
  });

  /** Классы и id крестиков из разметки: правило с ними в последнем звене красит крестик. */
  const marks = new Set([
    '.btn-x',
    ...[...tags.map(({ tag }) => /class="([^"]*)"/.exec(tag)?.[1] ?? ''), ...made.map((x) => x.cls)]
      .flatMap((cls) => cls.split(/\s+/))
      .filter((c) => c && !/^(btn-x|danger)$/.test(c))
      .map((c) => `.${c}`),
    ...tags.flatMap(({ tag }) => [...tag.matchAll(/\bid="([\w-]+)"/g)].map((m) => `#${m[1]}`)),
  ]);
  /** Рамка (любая, и `border: 0` тоже — она и снимет красную), цвет, фон целиком, тень.
   *  Подложку (`background-color`) экран даёт сам: крестику поверх картинки она нужна. */
  const X_LOOK =
    /(?<![-\w])(background|background-image|color|box-shadow|opacity|border(?:-(?:top|right|bottom|left))?(?:-(?:color|style|width))?)\s*:/;

  it.each(Object.keys(X_SHEETS))('%s: правило экрана не красит крестик', (name) => {
    const painted = rules(X_SHEETS[name]!)
      .filter((r) =>
        parts(r.sel).some((part) => {
          const s = subject(part);
          if (/:not\([^)]*\.btn-x\b/.test(s)) return false; // правило явно обходит крестики
          const bare = s.replace(/::?[\w-]+(\([^)]*\))?/g, '');
          if (name === 'build.mjs' && part === s && bare === '.btn-x') return false; // сам вид
          return [...bare.matchAll(/[.#][\w-]+/g)].some((m) => marks.has(m[0]));
        }),
      )
      .filter((r) => X_LOOK.test(r.body))
      .map((r) => `${r.sel} { ${X_LOOK.exec(r.body)![1]} }`);
    expect(painted).toEqual([]);
  });
});
