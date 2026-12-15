import { readFileSync } from 'node:fs';
import { gameCss } from '../gameSheets.mjs';
import { describe, it, expect, beforeAll } from 'vitest';
import { setLocale } from '../../localization/runtime';
import { newGame } from './game';
import { data } from './gameData';
import type { Action, GameState } from '../../packages/shared-core/src/index';
import { t, tData } from '../../localization/runtime';
import { HERO_GRADE_COLORS } from '../../decisions/heroIdentity';
import { countdownHMS, fmtHrs } from './format';
import { liveText } from './liveTimers.fixture';
import { HOUR } from './time';
import {
  ownHeroes,
  normalizeHeroView,
  initHeroStaff,
  heroDisplayName,
  HERO_CASTABLE,
  heroCdKey,
  type HeroView,
  type HeroStaffHost,
} from './heroStaff';
import { heroDeployHours, heroWorlds } from './heroDeployTargets';

// REFM-14: locale pinned RU (see format.test.ts — Node has no browser language, so the
// runtime would fall back to EN and the label assertions would drift).
beforeAll(() => setLocale('ru'));

/** A match where p1 has a roster and can afford what the staff offers. */
function staffed(): GameState {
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

const viewOf = (over: Partial<HeroView> = {}): HeroView => ({
  sel: null,
  tab: 'overview',
  ...over,
});

/** A click whose `closest(sel)` answers only for the selector we mean to hit. */
function click(sel: string, dataset: Record<string, string> = {}): HTMLElement {
  return { closest: (q: string) => (q === sel ? { dataset } : null) } as unknown as HTMLElement;
}

function hostOf(over: Partial<HeroStaffHost> = {}): HeroStaffHost {
  return {
    state: () => staffed(),
    me: () => 'p1',
    order: () => {},
    note: () => {},
    armCast: () => {},
    armSpawn: () => {},
    ...over,
  };
}

describe('штаб героев — свой ростер', () => {
  it('видны только свои герои, в устойчивом порядке', () => {
    const s = staffed();
    const mine = ownHeroes(s, 'p1');
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((h) => h.owner === 'p1')).toBe(true);
    expect(mine.map((h) => h.id)).toEqual([...mine.map((h) => h.id)].sort());
    // чужой ростер — не наш
    expect(ownHeroes(s, 'p2').some((h) => mine.includes(h))).toBe(false);
  });

  it('у игрока без героев ростер пуст, а не падает', () => {
    const s = staffed();
    s.heroes = {};
    expect(ownHeroes(s, 'p1')).toEqual([]);
  });
});

describe('штаб героев — нормализация вида', () => {
  it('фокус проставляется сам — первый свой герой', () => {
    const s = staffed();
    const v = normalizeHeroView(s, 'p1', viewOf());
    expect(v.sel).toBe(ownHeroes(s, 'p1')[0]!.id);
  });

  it('фокус на своём герое переживает нормализацию', () => {
    const s = staffed();
    const second = ownHeroes(s, 'p1')[1] ?? ownHeroes(s, 'p1')[0]!;
    const v = normalizeHeroView(s, 'p1', viewOf({ sel: second.id }));
    expect(v.sel).toBe(second.id);
  });

  it('фокус на чужом/пропавшем герое снимается на своего', () => {
    const s = staffed();
    const v = normalizeHeroView(s, 'p1', viewOf({ sel: 'hero:p2:1' }));
    expect(ownHeroes(s, 'p1').some((h) => h.id === v.sel)).toBe(true);
  });

  it('без единого героя фокус честно пуст, а не указывает в никуда', () => {
    const s = staffed();
    s.heroes = {};
    expect(normalizeHeroView(s, 'p1', viewOf({ sel: 'hero:p1:1' })).sel).toBeNull();
  });

  it('нормализация не правит переданный вид (он — значение)', () => {
    const s = staffed();
    const src = viewOf();
    normalizeHeroView(s, 'p1', src);
    expect(src).toEqual(viewOf());
  });

  it('вкладка нормализацию переживает', () => {
    const s = staffed();
    expect(normalizeHeroView(s, 'p1', viewOf({ tab: 'ship' })).tab).toBe('ship');
  });
});

describe('штаб героев — словарь способностей', () => {
  it('кастуемые типы — только те, что движок правда умеет', () => {
    expect(HERO_CASTABLE.has('recall')).toBe(true);
    expect(HERO_CASTABLE.has('temp_lane')).toBe(true);
    expect(HERO_CASTABLE.has('нет-такого-типа')).toBe(false);
  });

  // Три встроенных эффекта heroModule (осада `devour` — PVR-4.7); остальные приходят
  // провайдерами capability.
  const BUILT_IN = ['temp_lane', 'annihilate', 'devour'];
  /** Типы, которые `heroEffectsModule` объявляет как `hero.effect.<тип>`. Читаем ИСХОДНИК:
   *  реестр capability у ядра приватный, а знать надо именно объявленное, а не то, что
   *  кто-то не забыл продублировать здесь. */
  const provided = (): string[] =>
    [
      ...readFileSync('packages/shared-core/src/modules/heroEffects.ts', 'utf8').matchAll(
        /provideCapability<HeroEffect>\('hero\.effect\.([a-z_]+)'/g,
      ),
    ].map((m) => m[1]!);

  it('HERO_CASTABLE совпадает с тем, что реально объявил heroEffectsModule', () => {
    // Ровно тот промах, из-за которого `station.deploy` месяцами лежал недостижимым:
    // эффект написан и покрыт тестами, а до игрока не доходит, потому что список на
    // стороне интерфейса про него не знает. Сверяем в ОБЕ стороны — забытый тип даёт
    // молча некастуемую способность, лишний даёт кнопку, которая упрётся в E_NO_EFFECT.
    const engine = [...BUILT_IN, ...provided()].sort();
    expect(engine.length).toBeGreaterThan(BUILT_IN.length);
    expect([...HERO_CASTABLE].sort()).toEqual(engine);
  });

  it('у каждой способности каталога есть исполнитель — иначе она мертва в игре', () => {
    // `spawn_*` — не касты, а пассивные маркеры точек развёртывания: их читает
    // `hero.spawn`, кнопки у них нет by design (в интерфейсе это бейдж «перк»).
    const MARKERS = new Set(['spawn_fleet', 'spawn_allied']);
    const orphans = Object.entries(data.heroAbilities)
      .filter(([, def]) => !HERO_CASTABLE.has(def.type) && !MARKERS.has(def.type))
      .map(([id, def]) => `${id}: ${def.type}`);
    expect(orphans.sort()).toEqual([]);
  });

  it('ключ кулдауна зеркалит ядро: две встроенные ветки и префикс для эффектов', () => {
    expect(heroCdKey('temp_lane')).toBe('path');
    expect(heroCdKey('annihilate')).toBe('annihilate');
    expect(heroCdKey('recall')).toBe('fx:recall');
  });
});

describe('штаб героев — разметка панели', () => {
  it('portrait opens the matching personal dossier and refuses a foreign hero', () => {
    const s = staffed();
    const staff = initHeroStaff(hostOf({ state: () => s }));
    expect(staff.focus('hero:p1:2')).toBe(true);
    const html = staff.paneHtml();
    expect(html).toContain('Лира Сейн');
    expect(html).toContain('Личное досье');
    expect(html).toContain('исследовательской станции');
    expect(html).toContain('hero-portrait');
    expect(html).not.toContain('data-hcast=');
    expect(html).toContain(t('production.after-mobilization'));
    expect(staff.focus('hero:p2:1')).toBe(false);
    expect(staff.paneHtml()).toContain('Лира Сейн');
  });

  it('a callsign remains the player identity and dossier counts follow losses', () => {
    const s = staffed();
    s.heroes!['hero:p1:1']!.name = '<Captain>';
    const staff = initHeroStaff(hostOf({ state: () => s }));
    staff.focus('hero:p1:1');
    const fleet = s.fleets[s.heroes!['hero:p1:1']!.fleetId!]!;
    fleet.units = [{ unit: 'hero', count: 1 }, { unit: 'cruiser', count: 7 }];
    expect(staff.paneHtml()).toContain('&lt;Captain&gt;');
    expect(staff.paneHtml()).toContain('<dd>8</dd>');
    fleet.units[1]!.count = 2;
    expect(staff.paneHtml()).toContain('<dd>3</dd>');
    expect(staff.paneHtml()).not.toContain('Марк Вейр');
  });

  it('панель несёт свой контейнер, ростер и корабль рядом с навыками (HPR-1.8.3)', () => {
    const html = initHeroStaff(hostOf()).paneHtml();
    expect(html).toContain('id="herobody"');
    expect(html).toContain('class="hw-roster"');
    expect(html).toContain('data-hsel=');
    expect(html).toContain('class="hw-ship"');
    expect(html).toContain('class="hw-skills"');
  });

  it('павший герой: крупный срок возвращения и погашенная мобилизация (макет HPR-1.8.3)', () => {
    const s = staffed();
    const hero = Object.values(s.heroes!).find((h) => h.owner === 'p1')!;
    hero.alive = false;
    delete hero.fleetId;
    hero.cooldowns.respawn = s.time + 5 * HOUR;
    const html = initHeroStaff(hostOf({ state: () => s })).paneHtml();
    const fallen = html.match(/<div class="hw-fallen">[\s\S]*?<\/button><\/div>/)?.[0] ?? '';
    expect(fallen).toContain(t('hero.win.fallen-back'));
    expect(fallen).toContain('class="hw-fallen-time"');
    expect(fallen).toMatch(/<button class="hx-btn btn-main" data-hfallen disabled>[^<]*<\/button>/);
    expect(fallen).toContain(t('hero.win.go-after-return'));
    expect(html).not.toContain('data-hspawn=');
    // строка статуса окрашена тоном кольца, а не общим зелёным
    expect(html).toContain('class="pw-hero-status t-dead"');
  });

  it('без героев панель честно говорит, что ростер пуст', () => {
    const s = staffed();
    s.heroes = {};
    const html = initHeroStaff(hostOf({ state: () => s })).paneHtml();
    expect(html).toContain('hx-note');
    expect(html).not.toContain('data-hsel=');
  });

  it('отрисовка НЕ выбирает героя молча — вид правит только нормализация', () => {
    const s = staffed();
    const staff = initHeroStaff(hostOf({ state: () => s }));
    const before = JSON.stringify(s);
    staff.paneHtml();
    expect(JSON.stringify(s)).toBe(before); // состояние матча не тронуто
  });

  /** Текст внутри `.hx-name` — шапка досье, единственное место, где героя НАЗЫВАЮТ. */
  const identName = (html: string): string =>
    html.match(/<span class="hx-name">([^<]*)<\/span>/)?.[1] ?? '';

  it('ШАПКА досье называет роту переводом, а не ключом локали', () => {
    // `hero:p1:2` носит в состоянии `HeroLoadout.name` — то есть КЛЮЧ
    // `hero.arch.destroyer`. Сырой рендер показывал игроку сам ключ.
    const staff = initHeroStaff(hostOf());
    staff.click(click('[data-hsel]', { hsel: 'hero:p1:2' }));
    const html = staff.paneHtml();
    expect(identName(html)).toBe('Лира Сейн');
    expect(html).not.toContain('hero.arch.');
  });

  it('ГЛАВНЫЙ герой носит имя места, и имя ДОМА в нём переводится', () => {
    // Главному `matchSetup` кладёт `seat.name`: в соло это имя дома из данных
    // («Azure Compact»), в сети — позывной живого игрока. Ключ роты тут не при чём.
    expect(identName(initHeroStaff(hostOf()).paneHtml())).toBe('Лазурный пакт');
  });

  it('ПОЗЫВНОЙ игрока в шапке не переводится и не теряется', () => {
    const s = staffed();
    s.heroes!['hero:p1:1']!.name = 'Вульфакс';
    expect(identName(initHeroStaff(hostOf({ state: () => s })).paneHtml())).toBe('Вульфакс');
  });

  it('в новой партии видны выбор флагмана и навыки, без модульных отсеков', () => {
    const html = initHeroStaff(hostOf()).paneHtml();
    expect(html).toContain('pw-flagship-picker');
    expect(html).toContain('hw-skills');
    expect(html).not.toContain('pw-hero-equipment');
    expect(html).not.toContain('data-hinstall');
    expect(html).not.toContain(t('hero.stat.modules'));
    expect(html).not.toContain('data-htab="tree"');
    expect(html).not.toContain('data-htab="ship"');
    expect(html).not.toContain('class="hx-tabs"');
  });

  it('палитра редкости в CSS — ПОСИМВОЛЬНАЯ копия `HERO_GRADE_COLORS`', () => {
    // HERO-12. Лист CSS не тянет TS, поэтому переменные `--hx-g-*` — копия таблицы
    // из `decisions/heroIdentity.ts`. Копия без сторожа расходится молча: карту рисует
    // канвас по таблице, штаб — по CSS, и «золотой» стал бы двумя разными золотыми.
    const css = gameCss();
    for (const [grade, color] of Object.entries(HERO_GRADE_COLORS)) {
      expect(css, grade).toContain(`--hx-g-${grade}:${color};`);
    }
    // И наоборот: переменная без записи в таблице — тоже расхождение.
    const declared = [...css.matchAll(/--hx-g-([a-z]+):/g)].map((m) => m[1]);
    expect(new Set(declared)).toEqual(new Set(Object.keys(HERO_GRADE_COLORS)));
    // Фокус не съедает редкость: у ВЫБРАННОГО чипа рамка остаётся своего цвета, иначе
    // у правила «обводка = редкость» появилось бы исключение ровно на том герое, на
    // которого игрок сейчас и смотрит.
    for (const grade of Object.keys(HERO_GRADE_COLORS)) {
      expect(css, grade).toContain(`.hx-chip.sel.g-${grade}{border-color:var(--hx-g-${grade});}`);
    }
  });

  it('карточка героя обводится по редкости и подписывает её словом', () => {
    // Цветом одним нельзя: его не различит дальтоник и не передаст серый скриншот.
    const html = initHeroStaff(hostOf()).paneHtml();
    expect(html).toMatch(/class="hx-ident g-(common|rare|legendary|main)/);
    expect(html).toContain('hx-gtag');
    expect(html).toContain(t('hero.grade.main')); // главный герой места — степень `main`
    expect(html).toMatch(/class="hx-chip g-(common|rare|legendary|main)/);
  });

  it('вкладки идут СЕТКОЙ 2\u00d72, а не четырьмя ячейками в строку', () => {
    // Сторож над CSS: на четверти ширины телефона «Способности» не помещались.
    const rule = gameCss().match(/#herobody \.hx-tabs\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule![1]).toContain('grid-template-columns:repeat(2,1fr)');
  });
});

describe('штаб героев — клики', () => {
  it('выбор героя перекрашивает панель', () => {
    const s = staffed();
    const staff = initHeroStaff(hostOf({ state: () => s }));
    const other = ownHeroes(s, 'p1')[1] ?? ownHeroes(s, 'p1')[0]!;
    expect(staff.click(click('[data-hsel]', { hsel: other.id }))).toBe('repaint');
  });

  it('чужой клик не трогает панель — «нечего делать» возвращает null', () => {
    const staff = initHeroStaff(hostOf());
    expect(staff.click(click('.something-else'))).toBeNull();
  });

  it('дальний каст не шлёт приказ, а взводит карту и закрывает окно', () => {
    const s = staffed();
    const hero = ownHeroes(s, 'p1')[0]!;
    const armed: Array<[string, string]> = [];
    const sent: Action[] = [];
    const notes: string[] = [];
    const staff = initHeroStaff(
      hostOf({
        state: () => s,
        order: (a) => sent.push(a),
        note: (m) => notes.push(m),
        armCast: (h, ab) => armed.push([h, ab]),
      }),
    );
    // `corridor` — дальнобойная (range 600 в data/heroAbilities.json): цель выбирается тапом
    expect(staff.click(click('[data-hcast]', { hcast: hero.id, ab: 'corridor' }))).toBe('close');
    expect(armed).toEqual([[hero.id, 'corridor']]);
    expect(sent).toEqual([]); // приказ уйдёт после тапа по карте, не сейчас
    expect(notes.length).toBe(1); // игроку сказали, чего от него ждут
  });

  it('каст в упор уходит приказом сразу, окно остаётся открытым', () => {
    const s = staffed();
    const hero = ownHeroes(s, 'p1')[0]!;
    const armed: string[] = [];
    const sent: Action[] = [];
    const staff = initHeroStaff(
      hostOf({ state: () => s, order: (a) => sent.push(a), armCast: (h) => armed.push(h) }),
    );
    // `recall` — range 0: цель не нужна, карту взводить незачем
    expect(staff.click(click('[data-hcast]', { hcast: hero.id, ab: 'recall' }))).toBe('repaint');
    expect(armed).toEqual([]);
    expect(sent.length).toBe(1);
    expect(sent[0]!.type).toBe('hero.ability');
  });

  it('«Мобилизовать» открывает карту: мир выбирается тапом, подсказка называет часы (HPR-1.8.3)', () => {
    const s = staffed();
    const armed: string[] = [];
    const notes: string[] = [];
    const sent: Action[] = [];
    const staff = initHeroStaff(hostOf({ state: () => s, armSpawn: (h) => armed.push(h), note: (m) => notes.push(m), order: (a) => sent.push(a) }));
    expect(staff.click(click('[data-hspawn]', { hspawn: 'hero:p1' }))).toBe('close');
    expect(armed).toEqual(['hero:p1']);
    expect(sent).toEqual([]);
    const hours = heroDeployHours(s, s.heroes!['hero:p1']!);
    expect(notes[0]).toBe(hours === null ? t('hero.win.pick-world-now') : t('hero.win.pick-world', { time: fmtHrs(hours) }));
    expect(heroWorlds(s, 'p1').length).toBeGreaterThan(0);
  });

  it('кнопка навыка высадки (союзник / свой флот) взводит выбор места на карте', () => {
    const s = staffed();
    const hero = ownHeroes(s, 'p1')[0]!;
    const armed: string[] = [];
    const staff = initHeroStaff(hostOf({ state: () => s, armSpawn: (h) => armed.push(h) }));
    expect(staff.click(click('[data-hspawn-map]', { hspawnMap: hero.id }))).toBe('close');
    expect(armed).toEqual([hero.id]);
  });

  it('в старой партии установка и снятие модуля уходят приказами в ядро', () => {
    const s = staffed();
    delete s.match.flagshipModules;
    const hero = ownHeroes(s, 'p1')[0]!;
    const sent: Action[] = [];
    const staff = initHeroStaff(hostOf({ state: () => s, order: (a) => sent.push(a) }));
    expect(
      staff.click(click('[data-hinstall]', { hinstall: hero.id, mod: 'ion_engine' })),
    ).toBe('repaint');
    expect(
      staff.click(click('[data-huninstall]', { huninstall: hero.id, mod: 'ion_engine' })),
    ).toBe('repaint');
    expect(sent.map((a) => a.type)).toEqual(['hero.install', 'hero.uninstall']);
  });
});

describe('штаб героев — слоты под скиллы (HPR-1.2)', () => {
  /** Панель «Способности» у главного героя: он носит три, бюджет — четыре. */
  function slotsPane(over: Partial<HeroStaffHost> = {}): {
    staff: ReturnType<typeof initHeroStaff>;
    html: string;
  } {
    const staff = initHeroStaff(hostOf(over));
    staff.click(click('[data-htab]', { htab: 'abilities' }));
    return { staff, html: staff.paneHtml() };
  }

  it('бюджет показан ЧИСЛОМ, а свободный слот — приглашением, а не дырой', () => {
    const state = staffed();
    const commander = Object.values(state.heroes!).find(h => h.owner === 'p1' && h.grade === 'main')!;
    commander.equipped = ['rally_beacon', 'scan', 'rally'];
    const { html } = slotsPane({ state: () => state });
    // «Слоты · 3/4» — пипсы перестают читаться после четырёх и не говорят, сколько осталось.
    expect(html).toMatch(/Слоты · \d+\/\d+/);
    expect(html).toContain('hx-bay');
    expect(html).toContain(t('hero.slot.empty'));
  });

  it('надеть из запаса — это заказ hero.equip на нужного героя и нужный скилл', () => {
    // Засеянный ростер носит всё, чем владеет, поэтому запас задаём явно: владеет
    // тремя, носит одну — две ждут слота.
    const s = staffed();
    const hero = Object.values(s.heroes!).find((h) => h.owner === 'p1')!;
    hero.abilities = ['rally', 'scan', 'bulwark'];
    hero.equipped = ['rally'];
    const orders: Action[] = [];
    const { staff, html } = slotsPane({ state: () => s, order: (a) => orders.push(a) });
    const btn = /data-hequip="([^"]+)" data-ab="([^"]+)"/.exec(html);
    expect(btn, 'в запасе должен быть хотя бы один надеваемый скилл').not.toBeNull();
    staff.click(click('[data-hequip]', { hequip: btn![1]!, ab: btn![2]! }));
    expect(orders).toHaveLength(1);
    expect(orders[0]!.type).toBe('hero.equip');
    expect(orders[0]!.payload).toEqual({ heroId: btn![1], abilityId: btn![2] });
  });

  it('снять — обратимо, и это отдельный заказ hero.unequip', () => {
    const orders: Action[] = [];
    const { staff, html } = slotsPane({ order: (a) => orders.push(a) });
    const btn = /data-hunequip="([^"]+)" data-ab="([^"]+)"/.exec(html);
    expect(btn, 'занятый слот обязан предлагать снятие').not.toBeNull();
    staff.click(click('[data-hunequip]', { hunequip: btn![1]!, ab: btn![2]! }));
    expect(orders).toHaveLength(1);
    expect(orders[0]!.type).toBe('hero.unequip');
  });

  it('перк развёртывания лежит в запасе, но слот не занимает и надеть его нельзя', () => {
    // `spawn_*` читает `hero.spawn` из пула, а не из слотов — кнопки надевания у него нет.
    const s = staffed();
    const hero = Object.values(s.heroes!).find((h) => h.owner === 'p1')!;
    hero.abilities = ['rally', 'diplomatic_landing'];
    hero.equipped = ['rally'];
    const { html } = slotsPane({ state: () => s });
    expect(html).toContain(t('hero.abil.deploy-perk'));
    expect(html).not.toMatch(/data-hequip="[^"]*" data-ab="diplomatic_landing"/);
  });

  it('когда слотов нет, лишнее ПОКАЗАНО погашенным, а не спрятано', () => {
    const s = staffed();
    const hero = Object.values(s.heroes!).find((h) => h.owner === 'p1')!;
    hero.grade = 'common'; // один слот
    hero.abilities = ['rally', 'scan'];
    hero.equipped = ['rally'];
    const { html } = slotsPane({ state: () => s });
    // Скилл виден — прятать его значило бы врать о том, чем игрок владеет…
    expect(html).toContain(t('data.scan'));
    // …но причина названа, и кнопки надевания нет.
    expect(html).toContain(t('hero.slot.full'));
    expect(html).not.toMatch(/data-hequip="[^"]*" data-ab="scan"/);
  });
});

describe('штаб героев — надеваемая пассивка в слотах (PVR-6.16)', () => {
  function pane(over: Partial<NonNullable<GameState['heroes']>[string]>): string {
    const s = staffed();
    const hero = Object.values(s.heroes!).find((h) => h.owner === 'p1')!;
    Object.assign(hero, {
      grade: 'rare',
      abilities: ['scan'],
      passives: ['ballistic_model'],
      ...over,
    });
    const staff = initHeroStaff(hostOf({ state: () => s }));
    staff.click(click('[data-htab]', { htab: 'abilities' }));
    return staff.paneHtml();
  }
  it('лежит в запасе с кнопкой «Надеть», а счёт слотов её учитывает', () => {
    const html = pane({ equipped: ['scan'] });
    expect(html).toContain(tData(data.heroPassives.ballistic_model!.name));
    expect(html).toMatch(/data-hequip="[^"]*" data-ab="ballistic_model"/);
    expect(html).toContain(t('hero.slot.head', { u: 1, n: 2 }));
  });

  it('надетая занимает слот: снять можно, применить нечего', () => {
    const html = pane({ equipped: ['scan', 'ballistic_model'] });
    expect(html).toContain(t('hero.slot.head', { u: 2, n: 2 }));
    expect(html).toMatch(/data-hunequip="[^"]*" data-ab="ballistic_model"/);
    expect(html).not.toMatch(/data-hcast="[^"]*" data-ab="ballistic_model"/);
    expect(html).not.toContain(t('hero.slot.empty'));
  });

  it('в бонусах героя — только когда надета', () => {
    const line = `+10% ${t('hero.hook.combat-damage')}`;
    const overview = (equipped: string[]): string => {
      const s = staffed();
      const hero = Object.values(s.heroes!).find((h) => h.owner === 'p1')!;
      Object.assign(hero, { abilities: ['scan'], passives: ['ballistic_model'], equipped });
      const staff = initHeroStaff(hostOf({ state: () => s }));
      staff.click(click('[data-htab]', { htab: 'overview' }));
      return staff.paneHtml();
    };
    expect(overview(['scan'])).not.toContain(line);
    expect(overview(['ballistic_model'])).toContain(line);
  });
});

describe('штаб героев — корабль: модули в той же идиоме отсеков (HPR-1.5.4)', () => {
  function shipPane(over: Partial<HeroStaffHost> = {}): string {
    const staff = initHeroStaff(hostOf(over));
    staff.click(click('[data-htab]', { htab: 'ship' }));
    return staff.paneHtml();
  }

  /** Герой ВНЕ поля — переоснащать можно только такого. */
  function dockedState(): { s: GameState; hero: NonNullable<GameState['heroes']>[string] } {
    const s = staffed();
    delete s.match.flagshipModules;
    const hero = Object.values(s.heroes!).find((h) => h.owner === 'p1')!;
    delete hero.fleetId;
    return { s, hero };
  }

  it('пустой отсек называет СВОЙ тип — «свободен» без типа врал бы', () => {
    const { s } = dockedState();
    const html = shipPane({ state: () => s });
    expect(html).toContain('hx-bay');
    expect(html).toContain(t('hero.ship.bay.weapon'));
  });

  it('у поставленного модуля ЕСТЬ снятие — в отличие от старых фиттингов', () => {
    const { s, hero } = dockedState();
    hero.modules = ['ion_engine'];
    const html = shipPane({ state: () => s });
    expect(html).toContain('data-huninstall');
    expect(html).toContain(t('hero.slot.remove'));
  });

  it('чужому корпусу модуль не предлагают — показан с причиной, а не спрятан', () => {
    const { s } = dockedState();
    const html = shipPane({ state: () => s });
    // `radar_module` разрешён только `picket_frigate` — на корпусе героя он должен
    // быть ВИДЕН и погашен: экран не врёт о том, что вообще существует.
    expect(html).toContain(t('hero.ship.wrong-hull'));
    expect(html).toMatch(/class="hx-row pw-hardware-option r-[a-z]+ dim"/);
  });

  // HPR-1.6.1: живой корабль героя переоснащается только в столице, за цену и время.
  const fielded = (s: GameState) => Object.values(s.heroes!).find((h) => h.owner === 'p1' && h.fleetId)!;

  it('герой в поле вне столицы переоснащение не предлагает, и говорит почему', () => {
    const s = staffed();
    const ship = s.fleets[fielded(s).fleetId!]!;
    ship.location = Object.keys(s.planets).find((id) => id !== ship.location)!;
    const html = shipPane({ state: () => s });
    expect(html).toContain(t('hero.refit.not-at-capital'));
    expect(html).not.toContain('data-hinstall');
  });

  it('в столице — переоснащение открыто, цена и срок сказаны до нажатия', () => {
    const s = staffed();
    const html = shipPane({ state: () => s }); // главный герой развёрнут в столице
    expect(html).toContain('pw-hero-refit');
    expect(html).not.toContain(t('hero.refit.not-at-capital'));
  });
});

describe('штаб героев — Учёный', () => {
  it('имя Учёного не согласовано — панель показывает имя архетипа, а не ключ', () => {
    const name = heroDisplayName({
      id: 'h',
      owner: 'p1',
      location: 'A',
      cooldowns: {},
      archetype: 'scientist',
    });
    expect(name).toBe(tData(data.heroes.scientist!.name));
    expect(name).not.toContain('hero.person');
  });
});

// Цифры отсчёта в разметке меняли её с каждым шагом часов: окно «Производство → Герои»
// пересобиралось, и кнопки под курсором мигали (как «Штурм» на высадке, #1801).
describe('штаб героев — живые сроки', () => {
  const seen = (html: string, now: number): string => liveText(html, now);

  it('кулдаун способности и мобилизация — сроком в разметке, цифры ставит живой патч', () => {
    const s = staffed();
    const staff = initHeroStaff(hostOf({ state: () => s }));
    staff.focus('hero:p1:2');
    const ab = /data-hunequip="hero:p1:2" data-ab="([^"]+)"/.exec(staff.paneHtml())![1]!;
    const hero = s.heroes!['hero:p1:2']!;
    hero.cooldowns = { ...hero.cooldowns, [heroCdKey(data.heroAbilities[ab]!.type)]: s.time + 5 * HOUR };
    s.heroes!['hero:p1:1']!.mobilization = { target: 'x', startedAt: s.time, readyAt: s.time + 2 * HOUR };
    const html = staff.paneHtml();
    const t0 = s.time;
    expect(seen(html, t0)).toContain(t('hero.abil.cooldown', { h: fmtHrs(5) }));
    expect(seen(html, t0)).toContain(t('hero.win.out-in', { time: countdownHMS(2 * HOUR) }));
    s.time = t0 + HOUR;
    expect(staff.paneHtml()).toBe(html);
    expect(seen(html, s.time)).toContain(t('hero.abil.cooldown', { h: fmtHrs(4) }));
    expect(seen(html, s.time)).toContain(t('hero.win.out-in', { time: countdownHMS(HOUR) }));
  });
});
