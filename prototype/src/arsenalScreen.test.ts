import { defaultAppearance } from '../../packages/protocol/src/playerProfile';
import { PORTRAITS } from './profileArt';
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setLocale, t } from '../../localization/runtime';
import type { ArsenalItem } from '../../packages/shared-core/src/index';
import type {
  MetaDropOddsView,
  MetaEconomyView,
} from '../../packages/protocol/src/metaEconomyView';
import {
  arsenalDetailHtml,
  arsenalHtml,
  arsenalItemName,
  initArsenal,
  originLabel,
  starterPreview,
  type ArsenalHost,
  type ArsenalState,
} from './arsenalScreen';

/** The auction is hidden in the data (`market.closed`); these checks pin the doors it opens
 *  again with, and the hidden ones turn the flag off per test (`auctionGate.ts`). */
const gate = vi.hoisted(() => ({ open: true }));
vi.mock('./auctionGate', () => ({
  get AUCTION_OPEN() {
    return gate.open;
  },
}));

// REFM-5: locale pinned RU (see format.test.ts — under Node there is no browser
// language, so the runtime would fall back to EN and the name assertions would drift).
beforeAll(() => setLocale('ru'));
afterEach(() => vi.unstubAllGlobals());

const drops = JSON.parse(
  readFileSync(new URL('../../data/dropTables.json', import.meta.url), 'utf8'),
) as MetaDropOddsView;

const copy = (over: Partial<ArsenalItem> & Pick<ArsenalItem, 'itemId' | 'defId'>): ArsenalItem => ({
  kind: 'module',
  form: 'blueprint',
  soulbound: false,
  origin: 'drop',
  acquiredAt: Date.UTC(2026, 9, 9),
  ...over,
});
const dropA = copy({ itemId: 'drop-a', defId: 'targeting_array' });
const dropB = copy({
  itemId: 'drop-b',
  defId: 'targeting_array',
  acquiredAt: Date.UTC(2026, 9, 16),
});
const crafted = copy({ itemId: 'craft-1', defId: 'shield_booster', origin: 'craft' });
const owned = (): ArsenalItem[] => [...starterPreview(), dropA, dropB, crafted];

function view(over: Partial<MetaEconomyView> = {}): MetaEconomyView {
  return {
    catalogVersion: 'meta-v0.1',
    materials: [
      { id: 'ferroalloys', nameKey: 'meta.material.ferroalloys', tradable: 17, soulbound: 5 },
      {
        id: 'control_circuits',
        nameKey: 'meta.material.control_circuits',
        tradable: 13,
        soulbound: 0,
      },
    ],
    recipes: [
      {
        id: 'tractor',
        defId: 'tractor_beam',
        ingredients: [
          { materialId: 'ferroalloys', required: 15, tradable: 17, soulbound: 5 },
          { materialId: 'control_circuits', required: 20, tradable: 13, soulbound: 0 },
        ],
        canCraft: false,
        requiresSoulbound: false,
        salvage: [{ materialId: 'ferroalloys', quantity: 3 }],
      },
      {
        id: 'siege',
        defId: 'siege_platform',
        ingredients: [{ materialId: 'ferroalloys', required: 20, tradable: 17, soulbound: 5 }],
        canCraft: true,
        requiresSoulbound: true,
        salvage: [{ materialId: 'ferroalloys', quantity: 6 }],
      },
      {
        id: 'targeting',
        defId: 'targeting_array',
        ingredients: [{ materialId: 'control_circuits', required: 25, tradable: 13, soulbound: 0 }],
        canCraft: false,
        requiresSoulbound: false,
        salvage: [{ materialId: 'control_circuits', quantity: 6 }],
      },
    ],
    supplyGoal: 'tractor',
    items: owned(),
    salvageableItemIds: ['drop-a', 'drop-b'],
    cosmetics: [],
    seasons: [
      {
        id: 'frontier',
        nameKey: 'meta.season.frontier_fleet',
        startsAt: 0,
        endsAt: 1,
        levels: 50,
        xpPerLevel: 200,
        xp: 0,
        level: 7,
        premium: false,
        active: true,
        started: true,
        archived: false,
        contracts: [],
        milestones: [
          {
            level: 10,
            free: 'meta.reward.blueprint_choice',
            premium: 'meta.reward.ship_skin',
            freeClaimed: false,
            premiumClaimed: false,
            choices: ['mine_layer', 'targeting_array', 'shield_booster'],
          },
        ],
      },
    ],
    drops,
    ...over,
  };
}

function state(over: Partial<ArsenalState> = {}): ArsenalState {
  return {
    items: owned(),
    view: view(),
    guest: false,
    canSignIn: true,
    busy: false,
    tab: 'modules',
    module: 'tractor_beam',
    hull: 'cruiser',
    confirm: null,
    status: null,
    notice: null,
    wide: true,
    ...over,
  };
}

/** One tile's markup by its data attribute. */
const tile = (html: string, attr: string): string =>
  html.match(new RegExp(`<button[^>]*class="ar-tile[^>]*${attr}[^>]*>.*?</button>`, 's'))?.[0] ?? '';

describe('арсенал — имена и источники', () => {
  it('корпус читается как юнит, модуль — по своему каталогу', () => {
    expect(arsenalItemName({ ...dropA, kind: 'hull', defId: 'cruiser' })).toBe('Крейсер');
    expect(arsenalItemName({ ...dropA, defId: 'cargo_bay' })).toBe('Грузовой отсек');
  });

  it('незнакомый defId не роняет имя — уходит как есть', () => {
    expect(arsenalItemName({ ...dropA, defId: 'laser' })).toBe('laser');
  });

  it('у всех источников есть подпись для верфи — ключ наружу не течёт', () => {
    for (const o of [
      'starter',
      'drop',
      'craft',
      'auction',
      'lootbox',
      'rent',
      'commerce',
      'ad',
      'season',
    ] as const) {
      expect(originLabel(o), o).not.toContain('arsenal.origin');
    }
  });
});

describe('арсенал — список', () => {
  const cards = (): MetaEconomyView['materials'] => [
    { id: 'card_speed_1h', nameKey: 'meta.card.speed_1h', tradable: 3, soulbound: 2, card: { kind: 'speedup', hours: 1 } },
    { id: 'card_speed_15m', nameKey: 'meta.card.speed_15m', tradable: 0, soulbound: 0, card: { kind: 'speedup', hours: 0.25 } },
    { id: 'card_resources_4h', nameKey: 'meta.card.resources_4h', tradable: 0, soulbound: 3, card: { kind: 'resources', hours: 4 } },
  ];
  const withCards = () => view({ materials: [...view().materials, ...cards()] });

  it('каждому материалу каталога соответствует свой рисунок на полке и в подробностях', () => {
    const catalog = JSON.parse(readFileSync(new URL('../../data/metaEconomy.json', import.meta.url), 'utf8')) as {
      materials: Record<string, { card?: unknown; nameKey: string }>;
    };
    const materials = Object.entries(catalog.materials).filter(([, m]) => !m.card)
      .map(([id, m]) => ({ id, nameKey: m.nameKey, tradable: 20, soulbound: 2 }));
    const stockView = view({ materials: [...materials, ...cards()] });
    const grid = arsenalHtml(state({ view: stockView, category: 'all' }));
    const art = new Set<string>();
    for (const { id } of materials) {
      const item = tile(grid, `data-ar-stock="${id}"`);
      const sprite = item.match(/<span [^>]*art-material[^>]*>/)?.[0];
      expect(sprite, id).toBeTruthy();
      expect(arsenalDetailHtml(state({ view: stockView, tab: 'stock', stock: id }))).toContain(sprite!);
      art.add(sprite!);
    }
    expect(art.size).toBe(materials.length);
    const unknown = { id: 'future', nameKey: 'New material', tradable: 1, soulbound: 0 };
    const fallback = state({ category: 'materials', view: view({ materials: [unknown] }), tab: 'stock', stock: unknown.id });
    expect(tile(arsenalHtml(fallback), 'data-ar-stock="future"')).toContain('<svg');
    expect(arsenalDetailHtml(fallback)).not.toContain('art-material');
    expect(tile(grid, 'data-ar-stock="card_speed_1h"')).not.toContain('art-material');
  });

  it('шапка как у аукциона: поиск, подсказка и ряд разделов со счётом коллекции', () => {
    const html = arsenalHtml(state({ view: withCards() }));
    expect(html).toContain('<h2><small>Коллекция аккаунта</small>Арсенал</h2>');
    expect(html).toContain('data-ar-search value="" placeholder="Модуль, корабль, герой или карточка"');
    expect(html).toContain('Цифра в углу: сколько у вас.');
    const dock = html.slice(html.indexOf('<nav class="ar-cats"'));
    expect(dock.match(/data-ar-cat="([a-z]+)"/g)).toEqual(
      ['all', 'cards', 'weapon', 'defense', 'utility', 'hulls', 'heroes', 'materials', 'skills'].map((c) => `data-ar-cat="${c}"`),
    );
    expect(dock).toContain('data-ar-cat="all" aria-pressed="true"');
    expect(dock).toContain('Карточки<small>8</small>');
    expect(dock).toMatch(/Оружие<small>\d+ из \d+<\/small>/);
    expect(dock).toContain('Флагманы<small>1 из 4</small>');
  });

  it('в шапке — фиолетовая плашка Варрантов с дверью в аукцион, как на главном экране', () => {
    const html = arsenalHtml(state({ warrants: 1250 }));
    expect(html).toMatch(
      /<\/h2><span class="ar-wallet"><button type="button" class="tw-cur tw-warrants" data-ar-auction [^>]*>/,
    );
    expect(html).toContain(
      'alt="">1.3k<span class="hw-go" aria-hidden="true">Аукцион</span>',
    );
    // Плашка в общей шапке: видна и в разделе героев.
    expect(arsenalHtml(state({ category: 'heroes', tab: 'heroes' }))).toContain('data-ar-auction');
  });

  it('«Все» идёт по ряду разделов: карточки, модули по отсекам, корабли, герои, материалы', () => {
    const html = arsenalHtml(state({ view: withCards(), wide: false }));
    const at = (attr: string): number => html.indexOf(attr);
    const order = [
      at('data-ar-stock="card_speed_1h"'),
      at('data-ar-module="targeting_array"'),
      at('data-ar-module="shield_booster"'),
      at('data-ar-module="cargo_bay"'),
      at('data-ar-hull="hero"'),
      at('data-ar-hero="commander"'),
      at('data-ar-stock="ferroalloys"'),
    ];
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('недостающий модуль — пунктиром с тем, как его получить; цель помечена', () => {
    const html = arsenalHtml(state());
    const goal = tile(html, 'data-ar-module="tractor_beam"');
    expect(goal).toContain('class="ar-tile ar-mc r-unique miss goal"');
    expect(goal).toContain('<span class="ar-tag goal">Цель</span>');
    expect(goal).toContain('Материалы 28/35');
    expect(goal).not.toContain('class="ar-n"');
    expect(tile(html, 'data-ar-module="siege_platform"')).toContain('Хватает материалов');
    expect(arsenalDetailHtml(state({ module: 'targeting_array' }))).toContain('+2 атака');
  });

  it('копии сведены в одну плитку, их число — в углу, как у аукциона', () => {
    const html = arsenalHtml(state());
    expect(html.match(/data-ar-module="targeting_array"/g)).toHaveLength(1);
    const owned = tile(html, 'data-ar-module="targeting_array"');
    expect(owned).toContain('<b class="ar-n">2</b>');
    expect(owned).toContain('r-unique');
    expect(owned).not.toContain('>Уникальный<');
  });

  it('цель мастерской: материалы, прогресс и сборка, погашенная без материалов', () => {
    const html = arsenalHtml(state());
    expect(html).toContain('Цель мастерской');
    expect(html.match(/ar-mat (?:short|done)[^>]*><span [^>]*art-material/g)).toHaveLength(2);
    expect(html).toContain('Микросхемы управления <b>13/20</b>');
    expect(html).toContain('data-ar-craft="tractor" disabled');
    const none = arsenalHtml(state({ view: view({ supplyGoal: null }) }));
    expect(none).toContain('Цель мастерской не выбрана');
    expect(none).toContain('data-ar-pick');
  });

  it('гостю — стартовый набор и вход вместо пустого экрана', () => {
    const html = arsenalHtml(state({ guest: true, view: null, items: starterPreview() }));
    expect(html).toContain('Арсенал хранится в аккаунте');
    expect(html).toContain('data-ar-sign-in');
    expect(html).toContain('После входа');
    expect(html).not.toContain('data-ar-craft');
    expect(arsenalHtml(state({ guest: true, view: null, canSignIn: false }))).not.toContain(
      'data-ar-sign-in',
    );
    expect(arsenalHtml(state({ guest: true, view: null, category: 'cards' }))).toContain(
      'Карточки и материалы видны после входа.',
    );
  });

  it('в кораблях только флагманы героев, включая ещё не собранные', () => {
    const html = arsenalHtml(state({ category: 'hulls', tab: 'hulls', wide: false, view: view({ hullShards: { hero_assault: 35 } }) }));
    expect(html.match(/data-ar-hull="/g)).toHaveLength(4);
    for (const id of ['hero', 'hero_assault', 'hero_bastion', 'hero_raider'])
      expect(html).toContain(`data-ar-hull="${id}"`);
    expect(html).toContain('ship-art');
    const assault = tile(html, 'data-ar-hull="hero_assault"');
    expect(assault).toContain('ar-sc-badge');
    expect(assault).toContain('data-access="locked"');
    expect(assault).toContain('35/100');
    expect(assault).toContain('width:35%');
    expect(html).not.toContain('data-ar-hull="cruiser"');
    expect(html).not.toContain('data-ar-module');
  });

  it('передаёт редкость цветом рамки и экранному диктору без видимой подписи', () => {
    const grid = arsenalHtml(state({ wide: false }));
    for (const [attr, id, label, detail] of [
      ['hero', 'commander', 'Главный', { tab: 'heroes', hero: 'commander' }],
      ['hero', 'ravager', 'Легендарный', { tab: 'heroes', hero: 'ravager' }],
      ['hero', 'vanguard', 'Редкий', { tab: 'heroes', hero: 'vanguard' }],
      ['scientist', 'overseer', 'Простой', { tab: 'scientists', scientist: 'overseer' }],
      ['scientist', 'polymath', 'Легендарный', { tab: 'scientists', scientist: 'polymath' }],
      ['hull', 'hero', 'Простой', { tab: 'hulls', hull: 'hero' }],
      ['hull', 'hero_bastion', 'Мифический', { tab: 'hulls', hull: 'hero_bastion' }],
      ['hull', 'hero_raider', 'Легендарный', { tab: 'hulls', hull: 'hero_raider' }],
    ] as const) {
      const card = tile(grid, `data-ar-${attr}="${id}"`);
      for (const html of [card, arsenalDetailHtml(state({ ...detail, heroProgress: { [id]: { stars: 1 } } }))]) {
        expect(html).toContain('--rar:');
        expect(html).toContain(`aria-label="${label}"`);
        expect(html).not.toContain(`>${label}<`);
      }
    }
  });

  it('берёт мундир и награды из профиля только для Командира', () => {
    const commander = { ...defaultAppearance(), portrait: 10 };
    commander.slots[9] = 'first';
    const grid = arsenalHtml(state({ wide: false, commander }));
    const detail = arsenalDetailHtml(state({ tab: 'heroes', hero: 'commander', commander }));
    for (const html of [tile(grid, 'data-ar-hero="commander"'), detail]) {
      expect(html).toContain(PORTRAITS[9]);
      expect(html.match(/class="ps-pin"/g)).toHaveLength(1);
    }
    expect(detail).toContain('data-ar-medals');
    expect(tile(grid, 'data-ar-hero="ravager"')).not.toContain('ps-stage');
    expect(arsenalDetailHtml(state({ tab: 'heroes', hero: 'ravager', commander }))).not.toContain('data-ar-medals');
    expect(arsenalDetailHtml(state({ tab: 'heroes', hero: 'commander' }))).toContain('hero-portrait');
  });

  it('различает звёзды героя и ранги навыков, в том числе нулевой и максимальный', () => {
    const heroProgress = { commander: { stars: 2, skillRanks: { scan: 4 }, pursuitRank: 2 }, ravager: { stars: 0 } };
    const grid = arsenalHtml(state({ wide: false, heroProgress }));
    expect(tile(grid, 'data-ar-hero="commander"')).toContain('★★☆☆');
    expect(tile(grid, 'data-ar-hero="ravager"')).toContain('☆☆☆');
    const skill = (id: string) => tile(grid, `data-ar-skill-info="${id}"`);
    expect(skill('pursuit')).toContain('Легендарный');
    expect(skill('pursuit')).toContain('Ранг II');
    expect(skill('pursuit').match(/class="earned"/g)).toHaveLength(2);
    expect(skill('scan')).toContain('Уникальный');
    expect(skill('scan')).toContain('Макс.');
    expect(skill('rally_beacon')).toContain('Простой');
    expect(skill('rally_beacon')).toContain('0/4');
    expect(arsenalHtml(state({ wide: false }))).not.toContain('ar-progress');
    expect(arsenalHtml(state({ category: 'skills', heroProgress }))).toContain('Каждый дубль автоматически');
  });

  it('карточки — своей вкладкой и во «Все»: картой со сроком, число в углу, нулевые скрыты', () => {
    const html = arsenalHtml(state({ view: withCards(), category: 'cards', wide: false }));
    expect(html).not.toContain('data-ar-module');
    expect(html).toContain('Цифра в углу: сколько у вас. Карточку применяют в партии');
    const speed = tile(html, 'data-ar-stock="card_speed_1h"');
    expect(speed).toContain('class="ar-face speedup"');
    expect(speed).toContain('<b>1 ч</b>');
    expect(speed).toContain('<b class="ar-n">5</b>');
    expect(html).not.toContain('data-ar-stock="card_speed_15m"');
    expect(arsenalHtml(state({ view: withCards(), category: 'all' }))).not.toContain('data-ar-stock="card_speed_15m"');
    expect(tile(html, 'data-ar-stock="card_resources_4h"')).toContain('data-rarity="unique"');
    expect(arsenalHtml(state({ view: withCards() }))).toContain('data-ar-stock="card_speed_1h"');
  });

  it('подробности карточки и материала: что даёт, сколько и каких, во что идёт, продажа', () => {
    const card = arsenalDetailHtml(state({ view: withCards(), tab: 'stock', stock: 'card_speed_1h' }));
    expect(card).toContain('Ускорение 1 ч');
    expect(card).toContain('Карточка ускорения');
    expect(card).toContain('−1 ч у стройки или исследования');
    expect(card).toContain('У вас 5');
    expect(card).toContain('<span>Торгуемые</span><b>3</b>');
    expect(card).toContain('<span>Личные</span><b>2</b>');
    expect(card).toContain('data-ar-auction');
    const personal = arsenalDetailHtml(state({ view: withCards(), tab: 'stock', stock: 'card_resources_4h' }));
    expect(personal).toContain('Выработка за 4 ч, ресурс на выбор');
    expect(personal).not.toContain('data-ar-auction'); // личные не продаются
    const mat = arsenalDetailHtml(state({ tab: 'stock', stock: 'ferroalloys' }));
    expect(mat).toContain('Идёт в сборку');
    expect(mat).toContain('data-ar-module="tractor_beam"');
  });

  it('поиск сужает раздел; пусто — так и сказано', () => {
    const html = arsenalHtml(state({ query: 'ЩИТ', wide: false }));
    expect(html).toContain('data-ar-module="shield_booster"');
    expect(html).not.toContain('data-ar-hull');
    expect(html).not.toContain('data-ar-module="targeting_array"');
    expect(html).toContain('value="ЩИТ"');
    expect(arsenalHtml(state({ query: 'щит', category: 'weapon', wide: false }))).toContain('Ничего не найдено.');
  });

  it('на ПК подробности стоят рядом со списком, на телефоне — нет', () => {
    expect(arsenalHtml(state())).toContain('<aside class="ar-detail">');
    expect(arsenalHtml(state({ wide: false }))).not.toContain('ar-detail');
  });

  it('строки сервера экранируются (CWE-79)', () => {
    const evil = view();
    evil.materials[0]!.nameKey = '<img src=x onerror=alert(1)>';
    evil.recipes[0]!.ingredients[0]!.materialId = 'ferroalloys';
    const html = arsenalHtml(state({ view: evil })) + arsenalDetailHtml(state({ view: evil }));
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');
  });
});

describe('арсенал — подробности модуля', () => {
  it('недостающий: мастерская, награда с шансами, сезон, аукцион и корабли', () => {
    const html = arsenalDetailHtml(state({ module: 'targeting_array', items: starterPreview() }));
    expect(html).toContain('Нет в арсенале');
    expect(html).toContain('Мастерская');
    expect(html).toContain('Не хватает: Микросхемы управления 12.');
    expect(html).toContain(
      'Шанс награды: 60% за 1-е место, 35% за 2–3-е, 20% за остальные. После 3 партий подряд без награды следующая даёт её наверняка.',
    );
    expect(html).toContain('Уровень 10 даёт модуль на выбор из 3. Ваш уровень: 7 из 50.');
    expect(html).toContain('data-ar-auction');
    expect(html).toContain('data-ar-codex="u:cruiser"');
    expect(html).not.toContain('Флагман');
    expect(html).toContain('data-ar-codex="md:targeting_array"');
  });

  it('подсказка про ракетную мину относится только к старым партиям', () => {
    const html = arsenalDetailHtml(state({ module: 'rocket_mine_layer' }));
    expect(html).toContain('Только для флагманов в ранее начатых партиях.');
    expect(html).not.toContain('data-ar-hull=');
  });

  it('копии: продать и разобрать, без того, откуда и когда получены; лишние — по правилу верфи', () => {
    const html = arsenalDetailHtml(state({ module: 'targeting_array' }));
    expect(html).toContain('2 копии');
    // Владелец 2026-11-04: «когда собран и как получен» игроку не нужны.
    expect(html).not.toContain('Награда за партию');
    expect(html).not.toContain('16 окт.');
    expect(html).not.toContain('9 окт.');
    expect(html).toContain('data-ar-sell="drop-a"');
    expect(html).toContain('data-ar-salvage="drop-b"');
    expect(html).toContain('Верфи хватает одной копии.');
  });

  it('аукцион спрятан: у копии нет «Продать» и «Можно продать», нет двери в аукцион', () => {
    gate.open = false;
    try {
      const html = arsenalDetailHtml(state({ module: 'targeting_array' }));
      expect(html).not.toContain('data-ar-sell');
      expect(html).not.toContain('data-ar-auction');
      expect(html).not.toContain('Можно продать');
      expect(html).toContain('data-ar-salvage="drop-b"');
      expect(arsenalHtml(state({ warrants: 1250 }))).not.toContain('data-ar-auction');
    } finally {
      gate.open = true;
    }
  });

  it('у копии видны заточка и прочность: продаётся и разбирается именно эта', () => {
    const graded = copy({
      itemId: 'inst-1',
      defId: 'targeting_array',
      form: 'instance',
      grade: 2,
      durability: 3,
    });
    const html = arsenalDetailHtml(state({ module: 'targeting_array', items: [dropA, graded] }));
    expect(html).toContain('<b>заточка +2, прочность 3</b>');
    expect(html).toContain('data-ar-sell="inst-1"');
  });

  it('одна копия предупреждает, что продажа уберёт модуль с верфи', () => {
    const html = arsenalDetailHtml(
      state({
        module: 'targeting_array',
        items: [dropA],
        view: view({ salvageableItemIds: ['drop-a'] }),
      }),
    );
    expect(html).toContain('Копия одна.');
  });

  it('стартовый модуль не продаётся и не разбирается', () => {
    const html = arsenalDetailHtml(state({ module: 'cargo_bay' }));
    expect(html).toContain('Стартовый набор: модуль открыт навсегда');
    expect(html).not.toContain('data-ar-sell');
    expect(html).not.toContain('data-ar-salvage');
  });

  it('гостю — без действий, только где модуль встаёт', () => {
    const html = arsenalDetailHtml(
      state({ guest: true, view: null, module: 'targeting_array', items: starterPreview() }),
    );
    expect(html).toContain('Способы получить модуль видны после входа.');
    expect(html).not.toContain('data-ar-craft');
    expect(html).toContain('data-ar-codex="u:cruiser"');
  });

  it('подтверждение сборки из личных материалов и разбора последней копии', () => {
    const craft = arsenalDetailHtml(
      state({ module: 'siege_platform', confirm: { kind: 'craft', recipeId: 'siege' } }),
    );
    expect(craft).toContain('Собрать «Осадная платформа»? Уйдут: Ферросплавы 20.');
    expect(craft).toContain('модуль станет личным');
    expect(craft).toContain('Эти материалы нужны и цели «Тяговый луч».');
    expect(craft).toContain('data-ar-craft-do="siege"');
    const salvage = arsenalDetailHtml(
      state({
        module: 'targeting_array',
        items: [dropA],
        confirm: { kind: 'salvage', itemId: 'drop-a' },
      }),
    );
    expect(salvage).toContain(
      'Разобрать копию «Система наведения»? Получите: Микросхемы управления 6.',
    );
    expect(salvage).toContain('Копия последняя.');
  });
});

describe('арсенал — коллекция флагманов', () => {
  it('открывает характеристики флагмана и показывает прогресс сборки', () => {
    const html = arsenalDetailHtml(state({ tab: 'hulls', hull: 'hero_raider', view: view({ hullShards: { hero_raider: 280 } }) }));
    expect(html).toContain('Атака / Оборона');
    expect(html).toContain('Осколки: 280 из 300');
    expect(html).toContain('data-ar-codex="u:hero_raider"');
    expect(html).not.toContain('Отсеки');
    expect(html).not.toContain('data-ar-module');
    expect(html).not.toContain('data-ar-store');
  });

  it('учитывает стартовый корпус, собранный чертёж и осколки, достигшие порога', () => {
    const s = state({ tab: 'hulls', category: 'hulls', wide: false,
      items: [...owned(), copy({ itemId: 'bastion', defId: 'hero_bastion', kind: 'hull' })],
      view: view({ hullShards: { hero_assault: 100 } }),
    });
    const grid = arsenalHtml(s);
    for (const id of ['hero', 'hero_bastion', 'hero_assault']) {
      const ownedHull = tile(grid, `data-ar-hull="${id}"`);
      expect(ownedHull).toContain('data-access="owned"');
      expect(ownedHull).toContain('✓');
      expect(ownedHull).toContain('width:100%');
    }
    expect(tile(grid, 'data-ar-hull="hero_raider"')).toContain('0/300');
    expect(grid).toContain(t('arsenal.count', { n: 3, m: 4 }));
  });

  it('обычные корабли из стартового набора и таблицы наград не появляются в коллекции', () => {
    const s = state({ tab: 'hulls', hull: 'cruiser', view: view({ drops: {
      ...drops, pool: [...drops.pool, { kind: 'hull', defId: 'pirate_cruiser', weight: 10 }],
    } }) });
    expect(arsenalDetailHtml(s)).toBe('');
    expect(arsenalHtml(s)).not.toContain('data-ar-hull="pirate_cruiser"');
    expect(arsenalHtml(s)).not.toContain('data-ar-hull="cruiser"');
  });
});

// --- wiring ---------------------------------------------------------------------------

type Fake = HTMLElement & {
  fire: (dataset: Record<string, string>, disabled?: boolean) => void;
  /** Type into the search line: an `input` event from the field that carries `data-ar-search`. */
  type: (value: string) => void;
};

/** Node has no DOM: the tab paints innerHTML and delegates clicks, so a stand-in with those
 *  two is the whole contract. `fire` clicks a button carrying the given data attributes. */
function fakeEl(): Fake {
  let handler: ((ev: unknown) => void) | null = null;
  let input: ((ev: unknown) => void) | null = null;
  const classes = new Set<string>();
  const el = {
    innerHTML: '',
    classList: {
      toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)),
      contains: (c: string) => classes.has(c),
    },
    addEventListener: (type: string, h: (ev: unknown) => void) => {
      if (type === 'input') input = h;
      else handler = h;
    },
    fire: (dataset: Record<string, string>, disabled = false) =>
      handler?.({ target: { closest: () => ({ dataset, disabled }) } }),
    type: (value: string) => input?.({ target: { dataset: { arSearch: '' }, value } }),
  };
  return el as unknown as Fake;
}

const response = (value: unknown) => ({ ok: true, json: async () => value });

type FakeHost = Omit<ArsenalHost, 'root' | 'sheet'> & { root(): Fake; sheet(): Fake };

function hostOf(over: Partial<ArsenalHost> = {}): FakeHost {
  const root = fakeEl();
  const sheet = fakeEl();
  let id = 0;
  return {
    root: () => root,
    sheet: () => sheet,
    narrow: () => false,
    readCache: () => [],
    writeCache: () => {},
    openCodex: () => {},
    authorizedBase: async () => ({ base: 'https://srv', token: 'tok' }),
    canSignIn: () => true,
    signIn: () => {},
    openAuction: () => {},
    sell: () => {},
    openSeason: () => {},
    openStore: () => {},
    requestId: () => `intent-${++id}`,
    ...over,
  } as FakeHost;
}

/** The server: the economy view, the store, and a craft endpoint the test can script. */
function server(
  craft?: (body: Record<string, unknown>) => unknown,
  over: Partial<MetaEconomyView> = {},
) {
  const posts: Array<{ path: string; body: Record<string, unknown> }> = [];
  const fetcher = vi.fn(async (url: string, init?: { body?: string }) => {
    const path = url.replace('https://srv', '');
    if (init?.body) {
      const body = JSON.parse(init.body) as Record<string, unknown>;
      posts.push({ path, body });
      const out = craft?.(body);
      if (out instanceof Error) throw out;
      return response(out ?? { ok: true, receipt: { id: 'r' } });
    }
    if (path.startsWith('/arsenal/hero-')) return response({});
    return response(path === '/commerce/offers' ? { offers: [] } : view(over));
  });
  vi.stubGlobal('fetch', fetcher);
  return { posts, fetcher };
}

describe('арсенал — вкладка', () => {
  it('гость: в сеть не ходит, видит стартовый набор и вход', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const signIn = vi.fn();
    const host = hostOf({ authorizedBase: async () => null, signIn });
    await initArsenal(host).refresh();
    expect(fetcher).not.toHaveBeenCalled();
    expect(host.root().innerHTML).toContain('Арсенал хранится в аккаунте');
    host.root().fire({ arSignIn: '' });
    expect(signIn).toHaveBeenCalledOnce();
  });

  it('разделы и поиск: подробности идут за разделом, поиск сужает раздел, а не сбрасывает', async () => {
    server(undefined, {
      materials: [
        ...view().materials,
        { id: 'card_speed_1h', nameKey: 'meta.card.speed_1h', tradable: 1, soulbound: 0, card: { kind: 'speedup', hours: 1 } },
      ],
    });
    const host = hostOf();
    await initArsenal(host).refresh();
    host.root().fire({ arCat: 'cards' });
    let html = host.root().innerHTML;
    expect(html).toContain('data-ar-cat="cards" aria-pressed="true"');
    expect(html).not.toContain('class="ar-tile ar-mc');
    expect(html).toContain('<aside class="ar-detail"><div class="ar-dt"><div class="ar-dt-head"><span class="ar-dt-card">');
    host.root().fire({ arCat: 'weapon' });
    host.root().type('луч');
    html = host.root().innerHTML;
    expect(html).toContain('data-ar-cat="weapon" aria-pressed="true"');
    expect(html).toContain('value="луч"');
    expect(html.match(/class="ar-tile /g)).toHaveLength(1);
    expect(html).toContain('data-ar-module="tractor_beam" aria-pressed="true"');
    // Модуль из подробностей материала лежит вне раздела: «Все», и открыт именно он.
    host.root().fire({ arCat: 'materials' });
    host.root().fire({ arModule: 'siege_platform' });
    html = host.root().innerHTML;
    expect(html).toContain('data-ar-cat="all" aria-pressed="true"');
    expect(html).toContain('value=""');
    expect(html).toContain('data-ar-module="siege_platform" aria-pressed="true"');
  });

  it('плашка Варрантов в шапке открывает аукцион; ответ аукциона перерисует только новое число', async () => {
    server();
    let war = 40;
    const openAuction = vi.fn();
    const host = hostOf({ openAuction, warrants: () => war });
    const arsenal = initArsenal(host);
    await arsenal.refresh();
    expect(host.root().innerHTML).toContain('>40<span class="hw-go"');
    host.root().fire({ arAuction: '' });
    expect(openAuction).toHaveBeenCalledOnce();
    host.root().innerHTML = 'untouched';
    arsenal.repaint();
    expect(host.root().innerHTML).toBe('untouched');
    war = 75;
    arsenal.repaint();
    expect(host.root().innerHTML).toContain('>75<span class="hw-go"');
  });

  it('гость не видит кэш прошлой сессии — только стартовый набор', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const host = hostOf({ authorizedBase: async () => null, readCache: () => [dropA] });
    await initArsenal(host).refresh();
    expect(host.root().innerHTML).toContain('Арсенал хранится в аккаунте');
    expect(host.root().innerHTML).toContain('miss" data-ar-module="targeting_array"');
  });

  it('кэш гостя не уходит и в другие экраны (верфь, аукцион)', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const arsenal = initArsenal(
      hostOf({ authorizedBase: async () => null, readCache: () => [dropA] }),
    );
    await arsenal.refresh();
    expect(arsenal.items()).toEqual([]);
  });

  it('смена командира: коллекция и вид прошлого аккаунта не уходят дальше', async () => {
    server();
    const host = hostOf();
    const arsenal = initArsenal(host);
    await arsenal.refresh();
    expect(arsenal.items()).toHaveLength(owned().length);
    arsenal.forget();
    expect(arsenal.items()).toEqual([]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('offline'))),
    );
    const loading = arsenal.refresh();
    const painted = host.root().innerHTML;
    await loading;
    expect(painted).not.toContain('Цель мастерской');
    expect(host.root().innerHTML).not.toContain('Цель мастерской');
  });

  it('кэш красится до сети, ответ сервера заменяет коллекцию и пишет кэш', async () => {
    server();
    const written: ArsenalItem[][] = [];
    const painted: string[] = [];
    const confirmed = vi.fn();
    const host = hostOf({ readCache: () => [dropA], writeCache: (i) => written.push([...i]), confirmed });
    const arsenal = initArsenal(host);
    const loading = arsenal.refresh();
    painted.push(host.root().innerHTML);
    expect(confirmed).not.toHaveBeenCalled();
    await loading;
    expect(confirmed).toHaveBeenCalledExactlyOnceWith(owned());
    expect(painted[0]).toContain('data-ar-module="targeting_array"');
    expect(arsenal.items()).toHaveLength(owned().length);
    expect(written).toHaveLength(1);
    expect(host.root().innerHTML).toContain('Цель мастерской');
  });

  it('сбой сервера оставляет кэш и говорит об этом', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('offline'))),
    );
    const written: unknown[] = [];
    const confirmed = vi.fn();
    const host = hostOf({ readCache: () => [dropA], writeCache: (i) => written.push(i), confirmed });
    const arsenal = initArsenal(host);
    await arsenal.refresh();
    expect(arsenal.items()).toEqual([dropA]);
    expect(written).toEqual([]);
    expect(confirmed).not.toHaveBeenCalled();
    expect(host.root().innerHTML).toContain('Сервер не ответил');
    expect(host.root().innerHTML).toContain('data-ar-refresh');
  });

  it('сборка: сначала подтверждение, потом команда с согласием на личные материалы', async () => {
    const { posts } = server();
    const host = hostOf();
    await initArsenal(host).refresh();
    host.root().fire({ arCraft: 'siege' });
    expect(posts).toEqual([]);
    expect(host.root().innerHTML).toContain('data-ar-craft-do="siege"');
    host.root().fire({ arCraftDo: 'siege' });
    await vi.waitFor(() => expect(host.root().innerHTML).toContain('Модуль собран.'));
    expect(posts).toEqual([
      {
        path: '/meta-economy/craft',
        body: { recipeId: 'siege', allowSoulbound: true, requestId: 'intent-1' },
      },
    ]);
  });

  it('сборка без подтверждения не уходит, а та, которой не хватает материалов, — тем более', async () => {
    const { posts } = server();
    const host = hostOf();
    await initArsenal(host).refresh();
    host.root().fire({ arCraftDo: 'siege' });
    host.root().fire({ arCraft: 'tractor' });
    host.root().fire({ arCraftDo: 'tractor' });
    expect(posts).toEqual([]);
  });

  it('неясный исход повторяется с тем же id, двойное нажатие не уходит', async () => {
    let calls = 0;
    const { posts } = server(() =>
      ++calls === 1 ? new Error('disconnected after commit') : undefined,
    );
    const host = hostOf();
    await initArsenal(host).refresh();
    host.root().fire({ arCraft: 'siege' });
    host.root().fire({ arCraftDo: 'siege' });
    host.root().fire({ arCraftDo: 'siege' });
    await vi.waitFor(() => expect(host.root().innerHTML).toContain('Действие не выполнено'));
    expect(posts).toHaveLength(1);
    host.root().fire({ arCraft: 'siege' });
    host.root().fire({ arCraftDo: 'siege' });
    await vi.waitFor(() => expect(posts).toHaveLength(2));
    expect(posts.map((p) => p.body.requestId)).toEqual(['intent-1', 'intent-1']);
  });

  it('команда прежнего аккаунта не уходит после смены сессии', async () => {
    const { posts } = server();
    let token = 'one';
    const host = hostOf({ authorizedBase: async () => ({ base: 'https://srv', token }) });
    await initArsenal(host).refresh();
    host.root().fire({ arCraft: 'siege' });
    token = 'two';
    host.root().fire({ arCraftDo: 'siege' });
    await vi.waitFor(() => expect(host.root().innerHTML).toContain('Арсенал хранится в аккаунте'));
    expect(posts).toEqual([]);
  });

  it('разбор и цель уходят командами мастерской', async () => {
    const { posts } = server();
    const host = hostOf();
    await initArsenal(host).refresh();
    host.root().fire({ arModule: 'targeting_array' });
    host.root().fire({ arSalvage: 'drop-a' });
    expect(host.root().innerHTML).toContain('data-ar-salvage-do="drop-a"');
    host.root().fire({ arSalvageDo: 'drop-a' });
    await vi.waitFor(() => expect(host.root().innerHTML).toContain('Материалы добавлены.'));
    host.root().fire({ arGoal: 'siege' });
    await vi.waitFor(() => expect(posts).toHaveLength(2));
    expect(posts.map((p) => [p.path, p.body.itemId ?? p.body.recipeId])).toEqual([
      ['/meta-economy/salvage', 'drop-a'],
      ['/meta-economy/supply-goal', 'siege'],
    ]);
  });

  it('продажа ведёт в аукцион с этой копией, стартовую продать нельзя', async () => {
    server();
    const sell = vi.fn();
    const host = hostOf({ sell });
    await initArsenal(host).refresh();
    host.root().fire({ arSell: 'starter:module:cargo_bay' });
    host.root().fire({ arSell: 'drop-b' });
    expect(sell.mock.calls).toEqual([['drop-b']]);
  });

  it('показывает в совете реальные осколки и открывает сведения даже о закрытом учёном', async () => {
    const { fetcher } = server();
    const serve = fetcher.getMockImplementation()!;
    const stock = { shards: { overseer: 100, polymath: 399 }, thresholds: { overseer: 100, polymath: 400 } };
    fetcher.mockImplementation(async (url, init) => url.endsWith('/arsenal/scientists')
      ? response(stock) : serve(url, init));
    const host = hostOf({ narrow: () => true });
    const arsenal = initArsenal(host);
    await arsenal.refresh();
    host.root().fire({ arCat: 'heroes' });
    await vi.waitFor(() => expect(host.root().innerHTML).toContain('399/400'));
    const html = host.root().innerHTML;
    expect(html.indexOf('data-ar-scientist="overseer"')).toBeLessThan(html.indexOf('data-ar-scientist="polymath"'));
    expect(tile(html, 'data-ar-scientist="overseer"')).toContain('Открыт');
    expect(tile(html, 'data-ar-scientist="polymath"')).toContain('399/400');
    host.root().fire({ arScientist: 'polymath' });
    expect(host.sheet().innerHTML).toContain('399/400');
    expect(host.sheet().innerHTML).toContain('Закрыт');
    stock.shards.polymath = 400;
    await arsenal.refresh();
    await vi.waitFor(() => expect(host.sheet().innerHTML).toContain('Открыт'));
    expect(host.sheet().innerHTML).not.toContain('399/400');
  });

  it('в разделе героев учёный открывает своё досье на телефоне', async () => {
    server();
    const host = hostOf({ narrow: () => true });
    const arsenal = initArsenal(host);
    await arsenal.refresh();
    host.root().fire({ arCat: 'heroes' });
    expect(host.root().innerHTML).toContain('data-ar-scientist="viceroy"');
    host.root().fire({ arScientist: 'viceroy' });
    const detail = host.sheet().innerHTML;
    expect(detail).toContain('id="ar-dt-title">Наместник');
    expect(detail).toContain('art-scientist');
    expect(detail).not.toContain('data-ar-skill-slot');
    host.sheet().fire({ arClose: '' });
    expect(arsenal.isOpen()).toBe(false);
  });

  it('телефон: карточка открывает шторку, крестик её закрывает', async () => {
    server();
    const host = hostOf({ narrow: () => true });
    const arsenal = initArsenal(host);
    await arsenal.refresh();
    expect(host.root().innerHTML).not.toContain('ar-detail');
    expect(arsenal.isOpen()).toBe(false);
    host.root().fire({ arHull: 'hero' });
    expect(host.sheet().classList.contains('open')).toBe(true);
    // Шторка — ступень лестницы «Назад» (main.ts): там её и спрашивают, открыта ли.
    expect(arsenal.isOpen()).toBe(true);
    expect(host.sheet().innerHTML).toContain('role="dialog"');
    expect(host.sheet().innerHTML).toContain('data-ar-codex="u:hero"');
    host.sheet().fire({ arClose: '' });
    expect(host.sheet().classList.contains('open')).toBe(false);
    expect(arsenal.isOpen()).toBe(false);
    expect(host.sheet().innerHTML).toBe('');
  });

  it('телефон: «Собрать» в цели мастерской открывает шторку с подтверждением', async () => {
    const { posts } = server(undefined, { supplyGoal: 'siege' });
    const host = hostOf({ narrow: () => true });
    const arsenal = initArsenal(host);
    await arsenal.refresh();
    // The goal's module is the default selection, and the sheet is still closed.
    expect(host.root().innerHTML).toContain('data-ar-craft="siege"');
    host.root().fire({ arCraft: 'siege' });
    expect(arsenal.isOpen()).toBe(true);
    expect(host.sheet().innerHTML).toContain('data-ar-craft-do="siege"');
    host.sheet().fire({ arCraftDo: 'siege' });
    await vi.waitFor(() => expect(host.sheet().innerHTML).toContain('Модуль собран.'));
    expect(posts.map((p) => p.path)).toEqual(['/meta-economy/craft']);
  });

  it('уход с вкладки и расширение экрана закрывают шторку', async () => {
    server();
    let narrow = true;
    const host = hostOf({ narrow: () => narrow });
    const arsenal = initArsenal(host);
    await arsenal.refresh();
    host.root().fire({ arModule: 'cargo_bay' });
    arsenal.close();
    expect(host.sheet().classList.contains('open')).toBe(false);
    host.root().fire({ arModule: 'cargo_bay' });
    narrow = false;
    arsenal.relayout();
    expect(host.sheet().classList.contains('open')).toBe(false);
    expect(host.root().innerHTML).toContain('<aside class="ar-detail">');
  });
});
