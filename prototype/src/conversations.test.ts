import { describe, it, expect, beforeAll } from 'vitest';
import { setLocale } from '../../localization/runtime';
import { newGame } from './game';
import { getStance, pairKey, setOffer, type GameState } from '../../packages/shared-core/src/index';
import {
  initConversations,
  COALITION,
  CH_SESSION,
  CH_GLOBAL,
  GROUP_CHANNELS,
  type SessionMsg,
  type ConversationsHost,
} from './conversations';

// REFM-15: locale pinned RU (see format.test.ts — Node has no browser language, so the
// runtime would fall back to EN and the label assertions would drift).
beforeAll(() => setLocale('ru'));

const msg = (over: Partial<SessionMsg> = {}): SessionMsg => ({
  at: 0,
  from: 'p1',
  to: COALITION,
  text: 'текст',
  sys: false,
  ...over,
});

function hostOf(over: Partial<ConversationsHost> = {}): ConversationsHost {
  const state = newGame();
  const seats = over.seats ?? (() => Object.keys((over.state?.() ?? state).players));
  return {
    state: () => state,
    me: () => 'p1',
    messages: () => [],
    nameOf: (id) => `имя-${id}`,
    seats,
    canMessageSeat: id => id !== 'p1' && seats().includes(id),
    seatBadge: () => ({ icon: '◆', tag: 'tag' }),
    fmtStamp: (at) => `T${at}`,
    ownerColor: () => '#0ff',
    mapOffersHtml: () => '',
    offerControlsHtml: (seat, st, mine) => (mine ? `<i>wait-${st}</i>` : `<i>answer-${seat}-${st}</i>`),
    stanceLabel: (st) => `[${st}]`,
    ...over,
  };
}

describe('конверсации — словарь каналов', () => {
  it('групповые комнаты перечислены явно, личка в них не входит', () => {
    expect(GROUP_CHANNELS.has(COALITION)).toBe(true);
    expect(GROUP_CHANNELS.has(CH_SESSION)).toBe(true);
    expect(GROUP_CHANNELS.has(CH_GLOBAL)).toBe(true);
    expect(GROUP_CHANNELS.has('p2')).toBe(false); // seat id — это личка
  });
});

describe('конверсации — что попадает в переписку', () => {
  const log = [
    msg({ at: 1, from: 'p1', to: COALITION, text: 'коалиции' }),
    msg({ at: 2, from: 'p2', to: CH_SESSION, text: 'всем' }),
    msg({ at: 3, from: 'p1', to: 'p2', text: 'ему' }),
    msg({ at: 4, from: 'p2', to: 'p1', text: 'от него' }),
    msg({ at: 5, from: 'p2', to: 'p3', text: 'чужая личка' }),
  ];
  const conv = () => initConversations(hostOf({ messages: () => log }));

  it('групповой канал собирает адресованное ЕМУ, и только его', () => {
    expect(conv().messagesOf(COALITION).map((m) => m.text)).toEqual(['коалиции']);
    expect(conv().messagesOf(CH_SESSION).map((m) => m.text)).toEqual(['всем']);
  });

  it('личка собирает обе стороны переписки', () => {
    expect(conv().messagesOf('p2').map((m) => m.text)).toEqual(['ему', 'от него']);
  });

  it('чужая личка не видна — это чужая переписка', () => {
    expect(conv().messagesOf('p2').some((m) => m.text === 'чужая личка')).toBe(false);
    expect(conv().messagesOf('p3')).toEqual([]);
  });

  it('групповое сообщение не протекает в личку и наоборот', () => {
    expect(conv().messagesOf('p2').some((m) => m.to === COALITION)).toBe(false);
    expect(conv().messagesOf(COALITION).some((m) => m.to === 'p2')).toBe(false);
  });
});

describe('конверсации — строка сообщения', () => {
  it('своё сообщение помечено как своё, чужое — нет', () => {
    const c = initConversations(hostOf());
    expect(c.lineHtml(msg({ from: 'p1' }))).toContain('dp-line me');
    expect(c.lineHtml(msg({ from: 'p2' }))).not.toContain('dp-line me');
  });

  it('системная строка отдельного вида и без ника', () => {
    const html = initConversations(hostOf()).lineHtml(msg({ sys: true, text: 'связь потеряна' }));
    expect(html).toContain('dp-line sys');
    expect(html).not.toContain('dp-nick');
  });

  it('пинг рисуется кликабельным маркером', () => {
    const html = initConversations(hostOf()).lineHtml(msg({ from: 'p2', ping: 'A1' }));
    expect(html).toContain('dp-jump');
    expect(html).toContain('A1');
  });

  it('текст сообщения экранируется — это ввод живого игрока (CWE-79)', () => {
    const html = initConversations(hostOf()).lineHtml(
      msg({ from: 'p2', text: '<img src=x onerror=alert(1)>' }),
    );
    expect(html).toContain('&lt;img');
    expect(html).not.toContain('<img src=x');
  });

  it('ник живого соседа кликабелен, свой — нет', () => {
    const c = initConversations(hostOf());
    expect(c.lineHtml(msg({ from: 'p2' }))).toContain('dp-nick');
    expect(c.lineHtml(msg({ from: 'p1' }))).not.toContain('dp-nick');
  });

  it('отметка времени берётся у хозяина, а не изобретается заново', () => {
    const c = initConversations(hostOf({ fmtStamp: () => 'ОТМЕТКА' }));
    expect(c.lineHtml(msg({ at: 42 }))).toContain('ОТМЕТКА');
  });
});

describe('конверсации — коалиция', () => {
  it('в коалицию входите вы сами', () => {
    expect(initConversations(hostOf()).coalition()).toContain('p1');
  });

  it('без союзов коалиция — это только вы', () => {
    expect(initConversations(hostOf()).coalition()).toEqual(['p1']);
  });

  it('союзник попадает в коалицию, а НЕ-союзник — нет', () => {
    const state: GameState = newGame();
    // ключ пары строится ядром (`pairKey`), поэтому союз ставим его же функцией
    state.diplomacy = { ...(state.diplomacy ?? {}), [pairKey('p1', 'p2')]: 'alliance' };
    expect(getStance(state, 'p1', 'p2')).toBe('alliance'); // страховка от смены формата ключа
    const members = initConversations(hostOf({ state: () => state })).coalition();
    expect(members).toContain('p2'); // союзник — в коалиции
    expect(members).toContain('p1');
    expect(members).not.toContain('p3'); // с ним союза нет
  });

  it('пакт и мир коалицию НЕ образуют — делится только альянс', () => {
    const state: GameState = newGame();
    state.diplomacy = { ...(state.diplomacy ?? {}), [pairKey('p1', 'p2')]: 'pact' };
    expect(initConversations(hostOf({ state: () => state })).coalition()).not.toContain('p2');
  });
});

describe('конверсации — открытая переписка', () => {
  it('по умолчанию открыт коалиционный канал', () => {
    expect(initConversations(hostOf()).current()).toBe(COALITION);
  });

  it('open() переключает переписку, и лента следует за ней', () => {
    const log = [
      msg({ at: 1, to: COALITION, text: 'коалиции' }),
      msg({ at: 2, from: 'p2', to: 'p1', text: 'личное' }),
    ];
    const c = initConversations(hostOf({ messages: () => log }));
    expect(c.feedInnerHtml()).toContain('коалиции');
    c.open('p2');
    expect(c.current()).toBe('p2');
    expect(c.feedInnerHtml()).toContain('личное');
    expect(c.feedInnerHtml()).not.toContain('коалиции');
  });

  it('лента конкретного канала не зависит от того, что открыто', () => {
    const log = [msg({ at: 1, to: CH_SESSION, text: 'всем' })];
    const c = initConversations(hostOf({ messages: () => log }));
    expect(c.feedInnerHtml(CH_SESSION)).toContain('всем');
  });

  it('пустая переписка читается как пустая, а не как поломка', () => {
    const c = initConversations(hostOf());
    expect(c.feedInnerHtml()).not.toContain('dp-line');
  });
});

describe('конверсации — список и заголовок', () => {
  it('без переписки и союзов в списке только общий канал (COAL-1)', () => {
    const html = initConversations(hostOf()).listHtml();
    expect(html).toContain(`data-convo="${CH_SESSION}"`);
    expect(html).not.toContain(`data-convo="${COALITION}"`);
    expect(html).not.toContain('data-convo="p2"');
    expect(html).toContain('dp-cvnone');
  });

  it('переписка в любую сторону создаёт личку', () => {
    const log = [msg({ from: 'p2', to: 'p1', text: 'привет' })];
    const html = initConversations(hostOf({ messages: () => log })).listHtml();
    expect(html).toContain('data-convo="p2"');
    expect(html).not.toContain('dp-cvnone');
  });

  it('служебная строка дипломатии с местом попадает в его личку', () => {
    const log = [msg({ from: 'p2', to: 'p2', sys: true, text: 'Предложение: Мир' })];
    const c = initConversations(hostOf({ messages: () => log }));
    expect(c.messagesOf('p2')).toHaveLength(1);
    expect(c.listHtml()).toContain('data-convo="p2"');
  });

  it('предложение без слов тоже создаёт личку', () => {
    const state: GameState = newGame();
    state.diplomacyOffers = { 'p2>p1': 'peace' };
    const html = initConversations(hostOf({ state: () => state })).listHtml();
    expect(html).toContain('data-convo="p2"');
  });

  it('канал коалиции появляется только у вступившего', () => {
    const state: GameState = newGame();
    state.diplomacy = { ...(state.diplomacy ?? {}), [pairKey('p1', 'p2')]: 'alliance' };
    expect(initConversations(hostOf({ state: () => state })).listHtml()).toContain(
      `data-convo="${COALITION}"`,
    );
  });

  it('открытый без коалиции канал коалиции уходит на общий', () => {
    const c = initConversations(hostOf());
    c.threadHtml();
    expect(c.current()).toBe(CH_SESSION);
  });

  it('в личке есть дипломатия, в групповом канале — нет', () => {
    const c = initConversations(hostOf());
    expect(c.threadHtml()).not.toContain('data-diplomacy=');
    c.open('p2');
    expect(c.threadHtml()).toContain('data-diplomacy="p2"');
    expect(c.threadHtml()).toContain('dp-relation');
  });

  it('открытая переписка подсвечена в списке', () => {
    const c = initConversations(hostOf());
    c.open('p2');
    expect(c.listHtml()).toContain('data-convo="p2"');
    expect(c.listHtml()).toMatch(/class="dp-cv on" data-convo="p2"/);
  });

  it('себя в списке личек нет — с собой не переписываются', () => {
    expect(initConversations(hostOf()).listHtml()).not.toContain('data-convo="p1"');
  });

  it('имя соседа экранируется в списке (CWE-79)', () => {
    const html = initConversations(
      hostOf({
        nameOf: (id) => (id === 'p2' ? '<img src=x>' : id),
        messages: () => [msg({ from: 'p2', to: 'p1' })],
      }),
    ).listHtml();
    expect(html).toContain('&lt;img');
    expect(html).not.toContain('<img src=x');
  });

  it('в коалиционной ветке есть кнопка пинга, в личке — нет', () => {
    const state: GameState = newGame();
    state.diplomacy = { ...(state.diplomacy ?? {}), [pairKey('p1', 'p2')]: 'alliance' };
    const c = initConversations(hostOf({ state: () => state }));
    expect(c.threadHtml()).toContain('dp-ping');
    c.open('p2');
    expect(c.threadHtml()).not.toContain('dp-ping');
  });

  it('ветка всегда несёт поле ввода и кнопку отправки', () => {
    const html = initConversations(hostOf()).threadHtml();
    expect(html).toContain('id="dp-text"');
    expect(html).toContain('dp-send');
  });
});

describe('конверсации — предложение стойки запросом в личке', () => {
  const offerLine = (from: string, to: string, offer: 'peace' | 'pact', at = 1): SessionMsg =>
    msg({ at, from, to, text: `Предложение: ${offer}`, sys: true, offer });

  it('висящее входящее — строка с ответом; ответили — строка истории без кнопок', () => {
    const state: GameState = newGame();
    const log = [offerLine('p2', 'p2', 'peace')];
    const c = initConversations(hostOf({ state: () => state, messages: () => log }));
    setOffer(state, 'p2', 'p1', 'peace');
    expect(c.feedInnerHtml('p2')).toContain('answer-p2-peace');
    expect(c.feedInnerHtml('p2')).toContain('dp-line offer live');
    state.diplomacyOffers = {};
    expect(c.feedInnerHtml('p2')).not.toContain('answer-');
    expect(c.feedInnerHtml('p2')).toContain('Предложение: peace');
  });

  it('своё висящее — «ждём ответа» в моей строке', () => {
    const state: GameState = newGame();
    setOffer(state, 'p1', 'p2', 'pact');
    const log = [offerLine('p1', 'p2', 'pact')];
    const html = initConversations(hostOf({ state: () => state, messages: () => log })).feedInnerHtml('p2');
    expect(html).toContain('wait-pact');
    expect(html).toContain('dp-line offer me live');
  });

  it('кнопки только у ПОСЛЕДНЕЙ строки, и только если она про то же, что висит', () => {
    const state: GameState = newGame();
    setOffer(state, 'p2', 'p1', 'pact');
    const log = [offerLine('p2', 'p2', 'pact', 1), offerLine('p2', 'p2', 'peace', 2)];
    const html = initConversations(hostOf({ state: () => state, messages: () => log })).feedInnerHtml('p2');
    // последняя строка — про мир, а висит пакт: обе строки — история, запрос встаёт в конец
    expect(html.match(/answer-p2-pact/g)).toHaveLength(1);
    expect(html.indexOf('answer-p2-pact')).toBeGreaterThan(html.indexOf('Предложение: peace'));
  });

  it('предложение без строки в журнале (перезагрузка) всё равно ждёт ответа в конце', () => {
    const state: GameState = newGame();
    setOffer(state, 'p2', 'p1', 'peace');
    const html = initConversations(hostOf({ state: () => state })).feedInnerHtml('p2');
    expect(html).toContain('answer-p2-peace');
    expect(html).toContain('[peace]');
    expect(html).not.toContain('dp-empty');
  });

  it('в групповом канале строк-запросов не бывает', () => {
    const state: GameState = newGame();
    setOffer(state, 'p2', 'p1', 'peace');
    const html = initConversations(hostOf({ state: () => state })).feedInnerHtml(COALITION);
    expect(html).not.toContain('answer-');
  });
});

describe('конверсации — список чатов', () => {
  it('чат, где ждут моего ответа на предложение, — первым среди личек и с меткой', () => {
    const state: GameState = newGame();
    state.players.p3 = { ...structuredClone(state.players.p2!), id: 'p3' };
    const log = [msg({ at: 5, from: 'p1', to: 'p3', text: 'свежее' })];
    setOffer(state, 'p2', 'p1', 'peace');
    const host = hostOf({ state: () => state, messages: () => log, seats: () => ['p1', 'p2', 'p3'] });
    const html = initConversations(host).listHtml();
    expect(html.indexOf('data-convo="p2"')).toBeLessThan(html.indexOf('data-convo="p3"'));
    expect(html).toContain('dp-cv ask');
    expect(html.match(/dp-cv-ask/g)).toHaveLength(1);
  });

  it('у переписки есть «←» к списку (видна только на телефоне)', () => {
    expect(initConversations(hostOf()).threadHtml()).toContain('class="dp-back');
  });
});
