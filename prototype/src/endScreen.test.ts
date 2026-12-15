import { currencyIcon, currencyHtml } from './currencyIcons';
import { describe, it, expect, beforeAll } from 'vitest';
import { setLocale, t } from '../../localization/runtime';
import { newGame } from './game';
import { data } from './gameData';
import { fmtStamp } from './diploWindow';
import { DAY, HOUR } from './time';
import {
  buildStateFromMap,
  parseMatchMap,
  type GameState,
} from '../../packages/shared-core/src/index';
import pve6 from '../../data/maps/pve-6.json';
import {
  placementOf,
  outcomeTitle,
  endScreenHtml,
  operationResultHtml,
  runSummaryHtml,
  initEndScreen,
  type MatchEnd,
  type EndAction,
  type EndScreenHost,
} from './endScreen';
import type { AdOutcome, AdPlacement } from '../../decisions/adPlacements';

// REFM-20: locale pinned RU (see format.test.ts — Node has no browser language, so the
// runtime would fall back to EN and the label assertions would drift).
beforeAll(() => setLocale('ru'));

const endOf = (over: Partial<MatchEnd> = {}): MatchEnd => ({
  won: true,
  draw: false,
  why: 'порог очков взят',
  xp: 0,
  levelUp: null,
  ...over,
});

/** Матч с итоговой таблицей: три места с разными очками. */
function scored(): GameState {
  const s = newGame();
  s.match = {
    ...(s.match ?? {}),
    endedAt: s.time + 1000,
    scores: {
      p1: { total: 120, controlledPlanets: 4, fleets: 2, units: 7 },
      p2: { total: 300, controlledPlanets: 9, fleets: 5, units: 20 },
      p3: { total: 50, controlledPlanets: 1, fleets: 0, units: 1 },
    },
  } as GameState['match'];
  return s;
}

const view = { net: false, worldsFallback: 0, fmtStamp: (at: number) => `T${at}` };

/** Оверлей без DOM: стиль, разметка и делегированный клик — весь контракт панели. */
function fakeOverlay() {
  let handler: ((ev: unknown) => void) | null = null;
  const el = {
    innerHTML: '',
    style: { display: 'none' },
    addEventListener: (_t: string, h: (ev: unknown) => void) => {
      handler = h;
    },
  };
  return {
    el: el as unknown as HTMLElement,
    html: () => el.innerHTML,
    shown: () => el.style.display !== 'none',
    click: (which?: string) =>
      handler?.({ target: { closest: () => (which ? { dataset: { es: which } } : null) } }),
  };
}

function wired(over: Partial<EndScreenHost> = {}) {
  const ov = fakeOverlay();
  const state = scored();
  let end: MatchEnd | null = endOf();
  let hub = false;
  let net = false;
  const left: Array<[EndAction, boolean]> = [];
  const api = initEndScreen({
    root: () => ov.el,
    state: () => state,
    me: () => 'p1',
    end: () => end,
    dismiss: () => {
      if (end) end.dismissed = true;
    },
    clearEnd: () => {
      end = null;
    },
    hubVisible: () => hub,
    net: () => net,
    worldsFallback: () => 0,
    fmtStamp: (at) => `T${at}`,
    onLeave: (which, wasNet) => left.push([which, wasNet]),
    ...over,
  });
  return {
    api,
    ov,
    left,
    setHub: (v: boolean) => {
      hub = v;
    },
    setNet: (v: boolean) => {
      net = v;
    },
    setEnd: (v: MatchEnd | null) => {
      end = v;
    },
    getEnd: () => end,
  };
}

describe('итоги матча — место в таблице', () => {
  it('место считается по очкам, а не по порядку мест в объекте', () => {
    const r = placementOf({ p1: { total: 120 }, p2: { total: 300 }, p3: { total: 50 } }, 'p1');
    expect(r).toEqual({ place: 2, of: 3, total: 120 });
  });

  it('лидер — первый', () => {
    expect(placementOf({ p1: { total: 120 }, p2: { total: 300 } }, 'p2').place).toBe(1);
  });

  it('пустая таблица не делает вас «первым из ниоткуда»', () => {
    expect(placementOf({}, 'p1')).toEqual({ place: 0, of: 0, total: 0 });
  });

  it('вас нет в таблице — места нет', () => {
    expect(placementOf({ p2: { total: 10 } }, 'p1').place).toBe(0);
  });

  it('дробный счёт округляется — игроку показывают целое', () => {
    expect(placementOf({ p1: { total: 120.7 } }, 'p1').total).toBe(121);
  });
});

describe('итоги матча — заголовок исхода', () => {
  it('победа в одиночку и победа коалицией названы по-разному', () => {
    const solo = outcomeTitle(endOf({ won: true }), ['p1']);
    const coal = outcomeTitle(endOf({ won: true }), ['p1', 'p2']);
    expect(solo).not.toBe(coal);
  });

  it('ничья и поражение — свои заголовки', () => {
    const draw = outcomeTitle(endOf({ won: false, draw: true }), undefined);
    const loss = outcomeTitle(endOf({ won: false, draw: false }), undefined);
    expect(draw).not.toBe(loss);
    expect(loss).toBeTruthy();
  });
});

describe('итоги матча — разметка', () => {
  it('панель несёт исход, причину, счёт и три действия', () => {
    const html = endScreenHtml(scored(), 'p1', endOf(), view);
    expect(html).toContain('es-head win');
    expect(html).toContain('порог очков взят');
    expect(html).toContain('data-es="again"');
    expect(html).toContain('data-es="menu"');
    expect(html).toContain('data-es="board"');
  });

  it('показывает в итогах только игровой день', () => {
    const s = scored();
    s.startedAt = DAY;
    s.match.endedAt = s.startedAt + 104 * DAY + 8.2 * HOUR;
    const html = endScreenHtml(s, 'p1', endOf(), { ...view, fmtStamp });
    expect(html).toContain(`${t('end.time')}</dt><dd>День 105</dd>`);
    expect(html.match(/День 105/g)).toHaveLength(1);
    expect(html).not.toContain('08:12');
  });

  it('числа берутся из счёта матча, а не досчитываются', () => {
    const html = endScreenHtml(scored(), 'p1', endOf(), view);
    const v = (label: string, n: number) => `<span class="es-k">${t(label)}</span><b class="es-v">${n}</b>`;
    expect(html).toContain(v('end.provinces', 4)); // провинции из снимка
    expect(html).toContain(v('end.fleets', 2));
    expect(html).toContain(v('end.units', 7));
  });

  it('без провинций в счёте берётся запасное значение хоста', () => {
    const s = scored();
    s.match!.scores!.p1 = { total: 10 } as never;
    const html = endScreenHtml(s, 'p1', endOf(), { ...view, worldsFallback: 42 });
    expect(html).toContain(`<span class="es-k">${t('end.provinces')}</span><b class="es-v">42</b>`);
  });

  it('строка опыта появляется только когда опыт начислен', () => {
    expect(endScreenHtml(scored(), 'p1', endOf({ xp: 0 }), view)).not.toContain('es-xp');
    expect(endScreenHtml(scored(), 'p1', endOf({ xp: 25 }), view)).toContain('es-xp');
  });

  it('повышение уровня показывается отдельной отметкой', () => {
    const html = endScreenHtml(scored(), 'p1', endOf({ xp: 25, levelUp: 3 }), view);
    expect(html).toContain('lvl');
  });

  it('«ещё раз» в сети и в соло подписано по-разному', () => {
    const solo = endScreenHtml(scored(), 'p1', endOf(), { ...view, net: false });
    const net = endScreenHtml(scored(), 'p1', endOf(), { ...view, net: true });
    const label = (h: string) => h.slice(h.indexOf('data-es="again"')).slice(0, 60);
    expect(label(solo)).not.toBe(label(net));
  });

  it('причина конца экранируется — она попадает в innerHTML (CWE-79)', () => {
    const html = endScreenHtml(
      scored(),
      'p1',
      endOf({ why: '<img src=x onerror=alert(1)>' }),
      view,
    );
    expect(html).toContain('&lt;img');
    expect(html).not.toContain('<img src=x');
  });
});

describe('итоги матча — таблица партии (макет 2026-12-02)', () => {
  it('стороны по очкам, своя строка отмечена, имена экранируются; цвет — как на карте', () => {
    const s = scored();
    s.players.p2!.name = '<b>Orion</b>';
    const html = endScreenHtml(s, 'p1', endOf(), { ...view, color: (seat) => (seat === 'p1' ? '#35d6e6' : '#e5484d') });
    // Места нет в снимке игроков — строка подписана самим местом, а не пустотой.
    const shown = (seat: string) => (seat === 'p2' ? '&lt;b&gt;Orion&lt;/b&gt;' : (s.players[seat]?.name ?? seat));
    const order = ['p2', 'p1', 'p3'].map((seat) => html.indexOf(`<b>${shown(seat)}</b>`));
    expect(order.every((i) => i > 0)).toBe(true);
    expect(order[0]).toBeLessThan(order[1]!);
    expect(order[1]).toBeLessThan(order[2]!);
    expect(html).not.toContain('<b>Orion</b>');
    expect(html).toContain('<li class="es-tr me"><span class="es-place">2</span>');
    expect(html).toContain('style="--side:#35d6e6"');
    expect(html).toContain('es-main nolikes'); // соло: колонки отметок нет
  });

  it('сетевой матч: колонка отметок — то, что решила панель лайков', () => {
    const html = endScreenHtml(scored(), 'p1', endOf(), {
      ...view,
      commanderName: (seat) => seat === 'p1' ? 'Moksim' : undefined,
      likes: { hint: '<p class="es-likes-hint">hint</p>', note: 'отказ', cell: (seat) => `<i data-cell="${seat}"></i>` },
    });
    expect(html).toContain('<b>Moksim</b>');
    expect(html).not.toContain('nolikes');
    for (const seat of ['p1', 'p2', 'p3']) expect(html).toContain(`<i data-cell="${seat}"></i>`);
    expect(html).toContain('<p class="es-likes-hint">hint</p>');
    expect(html).toContain('<p class="es-note" role="status">отказ</p>');
  });

  it('одна сторона — таблицы нет, окно узкое', () => {
    const s = scored();
    s.match!.scores = { p1: { total: 5 } } as never;
    const html = endScreenHtml(s, 'p1', endOf(), view);
    expect(html).not.toContain('es-table');
    expect(html.startsWith('<div class="es-box">')).toBe(true);
  });
});

describe('итоги матча — когда панель показывается', () => {
  it('матч закончен — панель видна', () => {
    const w = wired();
    w.api.render();
    expect(w.ov.shown()).toBe(true);
    expect(w.ov.html()).toContain('es-box');
  });

  it('матч идёт — панели нет', () => {
    const w = wired();
    w.setEnd(null);
    w.api.render();
    expect(w.ov.shown()).toBe(false);
  });

  it('поверх хаба панель НЕ показывается (BF-29: «Победа!» над меню — ложь)', () => {
    const w = wired();
    w.api.render();
    expect(w.ov.shown()).toBe(true);
    w.setHub(true);
    w.api.render();
    expect(w.ov.shown()).toBe(false);
  });

  it('вернулись в матч — панель вернулась', () => {
    const w = wired();
    w.setHub(true);
    w.api.render();
    w.setHub(false);
    w.api.render();
    expect(w.ov.shown()).toBe(true);
  });

  it('игрок закрыл панель ради стола — она не всплывает обратно', () => {
    const w = wired();
    w.api.render();
    w.ov.click('board');
    w.api.render();
    expect(w.ov.shown()).toBe(false);
    expect(w.getEnd()).not.toBeNull(); // итог остался, скрыта только панель
  });
});

describe('итоги матча — уход', () => {
  it('«ещё раз» отдаётся хозяину с пометкой режима', () => {
    const w = wired();
    w.api.render();
    w.ov.click('again');
    expect(w.left).toEqual([['again', false]]);
    expect(w.getEnd()).toBeNull(); // итог сброшен, над хабом не всплывёт
  });

  it('в сетевом матче тот же выбор помечен как сетевой', () => {
    const w = wired();
    w.setNet(true);
    w.api.render();
    w.ov.click('again');
    expect(w.left).toEqual([['again', true]]);
  });

  it('«в меню» — отдельное намерение', () => {
    const w = wired();
    w.api.render();
    w.ov.click('menu');
    expect(w.left).toEqual([['menu', false]]);
  });

  it('клик мимо кнопок ничего не делает', () => {
    const w = wired();
    w.api.render();
    w.ov.click();
    expect(w.left).toEqual([]);
    expect(w.getEnd()).not.toBeNull();
  });

  it('«посмотреть стол» уходом НЕ считается', () => {
    const w = wired();
    w.api.render();
    w.ov.click('board');
    expect(w.left).toEqual([]);
  });
});

describe('итог забега Sector Zero — без счёта и места (решение владельца 2026-09-24)', () => {
  it('у забега нет места, очков и таблицы партии — у обычной партии они есть', () => {
    const run = endScreenHtml(scored(), 'p1', endOf({ runReward: 7 }), view);
    expect(run).not.toContain(t('end.rank'));
    expect(run).not.toContain('es-table');
    const match = endScreenHtml(scored(), 'p1', endOf(), view);
    expect(match).toContain(`<dt class="es-kick">${t('end.rank')}</dt><dd>2<small> / 3</small></dd>`);
    expect(match).toContain(`<dt class="es-kick">${t('end.points')}</dt><dd>120</dd>`);
    expect(match).toContain('es-table');
  });
});

describe('итог учебного полигона (§14)', () => {
  it('без счёта, места и опыта; «ещё раз» — повтор обучения', () => {
    const html = endScreenHtml(scored(), 'p1', endOf({ training: true }), view);
    expect(html).not.toContain(t('end.rank'));
    expect(html).not.toContain('es-table');
    expect(html).toContain(t('training.end.reward-taken'));
    expect(html).toContain('Повторить обучение');
  });

  it('первая победа показывает стартовый пакет, поражение — за что он выдаётся (§14.7)', () => {
    const won = endScreenHtml(
      scored(),
      'p1',
      endOf({ training: true, trainingReward: { research: 3, warrants: 20 } }),
      view,
    );
    expect(won).toContain(currencyHtml(t('training.end.reward', { n: 3, m: 20 })));
    const lost = endScreenHtml(scored(), 'p1', endOf({ training: true, won: false }), view);
    expect(lost).toContain(t('training.end.none'));
  });
});

describe('боевой счёт в итогах (PVR-6.20)', () => {
  it('PvE-матч: потеряно и уничтожено — из счёта ядра, по своему месту', () => {
    const s = scored();
    s.pve = {
      waveNumber: 10,
      totalWaves: 10,
      npcPlayerId: 'p3',
      tally: { p1: { lost: 12, destroyed: 87 }, p2: { lost: 1, destroyed: 2 } },
    };
    const html = endScreenHtml(s, 'p1', endOf({ runReward: 7 }), view);
    expect(html).toContain(`<span class="es-k">${t('end.lost')}</span><b class="es-v">12</b>`);
    expect(html).toContain(`<span class="es-k">${t('end.destroyed')}</span><b class="es-v">87</b>`);
  });

  it('счёта ещё нет — нули, а не пустое место', () => {
    const s = scored();
    s.pve = { waveNumber: 1, totalWaves: 10, npcPlayerId: 'p3' };
    const html = endScreenHtml(s, 'p1', endOf({ runReward: 7 }), view);
    expect(html).toContain(`<span class="es-k">${t('end.lost')}</span><b class="es-v">0</b>`);
    expect(html).toContain(`<span class="es-k">${t('end.destroyed')}</span><b class="es-v">0</b>`);
  });

  it('не PvE — строк счёта нет', () => {
    const html = endScreenHtml(scored(), 'p1', endOf(), view);
    expect(html).not.toContain(t('end.lost'));
    expect(html).not.toContain(t('end.destroyed'));
    expect(html).toContain('<ul class="es-stats">');
  });
});

describe('итог забега Sector Zero — по частям (PVR-5.4)', () => {
  const summary = {
    attempt: 3,
    chapter: 'pve-2',
    won: true,
    waves: 10,
    totalWaves: 10,
    base: 14,
    objectives: [
      { id: 'mission.salvage', total: 4, complete: true, paid: 3 },
      { id: 'mission.recon', total: 14, complete: false, paid: 0 },
    ],
    bonus: 3,
    total: 17,
    warrants: 85,
    unlocked: 2,
  };

  it('забег, победа и каждая задача — отдельными строками, сумма и открытое — внизу', () => {
    const html = runSummaryHtml(summary);
    expect(html).toContain('Экспедиция: волн 10 из 10');
    // 14 = 10 волн + 4 за победу: строка волн и строка победы — каждая своим числом.
    expect(html).toContain(`<span>${t('sector-zero.end.waves', { n: 10, m: 10 })}</span><b>+10</b>`);
    expect(html).toContain(`<span>${t('sector-zero.end.victory')}</span><b>+4</b>`);
    expect(html).toContain('✓ Сбор материалов');
    expect(html).toContain('✗ Разведка: опознать 14 провинций');
    expect(html).toContain(`+17 данных экспедиций · +85 ${currencyIcon('warrants')}`);
    expect(html).toContain('откроется новых задач: 2');
  });

  it('без победы строки «Победа» нет, без открытого — нет строки про следующий заход', () => {
    const html = runSummaryHtml({ ...summary, won: false, base: 11, unlocked: 0 });
    expect(html).not.toContain('Победа');
    expect(html).not.toContain('откроется');
  });

  it('медали сохранённых ветеранов — своей строкой, и только когда они платят (VET-7)', () => {
    const html = runSummaryHtml({ ...summary, veterans: 5, total: 22, warrants: 110 });
    expect(html).toContain(`<span>${t('sector-zero.end.veterans')}</span><b>+5</b>`);
    expect(runSummaryHtml(summary)).not.toContain(t('sector-zero.end.veterans'));
  });

  it('уничтоженные враги — своей строкой в Варрантах, и при поражении тоже (2026-09-25)', () => {
    const html = runSummaryHtml({ ...summary, won: false, base: 1, kills: 23, killWarrants: 23, warrants: 28 });
    expect(html).toContain(`<span>${t('sector-zero.end.kills', { n: 23 })}</span><b>+23 ${currencyIcon('warrants')}</b>`);
    expect(html).toContain(`+28 ${currencyIcon('warrants')}`); // в сумме Варрантов — вместе с ними
    // Ноль уничтоженных — строки нет, как у медалей: «+0» ничего не сообщает.
    expect(runSummaryHtml({ ...summary, kills: 0, killWarrants: 0 })).not.toContain(t('sector-zero.end.kills', { n: 0 }));
    // Убитые до первой волны не платят (PVR-6.38) — и строки о них нет: число стоит в сетке ✹.
    expect(runSummaryHtml({ ...summary, kills: 3, killWarrants: 0 })).not.toContain(t('sector-zero.end.kills', { n: 3 }));
  });

  it('панель берёт разбивку вместо одной суммы, когда она есть', () => {
    const html = endScreenHtml(scored(), 'p1', endOf({ runReward: 17, runSummary: summary }), {
      net: false,
      worldsFallback: 0,
      fmtStamp: () => '',
    });
    expect(html).toContain('es-run');
    // Повтор главы — главная кнопка засчитанного забега (п. 6 предложений владельцу).
    expect(html).toContain('data-es="replay"');
    expect(html).toContain('Сыграть главу снова');
    // Главная одна (UIX-11.2): при повторе главы «подготовка» — вторичная.
    expect(html).toContain('class="es-btn wide btn-main btn-cut" data-es="replay"');
    expect(html).toContain('class="es-btn btn-second btn-cut" data-es="again"');
    const bare = endScreenHtml(scored(), 'p1', endOf({ runReward: 17 }), { net: false, worldsFallback: 0, fmtStamp: () => '' });
    expect(bare).not.toContain('es-run');
    expect(bare).not.toContain('data-es="replay"');
    expect(bare).toContain('class="es-btn btn-main btn-cut" data-es="again"');
  });
});

describe('×2 к награде забега на экране итогов (YAG-3.2, место run.double)', () => {
  const runSummary = {
    attempt: 3,
    chapter: 'pve-1',
    won: false,
    waves: 6,
    totalWaves: 10,
    base: 7,
    objectives: [],
    bonus: 0,
    total: 7,
    warrants: 35,
    unlocked: 0,
  };
  const ranEnd = (): MatchEnd => endOf({ runReward: 7, runSummary });
  const offer = { research: 7, warrants: 35 };

  /** Хост удвоения: ролик отвечает, когда тест скажет, — видно, что делает экран, пока он идёт. */
  function doubleHost() {
    let available: typeof offer | null = offer;
    let answer: ((o: AdOutcome) => void) | null = null;
    const watched: AdPlacement[] = [];
    let applied = 0;
    const host: NonNullable<EndScreenHost['double']> = {
      offer: () => available,
      watchAd: (placement) => {
        watched.push(placement);
        return new Promise((resolve) => (answer = resolve));
      },
      apply: () => {
        applied++;
        available = null; // удвоение одно на забег
        return true;
      },
    };
    return {
      host,
      watched,
      applied: () => applied,
      answer: async (o: AdOutcome) => {
        answer?.(o);
        await Promise.resolve();
        await Promise.resolve();
      },
    };
  }

  it('кнопка стоит под наградой и называет и ролик, и сколько придёт', () => {
    const html = endScreenHtml(scored(), 'p1', ranEnd(), { ...view, double: offer });
    expect(html).toContain('data-es="double"');
    expect(html).toContain(`Удвоить за рекламу: +7 данных · +35 ${currencyIcon('warrants')}`);
    const at = html.indexOf('data-es="double"');
    expect(at).toBeGreaterThan(html.indexOf('es-total'));
    expect(at).toBeLessThan(html.indexOf('es-acts'));
  });

  it('без разбивки забега кнопки нет — удвоилась бы награда прошлого забега', () => {
    const html = endScreenHtml(scored(), 'p1', endOf({ runReward: 7 }), { ...view, double: offer });
    expect(html).not.toContain('data-es="double"');
  });

  it('нет предложения (ни рекламы, ни неудвоенной награды) — нет и кнопки', () => {
    expect(endScreenHtml(scored(), 'p1', ranEnd(), view)).not.toContain('data-es="double"');
  });

  it('ролик — только по нажатию: отрисовка его не зовёт', () => {
    const d = doubleHost();
    const w = wired({ double: d.host });
    w.setEnd(ranEnd());
    for (let i = 0; i < 5; i++) w.api.render();
    expect(w.ov.html()).toContain('data-es="double"');
    expect(d.watched).toEqual([]);
  });

  it('досмотрел — удвоение начислено один раз, кнопка ушла, сказано, сколько пришло', async () => {
    const d = doubleHost();
    const w = wired({ double: d.host });
    w.setEnd(ranEnd());
    w.api.render();
    w.ov.click('double');
    expect(d.watched).toEqual(['run.double']);
    await d.answer('ok');
    w.api.render();
    expect(d.applied()).toBe(1);
    expect(w.ov.html()).not.toContain('data-es="double"');
    expect(w.ov.html()).toContain(`Награда удвоена: +7 данных · +35 ${currencyIcon('warrants')}.`);
  });

  it('закрыл раньше или рекламы нет — ничего не начислено, причина названа', async () => {
    for (const [outcome, text] of [
      ['cancelled', 'Ролик не досмотрен'],
      ['unavailable', 'Реклама сейчас недоступна'],
    ] as const) {
      const d = doubleHost();
      const w = wired({ double: d.host });
      w.setEnd(ranEnd());
      w.api.render();
      w.ov.click('double');
      await d.answer(outcome);
      w.api.render();
      expect(d.applied()).toBe(0);
      expect(w.ov.html()).toContain(text);
      expect(w.ov.html()).toContain('data-es="double"'); // можно попробовать снова
    }
  });

  it('второй тап, пока ролик идёт, второго ролика не зовёт', () => {
    const d = doubleHost();
    const w = wired({ double: d.host });
    w.setEnd(ranEnd());
    w.api.render();
    w.ov.click('double');
    w.ov.click('double');
    expect(d.watched).toHaveLength(1);
  });

  it('итог нажатия уходит вместе с панелью — на следующем забеге его нет', async () => {
    const d = doubleHost();
    const w = wired({ double: d.host });
    w.setEnd(ranEnd());
    w.api.render();
    w.ov.click('double');
    await d.answer('cancelled');
    w.api.render();
    expect(w.ov.html()).toContain('Ролик не досмотрен');
    w.ov.click('menu');
    w.api.render(); // итога нет — панель спрятана
    w.setEnd(ranEnd());
    w.api.render();
    expect(w.ov.html()).not.toContain('Ролик не досмотрен');
  });

  it('нажатие ×2 — не уход: итог остаётся, хозяину уход не отдан', () => {
    const d = doubleHost();
    const w = wired({ double: d.host });
    w.setEnd(ranEnd());
    w.api.render();
    w.ov.click('double');
    expect(w.left).toEqual([]);
    expect(w.getEnd()).not.toBeNull();
  });
});

describe('итог операции главы VI — честный отчёт (PVR-8.5, §8.9)', () => {
  /** Конец забега главы VI: штурм начат, доки найдены, союзник на связи с первой минуты. */
  function sixEnd(evacuated: number, taken: string[], broken: string[]): GameState {
    const s = {
      ...buildStateFromMap(parseMatchMap(pve6), data),
      pve: { waveNumber: 3, totalWaves: 10, npcPlayerId: 'swarm' },
    } as GameState;
    s.missionFacts = {
      ...s.missionFacts,
      found: { p1: ['quarantine_docks'] },
      evacuated: { p1: evacuated },
    };
    for (const id of taken) s.planets[id] = { ...s.planets[id]!, owner: 'p1' };
    for (const id of broken) s.operation!.forces[id]!.brokenAt = 1;
    return s;
  }
  const won = (): GameState => {
    const s = sixEnd(
      3,
      ['complex', 'north_foundry', 'west_foundry'],
      ['swarm_guard', 'swarm_host', 'swarm_reserve'],
    );
    s.operation!.completedAt = 1;
    return s;
  };
  const SAY = '<p class="es-op-say">Союзный офицер: «Задача выполнена, командир».</p>';

  it('победа — три результата выполнены, в порядке отчёта: очаги, главные силы, люди', () => {
    const s = won();
    const html = operationResultHtml(s, 'p1');
    expect(html).toBe(
      '<div class="es-run es-op"><ul>' +
        '<li class="task done"><span>✓ Очаги подавлены</span><b>3/3</b></li>' +
        '<li class="task done"><span>✓ Главные силы разгромлены</span><b>3/3</b></li>' +
        '<li class="task done"><span>✓ Люди выведены</span><b>3/3</b></li>' +
        '</ul>' +
        SAY +
        '</div>',
    );
    expect(endScreenHtml(s, 'p1', endOf({ runReward: 7 }), view)).toContain(html);
  });

  it('поражение — сделанное и несделанное видно, ложного «всё выполнено» нет', () => {
    const s = sixEnd(1, ['north_foundry', 'west_foundry'], ['swarm_host']);
    s.operation!.lostAt = 1;
    const html = operationResultHtml(s, 'p1');
    expect(html).toContain('<li class="task"><span>✗ Очаги подавлены</span><b>2/3</b></li>');
    expect(html).toContain(
      '<li class="task"><span>✗ Главные силы разгромлены</span><b>1/3</b></li>',
    );
    expect(html).toContain('<li class="task"><span>✗ Люди выведены</span><b>1/3</b></li>');
    expect(html).not.toContain('✓');
    expect(html).not.toContain('es-op-say');
  });

  it('реплика офицера — только после победы и при союзнике на связи', () => {
    // Всё выполнено, но вердикта ещё нет — реплики нет.
    const done = won();
    delete done.operation!.completedAt;
    expect(operationResultHtml(done, 'p1')).not.toContain('es-op-say');
    // Связи с союзником нет — нет и его реплики.
    const alone = won();
    alone.missionFacts = { ...alone.missionFacts, contacted: {} };
    expect(operationResultHtml(alone, 'p1')).toContain('✓ Люди выведены');
    expect(operationResultHtml(alone, 'p1')).not.toContain('es-op-say');
  });

  it('у других глав и партий отчёта операции нет', () => {
    expect(operationResultHtml(scored(), 'p1')).toBe('');
    expect(endScreenHtml(scored(), 'p1', endOf(), view)).not.toContain('es-op');
  });
});


describe('main-game receipt integration', () => {
  it('reads receipts only for a visible network main-game result', async () => {
    let reads = 0;
    const h = wired({ rewards: { matchId: () => 'm1', read: async () => { reads++; return { receipts: [], finalReady: true }; } } });
    h.api.render();
    expect(reads).toBe(0);
    h.setNet(true);
    h.setEnd(endOf({ runReward: 5 }));
    h.api.render();
    expect(reads).toBe(0);
    h.setEnd(endOf());
    h.setHub(true);
    h.api.render();
    expect(reads).toBe(0);
    h.setHub(false);
    h.api.render();
    await Promise.resolve();
    expect(reads).toBe(1);
    expect(h.ov.html()).toContain('Подтверждённой награды пока нет');
  });
});
