import { describe, it, expect, beforeAll } from 'vitest';
import { setLocale, t, tData } from '../../localization/runtime';
import { data } from './gameData';
import {
  sciInfluenceText,
  sciPickBodyHtml,
  sciCouncilRowHtml,
  initSciPick,
  COUNCIL_SIZE,
  type SciPickHost,
} from './sciPick';

// REFM-18: locale pinned RU (see format.test.ts — Node has no browser language, so the
// runtime would fall back to EN and the label assertions would drift).
beforeAll(() => setLocale('ru'));

const branchLabel = (b: string) => `ветка-${b}`;
const ids = () => Object.keys(data.scientists);

/** Node has no DOM — окно только красит innerHTML, дёргает класс и делегирует клики. */
function fakeWin(): {
  root: HTMLElement;
  body: HTMLElement;
  html: () => string;
  fire: (target: unknown) => void;
  shown: () => boolean;
} {
  let handler: ((ev: unknown) => void) | null = null;
  const classes = new Set<string>();
  const body = { innerHTML: '' };
  const root = {
    classList: {
      add: (c: string) => classes.add(c),
      remove: (c: string) => classes.delete(c),
      contains: (c: string) => classes.has(c),
    },
    addEventListener: (_t: string, h: (ev: unknown) => void) => {
      handler = h;
    },
  };
  return {
    root: root as unknown as HTMLElement,
    body: body as unknown as HTMLElement,
    html: () => body.innerHTML,
    fire: (target: unknown) => handler?.({ target }),
    shown: () => classes.has('show'),
  };
}

/** Клик, чей `closest(sel)` отвечает только на тот селектор, в который мы целимся. */
function click(sel: string, dataset: Record<string, string> = {}, extra: object = {}): unknown {
  return {
    closest: (q: string) => (q === sel ? { dataset, hasAttribute: () => false } : null),
    ...extra,
  };
}

function hostOf(over: Partial<SciPickHost> = {}): SciPickHost {
  let chosen: string[] = [];
  return {
    root: () => fakeWin().root,
    body: () => fakeWin().body,
    data: () => data,
    branchLabel,
    chosen: () => chosen,
    setChosen: (v) => {
      chosen = v;
    },
    ...over,
  };
}

describe('совет учёных — влияние кандидата', () => {
  it('генералист описан как генералист, без ветки', () => {
    const generalist = ids().find((id) => !data.scientists[id]!.branch);
    expect(generalist).toBeDefined();
    const text = sciInfluenceText(generalist!, data, branchLabel);
    expect(text).not.toContain('ветка-');
    expect(text.length).toBeGreaterThan(0);
  });

  it('у специалиста названа его ветка', () => {
    const spec = ids().find((id) => data.scientists[id]!.branch);
    const def = data.scientists[spec!]!;
    expect(sciInfluenceText(spec!, data, branchLabel)).toContain(`ветка-${def.branch}`);
  });

  it('неизвестный id не роняет окно, а даёт пустую строку', () => {
    expect(sciInfluenceText('нет-такого', data, branchLabel)).toBe('');
  });

  it('перечисляются только технологии, закрытые БЕЗ учёного', () => {
    const gated = Object.values(data.technologies).filter((td) =>
      (td.conditions ?? []).some((c) => c.type === 'has_scientist'),
    );
    const withGate = ids().find((id) => {
      const b = data.scientists[id]!.branch;
      return b && gated.some((td) => td.branch === b);
    });
    // BAL-13: прежде здесь стоял `if (!withGate) return` — тест молча выходил, когда
    // такого учёного в каталоге нет, и дыру в ростере поймать не мог (ровно из-за неё
    // он и оставался зелёным). Теперь отсутствие кандидата — ПАДЕНИЕ: гейченный узел
    // без лидера ветки означает, что узел недостижим, и молчать об этом нельзя.
    // Парная проверка на стороне данных — в `schemas.test.ts`.
    expect(
      withGate,
      'в каталоге нет учёного, чья ветка несёт гейченный узел — узел недостижим',
    ).toBeDefined();
    const text = sciInfluenceText(withGate!, data, branchLabel);
    const mine = gated.filter((td) => td.branch === data.scientists[withGate!]!.branch);
    // Имя из каталога попало в строку — ЛОКАЛИЗОВАННОЕ. Прежде тут стоял кусок
    // английского `name`, и тест был зелёным ровно потому, что перевода не было:
    // на TT-4 у технологий завелись ключи `data.*`, и сырое имя перестало доезжать.
    expect(text).toContain(tData(mine[0]!.name));
  });

  it('учёный своей линии (Наместник) называет её, а лидер ветки её не открывает (BAL-19)', () => {
    const line = Object.values(data.technologies)
      .filter((td) =>
        (td.conditions ?? []).some((c) => c.type === 'has_scientist' && c.scientist === 'viceroy'),
      )
      .map((td) => tData(td.name));
    expect(line).toHaveLength(3);
    const own = sciInfluenceText('viceroy', data, branchLabel);
    expect(own).toBe(t('scipick.opens-own', { list: line.join(', ') }));
    const curator = sciInfluenceText('overseer', data, branchLabel);
    for (const name of line) expect(curator).not.toContain(name);
    // Генералист без своей линии остаётся генералистом.
    expect(sciInfluenceText('polymath', data, branchLabel)).toBe(t('scipick.generalist'));
  });
});

describe('совет учёных — разметка окна', () => {
  it('при сбое предлагает повтор и разрешает только стартового учёного', () => {
    const html = sciPickBodyHtml([], data, branchLabel, 'failed');
    expect(html).toContain(t('arsenal.scientist.failed'));
    expect(html).toContain('sp-retry');
    expect(html).toContain('data-spadd="polymath" disabled');
    expect(html).toContain('data-spadd="overseer">');
    expect(html).not.toContain('0/400');
  });

  it('пустой совет показывает два слота и гасит подтверждение', () => {
    const html = sciPickBodyHtml([], data, branchLabel);
    expect(html.match(/sp-slot empty/g)).toHaveLength(COUNCIL_SIZE);
    expect(html).toContain('id="sp-go" disabled');
  });

  it('показывает всех, сначала доступных, затем закрытых с замком и прогрессом', () => {
    const html = sciPickBodyHtml(['overseer'], data, branchLabel, {
      thresholds: { overseer: 100, polymath: 400, bastion_marshal: 100 },
      shards: { overseer: 100, bastion_marshal: 100, polymath: 350 },
    });
    expect(html.match(/data-spadd=/g)).toHaveLength(ids().length - 1);
    expect(html).not.toContain('data-spadd="overseer"');
    expect(html).toContain('data-spadd="polymath" disabled');
    expect(html).toContain('350/400');
    expect(html).toContain('sp-lock');
    expect(html).toContain('data-spadd="bastion_marshal">');
    expect(html.indexOf('data-spadd="bastion_marshal"')).toBeLessThan(html.indexOf('data-spadd="polymath"'));
    expect(html).not.toContain('id="sp-go" disabled');
  });

  it('переносит выбранного из списка в портрет с его специализацией', () => {
    const html = sciPickBodyHtml(['overseer'], data, branchLabel);
    const slots = html.split('class="sp-roster"')[0]!;
    expect(slots).toContain('Куратор');
    expect(slots).toContain('art-scientist');
    expect(slots).toContain(sciInfluenceText('overseer', data, branchLabel));
    expect(html).not.toContain('data-spadd="overseer"');
  });

  it('полный совет открывает подтверждение', () => {
    const html = sciPickBodyHtml(ids().slice(0, COUNCIL_SIZE), data, branchLabel);
    expect(html).not.toContain('sp-slot empty');
    expect(html).toMatch(/id="sp-go"(?! disabled)/);
  });

  it('полная пара допускает замену без предварительного снятия', () => {
    const html = sciPickBodyHtml(ids().slice(0, COUNCIL_SIZE), data, branchLabel);
    expect(html.match(/data-spadd="[^"]+">/g)).toHaveLength(ids().length - COUNCIL_SIZE);
    expect(html).toContain(t('scipick.full'));
  });

  it('при неполном совете свободные кандидаты доступны', () => {
    const html = sciPickBodyHtml([ids()[0]!], data, branchLabel);
    const free = (html.match(/data-spadd="[^"]+">/g) ?? []).length;
    expect(free).toBe(ids().length - 1);
  });

  it('окно предупреждает о необратимости выбора', () => {
    expect(sciPickBodyHtml([], data, branchLabel)).toContain('sp-warn');
  });

  it('каждый слот совета можно снять', () => {
    const html = sciPickBodyHtml(ids().slice(0, COUNCIL_SIZE), data, branchLabel);
    for (let i = 0; i < COUNCIL_SIZE; i++) expect(html).toContain(`data-sprm="${i}"`);
  });

});

describe('совет учёных — клики', () => {
  function wired(initial: string[] = [], stock?: SciPickHost['stock']) {
    const win = fakeWin();
    let chosen = [...initial];
    const api = initSciPick(
      hostOf({
        ...(stock ? { stock } : {}),
        root: () => win.root,
        body: () => win.body,
        chosen: () => chosen,
        setChosen: (v) => {
          chosen = v;
        },
      }),
    );
    return {
      win,
      api,
      get chosen() {
        return chosen;
      },
    };
  }

  it('open() показывает окно и красит его', () => {
    const w = wired();
    expect(w.win.shown()).toBe(false);
    w.api.open();
    expect(w.win.shown()).toBe(true);
    expect(w.win.html()).toContain('sp-roster');
  });

  it('выбор кандидата пополняет совет', () => {
    const w = wired();
    w.api.open();
    w.win.fire(click('[data-spadd]', { spadd: ids()[0]! }));
    expect(w.chosen).toEqual([ids()[0]!]);
  });

  it('повторный выбор того же не удваивает его в совете', () => {
    const w = wired([ids()[0]!]);
    w.api.open();
    w.win.fire(click('[data-spadd]', { spadd: ids()[0]! }));
    expect(w.chosen).toEqual([ids()[0]!]);
  });

  it('меняет только отмеченное место, возвращает прежнего кандидата в список', () => {
    const w = wired(['polymath', 'void_admiral']);
    w.api.open();
    w.win.fire(click('[data-spslot]', { spslot: '1' }));
    expect(w.chosen).toEqual(['polymath', 'void_admiral']);
    w.win.fire(click('[data-spadd]', { spadd: 'overseer' }));
    expect(w.chosen).toEqual(['polymath', 'overseer']);
    expect(w.win.html()).toContain('data-spadd="void_admiral"');
    expect(w.win.html()).not.toContain('data-spadd="overseer"');
  });

  it('отклоняет закрытых и неизвестных даже при устаревшем событии, допускает одного в сети', () => {
    const w = wired(['overseer'], () => ({ thresholds: { overseer: 100, polymath: 400 }, shards: { overseer: 100 } }));
    w.api.open();
    w.win.fire(click('[data-spadd]', { spadd: 'polymath' }));
    w.win.fire(click('[data-spadd]', { spadd: 'no-such-id' }));
    expect(w.chosen).toEqual(['overseer']);
    w.win.fire(click('#none', {}, { id: 'sp-go' }));
    expect(w.win.shown()).toBe(false);
  });

  it('снятие освобождает слот', () => {
    const w = wired(ids().slice(0, COUNCIL_SIZE));
    w.api.open();
    w.win.fire(click('[data-sprm]', { sprm: '0' }));
    expect(w.chosen).toEqual([ids()[1]!]);
  });

  it('подтверждение закрывает окно только при полном совете', () => {
    const half = wired([ids()[0]!]);
    half.api.open();
    half.win.fire(click('#none', {}, { id: 'sp-go' }));
    expect(half.win.shown()).toBe(true); // неполный совет — окно держится

    const full = wired(ids().slice(0, COUNCIL_SIZE));
    full.api.open();
    full.win.fire(click('#none', {}, { id: 'sp-go' }));
    expect(full.win.shown()).toBe(false);
  });

  it('«Закрыть» закрывает окно и оставляет выбор как есть', () => {
    const w = wired([ids()[0]!]);
    w.api.open();
    w.win.fire(click('.sp-cancel'));
    expect(w.win.shown()).toBe(false);
    expect(w.chosen).toEqual([ids()[0]!]);
  });

  it('чужой клик ничего не меняет', () => {
    const w = wired([ids()[0]!]);
    w.api.open();
    w.win.fire(click('.что-то-другое'));
    expect(w.chosen).toEqual([ids()[0]!]);
    expect(w.win.shown()).toBe(true);
  });
});

describe('совет учёных — строка на экране настройки (REFM-126.1)', () => {
  it('показывает обоих посвящённых по именам — ЛОКАЛИЗОВАННЫМ', () => {
    // `tData`, а не `t`: строка совета и карточка ростера обязаны называть учёного
    // одинаково. До BAL-13 строка звала `t(name)`, промахивалась по английскому имени
    // и печатала «Void Admiral» там, где карточка рядом писала «Космоадмирал».
    const two = ids().slice(0, COUNCIL_SIZE);
    const html = sciCouncilRowHtml(two, data);
    for (const id of two) {
      const name = data.scientists[id]!.name;
      expect(html).toContain(tData(name));
      expect(html, `имя «${name}» доехало непереведённым`).not.toContain(name);
    }
  });

  it('пустой совет назван пустым, а не пустотой', () => {
    const html = sciCouncilRowHtml([], data);
    expect(html).toContain(t('setup.council.empty'));
  });

  it('строка — кнопка, открывающая окно заново', () => {
    expect(sciCouncilRowHtml([], data)).toContain(`data-council="open"`);
    expect(sciCouncilRowHtml(ids().slice(0, COUNCIL_SIZE), data)).toContain(`data-council="open"`);
  });

  it('неполный совет виден как неполный — иначе игрок не заметит потерю', () => {
    expect(sciCouncilRowHtml([ids()[0]!], data)).toContain('partial');
    expect(sciCouncilRowHtml(ids().slice(0, COUNCIL_SIZE), data)).not.toContain('partial');
  });

  it('неизвестный id не роняет строку', () => {
    expect(() => sciCouncilRowHtml(['нет-такого'], data)).not.toThrow();
  });
});
