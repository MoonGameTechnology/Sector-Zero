/**
 * Конверсации — вкладка сообщений: список чатов слева, открытая переписка справа
 * (REFM-15).
 *
 * Каналы двух родов. Групповые (`coalition` / `session` / `global`) собирают всё,
 * адресованное каналу; ключ-место (seat id) — это личка между вами и им, в обе
 * стороны. `GROUP_CHANNELS` — то единственное место, где это различие живёт.
 *
 * Сам журнал сообщений (`sessionMessages`) модулю НЕ принадлежит: им владеет
 * `messageLog.ts` (REFM-214), читает его ещё плавающее окно чата, поэтому он приходит
 * хуком `messages()`. Модуль владеет только тем, что относится к вкладке: какая переписка
 * открыта (`open`/`current`) и как всё это выглядит.
 *
 * Форма REFM: разметка чистая и тестируемая, состояние — значение, DOM не трогается
 * вовсе (вкладку рисует хозяин, вставляя возвращённые строки).
 */
import {
  coalitionOf,
  getOffer,
  getStance,
  offerKey,
  hasMapShareOffer,
  type DiplomaticStance,
  type GameState,
} from '../../packages/shared-core/src/index';
import { treatyHistory } from '../../packages/shared-core/src/state/treaties';
import { treatyCard } from './treatyCards';
import { coalitionChatShown, shownDms } from '../../decisions/diploChats';
import { pingGlyph, type PingMarkerKind } from '../../decisions/pingKind';
import { t } from '../../localization/runtime';
import { esc } from './format';
import { messageTextHtml } from './chatTranslation';

/** Сообщение сессии. `ping` (только коалиция) несёт id провинции → кликабельный
 *  маркер карты; `pingId` (только сеть) — серверный id, чтобы `ping.removed` нашёл
 *  свою строку; `chatId` дедупит живое эхо против реплея при входе. */
export type SessionMsg = {
  at: number;
  from: string;
  to: string;
  text: string;
  sys: boolean;
  ping?: string;
  pingId?: string;
  pingKind?: PingMarkerKind;
  pingExpiresAt?: number;
  chatId?: string;
  coalitionId?: string;
  realAt?: number;
  /** Строка предложения стойки (в личке): пока оно висит, строка — запрос с ответом. */
  offer?: DiplomaticStance;
};

/** Какие поля отметки времени показывать (чат передаёт свои переключатели). */
export type StampOpts = { day?: boolean; time?: boolean; real?: boolean; realAt?: number };

export const COALITION = 'coalition';
export const CH_SESSION = 'session'; // все в этом матче
export const CH_GLOBAL = 'global'; // кросс-сессионное лобби (заглушка до общего сервера)
/** Групповые комнаты против личек — различие, на котором держится маршрутизация. */
export const GROUP_CHANNELS = new Set([COALITION, CH_SESSION, CH_GLOBAL]);

/** Что вкладке нужно от экрана матча. */
export interface ConversationsHost {
  /** Состояние матча (читается заново на каждую отрисовку — оно заменяется, не мутируется). */
  state(): GameState;
  placeName?(id: string): string;
  /** Чьё это место: место, за которое вы играете. */
  me(): string;
  /** Журнал сообщений сессии — им владеет `messageLog.ts` (читает ещё окно чата). */
  messages(): SessionMsg[];
  unread?(seat: string): number;
  history?(key: string, recent: SessionMsg[]): SessionMsg[];
  /** Имя места для показа (уже с фолбэком на id). */
  nameOf(id: string): string;
  /** Места, с которыми вообще возможна дипломатия/переписка. */
  seats(): string[];
  canMessageSeat(id: string): boolean;
  /** Значок и тег места — словарь хоста, общий с ростером дипломатии. */
  seatBadge(id: string): { icon: string; tag: string };
  /** Отметка времени сообщения — форматтер хоста, общий с лентой дипломатии. */
  fmtStamp(at: number, opts?: StampOpts): string;
  /** Политический цвет стороны — тот же, которым покрашена карта. */
  ownerColor(id: string): string;
  /** Висящий обмен картами и ответ на него в ленте личных сообщений. */
  mapOffersHtml(id: string): string;
  /** Ответ на живое предложение в ленте лички: входящее — «принять/отказаться»,
   *  своё — «ждём ответа». Кнопки у окна дипломатии общие с ростером. */
  offerControlsHtml(seat: string, stance: DiplomaticStance, mine: boolean): string;
  /** Подпись стойки на языке игрока. */
  stanceLabel(stance: DiplomaticStance): string;
}

/** Собрать вкладку. Возвращает разметку её частей и управление тем, что открыто. */
export function initConversations(host: ConversationsHost): {
  listHtml: () => string;
  threadHtml: () => string;
  feedInnerHtml: (key?: string) => string;
  messagesOf: (key: string) => SessionMsg[];
  lineHtml: (m: SessionMsg, stamp?: StampOpts) => string;
  coalition: () => string[];
  open: (key: string) => boolean;
  current: () => string;
} {
  let convoOpen = COALITION; // открытая переписка (seat id или групповой канал)

  /** Older sessions can have alliances without an explicit coalition roster. */
  function coalitionMembers(): string[] {
    const me = host.me();
    const state = host.state();
    const coalition = coalitionOf(state, me);
    if (coalition) return coalition.members;
    return [
      me,
      ...host.seats().filter((id) => id !== me && getStance(state, me, id) === 'alliance' && !coalitionOf(state, id)),
    ];
  }
  /** Messages in a conversation: a group channel (coalition / session / global) collects
   *  everything addressed to it; a seat id = the 1:1 DM between you and them (either dir). */
  function convoMessages(key: string): SessionMsg[] {
    const recent = recentMessages(key);
    return host.history?.(key, recent) ?? recent;
  }
  function recentMessages(key: string): SessionMsg[] {
    const me = host.me();
    const sessionMessages = host.messages();
    if (GROUP_CHANNELS.has(key)) return sessionMessages.filter((m) => m.to === key);
    return sessionMessages.filter(
      (m) =>
        !GROUP_CHANNELS.has(m.to) &&
        ((m.from === me && m.to === key) ||
          (m.from === key && m.to === me) ||
          // Служебная строка дипломатии с этим местом (`pushMsg(место, …, true, место)`):
          // предложение, отказ, смена стойки — её место в этой же личке.
          (m.sys && m.from === key && m.to === key)),
    );
  }
  /** COAL-1: висит ли между мной и местом предложение (стойки или обмена картами). */
  function offered(id: string): boolean {
    const s = host.state();
    const me = host.me();
    return (
      !!s.resourceEmbargoes?.[offerKey(me, id)] || !!s.resourceEmbargoes?.[offerKey(id, me)] ||
      treatyHistory(s, me, id).length > 0 ||
      getOffer(s, me, id) !== null ||
      getOffer(s, id, me) !== null ||
      hasMapShareOffer(s, me, id) ||
      hasMapShareOffer(s, id, me)
    );
  }
  /** Канал коалиции есть только у вступившего (`decisions/diploChats.ts`); открытый
   *  без него — уходит на канал сессии. */
  function coalitionShown(): boolean {
    return coalitionChatShown(coalitionMembers().length) || (!!coalitionOf(host.state(), host.me()) && convoMessages(COALITION).length > 0);
  }
  function settleOpen(): void {
    if ((convoOpen === COALITION && !coalitionShown()) ||
        (!GROUP_CHANNELS.has(convoOpen) && !host.canMessageSeat(convoOpen))) convoOpen = CH_SESSION;
  }
  function convoLast(key: string): SessionMsg | undefined {
    const ms = convoMessages(key);
    return ms[ms.length - 1];
  }
  function fromName(id: string): string {
    return id === host.me() ? t('chat.you') : host.nameOf(id);
  }
  /** A chat sender's name. Another live seat's name is clickable — it opens that
   *  player's card (with the diplomacy actions); your own name and system senders
   *  stay plain. */
  function nickHtml(id: string): string {
    const name = esc(fromName(id));
    if (id === host.me() || !host.state().players[id]) return `<b>${name}</b>`;
    return `<b class="dp-nick" data-nickseat="${esc(id)}" title="${t('chat.open-card')}">${name}</b>`;
  }
  /** One message line. A ping renders as a clickable marker that flies the camera.
   *  `stamp` overrides which time fields show (the chat passes its cached toggles);
   *  omitted → the default `Day N · HH:MM` used by the diplomacy feed. */
  function convoLineHtml(m: SessionMsg, stamp?: StampOpts): string {
    const stampTxt = host.fmtStamp(m.at, stamp && { ...stamp, realAt: m.realAt });
    if (m.ping) {
      return (
        `<div class="dp-line ping" data-ping="${esc(m.ping)}"><span class="dp-when">${stampTxt}</span>` +
        `${pingGlyph(m.pingKind)} ${nickHtml(m.from)} ${esc(m.ping)}: ${esc(m.text)}<span class="dp-jump">${t('chat.jump')}</span></div>`
      );
    }
    if (m.sys)
      return `<div class="dp-line sys"><span class="dp-when">${stampTxt}</span>${esc(m.text)}</div>`;
    return `<div class="dp-line${m.from === host.me() ? ' me' : ''}"><span class="dp-when">${stampTxt}</span>${nickHtml(m.from)}<b>:</b> ${m.chatId ? messageTextHtml(m.text) : esc(m.text)}</div>`;
  }
  /** Строка предложения. Живое (висит и это последняя такая строка своей стороны) —
   *  запрос с ответом прямо в переписке; прошлое — просто строка истории. */
  function offerLineHtml(m: SessionMsg | null, seat: string, stance: DiplomaticStance, mine: boolean, live: boolean): string {
    const stamp = m ? `<span class="dp-when">${host.fmtStamp(m.at)}</span>` : '';
    const from = mine ? host.me() : seat;
    const text = m ? esc(m.text) : esc(t('log.diplo.offer.short', { stance: host.stanceLabel(stance) }));
    const ctl = live ? `<span class="dp-offer-ctl">${host.offerControlsHtml(seat, stance, mine)}</span>` : '';
    return `<div class="dp-line offer${mine ? ' me' : ''}${live ? ' live' : ''}">${stamp}<span>${nickHtml(from)}<b>:</b> ${text}</span>${ctl}</div>`;
  }
  function convoFeedInnerHtml(key: string): string {
    const msgs = convoMessages(key);
    const me = host.me();
    const s = host.state();
    const dm = !GROUP_CHANNELS.has(key) && key !== me && !!s.players[key];
    const liveIn = dm ? getOffer(s, key, me) : null;
    const liveOut = dm ? getOffer(s, me, key) : null;
    let lastIn = -1;
    let lastOut = -1;
    msgs.forEach((m, i) => {
      if (!m.offer) return;
      if (m.from === me) lastOut = i;
      else lastIn = i;
    });
    const inShown = liveIn !== null && lastIn >= 0 && msgs[lastIn]?.offer === liveIn;
    const outShown = liveOut !== null && lastOut >= 0 && msgs[lastOut]?.offer === liveOut;
    const lines = msgs.map((m, i) =>
      m.offer && dm
        ? offerLineHtml(m, key, m.offer, m.from === me, (i === lastIn && inShown) || (i === lastOut && outShown))
        : convoLineHtml(m),
    );
    if (dm) {
      const items = lines.map((html, i) => ({ at: msgs[i]!.at, html }));
      for (const row of treatyHistory(s, me, key)) items.push({at: row.at, html: treatyCard(row, me, host.placeName ?? (id => id), host.nameOf(key), s)});
      items.sort((a,b) => a.at - b.at);
      lines.splice(0, lines.length, ...items.map(item => item.html));
    }
    // Предложение без своей строки (журнал сессии не переживает перезагрузку и держит
    // последние 300 строк) всё равно ждёт ответа: запрос встаёт в конец переписки.
    if (liveIn !== null && !inShown) lines.push(offerLineHtml(null, key, liveIn, false, true));
    if (liveOut !== null && !outShown) lines.push(offerLineHtml(null, key, liveOut, true, true));
    if (dm) {
      const maps = host.mapOffersHtml(key);
      if (maps) lines.push(maps);
    }
    if (lines.length) return lines.join('');
    const hint =
      key === COALITION
        ? t('chat.coalition.empty')
        : key === CH_SESSION
          ? t('chat.session.note')
          : t('chat.empty');
    return `<div class="dp-empty">${hint}</div>`;
  }
  /** Left column: the match-wide session channel + the coalition channel pinned on
   *  top, then a DM per participant (most-recently-active first). Selecting one
   *  opens its thread on the right. Session here is what makes the NET chat fully
   *  reachable from a PHONE — the floating chat window is desktop-only. */
  function convoListHtml(): string {
    settleOpen();
    // COAL-1: личка — только с тем, с кем есть переписка или предложение.
    const pending = (id: string) => getOffer(host.state(), id, host.me()) !== null || treatyHistory(host.state(), host.me(), id).some(row => row.to === host.me() && row.status === 'pending');
    const dms = shownDms({
      others: host.seats().filter(host.canMessageSeat),
      open: convoOpen,
      talked: (id) => convoMessages(id).length > 0,
      offered,
    }).sort(
      (a, b) =>
        // чат, где ждут МОЕГО ответа на предложение, — наверху: длинный список его не прячет
        Number(pending(b)) - Number(pending(a)) ||
        (convoLast(b)?.at ?? -1) - (convoLast(a)?.at ?? -1) ||
        host.nameOf(a).localeCompare(host.nameOf(b)),
    );
    const sessLast = convoLast(CH_SESSION);
    const sessPrev = sessLast
      ? esc((sessLast.from === host.me() ? t('chat.you') + ': ' : '') + sessLast.text)
      : t('chat.members', { n: Object.keys(host.state().players).length });
    const sess =
      `<button class="dp-cv coal${convoOpen === CH_SESSION ? ' on' : ''}" data-convo="${CH_SESSION}">` +
      `<span class="dp-cv-ic" style="color:var(--cyan)">△</span>` +
      `<span class="dp-cv-nm">${t('chat.tab.session')}<em>${sessPrev}</em></span></button>`;
    const coal = !coalitionShown()
      ? ''
      : `<button class="dp-cv coal${convoOpen === COALITION ? ' on' : ''}" data-convo="${COALITION}">` +
        `<span class="dp-cv-ic" style="color:var(--amber)">⚡</span>` +
        `<span class="dp-cv-nm">${t('chat.tab.coalition')}<em>${t('chat.members', { n: coalitionMembers().length })}</em></span></button>`;
    const items = dms
      .map((id) => {
        const last = convoLast(id);
        const prev = last
          ? esc(
              (last.from === host.me() ? t('chat.you') + ': ' : '') +
                (last.ping ? pingGlyph(last.pingKind) + ' ' + last.ping : last.text),
            )
          : '—';
        // Входящее предложение ждёт ответа — чат видно в списке сразу, не открывая его.
        const asked = getOffer(host.state(), id, host.me());
        const treaty = treatyHistory(host.state(), host.me(), id).some(row => row.to === host.me() && row.status === 'pending');
        const ask = asked !== null || treaty;
        const unread = host.unread?.(id) ?? 0;
        const dot = unread ? `<span class="dp-unread" role="img" aria-label="${esc(t('win.log.pending.letters', { n: unread }))}"></span>` : '';
        const flag = ask
          ? `<span class="dp-cv-ask" title="${esc(asked ? t('diplo.offer.in', { who: host.nameOf(id), what: host.stanceLabel(asked) }) : t('treaty.pending'))}">●</span>`
          : '';
        return (
          `<button class="dp-cv${convoOpen === id ? ' on' : ''}${ask ? ' ask' : ''}" data-convo="${id}">` +
          `<span class="dp-cv-ic" style="color:${host.ownerColor(id)}">${host.seatBadge(id).icon}</span>` +
          `<span class="dp-cv-nm">${esc(host.nameOf(id))}<em>${prev}</em></span>${flag}${dot}</button>`
        );
      })
      .join('');
    const none = items ? '' : `<div class="dp-cvnone">${t('chat.dm.none')}</div>`;
    return `<div class="dp-cvlist">${sess}${coal}${items}${none}</div>`;
  }
  /** Right column: header, the open conversation's messages, and the composer (with a
   *  ping button in the coalition channel). */
  function convoThreadHtml(): string {
    settleOpen();
    const isCoal = convoOpen === COALITION;
    const dm = !GROUP_CHANNELS.has(convoOpen) && convoOpen !== host.me() && !!host.state().players[convoOpen];
    const title =
      convoOpen === CH_SESSION
        ? t('chat.head.session', { n: Object.keys(host.state().players).length })
        : isCoal
          ? t('chat.head.coalition', { n: coalitionMembers().length })
          : `${host.seatBadge(convoOpen).icon} <button class="dp-nick btn-quiet" data-nickseat="${esc(convoOpen)}" title="${t('chat.open-card')}">${esc(host.nameOf(convoOpen))}</button>${dm ? `<small class="dp-relation">${esc(host.stanceLabel(getStance(host.state(), host.me(), convoOpen)))}</small>` : ''}`;
    const pingBtn = isCoal ? `<button class="dp-ping" title="${t('chat.ping')}">📍</button>` : '';
    // The composer is networked (chat.send relay): dispatchChat routes it — NET sends
    // to the server (rendered from the echo), solo appends locally.
    const compose = `<div class="dp-compose">${pingBtn}<input id="dp-text" maxlength="160" placeholder="${t('chat.input.ph')}" autocomplete="off"><button class="dp-send">▶</button></div>`;
    return (
      `<div class="dp-thread">` +
      // «←» видна только на телефоне: там список чатов и переписка — два экрана.
      `<div class="dp-thhead"><button class="dp-back btn-quiet" aria-label="${t('chat.back')}">←</button><span class="dp-peer">${title}</span>${dm ? `<button type="button" class="dp-diplomacy" data-diplomacy="${esc(convoOpen)}" aria-haspopup="dialog">${t('card.diplomacy')}</button>` : ''}</div>` +
      `<div class="dp-feed" id="dp-feed">${convoFeedInnerHtml(convoOpen)}</div>` +
      compose +
      `</div>`
    );
  }
  return {
    listHtml: convoListHtml,
    threadHtml: convoThreadHtml,
    feedInnerHtml: (key?: string) => convoFeedInnerHtml(key ?? convoOpen),
    messagesOf: convoMessages,
    lineHtml: convoLineHtml,
    coalition: coalitionMembers,
    open: (key: string) => {
      if (!GROUP_CHANNELS.has(key) && !host.canMessageSeat(key)) return false;
      convoOpen = key;
      return true;
    },
    current: () => convoOpen,
  };
}
