import { detach } from './detach';
import { t } from '../../localization/runtime';
import type { BoardKind, BoardRow, BoardView } from '../../packages/protocol/src/leaderboard';
import { esc, nfmt } from './format';
import { guestGateHtml, bindGuestSignIn } from './guestGate';
import { corpEmblem } from './corpEmblems';
import { LOOK_PORTRAITS, PORTRAITS } from './profileArt';

export type { BoardKind, BoardRow, BoardView } from '../../packages/protocol/src/leaderboard';

export const EMPTY_BOARD: BoardView = {
  rows: [],
  me: { rank: null, score: 0, name: null },
  total: 0,
};

export function rankMark(rank: number): string {
  return rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : String(rank);
}

function movement(delta?: number): string {
  if (!delta || !Number.isSafeInteger(delta)) return '';
  const label = esc(t('rank.change'));
  return `<span class="rk-delta ${delta > 0 ? 'up' : 'down'}" title="${label}" aria-label="${label} ${delta > 0 ? '+' : ''}${delta}">${delta > 0 ? '↑' : '↓'}${Math.abs(delta)}</span>`;
}

function rowHtml(r: BoardRow, kind: BoardKind, mode: 'card' | 'row' | 'pin'): string {
  if (!Number.isSafeInteger(r.rank) || !Number.isFinite(r.score)) return '';
  const card = mode === 'card';
  const player = kind === 'players';
  const action = player
    ? `data-profile="${esc(r.name)}"`
    : r.corpId
      ? `data-rk-corp="${esc(r.corpId)}"`
      : 'disabled';
  const face = r.seasonPortrait ? 0 : r.portrait || 1;
  const art = player
    ? `<span class="rk-face" data-rk-face="${Number(face)}" aria-hidden="true"></span>`
    : corpEmblem(r.corpId ?? r.name, r.emblemId, card ? 64 : 34);
  const badge =
    player && r.corpId && r.corpName
      ? `<button type="button" class="rk-badge" title="${esc(r.corpName)}" aria-label="${esc(r.corpName)}" data-rk-corp="${esc(r.corpId)}">${corpEmblem(r.corpId, r.emblemId, 25)}</button>`
      : '';
  const sub = !player && typeof r.members === 'number' ? t('rank.members', { n: r.members }) : '';
  const crown =
    card && r.rank === 1
      ? '<svg class="rk-crown" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6l5 4 4-7 4 7 5-4-2 11H5zM6 21h12"/></svg>'
      : '';
  const score = `<span class="rk-sc">${card ? movement(r.change) : ''}${nfmt(r.score)}<i>${t(player ? 'rank.unit.xp' : 'rank.unit.rating')}</i></span>`;
  return (
    `<div class="rk-row${r.me ? ' me' : ''}${mode === 'pin' ? ' pin' : ''}${card ? ' rk-card' : ''}" data-place="${r.rank}">` +
    `<button type="button" class="rk-open" ${action} title="${esc(r.name)}">${crown}` +
    `<span class="rk-n">${card ? r.rank : rankMark(r.rank)}${card ? '' : movement(r.change)}</span>${art}` +
    `<span class="rk-txt"><b>${esc(r.name)}</b>${sub ? `<small>${sub}</small>` : ''}</span>` +
    `${r.me ? `<small class="rk-you">${t('rank.you')}</small>` : ''}${score}` +
    `</button>${badge}</div>`
  );
}

function results(kind: BoardKind, view: BoardView, search = false): string {
  if (!view.rows.length) {
    if (search) return `<div class="hub-empty">${t('rank.no-results')}</div>`;
    return (
      `<div class="hub-empty">${t(kind === 'corps' ? 'rank.empty.corps' : 'rank.empty.players')}<br>` +
      `<span class="he-sub">${t(kind === 'corps' ? 'rank.empty.corps.sub' : 'rank.empty.players.sub')}</span></div>`
    );
  }
  // Sorting changes neither global places nor ties. Centre the winner only
  // when there is exactly one, without changing keyboard or screen-reader order.
  const leaders = search ? [] : view.rows.slice(0, 3).filter((r) => r.rank <= 3);
  const centered = leaders.length === 3 && leaders[0]?.rank === 1 && leaders[1]?.rank !== 1;
  const podium = leaders.length
    ? `<div class="rk-podium${centered ? ' center' : ''}">` +
      leaders.map((r) => rowHtml(r, kind, 'card')).join('') +
      '</div>'
    : '';
  const mine = view.me;
  const inPage = view.rows.some((r) => r.me);
  const dock =
    mine.name === null || search
      ? ''
      : mine.rank === null
        ? `<div class="rk-none">${t('rank.me.none')}</div>`
        : `<div class="${inPage ? 'rk-dock' : 'rk-mine'}"${inPage ? ' hidden' : ''}>` +
          rowHtml({ ...mine, rank: mine.rank, name: mine.name, me: true }, kind, 'pin') +
          '</div>';
  const trend =
    view.rows.some((r) => r.change) || (!search && mine.change)
      ? `<span title="${esc(t('rank.change'))}">↑↓ ${t('rank.week')}</span>`
      : '';
  const unit = kind === 'players' ? t('rank.unit.xp') : t('rank.unit.rating');
  return (
    `<div class="rk-scroll">${podium}<div class="rk-total">${t('rank.total', { n: view.total })}${trend}<span class="rk-unit">${unit}</span></div>` +
    view.rows
      .slice(leaders.length)
      .map((r) => rowHtml(r, kind, 'row'))
      .join('') +
    '</div>' +
    dock
  );
}

export function boardHtml(
  kind: BoardKind,
  view: BoardView,
  opts: { signedIn: boolean; canSignIn?: boolean } = { signedIn: true },
): string {
  const tabs =
    '<div class="rk-tabs">' +
    (['players', 'corps'] as const)
      .map(
        (k) =>
          `<button class="rk-tab${k === kind ? ' on' : ''}" data-rktab="${k}">${t(k === 'corps' ? 'rank.tab.corps' : 'rank.tab.players')}</button>`,
      )
      .join('') +
    '</div>';
  if (!opts.signedIn)
    return tabs + guestGateHtml('▤', t('rank.guest.sub'), opts.canSignIn ?? false);
  const label = esc(t(kind === 'players' ? 'rank.search.players' : 'rank.search.corps'));
  return (
    tabs +
    `<label class="rk-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>` +
    `<input type="search" maxlength="64" autocomplete="off" placeholder="${label}" aria-label="${label}"></label>` +
    `<div class="rk-results">${results(kind, view)}</div>`
  );
}

export interface RankHost {
  openCorporation?(id: string, trigger: HTMLElement): void;
  openPlayer?(login: string): void;
  root(): HTMLElement;
  authorizedBase(): Promise<{ base: string; token: string } | null>;
  canSignIn?(): boolean;
  signIn?(): void;
}

type Boards = Record<BoardKind, BoardView>;

export function initRank(host: RankHost): { refresh: () => Promise<void> } {
  const root = host.root();
  let kind: BoardKind = 'players';
  let boards: Boards | undefined;
  let signedIn = true;
  let observer: IntersectionObserver | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let active: AbortController | undefined;
  const errorHtml = () =>
    `<div class="hub-empty">${t('rank.error')} <button class="btn-quiet" data-rk-retry>${t('shop.retry')}</button></div>`;

  // In the APK each portrait is a large data URL. Keep it out of the HTML
  // parser, especially for pages full of the same default portrait.
  function decorate(): void {
    root.querySelectorAll?.<HTMLElement>('[data-rk-face]').forEach((el) => {
      const id = Number(el.dataset.rkFace);
      const src = id === 0 ? LOOK_PORTRAITS.frontier_officer_portrait : PORTRAITS[id - 1];
      el.style.backgroundImage = `url('${src ?? PORTRAITS[0]}')`;
    });
    observer?.disconnect();
    const dock = root.querySelector?.<HTMLElement>('.rk-dock');
    const scroll = root.querySelector?.('.rk-scroll');
    const row = scroll?.querySelector('.me');
    if (!dock || !row || !scroll || typeof IntersectionObserver === 'undefined') return;
    observer = new IntersectionObserver(
      ([entry]) => {
        if (entry) dock.hidden = entry.isIntersecting;
      },
      { root: scroll },
    );
    observer.observe(row);
  }

  // The result pane can refresh without replacing the input, cursor or IME.
  function paint(
    state: 'board' | 'rows' | 'loading' | 'error' = 'board',
    pane = false,
    found?: BoardView,
  ): void {
    const target = pane ? root.querySelector<HTMLElement>('.rk-results')! : root;
    const view = found ?? boards?.[kind] ?? EMPTY_BOARD;
    target.innerHTML =
      state === 'error'
        ? errorHtml()
        : state === 'loading'
          ? `<div class="hub-empty">${esc(t('report.loading'))}</div>`
          : state === 'rows'
            ? results(kind, view, !!found)
            : boardHtml(kind, view, { signedIn, canSignIn: host.canSignIn?.() ?? false });
    decorate();
  }

  function cancel(): void {
    clearTimeout(timer);
    active?.abort();
  }

  async function load(query: string): Promise<void> {
    const controller = new AbortController();
    active = controller;
    const signal = controller.signal;
    const guest = () => {
      signedIn = false;
      boards = undefined;
      paint();
    };
    try {
      const auth = await host.authorizedBase();
      if (signal.aborted) return;
      if (!auth) return guest();
      const res = await fetch(
        auth.base + '/leaderboard' + (query ? '?q=' + encodeURIComponent(query) : ''),
        {
          headers: { authorization: `Bearer ${auth.token}` },
          signal,
        },
      );
      if (signal.aborted) return;
      if (res.status === 401) return guest();
      if (!res.ok) throw Error('E_RANK');
      const parsed = (await res.json()) as Boards;
      if (signal.aborted) return;
      signedIn = true;
      if (query) {
        paint('rows', true, parsed[kind]);
      } else {
        boards = parsed;
        paint();
      }
    } catch {
      if (signal.aborted) return;
      paint('error', !!query);
    }
  }

  function refresh(): Promise<void> {
    cancel();
    boards = undefined;
    paint('loading');
    return load('');
  }

  if (host.signIn) bindGuestSignIn(root, host.signIn);
  root.addEventListener('input', (ev) => {
    const input = ev.target as HTMLInputElement;
    if (input.type !== 'search' || !boards) return;
    cancel();
    const query = input.value.trim();
    if (!query) return paint('rows', true);
    paint('loading', true);
    timer = setTimeout(() => detach('rank search', load(query)), 300);
  });
  root.addEventListener('click', (ev) => {
    const target = ev.target as HTMLElement;
    const player = target.closest<HTMLElement>('[data-profile]');
    if (player?.dataset.profile) {
      host.openPlayer?.(player.dataset.profile);
      return;
    }
    const corp = target.closest<HTMLElement>('[data-rk-corp]');
    if (corp?.dataset.rkCorp) {
      host.openCorporation?.(corp.dataset.rkCorp, corp);
      return;
    }
    if (target.closest('[data-rk-retry]')) {
      const query = root.querySelector<HTMLInputElement>('input')?.value.trim();
      cancel();
      detach('rank retry', query ? load(query) : refresh());
      return;
    }
    const next = target.closest<HTMLElement>('[data-rktab]')?.dataset.rktab;
    if (next !== 'players' && next !== 'corps') return;
    cancel();
    kind = next;
    paint();
    root.querySelector?.<HTMLElement>('.rk-tab.on')?.focus({ preventScroll: true });
  });
  return { refresh };
}
