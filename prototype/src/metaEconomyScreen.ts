/**
 * «Сезон» хаба (макет владельца 2026-11-26, резолюция в `docs/economy-roadmap.md`): шапка с
 * уровнем и опытом, дверь в «Флотский пропуск», дорожка из двух рядов с наградой на каждом
 * уровне, контракты недели и откуда берётся опыт. Экран заменил «Снабжение»: материалы и
 * карточки живут в Арсенале, мастерская — там же, покупки — в «Магазине».
 *
 * Награды выдаёт сервер сам при достижении уровня; экран показывает, что получено и что
 * впереди, и только выбор чертежа просит у игрока решения. Какой сезон показать и в каком
 * состоянии ячейка — `decisions/seasonTrack.ts`. Карточка сезона на главном экране хаба
 * рисуется отсюда же, из того же ответа сервера.
 */
import { materialArt } from './collectionArt';
import { currencyIcon } from './currencyIcons';
import type {
  MetaEconomyView,
  MetaSeasonRewardView,
  MetaSeasonView,
} from '../../packages/protocol/src/metaEconomyView';
import { t, tData } from '../../localization/runtime';
import {
  bigLevel,
  cellState,
  currentSeason,
  daysLeft,
  levelProgress,
  nextBig,
  premiumBacklog,
  rewardKind,
} from '../../decisions/seasonTrack';
import { esc, nfmt } from './format';
import { data } from './gameData';
import { detach } from './detach';
import { cardAmount, cardFace } from './inventoryCard';
import { bindGuestSignIn, guestGateHtml } from './guestGate';
import {
  createMetaEconomyClient,
  type MetaEconomyStatus,
  type MetaSession,
} from './metaEconomyClient';

const CONTRACT_KEYS: Record<string, string> = {
  matches: 'supply.contract.matches',
  recon: 'supply.contract.recon',
  logistics: 'supply.contract.logistics',
  defense: 'supply.contract.defense',
  objectives: 'supply.contract.objectives',
};
const MEDAL_GRADE: Record<number, string> = { 1: 'I', 2: 'II', 3: 'III' };

const svg = (body: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const ICON = {
  materials: svg('<path d="M12 2.5l7 6-7 13-7-13z"/><path d="M5 8.5h14M12 2.5v19"/>'),
  module: svg('<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>'),
  choice: svg('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>'),
  cosmetic: svg('<circle cx="12" cy="9" r="4"/><path d="M4.5 20.5c.8-4 3.8-6 7.5-6s6.7 2 7.5 6"/>'),
  medal: svg('<path d="M8 2.5l4 6 4-6"/><circle cx="12" cy="15" r="6"/><path d="M12 12v6M10 15h4"/>'),
  goal: svg('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>'),
  crown: svg('<path d="M4 9l4 3 4-7 4 7 4-3-2 10H6z"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
};

const button = (attributes: string, label: string, disabled: boolean): string =>
  `<button type="button" ${attributes}${disabled ? ' disabled' : ''}>${esc(label)}</button>`;

/** The reward's icon and short caption, from its main part (`rewardKind`). */
function rewardFace(view: MetaEconomyView, grant: MetaSeasonRewardView): { icon: string; amount: string } {
  const card = (id: string): boolean => view.materials.some((m) => m.id === id && m.card);
  const r = rewardKind(grant, card);
  if (r.kind === 'warrants') return { icon: `<b class="ss-war">${currencyIcon('warrants')}</b>`, amount: nfmt(r.amount ?? 0) };
  if (r.kind === 'medal') return { icon: ICON.medal, amount: MEDAL_GRADE[r.amount ?? 3] ?? '' };
  if (r.kind === 'card') {
    const material = view.materials.find((m) => m.id === r.card);
    return material?.card
      ? { icon: cardFace(material.card), amount: cardAmount(material.card) }
      : { icon: ICON.materials, amount: `×${r.amount ?? 1}` };
  }
  if (r.kind === 'materials') {
    const ids = Object.keys(grant.materials ?? {});
    const icon = ids.length === 1 ? materialArt(ids[0]!) : '';
    return { icon: icon || ICON.materials, amount: r.amount ? `×${nfmt(r.amount)}` : '' };
  }
  if (r.kind === 'choice') return { icon: ICON.choice, amount: `1/${r.amount ?? 1}` };
  return { icon: ICON[r.kind], amount: '' };
}

/** One cell of the track: its state decides the frame, the mark in the corner the rest. */
function cellHtml(
  view: MetaEconomyView,
  season: MetaSeasonView,
  milestone: MetaSeasonView['milestones'][number],
  track: 'free' | 'premium',
): string {
  // A server before 2026-11-26 sends only the label (and the free module or choice).
  const grant = (track === 'free' ? milestone.freeReward : milestone.premiumReward) ??
    (track === 'free'
      ? { labelKey: milestone.free, ...(milestone.module ? { module: milestone.module } : {}), ...(milestone.choices.length ? { choices: milestone.choices } : {}) }
      : { labelKey: milestone.premium });
  const state = cellState(season, milestone, track);
  const face = rewardFace(view, grant);
  const big = bigLevel(milestone) ? ' big' : '';
  const mark = state === 'claimed' ? ICON.check : state === 'locked' ? ICON.lock : '';
  const name = t(grant.labelKey) + (grant.medal ? ` ${MEDAL_GRADE[grant.medal]}` : '');
  return (
    `<span class="ss-cell ${track} ${state}${big}" title="${esc(name)}" aria-label="${esc(t('season.cell', { level: milestone.level, name }))}">` +
    `<span class="ss-ic">${face.icon}</span><span class="ss-amt">${esc(face.amount)}</span>` +
    (mark ? `<i class="ss-mk">${mark}</i>` : '') +
    '</span>'
  );
}

function trackHtml(view: MetaEconomyView, season: MetaSeasonView): string {
  const rows = season.milestones
    .map((m) => {
      const now = m.level === season.level ? ' now' : m.level < season.level ? ' past' : '';
      const big = bigLevel(m) ? ' big' : '';
      return (
        `<li class="ss-lv${now}${big}">${cellHtml(view, season, m, 'free')}` +
        `<b class="ss-n">${m.level}</b>${cellHtml(view, season, m, 'premium')}</li>`
      );
    })
    .join('');
  return (
    `<section class="ss-trackbox" aria-label="${esc(t('season.track'))}">` +
    `<div class="ss-legend"><span>${t('season.free')}</span><span class="ss-legend-p">${ICON.crown}${t('season.pass')}</span></div>` +
    `<ol class="ss-track">${rows}</ol></section>`
  );
}

/** The blueprint choice: the only reward that waits for the player's decision. */
function choiceHtml(season: MetaSeasonView, busy: boolean): string {
  return season.milestones
    .filter((m) => m.choices.length > 0 && !m.freeClaimed && season.level >= m.level)
    .map(
      (m) =>
        `<div class="ss-choice"><span>${esc(t('season.choice', { level: m.level }))}</span>` +
        `<select class="me-select" data-me-choice="${esc(season.id)}:${m.level}" aria-label="${esc(t(m.free))}"${busy ? ' disabled' : ''}>` +
        m.choices.map((defId) => `<option value="${esc(defId)}">${esc(tData(data.modules[defId]?.name ?? defId))}</option>`).join('') +
        '</select>' +
        button(`class="btn-main" data-me-claim="${esc(season.id)}" data-me-level="${m.level}"`, t('supply.season.claim'), busy) +
        '</div>',
    )
    .join('');
}

function contractsHtml(season: MetaSeasonView): string {
  const open = season.contracts.filter((c) => c.available);
  const rows = [...open.filter((c) => !c.completed), ...open.filter((c) => c.completed)]
    .map((c) => {
      const pct = Math.round((100 * Math.min(c.progress, c.target)) / c.target);
      return (
        `<div class="ss-row${c.completed ? ' done' : ''}"><div class="ss-row-t"><span>${esc(t(CONTRACT_KEYS[c.metric] ?? 'supply.contracts'))}</span>` +
        `<b>${c.completed ? t('season.done') : `${nfmt(c.progress)} / ${nfmt(c.target)}`}</b></div>` +
        `<span class="ss-bar"><i style="width:${pct}%"></i></span><span class="ss-xp">+${nfmt(c.xp)}</span></div>`
      );
    })
    .join('');
  return (
    `<section class="ss-panel ss-contracts"><h3>${t('season.contracts')}</h3>${rows}` +
    `<p class="me-hint">${t('season.contracts.hint')}</p></section>`
  );
}

function sourcesHtml(season: MetaSeasonView): string {
  const row = (label: string, value: string): string =>
    `<div class="ss-src"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
  return (
    `<section class="ss-panel ss-sources"><h3>${t('season.sources')}</h3>` +
    (season.dailyXp ? row(t('season.source.day'), `+${nfmt(season.dailyXp)}`) : '') +
    row(t('season.source.match'), t('season.source.match.value')) +
    row(t('season.source.contracts'), t('season.source.contracts.value')) +
    (season.overflow
      ? row(t('season.source.overflow', { n: nfmt(season.overflow.xp) }), t('season.overflow.got', { n: season.overflow.crates }))
      : '') +
    '</section>'
  );
}

/** The whole screen for the season `currentSeason` picks. */
export function metaEconomyHtml(view: MetaEconomyView, busy = false, now = Date.now()): string {
  const season = currentSeason(view.seasons);
  if (!season) return `<p class="hub-empty">${t('supply.unavailable')}</p>`;
  const p = levelProgress(season);
  const pct = p.need ? Math.round((100 * p.got) / p.need) : 100;
  const offer = view.store?.find((o) => o.premiumSeason === season.id);
  const backlog = premiumBacklog(season);
  const pass = season.premium
    ? `<span class="ss-pass on">${ICON.crown}${t('season.pass.on')}</span>`
    : offer
      ? `<button type="button" class="ss-pass" data-me-pass="${esc(offer.id)}">${ICON.crown}<span><b>${t('season.pass')}</b>` +
        `<small>${t('season.pass.backlog', { n: backlog })}</small></span><b class="ss-price">${nfmt(offer.price)} ${currencyIcon('sovereigns')}</b></button>`
      : '';
  const head =
    `<header class="ss-head"><div class="ss-title"><small>${esc(t('season.days-left', { n: daysLeft(season, now) }))}</small><h2>${esc(t(season.nameKey))}</h2></div>` +
    `<div class="ss-lvl"><b class="ss-badge">${season.level}</b><div class="ss-lvl-t"><span>${t('supply.season.level', { level: season.level, max: season.levels })}</span>` +
    `<span>${esc(t(p.crate ? 'season.crate-progress' : 'season.xp', { got: nfmt(p.got), need: nfmt(p.need) }))}</span>` +
    `<span class="ss-bar"><i style="width:${pct}%"></i></span></div></div>${pass}` +
    (!season.active && !season.archived ? button(`class="btn-second" data-me-season="${esc(season.id)}"`, t('supply.season.select'), busy) : '') +
    '</header>';
  return (
    head +
    (season.archived ? `<p class="me-hint">${t('supply.season.archive')}</p>` : '') +
    choiceHtml(season, busy) +
    trackHtml(view, season) +
    `<div class="ss-bottom">${contractsHtml(season)}${sourcesHtml(season)}</div>`
  );
}

/** The season card on the hub's home screen: level, what waits, the next big reward. */
export function seasonCardHtml(view: MetaEconomyView, now = Date.now()): string {
  const season = currentSeason(view.seasons);
  if (!season || season.archived) return '';
  const p = levelProgress(season);
  const pct = p.need ? Math.round((100 * p.got) / p.need) : 100;
  const big = nextBig(season);
  const grant = big?.freeReward;
  return (
    `<button type="button" class="ss-home" data-hub-season>` +
    `<span class="ss-home-top"><b class="ss-badge">${season.level}</b><span><b>${esc(t('season.home', { name: t(season.nameKey) }))}</b>` +
    `<small>${esc(t('season.days-left', { n: daysLeft(season, now) }))}</small></span></span>` +
    `<span class="ss-bar"><i style="width:${pct}%"></i></span>` +
    (big && grant ? `<small>${esc(t('season.home.next', { level: big.level, name: t(grant.labelKey) }))}</small>` : '') +
    '</button>'
  );
}

export interface MetaEconomyHost {
  root(): HTMLElement;
  /** The home screen's slot for the season card; absent — no card. */
  homeCard?(): HTMLElement | null;
  authorizedBase(): Promise<MetaSession | null>;
  changed(): Promise<void>;
  requestId?(): string;
  /** Можно ли войти отсюда (сервер с аккаунтами) и как. Без них гость видит причину. */
  canSignIn?(): boolean;
  signIn?(): void;
  /** «Магазин» на товаре пропуска. */
  openPass?(offerId: string): void;
  /** The home card was tapped: open this screen. */
  openSeason?(): void;
}

/** The season screen's words for the shared client's state. */
function statusLine(status: MetaEconomyStatus): { text: string; error: boolean } {
  switch (status.kind) {
    case 'loading':
      return { text: t('supply.loading'), error: false };
    case 'guest':
      return { text: t('supply.auth'), error: false };
    case 'unavailable':
      return { text: t('supply.unavailable'), error: true };
    case 'pending':
      return { text: t('supply.pending'), error: false };
    case 'done':
      return { text: status.key ? t(status.key) : '', error: false };
    case 'failed':
      return { text: t(status.key ?? 'supply.failed'), error: true };
    default:
      return { text: '', error: false };
  }
}

/** No value is cached in the browser. A failed POST retains its id for a safe retry. */
export function initMetaEconomy(host: MetaEconomyHost): { refresh(): Promise<void> } {
  const client = createMetaEconomyClient({
    authorizedBase: () => host.authorizedBase(),
    paint: () => paint(),
    // Render before accepting the response: malformed nested data never replaces a valid view.
    accept: (view) => void metaEconomyHtml(view),
    changed: () => host.changed(),
    ...(host.requestId ? { requestId: () => host.requestId!() } : {}),
  });
  const paint = (): void => {
    const view = client.view();
    const busy = client.busy();
    const card = host.homeCard?.();
    if (card) card.innerHTML = view ? seasonCardHtml(view) : '';
    if (client.status().kind === 'guest') {
      host.root().innerHTML = guestGateHtml('⚑', t('supply.auth'), host.canSignIn?.() ?? false);
      return;
    }
    const status = statusLine(client.status());
    const statusHtml = status.text
      ? `<p class="me-hint${status.error ? ' me-error' : ''}" role="status">${esc(status.text)}</p>`
      : '';
    host.root().innerHTML =
      statusHtml +
      (view
        ? metaEconomyHtml(view, busy)
        : `<div class="hub-empty">${t('supply.title')}<br>${button('class="btn-second" data-me-refresh', t('supply.retry'), busy)}</div>`);
    // The wide track scrolls sideways: open it on the current level, not on level 1.
    const track = host.root().querySelector?.<HTMLElement>('.ss-track');
    const now = track?.querySelector?.<HTMLElement>('.ss-lv.now');
    if (track && now) track.scrollLeft = Math.max(0, now.offsetLeft - track.offsetLeft - track.clientWidth / 2);
  };
  if (host.signIn) bindGuestSignIn(host.root(), host.signIn);
  host.homeCard?.()?.addEventListener('click', (event) => {
    if ((event.target as HTMLElement).closest?.('[data-hub-season]')) host.openSeason?.();
  });
  host.root().addEventListener('click', (event) => {
    const el = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!el || el.disabled || client.busy()) return;
    if (el.hasAttribute('data-me-refresh')) {
      detach('сезон: обновление', client.refresh());
      return;
    }
    if (!client.view()) return;
    if (el.dataset.mePass) {
      host.openPass?.(el.dataset.mePass);
      return;
    }
    if (el.dataset.meSeason) {
      detach(
        'сезон: дорожка',
        client.mutate('/meta-economy/season/select', { seasonId: el.dataset.meSeason }),
      );
      return;
    }
    if (el.dataset.meClaim) {
      const seasonId = el.dataset.meClaim;
      const level = Number(el.dataset.meLevel);
      const select = host
        .root()
        .querySelector<HTMLSelectElement>(`[data-me-choice="${CSS.escape(seasonId)}:${level}"]`);
      if (select?.value)
        detach(
          'сезон: выбор награды',
          client.mutate('/meta-economy/season/claim', { seasonId, level, defId: select.value }),
        );
    }
  });
  return { refresh: () => client.refresh() };
}
