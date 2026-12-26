/**
 * Вкладка «Шпионаж» (заказ владельца 2026-11-10): своё окно во вторичном меню рядом с
 * «Дипломатией» и «Сообщениями».
 *
 *  1. Список шпионов: фото с суммой рангов, имя с кнопкой досье «i», где он, чем занят,
 *     таймер и одна кнопка — «Дать задание» свободному, «Отменить задание» занятому
 *     (`spyRoster.ts`).
 *  2. «Дать задание»: окно с фото и именем шпиона сверху и карточками заданий одного
 *     размера, от безобидного к агрессивному (`spyTasks.ts`).
 *  3. Задание выбрано: окна пропадают, игрок выбирает мир на карте. Пока идёт выбор,
 *     сверху висит полоса с кнопкой «Отменить выдачу». Тап по миру спрашивает «Отправить
 *     шпиона?»: «Да» отдаёт приказ, «Нет» возвращает к выбору мира.
 *  4. С карточки мира окно открывается с уже выбранным миром: задания, невозможные на нём,
 *     серые, а после задания сразу идёт вопрос, без выбора на карте.
 *  5. «i» у имени (и тап по фото) открывает досье: ветки, ранги, опыт, что даёт ранг и что
 *     откроется дальше (SPM-3, `spyDossier.ts`). Цена, срок и шанс задания — с рангом его
 *     ветки у этого шпиона.
 *
 * Под списком остались окна разведки и журнал донесений (SPY-20), жившие раньше во
 * вкладке «Шпионаж» окна дипломатии. Правила шпионажа целиком в ядре: окно гасит только
 * заведомо отвергнутое и показывает отказ ядра, если тот всё же пришёл.
 */
import {
  coalitionOf,
  identifiedNodes,
  MISSION_HOURS,
  spyKnownOwner,
  spyOpFee,
  spyOpRank,
  spyRankFee,
  spyRankTime,
  spyRoster as spiesOf,
  spyTravelMs,
  type Action,
  type GameState,
  type IntelGrant,
} from '../../packages/shared-core/src/index';
import { boardableFleet } from '../../packages/shared-core/src/state/spyFleet';
import { cancelSpy, spyOn } from '../../decisions/actions';
import { typingTarget } from './backGesture';
import { pushSpyRecord, spyOpGlyph, spyRecordOf, type SpyRecord } from '../../decisions/spyArchive';
import { spyRoster, type RosterRow, type SpyDoing } from '../../decisions/spyRoster';
import { SPY_JOURNEY_EVENTS, spyJourneyKey } from '../../decisions/spyJourney';
import { SPY_TASKS, taskBlock, taskOfKey, type SpyTask, type TaskBlock } from '../../decisions/spyTasks';
import { oddsPct } from '../../decisions/spyOdds';
import { spyDossier, spyGrowthNews } from '../../decisions/spyRanks';
import { dossierBodyHtml, dossierTitle, lineName, xpText } from './spyDossier';
import { INFO_ICON } from './infoIcon';
import { espionageShown } from '../../decisions/sectorZeroTools';
import { spyFlashOf } from '../../decisions/spyMarks';
import { clearSpyMarks, flashSpy } from './mapSpies';
import { spySignal } from './spyDisplay';
import { t } from '../../localization/runtime';
import { curIc, esc, gameStamp, round1 } from './format';
import { liveTimerHtml, patchLiveTimers, type LiveFormats } from './liveTimers';
import { spyFaceIndexes, spyPortraitSvg } from './spyPortrait';
import { spyClockSvg, spyShipSvg, spyTaskIconSvg } from '../../packages/client/src/spyTaskIcons';
import { spyShipOf } from '../../packages/client/src/spyShipShapes';
import { spyOddsFor } from './worldCard';
import { ctx } from './game';
import { data } from './gameData';

/** Что окну нужно от игры. */
export interface SpyWindowHost {
  state(): GameState;
  me(): string;
  placeName(id: string): string;
  note(text: string): void;
  playerOrder(action: Action): boolean;
  myIntel(): IntelGrant[];
  sectorZeroToolsHidden(): boolean;
  focusWorld(id: string): void;
  /** ONB-3/26: the one-time intro on first contact (`helpCenter.maybeIntro`). */
  maybeIntro?(id: string): void;
}

let game: SpyWindowHost;

/** Таймеры окна — целые часы вверх. */
const HOUR = 3_600_000;
const LIVE: LiveFormats = { hceil: (ms) => t('fmt.hours', { n: Math.ceil(ms / HOUR) }) };

/** Шаг окна: список, карточки заданий, досье (`back` — куда вернёт «‹»), выбор мира на карте. */
type Step =
  | { kind: 'closed' }
  | { kind: 'roster' }
  | { kind: 'tasks'; spy: number }
  | { kind: 'dossier'; spy: number; back: 'roster' | 'tasks' }
  | { kind: 'pick'; spy: number; task: SpyTask };
let step: Step = { kind: 'closed' };
/** Плитка, выбранная на телефоне в окне заданий; `null` — по умолчанию (`tileTask`). */
let tileSel: SpyTask | null = null;
/** Мир, с карточки которого открыто окно (правило 4); `null` — открыто из меню. */
let target: string | null = null;
/** Открытый вопрос «Да / Нет». */
let ask: { kind: 'send'; spy: number; task: SpyTask; planetId: string; fleetId?: string } | { kind: 'cancel'; spy: number } | null = null;

// --- данные ------------------------------------------------------------------

/** Шпионы игрока: реестр ядра или стартовая сеть в столице (`spyRoster` ядра, SPY-23). */
function mySpies() {
  return spiesOf(game.state(), game.me());
}
const spyById = (id: number) => mySpies().find((s) => s.id === id);
const rows = (): RosterRow[] => spyRoster(mySpies());
/** Ранг шпиона `spy` в ветке задания `task` (правило 5); у перехода ранга нет. */
const rankOf = (spy: number, task: SpyTask): number => {
  const r = spyById(spy);
  return r ? spyOpRank(r, task) : 0;
};

function nameOf(id: number): string {
  const row = rows().find((r) => r.id === id);
  return row ? t(`spy.callsign.${row.callsign}`) : '';
}
const taskName = (task: SpyDoing) => t(`spy.task.${task}.name`);
/** Цена задания этому шпиону: +15% за ранг ветки к каждой части (SPM-2, как `espionage.cost`). */
const feeOf = (task: SpyTask, spy: number) => spyRankFee(spyOpFee(task), rankOf(spy, task));
const costOf = (task: SpyTask, spy: number) => feeOf(task, spy).credits ?? 0;
/** Микроэлектроника сложного задания сверх кредитов (SPM-10); 0 — не берёт. */
const microOf = (task: SpyTask, spy: number) => feeOf(task, spy).microelectronics ?? 0;
/** Срок задания этому шпиону, часы до десятых: −4% за ранг ветки (SPM-2, `espionage.hours`). */
const hoursOf = (task: SpyTask, spy: number) => round1(MISSION_HOURS * spyRankTime(rankOf(spy, task)));

function carriers(port: string): string[] {
  const s = game.state();
  return Object.keys(s.fleets).filter(id => boardableFleet(s, data, game.me(), port, id)).sort();
}

function taskDescription(task: SpyTask, spy: number): string {
  return t(task === 'recon' && spyById(spy)?.fleetId ? 'spy.carrier.observe' : `spy.task.${task}.desc`);
}

function prepareOrder(task: SpyTask, spy: number, planetId: string): void {
  const agent = spyById(spy);
  const fleetId = task === 'relocate'
    ? (agent?.location === planetId ? carriers(planetId)[0] : undefined)
    : agent?.fleetId;
  ask = { kind: 'send', spy, task, planetId, fleetId };
}

function shownTasks(spy: number): SpyTask[] {
  return SPY_TASKS.filter(task => blockOf(task, spy, target) !== 'station');
}

/** Почему задание `task` нельзя дать шпиону `spy` на мире `planetId`. */
function blockOf(task: SpyTask, spy: number, planetId: string | null): TaskBlock {
  const agent = spyById(spy);
  if (!agent || (agent.state !== 'rest' && agent.state !== 'wait')) return 'station';
  if (agent.state === 'rest' && task !== 'relocate' && task !== 'counter') return 'station';
  if (agent.fleetId) return task === 'recon' && (!planetId || planetId === agent.location) ? null : 'station';
  if (task !== 'relocate') {
    planetId ??= agent.location;
    if (agent.location !== planetId) return 'station';
  }
  if (task === 'relocate' && planetId === agent.location && carriers(planetId).length) return null;
  const s = game.state();
  const me = game.me();
  // SPY-24: the card greys what the core would refuse, so it reads the owner as the player
  // knows it — a world in the fog is unknown until a spy of theirs has been there.
  const known = planetId && s.planets[planetId] ? spyKnownOwner(s, me, planetId, identifiedNodes(s, me, data)) : null;
  const owner = known?.owner;
  const world = planetId && s.planets[planetId]
    ? {
        owner,
        coalitionMate: !!owner && !!coalitionOf(s, me)?.members.includes(owner),
        ownerOut: !!owner && s.players[owner]?.status !== 'active',
      }
    : null;
  return taskBlock(task, world, me, !!planetId && spyById(spy)?.location === planetId);
}

// --- разметка ----------------------------------------------------------------

function statusText(r: RosterRow): string {
  if (r.status === 'travel' && r.task) return t('spy.status.travel', { task: taskName(r.task) });
  if (r.status === 'work' && r.task) return taskName(r.task);
  if (spyById(r.id)?.disembark) return t('spy.carrier.exit');
  return t(`spy.status.${r.status}`);
}

function placeText(r: RosterRow): string {
  const fleetId = spyById(r.id)?.fleetId;
  const at = esc(fleetId ? t('spy.carrier.name', { id: fleetId }) : game.placeName(r.location));
  return r.status === 'travel' || r.status === 'return' ? `→ ${at}` : at;
}

/** Лицо каждого шпиона списка: по позывному, без повторов среди живых (`spyPortrait.ts`). */
function faceOf(spy: number): number {
  const list = rows();
  return spyFaceIndexes(list.map((r) => r.callsign))[list.findIndex((r) => r.id === spy)] ?? 0;
}

/** Фото шпиона в скошенной рамке цвета его занятия, в углу — сумма рангов; у «Мастера на все
 *  руки» рамка золотая (SPM-3). Тап по фото открывает досье. */
function photoHtml(spy: number): string {
  const d = spyDossier(spyById(spy) ?? {});
  const sum = d.sum > 0 ? `<b class="sp-rk" title="${esc(t('spy.rank.sum', { n: d.sum }))}">${d.sum}</b>` : '';
  return `<span class="sp-ph${d.allRounder ? ' sp-gold' : ''}" data-spy-info="${esc(String(spy))}">${spyPortraitSvg(faceOf(spy))}${sum}</span>`;
}
/** Кнопка досье «i» (правило 5). */
const infoHtml = (spy: number): string =>
  `<button type="button" class="btn-quiet sp-info" data-spy-info="${esc(String(spy))}" aria-label="${esc(t('spy.dossier.open'))}" title="${esc(t('spy.dossier.open'))}">${INFO_ICON}</button>`;
/** Имя и силуэт корабля шпиона — того же, что летит по карте (`spyShipOf`). */
const nameHtml = (spy: number): string =>
  `<span>${esc(nameOf(spy))}</span>${spyShipSvg(spyShipOf(game.me(), spy, spyById(spy)?.gen ?? 0))}`;
/** Цена задания значками: кредиты и, у сложных заданий, микроэлектроника (SPM-10). */
function priceHtml(task: SpyTask, spy: number): string {
  const cost = costOf(task, spy);
  const micro = microOf(task, spy);
  return (
    `${curIc('credits')}<span>${cost > 0 ? cost : t('spy.task.free')}</span>` +
    (micro > 0 ? `<span class="sp-me">${curIc('microelectronics')}<span>${micro}</span></span>` : '')
  );
}
const hoursHtml = (label: string): string => `<span class="sp-hrs">${spyClockSvg()}${label}</span>`;

/** Доля пройденного пути или дела, целые проценты; `null` — полосы нет. */
function progressOf(r: RosterRow): number | null {
  if (r.until === null || r.since === null) return null;
  const done = (game.state().time - r.since) / (r.until - r.since);
  return Math.max(0, Math.min(100, Math.floor(done * 100)));
}

/**
 * Строка шпиона: фото, имя над строкой «занятие · место» с точкой цвета занятия, таймер и
 * одна кнопка; по низу — полоса хода пути или задания.
 */
function rowHtml(r: RosterRow): string {
  const btn =
    r.action === 'assign'
      ? `<button class="b btn-main btn-cut sp-act" data-spy-assign="${esc(String(r.id))}">${spyTaskIconSvg('recon')}${t('spy.btn.assign')}</button>`
      : r.action === 'cancel' && !spyById(r.id)?.disembark
        ? `<button class="b btn-second btn-cut sp-act" data-spy-cancel="${esc(String(r.id))}">${t('spy.btn.cancel')}</button>`
        : '';
  const place = r.status === 'recruit' ? '' : `<span class="sp-place">${placeText(r)}</span>`;
  const pct = progressOf(r);
  return (
    `<div class="sp-row sp-st-${esc(r.status)}" data-spy-row="${esc(String(r.id))}">` +
    photoHtml(r.id) +
    `<b class="sp-name">${nameHtml(r.id)}${infoHtml(r.id)}</b>` +
    `<span class="sp-line"><span class="sp-doing">${esc(statusText(r))}</span>${place}</span>` +
    (r.until !== null ? `<span class="sp-time">${spyClockSvg()}${liveTimerHtml(r.until, 'hceil')}</span>` : '') +
    btn +
    (pct !== null ? `<span class="sp-track"><i class="sp-bar" style="width:${pct}%"></i></span>` : '') +
    `</div>`
  );
}

/** Окна разведки и журнал донесений — как было во вкладке дипломатии (SPY-UX, SPY-20). */
/** `spies` — есть ли у игрока шпионы: без них подсказка «дайте шпиону задание» спорит со
 *  строкой «постройте бюро», и пустой раздел окон не рисуется вовсе. */
function intelHtml(spies: boolean): string {
  const windows = game
    .myIntel()
    .sort((a, b) => a.until - b.until)
    .map(
      (g) =>
        `<div class="in-row" data-iw="${esc(g.target)}"><span class="in-k">🗝</span>` +
        `<b>${esc(t('log.spy.what.world', { at: game.placeName(g.target) }))}</b>` +
        `<span class="in-t">⏳ ${liveTimerHtml(g.until, 'hceil')}</span><span class="in-go">↪</span></div>`,
    )
    .join('');
  const log = spyLog
    .map(
      (e) =>
        `<div class="in-log"${e.planetId ? ` data-iw="${esc(e.planetId)}"` : ''}>` +
        `<span class="in-k">${spyOpGlyph(e.op)}</span> ${gameStamp(e.at)} · ${esc(e.text)}` +
        `${e.planetId ? ' <span class="in-go">↪</span>' : ''}</div>`,
    )
    .join('');
  // Пустой раздел не рисуется: без окон остаётся одна строка-подсказка, журнал появляется
  // с первой записью.
  return (
    (windows
      ? `<div class="in-sec">${t('spy.windows.title')}</div>${windows}`
      : spies
        ? `<div class="in-empty">${t('spy.windows.empty')}</div>`
        : '') +
    (log ? `<div class="in-sec">${t('spy.log.title')}</div>${log}` : '')
  );
}

function rosterHtml(): string {
  const list = rows();
  const head = target ? t('spy.win.target', { at: game.placeName(target) }) : t('spy.win.title');
  const free = list.filter((r) => r.action === 'assign').length;
  const count = list.length ? `<span class="sp-count">${t('spy.win.free', { n: free, m: list.length })}</span>` : '';
  return (
    `<div class="dpbox spbox"><div class="dp-head"><b class="sp-title">${esc(head)}</b>${count}` +
    `<button class="dp-close btn-x btn-cut" data-spy-close>✕</button></div>` +
    `<div class="dp-list sp-list">` +
    (list.length ? list.map(rowHtml).join('') : `<div class="in-empty">${game.state().match.startingSpies === 0 ? t('spy.empty.bureau') : t('spy.empty')}</div>`) +
    (target ? '' : intelHtml(list.length > 0)) +
    `</div></div>`
  );
}

/** Разведка и контрразведка тихие; остальные операции ядро считает агрессивными. */
const isHot = (task: SpyTask): boolean => task !== 'relocate' && task !== 'counter' && task !== 'recon';

function cardHtml(task: SpyTask, spy: number): string {
  const block = blockOf(task, spy, target);
  const time = task === 'relocate' ? '' : hoursHtml(t('fmt.hours', { n: hoursOf(task, spy) }));
  const key = `<kbd class="sp-key">${SPY_TASKS.indexOf(task) + 1}</kbd>`;
  return (
    `<button class="sp-card"${isHot(task) ? ' data-hot' : ''} data-spy-task="${task}"${block ? ' disabled' : ''}>` +
    `<span class="sp-top">${spyTaskIconSvg(task)}<b>${esc(taskName(task))}</b></span>` +
    `<span class="sp-desc">${esc(taskDescription(task, spy))}</span>` +
    `<span class="sp-cost">${block ? `<span class="sp-why">${esc(t(`spy.block.${block}`))}</span>` : `${priceHtml(task, spy)}${time}`}${key}</span>` +
    `</button>`
  );
}

/**
 * Телефон (заказ владельца 2026-11-17): восемь плиток 4×2 — значок, короткое имя, цена.
 * Тап выбирает задание, панель ниже даёт описание, цену, срок и кнопку дальше. Задание,
 * невозможное на выбранном мире, выбрать можно: панель скажет почему, кнопка погашена.
 * На ПК плиток не видно (CSS), там карточки с описаниями.
 */
function tileTask(spy: number): SpyTask {
  if (tileSel && shownTasks(spy).includes(tileSel)) return tileSel;
  return (['recon', ...SPY_TASKS] as SpyTask[]).find((task) => !blockOf(task, spy, target)) ?? shownTasks(spy)[0] ?? 'relocate';
}

function tilesHtml(spy: number): string {
  const sel = tileTask(spy);
  const tiles = shownTasks(spy).map((task) => {
    const cls = `sp-tile${task === sel ? ' sp-on' : ''}${blockOf(task, spy, target) ? ' sp-off' : ''}`;
    return (
      `<button class="${cls}"${isHot(task) ? ' data-hot' : ''} data-spy-sel="${task}" aria-pressed="${task === sel}">` +
      spyTaskIconSvg(task) +
      `<span class="sp-tn">${esc(t(`spy.task.${task}.short`))}</span>` +
      `<span class="sp-tp">${curIc('credits')}<span>${costOf(task, spy)}</span></span></button>`
    );
  }).join('');
  const block = blockOf(sel, spy, target);
  const chips =
    `<span class="sp-chip">${priceHtml(sel, spy)}</span>` +
    (sel === 'relocate' ? '' : hoursHtml(t('spy.task.hours', { n: hoursOf(sel, spy) })));
  return (
    `<div class="sp-tiles">${tiles}</div>` +
    `<div class="sp-detail"${isHot(sel) ? ' data-hot' : ''}>` +
    `<div class="sp-dh">${spyTaskIconSvg(sel)}<b>${esc(taskName(sel))}</b>` +
    `<span class="sp-tag">${t(isHot(sel) ? 'spy.task.kind.hot' : 'spy.task.kind.quiet')}</span></div>` +
    `<p class="sp-dd">${esc(taskDescription(sel, spy))}</p>` +
    (block ? `<p class="sp-why">${esc(t(`spy.block.${block}`))}</p>` : `<div class="sp-chips">${chips}</div>`) +
    `<button class="b btn-main btn-cut sp-go" data-spy-go="${sel}"${block ? ' disabled' : ''}>${spyTaskIconSvg(sel)}${t(target || sel !== 'relocate' ? 'spy.btn.send' : 'spy.btn.pick-world')}</button>` +
    `</div>`
  );
}

/** Окно «Дать задание»: фото, имя и занятие шпиона в шапке, ниже карточки заданий. */
function tasksHtml(spy: number): string {
  const sub = target ? t('spy.win.target', { at: game.placeName(target) }) : statusText(rows().find((r) => r.id === spy)!);
  return (
    `<div class="dpbox spbox"><div class="dp-head sp-head-who"><button class="b btn-second btn-cut sp-back" data-spy-back>‹</button>` +
    photoHtml(spy) +
    `<span class="sp-who"><b class="sp-title">${nameHtml(spy)}${infoHtml(spy)}</b><span class="sp-sub">${esc(sub)}</span></span>` +
    `<button class="dp-close btn-x btn-cut" data-spy-close>✕</button></div>` +
    `<div class="sp-cards">${shownTasks(spy).map((task) => cardHtml(task, spy)).join('')}</div>` +
    tilesHtml(spy) +
    (spyById(spy)?.fleetId ? `<p>${esc(t('spy.carrier.name', { id: spyById(spy)!.fleetId! }))}</p>` : '') +
    (spyById(spy)?.state === 'wait' ? `<button class="b btn-second" data-spy-cancel="${esc(String(spy))}">${t('spy.ask.cancel', { name: esc(nameOf(spy)) })}</button>` : '') +
    `</div>`
  );
}

/** Досье шпиона (правило 5): шапка как у окна заданий, ниже четыре ветки. */
function dossierHtml(spy: number): string {
  const d = spyDossier(spyById(spy) ?? {});
  const sub = `${dossierTitle(d)} · ${t('spy.rank.sum', { n: d.sum })}`;
  return (
    `<div class="dpbox spbox sp-dossier-win"><div class="dp-head sp-head-who"><button class="b btn-second btn-cut sp-back" data-spy-back>‹</button>` +
    photoHtml(spy) +
    `<span class="sp-who"><b class="sp-title">${nameHtml(spy)}</b><span class="sp-sub">${esc(sub)}</span></span>` +
    `<button class="dp-close btn-x btn-cut" data-spy-close>✕</button></div>` +
    dossierBodyHtml(d) +
    `</div>`
  );
}

function askHtml(): string {
  if (!ask) return '';
  const name = esc(nameOf(ask.spy));
  if (ask.kind === 'cancel') {
    return `<div class="sp-ask"><p>${t('spy.ask.cancel', { name })}</p>${askButtons()}</div>`;
  }
  const agent = spyById(ask.spy);
  const selected = ask.fleetId;
  const options = ask.task === 'relocate' ? carriers(ask.planetId) : [];
  const picker = options.length ? `<label>${t('spy.carrier.destination')} <select data-spy-carrier>` +
    (agent?.location !== ask.planetId ? `<option value="">${esc(game.placeName(ask.planetId))}</option>` : '') +
    options.map(id => `<option value="${esc(id)}"${id === selected ? ' selected' : ''}>${esc(t('spy.carrier.name', { id }))}</option>`).join('') +
    '</select></label>' : '';
  const odds = agent?.fleetId ? null : spyOddsFor(ask.planetId, ask.task, rankOf(ask.spy, ask.task));
  const cost = costOf(ask.task, ask.spy);
  const micro = microOf(ask.task, ask.spy);
  const facts = [
    tripText(ask.spy, ask.planetId),
    micro > 0 ? t('spy.task.cost-micro', { c: cost, m: micro }) : cost > 0 ? t('spy.task.cost', { c: cost }) : '',
    odds ? t('side.scan.odds', { s: oddsPct(odds.success), r: oddsPct(odds.risk) }) : '',
  ].filter(Boolean);
  return (
    `<div class="sp-ask"><p>${t('spy.ask.send', { name, at: esc(game.placeName(ask.planetId)), task: esc(taskName(ask.task)) })}</p>` +
    picker +
    (facts.length ? `<p class="sp-facts">${esc(facts.join(' · '))}</p>` : '') +
    askButtons() +
    `</div>`
  );
}
/** Сколько шпион пробудет в пути до мира, игровыми часами вверх; пусто — он уже там. */
function tripText(spy: number, planetId: string): string {
  const s = game.state();
  const rules = ctx(s.time, s);
  const ms = spyTravelMs(s, rules, game.me(), spy, planetId);
  if (!ms) return '';
  const hourMs = HOUR / (rules.config?.timeScale ?? 1);
  return t('spy.ask.trip', { n: Math.max(1, Math.ceil(ms / hourMs)) });
}
const askButtons = () =>
  `<div class="sp-yesno"><button class="b btn-main btn-cut" data-spy-yes>${t('spy.ask.yes')}</button>` +
  `<button class="b btn-second btn-cut" data-spy-no>${t('spy.ask.no')}</button></div>`;

// --- отрисовка ---------------------------------------------------------------

let drawn = '';
let drawnBar = '';

function render(): void {
  const win = document.getElementById('spywin');
  const bar = document.getElementById('spypick');
  if (!win || !bar) return;
  if (step.kind === 'tasks' || step.kind === 'pick') {
    const agent = spyById(step.spy);
    if (!agent || (agent.state !== 'wait' && agent.state !== 'rest')) {
      step = { kind: 'roster' };
      ask = null;
    }
  }
  if (step.kind === 'dossier' && !spyById(step.spy)) step = { kind: 'roster' }; // шпиона больше нет в сети
  const html =
    step.kind === 'roster'
      ? rosterHtml()
      : step.kind === 'tasks'
        ? tasksHtml(step.spy)
        : step.kind === 'dossier'
          ? dossierHtml(step.spy)
          : '';
  // Вопрос «Да / Нет» всегда в окне: во время выбора мира окно держит только его.
  const full = html + askHtml();
  win.classList.toggle('show', full !== '');
  if (full !== drawn) win.innerHTML = drawn = full;
  bar.classList.toggle('show', step.kind === 'pick' && ask === null);
  const barHtml =
    step.kind === 'pick'
      ? `<span>${t('spy.pick.title', { task: esc(taskName(step.task)), name: esc(nameOf(step.spy)) })}</span>` +
        `<button class="b btn-second btn-cut" data-spy-pick-cancel>${t('spy.pick.cancel')}</button>`
      : '';
  if (barHtml !== drawnBar) bar.innerHTML = drawnBar = barHtml;
  patchLiveTimers(win, game.state().time, LIVE);
}

/** Открыть список шпионов; `planetId` — мир карточки, с которой его открыли (правило 4). */
export function openSpyWindow(planetId: string | null = null): void {
  if (!espionageShown(game.sectorZeroToolsHidden())) return;
  target = planetId;
  step = { kind: 'roster' };
  ask = null;
  render();
  game.maybeIntro?.('spies');
}

/** Тап по своему шпиону на карте (SPM-1): свободного — сразу к его заданиям, занятого — в
 *  список, где у его строки кнопка отмены. */
export function openSpyFor(spyId: number): void {
  if (!espionageShown(game.sectorZeroToolsHidden())) return;
  target = null;
  ask = null;
  const row = rows().find((r) => r.id === spyId);
  step = row?.action === 'assign' ? { kind: 'tasks', spy: spyId } : { kind: 'roster' };
  tileSel = null;
  render();
}

/** Досье шпиона `spyId` (правило 5) — из колонки быстрого доступа ПК; «‹» ведёт в список. */
export function openSpyDossier(spyId: number): void {
  if (!espionageShown(game.sectorZeroToolsHidden())) return;
  target = null;
  ask = null;
  step = { kind: 'dossier', spy: spyId, back: 'roster' };
  render();
}

export function closeSpyWindow(): void {
  step = { kind: 'closed' };
  ask = null;
  target = null;
  render();
}

/** Идёт ли выбор мира для задания: тап по карте тогда принадлежит окну. */
export function spyPicking(): boolean {
  return step.kind === 'pick' && ask === null;
}

/** Тап по карте во время выбора мира: мир под пальцем или `null`, если мимо. */
export function spyPickTap(planetId: string | null): void {
  if (step.kind !== 'pick' || ask) return;
  if (!planetId) return;
  const block = blockOf(step.task, step.spy, planetId);
  if (block) return game.note(t(`spy.block.${block}`));
  prepareOrder(step.task, step.spy, planetId);
  render();
}

/** Двери для `main.ts`: кадр (`live` — открытому окну нужна перерисовка по таймеру) и две ступени лестницы «Назад» (BACK-1): выбор мира на
 *  карте (полоса сверху) и само окно. «Назад» на любой из них закрывает выдачу задания. */
export const spyWindow = {
  live: () => step.kind !== 'closed',
  pickOpen: () => step.kind === 'pick',
  winOpen: () => step.kind === 'roster' || step.kind === 'tasks' || step.kind === 'dossier',
  close: () => closeSpyWindow(),
  refresh: () => refreshSpyWindow(),
  archive: () => spyArchive(),
  restore: (records?: readonly SpyRecord[]) => restoreSpyArchive(records),
};

/** Перерисовка по таймеру (`liveWindows.ts`): пересборка только при перемене. */
export function refreshSpyWindow(): void {
  if (step.kind === 'closed') return;
  if (!espionageShown(game.sectorZeroToolsHidden())) return closeSpyWindow();
  render();
}

// --- журнал донесений (SPY-20) -------------------------------------------------

// Архив донесений шпионажа (моих и контрразведки по мне): новые сверху, правила —
// `decisions/spyArchive.ts`. Событие `type`/`payload` даёт записи мир и вид операции.
let spyLog: SpyRecord[] = [];
export function pushSpyLog(text: string, type = '', payload: Record<string, unknown> = {}): void {
  spyLog = pushSpyRecord(spyLog, spyRecordOf(type, payload, game.state().time, text));
  const flash = spyFlashOf(type, payload, game.me()); // SPM-1: вспышка у мира на карте
  if (flash) {
    const spy = typeof payload.spyId === 'number' ? spyById(payload.spyId) : undefined;
    const aboard = spy && spy.state !== 'travel' && type !== 'espionage.detected' ? spy.fleetId : undefined;
    flashSpy(game.state().planets[String(payload.planetId)]?.position, flash, spySignal(type, payload, flash),
      aboard, payload.agentLost === true);
  }
  refreshSpyWindow();
}
/** Строка ленты и журнала о пути своего шпиона (`decisions/spyJourney.ts`); `null` —
 *  событие не о моём шпионе или не о пути. */
export function spyJourneyLine(type: string, p: Record<string, unknown>): string | null {
  const key = spyJourneyKey(type, p, game.me());
  if (!key) return null;
  const id = typeof p.spyId === 'number' ? p.spyId : 0;
  const task = p.kind ?? p.op;
  return t(key, {
    who: nameOf(id) || t('log.spy.who'),
    at: typeof p.planetId === 'string' ? game.placeName(p.planetId) : '',
    task: typeof task === 'string' ? taskName(task as SpyDoing) : '',
  });
}
/** Отправка и путь своего шпиона — в ленту `note` и в журнал; `true`, если событие об этом
 *  (тогда лента дальше его не разбирает). SPY-8: на операцию — с её длительностью. */
export function tellSpyJourney(type: string, p: Record<string, unknown>, note: (text: string) => void): boolean {
  if (type !== 'espionage.sent' && !(SPY_JOURNEY_EVENTS as readonly string[]).includes(type)) return false;
  if (type === 'espionage.sent' && p.owner === game.me() && p.op !== 'relocate') {
    const at = game.placeName(String(p.planetId));
    note(t('log.spy.sent', { at, n: MISSION_HOURS }));
    pushSpyLog(t('log.spy.sent.short', { at }), type, p);
    return true;
  }
  const line = spyJourneyLine(type, p);
  if (line) {
    note(line);
    pushSpyLog(line, type, p);
  }
  return true;
}
/** Рост своего шпиона (SPM-3, правило 9 `decisions/spyRanks.ts`): опыт за дело — тихой
 *  строкой журнала шпионажа, новый ранг — строкой ленты с тостом и в журнал. `true`, если
 *  событие об этом. */
export function tellSpyGrowth(type: string, p: Record<string, unknown>, note: (text: string) => void): boolean {
  if (type !== 'espionage.xp' && type !== 'espionage.rankUp') return false;
  const news = spyGrowthNews(type, p, game.me());
  if (!news) return true;
  const who = nameOf(news.spyId) || t('log.spy.who');
  if (news.key === 'log.spy.xp') {
    pushSpyLog(t(news.key, { who, g: xpText(news.gained), line: lineName(news.line) }), type, p);
    return true;
  }
  const line = t(news.key, { who, line: lineName(news.line), n: news.rank, title: t(`spy.rank.title.${news.rank}`) });
  note(line);
  pushSpyLog(line, type, p);
  return true;
}
/** Архив для сейва схватки. */
export function spyArchive(): SpyRecord[] {
  return [...spyLog];
}
/** Поставить архив: из сейва — его записи, в новой партии — пустой. */
export function restoreSpyArchive(records: readonly SpyRecord[] = []): void {
  clearSpyMarks();
  spyLog = [...records];
}

// --- нажатия -----------------------------------------------------------------

function answer(yes: boolean): void {
  const q = ask;
  ask = null;
  if (!q) return;
  if (q.kind === 'cancel') {
    if (yes) game.playerOrder(cancelSpy(game.me(), q.spy));
    return render();
  }
  if (!yes) return render(); // «Нет» — назад к выбору мира (или к карточкам, если мир уже был)
  if (game.playerOrder(spyOn(game.me(), q.planetId, q.task, q.spy, q.fleetId))) return closeSpyWindow();
  render();
}

function chooseTask(task: SpyTask, spy: number): void {
  const at = target ?? (task === 'relocate' ? null : spyById(spy)?.location);
  if (blockOf(task, spy, at ?? null)) return;
  if (at) {
    prepareOrder(task, spy, at);
  } else {
    step = { kind: 'pick', spy, task };
  }
  render();
}

function onClick(e: Event): void {
  const tg = e.target as HTMLElement;
  const data = (sel: string, key: string) => (tg.closest(sel) as HTMLElement | null)?.dataset[key];
  if (tg.id === 'spywin' && !ask) return closeSpyWindow();
  if (tg.closest('[data-spy-close]')) return closeSpyWindow();
  if (tg.closest('[data-spy-yes]')) return answer(true);
  if (tg.closest('[data-spy-no]')) return answer(false);
  if (tg.closest('[data-spy-pick-cancel]')) return closeSpyWindow();
  if (tg.closest('[data-spy-back]')) {
    step = step.kind === 'dossier' && step.back === 'tasks' ? { kind: 'tasks', spy: step.spy } : { kind: 'roster' };
    return render();
  }
  const info = data('[data-spy-info]', 'spyInfo');
  if (info && (step.kind === 'roster' || step.kind === 'tasks')) {
    const shown = spyById(Number(info)); // номер — из сети игрока, а не из разметки
    if (shown) step = { kind: 'dossier', spy: shown.id, back: step.kind };
    return render();
  }
  const assign = data('[data-spy-assign]', 'spyAssign');
  if (assign) {
    step = { kind: 'tasks', spy: Number(assign) };
    tileSel = null;
    return render();
  }
  const cancel = data('[data-spy-cancel]', 'spyCancel');
  if (cancel) {
    ask = { kind: 'cancel', spy: Number(cancel) };
    return render();
  }
  const sel = data('[data-spy-sel]', 'spySel');
  if (sel && step.kind === 'tasks' && (SPY_TASKS as readonly string[]).includes(sel)) {
    tileSel = sel as SpyTask;
    return render();
  }
  const task = data('[data-spy-task]', 'spyTask') ?? data('[data-spy-go]', 'spyGo');
  if (task && step.kind === 'tasks' && (SPY_TASKS as readonly string[]).includes(task)) {
    return chooseTask(task as SpyTask, step.spy);
  }
  const iw = data('[data-iw]', 'iw');
  if (iw) {
    closeSpyWindow(); // карта должна быть видна — перелетаем к миру из окна разведки
    game.focusWorld(iw);
  }
}

/** Правило 9 `spyTasks.ts`: на ПК цифра 1–8 в окне «Дать задание» нажимает карточку задания.
 *  Остальные клавиши ПК над этим окном молчат (`HOTKEY_SILENT_LAYERS`), так что цифре не с кем
 *  спорить. */
function onKey(e: KeyboardEvent): void {
  if (step.kind !== 'tasks' || ask) return;
  const el = e.target as HTMLElement | null;
  if (el && typingTarget(el.tagName, el.isContentEditable)) return;
  const task = taskOfKey({ code: e.code, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, repeat: e.repeat });
  if (!task) return;
  e.preventDefault();
  chooseTask(task, step.spy);
}

/** Кнопка «Шпионаж» во вторичном меню (рядом с «Сообщениями», `build.mjs`), окно и полоса
 *  выбора мира. */
export function initSpyWindow(host: SpyWindowHost): void {
  game = host;
  for (const id of ['spywin', 'spypick']) {
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      document.body.appendChild(el);
    }
    el.addEventListener('click', onClick);
    el.addEventListener('change', (event) => {
      const select = event.target as HTMLSelectElement;
      if (select.matches('[data-spy-carrier]') && ask?.kind === 'send') ask.fleetId = select.value || undefined;
    });
  }
  document.getElementById('rail-spy')?.addEventListener('click', () => openSpyWindow());
  document.addEventListener('keydown', onKey);
}

/** Короткий список колонки быстрого доступа ПК (`quickDock.ts`): те же строки, что в окне,
 *  и тот же счёт свободных — чтобы список и окно не разошлись. */
export const spyQuick = {
  shown: (): boolean => !!game && espionageShown(game.sectorZeroToolsHidden()),
  count: (): { free: number; total: number } => {
    const list = rows();
    return { free: list.filter((r) => r.action === 'assign').length, total: list.length };
  },
  rowsHtml: (): string => rows().map(rowHtml).join(''),
  has: (id: number): boolean => rows().some((r) => r.id === id),
  name: (id: number): string => nameOf(id),
  patch: (el: HTMLElement): void => patchLiveTimers(el, game.state().time, LIVE),
};
