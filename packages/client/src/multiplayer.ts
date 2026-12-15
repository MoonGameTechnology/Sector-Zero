import type { ChatHistoryQuery } from '@void/protocol';
import { applyDelta, hashStateJob, type Action, type DomainEvent, type GameState, type HashJob, type PlayerId, type SignatureContact, type StateDelta } from '@void/shared-core';
import { createActionEnvelope, type ActionEnvelope } from '@void/action-layer';
// NETA2-4: формы wire-контракта приходят из общего пакета. Импорт type-only — в бандл не
// едет ничего, рантайм-половина `@void/protocol` вытряхивается tree-shaking'ом.
import type {
  ChatChannel,
  ChatMessage as MultiplayerChatMessage,
  ClientPerfMessage,
  Ping as MultiplayerPing,
  PingAnchor,
  PingKind,
} from '@void/protocol';

// BF-2 (bug-hunt CRIT): the gate's sequence cursor is strict (1,2,3…) and a throttled
// (`E_RATE_LIMIT`) or out-of-order action does NOT consume its clientSeq — the server
// expects the SAME seq again. Burning a fresh seq on every send therefore wedged the
// session forever after one throttle (every later action → E_OUT_OF_ORDER). The client
// now remembers its recent envelopes and RE-SENDS the same envelope after a backoff.
const RESEND_DELAY_MS = 400; // one flush per window — spreads a big burst below the rate cap
const RESEND_BATCH = 10; // envelopes per flush, lowest clientSeq first (chain re-admits in order)
const RESEND_MAX = 5; // give up after this many attempts and surface the rejection
const SENT_CAP = 64; // remembered recent envelopes (retry window, not a full history)

// M1 hash-desync check in slices. Hashing a whole world view at once stalled the frame by
// tens of milliseconds on EVERY snapshot — a hitch the player felt once a second even at a
// steady FPS. The digest is now walked this many values per slice, one slice per painted
// frame (about a millisecond on a desktop): a big view is checked over the next frames, a
// small one within the snapshot's own call, as before.
const HASH_SLICE = 1024;

/** Run `fn` on the next painted frame where there is one — one slice per frame keeps the
 *  added work per frame bounded — or on the next task outside a browser. Returns a cancel. */
function nextSlice(fn: () => void): () => void {
  if (typeof requestAnimationFrame === 'function') {
    const id = requestAnimationFrame(() => fn());
    return () => cancelAnimationFrame(id);
  }
  const id = setTimeout(fn, 0);
  return () => clearTimeout(id);
}

export type MultiplayerStatus = 'connecting' | 'open' | 'closed';

export interface MultiplayerSocket {
  send(data: string): void;
  close(): void;
}

export interface MultiplayerSnapshot {
  matchId: string;
  playerId?: PlayerId;
  seq: number;
  state: GameState;
  /** True while the match is paused waiting for the required players to connect. */
  waiting?: boolean;
  preparationRemainingMs?: number;
  /** Server's `hashState` of this view, if sent — compare to detect desync. */
  hash?: string;
  /** Manual-start lobby roster (who's host, who's connected, has it started). */
  lobby?: LobbyRoster;
  /** Radar-only enemy contacts (fog extras riding beside the fogged state) —
   *  position + coarse size, no identity. Without these the client cannot draw
   *  radar blips at all: detected-but-unidentified fleets are physically absent
   *  from `state.fleets` (BF-18). */
  signatures?: SignatureContact[];
  /** Ids of worlds shown from MEMORY (stale last-known view, not live). */
  remembered?: string[];
}

export interface LobbyRoster {
  host: PlayerId | null;
  connected: PlayerId[];
  started: boolean;
}

// Тактические пинги и чат сессии больше НЕ объявляются здесь (NETA2-4): их форма — часть
// wire-контракта, а он теперь один на оба конца, в `@void/protocol`. Раньше на этом месте
// лежали рукописные копии серверных типов, и держал их от расхождения только компилятор
// (`wireParity.test.ts` с Mutual-ассертами) — то есть дрейф ловился, но сами копии
// оставались. Импорт ТИПОВ (`import type`) не тянет в бандл ничего: рантайм-половина
// пакета (`parseClientMessage`/`serializeServerMessage`) вытряхивается tree-shaking'ом.
//
// Клиентские имена сохранены как алиасы: `MultiplayerPing`/`MultiplayerChatMessage` —
// публичная поверхность клиента, и переименование протянулось бы по всему UI без пользы.
export type { ChatChannel, MultiplayerChatMessage, MultiplayerPing, PingAnchor, PingKind };
/** A ping to place — the server fills in id/createdAt/expiresAt. */
export type PingDraft = Pick<MultiplayerPing, 'kind' | 'target' | 'to' | 'payload' | 'label'>;

export interface MultiplayerClientHandlers {
  onRuleset?(rules?: import('@void/protocol').MatchRulesCatalog): void;
  onStatus?(status: MultiplayerStatus): void;
  onSnapshot?(snapshot: MultiplayerSnapshot): void;
  onRejection?(actionId: string, code: string): void;
  onError?(code: string): void;
  /** Latency reply to a `ping`. `serverTime` is the server clock; `clientTime` is
   *  the value we sent (absent if we pinged without one) — the caller, which owns
   *  the clock, computes round-trip as `now − clientTime`. */
  onPong?(serverTime: number, clientTime?: number): void;
  /** A tactical ping became visible to us (placed by us or an ally, or on join). */
  onPingAdded?(ping: MultiplayerPing): void;
  /** A ping we could see was cleared by its owner or expired. */
  onPingRemoved?(pingId: string, reason: 'cleared' | 'expired'): void;
  /** Fog-filtered domain events that accompanied a delta (battles, volleys, losses,
   *  captures…) — the server only sends what this player may see. Fired AFTER
   *  `onSnapshot`, so a handler reading the current state sees the post-delta world. */
  onEvents?(events: DomainEvent[]): void;
  /** A chat message we may read — live, or replayed on join (dedupe by `id`). */
  onChatMessage?(message: MultiplayerChatMessage, history?: boolean): void;
  onChatPage?(query: ChatHistoryQuery, messages: MultiplayerChatMessage[], more: boolean): void;
  /** Seat lock (REL-5): the server minted a seat ticket for our nick on THIS join and
   *  will require it (`?ticket=`) on every later join. Fired once, from the welcome
   *  that carries it — persist it; the server keeps only a hash and cannot re-issue. */
  onSeatTicket?(ticket: string): void;
  /** A delta arrived whose `seq` went BACKWARDS (CP1.4) — our baseline can no longer
   *  be trusted, so the delta was dropped. The transport's remedy is a reconnect:
   *  the fresh `welcome` is the full resync. (Forward gaps are legal in this
   *  protocol — a rejected action bumps the server seq without a broadcast — and
   *  equal seqs are legal too: lobby flips re-broadcast under the current seq.) */
  onDesync?(lastSeq: number, gotSeq: number): void;
  /** Our reconstructed state hashed differently from the server's snapshot hash (M1).
   *  The client already reported it (`desync` message — the server logs it) and asked
   *  for a full resync snapshot in the same breath; this is the UI's chance to flag
   *  it (overlay / diagnostics). Fired at most once per pending resync. */
  onHashDesync?(seq: number): void;
  /** A verdict of the hash-desync check (M1) for the snapshot at `seq`: `match` is false
   *  exactly when {@link onHashDesync} fired for it. A delta's verdict can land a few
   *  frames after its `onSnapshot` (the check runs in slices, and a delta that arrives
   *  while one runs goes unchecked); a full snapshot carrying a hash is the server's own
   *  view, so it matches by construction and settles the verdict at once, unhashed. A
   *  snapshot without a hash gets no verdict: a host that doesn't tag its snapshots has
   *  given nothing to compare with, and "mismatch" there would be noise. */
  onHashCheck?(seq: number, match: boolean): void;
}

/** Cap on actions queued while disconnected (CP1.4) — beyond it new actions are
 *  dropped with `E_OUTBOX_FULL` rather than growing memory without bound. */
const OUTBOX_MAX = 64;

interface InboundBase {
  ruleset?: import('@void/protocol').MatchRulesCatalog;
  type: string;
  matchId?: string;
  seq?: number;
  playerId?: PlayerId;
  sessionId?: string;
  gated?: boolean;
  seatTicket?: string;
  state?: GameState;
  delta?: StateDelta;
  actionId?: string;
  code?: string;
  waiting?: boolean;
  preparationRemainingMs?: number;
  hash?: string;
  lobby?: LobbyRoster;
  serverTime?: number;
  clientTime?: number;
  ping?: MultiplayerPing;
  pingId?: string;
  reason?: 'cleared' | 'expired';
  events?: DomainEvent[];
  message?: MultiplayerChatMessage;
  history?: boolean;
  chatHistory?: boolean;
  query?: ChatHistoryQuery;
  messages?: MultiplayerChatMessage[];
  more?: boolean;
  signatures?: SignatureContact[];
  remembered?: string[];
}

function decode(raw: string): InboundBase | null {
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value === 'object' && value !== null && !Array.isArray(value) && 'type' in value) {
      return value as InboundBase;
    }
  } catch {
    return null;
  }
  return null;
}

export class MultiplayerClient {
  chatHistory = false;
  private status: MultiplayerStatus = 'closed';
  /** Last known authoritative state; deltas are applied on top of it. */
  private lastState: GameState | null = null;
  private matchId?: string;
  private playerId?: PlayerId;
  /** Session binding from `welcome` (SV-1.1). Present ⇒ a gated room expects `action.v1`
   *  envelopes echoing this id; `clientSeq` is the strict per-session counter it authorizes. */
  private sessionId?: string;
  private gated = false;
  private clientSeq = 0;
  /** Recent gated envelopes by actionId — the resend window for transient rejections. */
  private readonly sentEnvelopes = new Map<string, ActionEnvelope>();
  private readonly retryCounts = new Map<string, number>();
  private readonly resendQueue = new Map<string, ActionEnvelope>();
  private resendTimer: ReturnType<typeof setTimeout> | null = null;
  /** Seq of the last applied full frame or delta — desync guard (CP1.4). */
  private lastSeq: number | null = null;
  /** True while a hash-desync report is awaiting its full resync snapshot (M1) —
   *  suppresses repeat reports so a persistent mismatch is one request, not a flood. */
  private resyncPending = false;
  /** The running hash-desync check (M1): the seq it checks, the server's hash for it and
   *  the sliced digest of our state at that seq. One at a time. */
  private hashCheck: { seq: number; theirs: string; job: HashJob } | null = null;
  private cancelSlice: (() => void) | null = null;
  /** Actions issued while disconnected, flushed after the reconnect `welcome` (CP1.4).
   *  Only never-sent actions are queued, so the flush cannot duplicate an action the
   *  server already applied (an in-flight send that DID land is visible in the
   *  welcome state; re-sent envelopes are deduped server-side by receipts anyway). */
  private readonly outbox: Action[] = [];
  private queueing = false;

  constructor(
    private readonly socket: MultiplayerSocket,
    private readonly handlers: MultiplayerClientHandlers = {},
    private readonly expectedMatchId?: string,
  ) {
    this.setStatus('connecting');
  }

  open(): void {
    this.setStatus('open');
  }

  close(): void {
    this.clearRetryState();
    this.stopHashCheck();
    this.socket.close();
    this.setStatus('closed');
  }

  /** The transport lost its socket (CP1.4): flip back to 'connecting' and queue
   *  outgoing actions until the reconnect `welcome` rebinds the session — the gated
   *  envelope needs the FRESH sessionId/clientSeq, so flushing any earlier would be
   *  rejected by the gate. A no-op after a deliberate close(). */
  connectionLost(): void {
    if (this.status === 'closed') return;
    this.queueing = true;
    // The reconnect welcome is the full resync: a check of the old baseline has nothing
    // left to report, and a report could not reach the server anyway.
    this.stopHashCheck();
    this.setStatus('connecting');
  }

  /** Submit a player intent. On a GATED room (welcome carried `gated` + a `sessionId`)
   *  this wraps it in an `action.v1` envelope — echoing the session id, stamping the next
   *  strict `clientSeq`, and deriving the `actionId` the sequence gate keys on — so the
   *  action-layer gate admits it. Otherwise it sends the bare action (un-gated dev room). */
  sendAction(action: Action): void {
    if (this.queueing) {
      if (this.outbox.length >= OUTBOX_MAX) {
        this.handlers.onError?.('E_OUTBOX_FULL');
        return;
      }
      this.outbox.push(action);
      return;
    }
    if (this.gated && this.sessionId && this.matchId && this.playerId) {
      const envelope = createActionEnvelope({
        matchId: this.matchId,
        playerId: this.playerId,
        sessionId: this.sessionId,
        clientSeq: (this.clientSeq += 1), // strict 1,2,3… per session
        issuedAt: action.issuedAt,
        type: action.type,
        payload: action.payload,
      });
      // Remember for the transient-rejection resend window (BF-2), bounded FIFO.
      this.sentEnvelopes.set(envelope.actionId, envelope);
      while (this.sentEnvelopes.size > SENT_CAP) {
        const oldest = this.sentEnvelopes.keys().next().value;
        if (oldest === undefined) break;
        this.sentEnvelopes.delete(oldest);
      }
      this.socket.send(JSON.stringify({ type: 'action.v1', envelope }));
      return;
    }
    this.socket.send(JSON.stringify({ type: 'action', action }));
  }

  /** Transient rejection (throttle / ordering): the server did NOT consume this
   *  clientSeq — queue the SAME envelope for a backed-off resend. Returns true when
   *  the rejection was absorbed (a retry is scheduled) so it isn't surfaced yet. */
  private queueResend(actionId: string): boolean {
    const envelope = this.sentEnvelopes.get(actionId);
    if (!envelope || envelope.sessionId !== this.sessionId) return false; // stale session
    const attempts = (this.retryCounts.get(actionId) ?? 0) + 1;
    if (attempts > RESEND_MAX) {
      // Give up: drop the retry state and let the rejection reach the caller.
      this.retryCounts.delete(actionId);
      this.sentEnvelopes.delete(actionId);
      this.resendQueue.delete(actionId);
      return false;
    }
    this.retryCounts.set(actionId, attempts);
    this.resendQueue.set(actionId, envelope);
    this.resendTimer ??= setTimeout(() => {
      this.resendTimer = null;
      this.flushResend();
    }, RESEND_DELAY_MS);
    return true;
  }

  /** Re-send queued envelopes lowest clientSeq first (the strict cursor re-admits them
   *  in order), a bounded batch per window so a big burst stays under the rate cap. */
  private flushResend(): void {
    const batch = [...this.resendQueue.values()]
      .sort((a, b) => a.clientSeq - b.clientSeq)
      .slice(0, RESEND_BATCH);
    for (const envelope of batch) {
      this.resendQueue.delete(envelope.actionId);
      this.socket.send(JSON.stringify({ type: 'action.v1', envelope }));
    }
    if (this.resendQueue.size > 0) {
      this.resendTimer ??= setTimeout(() => {
        this.resendTimer = null;
        this.flushResend();
      }, RESEND_DELAY_MS);
    }
  }

  private clearRetryState(): void {
    if (this.resendTimer !== null) {
      clearTimeout(this.resendTimer);
      this.resendTimer = null;
    }
    this.sentEnvelopes.clear();
    this.retryCounts.clear();
    this.resendQueue.clear();
  }

  /** One slice of the running hash-desync check; the next waits for the next frame. */
  private continueHashCheck(): void {
    this.cancelSlice = null;
    const check = this.hashCheck;
    if (check === null) return;
    const ours = check.job.step(HASH_SLICE);
    if (ours === null) {
      this.cancelSlice = nextSlice(() => this.continueHashCheck());
      return;
    }
    this.hashCheck = null;
    const match = ours === check.theirs;
    if (!match) {
      this.resyncPending = true;
      this.socket.send(JSON.stringify({ type: 'desync', seq: check.seq, hash: ours }));
      this.handlers.onHashDesync?.(check.seq);
    }
    this.handlers.onHashCheck?.(check.seq, match);
  }

  private stopHashCheck(): void {
    this.cancelSlice?.();
    this.cancelSlice = null;
    this.hashCheck = null;
  }

  ping(clientTime: number, foreground?: boolean): void {
    this.socket.send(JSON.stringify({ type: 'ping', clientTime, foreground }));
  }

  /** Send a lightweight perf sample (M2): smoothed fps + optional rtt/mem and long-frame
   *  fields. Pure telemetry — the server observes it into the metrics stream
   *  (rate-limited) and never answers. Dropped while disconnected (nothing to report a
   *  dead wire to). */
  sendPerf(sample: Omit<ClientPerfMessage, 'type'>): void {
    if (this.queueing) return;
    this.socket.send(JSON.stringify({ type: 'perf', ...sample }));
  }

  /** Host-only: ask the server to begin the match (manual-start lobby). */
  start(): void {
    this.socket.send(JSON.stringify({ type: 'start' }));
  }

  /** Drop a tactical ping for allies; the server stamps id/createdAt/expiresAt and
   *  relays a `ping.added` back to us + allies. */
  placePing(ping: PingDraft): void {
    this.socket.send(JSON.stringify({ type: 'ping.place', ping }));
  }

  /** Clear one of our pings (or all of them when `pingId` is omitted). */
  clearPing(pingId?: string): void {
    this.socket.send(
      JSON.stringify(pingId ? { type: 'ping.clear', pingId } : { type: 'ping.clear' }),
    );
  }

  /** Say something. The server stamps id/at, clamps the text, picks the recipients
   *  and echoes the message back to us via `onChatMessage` — render from the echo. */
  requestChatHistory(query: ChatHistoryQuery): void {
    if (this.chatHistory) this.socket.send(JSON.stringify({ type: 'chat.history', ...query }));
  }
  sendChat(channel: ChatChannel, text: string, to?: PlayerId): void {
    this.socket.send(
      JSON.stringify(
        channel === 'dm' && to !== undefined
          ? { type: 'chat.send', channel, to, text }
          : { type: 'chat.send', channel, text },
      ),
    );
  }

  receive(raw: string): void {
    const message = decode(raw);
    if (!message) {
      this.handlers.onError?.('E_BAD_MESSAGE');
      return;
    }
    // A stale frame must never rebind the seat, patch another world's baseline,
    // or send its events to the active journal. Unscoped handshake errors still pass.
    const room = this.expectedMatchId ?? this.matchId;
    if (room && message.matchId !== undefined && message.matchId !== room) return;
    if (
      (message.type === 'welcome' || message.type === 'state') &&
      message.matchId &&
      typeof message.seq === 'number' &&
      message.state
    ) {
      if (message.type === 'welcome') {
        this.chatHistory = message.chatHistory === true;
        try { this.handlers.onRuleset?.(message.ruleset); }
        catch { this.handlers.onError?.('E_MATCH_RULES_MISMATCH'); return; }
      }
      // Full snapshot — resets the local baseline (join / resync). It also settles a
      // pending hash-desync report: the state IS the server's view, nothing to compare.
      this.lastState = message.state;
      this.lastSeq = message.seq;
      this.resyncPending = false;
      this.stopHashCheck(); // the baseline it was checking is gone
      this.matchId = message.matchId;
      this.playerId = message.playerId ?? this.playerId;
      if (message.type === 'welcome') {
        // Bind the session for the gated send path. A reconnect mints a fresh sessionId
        // (server resets its cursor), so a changed id restarts our clientSeq at 0 → 1.
        if (message.sessionId !== this.sessionId) {
          this.clientSeq = 0;
          this.clearRetryState(); // stale-session envelopes are unauthorizable — drop them
        }
        this.sessionId = message.sessionId;
        this.gated = message.gated ?? false;
        // Seat lock: a freshly-minted ticket rides the welcome exactly once — surface
        // it BEFORE onSnapshot so the caller has persisted it by the time it reacts.
        if (message.seatTicket) this.handlers.onSeatTicket?.(message.seatTicket);
      }
      if (message.hash !== undefined) this.handlers.onHashCheck?.(message.seq, true);
      this.handlers.onSnapshot?.({
        matchId: message.matchId,
        playerId: this.playerId,
        seq: message.seq,
        state: message.state,
        waiting: message.waiting,
        preparationRemainingMs: message.preparationRemainingMs,
        hash: message.hash,
        lobby: message.lobby,
        signatures: message.signatures,
        remembered: message.remembered,
      });
      // Reconnect resume (CP1.4): the welcome above rebound the session, so actions
      // queued while offline can flush now — through the normal send path, minting
      // fresh envelopes under the new sessionId/clientSeq.
      if (message.type === 'welcome' && this.queueing) {
        this.queueing = false;
        for (const queued of this.outbox.splice(0)) this.sendAction(queued);
      }
      return;
    }
    if (
      message.type === 'delta' &&
      message.delta &&
      typeof message.seq === 'number' &&
      this.lastState &&
      this.matchId &&
      message.matchId === this.matchId
    ) {
      // Desync guard (CP1.4): deltas chain against OUR last applied view, and within
      // one connection the server delivers them in order — seq may legally skip
      // forward (rejections bump it without a broadcast) or repeat (lobby flips),
      // but it can never go BACKWARDS. If it did, the baseline is untrustworthy:
      // drop the delta and let the transport resync via reconnect (fresh welcome).
      if (this.lastSeq !== null && message.seq < this.lastSeq) {
        this.handlers.onDesync?.(this.lastSeq, message.seq);
        return;
      }
      // Incremental update — patch the baseline and surface the new full state.
      this.lastState = applyDelta(this.lastState, message.delta);
      this.lastSeq = message.seq;
      // M1 hash-desync detector: the server tagged this snapshot with hashState(view);
      // hash our reconstruction (in slices — see HASH_SLICE) and compare. On mismatch,
      // report it (the server logs the metric) and ask for a full resync in the same
      // message — one in-flight request at a time, so a persistent mismatch can't flood
      // the wire. A delta landing while a check runs goes unchecked; a divergence that
      // lasts is caught by the next check.
      if (
        message.hash !== undefined &&
        !this.resyncPending &&
        !this.queueing &&
        this.hashCheck === null
      ) {
        this.hashCheck = {
          seq: message.seq,
          theirs: message.hash,
          job: hashStateJob(this.lastState),
        };
        this.continueHashCheck();
      }
      this.handlers.onSnapshot?.({
        matchId: this.matchId,
        playerId: this.playerId,
        seq: message.seq,
        state: this.lastState,
        waiting: message.waiting,
        preparationRemainingMs: message.preparationRemainingMs,
        hash: message.hash,
        lobby: message.lobby,
        signatures: message.signatures,
        remembered: message.remembered,
      });
      // Domain events ride the same delta (already fog-filtered server-side); deliver
      // them after the snapshot so consumers resolve ids against the updated state.
      if (Array.isArray(message.events) && message.events.length > 0) {
        this.handlers.onEvents?.(message.events);
      }
      return;
    }
    if (message.type === 'pong' && typeof message.serverTime === 'number') {
      this.handlers.onPong?.(message.serverTime, message.clientTime);
      return;
    }
    if (message.type === 'ping.added' && message.ping) {
      this.handlers.onPingAdded?.(message.ping);
      return;
    }
    if (message.type === 'ping.removed' && message.pingId) {
      this.handlers.onPingRemoved?.(message.pingId, message.reason ?? 'cleared');
      return;
    }
    if (message.type === 'chat.page' && message.query && Array.isArray(message.messages)) {
      this.handlers.onChatPage?.(message.query, message.messages, message.more === true);
      return;
    }
    if (message.type === 'chat.msg' && message.message) {
      this.handlers.onChatMessage?.(message.message, message.history);
      return;
    }
    if (message.type === 'rejection' && message.actionId && message.code) {
      // Transient, non-seq-consuming rejections are retried silently (BF-2); the
      // rejection surfaces only when the retry budget is exhausted. Everything else
      // consumed its seq — drop it from the resend window and surface as before.
      // E_UNAVAILABLE = the durable store blipped: the server ROLLED BACK the sequence
      // reservation (matchRoom.admitCommitted) expecting this same clientSeq again, so
      // the client MUST re-send it — otherwise the cursor wedges on E_OUT_OF_ORDER
      // forever (its counter already advanced). It is transient and non-seq-consuming,
      // exactly like the two below.
      if (
        (message.code === 'E_RATE_LIMIT' ||
          message.code === 'E_OUT_OF_ORDER' ||
          message.code === 'E_UNAVAILABLE') &&
        this.queueResend(message.actionId)
      ) {
        return;
      }
      this.sentEnvelopes.delete(message.actionId);
      this.retryCounts.delete(message.actionId);
      this.handlers.onRejection?.(message.actionId, message.code);
      return;
    }
    if (message.type === 'error' && message.code) {
      this.handlers.onError?.(message.code);
    }
  }

  private setStatus(status: MultiplayerStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.handlers.onStatus?.(status);
  }
}
