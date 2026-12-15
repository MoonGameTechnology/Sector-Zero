import { laneStripHtml, productionLanesHtml, toggleLaneStrip } from './productionQueueView';
import { describe, it, expect, beforeAll } from 'vitest';
import { setLocale, t, tData } from '../../localization/runtime';
import { ru } from '../../localization/ru';
import { en } from '../../localization/en';
import { newGame, canOrder, order as applyOrder, HOUR } from './game';
import { cost as priceHtml, fmtDur, fmtEta, displayUnit } from './format';
import { act, buildShip, buildUnit } from '../../decisions/actions';
import { data } from './gameData';
import type { Action, ArsenalItem, GameState } from '../../packages/shared-core/src/index';
import { matchUnitHours } from '../../packages/shared-core/src/index';
import {
  statBarHtml,
  originTagHtml,
  ownedHullsOf,
  normalizeDraft,
  loadoutPaneHtml,
  orderBarHtml,
  unitLaneAhead,
  yardBoxHtml,
  initShipyard,
  YARD_HULLS,
  YARD_SQUAD_HULLS,
  YARD_GROUND_HULLS,
  groundHullsOf,
  hullsOfTab,
  buildSites,
  STAT_KEY,
  selectedBay,
  repeatOrderHtml,
  moduleGradeHtml,
  templatesPaneHtml,
  type YardDraft,
  type YardHost,
} from './shipyard';

// REFM-13: locale pinned RU (see format.test.ts — Node has no browser language, so the
// runtime would fall back to EN and the label assertions would drift).
beforeAll(() => setLocale('ru'));

/** A match where p1 can actually order hulls: full coffers on the homeworld. */
function rich(): GameState {
  const s = newGame();
  s.players.p1!.resources = {
    ...s.players.p1!.resources,
    metal: 9000,
    credits: 9000,
    energy: 9000,
    food: 9000,
    microelectronics: 9000,
  };
  return s;
}

function draftOf(over: Partial<YardDraft> = {}): YardDraft {
  return { hull: 'cruiser', modules: [], count: 1, planet: '', ...over };
}

const view = { youColor: '#0ff', arsenalItems: [] as readonly ArsenalItem[] };

/** Node has no DOM — the window only paints innerHTML, toggles a class and delegates
 *  clicks/changes, so a stand-in with those is the whole contract. */
function fakeWin(): HTMLElement & {
  html: () => string;
  fire: (target: unknown) => void;
  change: (target: unknown) => void;
  shown: () => boolean;
} {
  const handlers: Record<string, ((ev: unknown) => void) | undefined> = {};
  const classes = new Set<string>();
  const el = {
    innerHTML: '',
    querySelector: () => null,
    querySelectorAll: () => [],
    classList: {
      add: (c: string) => classes.add(c),
      remove: (c: string) => classes.delete(c),
      contains: (c: string) => classes.has(c),
    },
    addEventListener: (type: string, h: (ev: unknown) => void) => {
      handlers[type] = h;
    },
    html: () => el.innerHTML,
    fire: (target: unknown) => handlers.click?.({ target }),
    change: (target: unknown) => handlers.change?.({ target }),
    shown: () => classes.has('show'),
  };
  return el as unknown as HTMLElement & {
    html: () => string;
    fire: (t: unknown) => void;
    change: (t: unknown) => void;
    shown: () => boolean;
  };
}

/** A click whose `closest(sel)` answers only for the selector we mean to hit. */
function click(sel: string, dataset: Record<string, string> = {}): unknown {
  return { closest: (q: string) => (q === sel ? { dataset } : null) };
}

/** Имена модулей, надетых в отсеки: по квадратам на выносках (подпись «Тип: Имя (ступень)»),
 *  а у арта без точек — по плиткам отсеков под ним. */
function worn(html: string): string[] {
  const tiles = [...html.matchAll(/class="cn-tile filled[^"]*" data-cnsel="\d+"[^>]*aria-label="[^":]+: ([^"(]+) \(/g)];
  const bays = [...html.matchAll(/class="cn-bay filled[^"]*" data-cnsel="\d+"[^>]*>.*?class="cn-bn">([^<]+)/g)];
  return [...tiles, ...bays].map((x) => x[1]!);
}

function hostOf(over: Partial<YardHost> = {}): YardHost {
  return {
    root: () => fakeWin(),
    state: () => rich(),
    me: () => 'p1',
    youColor: () => '#0ff',
    order: () => {},
    note: () => {},
    errText: (code) => code,
    arsenalItems: () => [],
    onOpen: () => {},
    ...over,
  };
}

describe('верфь — цена и полоса характеристики', () => {
  it('прирост от модулей виден как база → итог с дельтой', () => {
    const html = statBarHtml(
      { stat: 'attack', label: 'атака', base: 10, effective: 14, delta: 4 },
      20,
    );
    expect(html).toContain('10');
    expect(html).toContain('<b>14</b>');
    expect(html).toContain('+4');
  });

  it('дробный прирост от звёзд модуля — до десятых', () => {
    const html = statBarHtml({ stat: 'attack', label: 'атака', base: 16, effective: 21.4, delta: 21.4 - 16 }, 30);
    expect(html).toContain('<b>21.4</b>');
    expect(html).toContain('+5.4</span>');
  });

  it('без прироста показывается только итог — без стрелки', () => {
    const html = statBarHtml(
      { stat: 'hp', label: 'корпус', base: 30, effective: 30, delta: 0 },
      30,
    );
    expect(html).toContain('<b>30</b>');
    expect(html).not.toContain('→');
  });

  it('дельта не выталкивает полосу за 100% — база и прирост делят трек', () => {
    const html = statBarHtml(
      { stat: 'attack', label: 'атака', base: 8, effective: 20, delta: 12 },
      10,
    );
    const widths = [...html.matchAll(/width:([\d.]+)%/g)].map((m) => Number(m[1]));
    expect(widths[0]! + widths[1]!).toBeLessThanOrEqual(100);
  });

  it('подпись характеристики экранируется — она уходит в innerHTML (CWE-79)', () => {
    const html = statBarHtml(
      { stat: 'attack', label: '<img src=x onerror=alert(1)>', base: 1, effective: 1, delta: 0 },
      1,
    );
    expect(html).toContain('&lt;img');
    expect(html).not.toContain('<img src=x');
  });
});

describe('верфь — метка «откуда» (LARS-4)', () => {
  const item = (defId: string, origin: ArsenalItem['origin']): ArsenalItem => ({
    itemId: `i-${defId}`,
    kind: 'module',
    form: 'blueprint',
    defId,
    soulbound: false,
    origin,
    acquiredAt: 0,
  });

  it('добыча помечается', () => {
    expect(originTagHtml([item('ion_engine', 'drop')], 'ion_engine')).toContain('cn-mo');
  });

  it('стартовый набор не помечается — это не новость', () => {
    expect(originTagHtml([item('ion_engine', 'starter')], 'ion_engine')).toBe('');
  });

  it('нет данных арсенала — нет догадки', () => {
    expect(originTagHtml([], 'ion_engine')).toBe('');
  });
});

describe('верфь — что игроку разрешено строить (ARS-5)', () => {
  it('без снимка арсенала ограничений нет (обычный матч, боты)', () => {
    expect(ownedHullsOf(rich(), 'p1', YARD_HULLS)).toEqual(YARD_HULLS);
  });

  it('со снимком остаются только собственные корпуса', () => {
    const s = rich();
    s.players.p1!.arsenal = { hulls: ['scout'], modules: [] };
    expect(ownedHullsOf(s, 'p1', YARD_HULLS)).toEqual(['scout']);
  });

  it('ни одного своего корпуса — панель честно пустая, а не пустой конструктор', () => {
    const s = rich();
    s.players.p1!.arsenal = { hulls: [], modules: [] };
    expect(loadoutPaneHtml(s, 'p1', draftOf(), YARD_HULLS, view)).toContain('data-cnhull="frigate"');
  });
});

describe('верфь — черновик заказа', () => {
  it('чужой для вкладки корпус подменяется своим, а обвес сбрасывается', () => {
    const d = normalizeDraft(rich(), 'p1', draftOf({ modules: ['ion_engine'], count: 4 }), YARD_SQUAD_HULLS);
    expect(YARD_SQUAD_HULLS).toContain(d.hull);
    expect(d.modules).toEqual([]);
    expect(d.count).toBe(1);
  });

  it('свой корпус и его обвес переживают нормализацию', () => {
    const d = normalizeDraft(rich(), 'p1', draftOf({ modules: ['ion_engine'], count: 4 }), YARD_HULLS);
    expect(d.hull).toBe('cruiser');
    expect(d.modules).toEqual(['ion_engine']);
    expect(d.count).toBe(4);
  });

  it('мир заказа проставляется сам — первый свой строительный', () => {
    const d = normalizeDraft(rich(), 'p1', draftOf(), YARD_HULLS);
    expect(d.planet).not.toBe('');
    expect(rich().planets[d.planet]?.owner).toBe('p1');
  });

  it('потерянный мир не остаётся в заказе', () => {
    const s = rich();
    const d = normalizeDraft(s, 'p1', draftOf({ planet: 'нет-такого' }), YARD_HULLS);
    expect(d.planet).not.toBe('нет-такого');
  });

  it('нормализация не правит переданный черновик (он — значение)', () => {
    const src = draftOf({ modules: ['ion_engine'] });
    normalizeDraft(rich(), 'p1', src, YARD_SQUAD_HULLS);
    expect(src).toEqual(draftOf({ modules: ['ion_engine'] }));
  });
});

describe('верфь — панель конструктора', () => {
  const s = rich();

  it('корпус, слоты и палитра нарисованы', () => {
    const html = loadoutPaneHtml(
      s,
      'p1',
      normalizeDraft(s, 'p1', draftOf(), YARD_HULLS),
      YARD_HULLS,
      view,
    );
    expect(html).toContain('data-cnhull="cruiser"');
    expect(html).toContain('cn-tile');
    expect(html).toContain('data-cnmod=');
    // Заказ — не в прокручиваемом теле, а в полосе под ним (переделка окна, шаг 1).
    expect(html).not.toContain('data-cnbuild');
    const bar = orderBarHtml(s, 'p1', normalizeDraft(s, 'p1', draftOf(), YARD_HULLS), YARD_HULLS, view);
    expect(bar).toContain('data-cnbuild');
  });

  it('поставленный модуль снимается крестиком независимо от выбранного отсека', () => {
    const d = normalizeDraft(s, 'p1', draftOf({ modules: ['ion_engine'] }), YARD_HULLS);
    const html = loadoutPaneHtml(s, 'p1', d, YARD_HULLS, view);
    expect(worn(html)).toEqual([tData(data.modules.ion_engine!.name)]);
    // Крестик — в углу ОТКРЫТОГО квадрата (заказ 2026-11-01): у закрытого его нет, чтобы мелкие
    // плитки на выносках не обрастали лишними кнопками.
    expect(html).not.toContain('data-cnrm=');
    const at = Number(html.match(/class="cn-tile filled[^"]*" data-cnsel="(\d+)"/)![1]);
    const open = loadoutPaneHtml(s, 'p1', { ...d, slot: at }, YARD_HULLS, view);
    // Один установленный модуль — один крестик; текстовой копии действия нет.
    expect(open.match(/data-cnrm=/g)).toHaveLength(1);
    expect(open).toMatch(/<button class="cn-tx btn-x" data-cnrm="ion_engine"[^>]*>✕<\/button>/);
    expect(open).not.toContain('cn-rm');
  });

  // Радар — роль ОДНОГО корпуса. Правило живёт в данных (`allowed.units`), а верфь
  // обязана его честно объяснить: на крейсере утилита свободна, и подпись «нужен
  // слот» читалась бы как враньё.
  it('радар предлагается на дозорном фрегате и заперт с внятной причиной на остальных', () => {
    // Отсек системы открыт явно: по умолчанию открыт первый пустой, у обоих это не система.
    const picket = loadoutPaneHtml(
      s,
      'p1',
      normalizeDraft(s, 'p1', draftOf({ hull: 'picket_frigate', slot: 1 }), YARD_HULLS),
      YARD_HULLS,
      view,
    );
    expect(picket).toContain('data-cnmod="radar_module"');

    const cruiser = loadoutPaneHtml(
      s,
      'p1',
      normalizeDraft(s, 'p1', draftOf({ hull: 'cruiser', slot: 2, unfit: true }), YARD_HULLS),
      YARD_HULLS,
      view,
    );
    expect(cruiser).not.toContain('data-cnmod="radar_module"'); // поставить нельзя…
    const at = cruiser.indexOf('cn-mod locked');
    expect(cruiser.slice(at)).toContain('не для этого корпуса'); // …и сказано почему
  });

  // Заказ владельца 2026-09-26: модули группами по типу отсека, а не вперемешку каталогом.
  // С шага 3 открыт один отсек: универсальному годится любой модуль — группами по типу.
  it('модули универсального отсека — группами по типу, запертые для корпуса в конце', () => {
    const html = loadoutPaneHtml(
      s,
      'p1',
      normalizeDraft(s, 'p1', draftOf({ hull: 'heavy_cruiser', unfit: true }), YARD_HULLS),
      YARD_HULLS,
      view,
    );
    const pal = html.slice(html.indexOf('class="cn-pal"'));
    const heads = [...pal.matchAll(/class="cn-pg" data-slot="[a-z]+"><span aria-hidden="true">[^<]*<\/span> ([^<]+)</g)].map((x) => x[1]);
    expect(heads).toEqual(['Оружие', 'Защита', 'Система']);
    // Щиты пустоты — только для пушек крепости: легендарный щит не заслоняет броню крейсера.
    expect(pal.indexOf('data-cnmod="ablative_plating"')).toBeGreaterThan(0);
    expect(pal.indexOf('data-cnmod="ablative_plating"')).toBeLessThan(pal.indexOf('cn-mod locked'));
    expect(pal.indexOf('data-cnunfit')).toBeLessThan(pal.indexOf('cn-mod locked'));
    // Каждый модуль — в группе своего отсека: система после заголовка «Система».
    expect(pal.indexOf('data-cnmod="cargo_bay"')).toBeGreaterThan(pal.indexOf('> Система<'));
  });

  // ROS-1.2: фрегат — корабль ПОДДЕРЖКИ, и его ценность в навеске. Панель обязана
  // показать все четыре отсека: один защитный и три под системы.
  it('фрегат есть в списке верфи и несёт САМУЮ ШИРОКУЮ навеску — четыре отсека', () => {
    expect(YARD_HULLS).toContain('frigate');
    const html = loadoutPaneHtml(
      s,
      'p1',
      normalizeDraft(s, 'p1', draftOf({ hull: 'frigate' }), YARD_HULLS),
      YARD_HULLS,
      view,
    );
    expect((html.match(/class="cn-(?:tile|bay) /g) ?? []).length).toBe(4);
  });

  // Решение владельца 2026-09-26: «усиленный крейсер, 4 слота под модули любые».
  // Отсеки универсальные — подпись это говорит, и модули разных типов встают рядом.
  it('усиленный крейсер есть в списке верфи: четыре универсальных отсека под любые модули', () => {
    expect(YARD_HULLS).toContain('heavy_cruiser');
    const mods = ['targeting_array', 'shield_booster', 'ablative_plating'];
    const d = normalizeDraft(s, 'p1', draftOf({ hull: 'heavy_cruiser', modules: mods }), YARD_HULLS);
    expect(d.modules).toEqual(mods);
    const html = loadoutPaneHtml(s, 'p1', d, YARD_HULLS, view);
    expect((html.match(/class="cn-(?:tile|bay) /g) ?? []).length).toBe(4);
    expect((html.match(new RegExp(t('yard.slot.universal'), 'g')) ?? []).length).toBeGreaterThanOrEqual(4);
    expect(worn(html).sort()).toEqual(mods.map((id) => tData(data.modules[id]!.name)).sort());
  });

  it('пустая казна гасит кнопку заказа, а не позволяет отправить отказ', () => {
    const broke = rich();
    broke.players.p1!.resources = { metal: 0, credits: 0, energy: 0, food: 0, microelectronics: 0 };
    const d = normalizeDraft(broke, 'p1', draftOf(), YARD_HULLS);
    const html = orderBarHtml(broke, 'p1', d, YARD_HULLS, view);
    expect(html).toMatch(/data-cnbuild disabled/);
    // …и цена говорит, чего не хватает, а не просто серая кнопка.
    expect(html).toContain('rcost');
    expect(html).toContain('class="lack"');
  });

  it('НЕТ ПОДХОДЯЩЕГО МЕСТА — ВМЕСТО СЕЛЕКТОРА НАДПИСЬ, а не пустой выпадающий список', () => {
    // ROS-3.1, заказ владельца: пустой селектор игрок читает как «сейчас загрузится»
    // и жмёт кнопку, которой нечего отправить. Отказ должен быть виден до нажатия.
    const homeless = rich();
    for (const p of Object.values(homeless.planets)) if (p.owner === 'p1') p.owner = null;
    const d = normalizeDraft(homeless, 'p1', draftOf(), YARD_HULLS);
    const html = orderBarHtml(homeless, 'p1', d, YARD_HULLS, view);
    expect(html).toContain('cn-noplace');
    expect(html).toContain(t('yard.no-place'));
    expect(html).not.toContain('id="cn-planet"');
    expect(html).toMatch(/data-cnbuild disabled/);
  });

  it('цена в полосе заказа — корпус с модулями на всё число машин, значками', () => {
    const res = s.players.p1!.resources;
    const bare = orderBarHtml(s, 'p1', normalizeDraft(s, 'p1', draftOf(), YARD_HULLS), YARD_HULLS, view);
    expect(bare).toContain(priceHtml(data.units.cruiser!.cost, res));
    const d = normalizeDraft(s, 'p1', draftOf({ modules: ['ion_engine'], count: 2 }), YARD_HULLS);
    const total: Record<string, number> = {};
    for (const bag of [data.units.cruiser!.cost, data.modules.ion_engine!.cost])
      for (const [r, n] of Object.entries(bag)) total[r] = (total[r] ?? 0) + n * 2;
    expect(orderBarHtml(s, 'p1', d, YARD_HULLS, view)).toContain(priceHtml(total, res));
  });

  it('срок постройки виден до заказа и учитывает число машин', () => {
    const one = orderBarHtml(s, 'p1', normalizeDraft(s, 'p1', draftOf(), YARD_HULLS), YARD_HULLS, view);
    const five = orderBarHtml(s, 'p1', normalizeDraft(s, 'p1', draftOf({ count: 5 }), YARD_HULLS), YARD_HULLS, view);
    const hours = fmtDur(data.units.cruiser!.buildTimeHours);
    expect(one).toContain(`class="cn-otime">${hours}`);
    expect(five).toContain(`class="cn-otime">${fmtDur(5 * data.units.cruiser!.buildTimeHours)}`);
  });

  it('шаг количества упирается в границы — «−» на единице выключен', () => {
    const one = orderBarHtml(
      s,
      'p1',
      normalizeDraft(s, 'p1', draftOf(), YARD_HULLS),
      YARD_HULLS,
      view,
    );
    expect(one).toContain('data-cncount="-" data-repeat disabled');
    const many = orderBarHtml(
      s,
      'p1',
      normalizeDraft(s, 'p1', draftOf({ count: 20 }), YARD_HULLS),
      YARD_HULLS,
      view,
    );
    expect(many).toContain('data-cncount="+" data-repeat disabled');
  });

  it('снимок арсенала добавляет честную оговорку про сроки', () => {
    const gated = rich();
    gated.players.p1!.arsenal = { hulls: ['cruiser'], modules: ['ion_engine'] };
    const html = loadoutPaneHtml(gated, 'p1', draftOf(), YARD_HULLS, view);
    expect(html).toContain(`<div class="cn-note">${t('yard.arsenal.note')}</div>`);
    expect(loadoutPaneHtml(rich(), 'p1', draftOf(), YARD_HULLS, view)).not.toContain('cn-note');
  });
});

describe('верфь — окно', () => {
  it('открытая вкладка подсвечена, каркас на месте', () => {
    const html = yardBoxHtml('support', '<i>тело</i>');
    expect(html).toContain('<button class="cn-tab on" data-ctab="support" aria-pressed="true">');
    expect(html).toContain('<div id="constructorbody"><div class="pw-content"><i>тело</i></div></div></section>');
    expect(html).toContain('<nav id="cn-queue" class="pw-lane-list"></nav>');
  });

  it('полоса заказа стоит ПОД прокруткой окна, а не в её конце', () => {
    const html = yardBoxHtml('ships', '<i>тело</i>', '<div class="cn-order">заказ</div>');
    expect(html).toContain('<div class="pw-content"><i>тело</i></div></div></section></div><div class="cn-order">заказ</div>');
    const win = fakeWin();
    initShipyard(hostOf({ root: () => win })).open('ships');
    const out = win.html();
    expect(out.indexOf('class="cn-order"')).toBeGreaterThan(out.indexOf('id="constructorbody"'));
    expect(out).toMatch(/<\/div><div class="cn-order">[\s\S]*data-cnbuild[\s\S]*<\/div><\/div>$/);
  });

  it('open() показывает окно, красит и дёргает интро один раз', () => {
    const win = fakeWin();
    let intros = 0;
    const yard = initShipyard(hostOf({ root: () => win, onOpen: () => intros++ }));
    expect(win.shown()).toBe(false);
    yard.open('ships');
    expect(win.shown()).toBe(true);
    expect(win.html()).toContain('cnbox');
    expect(intros).toBe(1);
  });

  it('крестик закрывает окно', () => {
    const win = fakeWin();
    const yard = initShipyard(hostOf({ root: () => win }));
    yard.open('ships');
    win.fire(click('.cn-close'));
    expect(win.shown()).toBe(false);
  });

  it('в «Производстве» нет героев: у них своё окно с карты (HPR-1.8.3)', () => {
    const win = fakeWin();
    const yard = initShipyard(hostOf({ root: () => win }));
    yard.open('infantry');
    expect(win.html()).not.toContain('data-ctab="heroes"');
    expect(win.html()).not.toContain('data-hspawn');
  });

  it('смена вкладки на «Эскадрильи» переводит конструктор на её корпуса', () => {
    const win = fakeWin();
    const yard = initShipyard(hostOf({ root: () => win }));
    yard.open('ships');
    expect(win.html()).toContain('data-cnhull="cruiser"');
    win.fire(click('.cn-tab', { ctab: 'squads' }));
    expect(win.html()).not.toContain('data-cnhull="cruiser"');
    expect(win.html()).toContain(`data-cnhull="${YARD_SQUAD_HULLS[0]}"`);
  });

  it('смена корпуса сбрасывает обвес — слоты у корпусов разные', () => {
    const win = fakeWin();
    const yard = initShipyard(hostOf({ root: () => win }));
    yard.open('ships');
    win.fire(click('.cn-mod', { cnmod: 'ion_engine' }));
    expect(worn(win.html())).toEqual([tData(data.modules.ion_engine!.name)]);
    win.fire(click('.cn-hbtn', { cnhull: 'scout' }));
    expect(worn(win.html())).toEqual([]);
  });

  it('модуль ставится кликом, а снимается кнопкой «Снять» открытого отсека', () => {
    const win = fakeWin();
    const yard = initShipyard(hostOf({ root: () => win }));
    yard.open('ships');
    win.fire(click('.cn-mod', { cnmod: 'ion_engine' }));
    expect(worn(win.html())).toEqual([tData(data.modules.ion_engine!.name)]);
    win.fire(click('[data-cnsel]', { cnsel: '2' }));
    expect(win.html()).toContain('data-cnrm="ion_engine"');
    win.fire(click('[data-cnrm]', { cnrm: 'ion_engine' }));
    expect(worn(win.html())).toEqual([]);
  });

  it('отказ ядра доезжает до игрока текстом кода, а не молча', () => {
    const win = fakeWin();
    const s = rich();
    // корпус со снимком арсенала, где модуля НЕТ — ядро откажет по стабильному коду
    s.players.p1!.arsenal = { hulls: ['cruiser'], modules: [] };
    const notes: string[] = [];
    const yard = initShipyard(
      hostOf({ root: () => win, state: () => s, note: (m) => notes.push(m) }),
    );
    yard.open('ships');
    win.fire(click('.cn-mod', { cnmod: 'ion_engine' }));
    expect(notes.length).toBe(1);
    expect(notes[0]).toMatch(/^✖ E_/);
    expect(worn(win.html())).toEqual([]);
  });

  it('счётчик не выходит за границы кликами', () => {
    const win = fakeWin();
    const yard = initShipyard(hostOf({ root: () => win }));
    yard.open('ships');
    win.fire(click('[data-cncount]', { cncount: '-' }));
    expect(win.html()).toContain('<span class="cn-sv">1</span>');
    for (let i = 0; i < 25; i++) win.fire(click('[data-cncount]', { cncount: '+' }));
    expect(win.html()).toContain('<span class="cn-sv">6</span>');
  });

  it('заказ уходит в ядро выбранными корпусом, числом, обвесом и миром', () => {
    const win = fakeWin();
    const sent: Action[] = [];
    const yard = initShipyard(hostOf({ root: () => win, order: (a) => void sent.push(a) }));
    yard.open('ships');
    win.fire(click('.cn-mod', { cnmod: 'ion_engine' }));
    win.fire(click('[data-cncount]', { cncount: '+' }));
    win.fire(click('[data-cnbuild]'));
    expect(sent.length).toBe(1);
    const payload = sent[0]!.payload as Record<string, unknown>;
    expect(sent[0]!.type).toBe('unit.build');
    expect(payload.unit).toBe('cruiser');
    expect(payload.count).toBe(2);
    expect(payload.modules).toEqual(['ion_engine']);
    expect(payload.planetId).toBeTruthy();
  });

  it('после заказа полоса показывает очередь мира уже с ним', () => {
    const win = fakeWin();
    let s = rich();
    const yard = initShipyard(
      hostOf({
        root: () => win,
        state: () => s,
        order: (a) => {
          s = applyOrder(s, a, s.time).state;
        },
      }),
    );
    yard.open('ships');
    // Пустая очередь — обычный случай: строки очереди нет вовсе (UIX-10.8).
    expect(win.html()).not.toContain('cn-oq');
    win.fire(click('[data-cnbuild]'));
    expect(win.html()).toContain(
      t('yard.queue.ahead', { n: 1, eta: fmtEta(data.units.cruiser!.buildTimeHours) }),
    );
  });

  it('очередь линии стоит над каталогом: идущий заказ с остатком, ждущий следом', () => {
    const win = fakeWin();
    let s = rich();
    const yard = initShipyard(
      hostOf({
        root: () => win,
        state: () => s,
        order: (a) => {
          s = applyOrder(s, a, s.time).state;
        },
      }),
    );
    yard.open('ships');
    expect(win.html()).toContain(`<div class="pw-lane-strip"><p class="pw-strip-idle">${t('production.lane.idle')}</p></div>`);
    win.fire(click('[data-cnbuild]'));
    expect(win.html()).toContain('class="pw-job run"');
    win.fire(click('[data-cncount]', { cncount: '+' }));
    win.fire(click('[data-cnbuild]'));
    expect(win.html()).toContain('class="pw-job waiting"');
    expect(win.html().match(/class="pw-job waiting"/g)).toHaveLength(2);
  });

  // Owner 2026-11-22: «Мобилизовать» queues every hero on this world's line; the landing
  // skill (ally world / own fleet) is its own button that picks the place on the map.
  it('the lane list shows all four lanes, idle ones too, and the running order with progress', () => {
    const s = rich();
    const home = Object.values(s.planets).find((p) => p.owner === 'p1')!.id;
    const idle = productionLanesHtml(s, home, null);
    for (const lane of ['buildings', 'ships', 'shuttles', 'mobilization'])
      expect(idle).toContain(`class="pw-lane-card idle" data-pw-lane="${lane}" aria-pressed="false"`);
    expect(productionLanesHtml(s, '', null)).toBe('');
    let after = applyOrder(s, buildShip('p1', home, 'cruiser', 3, []), s.time).state;
    after = applyOrder(after, buildShip('p1', home, 'frigate', 1, []), after.time).state;
    const html = productionLanesHtml(after, home, 'ships');
    expect(html).toContain('class="pw-lane-card on" data-pw-lane="ships" aria-pressed="true"');
    expect(html).toContain(`<b>${displayUnit('cruiser')}</b><progress`);
    expect(html).toContain('<span class="pw-lane-more">+3</span>');
    const strip = laneStripHtml(after, home, 'ships');
    expect(strip).toContain('class="pw-job run"');
    expect(strip).toContain('class="pw-job waiting"');
    expect(strip).toContain('<progress');
  });

  it('the lane queue: a waiting order shows when it is ready, a paused one resumes only on a free lane, a long queue folds', () => {
    const s = rich();
    const home = Object.values(s.planets).find((p) => p.owner === 'p1')!.id;
    let after = applyOrder(s, buildShip('p1', home, 'cruiser', 1, []), s.time).state;
    after = applyOrder(after, buildShip('p1', home, 'frigate', 1, []), after.time).state;
    const run = after.scheduled.find((e) => e.type === 'construction.complete')!;
    const frigateMs = matchUnitHours(after, data.units.frigate!.buildTimeHours) * HOUR;
    let strip = laneStripHtml(after, home, 'ships');
    // Ждущий готов после идущего и своей длительности; один корабль без «×1».
    expect(strip).toContain(`<b>${displayUnit('frigate')}</b><span class="pn-timer" data-at="${run.at + frigateMs}"`);
    expect(strip).toContain(`aria-label="${t('side.conveyor.dequeue.title')}"`);
    expect(strip).not.toContain('data-pw-strip-more');
    // Отменённый идущий встаёт на паузу; линия занята следующим — «Продолжить» не нажать.
    after = applyOrder(after, act('p1', 'construction.cancel', { planetId: home, seq: run.seq }), after.time).state;
    after = applyOrder(after, buildShip('p1', home, 'frigate', 1, []), after.time).state;
    strip = laneStripHtml(after, home, 'ships');
    expect(strip).toMatch(/data-pw-resume="\d+" disabled/);
    // Три строки сворачиваются до первой и «+2».
    expect(strip.match(/<div hidden class="pw-job/g)).toHaveLength(2);
    expect(strip).toContain(t('production.queue.more', { n: 2 }));
    toggleLaneStrip();
    strip = laneStripHtml(after, home, 'ships');
    toggleLaneStrip();
    expect(strip).not.toContain('<div hidden');
    expect(strip).toContain(t('production.queue.less'));
  });

  it('a preparing hero is not on the mobilization line: it runs its own timer (HPR-1.8.2)', () => {
    const s = rich();
    const home = Object.values(s.planets).find((p) => p.owner === 'p1')!.id;
    const hero = Object.values(s.heroes!)[0]!;
    hero.mobilization = { target: home, startedAt: s.time, readyAt: s.time + HOUR };
    expect(laneStripHtml(s, home, 'mobilization')).not.toContain('pw-job');
    expect(productionLanesHtml(s, home, null)).not.toMatch(/data-pw-lane="mobilization".*<progress/);
  });

  it('an unfolded queue folds again on another lane', () => {
    let s = rich();
    const home = Object.values(s.planets).find((p) => p.owner === 'p1')!.id;
    for (let i = 0; i < 3; i++) s = applyOrder(s, buildShip('p1', home, 'frigate', 1, []), s.time).state;
    s.planets[home]!.buildQueue!.push(
      ...[91, 92, 93].map((id) => ({ id, kind: 'unit' as const, playerId: 'p1', unit: 'interceptor', count: 1 })),
    );
    laneStripHtml(s, home, 'ships');
    toggleLaneStrip();
    expect(laneStripHtml(s, home, 'ships')).not.toContain('<div hidden');
    expect(laneStripHtml(s, home, 'shuttles')).toContain('<div hidden');
    expect(laneStripHtml(s, home, 'ships')).toContain('<div hidden');
  });

  it('queue escapes IDs even if a malformed snapshot contains strings in numeric fields', () => {
    const s = rich();
    const home = Object.values(s.planets).find((p) => p.owner === 'p1')!.id;
    const after = applyOrder(s, buildShip('p1', home, 'cruiser', 1, []), s.time).state;
    const event = after.scheduled.find((e) => e.type === 'construction.complete')!;
    const injection = '"><img src=x onerror=alert(1)>';
    event.seq = injection as unknown as number;
    after.planets[home]!.buildQueue = [{
      id: injection as unknown as number, kind: 'unit', playerId: 'p1', unit: 'cruiser', count: 1,
    }];
    after.planets[home]!.pausedConstruction = [{
      id: injection as unknown as number, kind: 'unit', playerId: 'p1',
      unit: 'cruiser', count: 1, progress: 0.5, remainingHours: 1, remainingCost: {},
    }];
    const html = laneStripHtml(after, home, 'ships') + productionLanesHtml(after, home, 'ships');
    expect(html).not.toContain('<img src=x');
    expect(html.match(/data-pw-cancel="&quot;&gt;&lt;img/g)).toHaveLength(2);
    expect(html).toContain('data-pw-resume="&quot;&gt;&lt;img');
  });

  it('шаблон: сохранить заказ, собрать другой и вернуть шаблон одним нажатием', () => {
    const win = fakeWin();
    const sent: Action[] = [];
    const yard = initShipyard(hostOf({ root: () => win, order: (a) => void sent.push(a) }));
    yard.open('ships');
    win.fire(click('.cn-mod', { cnmod: 'ion_engine' }));
    win.fire(click('[data-cncount]', { cncount: '+' }));
    win.fire(click('[data-cntpl]'));
    expect(win.html()).toContain(t('yard.tpl.empty'));
    win.fire(click('[data-cntplsave]'));
    expect(win.html()).toContain('data-cntpluse="0"');
    // Тот же заказ второй раз не сохраняется: кнопка гаснет и говорит, что он уже есть.
    expect(win.html()).toMatch(new RegExp(`data-cntplsave disabled>＋ ${t('yard.tpl.saved')}`));
    win.fire(click('[data-cntpl]'));
    win.fire(click('.cn-hbtn', { cnhull: 'frigate' }));
    win.fire(click('[data-cntpl]'));
    win.fire(click('[data-cntpluse]', { cntpluse: '0' }));
    expect(win.html()).not.toContain('class="cn-tpl"'); // панель закрылась
    win.fire(click('[data-cnbuild]'));
    const payload = sent[0]!.payload as Record<string, unknown>;
    expect(payload.unit).toBe('cruiser');
    expect(payload.count).toBe(2);
    expect(payload.modules).toEqual(['ion_engine']);
    // Удаление.
    win.fire(click('[data-cntpl]'));
    win.fire(click('[data-cntpldel]', { cntpldel: '0' }));
    expect(win.html()).toContain(t('yard.tpl.empty'));
  });

  it('шаблон без корпуса в арсенале партии погашен', () => {
    const s = rich();
    s.players.p1!.arsenal = { hulls: ['frigate'], modules: [] } as never;
    const html = templatesPaneHtml(
      s,
      'p1',
      [{ tab: 'ships', hull: 'cruiser', modules: [], count: 1 }],
      null,
      '#0ff',
    );
    expect(html).toContain(`data-cntpluse="0" disabled`);
  });

  it('отказ ядра не сопровождается «заказано»', () => {
    const win = fakeWin();
    const notes: string[] = [];
    const yard = initShipyard(hostOf({ root: () => win, order: () => false, note: (m) => notes.push(m) }));
    yard.open('ships');
    win.fire(click('[data-cnbuild]'));
    expect(notes).toEqual([]);
    expect(win.html()).not.toContain('data-cnagain');
  });

  it('без своего мира заказ не отправляется вовсе', () => {
    const win = fakeWin();
    const homeless = rich();
    for (const p of Object.values(homeless.planets)) if (p.owner === 'p1') p.owner = null;
    const sent: Action[] = [];
    const yard = initShipyard(
      hostOf({ root: () => win, state: () => homeless, order: (a) => void sent.push(a) }),
    );
    yard.open('ships');
    win.fire(click('[data-cnbuild]'));
    expect(sent).toEqual([]);
  });

  it('выбор мира в селекторе доезжает до заказа', () => {
    const win = fakeWin();
    const s = rich();
    const mine = Object.values(s.planets).filter((p) => p.owner === 'p1');
    const sent: Action[] = [];
    const yard = initShipyard(
      hostOf({ root: () => win, state: () => s, order: (a) => void sent.push(a) }),
    );
    yard.open('ships');
    // второй свой мир, если он есть; иначе первый — важен сам факт, что value доезжает
    const target = (mine[1] ?? mine[0])!.id;
    win.change({ id: 'cn-planet', value: target });
    win.fire(click('[data-cnbuild]'));
    expect((sent[0]!.payload as Record<string, unknown>).planetId).toBe(target);
  });

  it('чужой клик хозяину не мешает — «нечего делать» ничего не ломает', () => {
    const win = fakeWin();
    const sent: Action[] = [];
    const yard = initShipyard(hostOf({ root: () => win, order: (a) => void sent.push(a) }));
    yard.open('ships');
    const before = win.html();
    win.fire(click('.cn-nothing'));
    expect(win.html()).toBe(before);
    expect(sent).toEqual([]);
  });
});

describe('ROS-0.2 + ROS-3.1 — «Производство»: пять типов с одного экрана', () => {
  /** Поставить зданию `type` на домашний мир p1 — так открывается производство рода. */
  function withBuilding(s: GameState, type: string): GameState {
    const home = Object.values(s.planets).find((p) => p.owner === 'p1');
    if (!home) throw new Error('нет домашнего мира');
    home.buildings = [...home.buildings, { type, level: 1, hp: data.buildings[type]!.hp }];
    return s;
  }

  it('ЭКРАН НАЗЫВАЕТСЯ ПРОИЗВОДСТВОМ, а здание остаётся верфью — это разные вещи', () => {
    expect(yardBoxHtml('ships', '')).toContain(t('yard.title'));
    expect(t('yard.title')).toBe('Производство');
    // Здание владелец не переименовывал: у него своё имя из данных.
    expect(tData(data.buildings.shipyard!.name)).toBe('Орбитальная верфь');
  });

  it('a lane catalog shows only its own sections; the lane list has no tabs of its own', () => {
    for (const [tab, lane, children] of [
      ['support', 'ships', ['ships', 'support']],
      ['vehicles', 'mobilization', ['infantry', 'vehicles']],
    ] as const) {
      const html = yardBoxHtml(tab, '');
      expect(html).not.toContain('pw-main-tabs');
      expect(html).toContain(`<b>${t(lane === 'ships' ? 'production.lane.shipyard' : 'production.mobilization')}</b>`);
      const sub = html.split('pw-subtabs')[1]!.split('pw-lane-strip')[0]!;
      for (const child of children) expect(sub).toContain(`data-ctab="${child}"`);
      expect(sub).not.toContain('data-ctab="squads"');
      expect(sub).toContain(`class="cn-tab on" data-ctab="${tab}"`);
    }
    expect(yardBoxHtml('buildings', '')).not.toContain('pw-subtabs');
    for (const tab of ['squads', 'missiles'] as const) {
      const [header, catalog] = yardBoxHtml(tab, '').split('pw-lane-strip');
      for (const child of ['squads', 'missiles']) {
        expect(header).toContain(`data-ctab="${child}"`);
        expect(catalog).not.toContain(`data-ctab="${child}"`);
      }
    }
    const lanes = yardBoxHtml('ships', '<i>каталог</i>', '', '', '', '', { lane: null });
    expect(lanes).not.toContain('pw-catalog');
    expect(lanes).not.toContain('<i>каталог</i>');
  });

  it('opens on the lane list; a lane opens its catalog, a second tap or ← returns to the lanes', () => {
    const win = fakeWin();
    const yard = initShipyard(hostOf({ root: () => win }));
    yard.open();
    expect(win.html()).toContain('data-pw-lane="ships"');
    expect(win.html()).not.toContain('pw-catalog');
    win.fire(click('[data-pw-lane]', { pwLane: 'shuttles' }));
    expect(win.html()).toContain('class="cnbox pw-cat-open"');
    expect(win.html()).toContain('data-cnhull="interceptor"');
    expect(win.html()).not.toContain('data-cnhull="cruiser"');
    win.fire(click('[data-pw-lane]', { pwLane: 'shuttles' }));
    expect(win.html()).not.toContain('pw-catalog');
    win.fire(click('[data-pw-lane]', { pwLane: 'mobilization' }));
    win.fire(click('.cn-tab', { ctab: 'vehicles' }));
    win.fire(click('[data-pw-back]'));
    expect(win.html()).not.toContain('pw-catalog');
    // Вернулся к той же линии — стоишь на том же разделе.
    win.fire(click('[data-pw-lane]', { pwLane: 'mobilization' }));
    expect(win.html()).toContain('class="cn-tab on" data-ctab="vehicles"');
    // Вход с карточки мира ведёт сразу в свою линию, вход с рельсы — на список линий.
    yard.open('infantry');
    expect(win.html()).toContain('class="cn-tab on" data-ctab="infantry"');
    yard.open();
    expect(win.html()).not.toContain('pw-catalog');
  });

  it('РОД ВОЙСК РЕШАЮТ ДАННЫЕ, а не второй список: каждый наземный корпус ровно в одной вкладке', () => {
    const inf = groundHullsOf('infantry');
    const veh = groundHullsOf('vehicle');
    expect(inf).not.toEqual([]);
    expect(veh).not.toEqual([]);
    expect(inf.filter((id) => veh.includes(id))).toEqual([]);
    expect([...inf, ...veh].sort()).toEqual([...YARD_GROUND_HULLS].sort());
    for (const id of inf) expect(data.units[id]?.kind).toBe('infantry');
    for (const id of veh) expect(data.units[id]?.kind).toBe('vehicle');
  });

  it('все ракеты отделены от авиации', () => {
    const missiles = hullsOfTab('missiles');
    expect(missiles.sort()).toEqual(['cruise_missile', 'nuclear_missile', 'shard_missile']);
    expect(hullsOfTab('squads').some(id => missiles.includes(id))).toBe(false);
  });

  it('десантный челнок (ROS-1.5) заказывается на вкладке «Челноки», а не потерялся', () => {
    expect(hullsOfTab('squads')).toContain('landing_shuttle');
  });

  it('МЕСТО ЗАКАЗА СПРАШИВАЕТСЯ У ЯДРА: без казарм пехоту заказать негде', () => {
    // YARD-1: стартовый мир несёт ВЕРФЬ, и только её. Корабль заложить можно; челнок,
    // пехота и техника ждут своего здания — порта, казарм, завода. Ровно так же ответит
    // и ядро: экран не держит второй копии этих правил.
    const s = rich();
    expect(buildSites(s, 'p1', 'cruiser').length).toBeGreaterThan(0);
    expect(buildSites(s, 'p1', 'interceptor')).toEqual([]);
    expect(buildSites(s, 'p1', 'militia')).toEqual([]);
    expect(buildSites(s, 'p1', 'tank')).toEqual([]);
  });

  it('построил космопорт — появилось место для челноков, но не для пехоты', () => {
    const s = withBuilding(rich(), 'spaceport');
    expect(buildSites(s, 'p1', 'interceptor').length).toBe(1);
    expect(buildSites(s, 'p1', 'militia')).toEqual([]);
  });

  it('построил казармы — появилось место для пехоты, но не для техники', () => {
    const s = withBuilding(rich(), 'barracks');
    expect(buildSites(s, 'p1', 'militia').length).toBe(1);
    expect(buildSites(s, 'p1', 'tank')).toEqual([]);
  });

  it('построил завод — появилось место для техники', () => {
    const s = withBuilding(rich(), 'factory');
    expect(buildSites(s, 'p1', 'tank').length).toBe(1);
  });

  it('«нет подходящего места» показывается ИМЕННО ТАМ, где род не производится', () => {
    const s = rich();
    const inf = normalizeDraft(s, 'p1', draftOf({ hull: 'militia' }), hullsOfTab('infantry'));
    const html = orderBarHtml(s, 'p1', inf, hullsOfTab('infantry'), view);
    expect(html).toMatch(/data-cnbuild disabled/);
    // А на вкладке кораблей тот же экран показывает нормальный выбор мира.
    const ships = normalizeDraft(s, 'p1', draftOf(), YARD_HULLS);
    expect(orderBarHtml(s, 'p1', ships, YARD_HULLS, view)).not.toMatch(/data-cnbuild disabled/);
  });

  it('the selected world remains in the workspace when its facility is missing', () => {
    const s = rich(); const home = Object.values(s.planets).find(p => p.owner === 'p1')!;
    const d = normalizeDraft(s, 'p1', draftOf({ hull: 'tank', planet: home.id }), ['tank']);
    expect(d.planet).toBe(home.id);
  });

  it('смена вкладки на «Пехоту» переводит конструктор на её ростер и её мир', () => {
    const s = withBuilding(rich(), 'barracks');
    const win = fakeWin();
    const yard = initShipyard(hostOf({ root: () => win, state: () => s }));
    yard.open('ships');
    win.fire(click('.cn-tab', { ctab: 'infantry' }));
    expect(win.html()).toContain(t('data.militia'));
    expect(win.html()).not.toContain(t('data.cruiser'));
  });

  it('заказ пехоты уходит в ядро с миром, где есть казармы', () => {
    const s = withBuilding(rich(), 'barracks');
    const home = Object.values(s.planets).find((p) => p.owner === 'p1')!.id;
    const sent: Action[] = [];
    const win = fakeWin();
    const yard = initShipyard(hostOf({ root: () => win, state: () => s, order: (a) => void sent.push(a) }));
    yard.open('ships');
    win.fire(click('.cn-tab', { ctab: 'infantry' }));
    win.fire(click('[data-cnbuild]'));
    expect(sent).toHaveLength(1);
    const p = sent[0]!.payload as { unit: string; planetId: string };
    expect(p.planetId).toBe(home);
    expect(data.units[p.unit]?.kind).toBe('infantry');
  });

  it('без казарм заказ пехоты не отправляется вовсе — кнопка не обещает лишнего', () => {
    const s = rich();
    const sent: Action[] = [];
    const win = fakeWin();
    const yard = initShipyard(hostOf({ root: () => win, state: () => s, order: (a) => void sent.push(a) }));
    yard.open('ships');
    win.fire(click('.cn-tab', { ctab: 'infantry' }));
    win.fire(click('[data-cnbuild]'));
    expect(sent).toEqual([]);
  });
});

describe('верфь — десантный челнок с бойцом (SHU-5.2)', () => {
  /** Мой мир с портом и казармами: боец требует своего цеха. */
  function withYards(): GameState {
    const s = rich();
    const home = Object.values(s.planets).find((p) => p.owner === 'p1' && p.buildings.length > 0)!;
    home.buildings = [
      ...home.buildings.filter((b) => b.type !== 'spaceport' && b.type !== 'barracks'),
      { type: 'spaceport', level: 1, hp: data.buildings.spaceport!.hp },
      { type: 'barracks', level: 1, hp: data.buildings.barracks!.hp },
    ];
    return s;
  }

  it.each([1, 10])('×%i ЦЕНА — челнок ПЛЮС боец: бойца выбирают в окне, итог и срок — в полосе заказа', (groundUnitCost) => {
    const s = withYards();
    s.pricing = { groundUnitCost };
    const d = normalizeDraft(s, 'p1', draftOf({ hull: 'landing_shuttle', troop: 'drop_infantry' }), YARD_SQUAD_HULLS);
    const lander = { ...view, payloads: [{ id: 'drop_infantry', code: null, research: null }] };
    expect(loadoutPaneHtml(s, 'p1', d, YARD_SQUAD_HULLS, lander)).toContain('id="cn-troop"');
    const total = { ...data.units.landing_shuttle!.cost };
    for (const [r, n] of Object.entries(data.units.drop_infantry!.cost)) total[r] = (total[r] ?? 0) + n * groundUnitCost;
    const bar = orderBarHtml(s, 'p1', d, YARD_SQUAD_HULLS, lander);
    expect(bar).toContain(priceHtml(total, s.players.p1!.resources));
    const hours = Math.max(data.units.landing_shuttle!.buildTimeHours, data.units.drop_infantry!.buildTimeHours);
    expect(bar).toContain(`class="cn-otime">${fmtDur(hours)}`);
    expect(bar).not.toMatch(/data-cnbuild disabled/);
  });

  it('НЕКОГО ПОСАДИТЬ — заказать нельзя, и это сказано словами', () => {
    const s = withYards();
    const d = normalizeDraft(s, 'p1', draftOf({ hull: 'landing_shuttle' }), YARD_SQUAD_HULLS);
    const empty = { ...view, payloads: [] };
    expect(loadoutPaneHtml(s, 'p1', d, YARD_SQUAD_HULLS, empty)).toContain(t('yard.troop.none'));
    expect(orderBarHtml(s, 'p1', d, YARD_SQUAD_HULLS, empty)).toMatch(/data-cnbuild disabled/);
  });

  it('показывает обе технологии в сетевом выборе и проверяет десант при заказе', () => {
    const locked = withYards();
    locked.techRules = { ruleset: 'main', dayGates: true, exclude: [] };
    locked.players.p1!.technologies = { completed: ['landing_design'] };
    const home = Object.values(locked.planets).find(p => p.owner === 'p1' && p.buildings.some(b => b.type === 'barracks'))!;
    home.buildings.push({ type: 'factory', level: 1, hp: data.buildings.factory!.hp });
    const action = (id: string) => buildUnit('p1', home.id, 'landing_shuttle', 1, id);
    let state = locked;
    const orders: Action[] = [];
    const win = fakeWin();
    const yard = initShipyard(hostOf({ root: () => win, state: () => state,
      order: a => void orders.push(a), probe: () => null }));
    const open = () => {
      yard.open('squads', home.id);
      win.fire(click('.cn-hbtn', { cnhull: 'landing_shuttle' }));
    };
    open();
    expect(win.html()).toMatch(/value="airborne_ifv" disabled>[^<]*Десантная бронетехника/);
    expect(win.html()).toMatch(/value="drop_infantry" disabled>[^<]*Нужна технология/);
    expect(win.html()).not.toMatch(/value="(?:militia|tank|pirate_tank)"/);
    win.fire(click('[data-cnbuild]'));
    expect(orders).toHaveLength(0);
    expect(canOrder(state, action('airborne_ifv'))).toBe('E_TECH_LOCKED');
    expect(canOrder(state, action('drop_infantry'))).toBe('E_TECH_LOCKED');
    for (const id of ['tank', 'militia', 'pirate_tank']) {
      expect(canOrder(state, action(id))).toBe('E_NOT_BUILDABLE');
    }
    state = structuredClone(locked);
    state.players.p1!.technologies!.completed.push('airborne_armor');
    open();
    expect(win.html()).toContain('value="airborne_ifv" selected');
    win.fire(click('[data-cnbuild]'));
    expect(orders).toHaveLength(1);
    expect(orders[0]?.payload).toMatchObject({ troop: 'airborne_ifv' });
    expect(canOrder(state, orders[0]!)).toBeNull();
    state = structuredClone(state);
    state.planets[home.id]!.buildings = home.buildings.filter(b => b.type !== 'factory');
    state.players.p1!.technologies!.completed.push('drop_training');
    open();
    expect(win.html()).toContain('value="drop_infantry" selected');
    expect(canOrder(state, action('drop_infantry'))).toBeNull();
    expect(canOrder(state, action('airborne_ifv'))).toBe('E_NO_FACTORY');
  });

  it('заказ уходит с бойцом, которого приняло ядро, и проходит его', () => {
    const s = withYards();
    const orders: Action[] = [];
    const win = fakeWin();
    const yard = initShipyard(
      hostOf({ root: () => win, state: () => s, order: (a) => void orders.push(a), probe: (a) => canOrder(s, a) }),
    );
    yard.open('squads');
    win.fire(click('.cn-hbtn', { cnhull: 'landing_shuttle' }));
    win.fire(click('[data-cnbuild]'));
    expect(orders).toHaveLength(1);
    const troop = (orders[0]!.payload as { troop?: string }).troop;
    expect(troop).toBeTruthy();
    expect(canOrder(s, orders[0]!)).toBeNull();
  });
});

describe('верфь — подписи статов (UIX-5.1)', () => {
  // Без записи в словаре `t()` отдаёт сам ключ данных: чип читался «+8 pointDefense».
  // Сторож берёт статы прямо из `data/`, поэтому новый стат без подписи роняет его сразу.
  const moduleStats = [
    ...new Set(
      Object.values(data.modules).flatMap((m) => [
        ...Object.keys(m.effects.stats),
        ...Object.values(m.rarityBonus ?? {}).flatMap((bag) => Object.keys(bag ?? {})),
      ]),
    ),
  ];

  it.each(moduleStats)('стат модуля %s подписан по-русски и по-английски', (stat) => {
    const key = STAT_KEY[stat];
    expect(key).toBeDefined();
    expect(ru[key!]).toBeTruthy();
    expect(en[key!]).toBeTruthy();
  });

});

describe('производство — корпус без отсеков и очередь мира (переделка окна, шаг 1)', () => {
  it.each(['militia', 'tank', 'landing_shuttle'])(
    '%s модулей не несёт: ни отсеков, ни серого каталога, ни подписи «0 слотов» (UIX-10.8)',
    (hull) => {
      const s = rich();
      const html = loadoutPaneHtml(s, 'p1', draftOf({ hull }), [hull], view);
      expect(Object.values(data.units[hull]!.slots ?? {}).every((n) => !n)).toBe(true);
      expect(html).not.toContain('cn-hm');
      expect(html).not.toContain('cn-pal');
      expect(html).not.toContain('cn-mod');
      expect(html).not.toContain('cn-bay');
    },
  );

  it('у корпуса с отсеками палитра и оговорка про постройку на месте', () => {
    const s = rich();
    const html = loadoutPaneHtml(s, 'p1', normalizeDraft(s, 'p1', draftOf(), YARD_HULLS), YARD_HULLS, view);
    expect(html).toContain('cn-pal');
    expect(html).toContain(t('yard.loadout.note'));
    expect(html).toContain(`<div class="cn-hm">${t('yard.slots.count', { n: '3' })}</div>`);
  });

  it('очередь мира: свободно — null; идёт стройка и ждёт заказ — двое впереди и срок идущей', () => {
    let s = rich();
    const home = normalizeDraft(s, 'p1', draftOf(), YARD_HULLS).planet;
    expect(unitLaneAhead(s, home, 'cruiser')).toBeNull();
    s = applyOrder(s, buildShip('p1', home, 'cruiser', 1, []), s.time).state;
    s = applyOrder(s, buildShip('p1', home, 'cruiser', 1, []), s.time).state;
    const ahead = unitLaneAhead(s, home, 'cruiser')!;
    expect(ahead.count).toBe(2);
    expect(ahead.nextInHours).toBeCloseTo(
      (s.scheduled.find((e) => e.type === 'construction.complete')!.at - s.time) / HOUR,
    );
    const bar = orderBarHtml(s, 'p1', normalizeDraft(s, 'p1', draftOf(), YARD_HULLS), YARD_HULLS, view);
    expect(bar).toContain(t('yard.queue.ahead', { n: 2, eta: fmtEta(ahead.nextInHours) }));
  });

  it('очередь без идущей стройки (голова ждёт денег) — число без срока', () => {
    const s = rich();
    const home = normalizeDraft(s, 'p1', draftOf(), YARD_HULLS).planet;
    s.planets[home]!.buildQueue = [{ id: 99, kind: 'unit', playerId: 'p1', unit: 'cruiser', count: 1 }];
    expect(unitLaneAhead(s, home, 'cruiser')).toEqual({ count: 1, nextInHours: 0 });
    const bar = orderBarHtml(s, 'p1', normalizeDraft(s, 'p1', draftOf(), YARD_HULLS), YARD_HULLS, view);
    expect(bar).toContain(t('yard.queue.waiting', { n: 1 }));
  });

  it('готовящийся герой не стоит в мобилизации: у него свой таймер (HPR-1.8.2)', () => {
    const s = rich();
    const home = normalizeDraft(s, 'p1', draftOf(), YARD_HULLS).planet;
    const hero = Object.values(s.heroes!)[0]!;
    hero.mobilization = { target: home, startedAt: s.time, readyAt: s.time + 2 * HOUR };
    expect(unitLaneAhead(s, home, 'militia')).toBeNull();
    expect(unitLaneAhead(s, home, 'cruiser')).toBeNull();
  });

  it('заказ здания в той же очереди не считается: юниты и здания строятся параллельно', () => {
    const s = rich();
    const home = normalizeDraft(s, 'p1', draftOf(), YARD_HULLS).planet;
    s.planets[home]!.buildQueue = [{ id: 98, kind: 'building', playerId: 'p1', building: 'barracks' }];
    expect(unitLaneAhead(s, home, 'cruiser')).toBeNull();
  });

  it('пехота в очереди не впереди крейсера: у казарм своя полоса (BLD-2.1)', () => {
    const s = rich();
    const home = normalizeDraft(s, 'p1', draftOf(), YARD_HULLS).planet;
    const trooper = Object.keys(data.units).find((u) => data.units[u]!.domain === 'ground')!;
    s.planets[home]!.buildQueue = [{ id: 97, kind: 'unit', playerId: 'p1', unit: trooper, count: 1 }];
    expect(unitLaneAhead(s, home, 'cruiser')).toBeNull();
    expect(unitLaneAhead(s, home, trooper)).toEqual({ count: 1, nextInHours: 0 });
  });
});

describe('производство — единая сетка плиток отсеков', () => {
  const slotCount = (hull: string): number =>
    Object.values(data.units[hull]!.slots ?? {}).reduce<number>((a, n) => a + (n ?? 0), 0);

  // Макет владельца 2026-11-17: отсеки снова квадратами на выносках к корпусу; строки отсеков —
  // только у арта без точек. Одно из двух, а не оба сразу.
  it('у каждого корпуса ровно одна плитка на отсек: квадрат на выноске или строка, не оба', () => {
    const s = rich();
    for (const list of [YARD_HULLS, YARD_SQUAD_HULLS]) {
      for (const hull of list) {
        const d = normalizeDraft(s, 'p1', draftOf({ hull }), list);
        expect(d.hull).toBe(hull);
        const html = loadoutPaneHtml(s, 'p1', d, list, view);
        const n = slotCount(hull);
        const tiles = (html.match(/class="cn-tile /g) ?? []).length;
        const bays = (html.match(/class="cn-bay /g) ?? []).length;
        expect(tiles + bays, hull).toBe(n);
        expect(tiles === 0 || bays === 0, hull).toBe(true);
        expect((html.match(/class="cn-dot/g) ?? []).length, hull).toBe(tiles);
      }
    }
  });

  it('надетый модуль — плитка с его иконкой и цветом редкости, пустой отсек — тип слота', () => {
    const s = rich();
    const d = normalizeDraft(s, 'p1', draftOf({ modules: ['ion_engine'] }), YARD_HULLS);
    const html = loadoutPaneHtml(s, 'p1', d, YARD_HULLS, view);
    const mod = data.modules.ion_engine!;
    // Плитки идут в порядке отсеков: оружие, защита, система; открыт первый пустой отсек.
    expect(html).toContain(`class="cn-tile filled" data-cnsel="2"`);
    expect(html).toContain(`--rar:var(--rar-${mod.rarity})`);
    expect(html).toContain(tData(mod.name));
    expect(html).toContain('class="cn-tile empty sel" data-cnsel="0"');
    expect(html).toContain('class="cn-tile empty" data-cnsel="1"');
    expect(html).toContain(t('yard.slot.weapon'));
  });

  it('плитка на арте открывает свой отсек, как строка отсека', () => {
    const win = fakeWin();
    const yard = initShipyard(hostOf({ root: () => win }));
    yard.open('ships');
    win.fire(click('.cn-mod', { cnmod: 'ion_engine' }));
    win.fire(click('[data-cnsel]', { cnsel: '2' }));
    const html = win.html();
    expect(html).toContain(`class="cn-tile filled sel" data-cnsel="2"`);
    expect(html).toContain(t('yard.modules.for-slot', { s: t('yard.slot.utility') }));
  });
});

describe('производство — модули открытого отсека, три колонки (переделка окна, шаг 3)', () => {
  const s = rich();
  const pane = (over: Partial<YardDraft>): string =>
    loadoutPaneHtml(s, 'p1', normalizeDraft(s, 'p1', draftOf(over), YARD_HULLS), YARD_HULLS, view);
  /** Модули, которые можно поставить в открытый отсек (без свёрнутых неподходящих). */
  const offered = (html: string): string[] =>
    [...html.matchAll(/<button class="cn-mod[^"]*" data-cnmod="([a-z_]+)"/g)].map((x) => x[1]!);

  it('открыт выбранный отсек, пока он есть; иначе первый пустой; все заняты — первый', () => {
    const bays = [{ moduleId: 'a' }, {}, {}];
    expect(selectedBay(bays, 2)).toBe(2);
    expect(selectedBay(bays)).toBe(1);
    expect(selectedBay(bays, 7)).toBe(1);
    expect(selectedBay([{ moduleId: 'a' }, { moduleId: 'b' }])).toBe(0);
  });

  it('отсеку предложены модули его типа, без надетых в нём и в соседних отсеках', () => {
    // Фрегат: защита + три системы; грузовой отсек и ионный двигатель уже стоят.
    const html = pane({ hull: 'frigate', modules: ['cargo_bay', 'ion_engine'], slot: 3 });
    const ids = offered(html);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.every((id) => data.modules[id]!.slot === 'utility')).toBe(true);
    expect(ids).not.toContain('cargo_bay');
    expect(ids).not.toContain('ion_engine');
    expect(ids).toContain('mine_layer'); // минный заградитель — для фрегатов
    expect(html).not.toContain('class="cn-pg"'); // одна группа — без заголовка
  });

  it('неподходящие корпусу модули свёрнуты в одну строку и разворачиваются', () => {
    // Защита крейсера: три щита пустоты (для пушек крепости), завеса роя и ремонтный
    // тендер (только флагман героя) не встают.
    const folded = pane({ slot: 1 });
    expect(folded).toContain(`aria-expanded="false">${t('yard.modules.unfit', { n: 5 })}<`);
    expect(folded).not.toContain('cn-mod locked');
    const open = pane({ slot: 1, unfit: true });
    expect(open).toContain(`aria-expanded="true">${t('yard.modules.unfit-hide')}<`);
    expect((open.match(/cn-mod locked/g) ?? []).length).toBe(5);
    // Оружие крейсера: свёрнуты тяговый луч (только флагман героя) и перехватная турель
    // (только перехватчик).
    expect(pane({ slot: 0 })).toContain(`aria-expanded="false">${t('yard.modules.unfit', { n: 2 })}<`);
  });

  it('цена модуля — значками ресурсов, как любая цена, а не словами (UIX-10.8)', () => {
    const html = pane({ hull: 'frigate', modules: ['cargo_bay', 'ion_engine'], slot: 3 });
    for (const id of offered(html)) {
      const card = new RegExp(`data-cnmod="${id}"[^>]*>(.*?)</button>`).exec(html)?.[1] ?? '';
      expect(card).toContain(`<span class="cn-mc">${priceHtml(data.modules[id]!.cost)}</span>`);
    }
    expect(html).not.toContain('металла');
  });

  it('у отсека и окна нет хвостов-подсказок: «пусто», «Итог с модулями» (UIX-10.8)', () => {
    const html = pane({});
    expect(t('yard.slot.empty')).toBe('пусто');
    expect(html).toContain(`<details class="cn-side pw-fit-stats"><summary>${t('yard.stats')}</summary>`);
    expect(html).not.toContain(' — ');
  });

  it('характеристики видны над модулями, а плитка говорит, что изменится у корабля', () => {
    // Телефон владельца, 2026-11-17: «не показывает изменение в характеристиках».
    const html = pane({ hull: 'heavy_cruiser', modules: ['targeting_array'], slot: 0 });
    expect(html).toMatch(/<div class="pw-fit-side"><div class="pw-fit-strip"[^>]*>.*data-stat="attack".*<\/div><div class="cn-slot">/);
    // Надетый модуль — своим вкладом, замена — с потерей того, что снимается.
    const tile = (id: string) => html.match(new RegExp(`data-cnmod="${id}".*?</button>`))?.[0] ?? '';
    expect(tile('targeting_array')).toContain(`<span class="pw-up">+2 ${t('div.stat.attack')}</span>`);
    expect(tile('ablative_plating')).toContain(`<span class="pw-down">−2 ${t('div.stat.attack')}</span>`);
    expect(tile('ablative_plating')).toContain(`<span class="pw-up">+6 ${t('stat.hp')}</span>`);
  });

  it('нет ни одного модуля для отсека — так и сказано, а не пустая колонка', () => {
    const bare = rich();
    bare.players.p1!.arsenal = { hulls: ['cruiser'], modules: [] };
    const html = loadoutPaneHtml(bare, 'p1', normalizeDraft(bare, 'p1', draftOf(), ['cruiser']), ['cruiser'], view);
    expect(html).toContain(`class="cn-none">${t('yard.modules.none')}<`);
  });

  it('каталог и отдельное окно оснащения сохраняют все элементы заказа', () => {
    expect(pane({})).toMatch(
      /^<div class="cn-grid {2}cn-g3"><div class="cn-hulls">.*role="dialog".*<div class="cn-card with-tiles">.*<div class="cn-slot">.*<details class="cn-side pw-fit-stats">/,
    );
    const html = loadoutPaneHtml(s, 'p1', draftOf({ hull: 'militia' }), ['militia'], view);
    expect(html).toMatch(/^<div class="cn-grid pw-ground cn-g2">/);
    expect(html).not.toContain('cn-slot');
  });

  it('установка и замена сохраняют выбранный отсек и выделение установленного модуля', () => {
    const win = fakeWin();
    const yard = initShipyard(hostOf({ root: () => win }));
    yard.open('ships');
    win.fire(click('.cn-mod', { cnmod: 'targeting_array' })); // в открытый отсек оружия
    expect(win.html()).toContain('class="cn-tile filled sel" data-cnsel="0"');
    expect(win.html()).toContain('data-cnmod="targeting_array" aria-pressed="true"');
    win.fire(click('[data-cnsel]', { cnsel: '0' }));
    win.fire(click('.cn-mod', { cnmod: 'siege_platform' }));
    expect(worn(win.html())).toEqual([tData(data.modules.siege_platform!.name)]);
    expect(win.html()).toContain('data-cnmod="siege_platform" aria-pressed="true"');
  });

  it('все отсеки заняты — после выбора открыт отсек с новым модулем, замена идёт в нём', () => {
    const win = fakeWin();
    const yard = initShipyard(hostOf({ root: () => win }));
    yard.open('ships');
    win.fire(click('.cn-tab', { ctab: 'support' }));
    win.fire(click('.cn-hbtn', { cnhull: 'scout' })); // один отсек системы
    win.fire(click('.cn-mod', { cnmod: 'compact_radar' }));
    expect(win.html()).toContain('data-cnrm="compact_radar"');
    win.fire(click('.cn-mod', { cnmod: 'ion_engine' }));
    expect(worn(win.html())).toEqual([tData(data.modules.ion_engine!.name)]);
    expect(win.html()).toContain('data-cnrm="ion_engine"');
  });

  it('«Снять» оставляет открытым освободившийся отсек — последний своего типа', () => {
    const win = fakeWin();
    const yard = initShipyard(hostOf({ root: () => win }));
    yard.open('ships');
    win.fire(click('.cn-hbtn', { cnhull: 'frigate' }));
    for (const [index, id] of ['cargo_bay', 'ion_engine', 'repair_bay'].entries()) {
      win.fire(click('[data-cnsel]', { cnsel: String(index + 1) }));
      win.fire(click('.cn-mod', { cnmod: id }));
    }
    win.fire(click('[data-cnsel]', { cnsel: '1' }));
    win.fire(click('[data-cnrm]', { cnrm: 'cargo_bay' }));
    // Системы сдвинулись: двигатель и ремонт в отсеках 1–2, пуст и открыт третий.
    expect(worn(win.html())).toEqual(['ion_engine', 'repair_bay'].map((id) => tData(data.modules[id]!.name)));
    expect(win.html()).toContain('class="cn-tile empty sel" data-cnsel="3"');
  });

  it('смена корпуса и вкладки закрывает отсек и сворачивает неподходящие', () => {
    const win = fakeWin();
    const yard = initShipyard(hostOf({ root: () => win }));
    yard.open('ships');
    win.fire(click('[data-cnsel]', { cnsel: '2' }));
    win.fire(click('[data-cnunfit]'));
    expect(win.html()).toContain(t('yard.modules.unfit-hide'));
    win.fire(click('.cn-hbtn', { cnhull: 'heavy_cruiser' }));
    expect(win.html()).toContain('class="cn-tile empty sel" data-cnsel="0"');
    expect(win.html()).not.toContain(t('yard.modules.unfit-hide'));
    win.fire(click('[data-cnsel]', { cnsel: '3' }));
    win.fire(click('.cn-tab', { ctab: 'squads' }));
    win.fire(click('.cn-tab', { ctab: 'ships' }));
    expect(win.html()).toContain('class="cn-tile empty sel" data-cnsel="0"');
  });

  it('после выбора модуля корабль возвращается на экран — видно, куда модуль встал', () => {
    const win = fakeWin();
    const scrolled: [string, unknown][] = [];
    (win as { querySelector: unknown }).querySelector = (q: string) => ({
      scrollIntoView: (o: unknown) => scrolled.push([q, o]),
    });
    const yard = initShipyard(hostOf({ root: () => win }));
    yard.open('ships');
    win.fire(click('[data-cnsel]', { cnsel: '1' }));
    expect(scrolled).toEqual([]); // открыть отсек — не прокрутка: модули рядом с кораблём
    win.fire(click('.cn-mod', { cnmod: 'ablative_plating' }));
    expect(scrolled).toEqual([['#constructor .cn-hull', expect.objectContaining({ block: 'nearest' })]]);
  });
});

describe('производство — «Как в прошлый раз» (UIX-7.3)', () => {
  const cruiser = draftOf({ modules: ['ion_engine'], count: 2, planet: 'home' });

  it('без заказа и пока окно стоит на последнем заказе — кнопки нет', () => {
    expect(repeatOrderHtml(null, 'ships', cruiser)).toBe('');
    expect(repeatOrderHtml({ tab: 'ships', draft: cruiser }, 'ships', { ...cruiser })).toBe('');
  });

  it('окно ушло с последнего заказа — кнопка называет корпус и число', () => {
    const last = { tab: 'ships' as const, draft: cruiser };
    const html = repeatOrderHtml(last, 'ships', { ...cruiser, modules: [] });
    const label = `${t('yard.again')}: ${displayUnit('cruiser')} ×2`;
    expect(html).toContain('data-cnagain');
    expect(html).toContain(`aria-label="${label}"`);
    expect(html).toContain(`<span class="cn-ag-k">${t('yard.again')}:</span> ${displayUnit('cruiser')} ×2</button>`);
    // Тот же черновик на другой вкладке, другое число или мир — тоже не последний заказ.
    expect(repeatOrderHtml(last, 'squads', cruiser)).toContain('data-cnagain');
    expect(repeatOrderHtml(last, 'ships', { ...cruiser, count: 1 })).toContain('data-cnagain');
    expect(repeatOrderHtml(last, 'ships', { ...cruiser, planet: 'other' })).toContain('data-cnagain');
  });

  it('кнопка стоит в шапке окна, перед крестиком', () => {
    const html = yardBoxHtml('ships', '', '', '<button data-cnagain></button>');
    expect(html).toContain('<button data-cnagain></button><button class="cn-close');
    expect(html).toMatch(/<\/button><button class="cn-close btn-x">✕<\/button><\/div>/);
  });

  it('после заказа другой корпус и вкладка — кнопка собирает заказ заново', () => {
    const win = fakeWin();
    const sent: Action[] = [];
    const yard = initShipyard(hostOf({ root: () => win, order: (a) => void sent.push(a) }));
    yard.open('ships');
    expect(win.html()).not.toContain('data-cnagain');
    win.fire(click('.cn-mod', { cnmod: 'ion_engine' }));
    win.fire(click('[data-cncount]', { cncount: '+' }));
    win.fire(click('[data-cnbuild]'));
    expect(win.html()).not.toContain('data-cnagain'); // окно и так стоит на этом заказе
    win.fire(click('.cn-tab', { ctab: 'squads' }));
    expect(win.html()).toContain(`${displayUnit('cruiser')} ×2</button>`);
    win.fire(click('[data-cnagain]'));
    const html = win.html();
    expect(html).toContain('class="cn-tab on" data-ctab="ships"');
    expect(worn(html)).toEqual([tData(data.modules.ion_engine!.name)]);
    expect(html).toContain('data-cnbuild');
    expect(html).not.toContain('data-cnagain');
    win.fire(click('[data-cnbuild]'));
    expect(sent.map((a) => (a.payload as { count: number }).count)).toEqual([2, 2]);
  });
});

describe('производство — редкость и уровень прокачки модулей', () => {
  /** Место забега Сектора Зеро: снимок арсенала со звёздами и поднятой редкостью. */
  function seat(stars: Record<string, number>, rarity: Record<string, string> = {}): GameState {
    const s = rich();
    s.players.p1!.arsenal = {
      hulls: Object.keys(data.units).sort(),
      modules: Object.keys(data.modules).sort(),
      stars,
      rarity,
    };
    return s;
  }
  const card = (html: string, id: string): string =>
    html.match(new RegExp(`<button class="cn-mod[^"]*" data-cnmod="${id}"[^>]*>.*?</button>`))?.[0] ?? '';

  it('ступень — словом её цветом, звёзды — только горящие', () => {
    expect(moduleGradeHtml('unique', 0)).toBe(`<span class="cn-mr r-unique"><span class="cn-rw">${t('rarity.unique')}</span></span>`);
    const lit = moduleGradeHtml('mythic', 3);
    expect(lit).toContain('★★★</span>');
    expect(lit).toContain(`aria-label="${t('shipcard.stars', { n: 3 })}"`);
  });

  it('обычная партия: карточка в рамке ступени из каталога, звёзд нет нигде', () => {
    const s = rich();
    const d = normalizeDraft(s, 'p1', draftOf({ hull: 'frigate', modules: ['ion_engine'] }), YARD_HULLS);
    const html = loadoutPaneHtml(s, 'p1', d, YARD_HULLS, view);
    expect(html).toContain(moduleGradeHtml(data.modules.ion_engine!.rarity ?? 'simple', 0));
    // Отсек системы открыт — в его колонке карточка трюма.
    const open = loadoutPaneHtml(s, 'p1', { ...d, modules: [], slot: 2 }, YARD_HULLS, view);
    const rar = data.modules.cargo_bay!.rarity ?? 'simple';
    expect(card(open, 'cargo_bay')).toContain(`class="cn-mod r-${rar}"`);
    expect(card(open, 'cargo_bay')).toContain(t(`rarity.${rar}`));
    for (const h of [html, open]) {
      expect(h).not.toContain('class="cn-st"');
      expect(h).not.toContain('class="cn-tst"');
    }
  });

  it('забег: звёзды и поднятая ступень на плитке, в строке отсека и в числах', () => {
    const s = seat({ ion_engine: 2 }, { ion_engine: 'unique' });
    // Открыт отсек двигателя: его строка видна вместе с плиткой.
    // Двигатель встаёт в первый отсек системы — квадрат 1 на выноске.
    const d = normalizeDraft(s, 'p1', draftOf({ hull: 'frigate', modules: ['ion_engine'], slot: 1 }), YARD_HULLS);
    const html = loadoutPaneHtml(s, 'p1', d, YARD_HULLS, view);
    expect(html).toContain('class="cn-tile filled sel" data-cnsel="1"');
    expect(html).toContain('<span class="cn-tst" aria-hidden="true">★2</span>');
    expect(html).toContain('--rar:var(--rar-unique)');
    expect(html).toContain('★★</span>');
    expect(html).toContain(moduleGradeHtml('unique', 2));
    // ★2 = ×1,06 на двигатель и на параметр уникальной ступени.
    expect(html).toContain(`+1.06 ${t(STAT_KEY.speed!)}`);
    expect(html).toContain(`+0.53 ${t(STAT_KEY.defense!)}`);
  });

  it('забег: карточка звёздного модуля в колонке отсека — с его звёздами и числом', () => {
    // Плитка пишет, что получит корабль (2026-11-17), а целые статы ядро округляет: трюм
    // 6 × 1,02 у корабля — те же 6, поэтому звезду проверяем на дробном обзоре.
    const s = seat({ long_range_optics: 1 });
    const d = normalizeDraft(s, 'p1', draftOf({ hull: 'scout', modules: [], slot: 0 }), YARD_HULLS);
    const html = loadoutPaneHtml(s, 'p1', d, YARD_HULLS, view);
    const c = card(html, 'long_range_optics');
    expect(c).toContain('★</span>');
    const sight = data.modules.long_range_optics!.effects.stats.sightRange!;
    expect(c).toContain(`+${sight * 1.02} `);
    const picket = normalizeDraft(s, 'p1', draftOf({ hull: 'picket_frigate', modules: ['radar_module'], slot: 2 }), YARD_HULLS);
    expect(card(loadoutPaneHtml(s, 'p1', picket, YARD_HULLS, view), 'long_range_optics')).toContain(`+${sight * 1.02} `);
    const frigate = normalizeDraft(s, 'p1', draftOf({ hull: 'frigate', modules: [], slot: 2 }), YARD_HULLS);
    expect(loadoutPaneHtml(s, 'p1', frigate, YARD_HULLS, view)).not.toContain('data-cnmod="long_range_optics"');
  });
});

it('offers the AvA stock in the matching bay and drops a stale shared choice', () => {
  const s = rich();
  const d = draftOf({slot:1});
  const pane = () => loadoutPaneHtml(s,'p1',d,['cruiser'],view);
  expect(pane()).not.toContain('corp_barrier');
  const copy = {itemId:'copy',defId:'corp_barrier',battles:5,shared:true};
  s.players.p1!.arsenal={hulls:['cruiser'],modules:['shield_booster'],corporate:[copy]};
  expect(pane()).toContain('data-cnmod="corp_barrier"');
  expect(pane()).toContain('data-cnmod="shield_booster"');
  expect(pane()).toContain(t('corp.fit.pool',{n:5}));
  d.slot = 0;
  expect(pane()).not.toContain('data-cnmod="corp_barrier"');
  d.modules = ['corp_barrier'];
  expect(normalizeDraft(s,'p1',d,['cruiser']).modules).toEqual(d.modules);
  s.players.p1!.arsenal.corporate = [];
  expect(normalizeDraft(s,'p1',d,['cruiser']).modules).toEqual([]);
});
