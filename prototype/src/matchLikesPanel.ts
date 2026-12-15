/** Likes after a network match on the result panel (owner 2026-12-02): up to three other
 *  players, the receiver sees only a count. The server decides who may be liked
 *  (`GET /matches/:id/likes`); this panel puts its answer into the standings rows and sends
 *  the press. */
import { currencyHtml } from './currencyIcons';
import { MATCH_LIKES, type MatchLikesView } from '../../packages/protocol/src/matchLikes';
import { t } from '../../localization/runtime';
import { esc } from './format';
import { detach } from './detach';
import { endIcon } from './endScreenIcons';
import { likeCell, type LikeCell } from '../../decisions/matchStandings';

export interface MatchLikesClient {
  read(matchId: string): Promise<MatchLikesView>;
  /** The view after the like, or the server's refusal code. */
  like(matchId: string, player: string): Promise<MatchLikesView | { error: string }>;
}

const ERROR_KEY: Record<string, string> = {
  E_COOLDOWN: 'end.likes.err.cooldown',
  E_LIMIT: 'end.likes.err.limit',
};

/** The line above the standings: likes left and the giver's reward (the motivation to press,
 *  owner 2026-12-02), or that likes are closed. Nothing for a match the player cannot like
 *  in and received nothing. */
export function likesHintHtml(view: MatchLikesView | null): string {
  if (!view || (!view.open && !view.given.length && !view.received)) return '';
  if (!view.open) return `<p class="es-likes-hint">${esc(t('end.likes.closed'))}</p>`;
  const reward = view.reward
    ? ` · <b class="pay">${currencyHtml(t('end.likes.reward', { n: view.reward }))}</b>`
    : '';
  return `<p class="es-likes-hint">${esc(t('end.likes.left', { n: view.remaining, m: MATCH_LIKES.perMatch }))}${reward}</p>`;
}

/** The likes column of one standings row (`likeCell` decides what stands there). */
export function likeCellHtml(cell: LikeCell, seat: string, name: string, busy: boolean): string {
  switch (cell.kind) {
    case 'received':
      return `<span class="es-like-got">${endIcon('like')}${esc(t('end.likes.received', { n: cell.n }))}</span>`;
    case 'liked':
      return `<button type="button" class="es-like btn-cut done" disabled aria-pressed="true" aria-label="${esc(t('end.likes.like', { name }))}">${endIcon('like')}<span>${esc(t('end.likes.liked'))}</span></button>`;
    case 'can':
      return `<button type="button" class="es-like btn-cut" data-es="like" data-seat="${esc(seat)}"${busy ? ' disabled' : ''} aria-pressed="false" aria-label="${esc(t('end.likes.like', { name }))}">${endIcon('like')}<span>${esc(t('end.likes.give'))}</span></button>`;
    case 'cooldown':
      return `<span class="es-like-wait">${endIcon('wait')}${esc(t('end.likes.cooldown', { n: cell.days }))}</span>`;
    default:
      return '';
  }
}

/** One read per shown match; a press sends one like and repaints with the server's answer. */
export function createMatchLikesPanel(
  matchId: () => string | null,
  client: MatchLikesClient,
  changed: () => void,
): {
  show(visible: boolean): void;
  /** The line above the standings; empty while nothing is known. */
  hint(): string;
  /** The likes column of `seat`'s row. */
  cell(seat: string, me: string, name: string, now: number): string;
  /** The refusal of the last press, if any. */
  note(): string;
  like(seat: string): void;
} {
  let key: string | null = null;
  let view: MatchLikesView | null = null;
  let busy = false;
  let note = '';
  let generation = 0;
  return {
    show(visible) {
      const next = visible ? matchId() : null;
      if (next === key) return;
      key = next;
      view = null;
      note = '';
      busy = false;
      const current = ++generation;
      if (!key) return;
      const id = key;
      detach(
        'лайки матча: чтение',
        client.read(id).then(
          (v) => {
            if (current === generation) {
              view = v;
              changed();
            }
          },
          () => undefined, // no block rather than an error: likes are optional decoration
        ),
      );
    },
    hint: () => likesHintHtml(view),
    cell: (seat, me, name, now) => likeCellHtml(likeCell(view, seat, me, now), seat, name, busy),
    note: () => note,
    like(seat) {
      if (!key || !view?.open || busy || !view.targets.includes(seat)) return;
      const id = key;
      const current = generation;
      busy = true;
      note = '';
      changed();
      detach(
        'лайки матча: отправка',
        client.like(id, seat).then(
          (r) => {
            if (current !== generation) return;
            busy = false;
            if ('error' in r) note = t(ERROR_KEY[r.error] ?? 'end.likes.err.failed');
            else view = r;
            changed();
          },
          () => {
            if (current !== generation) return;
            busy = false;
            note = t('end.likes.err.failed');
            changed();
          },
        ),
      );
    },
  };
}

/** The account's session from the hub, loaded on demand: the result panel must not pull the
 *  whole hub in just to send a like. */
async function session(): Promise<{ base: string; token: string }> {
  const { hubAuthorizedBase } = await import('./hubScreen');
  const auth = await hubAuthorizedBase();
  if (!auth) throw new Error('E_AUTH');
  return auth;
}
export const httpMatchLikes: MatchLikesClient = {
  async read(matchId) {
    const { base, token } = await session();
    const r = await fetch(`${base}/matches/${encodeURIComponent(matchId)}/likes`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!r.ok) throw new Error('E_NETWORK');
    return (await r.json()) as MatchLikesView;
  },
  async like(matchId, player) {
    const { base, token } = await session();
    const r = await fetch(`${base}/matches/${encodeURIComponent(matchId)}/likes`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ player }),
    });
    const body = (await r.json().catch(() => ({}))) as MatchLikesView | { error?: string };
    if (r.ok) return body as MatchLikesView;
    return {
      error:
        typeof (body as { error?: string }).error === 'string'
          ? (body as { error: string }).error
          : 'E_NETWORK',
    };
  },
};
