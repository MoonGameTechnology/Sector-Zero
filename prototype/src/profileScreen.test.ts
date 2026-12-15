import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { setLocale, t } from '../../localization/runtime';
import { EMPTY_STATS, type MetaStats } from './meta';
import { defaultAppearance } from '../../packages/protocol/src/playerProfile';
import { PORTRAITS } from './profileArt';
import {
  accountCareerHtml,
  parseMedalCache,
  parseMedalCatalog,
  pfCell,
  profileCareerHtml,
  profileHtml,
  initProfile,
  type MedalEntry,
  type ProfileHost,
  type ProfileView,
} from './profileScreen';

// REFM-10: locale pinned RU (see format.test.ts — Node has no browser language, so the
// runtime would fall back to EN and the label assertions would drift).
beforeAll(() => setLocale('ru'));

const stats = (over: Partial<MetaStats> = {}): MetaStats => ({ ...EMPTY_STATS, ...over });

const view = (over: Partial<ProfileView> = {}): ProfileView => ({
  nick: 'Комета-2',
  xp: 0,
  stats: stats(),
  corp: null,
  sovereigns: 500,
  owned: [],
  catalog: [],
  ...over,
});

type FakeOverlay = HTMLElement & {
  html: () => string;
  fire: (t: unknown) => void;
  key: (t: unknown, key: string) => void;
  shown: () => boolean;
};

function fakeOverlay(): FakeOverlay {
  // Слушатели по типу события: оверлей слушает и клики, и клавиши вкладок.
  const handlers: Record<string, (ev: unknown) => void> = {};
  const classes = new Set<string>();
  const el = {
    innerHTML: '',
    closest: () => null, // сам оверлей — фон: ни одного предка-кнопки над ним нет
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
    key: (target: unknown, key: string) =>
      handlers.keydown?.({ target, key, preventDefault: () => {} }),
    shown: () => classes.has('show'),
  };
  return el as unknown as FakeOverlay;
}

afterEach(() => {
  vi.unstubAllGlobals();
  setLocale('ru');
});

it('досье скрывает неподтверждённый баланс Суверенов', () => {
  expect(profileHtml(view({ sovereigns: null }))).not.toContain('pf-cur');
});

describe('публичный профиль и устаревшие ответы', () => {
  const publicData = (login: string) => ({
    ...defaultAppearance(),
    login,
    xp: 70,
    progress: { matches: 2, wins: 1 },
  });
  const tick = () => new Promise((r) => setTimeout(r, 0));
  function host(root: HTMLElement): ProfileHost {
    return {
      root: () => root,
      view: () => ({ nick: 'Owner', xp: 0, stats: stats(), corp: null, sovereigns: 9999 }),
      readCache: () => null,
      writeCache: () => {},
      authorizedBase: async () => ({ base: 'https://server', token: 'session' }),
    };
  }
  it('редактор из Арсенала переставляет и снимает медали, сохраняет только по кнопке', async () => {
    const root = fakeOverlay();
    const seen: unknown[] = [];
    const account = { ...publicData('Owner'), progress: { wins: 1, matches: 20, registered: 1 } };
    account.slots[9] = 'first';
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.endsWith('/profiles/me')) {
        const value = JSON.parse(String(init?.body));
        seen.push(value);
        return { ok: true, json: async () => ({ ...account, ...value }) };
      }
      return { ok: true, json: async () => url.endsWith('/profiles') ? account : { medals: [] } };
    });
    const api = initProfile(host(root));
    api.open(undefined, 'medals');
    await tick();
    const click = (dataset: Record<string, string>) =>
      root.fire({ closest: (s: string) => s === 'button' ? { dataset } : null });
    expect(root.html()).toMatch(/data-pstab="medals"[^>]*aria-selected="true"/);
    expect(root.html()).toContain('data-slot="0"');
    click({ medal: 'service' });
    click({ medal: 'shield' }); // Не заслужена.
    click({ medal: 'contribution' });
    click({ ps: 'earlier' });
    click({ ps: 'earlier' });
    click({ ps: 'later' });
    click({ medal: 'first' }); // Выбор уже надетой медали.
    expect(root.html()).toMatch(/data-slot="0" aria-pressed="true"/);
    click({ ps: 'remove' });
    expect(seen).toHaveLength(0);
    click({ ps: 'save' });
    await tick();
    const expected = defaultAppearance();
    expected.slots[0] = 'contribution';
    expected.slots[1] = 'service';
    expect(seen).toEqual([expected]);
    click({ ps: 'remove' });
    click({ ps: 'cancel' });
    expect(root.html()).toContain('data-slot="1"');
    expect(root.html()).not.toContain('data-ps="save"');
  });

  it.each([
    { kind: 'none', action: '/friends/request', body: { callsign: 'Other' }, label: 'friends.profile.add', result: 'friends.sent' },
    { kind: 'incoming', action: '/friends/other-id/accept', body: {}, label: 'friends.profile.accept', result: 'friends.profile.connected' },
  ])('sends one social action from the public profile ($kind)', async ({ kind, action, body, label, result }) => {
    const root = fakeOverlay();
    const friendsChanged = vi.fn();
    const fetcher = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => url.includes('/friends/')
        ? { ok: true }
        : { ...publicData('Other'), friendship: { kind, accountId: 'other-id' } },
    }));
    vi.stubGlobal('fetch', fetcher);
    initProfile({ ...host(root), friendsChanged }).open('Other');
    await tick();
    expect(root.html()).toContain(t(label));
    const button = { closest: (selector: string) => selector === '[data-profile-friend]' ? button : null };
    root.fire(button);
    root.fire(button);
    await tick();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher).toHaveBeenCalledWith('https://server' + action, expect.objectContaining({
      method: 'POST', body: JSON.stringify(body), headers: expect.objectContaining({ authorization: 'Bearer session' }),
    }));
    expect(root.html()).toContain(t(result));
    expect(root.html()).not.toContain('data-profile-friend');
    expect(friendsChanged).toHaveBeenCalledOnce();
  });

  it('keeps a refused request actionable and displays the reason', async () => {
    const root = fakeOverlay();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('/friends/')
      ? { ok: false, json: async () => ({ error: 'E_LIMIT' }) }
      : { ok: true, json: async () => ({ ...publicData('Other'), friendship: { kind: 'none' } }) }));
    initProfile(host(root)).open('Other');
    await tick();
    root.fire({ closest: (s: string) => s === '[data-profile-friend]' ? {} : null });
    await tick();
    expect(root.html()).toContain(t('friends.err.limit'));
    expect(root.html()).toContain('data-profile-friend>');
  });

  it('чужая карточка читает именно чужой профиль и не показывает валюту владельца', async () => {
    const fetcher = vi.fn(async () => ({ ok: true, json: async () => publicData('Other') }));
    vi.stubGlobal('fetch', fetcher);
    const root = fakeOverlay();
    const api = initProfile(host(root));
    api.open('Other');
    await tick();
    expect(fetcher).toHaveBeenCalledWith('https://server/profiles?login=Other', expect.anything());
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(root.html()).toContain('Other');
    expect(root.html()).not.toMatch(/pf-cur|data-portrait=|data-ps="save"|9999|Owner/);
    expect(root.html()).not.toMatch(/pf-bot-badge|pf-history|Последние матчи|data-profile-friend/);
  });
  it.each([
    {
      locale: 'ru' as const,
      matches: 'Матчей',
      wins: 'Победы в матчах',
      xp: 'Опыт командира',
      history: 'Последние матчи',
      results: ['Победа', 'Ничья', 'Поражение'],
    },
    {
      locale: 'en' as const,
      matches: 'Matches',
      wins: 'Match victories',
      xp: 'Commander XP',
      history: 'Recent matches',
      results: ['Victory', 'Draw', 'Defeat'],
    },
  ])('бот показывает серверную карьеру и историю без редактора ($locale)', async (copy) => {
    setLocale(copy.locale);
    const recentMatches = ['win', 'draw', 'loss'].map((outcome, index) => ({
      matchId: `match-${index}`,
      mapId: `sector-${index}`,
      endedAt: Date.UTC(2026, 9, 19 - index, 12),
      outcome,
      xp: 30 - index * 10,
      place: index === 1 ? null : index + 1,
    }));
    const fetcher = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        ...publicData('~Orion'),
        kind: 'bot',
        startingMatches: 2,
        progress: { matches: 5, wins: 1, explored: 41, worlds: 11, buildings: 24 },
        recentMatches,
      }),
    }));
    vi.stubGlobal('fetch', fetcher);
    const root = fakeOverlay();
    const api = initProfile(host(root));
    api.open('~Orion');
    expect(root.html()).not.toMatch(/pf-bot-badge|pf-history/);
    await tick();
    const html = root.html();
    expect(fetcher).toHaveBeenCalledWith('https://server/profiles?login=~Orion', expect.anything());
    expect(html).not.toMatch(
      /pf-bot-badge|Командир под управлением ИИ|AI-controlled commander|>ИИ<|>AI</,
    );
    expect(html).toContain('value="70"');
    expect(html).toContain(pfCell(copy.matches, '5'));
    expect(html).toContain(pfCell(copy.wins, '1'));
    expect(html).not.toMatch(/тренировочные партии бота|simulated training/i);
    expect(html).toContain(pfCell(t('profile.metric.worlds'), '11'));
    expect(html).toContain(copy.history);
    expect([...html.matchAll(/class="pf-history-main"/g)]).toHaveLength(3);
    for (const result of copy.results) expect(html).toContain(`<b>${result}</b>`);
    expect(html).toContain('datetime="2026-10-19T12:00:00.000Z"');
    expect(html).toContain('sector-0');
    expect(html).not.toMatch(
      /pf-cur|data-portrait=|data-pstab=|data-ps=|9999|Owner|>null<|NaN|href=/,
    );
  });
  it('показывает общую карточку с заявкой, подтверждёнными результатами и обычной строкой корпорации', async () => {
    const payload = { ...publicData('cloud_herder'), corporation: null, friendship: { kind: 'none' },
      statistics: { matches: 47, wins: 8 }, economyTotals: { explored: 295, worlds: 106, buildings: 317 },
      matchHistory: [{ matchId: 'old', mapId: 'ffa-20', endedAt: 1000, place: 1, xp: 100, outcome: 'win' }] };
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => payload })));
    const root = fakeOverlay();
    initProfile(host(root)).open(payload.login);
    await tick();
    const html = root.html();
    expect(html).toContain('data-profile-friend');
    expect(html).toContain(t('profile.corporation.none'));
    expect(html).toContain(pfCell(t('profile.metric.worlds'), '106'));
    expect(html).toContain('pf-history-main');
    expect(html).not.toContain(t('profile.corporation.unknown'));
    expect(html).not.toMatch(/тренировочн|system-bot/i);
  });
  it('у нового бота нулевые счётчики и пустая история появляются только после ответа', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ ...publicData('~New'), kind: 'bot', xp: 0, progress: {} }),
      })),
    );
    const root = fakeOverlay();
    const api = initProfile(host(root));
    api.open('~New');
    expect(root.html()).not.toContain('История матчей пока пуста.');
    await tick();
    expect(root.html()).toContain(pfCell('Матчей', '0'));
    expect(root.html()).toContain(pfCell('Победы в матчах', '0'));
    expect(root.html()).toContain('value="0"');
    expect(root.html()).not.toContain('История матчей пока пуста.');
    expect(root.html()).not.toContain('class="pf-history"');
  });
  it('позывной бота из сетевого профиля экранируется (CWE-79)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ ...publicData('<img src=x onerror=alert(1)>'), kind: 'bot' }),
      })),
    );
    const root = fakeOverlay();
    initProfile(host(root)).open('~Orion');
    await tick();
    expect(root.html()).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(root.html()).not.toContain('<img src=x');
  });
  it('запоздалый ответ предыдущей карточки не подменяет новую', async () => {
    let resolveOld!: (value: unknown) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        url.includes('Old')
          ? new Promise((resolve) => {
              resolveOld = resolve;
            })
          : Promise.resolve({ ok: true, json: async () => publicData('New') }),
      ),
    );
    const root = fakeOverlay();
    const api = initProfile(host(root));
    api.open('Old');
    await tick();
    api.open('New');
    await tick();
    resolveOld({ ok: true, json: async () => ({ ...publicData('Old'), kind: 'bot' }) });
    await tick();
    expect(root.html()).toContain('New');
    expect(root.html()).not.toContain('Old');
    expect(root.html()).not.toContain('pf-bot-badge');
    api.close();
    expect(root.shown()).toBe(false);
  });
});

describe('профиль — «—» вместо правдоподобного нуля', () => {
  it('pfCell печатает прочерк ровно на null, а не на пустой строке или нуле', () => {
    expect(pfCell('матчи', null)).toContain('>—<');
    expect(pfCell('матчи', '0')).toContain('>0<');
    expect(pfCell('матчи', '')).not.toContain('—');
  });

  it('без сыгранных матчей винрейт и место — прочерки, а не 0% и 0.0', () => {
    const html = profileHtml(view({ stats: stats({ matches: 0 }) }));
    // именно это правило и есть смысл экрана: ничего не выдумываем
    const cell = (k: string): string =>
      new RegExp(`pf-k">${k}</span><span class="pf-v[^"]*">([^<]*)<`).exec(html)?.[1] ?? '';
    expect(cell('Winrate')).toBe('—');
    expect(cell('Ср. место')).toBe('—');
    expect(cell('Серия побед')).toBe('—');
    expect(cell('Матчей')).toBe('0'); // а вот НОЛЬ матчей — честный ноль, не прочерк
    expect(html).not.toContain('>0%</span>');
  });

  it('без корпорации влияние — прочерк, с корпорацией — число', () => {
    expect(profileHtml(view({ corp: null }))).toContain('>—<');
    const withCorp = profileHtml(view({ corp: { name: 'Стая', influence: 1234 } }));
    expect(withCorp.replace(/\s/g, ' ')).toContain('1 234');
  });

  it('сыгранные матчи дают живые числа', () => {
    const html = profileHtml(
      view({
        stats: stats({ matches: 10, wins: 6, placeSum: 15, placed: 10, score: 4200, streak: 3 }),
      }),
    );
    expect(html).toContain('60%'); // 6 из 10
    expect(html).toContain('1.5'); // среднее место
    expect(html).toContain('×3'); // серия
    expect(html.replace(/\s/g, ' ')).toContain('4 200');
  });
});

describe('профиль — шапка', () => {
  it('подзаголовок без корпорации — только лига, с корпорацией — «корпа · Лига: …»', () => {
    const alone = profileHtml(view());
    const inCorp = profileHtml(view({ corp: { name: 'Стая', influence: 0 } }));
    expect(alone).toContain('Лига:');
    expect(alone).not.toContain(' · Лига:');
    expect(inCorp).toContain('Стая · Лига:');
  });

  it('лига растёт вместе с уровнем', () => {
    const low = profileHtml(view({ xp: 0 }));
    const high = profileHtml(view({ xp: 500_000 }));
    expect(low).not.toBe(high);
  });

  it('аватар — первая буква позывного; пустой позывной даёт подпись по умолчанию', () => {
    expect(profileHtml(view({ nick: 'комета' }))).toContain('>К<');
    const blank = profileHtml(view({ nick: '   ' }));
    expect(blank).not.toContain('pf-nm"></div>');
  });

  it('с портретом аватар шапки — лицо командира, а не буква (UIX-15.3)', () => {
    const html = profileHtml(view({ nick: 'комета', face: '/p.webp' }));
    expect(html).toContain('<div class="pf-av face"><img src="/p.webp" alt=""></div>');
    expect(html).not.toContain('>К<');
  });

  it('позывной и имя корпорации экранируются — их вводят люди (CWE-79)', () => {
    const html = profileHtml(
      view({ nick: '<img src=x onerror=alert(1)>', corp: { name: '<b>злая</b>', influence: 1 } }),
    );
    expect(html).toContain('&lt;img');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;b&gt;злая');
  });
});

describe('профиль — витрина медалей', () => {
  const catalog: MedalEntry[] = [
    { id: 'first-blood', name: 'Первая кровь' },
    { id: 'iron-will', name: 'Железная воля' },
  ];

  it('пустой каталог даёт подсказку, а не пустую сетку', () => {
    const html = profileHtml(view({ catalog: [], owned: [] }));
    expect(html).toContain('pf-hint');
    expect(html).not.toContain('pf-medals');
  });

  it('каталог рисуется целиком, но неполученные помечены', () => {
    const html = profileHtml(view({ catalog, owned: ['iron-will'] }));
    expect(html).toContain('Первая кровь');
    expect(html).toContain('Железная воля');
    expect([...html.matchAll(/pf-medal off/g)]).toHaveLength(1); // только одна не получена
  });

  it('имена медалей приходят с сервера как ТЕКСТ и экранируются', () => {
    const html = profileHtml(view({ catalog: [{ id: 'x', name: '<script>1</script>' }] }));
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('профиль — разбор кэша', () => {
  it('битый кэш вырождается в пустую витрину', () => {
    for (const raw of [null, 'мусор', 42, [], { owned: 'нет' }]) {
      expect(parseMedalCache(raw)).toEqual({ owned: [], catalog: [] });
    }
  });

  it('из каталога выбрасываются записи без строковых id/name', () => {
    expect(
      parseMedalCatalog([
        { id: 'ok', name: 'Годная' },
        { id: 42, name: 'Плохая' },
        { id: 'no-name' },
        null,
      ]),
    ).toEqual([{ id: 'ok', name: 'Годная' }]);
  });

  it('годный кэш проходит целиком', () => {
    expect(parseMedalCache({ owned: ['a', 1, 'b'], catalog: [{ id: 'a', name: 'А' }] })).toEqual({
      owned: ['a', 'b'],
      catalog: [{ id: 'a', name: 'А' }],
    });
  });
});

describe('профиль — оверлей', () => {
  function wire(over: Partial<ProfileHost> = {}) {
    const root = fakeOverlay();
    const written: unknown[] = [];
    const api = initProfile({
      root: () => root,
      view: () => ({ nick: 'Комета-2', xp: 0, stats: stats(), corp: null, sovereigns: 500 }),
      readCache: () => null,
      writeCache: (v) => written.push(v),
      authorizedBase: () => Promise.resolve(null),
      ...over,
    });
    return { api, root, written };
  }

  it('open() красит ДО показа и без авторизации в сеть не ходит', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const { api, root } = wire();
    api.open();
    expect(root.shown()).toBe(true);
    expect(root.html()).toContain('pf-grid');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('кэш медалей красится сразу, ещё до ответа сервера', () => {
    const { api, root } = wire({
      readCache: () => ({ owned: ['a'], catalog: [{ id: 'a', name: 'Кэшевая' }] }),
    });
    api.open();
    expect(root.html()).toContain('Кэшевая');
  });

  it('успешный ответ заменяет витрину и пишет кэш', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve(
              url.endsWith('/medals')
                ? { medals: [{ id: 'srv', name: 'Серверная' }] }
                : { medals: [{ accountId: 'acc', medalId: 'srv', corpId: null, at: 1 }] },
            ),
        }),
      ),
    );
    const { api, root, written } = wire({
      authorizedBase: () => Promise.resolve({ base: 'https://srv', token: 'tok' }),
    });
    api.open();
    await new Promise((r) => setTimeout(r, 0));
    expect(root.html()).toContain('Серверная');
    expect(root.html()).not.toContain('pf-medal off'); // она получена
    expect(written).toHaveLength(1);
  });

  it('отказ сервера и обрыв сети оставляют кэш нетронутым', async () => {
    for (const stub of [
      () => Promise.resolve({ ok: false, json: () => Promise.resolve({}) }),
      () => Promise.reject(new Error('offline')),
    ]) {
      vi.stubGlobal('fetch', vi.fn(stub));
      const { api, root, written } = wire({
        readCache: () => ({ owned: [], catalog: [{ id: 'a', name: 'Кэшевая' }] }),
        authorizedBase: () => Promise.resolve({ base: 'https://srv', token: 'tok' }),
      });
      api.open();
      await new Promise((r) => setTimeout(r, 0));
      expect(root.html()).toContain('Кэшевая');
      expect(written).toEqual([]);
    }
  });

  it('крестик и фон закрывают, тап внутри карточки — нет', () => {
    const { api, root } = wire();
    api.open();
    root.fire({ closest: (s: string) => (s === '.pf-close' ? {} : null) });
    expect(root.shown()).toBe(false);
    api.open();
    root.fire(root); // сам фон
    expect(root.shown()).toBe(false);
    api.open();
    root.fire({ closest: () => null }); // что-то внутри листа
    expect(root.shown()).toBe(true);
  });
});

describe('профиль — вкладки и панель сохранения (UIX-15.3)', () => {
  const tick = () => new Promise((r) => setTimeout(r, 0));
  // Кнопка редактора: `closest('button')` находит её, остальные селекторы — null.
  const press = (dataset: Record<string, string>) => ({
    closest: (s: string) => (s === 'button' ? { dataset, disabled: false } : null),
  });
  // Вкладка — для клика и для клавиш одинаково.
  const onTab = (id: string) => ({
    closest: (s: string) => (s === '[data-pstab]' ? { dataset: { pstab: id } } : null),
  });
  const openTab = (html: string) =>
    /data-pstab="([a-z]+)"[^>]*aria-selected="true"/.exec(html)?.[1];
  function wire() {
    const root = fakeOverlay();
    const api = initProfile({
      root: () => root,
      view: () => ({ nick: 'Комета-2', xp: 0, stats: stats(), corp: null, sovereigns: 500 }),
      readCache: () => null,
      writeCache: () => {},
      authorizedBase: () => Promise.resolve(null), // гость: портрет сохраняется на устройстве
    });
    return { api, root };
  }

  it('карьера во вкладке без заголовка «Профиль», под карточкой — с ним', () => {
    expect(profileCareerHtml(view(), false)).not.toContain('class="pf-h"');
    expect(profileCareerHtml(view(), false)).toContain('pf-grid');
    expect(profileCareerHtml(view())).toContain('<div class="pf-h">Профиль</div>');
  });

  it('вкладка открывается кликом и остаётся открытой до следующего входа', () => {
    const { api, root } = wire();
    api.open();
    expect(openTab(root.html())).toBe('portrait');
    root.fire(onTab('career'));
    expect(openTab(root.html())).toBe('career');
    api.close();
    api.open();
    expect(openTab(root.html())).toBe('career');
  });

  it('стрелки и Home/End ходят по вкладкам по кругу', () => {
    const { api, root } = wire();
    api.open();
    root.fire(onTab('portrait'));
    root.key(onTab('portrait'), 'ArrowLeft');
    expect(openTab(root.html())).toBe('career');
    root.key(onTab('career'), 'ArrowRight');
    expect(openTab(root.html())).toBe('portrait');
    root.key(onTab('portrait'), 'End');
    expect(openTab(root.html())).toBe('career');
    root.key(onTab('career'), 'Home');
    expect(openTab(root.html())).toBe('portrait');
    root.key(onTab('portrait'), 'Enter'); // не стрелка — вкладка та же
    expect(openTab(root.html())).toBe('portrait');
  });

  it('«Сохранить» появляется с первым изменением и уходит с отменой', async () => {
    const { api, root } = wire();
    api.open();
    await tick();
    expect(root.html()).not.toContain('ps-savebar');
    root.fire(press({ portrait: '5' }));
    expect(root.html()).toContain('class="ps-savebar"');
    // шапка показывает выбранное лицо сразу, ещё до сохранения
    expect(root.html()).toContain(`<div class="pf-av face"><img src="${PORTRAITS[4]}"`);
    root.fire(press({ ps: 'cancel' }));
    expect(root.html()).not.toContain('ps-savebar');
    expect(root.html()).toContain(`<div class="pf-av face"><img src="${PORTRAITS[0]}"`);
  });
});

it('renders account career instead of local counters, escapes corporation names and avoids infinite ratios', () => {
  const profile = {
    ...defaultAppearance(),
    login: 'A',
    xp: 250,
    progress: {},
    statistics: { matches: 7, wins: 3 },
    corporation: { id: 'corp-1', name: '<Example>' },
    career: {
      matches: 1,
      wins: 1,
      since: 100,
      pvp: { destroyed: 4, lost: 0, destroyedCost: { metal: 80 }, lostCost: {} },
      modes: { duel: { matches: 1, wins: 1 } },
    },
  };
  const html = accountCareerHtml(profile, true);
  expect(html).toContain('Уровень 3');
  expect(html).toContain('data-profile-corp="corp-1"');
  expect(html).toContain('&lt;Example&gt;');
  expect(html).not.toContain('<Example>');
  expect(html).toContain(pfCell('Матчей', '7'));
  expect(html).toContain('Потерь нет');
  expect(html).not.toContain('Infinity');
  expect(accountCareerHtml({ ...profile, corporation: null, career: null }, true)).toContain(
    'Без корпорации',
  );
  expect(accountCareerHtml({ ...profile, career: undefined }, true)).toContain('Нет данных');
});

it.each(['button', 'close'] as const)('corporation card has one back action and returns to the same player via %s', async (back) => {
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const profile = {
    ...defaultAppearance(),
    login: 'Other',
    xp: 25,
    progress: {},
    statistics: { matches: 1, wins: 0 },
    corporation: { id: 'corp-1', name: 'Example' },
  };
  const fetcher = vi.fn(async (url: string) => ({
    ok: true,
    json: async () =>
      url.includes('/corps/')
        ? {
            corp: { corpId: 'corp-1', name: '<Example>', influence: 17, emblemId: 'falcon' },
            members: [
              { corpId: 'corp-1', accountId: 'm1', login: '<Member>', role: 'member' },
              { corpId: 'corp-1', accountId: 'h1', login: 'Leader', role: 'head' },
              { corpId: 'corp-1', accountId: 'r1', login: 'Pending', role: 'recruit' },
            ],
          }
        : url.includes('/ava/record/') ? {
          wins: 3, losses: 1, draws: 1, next: null,
          battles: [{ at: 1735689600000, format: 4, opponent: '<Rivals>', outcome: 'win' }],
        } : profile,
  }));
  vi.stubGlobal('fetch', fetcher);
  const root = fakeOverlay();
  const api = initProfile({
    root: () => root,
    view: () => view(),
    readCache: () => null,
    writeCache: () => {},
    authorizedBase: async () => ({ base: 'https://server', token: 'session' }),
  });
  api.open('Other');
  await tick();
  root.fire({
    closest: (selector: string) =>
      selector === '[data-profile-corp]' ? { dataset: { profileCorp: 'corp-1' } } : null,
  });
  expect(root.html()).not.toContain('pf-close');
  expect(root.html()).toContain('data-profile-corp-back');
  await tick();
  expect(fetcher).toHaveBeenCalledWith('https://server/corps/corp-1', expect.anything());
  expect(root.html()).toContain('&lt;Rivals&gt;');
  expect(root.html()).toContain('60');
  expect(root.html()).toContain('4×4');
  expect(root.html()).toContain(t('corp.battle.win'));
  expect(root.html()).toContain('&lt;Member&gt;');
  expect(root.html()).toContain('&lt;Example&gt;');
  expect(root.html()).not.toMatch(/<Member>|<Example>|Pending|pf-close/);
  expect(root.html()).toContain('data-corp-emblem="falcon"');
  expect(root.html()).toContain('Участники: 2');
  expect(root.html().indexOf('Leader')).toBeLessThan(root.html().indexOf('&lt;Member&gt;'));
  expect(root.html()).toContain('Назад к игроку');
  expect(root.html().match(/data-profile-corp-back/g)).toHaveLength(1);
  if (back === 'button')
    root.fire({ closest: (selector: string) => (selector === '[data-profile-corp-back]' ? {} : null) });
  else api.close();
  expect(root.html()).toContain('Other');
  expect(root.html()).toContain('data-profile-corp="corp-1"');
  expect(root.html()).toContain('pf-close');
  expect(root.shown()).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('closing a public card returns to its list even if the request finishes later', async () => {
  const root = fakeOverlay();
  const focus = vi.fn();
  const api = initProfile({
    root: () => root, view: () => view(), readCache: () => null, writeCache: () => {},
    authorizedBase: async () => null,
  });
  api.openCorporation('corp-1', { focus } as unknown as HTMLElement);
  expect(root.shown()).toBe(true);
  expect(root.html()).not.toContain(t('profile.corporation.back'));
  api.close();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(root.shown()).toBe(false);
  expect(focus).toHaveBeenCalledOnce();
});

it('keeps the roster and loaded battles usable through a failed page and retries its cursor', async () => {
  const root = fakeOverlay();
  const next = { at: 123, id: 'm1' };
  const page = { wins: 0, losses: 0, draws: 2, next, battles: [{ at: 123, format: 2, outcome: 'draw', opponent: 'First' }] };
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  const respond = (json: unknown) => ({ ok: true, json: async () => json });
  const fetcher = vi.fn()
    .mockResolvedValueOnce(respond({ corp: { corpId: 'c', name: 'Visitors', influence: 9 }, members: [] }))
    .mockResolvedValueOnce(respond({ broken: true }))
    .mockResolvedValueOnce(respond(page))
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValueOnce(respond({ ...page, next: null, battles: [{ ...page.battles[0], opponent: 'Second' }] }));
  vi.stubGlobal('fetch', fetcher);
  const api = initProfile({ root: () => root, view: () => view(), readCache: () => null, writeCache: () => {},
    authorizedBase: async () => ({ base: 'https://server', token: 'session' }) });
  api.openCorporation('c', { focus() {} } as HTMLElement);
  await tick();
  expect(root.html()).toContain('Visitors');
  expect(root.html()).toContain(t('corp.combat.unavailable'));
  expect(root.html()).not.toContain(t('corp.battles.none'));
  const more = () => root.fire({ closest: (s: string) => s === '[data-profile-battles-more]' ? {} : null });
  more(); more(); await tick();
  expect(root.html()).toContain('First');
  more(); await tick();
  expect(root.html()).toContain('First');
  expect(root.html()).toContain(t('seatpick.retry'));
  more(); await tick();
  expect(root.html()).toContain('Second');
  expect(root.html()).not.toContain('data-profile-battles-more');
  expect(fetcher.mock.calls.slice(-2).map(([url]) => url)).toEqual(Array(2).fill('https://server/ava/record/c?at=123&id=m1'));
});
