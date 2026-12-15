/**
 * Окно дипломатии (REFM-214, второй PR) — прямой тест владельца.
 *
 * Состояние окна меняют только функции модуля и его обработчики, поэтому здесь проверено то,
 * что текстом не проверить: какая вкладка открывается и когда «Шпионаж» прячется, в каком
 * порядке идут места и кого прячут фильтры, какие приказы уходят из ростера и из карточки
 * места, куда ведут ✉ и досье, чем штампуется журнал разведки, куда уходит реплика и метка,
 * что досказывает разница снимков после обрыва и кто считается ботом. Каждый тест — свежая
 * загрузка модулей над своей «страницей» из заглушек элементов. В конце — стык с `main.ts`.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

import { t } from '../../localization/runtime';
import type { Action, DiplomaticStance, GameState } from '../../packages/shared-core/src/index';
import { COALITION } from './conversations';
import { declareWar, newGame, shareMap, START_CANDIDATES } from './game';
import { liveRender } from './liveTimers.fixture';

interface El {
  id: string;
  innerHTML: string;
  value: string;
  scrollTop: number;
  scrollHeight: number;
  dataset: Record<string, string>;
  classes: Set<string>;
  classList: {
    add(c: string): void;
    remove(c: string): void;
    contains(c: string): boolean;
    toggle(c: string, on?: boolean): void;
  };
  style: Record<string, string>;
  addEventListener(type: string, fn: (ev: unknown) => void): void;
  fire(type: string, ev?: unknown): void;
  click(): void;
  focus(): void;
  querySelectorAll(sel: string): unknown[];
}

let page: Map<string, El>;

function stub(id: string): El {
  const on = new Map<string, Array<(ev: unknown) => void>>();
  const el: El = {
    id,
    innerHTML: '',
    value: '',
    scrollTop: 0,
    scrollHeight: 0,
    dataset: {},
    classes: new Set(),
    classList: {
      add: (c) => void el.classes.add(c),
      remove: (c) => void el.classes.delete(c),
      contains: (c) => el.classes.has(c),
      toggle: (c, on = !el.classes.has(c)) => void (on ? el.classes.add(c) : el.classes.delete(c)),
    },
    style: {},
    addEventListener: (type, fn) => void on.set(type, [...(on.get(type) ?? []), fn]),
    fire: (type, ev = {}) => {
      for (const fn of on.get(type) ?? []) fn(ev);
    },
    click: () => el.fire('click', { target: { id: '', closest: () => null } }),
    focus: () => {},
    // Живой патч (`liveTimers.ts`) ищет свои узлы; разметку заглушка не разбирает.
    querySelectorAll: () => [],
  };
  return el;
}
const el = (id: string): El => {
  if (!page.has(id)) page.set(id, stub(id));
  return page.get(id)!;
};
/** Цель нажатия: `closest` находит селекторы из `hits` с их `data-*`. */
const hit = (hits: Record<string, Record<string, string>>, id = '') => ({
  id,
  closest: (sel: string) => (sel in hits ? { dataset: hits[sel]! } : null),
});
const tap = (root: string, hits: Record<string, Record<string, string>>, id = ''): void =>
  el(root).fire('click', { target: hit(hits, id) });

function stubPage(): void {
  page = new Map();
  // Окно «Шпионаж» слушает цифры 1–8 на документе (SPM-1b); здесь клавиши не нажимаются.
  vi.stubGlobal('document', { getElementById: el, addEventListener: () => {} });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('location', { pathname: '/', href: '' });
  vi.stubGlobal('__PLAYER_BUILD__', false);
}

// Первая загрузка окна тянет игру и экран настройки — секунды. Граф греется один раз; тесты
// после `vi.resetModules()` загружают его заново из кеша трансформаций.
beforeAll(async () => {
  stubPage();
  await import('./diploWindow');
  vi.unstubAllGlobals();
}, 60_000);
beforeEach(stubPage);
afterEach(() => {
  vi.unstubAllGlobals();
});

/** Мир на троих: я (p1), бот p2 и человек p3. */
function world(): GameState {
  const s = newGame({
    seats: [
      { id: 'p1', name: 'Orion', faction: 'azure', start: START_CANDIDATES[0]!, ai: false },
      { id: 'p2', name: 'Crimson', faction: 'crimson', start: START_CANDIDATES[1]!, ai: true },
      { id: 'p3', name: 'Vega', faction: 'amber', start: START_CANDIDATES[2]!, ai: false },
    ],
  });
  return s;
}
/** Приказ без номера: создатели действий нумеруют id, сравнивать их незачем. */
const intent = (a: Action) => ({ type: a.type, playerId: a.playerId, payload: a.payload });
const withStance = (s: GameState, pair: string, st: DiplomaticStance): GameState => ({
  ...s,
  diplomacy: { ...s.diplomacy, [pair]: st },
});

/** Свежая загрузка окна и ленты над игрой-заглушкой, которая записывает, что от неё просили. */
async function boot() {
  vi.resetModules();
  const log = await import('./messageLog');
  const win = await import('./diploWindow');
  const interaction = await import('./interaction');
  const env = {
    s: world(),
    net: false,
    online: false,
    szHidden: false,
    localAi: new Set<string>(),
    names: { p1: 'Орион', p2: 'Багровые', p3: 'Вега' } as Record<string, string>,
    orders: [] as Action[],
    notes: [] as string[],
    intros: [] as string[],
    profiles: [] as Array<string | undefined>,
    pings: [] as Array<[string, string]>,
    focus: [] as string[],
    jumps: [] as string[],
    chatRefresh: 0,
    sent: [] as Array<[string, string, string?]>,
    nicks: {} as Record<string, string>,
    nickPulls: 0,
    intel: [] as Array<{ kind: 'planet'; target: string; until: number }>,
  };
  log.initMessageLog({
    canMessageSeat: win.canMessageSeat,
    now: () => env.s.time,
    me: () => 'p1',
    changed: () => {},
    chat: () =>
      env.net ? { sendChat: (channel, text, to) => void env.sent.push([channel, text, to]) } : null,
    note: (text) => void env.notes.push(text),
    provinceName: (loc) => `«${loc}»`,
  });
  win.initDiploWindow({
    state: () => env.s,
    me: () => 'p1',
    net: () => env.net,
    online: () => env.online,
    names: () => env.names,
    localAi: (id) => env.localAi.has(id),
    seats: [{ id: 'p1', faction: 'azure' }],
    scoreLimit: () => 1000,
    killStats: () => ({ destroyed: 3, lost: 1 }),
    ownerColor: () => '#fff',
    stanceCol: () => '#888',
    myIntel: () => [...env.intel],
    placeName: (id) => `«${id}»`,
    note: (text) => void env.notes.push(text),
    playerOrder: (a) => (env.orders.push(a), true),
    maybeIntro: (id) => void env.intros.push(id),
    sectorZeroToolsHidden: () => env.szHidden,
    sendProvincePing: (loc, label) => void env.pings.push([loc, label]),
    focusWorld: (id) => void env.focus.push(id),
    jumpToPing: (id) => void env.jumps.push(id),
    openProfile: (login) => void env.profiles.push(login),
    refreshChat: () => void env.chatRefresh++,
    seatNick: (id) => env.nicks[id],
    refreshNicks: () => void env.nickPulls++,
  });
  return { win, log, interaction, env };
}

/** Имена мест в ростере по порядку строк. */
const rosterNames = (): string[] =>
  [...el('diplo').innerHTML.matchAll(/class="dp-prof"[^>]*>([^<]+)/g)].map((m) => m[1]!);

describe('REFM-214 — окно и вкладки', () => {
  it('дверь открывает окно на вкладке; крестик и подложка закрывают', async () => {
    const { win } = await boot();
    win.openDiplo('msgs');
    expect([win.diploOpen, win.diploTab]).toEqual([true, 'msgs']);
    expect(el('diplo').classes.has('show')).toBe(true);
    expect(el('diplo').innerHTML).toContain('dp-convo');
    tap('diplo', { '.dp-close': {} });
    expect(win.diploOpen).toBe(false);
    expect(el('diplo').classes.has('show')).toBe(false);
    win.openDiplo('diplo');
    tap('diplo', {}, 'diplo');
    expect(win.diploOpen).toBe(false);
  });

  it('вкладка переключается тапом и перерисовывает окно', async () => {
    const { win } = await boot();
    win.openDiplo('diplo');
    tap('diplo', { '.dp-tab': { tab: 'msgs' } });
    expect(win.diploTab).toBe('msgs');
    expect(el('diplo').innerHTML).toContain('dp-convo');
  });

  it('вкладки «Шпионаж» в дипломатии больше нет: шпионаж — своё окно', async () => {
    const { win } = await boot();
    win.openDiplo('diplo');
    expect(el('diplo').innerHTML).not.toContain('data-tab="intel"');
    expect(el('diplo').innerHTML).not.toContain(t('spy.log.title'));
  });

  it('в забеге Sector Zero окно «Шпионаж» не открывается', async () => {
    const { env } = await boot();
    env.szHidden = true;
    el('rail-spy').click();
    expect(el('spywin').classes.has('show')).toBe(false);
  });

  it('кнопки полосы: «Дипломатия» — ростер и подсказка, «Сообщения» гасят значок', async () => {
    const { win, log, env } = await boot();
    log.markUnread();
    el('rail-msgs').click();
    expect([win.diploTab, log.unreadMsgs]).toEqual(['msgs', 0]);
    el('rail-diplo').click();
    expect(win.diploTab).toBe('diplo');
    expect(env.intros).toEqual(['diplomacy']);
  });
});

describe('REFM-214 — ростер', () => {
  it('стойки идут от войны к миру, имя сортирует все строки и повторный клик меняет направление', async () => {
    const { win, env } = await boot();
    env.s = withStance(withStance(env.s, 'p1|p2', 'peace'), 'p1|p3', 'war');
    win.openDiplo('diplo');
    expect(rosterNames()).toEqual(['Орион', 'Вега', 'Багровые']);
    tap('diplo', { '.dp-sortb': { sort: 'name' } });
    expect(rosterNames()).toEqual(['Багровые', 'Вега', 'Орион']);
    tap('diplo', { '.dp-sortb': { sort: 'name' } });
    expect(rosterNames()).toEqual(['Орион', 'Вега', 'Багровые']);
  });

  it('фильтр стойки прячет и меня, фильтр рода делит людей и ботов, сброс снимает оба', async () => {
    const { win, env } = await boot();
    env.s = withStance(withStance(env.s, 'p1|p2', 'peace'), 'p1|p3', 'war');
    win.openDiplo('diplo');
    tap('diplo', { '.dp-fchip[data-fstance]': { fstance: 'peace' } });
    expect(rosterNames()).toEqual(['Багровые']);
    tap('diplo', { '.dp-fchip[data-fstance]': { fstance: 'peace' } });
    tap('diplo', { '.dp-fchip[data-ftype]': { ftype: 'human' } });
    expect(rosterNames()).toEqual(['Орион', 'Вега']);
    tap('diplo', { '.dp-fchip[data-fstance]': { fstance: 'alliance' } });
    expect(el('diplo').innerHTML).toContain(t('comms.filter.empty'));
    tap('diplo', { '.dp-fclear': {} });
    expect(rosterNames()).toHaveLength(3);
  });

  it('конверт и личка доступны у людей; у ИИ остаётся полоса отношений', async () => {
    const { win, env, log } = await boot();
    env.s = withStance(env.s, 'p1|p2', 'peace');
    win.openDiplo('diplo');
    expect(el('diplo').innerHTML).toContain('data-msgseat="p3"');
    expect(el('diplo').innerHTML).not.toContain('data-msgseat="p2"');
    win.openSeatCard('p2');
    expect(el('playercard').innerHTML).toContain('dp-fav-track');
    expect(el('playercard').innerHTML).not.toContain('data-msgseat=');
    log.pushMsg('p2', 'old message', true, 'p2');
    tap('diplo', { '.dp-msg': { msgseat: 'p2' } });
    expect(win.diploTab).toBe('diplo');
    expect(win.conversations.listHtml()).not.toContain('data-convo="p2"');
    tap('diplo', { '.dp-msg': { msgseat: 'p3' } });
    expect(win.conversations.current()).toBe('p3');
    expect(win.diploTab).toBe('msgs');
    env.localAi.add('p3');
    log.dispatchChat('p3', 'draft');
    expect(log.sessionMessages.some(m => m.text === 'draft')).toBe(false);
    expect(win.conversations.listHtml()).not.toContain('data-convo="p3"');
    expect(win.conversations.current()).toBe('session');
  });
});

describe('ник игрока в ростере', () => {
  it('сортировка по имени сравнивает показанный ник, а не скрытое за ним имя дома', async () => {
    const { win, env } = await boot();
    env.nicks = { p1: 'Zulu', p3: 'Alpha' };
    win.openDiplo('diplo');
    tap('diplo', { '.dp-sortb': { sort: 'name' } });
    const html = el('diplo').innerHTML;
    expect(html.indexOf('data-prof="p3"')).toBeLessThan(html.indexOf('data-prof="p1"'));
  });
  it('без сетевого ника одиночный участник сохраняет сценарное имя', async () => {
    const { win } = await boot();
    win.openDiplo('diplo');
    expect(el('diplo').innerHTML).toContain('data-prof="p3"');
    expect(rosterNames()).toContain('Вега');
  });

  it('открытие окна переспрашивает ники', async () => {
    const { win, env } = await boot();
    win.openDiplo('diplo');
    expect(env.nickPulls).toBe(1);
  });

  it('публичный ник участника показывается без названия дома', async () => {
    const { win, env } = await boot();
    env.nicks = { p1: 'orion', p2: 'bot-nick', p3: 'vega_42' };
    win.openDiplo('diplo');
    const html = el('diplo').innerHTML;
    expect(html).toContain('<button class="dp-prof" data-prof="p3"');
    expect(html).toContain('>vega_42</button>');
    expect(html).not.toContain('Вега');
    expect(html).toContain('>bot-nick</button>');
  });

  it('ник открывает карточку в матче, из неё доступен профиль аккаунта', async () => {
    const { win, env } = await boot();
    env.nicks = { p1: 'orion', p3: 'vega_42' };
    win.openDiplo('diplo');
    tap('diplo', { '.dp-prof': { prof: 'p3' }, '.dp-row': { seat: 'p3' } });
    expect(el('playercard').dataset.seat).toBe('p3');
    tap('playercard', { '.pc-dossier': {} });
    tap('diplo', { '.dp-prof': { prof: 'p1' } });
    tap('playercard', { '.pc-dossier': {} });
    expect(env.profiles).toEqual(['vega_42', undefined]);
    expect(el('diplo').innerHTML).not.toContain('class="dp-actions"');
  });

  it('личка использует ник до и после контакта, а фракция появляется только в карточке', async () => {
    const { win, env } = await boot();
    env.nicks.p3 = 'Pilot <42>';
    win.conversations.open('p3');
    expect(win.conversations.listHtml()).toContain('Pilot &lt;42&gt;');
    expect(win.conversations.threadHtml()).toContain('Pilot &lt;42&gt;');
    win.openSeatCard('p3');
    expect(el('playercard').innerHTML).not.toContain('Amber Concord');
    env.s.players.p1!.knownFactions = { p3: 'amber' };
    win.refreshOpenPlayerCard();
    expect(el('playercard').innerHTML).toContain('Amber Concord');
    expect(el('playercard').innerHTML).toContain('Pilot &lt;42&gt;');
    expect(win.conversations.listHtml()).not.toContain('Вега');
  });
  it('досье карточки места ведёт в профиль по нику, а не по имени дома', async () => {
    const { win, env } = await boot();
    env.nicks = { p3: 'vega_42' };
    win.openSeatCard('p3');
    tap('playercard', { '.pc-dossier': {} });
    expect(env.profiles).toEqual(['vega_42']);
  });
});

describe('REFM-214 — стойки, договор карт и шпионаж', () => {
  it('предложение стойки уходит приказом; та же стойка и коалиция боту — нет', async () => {
    const { win, env } = await boot();
    env.s = withStance(env.s, 'p1|p3', 'war');
    win.openDiplo('diplo');
    tap('diplo', { '.dp-act': { seat: 'p3', stance: 'peace' } });
    tap('diplo', { '.dp-act': { seat: 'p3', stance: 'war' } });
    tap('diplo', { '.dp-act': { seat: 'p2', stance: 'alliance' } });
    expect(env.orders.map(intent)).toEqual([intent(declareWar('p1', 'p3', 'peace'))]);
    expect(env.notes).toEqual([t('comms.bots-no-coalition')]);
  });

  it('договор карт уходит приказом от моего места', async () => {
    const { win, env } = await boot();
    win.openDiplo('diplo');
    tap('diplo', { '.dp-map': { mapseat: 'p3' } });
    expect(env.orders.map(intent)).toEqual([intent(shareMap('p1', 'p3', true))]);
  });

  it('✉ в строке ростера открывает тред этого места', async () => {
    const { win, env } = await boot();
    win.openDiplo('diplo');
    tap('diplo', { '.dp-msg': { msgseat: 'p3' } });
    expect([win.diploTab, win.conversations.current()]).toEqual(['msgs', 'p3']);
    expect(env.orders).toEqual([]);
  });

  it('мир в окне разведки ведёт камеру к миру и закрывает окно «Шпионаж»', async () => {
    const { env } = await boot();
    el('rail-spy').click();
    expect(el('spywin').classes.has('show')).toBe(true);
    tap('spywin', { '[data-iw]': { iw: 'n7' } });
    expect([el('spywin').classes.has('show'), env.focus]).toEqual([false, ['n7']]);
  });
});

describe('REFM-214 — карточки', () => {
  it('своё место открывает свою карточку: досье матча без места', async () => {
    const { win } = await boot();
    win.openSeatCard('p1');
    expect(el('playercard').dataset.seat).toBeUndefined();
    expect(el('playercard').innerHTML).toContain(t('card.commander'));
    expect(el('playercard').classes.has('show')).toBe(true);
  });

  it('стойка из карточки места уходит приказом и перерисовывает карточку, окно и чат', async () => {
    const { win, env } = await boot();
    env.s = withStance(env.s, 'p1|p3', 'war');
    win.openDiplo('diplo');
    win.openSeatCard('p3');
    expect(el('playercard').dataset.seat).toBe('p3');
    el('diplo').innerHTML = '';
    tap('playercard', { '.dp-act': { seat: 'p3', stance: 'peace' } });
    expect(env.orders.map(intent)).toEqual([intent(declareWar('p1', 'p3', 'peace'))]);
    expect(el('playercard').innerHTML).toContain('dp-actions');
    expect(el('diplo').innerHTML).not.toBe('');
    expect(env.chatRefresh).toBe(1);
  });

  it('✉ из карточки закрывает её и открывает тред собеседника', async () => {
    const { win, env } = await boot();
    win.openSeatCard('p3');
    tap('playercard', { '.dp-msg': { msgseat: 'p3' } });
    expect(el('playercard').classes.has('show')).toBe(false);
    expect([win.diploOpen, win.diploTab, win.conversations.current()]).toEqual([
      true,
      'msgs',
      'p3',
    ]);
    expect(env.orders).toEqual([]);
  });

  it('при отсутствии ника нельзя открыть профиль по имени дома, своё досье доступно', async () => {
    const { win, env } = await boot();
    win.openSeatCard('p3');
    tap('playercard', { '.pc-dossier': {} });
    win.openPlayerCard();
    tap('playercard', { '.pc-dossier': {} });
    expect(env.profiles).toEqual([undefined]);
    expect(el('playercard').classes.has('show')).toBe(false);
  });

  it('кнопки стоек на своей карточке не работают: места нет', async () => {
    const { win, env } = await boot();
    env.s = withStance(env.s, 'p1|p3', 'war');
    win.openPlayerCard();
    tap('playercard', { '.dp-act': { seat: 'p3', stance: 'peace' } });
    expect(env.orders).toEqual([]);
  });
});

describe('REFM-214 — журнал разведки', () => {
  it('строка штампуется временем мира, новые сверху, перерисовка — только в открытом окне', async () => {
    const { win, env } = await boot();
    win.openDiplo('diplo');
    el('diplo').innerHTML = 'ростер';
    win.pushSpyLog('первая');
    expect(el('diplo').innerHTML).toBe('ростер');
    expect(el('spywin').innerHTML).toBe('');
    env.s = { ...env.s, time: env.s.time + 3_600_000 };
    el('rail-spy').click();
    win.pushSpyLog('вторая');
    const html = el('spywin').innerHTML;
    expect(html.indexOf('вторая')).toBeLessThan(html.indexOf('первая'));
  });

  it('SPY-20: запись с миром ведёт к нему, архив ставится из сейва и чистится новой партией', async () => {
    const { win } = await boot();
    win.restoreSpyArchive();
    el('rail-spy').click();
    win.pushSpyLog('кража', 'espionage.succeeded', { planetId: 'n7', kind: 'theft' });
    win.pushSpyLog('провал', 'espionage.failed', { target: 'p3', kind: 'theft' });
    expect(win.spyArchive()).toEqual([
      expect.objectContaining({ text: 'провал', op: 'theft' }),
      expect.objectContaining({ text: 'кража', planetId: 'n7', op: 'theft' }),
    ]);
    expect(el('spywin').innerHTML).toContain('data-iw="n7"');
    const saved = win.spyArchive();
    win.restoreSpyArchive();
    expect(win.spyArchive()).toEqual([]);
    win.restoreSpyArchive(saved);
    el('rail-spy').click();
    expect(el('spywin').innerHTML).toContain('кража');
  });
});

// Перерисовка «Шпионажа» по таймеру пересобирала вкладку каждые пять секунд: строки миров и
// крестик под курсором пересоздавались (как «Штурм» на высадке, #1801).
describe('живые таймеры «Шпионажа»', () => {
  it('таймер перерисовки не пересобирает окно, пока в нём ничего не изменилось', async () => {
    const { win, env } = await boot();
    const until = env.s.time + 3 * 3_600_000;
    env.intel = [{ kind: 'planet', target: 'n7', until }];
    el('rail-spy').click();
    const html = el('spywin').innerHTML;
    expect(html).toContain(`⏳ <span class="pn-timer" data-at="${until}" data-fmt="hceil">…</span>`);
    expect(liveRender(html, env.s.time, { hceil: (ms) => String(Math.ceil(ms / 3_600_000)) })).toContain('>3<');
    el('spywin').innerHTML = 'нарисовано';
    env.s = { ...env.s, time: env.s.time + 3_600_000 };
    win.refreshIntelTab();
    expect(el('spywin').innerHTML).toBe('нарисовано');
    // Окно разведки закрылось — разметка изменилась, и перерисовка её пересобирает.
    env.intel = [];
    win.refreshIntelTab();
    expect(el('spywin').innerHTML).not.toBe('нарисовано');
    expect(el('spywin').innerHTML).not.toContain('pn-timer');
  });

  it('закрытое окно таймер не трогает', async () => {
    const { win } = await boot();
    win.refreshIntelTab();
    expect(el('spywin').innerHTML).toBe('');
    expect(win.spyWindow.live()).toBe(false);
  });
});

describe('REFM-214 — реплика и метка', () => {
  it('реплика уходит в открытый разговор и чистит поле; Enter отправляет так же', async () => {
    const { win, log } = await boot();
    win.openDiplo('msgs');
    win.conversations.open('p3');
    el('dp-text').value = '  привет  ';
    tap('diplo', { '.dp-send': {} });
    expect(el('dp-text').value).toBe('');
    el('dp-text').value = 'ещё';
    el('diplo').fire('keydown', { key: 'Enter', target: { id: 'dp-text' }, preventDefault() {} });
    el('dp-text').value = '   ';
    tap('diplo', { '.dp-send': {} });
    expect(log.sessionMessages.map((m) => [m.to, m.text])).toEqual([
      ['p3', 'привет'],
      ['p3', 'ещё'],
    ]);
    expect(el('dp-text').value).toBe('   ');
  });

  it('метка: без провинции — подсказка; в соло — строка коалиции; в сети — серверу', async () => {
    const { win, log, interaction, env } = await boot();
    win.openDiplo('msgs');
    tap('diplo', { '.dp-ping': {} });
    expect(env.notes).toEqual([t('chat.ping.need-province')]);
    const home = Object.keys(env.s.planets)[0]!;
    interaction.pickWorld(home);
    tap('diplo', { '.dp-ping': {} });
    expect(log.sessionMessages.slice(0, 1)).toEqual([
      expect.objectContaining({
        to: COALITION,
        from: 'p1',
        ping: home,
        text: t('chat.ping.mark', { node: `«${home}»` }),
      }),
    ]);
    // Сеть без поднятого клиента ставит метку у себя, как соло.
    env.net = true;
    tap('diplo', { '.dp-ping': {} });
    expect(log.sessionMessages).toHaveLength(2);
    env.online = true;
    el('dp-text').value = 'сюда';
    tap('diplo', { '.dp-ping': {} });
    expect(env.pings).toEqual([[home, 'сюда']]);
    expect(log.sessionMessages).toHaveLength(2);
  });

  it('ник в строке открывает карточку места, строка метки ведёт камеру', async () => {
    const { win, env } = await boot();
    win.openDiplo('msgs');
    tap('diplo', { '[data-nickseat]': { nickseat: 'p3' } });
    tap('diplo', { '.dp-line.ping': { ping: 'n7' } });
    expect(el('playercard').dataset.seat).toBe('p3');
    expect(env.jumps).toEqual(['n7']);
  });
});

describe('REFM-214 — разница дипломатии после обрыва', () => {
  it('входящее предложение — одна строка ленты, одна в треде и один значок', async () => {
    const { win, log, env } = await boot();
    const before = env.s;
    const after = { ...before, diplomacyOffers: { 'p3>p1': 'peace' as const } };
    expect(win.diffNetDiplomacy(before, after)).toBe(true);
    expect(env.notes).toHaveLength(1);
    expect(log.sessionMessages).toEqual([
      expect.objectContaining({ from: 'p3', to: 'p3', sys: true }),
    ]);
    expect(log.unreadMsgs).toBe(1);
  });

  it('без перемен — ни строки, ни перерисовки', async () => {
    const { win, log, env } = await boot();
    expect(win.diffNetDiplomacy(env.s, env.s)).toBe(false);
    expect([env.notes, log.sessionMessages, log.unreadMsgs]).toEqual([[], [], 0]);
  });
});

describe('REFM-214 — кто бот', () => {
  it('бот — по флагу состояния; местный признак — запасной только в соло', async () => {
    const { win, env } = await boot();
    env.localAi.add('p3');
    expect([win.isAiSeat('p2'), win.isAiSeat('p3')]).toEqual([true, true]);
    env.net = true;
    expect([win.isAiSeat('p2'), win.isAiSeat('p3')]).toEqual([true, false]);
    expect(win.seatBadge('p1').tag).toBe(t('comms.you'));
  });
});

describe('REFM-214 — проводка в main.ts', () => {
  const MAIN = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');

  it('состояние окна и журнал разведки пишут только функции окна', () => {
    expect(MAIN).not.toMatch(/\b(diploOpen|diploTab|diploSort|diploExpanded)\s*=[^=]/);
    expect(MAIN).not.toMatch(/\bdiplo(Stance|Type)Filter\b/);
    expect(MAIN).not.toMatch(/\bspyLog\s*[:=]/);
    expect(MAIN).not.toContain('pushSpyRecord(');
    expect(MAIN).not.toMatch(
      /\bfunction (renderDiplo|openDiplo|closeDiplo|proposeStance|toggleMapShare|playerCardHtml|seatCardHtml|intelTabHtml|diffNetDiplomacy|sendDiploMsg|pingSelected|pushSpyLog)\b/,
    );
  });

  it('обработчики окна, карточки и кнопок полосы живут у окна', () => {
    expect(MAIN).not.toContain("getElementById('rail-diplo')");
    expect(MAIN).not.toContain("getElementById('rail-msgs')");
    expect(MAIN).not.toMatch(/\b(diploEl|playerCardEl)\b/);
    expect(MAIN).toContain('initDiploWindow({');
  });

  it('снимок досказывает дипломатию только после обрыва (правило 6 `netWelcome.ts`)', () => {
    // Живая дельта везёт дипломатию событиями: сравнение на каждом снимке удваивало
    // входящее предложение, а сравнение на первом входе выдавало «Стойка изменена» от
    // каждого бота.
    expect(MAIN.match(/\bdiffNetDiplomacy\(/g)).toHaveLength(1);
    expect(MAIN).toContain(
      'const diploShift = plan.catchUp && s !== snap.state && diffNetDiplomacy(s, snap.state);',
    );
  });
});


describe('coalition treaty and invitation controls', () => {
  it.each(['war', 'peace', 'pact'] as const)('allows a human alliance proposal from %s', async (stance) => {
    const { win, env } = await boot();
    env.s = withStance(env.s, 'p1|p3', stance);
    env.s.coalitions = { c1: { id: 'c1', founder: 'p1', members: ['p1'], emblem: 'star', description: '' } };
    win.openSeatCard('p3');
    const button = el('playercard').innerHTML.match(/<button[^>]*data-stance="alliance"[^>]*>/)?.[0];
    expect(button).toBeDefined();
    expect(button).not.toContain('disabled');
    expect(el('playercard').innerHTML).toContain(t('coal.invite'));
    tap('playercard', { '.dp-act': { seat: 'p3', stance: 'alliance' } });
    expect(env.orders.map(intent)).toEqual([intent(declareWar('p1', 'p3', 'alliance'))]);
  });
  it('blocks invitation during cooldown and direct treaty breaks while still a member', async () => {
    const { win, env } = await boot();
    env.s.coalitionJoinAfter = { p3: env.s.time + 1000 };
    win.openSeatCard('p3');
    tap('playercard', { '.dp-act': { seat: 'p3', stance: 'alliance' } });
    expect(env.orders).toEqual([]);
    expect(env.notes).toContain(t('err.coalition-cooldown'));
    env.s.coalitions = { c1: { id: 'c1', founder: 'p1', members: ['p1', 'p3'], emblem: 'star', description: '' } };
    env.s = withStance(env.s, 'p1|p3', 'alliance');
    win.openSeatCard('p3');
    tap('playercard', { '.dp-act': { seat: 'p3', stance: 'war' } });
    expect(env.orders).toEqual([]);
    expect(env.notes).toContain(t('err.coalition-leaving'));
  });
});
