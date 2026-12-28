/**
 * Стопка тостов над картой — сама вставка в DOM (вынесено из `eventFeed.ts`). Пределы,
 * время жизни и вид — `toastView.ts` (REFM-105).
 */
import { t } from '../../localization/runtime';
import { getStance, type GameState } from '../../packages/shared-core/src/index';
import { setCurrencyLabel } from './currencyIcons';
import { patchLiveTimers } from './liveTimers';
import { jumpToPing } from './mapCamera';
import { fleetSeen, known } from './mapFog';
import { TOAST_FADE_MS, TOAST_LIFE_MS, toastClass, toastOverflow, toastText } from './toastView';

const EVENT_TOAST = '.toast:not(.defector-pending):not(.aim-hint)';

/** Discard notices with text or camera anchors from the previous match. */
export function clearEventNotices(): void {
  document.getElementById('toasts')?.querySelectorAll(EVENT_TOAST).forEach(el => el.remove());
  document.getElementById('queue-notice')?.remove();
}

/** Transient event toast over the map — feedback must not live only in a hidden
 *  log window. Tap dismisses; with a map anchor the tap also flies the camera
 *  there (the jumpToPing path). At most 3 stacked, ~5s life each. */
export function toast(msg: string, at?: string, currency = false): void {
  showToast(at, el => {
    if (currency) setCurrencyLabel(el, toastText(msg, !!at));
    else el.textContent = toastText(msg, !!at);
  });
}

// The map can take longer to prepare than a notice lives. Start its visible
// lifetime on the first complete frame, never while the loading screen covers it.
// The DOM stack still enforces the limit. Evicted and dismissed messages stay gone.
let behindMap: WeakSet<HTMLElement> | undefined;
export function deferMapNotices(): void {
  behindMap = new WeakSet();
}

export function revealMapNotices(): void {
  if (!behindMap) return;
  const waiting = behindMap;
  behindMap = undefined;
  document.getElementById('toasts')?.querySelectorAll<HTMLElement>(EVENT_TOAST).forEach(el => {
    if (waiting.has(el)) expireToast(el);
  });
}

function showToast(at: string | undefined, fill: (el: HTMLElement) => void): void {
  const host = document.getElementById('toasts');
  if (!host) return;
  // Вид, предел стопки и время жизни — `toastView.ts` (REFM-105).
  const el = document.createElement('div');
  el.className = toastClass(!!at);
  fill(el);
  el.addEventListener('click', () => {
    if (at) jumpToPing(at);
    el.remove();
  });
  host.appendChild(el);
  // Считаются и вытесняются только тосты: предупреждение о сохранении стоит над ними.
  // Значок перебежчика (`defectorDialog.ts`) стоит в стопке, но не тост: его не вытесняют.
  for (let extra = toastOverflow(host.querySelectorAll(EVENT_TOAST).length); extra > 0; extra--)
    host.querySelector(EVENT_TOAST)?.remove();
  if (behindMap) behindMap.add(el);
  else expireToast(el);
}

function expireToast(el: HTMLElement): void {
  window.setTimeout(() => {
    el.classList.add('out');
    window.setTimeout(() => el.remove(), TOAST_FADE_MS);
  }, TOAST_LIFE_MS);
}

export interface CombatNotice {
  kind: 'landing' | 'incoming';
  fleetId: string;
  planetId: string;
  owner: string;
  doneAt: number;
}

// Keep the fleet reference out of the DOM. Dismissal, stack overflow and a new
// match detach the node, so there is no separate list of timers to tear down.
const combatNotices = new WeakMap<HTMLElement, CombatNotice>();

function activeNotice(s: GameState, me: string, notice: CombatNotice): boolean {
  const { fleetId, planetId, doneAt, owner, kind } = notice;
  if (s.match.status === 'ended' || s.time >= doneAt) return false;
  const f = s.fleets[fleetId];
  if (!f || f.owner !== owner || !fleetSeen(f) || f.battleId) return false;
  if (kind === 'incoming') {
    const leg = f.movement;
    return s.planets[planetId]?.owner === me && getStance(s, me, owner) === 'war' &&
      !!leg && leg.to === planetId && (leg.endT ?? 1) >= 1 &&
      leg.departedAt <= s.time && leg.arrivesAt === doneAt;
  }
  const claim = f.assaultLanding;
  return (owner === me || known(planetId)) && !f.movement && f.location === planetId &&
    !!claim && claim.planetId === planetId && claim.doneAt === doneAt && claim.startAt <= s.time;
}

/** The journal keeps its original timestamp. Only the transient warning ticks. */
export function combatToast(s: GameState, me: string, notice: CombatNotice, place: string): void {
  // A single simulation step can both start and finish a landing.
  if (!activeNotice(s, me, notice)) return;
  showToast(notice.planetId, el => {
    combatNotices.set(el, notice);
    el.classList.add('combat-alert');
    el.classList.add(notice.kind + '-alert');
    const timer = document.createElement('span');
    timer.className = 'pn-timer';
    timer.dataset.at = String(notice.doneAt);
    const label = t(notice.kind === 'landing' ? 'swarm.signal.landIn' : 'threat.approach');
    el.append(`${place} · ${label} `, timer, toastText('', true));
    patchLiveTimers(el, s.time);
  });
}

/** Refresh alongside the dossier, using its game clock and the event's fog gate. */
export function refreshCombatToasts(s: GameState, me: string): void {
  const host = document.getElementById('toasts');
  if (!host) return;
  for (const el of host.querySelectorAll<HTMLElement>('.combat-alert')) {
    const notice = combatNotices.get(el);
    if (!notice || !activeNotice(s, me, notice)) el.remove();
    else patchLiveTimers(el, s.time);
  }
}

/** Payment results stay above the production/research window across content refreshes. */
export function queueNotice(msg: string): void {
  if (!document.querySelector('#constructor.show, #tech.show')) return toast(msg, undefined, true);
  document.getElementById('queue-notice')?.remove();
  const el = document.createElement('div');
  el.id = 'queue-notice';
  el.setAttribute('role', 'status');
  document.body.appendChild(el);
  setCurrencyLabel(el, msg);
  window.setTimeout(() => el.remove(), TOAST_LIFE_MS);
}

/** Подсказка взведённого прицела («выберите точку патруля…»). Она нужна, пока игрок
 *  целится, и ни секундой дольше, поэтому живёт не по часам, а до `dropAimHint`; в журнал
 *  событий не пишется: это не событие матча. Новая подсказка сменяет прежнюю. */
export function aimHint(msg: string): void {
  dropAimHint();
  const host = document.getElementById('toasts');
  if (!host) return;
  const el = document.createElement('div');
  el.className = 'toast aim-hint';
  el.textContent = msg;
  host.appendChild(el);
}

/** Прицел исполнен или снят — подсказка уходит сразу. */
export function dropAimHint(): void {
  document.querySelector('#toasts .toast.aim-hint')?.remove();
}
