export * from './leaderboard';
export * from './cardWheel';
export * from './webAdConsent';
export * from './matchPurchases';
export * from "./training";
export * from './ava';
export type * from './corpBattles';
export * from './corpInfrastructure';
export * from './corpStyle';
export * from './corpIdentity';
export * from './corpRecruitment';
export * from './corpFounding';
export * from './news';
export type * from './metaEconomy';
export type * from './metaEconomyView';
export * from './commerce';
/**
 * THE wire contract between the server and the client — one declaration, imported by both
 * (NETA2-4). Before this package each side hand-wrote its own copy: they duplicated
 * silently until `wireParity.test.ts` started catching the drift with type-only Mutual
 * assertions. That test proved the copies matched; it could not stop them from existing.
 *
 * Why a package and not a shared file: the client deliberately has NO dependency on
 * `@void/server` — a relative import across package boundaries would drag server code
 * into the browser bundle. A package both sides depend on removes the mirror instead of
 * policing it, and keeps that boundary intact: nothing here imports the server, and the
 * only dependency is `@void/shared-core` (types the client already ships).
 *
 * What lives here: the message shapes both ends must agree on, the constants that go with
 * them (`PING_KINDS`, `CHAT_CHANNELS`, `CHAT_TEXT_MAX`), and the two functions that turn
 * the wire into those shapes (`parseClientMessage`, `serializeServerMessage`). The client
 * imports TYPES only, so the runtime half tree-shakes away and its bundle is unchanged.
 */
export * from './playerProfile';
export * from './telemetry';
import type {
  Action,
  DomainEvent,
  GameState,
  MatchConfig,
  PlayerId,
  SignatureContact,
  StateDelta,
} from '@void/shared-core';

/** Fog-of-war extras carried alongside a per-player view (radar contacts and the
 *  ids of worlds shown from memory). Diffed state covers the rest. */
export interface VisibilityFields {
  signatures?: SignatureContact[];
  remembered?: string[];
}

export type ServerErrorCode =
  | 'E_BAD_MESSAGE'
  | 'E_RATE_LIMIT'
  | 'E_FORBIDDEN'
  | 'E_PAYLOAD_TOO_LARGE'
  | 'E_SLOT_TAKEN'
  | 'E_UNKNOWN_PLAYER'
  // Handshake refusals the client can act on (NETA2-1): delivered over a COMPLETED
  // upgrade (then the socket closes) — a browser hides a failed WS handshake's HTTP
  // status, so these ride an app-level `error` frame instead. Both are already public
  // via the `GET /matches` browser feed, so surfacing them leaks nothing new.
  | 'E_MATCH_FULL'
  | 'E_ENTRY_CLOSED'
  | 'E_PING_TARGET'
  | 'E_PING_UNSEEN'
  | 'E_PING_BUILD'
  | 'E_PING_RATE'
  | 'E_CHAT_MUTED'
  | 'E_CHAT_RATE'
  | 'E_CHAT_TARGET'
  | 'E_UNAVAILABLE'
  | 'E_CHAT_TEXT'
  // ADM-1: администратор снял игрока с места. Приезжает ОТДЕЛЬНЫМ кодом, а не молчаливым
  // закрытием сокета: иначе клиент показал бы «связь потеряна» и вечно переподключался бы
  // в кресло, которого у него больше нет.
  | 'E_KICKED'
  // Пароль аккаунта сменён (`/auth/reset`): все открытые игровые сокеты этого аккаунта
  // закрываются с этим кодом, а прежний join-токен на рукопожатии больше не принимается.
  // Место в партии остаётся за аккаунтом — войти заново можно с новой сессией.
  | 'E_SESSION_REVOKED';

/**
 * Ally ping — a tactical marker one player drops to propose a plan to allies
 * (the icon is `kind`). EPHEMERAL: pings live only in the MatchRoom, never in the
 * deterministic GameState — so they cannot trip `hashState`, replay or the world
 * schedule. JSON-serializable; relayed to the owner + allies, hidden from enemies.
 */
export type PingKind = 'mark' | 'move' | 'attack' | 'defend' | 'build';
export const PING_KINDS: readonly PingKind[] = ['mark', 'move', 'attack', 'defend', 'build'];

/** Where a ping points: a map node (snapped) OR a continuous point (free placement). */
export interface PingAnchor {
  /** A planet/sector id. */
  node?: string;
  /** A free position in map space (empty space, a lane). */
  point?: { x: number; y: number };
}

export interface Ping {
  /** `ping:<owner>:<random>` (server-assigned, opaque). */
  id: string;
  owner: PlayerId;
  kind: PingKind;
  /** Primary anchor — the marker, or the origin of a move/attack arrow. */
  target: PingAnchor;
  /** Second anchor for directional kinds (`move`/`attack`): target → to. */
  to?: PingAnchor;
  /** Kind-specific extra. For `build`: the proposed building id. */
  payload?: { building?: string };
  /** Optional short label (server-clamped). */
  label?: string;
  createdAt: number;
  expiresAt: number;
}

/**
 * Chat message — session talk relayed by the room (like pings, never part
 * of the deterministic GameState). `session` reaches every seat, `coalition` the
 * sender's live allies, `dm` exactly the sender + `to`. The room stamps `id`/`at`
 * and clamps `text`; recipients are decided SERVER-side, like fog — a peer outside
 * the channel is never sent the message at all.
 */
export type ChatChannel = 'session' | 'coalition' | 'dm';
export const CHAT_CHANNELS: readonly ChatChannel[] = ['session', 'coalition', 'dm'];
export const CHAT_TEXT_MAX = 240;

export interface ChatHistoryQuery {
  channel: ChatChannel;
  to?: PlayerId;
  before?: string;
  /** Response scope assigned by the server. */
  coalitionId?: string;
}

export interface ChatMessage {
  /** Server-assigned coalition at send time, when the match has explicit membership. */
  coalitionId?: string;
  /** Original wall clock for the optional real-time chat display. */
  sentAt?: number;
  /** `chat:<from>:<random>` (server-assigned, opaque). */
  id: string;
  from: PlayerId;
  channel: ChatChannel;
  /** DM addressee (present iff `channel === 'dm'`). */
  to?: PlayerId;
  /** Trimmed and clamped to CHAT_TEXT_MAX by the server. */
  text: string;
  /** Match-clock stamp (the same clock as `Ping.createdAt` / `serverTime`). */
  at: number;
}

/* ───────────────── Match browser read-model (`GET /matches`) ─────────────────
 *
 * Тот же довод, что у сообщений сокета выше: форму, которую сервер ОТДАЁТ, а клиент
 * ЧИТАЕТ, объявляют один раз. Раньше она жила только в `packages/server`, куда клиенту
 * ходить нельзя (иначе серверный код приезжает в браузерный бандл), — то есть у второго
 * клиента выбора не было: либо не читать ленту вовсе, либо завести рукописную копию.
 * Копия — ровно тот дрейф, ради устранения которого заведён этот пакет (NETA2-4).
 *
 * Логика осталась на сервере: `matchKind()` выводит `kind` из пресета режима, и клиент
 * это правило НЕ переизобретает — он читает готовое поле.
 */

/** Whether a session is played against other people or against the game (BRW-1).
 *  Decided by the SERVER from the mode preset — a client must not re-derive the rule,
 *  or two surfaces would disagree about what "PvE" means. */
export type MatchKind = 'pvp' | 'pve';

/** One row of the match browser: a server projection (read-model), not live state. */
export interface MatchSummary {
  name?: string;
  matchId: string;
  mapId: string;
  rules: MatchConfig;
  /** Mode id this session runs (BRW-1). Absent ⇒ the match has no mode. */
  modeId?: string;
  /** PvP or PvE, derived from the mode preset by the server. Absent when the mode is
   *  absent or unknown — the browser must read that as «режим неизвестен» and leave
   *  the row unfiltered, NOT as «PvP» (the same fail-open reading `entryOpen` needs). */
  kind?: MatchKind;
  /** In-game days elapsed (`state.time / MS_PER_DAY`, floored) — "Day N" of the match. */
  days: number;
  /** Occupied vs total seats, e.g. { seated: 1, capacity: 2 }. */
  players: { seated: number; capacity: number };
  /** Simulation status (NOT the archive flag, which is per-viewer). */
  status: 'ongoing' | 'ended';
  createdAt: number;
  /** Real UTC milliseconds, independent of the world's simulation clock. */
  endedAt?: number;
  archiveExpiresAt?: number;
  /** Entry window (SES-2.3): can a NEW player still claim a free seat here? True when
   *  no window is configured. A closed window keeps the match out of `available` even
   *  if it has free seats (you cannot join it any more — only the seated may return). */
  entryOpen: boolean;
  /** Real ms until the entry window closes (0 once closed; a large sentinel when no
   *  window is configured) — for the browser to show «вход открыт ещё …». */
  entryClosesInMs: number;
}

/** The three browser tabs, projected for one viewer (by nick). */
export interface MatchLists {
  available: MatchSummary[];
  active: MatchSummary[];
  archived: MatchSummary[];
}

/** Successful `GET /matches/:id/join`: the seat and a SHORT-LIVED token for the
 *  WS handshake (`?token=`). A failure answers `{ error: ... }` with an HTTP status. */
export interface JoinGrant {
  playerId: PlayerId;
  token: string;
}

export interface ClientActionMessage {
  type: 'action';
  action: Action;
}

/** A gated action (SV-1.1): the raw `@void/action-layer` ActionEnvelope on the wire.
 *  The envelope is passed through UNVALIDATED — the `ActionGate` owns its schema check,
 *  so a malformed one yields the gate's stable `E_BAD_PAYLOAD` rather than a generic
 *  `E_BAD_MESSAGE`. Only rooms configured with a `gate` accept this type. */
export interface ClientActionEnvelopeMessage {
  type: 'action.v1';
  envelope: unknown;
}

export interface ClientPingMessage {
  type: 'ping';
  foreground?: boolean;
  clientTime?: number;
}

/** Host-only lobby control: begin the match now (release the frozen world clock).
 *  Ignored from a non-host or once already started. */
export interface ClientStartMessage {
  type: 'start';
}

/** Drop a tactical ping for allies. The server stamps id / createdAt / expiresAt. */
export interface ClientPingPlaceMessage {
  type: 'ping.place';
  ping: {
    kind: PingKind;
    target: PingAnchor;
    to?: PingAnchor;
    payload?: { building?: string };
    label?: string;
  };
}

/** Clear one of the sender's pings (or all of them when `pingId` is omitted). */
export interface ClientPingClearMessage {
  type: 'ping.clear';
  pingId?: string;
}

/** Say something. The server stamps id / at, clamps the text and picks recipients. */
export interface ClientChatSendMessage {
  type: 'chat.send';
  channel: ChatChannel;
  /** DM addressee — required for (and only meaningful on) the `dm` channel. */
  to?: PlayerId;
  text: string;
}

/** Desync report (M1): the client's reconstructed state hashed differently from the
 *  `hash` the server attached to snapshot `seq`. The room logs it (observation) and
 *  answers with a full `state` snapshot so the client recovers without reconnecting. */
export interface ClientDesyncMessage {
  type: 'desync';
  /** The snapshot seq whose hash mismatched. */
  seq: number;
  /** The client's own `hashState` of its reconstructed view (for the server log). */
  hash: string;
}

/** Lightweight client perf sample (M2): smoothed fps, round-trip and JS-heap during
 *  a network match. Pure telemetry — the room only observes it (rate-limited, never
 *  answered); it cannot touch the simulation. Values are validated to sane ranges at
 *  parse so a hostile client can't write garbage into the metrics stream. */
export interface ClientPerfMessage {
  type: 'perf';
  fps: number;
  rttMs?: number;
  memMb?: number;
  /** Frames since the previous sample whose interval ran past 50 ms — a hitch the player
   *  saw, which the smoothed `fps` hides. Absent when the window drew no frame at all. */
  longFrames?: number;
  /** The longest frame interval since the previous sample, ms. */
  worstFrameMs?: number;
  /** The longest Long Animation Frame since the previous sample (Chromium only): how long
   *  the main thread was blocked, the script and the style/layout time inside it, and the
   *  invoker of its longest script (`FrameRequestCallback`, `WebSocket.onmessage`…). */
  loafMs?: number;
  loafScriptMs?: number;
  loafLayoutMs?: number;
  loafBy?: string;
}

export type ClientMessage =
  | ClientActionMessage
  | ClientActionEnvelopeMessage
  | ClientPingMessage
  | ClientStartMessage
  | ClientPingPlaceMessage
  | ClientPingClearMessage
  | ({ type: 'chat.history' } & ChatHistoryQuery)
  | ClientChatSendMessage
  | ClientDesyncMessage
  | ClientPerfMessage;

/** Roster shown on the pre-match lobby screen (manual-start mode). */
export interface LobbyInfo {
  /** Player who owns the Start button (the first to connect), or null if none. */
  host: PlayerId | null;
  /** Players with a live connection right now (the ones to show as "in"). */
  connected: PlayerId[];
  /** True once the host has started the match (the world clock is running). */
  started: boolean;
}

/** Lobby data on snapshots: `waiting` is true while the world clock is frozen
 *  (waiting for players, or for the host to press Start); `lobby` carries the
 *  roster + host + started flag for the manual-start lobby screen. Absent ⇒ running. */
export interface LobbyField {
  /** Wall milliseconds remaining at send time. Independent of clockScale. */
  preparationRemainingMs?: number;
  waiting?: boolean;
  lobby?: LobbyInfo;
}

/** Optional `hashState` of the player's authoritative view, attached when the room has
 *  `emitStateHash` on: to every full snapshot, and to a player's delta once every few
 *  seconds, so a delta without it is normal. The client hashes its reconstructed state
 *  and compares — a mismatch is a desync (a metrics signal, not a wire requirement). */
export interface HashField {
  hash?: string;
}

/** Maximum game hours in a single paid queue order. */
export const MAX_QUEUE_SPEEDUP_HOURS = 1000;

/** Public read-only catalog for this world; never executable code or credentials. */
export interface MatchRulesCatalog {
  id: string;
  version: GameState['version'];
  data: import('@void/shared-core').GameData;
  config: MatchConfig;
  actions: string[];
  /** Running room-clock milliseconds per wall millisecond, independent of config.timeScale. */
  clockScale?: number;
  view?: { fixedResourceCards?: boolean; sessionTrade?: boolean; fleetCombatOrders?: boolean; fleetPursuit?: boolean; scoutPassage?: boolean; planetAssaultLanding?: boolean; sequentialUnitOrders?: boolean; fortressDeployCost?: import('@void/shared-core').ResourceBag };
}

export interface ServerWelcomeMessage extends VisibilityFields, LobbyField, HashField {
  type: 'welcome';
  chatHistory?: boolean;
  ruleset?: MatchRulesCatalog;
  matchId: string;
  playerId: PlayerId;
  seq: number;
  serverTime: number;
  state: GameState;
  /** The server-minted session id for this connection (SV-1.1-live-A). The client echoes
   *  it in every `action.v1` envelope so a gated room can authorize the session binding.
   *  Present only when the transport bound one; absent for a bare in-process room. */
  sessionId?: string;
  /** True when this room runs the action-layer gate: the client MUST send `action.v1`
   *  envelopes (a bare `action` is refused). Absent/false ⇒ send bare actions. Lets the
   *  client self-configure its send path from the handshake instead of a build-time flag. */
  gated?: boolean;
  /** Seat lock (REL-5): the plaintext seat ticket, present ONLY on the join that minted
   *  it (first join of this nick / adoption of a pre-lock seat). The client must store
   *  it and present it (`?ticket=`) on every later join of this seat; the server keeps
   *  only the hash, so a lost ticket is not recoverable from the server. */
  seatTicket?: string;
}

export interface ServerStateMessage extends VisibilityFields, LobbyField, HashField {
  type: 'state';
  matchId: string;
  seq: number;
  serverTime: number;
  state: GameState;
  // No `events`: a full `state` snapshot is a RESYNC (join / desync recovery / deduped
  // retry) — the client rebuilds its baseline from `state` wholesale, so there is nothing
  // incremental to replay. Domain events ride the `delta` message, and that is the only
  // place the client reads them (multiplayer.ts). (NETA2-4: dropped an always-`[]` field.)
}

/** Incremental update — only the entities/fields that changed since the peer's
 *  last `welcome`/`state` snapshot. A full `state` is sent on join and on resync. */
export interface ServerDeltaMessage extends VisibilityFields, LobbyField, HashField {
  type: 'delta';
  matchId: string;
  seq: number;
  serverTime: number;
  delta: StateDelta;
  events: DomainEvent[];
}

export interface ServerRejectionMessage {
  type: 'rejection';
  matchId: string;
  seq: number;
  actionId: string;
  code: string;
}

export interface ServerPongMessage {
  type: 'pong';
  matchId: string;
  serverTime: number;
  clientTime?: number;
}

export interface ServerErrorMessage {
  type: 'error';
  matchId: string;
  code: ServerErrorCode;
}

/** A ping became visible to this recipient (placed, or sent on join). */
export interface ServerPingAddedMessage {
  type: 'ping.added';
  matchId: string;
  ping: Ping;
}

/** A ping the recipient could see was cleared by its owner or expired. */
export interface ServerPingRemovedMessage {
  type: 'ping.removed';
  matchId: string;
  pingId: string;
  reason: 'cleared' | 'expired';
}

/** A chat message this recipient may read (live, or replayed on join). */
export interface ServerChatMessage {
  type: 'chat.msg';
  history?: boolean;
  matchId: string;
  message: ChatMessage;
}

export type ServerMessage =
  | ServerWelcomeMessage
  | ServerStateMessage
  | ServerDeltaMessage
  | ServerRejectionMessage
  | ServerPongMessage
  | ServerErrorMessage
  | ServerPingAddedMessage
  | ServerPingRemovedMessage
  | { type: 'chat.page'; matchId: string; query: ChatHistoryQuery; messages: ChatMessage[]; more: boolean }
  | ServerChatMessage;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAction(value: unknown): value is Action {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.type === 'string' &&
    typeof value.playerId === 'string' &&
    typeof value.issuedAt === 'number' &&
    'payload' in value
  );
}

/** A well-formed ping anchor: exactly one of a node id OR a finite {x,y} point. */
function isPingAnchor(value: unknown): value is PingAnchor {
  if (!isRecord(value)) return false;
  const hasNode = typeof value.node === 'string';
  const p = value.point;
  const hasPoint =
    isRecord(p) && Number.isFinite(p.x as number) && Number.isFinite(p.y as number);
  return hasNode !== hasPoint; // exactly one
}

/** A well-formed chat.send: a known channel + a string text (+ an optional string
 *  addressee). Semantic rules (dm needs a real `to`, non-empty text after trim) are
 *  the room's job — they answer with specific E_CHAT_* codes, not E_BAD_MESSAGE. */
function isChatSend(value: Record<string, unknown>): boolean {
  if (!CHAT_CHANNELS.includes(value.channel as ChatChannel)) return false;
  if (typeof value.text !== 'string') return false;
  if (value.to !== undefined && typeof value.to !== 'string') return false;
  return true;
}

function isPingDraft(value: unknown): value is ClientPingPlaceMessage['ping'] {
  if (!isRecord(value)) return false;
  if (!PING_KINDS.includes(value.kind as PingKind)) return false;
  if (!isPingAnchor(value.target)) return false;
  if (value.to !== undefined && !isPingAnchor(value.to)) return false;
  if (value.label !== undefined && typeof value.label !== 'string') return false;
  if (value.payload !== undefined) {
    if (!isRecord(value.payload)) return false;
    if (value.payload.building !== undefined && typeof value.payload.building !== 'string')
      return false;
  }
  return true;
}

export function parseClientMessage(raw: string): ClientMessage | null {
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (!isRecord(decoded) || typeof decoded.type !== 'string') return null;
  if (decoded.type === 'action' && isAction(decoded.action)) {
    return { type: 'action', action: decoded.action };
  }
  if (decoded.type === 'action.v1') {
    // Pass the envelope through as-is; the ActionGate validates it (stable E_BAD_PAYLOAD).
    return { type: 'action.v1', envelope: decoded.envelope };
  }
  if (decoded.type === 'ping') {
    // Require a FINITE clientTime (like the desync/perf branches) — a NaN/Infinity would
    // ride back in `pong.clientTime` and poison the client's `now - clientTime` RTT math.
    return {
      type: 'ping',
      ...(typeof decoded.clientTime === 'number' && Number.isFinite(decoded.clientTime) ? { clientTime: decoded.clientTime } : {}),
      ...(typeof decoded.foreground === 'boolean' ? { foreground: decoded.foreground } : {}),
    };
  }
  if (decoded.type === 'start') {
    return { type: 'start' };
  }
  if (decoded.type === 'ping.place' && isPingDraft(decoded.ping)) {
    return { type: 'ping.place', ping: decoded.ping };
  }
  if (decoded.type === 'ping.clear') {
    // A MISSING pingId = "clear ALL my pings" (a legit form). A PRESENT but wrong-typed
    // one is malformed → reject (E_BAD_MESSAGE) rather than silently escalating to the
    // destructive clear-all — the parser is the validation boundary.
    if (decoded.pingId !== undefined && typeof decoded.pingId !== 'string') return null;
    return typeof decoded.pingId === 'string'
      ? { type: 'ping.clear', pingId: decoded.pingId }
      : { type: 'ping.clear' };
  }
  if (decoded.type === 'chat.history' && CHAT_CHANNELS.includes(decoded.channel as ChatChannel) &&
      (decoded.channel === 'dm' ? typeof decoded.to === 'string' && decoded.to.length <= 128 : decoded.to === undefined) &&
      (decoded.before === undefined || (typeof decoded.before === 'string' && decoded.before.length <= 200))) {
    return { type: 'chat.history', channel: decoded.channel as ChatChannel,
      ...(typeof decoded.to === 'string' ? { to: decoded.to } : {}),
      ...(typeof decoded.before === 'string' ? { before: decoded.before } : {}) };
  }
  if (decoded.type === 'chat.send' && isChatSend(decoded)) {
    const message: ClientChatSendMessage = {
      type: 'chat.send',
      channel: decoded.channel as ChatChannel,
      text: decoded.text as string,
    };
    if (typeof decoded.to === 'string') message.to = decoded.to;
    return message;
  }
  if (
    decoded.type === 'desync' &&
    typeof decoded.seq === 'number' &&
    Number.isFinite(decoded.seq) &&
    typeof decoded.hash === 'string'
  ) {
    return { type: 'desync', seq: decoded.seq, hash: decoded.hash };
  }
  if (decoded.type === 'perf') {
    const inRange = (v: unknown, max: number): v is number =>
      typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
    if (!inRange(decoded.fps, 1_000)) return null;
    const message: ClientPerfMessage = { type: 'perf', fps: decoded.fps };
    if (inRange(decoded.rttMs, 120_000)) message.rttMs = decoded.rttMs;
    if (inRange(decoded.memMb, 1_000_000)) message.memMb = decoded.memMb;
    if (inRange(decoded.longFrames, 100_000) && Number.isInteger(decoded.longFrames)) {
      message.longFrames = decoded.longFrames;
    }
    if (inRange(decoded.worstFrameMs, 120_000)) message.worstFrameMs = decoded.worstFrameMs;
    if (inRange(decoded.loafMs, 120_000)) message.loafMs = decoded.loafMs;
    if (inRange(decoded.loafScriptMs, 120_000)) message.loafScriptMs = decoded.loafScriptMs;
    if (inRange(decoded.loafLayoutMs, 120_000)) message.loafLayoutMs = decoded.loafLayoutMs;
    // Printable ASCII only, bounded: the name lands verbatim in the metrics log.
    if (typeof decoded.loafBy === 'string' && /^[\x20-\x7E]{1,80}$/.test(decoded.loafBy)) {
      message.loafBy = decoded.loafBy;
    }
    return message;
  }
  return null;
}

export function serializeServerMessage(message: ServerMessage): string {
  return JSON.stringify(message);
}
export {
  LOGIN_RE, NEW_PASSWORD_MIN, PASSWORD_MAX, MATCH_NAME_MAX, validMatchName, validLogin, validSeatName, validLoginPassword,
  passwordIssue, blockedPublicName, parseRecoveryEmail, closedInput, sanitizeChatText,
  containsBlockedLanguage, censorChatText,
} from './inputPolicy';
export { loginSkeleton, loginSkeletons, reservedStaffName } from './loginIdentity';
export * from './privateMatch';
export * from './matchLikes';
export * from './accountMail';
export * from './commanderCollection';
export { accountLevel } from './accountLevel';
export type * from './pressMatch';
