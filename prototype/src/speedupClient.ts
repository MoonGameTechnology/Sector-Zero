import { isPrivateMatch } from '../../packages/protocol/src/privateMatch';
import { stockCardName } from './stockCardName';
import { MATCH_PURCHASES_ENABLED } from '../../packages/protocol/src/matchPurchases';
/**
 * Платные приказы сетевой партии (TEC-3.2, TEC-4): ускорение очереди
 * (`POST /matches/:id/speedup`) и покупка ресурса (`POST /matches/:id/resources`), их повтор.
 *
 * Правило, ради которого модуль существует: **номер запроса живёт до окончательного ответа.**
 * Сервер списывает ◆ под этот номер, а если ответ потерялся (503, обрыв, закрыли вкладку),
 * повтор ТЕМ ЖЕ номером не спишет второй раз, а узнает итог. Поэтому номер пишется в
 * хранилище до отправки и стирается только окончательным ответом; неразрешённый запрос
 * отправляется снова при следующем входе в эту партию, раньше любого нового.
 *
 * Сессию аккаунта даёт хаб (`setSpeedupAuth`), чтобы здесь не было второй копии правила
 * «когда вкладка имеет право ходить в сеть» (`decisions/hubAuth.ts`).
 */
import type { QueueRef } from '../../packages/shared-core/src/index';
import { speedupAnswerFinal, type CardStock } from '../../decisions/speedupOffer';
import { refusalText } from '../../decisions/refusalText';
import { t } from '../../localization/runtime';
import { serverMatchId } from './netSession';
import { readLocal, writeLocal } from './localStore';
import { queueNotice } from './toastStack';
import { fmtEta } from './format';
import { detach } from './detach';

type Auth = { base: string; token: string };
type AuthorizedBase = () => Promise<Auth | null>;
type WalletChanged = (auth: Auth, balance: unknown) => void;

/** Платный приказ партии: ускорение очереди или покупка ресурса (TEC-4) — у сервера один
 *  журнал ◆ и один бюджет на оба, поэтому и здесь одна очередь запроса. */
interface Pending {
  requestId: string;
  path: 'speedup' | 'resources' | 'card';
  /** Тело запроса без номера. */
  body: Record<string, unknown>;
  /** Duration shown in the receipt, in real hours for a paid queue. */
  hours: number;
}

let authorized: AuthorizedBase | null = null;
let walletChanged: WalletChanged | undefined;
let inFlight = false;
const resumed = new Set<string>();
/** The tab's own copy: storage may refuse writes, and the request still must not be lost. */
const memory = new Map<string, Pending>();
const RETRY_MS = [1000, 3000];

/** Хаб предоставляет авторизацию и перечитывает кошелёк после расчёта за приказ. */
export function setSpeedupAuth(fn: AuthorizedBase, onWalletChanged?: WalletChanged): void {
  authorized = fn;
  walletChanged = onWalletChanged;
}

const key = (matchId: string): string => `void.speedup.pending:${matchId}`;

function readPending(matchId: string): Pending | null {
  try {
    const raw = readLocal(key(matchId));
    const p = raw ? (JSON.parse(raw) as Pending) : null;
    if (
      p &&
      typeof p.requestId === 'string' &&
      typeof p.hours === 'number' &&
      (p.path === 'speedup' || p.path === 'resources' || p.path === 'card') &&
      p.body &&
      typeof p.body === 'object'
    )
      return p;
  } catch {
    /* a broken record reads as none; the tab's copy may still hold it */
  }
  return memory.get(matchId) ?? null;
}

function writePending(matchId: string, p: Pending | null): void {
  if (p) memory.set(matchId, p);
  else memory.delete(matchId);
  writeLocal(key(matchId), p ? JSON.stringify(p) : '');
}

/** Карточки аккаунта (TEC-6): что лежит в инвентаре. Читаются при входе в партию и после
 *  каждого окончательного ответа на карточку; пока не прочитаны — их нет, кнопок карточек тоже,
 *  а панель подхватит их при следующей перерисовке. */
let cards: CardStock[] = [];

export function cardStock(): readonly CardStock[] {
  return cards;
}

let inventoryRead: { match: string; result: Promise<boolean> } | undefined;

/** Share the inventory read on entry and when a resource popup opens. A redemption
 * starts a fresh read so an older response cannot restore the spent card. */
export function refreshCardStock(afterSpend = false): Promise<boolean> {
  const match = serverMatchId();
  if (!match) return Promise.resolve(false);
  if (!afterSpend && inventoryRead?.match === match) return inventoryRead.result;
  const result = load();
  inventoryRead = { match, result };
  async function load(): Promise<boolean> {
    try {
      const auth = await authorized?.();
      if (!auth) return false;
      const res = await fetch(`${auth.base}/meta-economy/me`, { headers: { authorization: `Bearer ${auth.token}` } });
      if (!res.ok) return false;
      const view = (await res.json()) as { materials: Array<{ id: string; tradable: number; soulbound: number; card?: Pick<CardStock, 'kind' | 'hours' | 'resource' | 'units'> }> };
      if (serverMatchId() !== match) return false;
      if (inventoryRead?.result !== result) return inventoryRead?.result ?? false;
      cards = view.materials.filter(m => m.card)
        .map(m => ({ id: m.id, ...m.card!, count: m.tradable + m.soulbound }));
      return true;
    } catch {
      return false;
    }
  }
  detach('card inventory', result.then(() => { if (inventoryRead?.result === result) inventoryRead = undefined; }));
  return result;
}

/** Resolve an interrupted order even after new purchases have been suspended. */
export function resumeMatchPurchases(entering = false): void {
  const matchId = serverMatchId();
  if (!matchId) return;
  if (entering) cards = [];
  if (!entering && resumed.has(matchId)) return;
  resumed.add(matchId);
  detach('cards', refreshCardStock());
  if (readPending(matchId)) setTimeout(() => detach('speedup resume', send(matchId)), 0);
}

export function cardsAvailable(): boolean {
  resumeMatchPurchases();
  const matchId = serverMatchId();
  return !!matchId && !isPrivateMatch(matchId);
}

export function speedupPaid(): boolean {
  resumeMatchPurchases();
  return MATCH_PURCHASES_ENABLED && !!serverMatchId();
}

async function post(matchId: string, p: Pending): Promise<{ status: number; body: Record<string, unknown>; auth?: Auth }> {
  const auth = await authorized?.();
  if (!auth) return { status: 401, body: { error: 'E_AUTH' } };
  try {
    const res = await fetch(`${auth.base}/matches/${encodeURIComponent(matchId)}/${p.path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${auth.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: p.requestId, ...p.body }),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, body, auth };
  } catch {
    return { status: 0, body: {} };
  }
}

function report(p: Pending, answer: { status: number; body: Record<string, unknown> }): void {
  const { body } = answer;
  if (answer.status === 200) {
    const n = Number(body.sovereigns);
    queueNotice(
      p.path === 'card'
        ? t('speedup.card.done', { card: stockCardName(String(p.body.cardId), p.hours, cards.find(c => c.id === p.body.cardId)?.resource) })
        : p.path === 'resources'
          ? t('rescard.buy.done', { n })
          : p.body.finish ? t('speedup.applied', { n }) : t('speedup.done', { time: fmtEta(p.hours), n }),
    );
    return;
  }
  const code = typeof body.error === 'string' ? body.error : 'E_NETWORK';
  const why = code === 'E_AUTH' ? t('speedup.sign-in') : refusalText(code);
  queueNotice(typeof body.refunded === 'number' ? `${why} · ${t('speedup.refunded', { n: body.refunded })}` : why);
}

/** Отправить запрос партии, пока он не получит окончательный ответ (или не кончатся попытки). */
async function send(matchId: string): Promise<void> {
  if (inFlight) return;
  inFlight = true;
  try {
    for (let attempt = 0; ; attempt++) {
      const p = readPending(matchId);
      if (!p) return;
      const answer = await post(matchId, p);
      if (speedupAnswerFinal(answer.status)) {
        writePending(matchId, null);
        report(p, answer);
        if (p.path === 'card') detach('cards', refreshCardStock(true));
        else if (answer.auth && (
          typeof answer.body.balance === 'number' ||
          (answer.status === 200 && Number(answer.body.sovereigns) > 0) ||
          Number(answer.body.refunded) > 0 || answer.body.error === 'E_SOVEREIGNS'
        )) walletChanged?.(answer.auth, answer.body.balance);
        return;
      }
      if (answer.status === 401) {
        queueNotice(t('speedup.sign-in'));
        return;
      }
      if (attempt >= RETRY_MS.length) {
        queueNotice(t('speedup.pending'));
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS[attempt]));
    }
  } finally {
    inFlight = false;
  }
}

/** Отправить платный приказ. Пока прежний запрос не разрешён, новый не начинается: сначала
 *  дошлётся прежний. Без сессии новый запрос не заводится. */
function request(path: Pending['path'], body: Record<string, unknown>, hours: number): void {
  const matchId = serverMatchId();
  if ((path !== 'card' && !MATCH_PURCHASES_ENABLED) || !matchId || inFlight) return;
  detach(
    path,
    (async () => {
      if (!readPending(matchId)) {
        if (!(await authorized?.())) {
          queueNotice(t('speedup.sign-in'));
          return;
        }
        if (inFlight || serverMatchId() !== matchId) return;
        writePending(matchId, { requestId: crypto.randomUUID(), path, body, hours });
      }
      await send(matchId);
    })(),
  );
}

/** Ускорить очередь `ref` на `hours` игровых часов. */
export function requestSpeedup(ref: QueueRef, hours: number, maxPrice?: number, rate = 1, finish = false): void {
  request('speedup', { ...ref, hours, ...(maxPrice !== undefined ? { maxPrice } : {}), ...(finish ? { finish } : {}) }, hours / rate);
}

/** Купить ресурс на `hours` эталонных часов (TEC-4). */
export function requestResources(resource: string, hours: number): void {
  request('resources', { resource, hours }, hours);
}

/** Применить карточку `cardId` (TEC-6): к очереди `ref` или к ресурсу `resource`. */
export function requestCard(cardId: string, target: QueueRef | { resource: string }, hours: number): void {
  request('card', { cardId, ...target }, hours);
}
