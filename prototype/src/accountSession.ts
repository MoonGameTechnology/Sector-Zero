import { askRoomPassword } from './roomPassword';
/**
 * Сессия аккаунта — у одного владельца (REFM-215): проба режима сервера, запись и токен
 * сессии, вход-или-регистрация, билет на место, просьба войти и чистка адреса после захвата.
 *
 * Режим {@link authMode} и билет текущего дозвона жили `let`'ами в `main.ts`. Режим пишет
 * только {@link probeAuthMode}, а `main.ts` читает его как живую привязку (`export let`):
 * присвоить мимо владельца не даст компилятор. Билет снаружи не виден вовсе — его кладёт
 * {@link holdJoinToken} и забирает {@link takeJoinToken}, ровно один раз.
 *
 * Строка статуса и сообщения игроку живут в `main.ts`, карточка входа и её пароль — у
 * страниц входа (`signInPages.ts`), которые сами импортируют сессию; модуль получает их
 * хуками {@link initAccountSession} — импорт оттуда был бы циклом.
 *
 * With AUTH on the server, the playable path runs the full account flow: the nick
 * is a LOGIN, a password guards it, and joining goes register/login → session JWT →
 * GET /matches/:id/join → short-lived join token → WS `?token=`. The client
 * self-configures from GET /auth/status; without accounts the nick+ticket handshake
 * stays exactly as before. The password is never persisted — only the session JWT
 * (a revocable, expiring credential) lands in localStorage, keyed per server.
 */
import { t } from '../../localization/runtime';
import { passwordFrom, registerExtra } from '../../decisions/authRequest';
import {
  authOutcome,
  registrationOutcome,
  validLogin,
  validLoginPassword,
  type AuthOutcome,
} from '../../decisions/authRules';
import {
  dropsSession,
  joinOutcome,
  joinQuery,
  parseJoinPass,
  type JoinOutcome,
} from '../../decisions/joinRules';
import { settledAddress } from '../../decisions/matchAddress';
import { httpBase } from '../../decisions/matchQuery';
import {
  anyToken,
  clearSession,
  readSession,
  saveSession,
  tokenFor,
  type SessionRec,
} from '../../decisions/sessionStore';
import { resumeOutcome, type ResumeOutcome } from '../../decisions/sessionResume';
import { authStatusUrl, identityMode, type IdentityMode } from './identityProbe';
import { createPendingJoin } from './pendingJoin';
import { getPlatform } from './platform/host';
import { loginEvent, type LoginResult } from '../../decisions/sessionAnalytics';

/** PTM-1.2: исход попытки войти — в аналитику (правила — `sessionAnalytics.ts`). */
function reportLogin(result: LoginResult): void {
  const { event, props } = loginEvent(result);
  getPlatform().analytics.emit(event, props);
}

/** Что сессии нужно от игры: строка статуса и лента из `main.ts`, карточка входа — со
 *  страниц входа (`signInPages.ts`). */
export interface AccountSessionHost {
  /** Notify optional foreground observation after a session changes. */
  sessionChanged?(): void;
  /** Строка статуса экрана подключения: почему не пустили. */
  status(text: string): void;
  note(text: string): void;
  /** Пароль, набранный на приветственной карточке. */
  welcomePassword(): string;
  /** Показать карточку входа; сервер известен — с позывным и строкой пароля. */
  showSignIn(srv: { nick?: string } | null): void;
}

let game: AccountSessionHost;
export function notifySessionChanged(): void { game?.sessionChanged?.(); }

/** Причина отказа во входе в матч → ключ подписи. Текст живёт в /localization. */
const JOIN_REASON: Record<Exclude<JoinOutcome, 'ok'>, string> = {
  'session-expired': 'acc.session-expired',
  'entry-closed': 'acc.join-closed',
  'not-rostered': 'corp.combat.not-rostered',
  'seats-full': 'acc.seats-full',
  'house-unavailable': 'acc.house-unavailable',
  failed: 'acc.join-failed',
};

/** Причина отказа → ключ подписи в статусной строке. Текст живёт в /localization. */
const AUTH_REASON: Record<AuthOutcome, string> = {
  'age-required': 'welcome.age-required',
  ok: 'acc.created',
  created: 'acc.created',
  'wrong-password': 'acc.bad-pass',
  'mail-taken': 'acc.mail-taken',
  'password-rule': 'acc.pass.rule',
  'nickname-blocked': 'acc.nick.blocked',
  'rate-limited': 'acc.rate-limited',
  'register-refused': 'acc.register-refused',
  'login-refused': 'acc.login-refused',
};

export type SessionFailure = Exclude<AuthOutcome, 'ok' | 'created'> | 'nick-rule' | 'pass-rule' | 'server-down';

/** A form owns its errors and ignores replies for values it has already changed. */
export interface SessionFeedback {
  /** The original screen is still active; field edits alone do not cancel it. */
  isActive(): boolean;
  /** Error feedback still refers to the values currently shown. */
  isCurrent(): boolean;
  reject(reason: SessionFailure, key: string): void;
}

// Что сервер сказал про аккаунты. НЕ булево: «не знаю» (проба ещё не спрошена или не
// дошла) обязано отличаться от «аккаунтов нет» — иначе незнание читается как разрешение
// (`joinLanding`, правило 5). До ответа сервера — именно «не знаю».
export let authMode: IdentityMode = 'unknown';
/** The join token for the CURRENT dial attempt (auth mode) — consumed by connect(). */
let pendingJoinToken: string | null = null;
/** When a join is attempted without a stored session, we show the welcome card; this
 *  holds the match AND the seat/faction the player already chose, so the sign-in can
 *  resume the join in full. `take()` reads and forgets in one step — see
 *  `pendingJoin.ts` (REFM-51) for why that matters. */
export const pendingJoinAfterAuth = createPendingJoin();

/** Поднять сессию: хуки игры. Зовётся из `main.ts` один раз, до загрузочного блока. */
export function initAccountSession(host: AccountSessionHost): void {
  game = host;
}

// Хранилище сессии — в `sessionStore.ts` (REFM-46): там же три правила, каждое из
// которых стоит за конкретной неприятностью — токен привязан к ПОЗЫВНОМУ (семейный
// ноутбук), ключ включает адрес сервера, пароль не хранится никогда.
export function sessionRecord(base: string): SessionRec | null {
  return readSession(localStorage, base);
}
/** The cached session token for ANY identity on this server (best-effort reads:
 *  arsenal refresh, redial). Auth-critical paths use ensureSession, which checks
 *  the login matches. */
export function sessionToken(base: string): string | null {
  return anyToken(localStorage, base);
}

/**
 * «Запомнить вход» (AC-0.2): продлить сохранённую сессию ЭТОГО позывного. Что значит ответ —
 * `sessionResume.ts`: живая заменяется продлённой, мёртвая стирается, при «не знаю» запись
 * остаётся как была. `null` — у позывного сохранённой сессии нет, спрашивать нечего.
 *
 * Пока запрос летел, игрок мог войти под другим именем или выйти: запись трогаем, только
 * если в ней всё ещё тот токен, который продлевали, — иначе это уже чужое решение, и
 * отвечаем «не знаю».
 */
export async function resumeSession(base: string, login: string): Promise<ResumeOutcome['kind'] | null> {
  const token = tokenFor(localStorage, base, login);
  if (!token) return null;
  let reply: { status: number; body: unknown } | null = null;
  try {
    const res = await fetch(`${httpBase(base)}/auth/refresh`, {
      method: 'POST', headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    });
    reply = { status: res.status, body: await res.json().catch(() => null) };
  } catch { /* до сервера не дошли — «не знаю» */ }
  const outcome = resumeOutcome(reply);
  const rec = readSession(localStorage, base);
  if (rec?.token !== token) return 'unknown';
  if (outcome.kind === 'live') saveSession(localStorage, base, { login: rec.login, token: outcome.token });
  if (outcome.kind === 'gone') clearSession(localStorage, base);
  if (outcome.kind !== 'unknown') notifySessionChanged();
  return outcome.kind;
}

/** Acknowledged server logout; null means a newer session superseded this request. */
export async function signOutEverywhere(base: string): Promise<boolean | null> {
  const token = sessionToken(base);
  if (token) {
    try {
      const response = await fetch(`${httpBase(base)}/auth/logout`, {
        method: 'POST', headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (sessionToken(base) !== token) return null;
      if (response.status !== 204 && response.status !== 401) return false;
    } catch { return sessionToken(base) === token ? false : null; }
  }
  clearSession(localStorage, base);
  notifySessionChanged();
  pendingJoinToken = null;
  return true;
}

/** Probe the server's identity mode. */
export async function probeAuthMode(base: string): Promise<IdentityMode> {
  // Что означает ответ пробы — `identityProbe.ts` (REFM-154): ответ «не 2xx» это не
  // беда, а «аккаунтов тут нет» (игру часто открывают с обычной раздачи файлов); тело
  // разбирают только у 2xx (голый `res.json()` на HTML-404 бросал SyntaxError в
  // консоль); не дошли до сервера — считаем режим позывных, вход и так выдаст
  // настоящую ошибку. Режим аккаунтов включает ровно живое «да».
  authMode = await identityMode(() => fetch(authStatusUrl(base)));
  // Возвращаем то же самое, что положили: после `await` компилятор не видит присвоения
  // модульной переменной и сужает её до начального «не знаю», а читать её сразу после
  // пробы нужно именно здесь.
  return authMode;
}

/** A valid session JWT for this server, or null (with the status line explaining).
 *  Only the registration form supplies the edition the player accepted. Login and
 *  automatic session recovery must never create an account. */
export async function ensureSession(
  base: string,
  login: string,
  passwordArg?: string,
  registration?: { terms: string; ageConfirmed: true; email?: string; portrait?: number; vkTicket?: string; emailTicket?: string; emailCode?: string },
  feedback?: SessionFeedback,
): Promise<string | null> {
  const reject = (reason: SessionFailure, key: string): void => {
    if (feedback) {
      if (feedback.isCurrent()) feedback.reject(reason, key);
    } else game.status(t(key));
  };
  // Automatic resume can reuse only OUR OWN cached session. An explicit password
  // (including an empty one) means a submitted form and must be checked below.
  const mine = tokenFor(localStorage, base, login);
  if (passwordArg === undefined && mine) return mine;
  const startingSession = readSession(localStorage, base);
  const canComplete = (): boolean => {
    if (!feedback) return true;
    const currentSession = readSession(localStorage, base);
    return feedback.isActive()
      && currentSession?.login === startingSession?.login
      && currentSession?.token === startingSession?.token;
  };
  // Правила логина и пароля — в `authRules.ts` (REFM-47): зеркало серверных, чтобы
  // игрок увидел ПРИЧИНУ, а не сухой одинаковый отказ.
  if (!validLogin(login)) {
    reportLogin('nick-rule');
    reject('nick-rule', 'acc.nick.rule');
    return null;
  }
  // Откуда берётся пароль — `authRequest.ts` (REFM-156, правила 1–2): с приветственной
  // карточки, а явно переданный не перебивается ею даже пустой — он обязан дойти до
  // проверки и получить внятную причину.
  const password = passwordFrom(passwordArg, game.welcomePassword());
  if (!validLoginPassword(password)) {
    reportLogin('pass-rule');
    reject('pass-rule', 'acc.login-pass.rule');
    return null;
  }
  const call = async (
    path: string,
    extra: Record<string, string | number | boolean | undefined> = {},
  ): Promise<{ status: number; token?: string; error?: string }> => {
    const res = await fetch(`${httpBase(base)}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ login, password, ...extra }),
    });
    const body = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
    return { status: res.status, token: body.token, error: body.error };
  };
  try {
    const reply = registration
      ? await call('/auth/register', { ...registerExtra(registration.email), emailTicket: registration.emailTicket, emailCode: registration.emailCode, ...(registration.vkTicket ? { vkTicket: registration.vkTicket } : {}), acceptedTerms: registration.terms, ageConfirmed: registration.ageConfirmed, ...(registration.portrait === undefined ? {} : { portrait: registration.portrait }) })
      : await call('/auth/login');
    if (!canComplete()) return null;
    // Keep a successfully created account if a field was edited while the POST was in flight.
    if (feedback && !(registration && reply.token) && !feedback.isCurrent()) return null;
    if (registration && reply.error === 'E_REGISTRATION_CODE') {
      reject('register-refused', 'registration.need-code');
      return null;
    }
    if (registration?.vkTicket && reply.error === 'E_VK_AUTH') {
      reject('register-refused', 'auth.vk.failed');
      return null;
    }
    if (registration && reply.error === 'E_AGE_REQUIRED') {
      reject('register-refused', 'welcome.age-required');
      return null;
    }
    if (registration && reply.error === 'E_TERMS_VERSION') {
      reject('register-refused', 'welcome.terms-outdated');
      return null;
    }
    const outcome = registration ? registrationOutcome(reply)
      : reply.status === 401 ? 'wrong-password' : authOutcome(reply);
    const token = reply.token;
    reportLogin(token ? (outcome === 'created' ? 'created' : 'ok') : outcome);
    if (token) {
      saveSession(localStorage, base, { login, token });
      notifySessionChanged();
      if (outcome === 'created') game.note('✔ ' + t('acc.created'));
      return token;
    }
    reject(outcome as SessionFailure, AUTH_REASON[outcome]);
    return null;
  } catch {
    reportLogin('server-down');
    reject('server-down', 'acc.server-down');
    return null;
  }
}

/** Exchange the session for a seat + join token. Клиент запоминает токен для
 *  немедленного коннекта; протухший (15 мин TTL) реконнект просто запрашивает
 *  новый — сессия живёт днями. 401 ⇒ сессия истекла: чистим её и просим пароль. */
export async function fetchJoinToken(
  base: string,
  matchId: string,
  session: string,
  slot?: string,
  faction?: string,
  scientists?: readonly string[],
): Promise<{ token: string; playerId: string } | null> {
  const startingToken = sessionToken(base);
  if (startingToken !== null && startingToken !== session) return null;
  const current = (): boolean => sessionToken(base) === startingToken;
  try {
    // REL-7: pass ?slot= to request a specific seat; ?faction= to override the
    // seat's default faction (BF-30: faction decoupled from start point).
    // Сборку запроса и разбор ответа держит `joinRules.ts` (REFM-48) — там же
    // правило «401 стирает сессию», без которого клиент вечно стучится в дверь
    // просроченным пропуском.
    let res = await fetch(
      `${httpBase(base)}/matches/${encodeURIComponent(matchId)}/join${joinQuery(slot, faction, scientists)}`,
      {
        headers: { authorization: `Bearer ${session}` },
      },
    );
    if (!current()) return null;
    let body = await res.json().catch(() => null) as { error?: unknown } | null;
    if (res.status === 403 && body?.error === 'E_ROOM_PASSWORD') {
      const password = await askRoomPassword();
      if (!current() || !password) return null;
      res = await fetch(`${httpBase(base)}/matches/${encodeURIComponent(matchId)}/join${joinQuery(slot, faction, scientists)}`, {
        method: 'POST', headers: { authorization: `Bearer ${session}`, 'content-type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      body = await res.json().catch(() => null);
    }
    if (!current()) return null;
    if (res.status === 403 && body?.error === 'E_ROOM_PASSWORD') { game.status(t('err.room-password')); return null; }
    const outcome = joinOutcome(res.status, body?.error);
    if (outcome !== 'ok') {
      if (dropsSession(outcome)) {
        clearSession(localStorage, base);
        notifySessionChanged();
      }
      game.status(t(JOIN_REASON[outcome]));
      return null;
    }
    return current() ? parseJoinPass(body) : null;
  } catch {
    if (current()) game.status(t('acc.server-down'));
    return null;
  }
}

/** Билет получен — отдать его ближайшему дозвону. Кладёт вызывающий, а не
 *  {@link fetchJoinToken}: пока билет шёл по сети, игрок мог выйти, и такой билет
 *  класть нельзя (дозвон проверяет это между получением и выдачей, REFM-205). */
export function holdJoinToken(token: string): void {
  pendingJoinToken = token;
}
/** Билет этого дозвона — и забыть его: one dial per token fetch — a reconnect mints a
 *  fresh one. */
export function takeJoinToken(): string | null {
  const token = pendingJoinToken;
  pendingJoinToken = null;
  return token;
}

/**
 * Захват состоялся — свести строку к адресу партии (ADDR-2 + ADDR-3).
 *
 * В строке остаётся АДРЕС ПАРТИИ (`/game/<id>`), а не просьба занять место: именно её
 * игрок копирует и отдаёт другому, и именно она попадает в закладку. Со `slot`/`faction`
 * внутри отданная ссылка навязывала бы получателю чужой выбор — место ему сервер не
 * отдаст (резолвер откатится на свободное), а вот дом отдаст: для него это НОВЫЙ захват.
 * Чистим ПОСЛЕ захвата, а не до: пока вход не удался, параметры ещё нужны — игрок может
 * уйти логиниться и вернуться доигрывать заход. Тот же приём, что у `?reset=<token>`.
 *
 * `replaceState`, а не `pushState`: аппаратный Back в APK завязан на `history.back()`
 * (см. блок про сигнальную запись в `main.ts`), и лишняя запись в истории превратила бы
 * первый Back из выхода в возврат на то же место.
 */
export function claimDone(matchId: string): void {
  try {
    const settled = settledAddress(location.href, matchId);
    if (settled !== location.href) history.replaceState(null, '', settled);
  } catch {
    /* history/URL недоступны (не браузер) — чистить нечего */
  }
}

/**
 * Отправить игрока на карточку входа, ЗАПОМНИВ его просьбу вступить (`joinGate.ts`,
 * правило 1): после успешного входа `welcomeSignIn` доиграет её сам. Строка пароля
 * показывается только при известном сервере (правило 2) — `srv === null` значит «сначала
 * выбери, куда входишь».
 */
export function askSignIn(
  id: string,
  slot: string | undefined,
  faction: string | undefined,
  srv: { nick?: string } | null,
  scientists: readonly string[] = [],
): void {
  pendingJoinAfterAuth.remember(id, slot, faction, scientists);
  game.showSignIn(srv);
}

/** A 202 means queued, never that all backups have already been erased. */
export async function requestAccountDeletion(base: string, password: string): Promise<'pending' | 'failed' | 'password' | 'unavailable' | 'superseded'> {
  const token = sessionToken(base);
  if (!token || !validLoginPassword(password)) return 'password';
  try {
    const key = `vd.deletion.${httpBase(base)}`;
    const session = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))), n => n.toString(16).padStart(2, '0')).join('');
    if (sessionToken(base) !== token) return 'superseded';
    let old: { session?: unknown; requestId?: unknown } | null = null;
    try { old = JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { /* A damaged retry record is not a deletion gate. */ }
    const requestId = old?.session === session && typeof old.requestId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(old.requestId) ? old.requestId : crypto.randomUUID();
    localStorage.setItem(key, JSON.stringify({ session, requestId }));
    const response = await fetch(`${httpBase(base)}/auth/delete-account`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ password, confirm: 'DELETE', requestId }), signal: AbortSignal.timeout(15_000),
    });
    if (sessionToken(base) !== token) return 'superseded';
    if (response.status === 401) return 'password';
    if (response.status === 503) return 'unavailable';
    if (response.status !== 202) return 'failed';
    const body = await response.json() as { status?: unknown; requestId?: unknown };
    if (sessionToken(base) !== token) return 'superseded';
    if (body.status !== 'pending' || body.requestId !== requestId) return 'failed';
    clearSession(localStorage, base);
    localStorage.removeItem(key);
    pendingJoinToken = null;
    notifySessionChanged();
    return 'pending';
  } catch { return sessionToken(base) === token ? 'failed' : 'superseded'; }
}

/** Replace only the session that authorized this password change. */
export async function requestPasswordChange(base: string, currentPassword: string, newPassword: string):
  Promise<'changed' | 'password' | 'policy' | 'unchanged' | 'limited' | 'superseded' | 'failed'> {
  const session = sessionRecord(base);
  if (!session || !validLoginPassword(currentPassword)) return 'password';
  try {
    const response = await fetch(`${httpBase(base)}/auth/change-password`, {
      method: 'POST',
      headers: { authorization: `Bearer ${session.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword }),
      signal: AbortSignal.timeout(15_000),
    });
    const payload = await response.json().catch(() => null) as {
      login?: unknown; token?: unknown; error?: unknown;
    } | null;
    if (sessionToken(base) !== session.token) return 'superseded';
    if (response.status === 401 || response.status === 409) return 'password';
    if (response.status === 429) return 'limited';
    if (response.status === 400 && payload?.error === 'E_PASSWORD_POLICY') return 'policy';
    if (response.status === 400 && payload?.error === 'E_PASSWORD_UNCHANGED') return 'unchanged';
    if (response.status !== 200 || payload?.login !== session.login ||
        typeof payload.token !== 'string' || !payload.token) return 'failed';
    saveSession(localStorage, base, { login: session.login, token: payload.token });
    pendingJoinToken = null;
    notifySessionChanged();
    return 'changed';
  } catch {
    return sessionToken(base) === session.token ? 'failed' : 'superseded';
  }
}
