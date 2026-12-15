/**
 * Окно коалиций (COAL-1, заказ владельца 2026-10-20): список всех коалиций партии и
 * карточка одной коалиции — эмблема, описание, состав и вместимость.
 *
 * Коалиция — сущность ядра (`state/coalition.ts`): игрок создаёт её явно или через
 * принятый союз, потолок состава держит сервер. Окно отправляет намерения создания,
 * правки и выхода. Открывается кнопкой полосы `#rail-coal`.
 */
import { t } from '../../localization/runtime';
import { canCreateCoalition, canKickCoalitionMember, coalitionInviteBlock, isDuel } from '../../decisions/coalitionCreation';
import {
  COALITION_DESC_MAX,
  COALITION_EMBLEMS,
  coalitionCapacity,
  coalitionOf,
  coalitionWallNow,
  hasFixedSides,
  getOffer,
  type Action,
  type Coalition,
  type GameState,
} from '../../packages/shared-core/src/index';
import { applicationContact, membershipLabel } from './coalitionOffers';
import { offerAffordance, offerDisabled } from './offerAffordance';
import { esc } from './format';
import { bindHoldConfirm, holdConfirmHtml } from './holdButton';
import { createCoalition, editCoalition, leaveCoalition, kickCoalitionMember, declareWar } from '../../decisions/actions';

/** Что окну нужно от игры. */
export interface CoalitionWindowHost {
  state(): GameState;
  me(): string;
  names(): Readonly<Record<string, string>>;
  ownerColor(owner: string): string;
  /** Приказ игрока: в сети — серверу, в соло — миру. */
  playerOrder(action: Action): boolean;
}

/** Картинка эмблемы: ядро хранит id, глиф выбирает клиент. */
export const EMBLEM_GLYPH: Record<(typeof COALITION_EMBLEMS)[number], string> = {
  star: '★',
  sun: '☀',
  moon: '☾',
  comet: '☄',
  swords: '⚔',
  crown: '♛',
  skull: '☠',
  gear: '⚙',
  atom: '⚛',
  trident: '♆',
  eye: '◉',
  shield: '⛨',
};
const glyph = (id: string): string => EMBLEM_GLYPH[id as keyof typeof EMBLEM_GLYPH] ?? '★';

let game: CoalitionWindowHost;
export let coalOpen = false;
/** Открытая карточка (id коалиции) или null — список. */
let viewing: string | null = null;
/** Выбранная в карточке эмблема до сохранения. */
let draftEmblem: string | null = null;
/** Первый тап «выйти» только просит подтверждения. */
let confirmLeave = false;
let confirmKick: string | null = null;
/** Open the created card only after the authoritative state contains it. */
let openMineOnSync = false;
/** Что окно нарисовало последним: коалиции партии и описание в поле ввода. */
let drawn = '';
let drawnDesc = '';
let drawnTimerMinute = -1;

function all(): Coalition[] {
  const c = game.state().coalitions ?? {};
  return Object.keys(c)
    .sort()
    .map((id) => c[id]!);
}
function nameOf(id: string): string {
  return game.names()[id] ?? id;
}
function titleOf(c: Coalition): string {
  return t('coal.name', { who: esc(nameOf(c.founder)) });
}
/** A team-mode coalition is the whole side: its seat count is its roster, not the map cap. */
function capOf(c: Coalition): number {
  const s = game.state();
  return hasFixedSides(s.modeId) ? c.members.length : coalitionCapacity(s);
}
function seatsHtml(c: Coalition, cap: number): string {
  const full = c.members.length >= cap;
  return `<span class="cw-seats${full ? ' full' : ''}">☻ ${c.members.length} / ${cap}</span>`;
}

function remaining(at: number): string {
  const minutes = Math.max(0, Math.ceil((at - coalitionWallNow(game.state())) / 60_000));
  const hours = Math.floor(minutes / 60);
  if (!hours) return t('fmt.minutes', { n: minutes });
  const hourText = t('fmt.hours', { n: hours });
  const rest = minutes % 60;
  return rest ? hourText + ' ' + t('fmt.minutes', { n: rest }) : hourText;
}

function timerText(kind: string, at: number): string {
  const key = kind === 'kick' ? 'coal.departure.kick' : kind === 'leave' ? 'coal.departure.leave' : 'coal.cooldown';
  return t(key, { time: remaining(at) });
}
function cooldownHtml(): string {
  const at = game.state().coalitionJoinAfter?.[game.me()] ?? 0;
  return at > coalitionWallNow(game.state())
    ? `<div class="cw-hint" data-coal-timer="cooldown" data-coal-deadline="${at}">${timerText('cooldown', at)}</div>` : '';
}
function departuresHtml(c: Coalition): string {
  return c.members.map(id => {
    const departure = c.departures?.[id];
    if (!departure) return '';
    const at = departure.wallAt ?? coalitionWallNow(game.state(), departure.at);
    const who = esc(nameOf(id)) + (id === game.me() ? ` (${t('comms.you')})` : '');
    return `<span class="cw-departure"><b>${who}</b><span data-coal-timer="${departure.kind}" data-coal-deadline="${at}">${timerText(departure.kind, at)}</span></span>`;
  }).join('');
}
function offerButton(peer: string): string {
  const s = game.state(), me = game.me();
  const blocked = coalitionInviteBlock(s, me, peer);
  const offer = offerAffordance(false, getOffer(s, peer, me) === 'alliance', getOffer(s, me, peer) === 'alliance');
  const label = membershipLabel(s, me, peer, offer);
  if (!label) return '';
  return `<button class="cw-invite" data-coal-offer="${esc(peer)}"${offerDisabled(offer, !!blocked) ? ' disabled' : ''}>${t(label)}</button>` +
    (blocked ? `<small>${esc(t(blocked))}</small>` : '');
}
function membershipHtml(c: Coalition, mine: boolean): string {
  const s = game.state(), me = game.me();
  if (!mine) {
    const peer = applicationContact(s, me, c);
    return peer ? offerButton(peer) : '';
  }
  const rows = Object.keys(s.players).filter(id => !coalitionOf(s, id) && getOffer(s, id, me) === 'alliance')
    .map(id => `<div class="cw-invite-row"><span>${esc(nameOf(id))}</span>${offerButton(id)}</div>`).join('');
  return rows ? `<div class="cw-sec">${t('coal.applications')}</div><div class="cw-invites">${rows}</div>` : '';
}

function listHtml(): string {
  const s = game.state();
  const team = hasFixedSides(s.modeId);
  // Командный матч, начатый до «команда = коалиция», коалиций не имеет: стороны задаёт режим.
  if (team && !s.coalitions) return `<div class="cw-hint">${t('coal.fixed')}</div>`;
  if (isDuel(s)) return `<div class="cw-hint">${t('coal.duel')}</div>`;
  const mine = coalitionOf(s, game.me());
  const rows = all()
    .map((c) => {
      const members = c.members
        .map((id) => `<b style="color:${game.ownerColor(id)}">${esc(nameOf(id))}</b>`)
        .join(', ');
      return (
        `<button class="cw-row${c.id === mine?.id ? ' mine' : ''}" data-coal="${esc(c.id)}">` +
        `<span class="cw-emb">${glyph(c.emblem)}</span>` +
        `<span class="cw-main"><span class="cw-name">${titleOf(c)}` +
        (c.id === mine?.id ? ` <em>${t('coal.mine')}</em>` : '') +
        `</span><span class="cw-members">${members}</span>` + departuresHtml(c) +
        (c.description ? `<span class="cw-desc">${esc(c.description)}</span>` : '') +
        `</span>${seatsHtml(c, capOf(c))}</button>`
      );
    })
    .join('');
  if (team) return `<div class="cw-hint">${t('coal.team')}</div><div class="cw-list">${rows}</div>`;
  const cap = coalitionCapacity(s);
  return (
    `<div class="cw-cap">${t('coal.capacity', { n: cap })}</div>` +
    (canCreateCoalition(s, game.me())
      ? `<button class="cw-create">${t('coal.create')}</button>`
      : '') +
    (mine ? '' : `<div class="cw-hint">${t('coal.how')}</div>`) +
    cooldownHtml() +
    `<div class="cw-list">${rows || `<div class="dp-empty">${t('coal.none')}</div>`}</div>`
  );
}

function cardHtml(c: Coalition): string {
  const s = game.state();
  const team = hasFixedSides(s.modeId);
  const cap = capOf(c);
  const mine = c.members.includes(game.me());
  const emblem = draftEmblem ?? c.emblem;
  const members = c.members.map((id) => {
    const kick = canKickCoalitionMember(s, game.me(), id)
      ? `<button class="cw-kick holdable${confirmKick === id ? ' sure' : ''}" data-kick="${esc(id)}" data-hold="kick:${esc(id)}">${holdConfirmHtml(t('coal.kick'), t('coal.kick.confirm'))}</button>` : '';
    return `<div class="cw-mem"><span class="cw-dot" style="background:${game.ownerColor(id)}"></span>` +
      `<span class="cw-member-name">${esc(nameOf(id))}</span>${kick}</div>`;
  }).join('');
  const free = Math.max(0, cap - c.members.length);
  const slots = Array.from({ length: free }, () => `<div class="cw-mem empty">—</div>`).join('');
  const picker = mine
    ? `<div class="cw-sec">${t('coal.emblem')}</div><div class="cw-pick">` +
      COALITION_EMBLEMS.map(
        (id) =>
          `<button class="cw-eb${id === emblem ? ' on' : ''}" data-emblem="${id}">${glyph(id)}</button>`,
      ).join('') +
      `</div>`
    : '';
  const desc = mine
    ? `<div class="cw-sec">${t('coal.desc')}</div>` +
      `<textarea id="cw-text" maxlength="${COALITION_DESC_MAX}" rows="3" placeholder="${t('coal.desc.ph')}">${esc(c.description)}</textarea>` +
      `<div class="cw-acts"><button class="cw-save">${t('coal.save')}</button>` +
      (team || c.departures?.[game.me()] ? '' : `<button class="cw-leave holdable${confirmLeave ? ' sure' : ''}" data-hold="leave">${holdConfirmHtml(t('coal.leave'), t('coal.leave.confirm'))}</button>`) + '</div>'
    : `<div class="cw-sec">${t('coal.desc')}</div>` +
      `<div class="cw-text">${c.description ? esc(c.description) : t('coal.desc.empty')}</div>`;
  return (
    `<button class="cw-back">${t('coal.back')}</button>` + cooldownHtml() +
    `<div class="cw-hero"><span class="cw-big">${glyph(emblem)}</span>` +
    `<span class="cw-main"><span class="cw-name">${titleOf(c)}</span>${seatsHtml(c, cap)}</span></div>` +
    departuresHtml(c) + (team ? '' : membershipHtml(c, mine)) +
    `<div class="cw-sec">${t('coal.members')}</div><div class="cw-mems">${members}${slots}</div>` +
    (team ? `<div class="cw-hint">${t('coal.team')}</div>` : '') +
    (mine && !team ? `<div class="cw-hint">${t('coal.how')}</div><div class="cw-hint">${t('coal.timing')}</div>` : '') +
    picker +
    desc
  );
}

export function renderCoalitions(): void {
  const el = document.getElementById('coalwin');
  if (!el) return;
  const mine = coalitionOf(game.state(), game.me());
  if (openMineOnSync && mine) {
    viewing = mine.id;
    openMineOnSync = false;
  }
  const card = viewing ? (game.state().coalitions?.[viewing] ?? null) : null;
  if (viewing && !card) viewing = null; // коалицию распустили, пока карточка была открыта
  // Недописанное описание переживает перерисовку от чужой правки.
  const area = document.getElementById('cw-text') as HTMLTextAreaElement | null;
  const typed = area && area.value !== drawnDesc ? area.value : null;
  drawn = signature();
  drawnTimerMinute = Math.floor(coalitionWallNow(game.state()) / 60_000);
  drawnDesc = card?.description ?? '';
  el.innerHTML =
    `<div class="dpbox cwbox">` +
    `<div class="dp-head"><b class="cw-title">${t('coal.win.title')}</b><button class="dp-close btn-x">✕</button></div>` +
    `<div class="cw-body">${card ? cardHtml(card) : listHtml()}</div></div>`;
  const fresh = document.getElementById('cw-text') as HTMLTextAreaElement | null;
  if (fresh && typed !== null) fresh.value = typed;
}

function signature(): string {
  const s = game.state();
  // Only the absolute deadline is visible; a host clock rebase changes the internal
  // projection without changing this card or replacing its focused editor.
  const coalitions = Object.values(s.coalitions ?? {}).map((c) => ({
    ...c,
    departures: Object.entries(c.departures ?? {}).map(([id, departure]) => [
      id, departure.kind, departure.by, departure.wallAt ?? coalitionWallNow(s, departure.at),
    ]),
  }));
  return JSON.stringify([
    s.modeId, game.me(), game.names(), coalitions, coalitionCapacity(s),
    canCreateCoalition(s, game.me()), s.coalitionJoinAfter, s.diplomacyOffers,
    Object.values(s.players).map((p) => [p.id, p.status, p.ai, p.npc,
      (s.coalitionJoinAfter?.[p.id] ?? 0) > coalitionWallNow(s)]),
  ]);
}
/** Новый снимок мира: перерисовать открытое окно, если коалиции изменились. Чужую
 *  правку эмблемы или описания событие не приносит — его видит только автор. */
export function syncCoalitions(): void {
  if (!coalOpen) return;
  if (signature() !== drawn) return renderCoalitions();
  const minute = Math.floor(coalitionWallNow(game.state()) / 60_000);
  if (minute === drawnTimerMinute) return;
  drawnTimerMinute = minute;
  // Timer ticks never replace the textarea, preserving focus and the mobile keyboard.
  document.getElementById('coalwin')?.querySelectorAll<HTMLElement>('[data-coal-timer]').forEach((el) => {
    el.textContent = timerText(el.dataset.coalTimer!, Number(el.dataset.coalDeadline));
  });
}

/** Solo simulation time can advance without a diplomacy event or a network snapshot. */
export function tickCoalitionTimers(): void {
  if (coalOpen && drawnTimerMinute !== Math.floor(coalitionWallNow(game.state()) / 60_000)) syncCoalitions();
}

export function openCoalitions(): void {
  coalOpen = true;
  viewing = null;
  draftEmblem = null;
  confirmLeave = false;
  confirmKick = null;
  openMineOnSync = false;
  renderCoalitions();
  document.getElementById('coalwin')?.classList.add('show');
}
export function closeCoalitions(): void {
  coalOpen = false;
  openMineOnSync = false;
  document.getElementById('coalwin')?.classList.remove('show');
}

/** Поднять окно. Зовётся из `main.ts` один раз. */
export function initCoalitionWindow(host: CoalitionWindowHost): void {
  game = host;
  document.getElementById('rail-coal')?.addEventListener('click', openCoalitions);
  const el = document.getElementById('coalwin');
  if (!el) return;
  // Исключение и выход исполняются удержанием; короткий тап взводит кнопку ниже.
  bindHoldConfirm(el, {
    armed: (btn) => (btn.dataset.kick ? confirmKick === btn.dataset.kick : confirmLeave),
    confirm: (btn) => {
      const kick = btn.dataset.kick;
      confirmKick = null;
      confirmLeave = false;
      if (kick) {
        if (canKickCoalitionMember(game.state(), game.me(), kick))
          game.playerOrder(kickCoalitionMember(game.me(), kick));
      } else {
        const mine = coalitionOf(game.state(), game.me());
        if (mine && !mine.departures?.[game.me()]) game.playerOrder(leaveCoalition(game.me()));
      }
      renderCoalitions();
    },
  });
  el.addEventListener('click', (e) => {
    const tg = e.target as HTMLElement;
    if (tg.id === 'coalwin' || tg.closest('.dp-close')) return closeCoalitions();
    if (tg.closest('.cw-create')) {
      if (!canCreateCoalition(game.state(), game.me())) return;
      if (game.playerOrder(createCoalition(game.me()))) {
        openMineOnSync = true;
        renderCoalitions();
      }
      return;
    }
    if (tg.closest('.cw-back')) {
      viewing = null;
      draftEmblem = null;
      confirmLeave = false;
      openMineOnSync = false;
      return renderCoalitions();
    }
    const row = (tg.closest('[data-coal]') as HTMLElement | null)?.dataset.coal;
    if (row) {
      openMineOnSync = false;
      viewing = row;
      draftEmblem = null;
      confirmLeave = false;
      return renderCoalitions();
    }
    const emblem = (tg.closest('[data-emblem]') as HTMLElement | null)?.dataset.emblem;
    if (emblem) {
      draftEmblem = emblem; // текст описания переживает перерисовку: эмблему выбирают, пока пишут
      return renderCoalitions();
    }
    const mine = coalitionOf(game.state(), game.me());
    const peer = (tg.closest('[data-coal-offer]') as HTMLElement | null)?.dataset.coalOffer;
    if (peer) {
      const s = game.state(), me = game.me(), card = s.coalitions?.[viewing ?? ''];
      if (!card || coalitionInviteBlock(s, me, peer)) return;
      const incoming = getOffer(s, peer, me) === 'alliance';
      if (mine ? card.id !== mine.id || !incoming || coalitionOf(s, peer) : applicationContact(s, me, card) !== peer) return;
      if (!incoming && getOffer(s, me, peer) === 'alliance') return;
      game.playerOrder(declareWar(me, peer, 'alliance'));
      return renderCoalitions();
    }
    const kick = (tg.closest('[data-kick]') as HTMLElement | null)?.dataset.kick;
    if (kick && canKickCoalitionMember(game.state(), game.me(), kick)) {
      if (confirmKick !== kick) {
        confirmKick = kick;
        return renderCoalitions();
      }
      confirmKick = null;
      game.playerOrder(kickCoalitionMember(game.me(), kick));
      return renderCoalitions();
    }
    if (tg.closest('.cw-save') && mine) {
      // Ядро не берёт управляющих символов, а Enter в поле даёт перевод строки.
      const text = ((document.getElementById('cw-text') as HTMLTextAreaElement | null)?.value ?? '')
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f\u007f]/g, ' ');
      game.playerOrder(
        editCoalition(game.me(), draftEmblem ?? mine.emblem, text.slice(0, COALITION_DESC_MAX)),
      );
      draftEmblem = null;
      return renderCoalitions();
    }
    if (tg.closest('.cw-leave') && mine && !mine.departures?.[game.me()]) {
      if (!confirmLeave) {
        confirmLeave = true;
        return renderCoalitions();
      }
      confirmLeave = false;
      game.playerOrder(leaveCoalition(game.me()));
      return renderCoalitions();
    }
  });
}
