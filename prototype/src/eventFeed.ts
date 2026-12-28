/**
 * Реакция на события мира и лента (REFM-230): то, чем интерфейс матча отвечает на поток
 * доменных событий. Строка ленты и тост (`note`, `toast`), журнал матча и его зеркало для
 * сводки возвращения (`logLines`, `eventLog`), итоги боёв с ведомостью потерь и счётом
 * войны (`killStats`) и сам разбор пакета событий (`handleEvents`). Его зовут и локальный
 * ход одиночной игры, и снимок сервера.
 *
 * Правила адресатов и текстов живут в чистых модулях рядом (`eventVisibility.ts`,
 * `battleLog.ts`, `gainNews.ts`, `fleetNews.ts` и другие); здесь только их проводка.
 * Рассказы о вахте, герое и стройке зовутся у конвейера приказа (`orderPipeline.ts`,
 * REFM-240), залпы и вспышки ставятся дверями карты (`mapEffects.ts`, REFM-234). Мир на
 * экране, своё место, имена, выбор флота, окна и пульс союзника живут в `main.ts`; модуль
 * получает их хуками {@link initEventFeed}: импорт оттуда был бы циклом.
 */
import type {
  Battle,
  CombatantRef,
  DiplomaticStance,
  DomainEvent,
  GameState,
  StrikeBase,
} from '../../packages/shared-core/src/index';
import {
  engagementOf,
  flashBattles,
  getStance,
  inVisionBloc,
  medalsOf,
  MISSILE_TRAIT,
  unitHasTrait,
} from '../../packages/shared-core/src/index';
import { earnsMerit, sideUnits } from '../../packages/shared-core/src/util/combat';
import { combatantKey } from '../../packages/shared-core/src/state/battle';
import {
  battleTailParts,
  foesPeak,
  headcount,
  hullLeft,
  newMedals,
  rewardParts,
  type ReportPart,
} from '../../decisions/battleReport';
import { t, tData } from '../../localization/runtime';
import { refusalText as errText } from '../../decisions/refusalText';
import { ordnanceLogKey } from '../../decisions/ordnanceLog';
import { hitKey, seenPatrolOver, shuttleHitView } from '../../decisions/shuttleHit';
import { splitSelectTarget } from '../../decisions/splitFollow';
import { battleOutcome, battlePhaseKey, lossTally } from './battleLog';
import {
  declineHeard,
  diploConcernsMe,
  offerAudience,
  offerUnread,
  stanceKey,
  stanceThread,
} from './diploAudience';
import {
  diploOpen,
  diploTab,
  isAiSeat,
  pushSpyLog,
  refreshThreadDiplo,
  refreshOpenPlayerCard,
  showWithdrawnOffer,
  renderDiplo,
  stanceRu,
} from './diploWindow';
import { tellSpyGrowth, tellSpyJourney } from './spyWindow';
import { syncCoalitions } from './coalitionWindow';
import { isMine, seen, seenTail } from './eventVisibility';
import { receiveMapOutcomes } from './mapOutcomes';
import { aaImpact } from './fireEffects';
import { defenseContact } from './aircraftImpacts';
import { lostHullPoint } from './fleetLosses';
import { fleetBadgeBox } from './fleetBadges';
import { fleetPools } from './fleetSummary';
import { flakTier } from './flakTiers';
import { fleetAnchor, fleetPos, strikeBasePos, strikeWorldPos } from './fleetGeometry';
import { destroyHeard, reorgHeard, reorgKey, tradeHeard, tradeSide } from './fleetNews';
import { costText, countdownHMS, displayUnit, TECH_CUR } from './format';
import { defectorEvents, type DefectorHost } from './defectorDialog';
import { matchJournal } from './matchJournal';
import { captureHeard, gainRepaint, researchHeard } from './gainNews';
import { data } from './gameData';
import { heroDiedNews, heroRespawnedNews } from './heroNews';
import { unworld } from './mapCamera';
import { addFlak, flashLanding, flashMines, flashProvince, noticeFlash } from './mapEffects';
import { admits, fleetKnown, fleetNode, known, rememberScan, vision } from './mapFog';
import { markUnread, pushMsg, pushOffer } from './messageLog';
import { isRepeat } from './noteLog';
import { playerOrder, tellBuild, tellHero, tellIntro, tellSteward } from './orderPipeline';
import { sectorRunActive } from './sectorRun';
import { counterLine, spyRepaint } from './spyLog';
import { spyDeed } from '../../decisions/spyDeed';
import { squadronCallsignOf } from './squadronPanel';
import { stewardMine } from './stewardLog';
import { clearEventNotices, combatToast, queueNotice, toast, type CombatNotice } from './toastStack';
import { deathCount, lossOwner, recordLoss, tallyDeath } from './warTally';
import { timeLeft } from './worldQueries';

/** Окно, которое событие перерисовывает, если оно открыто. */
interface Repaintable {
  isOpen(): boolean;
  repaint(): void;
}

/** Что ленте нужно от игры. Мир, место, имена, выбор, окна и пульс союзника — в `main.ts`. */
export interface EventFeedHost {
  /** Мир на экране. */
  world(): GameState;
  /** Своё место. */
  me(): string;
  /** Имена держав по месту. */
  names(): Record<string, string>;
  /** Имя мира для строки — с учётом тумана и переименований. */
  placeName(id: string): string;
  /** Имя соединения: «Флот «ПОЗЫВНОЙ»» или крепость. */
  fleetTitleOf(id: string): string;
  /** Выделить флоты. */
  setFleetSelection(ids: string[]): void;
  /** Флот, деления которого ждёт окно деления, или `null`. */
  splitAwait(): string | null;
  /** Деление дождались: больше не ждать. */
  endSplitAwait(): void;
  /** Древо технологий. */
  techTree(): Repaintable;
  /** Окно боя: держит итог до закрытия. */
  battleWindow(): { ended(battleId: string, text: string): void };
  /** Чип союзника мигает: встреча — приглашение открыть связь. */
  pulseAlly(): void;
}

let game: EventFeedHost;

/** Что окну перебежчика нужно от игры: ответ уходит обычным приказом, новость — в ленту. */
const defectorHost: DefectorHost = {
  state: () => game.world(),
  me: () => game.me(),
  names: () => game.names(),
  placeName: (id) => game.placeName(id),
  order: (action) => playerOrder(action),
  note: (line, quiet) => note(line, undefined, { quiet }),
  spyLog: (line, type, payload) => pushSpyLog(line, type, payload),
};

/** Пакет событий мира — лента, перебежчики (их значок держится по состоянию мира) и
 *  вставки обучения, которые поднимает сам мир. */
export function handleFeed(events: DomainEvent[]): void {
  handleEvents(events);
  defectorEvents(events, defectorHost);
  tellIntro(events);
}

/** Поднять ленту: хуки игры. Зовётся из `main.ts` один раз, до первой строки ленты. */
export function initEventFeed(host: EventFeedHost): void {
  game = host;
}

/** Журнал матча — записи ленты с игровым временем (предел — `noteLog.ts`); разметку по дням
 *  строит `eventLogView.ts`. */
export const logLines = matchJournal.lines;
/** Номер правки журнала: экран пересобирает его разметку, только когда номер сменился. */
export const logVersion = () => matchJournal.version;

// Match-local losses and kills from battles involving this seat.
export let killStats = { destroyed: 0, lost: 0 };
const myBattleLocs = new Set<string>();

// Casualties per contested location (owner → unit → count), accumulated from
// unit.died while a battle runs and paid out as a result note on battle.resolved.
const battleLosses = new Map<string, Record<string, Record<string, number>>>();

// Рапорт о СВОЁМ бое (`decisions/battleReport.ts`, решение владельца 2026-11-01). Итог
// приходит, когда боя в состоянии уже нет, поэтому всё, что для него нужно знать о ходе
// боя, — мои стороны, враги и их пик, медали до боя — запоминается, пока бой идёт.
interface BattleBookEntry {
  loc: string;
  phase: string;
  /** Мои стороны боя: по ним после итога ищутся выжившие. */
  mine: CombatantRef[];
  /** Владельцы вражеских сторон — ключи ведомости потерь (`lossOwner`). */
  foeOwners: Set<string>;
  /** Пик врагов (правило 1). */
  foes: number;
  /** Медали моих сторон в начале учёта: «тип юнита|ключ медали». */
  medals: string[];
}
const battleBook = new Map<string, BattleBookEntry>();
/** Очки за бои (BAL-16) на конце прошлого пакета; `null` — ещё не сняты в этом матче. */
let lastBattlePoints: number | null = null;

// Потери и сбитые вне боя — ПКО, обстрел с орбиты, удар челноков: копятся по узлу и
// стороне и пишутся одной строкой, когда огонь стих. Обстрел идёт непрерывно, и строка на
// каждый отрезок времени засыпала бы журнал.
interface StrayTally {
  at: string;
  mine: boolean;
  units: Record<string, number>;
  firstMs: number;
  lastMs: number;
}
const strays = new Map<string, StrayTally>();
/** Строка пишется, когда огонь по узлу молчит столько реального времени… */
const STRAY_QUIET_MS = 3000;
/** …или когда копится уже столько — непрерывный обстрел не молчит никогда. */
const STRAY_MAX_MS = 30_000;

// ONB-5: a structured, bounded mirror of the event log — feeds the return digest.
export const eventLog = matchJournal.recap;
let lastNoteMsg = '';
let lastNoteAtMs = 0;
/** Append a line to the session log (bounded). Patches the feed if it's on screen.
 *  `quiet` — только журнал, без всплывашки: разведка пишет строку на каждую новую цель,
 *  и тосты поверх карты засыпали бы её как раз тогда, когда флот идёт в чужие земли. */
export function note(
  msg: string,
  at?: string,
  opts?: { quiet?: boolean; alert?: CombatNotice; compact?: string },
) {
  // Защита от повторов и пределы лент — `noteLog.ts` (REFM-101): повтор глушится по
  // РЕАЛЬНОМУ времени, а запись хранит ИГРОВОЕ: окно называет день у первой записи дня, а у
  // остальных — время суток (UIX-5.3, UIX-10.9).
  const nowMs = Date.now();
  if (isRepeat(msg, lastNoteMsg, nowMs, lastNoteAtMs)) return;
  lastNoteMsg = msg;
  lastNoteAtMs = nowMs;
  const time = game.world().time;
  matchJournal.record(at ? { time, msg, at } : { time, msg });
  if (opts?.quiet) return;
  if (opts?.alert)
    combatToast(game.world(), game.me(), opts.alert, game.placeName(opts.alert.planetId));
  else toast(opts?.compact ?? msg, at);
}

export { aimHint, dropAimHint, toast } from './toastStack';

/** Бои моего блока зрения, начало которых журнал уже показал: итог приходит, когда боя в
 *  состоянии нет, и спросить «мой ли он» тогда уже не у кого. */
const engagedBattleIds = new Set<string>();

/** Налёты по моим целям, о которых журнал уже написал (`decisions/shuttleHit.ts`, правило 4):
 *  патруль бьёт каждые 15 минут, а строка нужна одна на налёт. */
const announcedHits = new Set<string>();

/** Дерётся ли в бое `battleId` мой блок зрения — то же правило, что `battleKnown`, для
 *  событий: узел союзного боя может быть не опознан (замечание Codex на #1408). */
function battleEngaged(battleId: unknown): boolean {
  if (typeof battleId !== 'string') return false;
  if (engagedBattleIds.has(battleId) || vision?.engaged.battles.has(battleId)) return true;
  return (
    Object.hasOwn(game.world().battles, battleId) &&
    engagementOf(game.world(), game.me()).battles.has(battleId)
  );
}

/** Текст из частей рапорта: каждая часть — свой ключ локали. */
function partsText(parts: readonly ReportPart[], sep = ''): string {
  return parts.map((part) => t(part.key, part.params)).join(sep);
}

/** Враг ли мне владелец стороны: чужой и не союзник по договору. Ничейный гарнизон — враг. */
function foeOwner(s: GameState, me: string, owner: string | null): boolean {
  if (owner === me) return false;
  if (owner === null) return true;
  const stance = getStance(s, me, owner);
  return stance !== 'alliance' && stance !== 'pact';
}

/** Сколько живых врагов в бою сейчас. */
function aliveFoes(s: GameState, b: Battle, me: string): number {
  let n = 0;
  for (const side of b.sides)
    if (foeOwner(s, me, side.owner)) n += headcount(sideUnits(s, side.ref) ?? []);
  return n;
}

/** Медали стеков моих сторон: «тип юнита|ключ медали» на каждую медаль каждого стека. */
function medalTags(s: GameState, refs: readonly CombatantRef[]): string[] {
  const tags: string[] = [];
  for (const ref of refs)
    for (const stack of sideUnits(s, ref) ?? [])
      if (stack.count > 0) for (const m of medalsOf(stack, data)) tags.push(`${stack.unit}|${m.key}`);
  return tags;
}

/** Сколько врагов уже пало в бою на узле `loc` — по ведомости потерь. */
function fallenFoes(loc: string, foeOwners: ReadonlySet<string>): number {
  const ledger = battleLosses.get(loc);
  if (!ledger) return 0;
  let n = 0;
  for (const [who, units] of Object.entries(ledger))
    if (foeOwners.has(who)) for (const c of Object.values(units)) n += c;
  return n;
}

/** Учесть мои идущие бои: завести запись, дописать новые стороны и обновить пик врагов.
 *  Зовётся в конце пакета — когда ведомость уже приняла его потери. */
function trackBattles(s: GameState, me: string): void {
  for (const b of Object.values(s.battles)) {
    const mine = b.sides.filter((side) => side.owner === me).map((side) => side.ref);
    if (mine.length === 0) continue;
    let entry = battleBook.get(b.id);
    if (!entry) {
      entry = { loc: b.location, phase: b.phase, mine: [], foeOwners: new Set(), foes: 0, medals: medalTags(s, mine) };
      battleBook.set(b.id, entry);
    }
    const keys = new Set(entry.mine.map(combatantKey));
    for (const ref of mine) if (!keys.has(combatantKey(ref))) entry.mine.push(ref);
    for (const side of b.sides) if (foeOwner(s, me, side.owner)) entry.foeOwners.add(lossOwner(side.owner));
    entry.foes = foesPeak(entry.foes, aliveFoes(s, b, me), fallenFoes(b.location, entry.foeOwners));
  }
}

/** Выжившие моих сторон после итога. */
function survivorsOf(s: GameState, refs: readonly CombatantRef[]) {
  return refs.flatMap((ref) => (sideUnits(s, ref) ?? []).filter((st) => st.count > 0));
}

/** Хвост итога своего боя: враги, выбитые, корпус выживших кораблей. */
function battleTail(s: GameState, entry: BattleBookEntry): string {
  const destroyed = fallenFoes(entry.loc, entry.foeOwners);
  const ships = entry.phase === 'ground' ? [] : survivorsOf(s, entry.mine.filter((r) => r.kind === 'fleet'));
  const hull = ships.length > 0 ? hullLeft(ships, (u) => data.units[u]?.stats.hp ?? 0) : undefined;
  const parts = battleTailParts({ foes: Math.max(entry.foes, destroyed), destroyed, ...(hull ? { hull } : {}) });
  return partsText(parts);
}

/** Награды за свой бой без очков (очки сводятся на конце пакета): выслуга и медали. */
function battleMerit(s: GameState, me: string, entry: BattleBookEntry): { veterans: number; medals: { medal: string; unit: string }[] } {
  const veterans = earnsMerit(s, me, data) ? headcount(survivorsOf(s, entry.mine)) : 0;
  const medals = newMedals(entry.medals, medalTags(s, entry.mine)).map((tag) => {
    const [unit = '', key = ''] = tag.split('|');
    return { medal: t(key), unit: displayUnit(unit) };
  });
  return { veterans, medals };
}

/** Записать потерю или сбитого вне боя (копится до тишины). */
function strayDeath(at: string, mine: boolean, unit: string, count: number, nowMs: number): void {
  const key = `${mine ? 'L' : 'K'}|${at}`;
  const tally = strays.get(key) ?? { at, mine, units: {}, firstMs: nowMs, lastMs: nowMs };
  tally.units[unit] = (tally.units[unit] ?? 0) + count;
  tally.lastMs = nowMs;
  strays.set(key, tally);
}

/** Выписать потери вне боя, по которым огонь стих (или копится слишком долго). Зовётся
 *  каждым кадром: на паузе событий нет, а строка дописаться должна. */
export function flushStrayLosses(nowMs: number = Date.now()): void {
  if (strays.size === 0) return;
  for (const [key, tally] of strays) {
    if (nowMs - tally.lastMs < STRAY_QUIET_MS && nowMs - tally.firstMs < STRAY_MAX_MS) continue;
    strays.delete(key);
    const list = Object.entries(tally.units)
      .map(([u, n]) => t('log.stray.unit', { n, u: displayUnit(u) }))
      .join(', ');
    note(t(tally.mine ? 'log.stray.lost' : 'log.stray.killed', { at: game.placeName(tally.at), list }), tally.at);
  }
}

/** Хвост строки начала своего боя: сколько врагов (живы сейчас + пали этим же пакетом). */
function startFoes(
  s: GameState,
  me: string,
  battleId: unknown,
  batchDeaths: ReadonlyMap<string, ReadonlyMap<string, number>>,
): string {
  const b = typeof battleId === 'string' ? s.battles[battleId] : undefined;
  if (!b || !b.sides.some((side) => side.owner === me)) return '';
  let fallen = 0;
  for (const side of b.sides)
    if (foeOwner(s, me, side.owner)) fallen += batchDeaths.get(b.id)?.get(lossOwner(side.owner)) ?? 0;
  const n = aliveFoes(s, b, me) + fallen;
  return n > 0 ? t('log.battle.start.foes', { n }) : '';
}

export function handleEvents(events: DomainEvent[]) {
  // Мир, своё место и имена — хуками игры, раз на пакет: ни одна ветка ниже их не меняет.
  const s = game.world();
  const ME = game.me();
  const NAME = game.names();
  events = events.filter(e => (e.payload as { unobservedBy?: string } | undefined)?.unobservedBy !== ME);
  receiveMapOutcomes(s, ME, events);
  // Instant battles may already have left the snapshot; their events identify the sides.
  const flash = flashBattles(events, s);
  const flashSeen = (id: unknown): boolean =>
    typeof id === 'string' && inVisionBloc(s, ME, flash.get(id) ?? []);
  // Павшие этого пакета по бою и владельцу: строка начала боя пишется, когда первый залп
  // (CMB-4: он на самой встрече) уже снял часть врагов из состояния, — их надо вернуть в
  // счёт «сколько их было». Узлы мин: их срабатывание пишет свою строку с числом павших.
  const batchDeaths = new Map<string, Map<string, number>>();
  const mineLocs = new Set<string>();
  const charged = new Set<string>();
  for (const e of events) {
    const p = e.payload as Record<string, unknown>;
    if (e.type === 'unit.died' && typeof p.battleId === 'string') {
      const per = batchDeaths.get(p.battleId) ?? new Map<string, number>();
      const who = lossOwner(p.owner);
      per.set(who, (per.get(who) ?? 0) + deathCount(p.count));
      batchDeaths.set(p.battleId, per);
    } else if (e.type === 'mines.triggered' && typeof p.at === 'string') mineLocs.add(p.at);
  }
  /** Свои бои, решённые в этом пакете: им строка наград с очками за бой. */
  const rewarded: Array<{ loc: string; veterans: number; medals: { medal: string; unit: string }[] }> = [];
  const nowMs = Date.now();
  for (const e of events) {
    const p = e.payload as Record<string, unknown>;
    if (e.type === 'missileDefense.fired') {
      showMissileDefense(p, ME);
      continue;
    }
    const ordnanceKey = ordnanceLogKey(e.type, p, ME);
    if (ordnanceKey) note(t(ordnanceKey, { damage: Math.round(Number(p.damage) || 0) }));
    if (tellSpyJourney(e.type, p, note)) continue; // SPY-8/23: отправка и путь своего шпиона
    if (tellSpyGrowth(e.type, p, note)) continue; // SPM-3: опыт и новый ранг своего шпиона
    switch (e.type) {
      case 'queue.sped':
        if (p.playerId === ME && p.free) queueNotice(t('speedup.finished'));
        break;
      case 'battle.started':
        // Видимость события — `eventVisibility.ts` (REFM-86): своё всегда, чужое только
        // на опознанном узле. Сеть фогует события на сервере, и местная симуляция обязана
        // повторять тот же фильтр — иначе соло показывает больше, чем сеть.
        if (
          seen(
            isMine([p.attacker as string, p.defender as string], ME),
            known(p.location as string) || battleEngaged(p.battleId) || flashSeen(p.battleId),
          )
        )
          // Чем названы строки боя — `battleLog.ts` (REFM-179): фаза называется ВСЕГДА,
          // потому что орбита и десант — разные бои с разными войсками.
          note(
            t('log.battle.start', {
              at: game.placeName(p.location as string),
              phase: t(battlePhaseKey(p.phase as string | undefined)),
            }) + startFoes(s, ME, p.battleId, batchDeaths),
            p.location as string,
          );
        // Свой бой запоминается: его исход обязан доехать до журнала, даже если узел
        // уйдёт под туман по ходу схватки (правило 3).
        if (isMine([p.attacker as string, p.defender as string], ME))
          myBattleLocs.add(p.location as string);
        if (typeof p.battleId === 'string' && (battleEngaged(p.battleId) || flashSeen(p.battleId)))
          engagedBattleIds.add(p.battleId);
        break;
      case 'battle.resolved': {
        const loc = p.location as string;
        // Потери сводятся ПО ИГРОКУ и приписываются, только если они есть (правила
        // 3–5 в `battleLog.ts`): пустой хвост «· потери:» — строка ни о чём.
        const tally = lossTally(battleLosses.get(loc), (who) => NAME[who] ?? who);
        const out = battleOutcome(p.winner as string | undefined);
        // Свой бой, учтённый, пока шёл: рапорт о врагах и корпусе, а следом — награды.
        const entry = typeof p.battleId === 'string' ? battleBook.get(p.battleId) : undefined;
        const endText =
          t('log.battle.end', {
            at: game.placeName(loc),
            res: out.named
              ? t(out.key, { who: NAME[p.winner as string] ?? (p.winner as string) })
              : t(out.key),
          }) +
          (tally ? t('log.battle.losses', { tally }) : '') +
          (entry ? battleTail(s, entry) : '');
        if (seenTail(myBattleLocs.has(loc) || !!entry, known(loc) || battleEngaged(p.battleId)))
          note(endText, loc);
        if (entry) {
          rewarded.push({ loc, ...battleMerit(s, ME, entry) });
          battleBook.delete(p.battleId as string);
        }
        // Окно на этом бою держит итог до закрытия (решение владельца 2026-09-25): бой у
        // планеты при осаде длится раунд-два, и окно пустело сразу после открытия.
        if (typeof p.battleId === 'string') game.battleWindow().ended(p.battleId, endText);
        battleLosses.delete(loc);
        myBattleLocs.delete(loc);
        if (typeof p.battleId === 'string') engagedBattleIds.delete(p.battleId);
        break;
      }
      case 'technology.researched':
        // Открытие слышит ТОЛЬКО исследователь — `gainNews.ts` (REFM-184): чужие
        // технологии это разведданные, за них в игре платят шпионажем.
        if (researchHeard(p.playerId, ME))
          note(
            t('log.tech.done', {
              tech: tData(
                data.technologies[p.technology as string]?.name ?? (p.technology as string),
              ),
            }),
          );
        // Перерисовка ВНЕ проверки адресата (правило 5): доступность узлов сдвинулась
        // оттого, что событие случилось, а не оттого, что игрок о нём услышал.
        if (gainRepaint('research').techTree && game.techTree().isOpen()) game.techTree().repaint();
        break;
      // RQ-1: очередь исследований работает, пока игрок офлайн, — лента говорит, что она
      // запустила сама и что выбросила. Ручной старт игрок видел своими глазами, о нём молчим.
      case 'technology.research.started':
        if (p.fromQueue === true && researchHeard(p.playerId, ME))
          note(
            t('log.tech.queue-started', {
              tech: tData(
                data.technologies[p.technology as string]?.name ?? (p.technology as string),
              ),
            }),
          );
        break;
      case 'technology.queue.dropped':
        if (researchHeard(p.playerId, ME))
          note(
            t('log.tech.queue-dropped', {
              tech: tData(
                data.technologies[p.technology as string]?.name ?? (p.technology as string),
              ),
            }),
          );
        break;
      // «Хранитель» lifecycle: snapshot at delegation, diff on expiry (the morning report).
      // Что печатает каждое событие вахты и что делается с опорным снимком —
      // `stewardLog.ts` (REFM-176): всё только про СЕБЯ, поза меняет текст, снимок
      // берётся при постановке и гаснет и при снятии, и при возврате, ночная разница
      // печатается только если есть от чего считать, а ресурс несёт ГЛИФ, а не
      // HTML-чип (тост идёт через textContent, в ленту попадает и чужой текст).
      case 'steward.delegated':
        if (stewardMine(p.playerId, ME)) tellSteward('delegated', p);
        break;
      case 'steward.recalled':
        if (stewardMine(p.playerId, ME)) tellSteward('recalled', p);
        break;
      case 'steward.expired':
        if (stewardMine(p.playerId, ME)) tellSteward('expired', p);
        break;
      // Both espionage events are addressed to the ACTOR (`owner`); in NET play the
      // server's fog filter already withholds them from the victim — mirror it here.
      // Кому адресовано событие, что оно говорит и когда перерисовывается ростер —
      // `spyLog.ts` (REFM-177). SPY-2: успех и провал читает ИСПОЛНИТЕЛЬ, замеченную
      // операцию — ЖЕРТВА; пойманный вор называется по имени, неустановленный нет; у
      // кражи ростер перерисовывается ПОСЛЕ проверки адресата (появилась своя строка
      // разведки), у обнаружения — ДО неё (расположение бота двигается в любом случае).
      // SPY-8: агент уходит на задание к миру, итог приходит в конце задания.
      case 'espionage.aborted':
        if (p.owner === ME) {
          const at = game.placeName(String(p.planetId));
          note(t('log.spy.aborted', { at }));
          pushSpyLog(t('log.spy.aborted.short', { at }), e.type, p);
        }
        break;
      case 'intel.stolen': {
        if (p.owner !== ME) break;
        const what = t('log.spy.what.world', { at: game.placeName(String(p.planetId)) });
        // SPY-7: раскрытого агента могли убить — окно открыто, но агента нет.
        // SPY-18: a turned agent is lost the same way, the line says how.
        const lostS = p.agentLost === true;
        const turnedS = lostS && p.agentTurned === true;
        note(t(turnedS ? 'log.spy.success.turned' : lostS ? 'log.spy.success.lost' : 'log.spy.success', { what }));
        pushSpyLog(
          t(
            turnedS
              ? 'log.spy.success.turned.short'
              : lostS
                ? 'log.spy.success.lost.short'
                : 'log.spy.success.short',
            { what },
          ),
          e.type,
          p,
        );
        if (spyRepaint('stolen') === 'after' && diploOpen && diploTab === 'diplo') renderDiplo();
        break;
      }
      // SPY-13: a posted recon agent digs a layer deeper, or is caught on post.
      case 'intel.deepened': {
        if (p.owner !== ME) break;
        const n = Number(p.layer);
        const what = n === 2 ? t('spy.layer.2') : n === 3 ? t('spy.layer.3') : t('spy.layer.4');
        const line = t('log.spy.layer', { at: game.placeName(String(p.planetId)), n, what });
        note(line);
        pushSpyLog(line, e.type, p);
        if (spyRepaint('stolen') === 'after' && diploOpen && diploTab === 'diplo') renderDiplo();
        break;
      }
      case 'intel.lost': {
        if (p.owner !== ME) break;
        const line = t(
          p.agentLost === true
            ? p.agentTurned === true
              ? 'log.spy.intel-lost.turned'
              : 'log.spy.intel-lost.killed'
            : 'log.spy.intel-lost',
          {
          at: game.placeName(String(p.planetId)),
        });
        note(line);
        pushSpyLog(line, e.type, p);
        if (spyRepaint('stolen') === 'after' && diploOpen && diploTab === 'diplo') renderDiplo();
        break;
      }
      case 'espionage.succeeded': {
        // SPY-9: саботаж и кража — итог исполнителю (`decisions/spyDeed.ts`).
        const deed = p.owner === ME ? spyDeed(p) : null;
        if (!deed) break;
        const at = game.placeName(String(p.planetId));
        const params: Record<string, number | string> = { ...deed.params, at };
        if (typeof params.res === 'string') params.res = tData(params.res);
        if (typeof params.what === 'string')
          params.what = data.buildings[params.what]
            ? tData(data.buildings[params.what]!.name)
            : displayUnit(params.what);
        if (typeof params.tech === 'string')
          params.tech = tData(data.technologies[params.tech]?.name ?? params.tech);
        const lostKey = p.agentTurned === true ? 'log.spy.agent-turned' : 'log.spy.agent-lost';
        const line = t(deed.key, params) + (deed.lost ? ` ${t(lostKey)}` : '');
        note(line);
        pushSpyLog(line, e.type, p);
        break;
      }
      // SPY-11: контрразведчик — пост, отзыв, поимка чужого и потеря своего.
      case 'espionage.posted':
      case 'espionage.recalled':
        if (p.owner === ME) {
          const key =
            e.type === 'espionage.posted'
              ? 'log.spy.posted'
              : p.kind === 'recon'
                ? 'log.spy.recalled.recon'
                : 'log.spy.recalled';
          const line = t(key, { at: game.placeName(String(p.planetId)) });
          note(line);
          pushSpyLog(line, e.type, p);
        }
        break;
      case 'espionage.counter.caught':
      case 'espionage.counter.lost':
        if (p.owner === ME) {
          const at = game.placeName(String(p.planetId));
          const dead = p.killed === true || p.agentLost === true;
          const line =
            e.type === 'espionage.counter.caught'
              ? t(dead ? 'log.spy.counter.caught.killed' : 'log.spy.counter.caught', {
                  at,
                  who: NAME[p.spy as string] ?? (p.spy as string),
                })
              : t(dead ? 'log.spy.counter.lost.killed' : 'log.spy.counter.lost', { at });
          note(line);
          pushSpyLog(line, e.type, p);
        }
        break;
      case 'espionage.failed':
        if (p.owner === ME) {
          const whoF = NAME[p.target as string] ?? (p.target as string);
          // SPY-6/7: убитый агент потерян — об этом владелец узнаёт сразу.
          const lost = p.agentLost === true;
          const turnedF = lost && p.agentTurned === true;
          note(t(turnedF ? 'log.spy.fail.turned' : lost ? 'log.spy.fail.lost' : 'log.spy.fail', { who: whoF }));
          pushSpyLog(
            t(turnedF ? 'log.spy.fail.turned.short' : lost ? 'log.spy.fail.lost.short' : 'log.spy.fail.short', {
              who: whoF,
            }),
            e.type,
            p,
          );
        }
        break;
      case 'espionage.detected': {
        if (spyRepaint('detected') === 'before' && diploOpen && diploTab === 'diplo') renderDiplo();
        if (p.owner !== ME) break;
        const what = t('log.spy.what.world', { at: game.placeName(String(p.planetId)) });
        const c = counterLine(p.spy as string | undefined, p.killed === true);
        const who = NAME[p.spy as string] ?? (p.spy as string);
        // SPY-18: the bureau turned the agent — it asks to join us (`espionage.defector`).
        const line =
          p.turned === true
            ? t('log.spy.turned', { who, what })
            : c.named
              ? t(c.key, { who, what })
              : t(c.key, { what });
        note(line);
        pushSpyLog(line, e.type, p);
        break;
      }
      case 'planet.captured':
        // Строку слышит только участник — взявший мир или тот, у кого его взяли
        // (`gainNews.ts`, правило 1, решение владельца 2026-10-06): чужой захват даже на
        // видимом мире — раскрытие информации, ему нет места ни в журнале, ни во
        // всплывающем сообщении, ни в сводке возвращения.
        if (captureHeard(p.owner, p.from, ME)) {
          const words = { who: NAME[p.owner as string] ?? (p.owner as string), at: game.placeName(p.planetId as string) };
          note(p.via === 'transfer' ? t('log.territory-transfer', words) : t('log.capture', words), p.planetId as string);
        }
        // Вспышка и память разведки — по видимости, а не по участию (правило 3):
        // перекраска видимого мира — наблюдение на карте, за туманом не мигает ничего.
        if (seen(isMine([p.owner as string], ME), known(p.planetId as string))) {
          // light the flipped province up in its new owner's colour (fog-gated: only
          // a capture we may see flashes) — re-capture restarts the wave.
          flashProvince(p.planetId as string, p.owner as string);
          // Захват, который игрок ВИДЕЛ, — это знание: записать его в память разведки.
          // Иначе потерянная провинция тем же кадром уходила в туман, заливка брала
          // владельца из снимка кадром раньше, и мир Роя оставался цвета игрока
          // (замечание владельца 2026-09-25: «прошла анимация перекраски — и всё равно зелёная»).
          rememberScan([p.planetId as string]);
        }
        // Тоже ВНЕ проверки видимости (`gainNews.ts`, правило 5): захват за туманом
        // всё равно сдвигает счёт держав, и ростер обязан сходиться с состоянием.
        if (gainRepaint('capture').roster && diploOpen && diploTab === 'diplo') renderDiplo();
        break;
      // SPY-16: a spy caught anywhere is news for the whole match; its two sides have
      // their own, fuller lines already.
      case 'espionage.exposed': {
        const a = String(p.a);
        const b = String(p.b);
        if (a === ME || b === ME) break;
        note(t('log.spy.exposed', { a: NAME[a] ?? a, b: NAME[b] ?? b, at: game.placeName(String(p.planetId)) }));
        break;
      }
      case 'diplomacy.changed': {
        const a = p.a as string;
        const b = p.b as string;
        const st = p.stance as DiplomaticStance;
        const na = NAME[a] ?? a;
        const nb = NAME[b] ?? b;
        // Кому адресована дипломатия — `diploAudience.ts` (REFM-182): у треда две
        // стороны, и чужой паре в нём места нет; у войны свой текст. Тред — собеседник.
        if (diploConcernsMe(a, b, ME)) {
          const thread = stanceThread(a, b, ME);
          pushMsg(
            thread.key,
            st === 'war'
              ? t(stanceKey(st), { a: na, b: nb })
              : t(stanceKey(st), { a: na, b: nb, stance: stanceRu(st).toLowerCase() }),
            true,
            thread.from,
          );
          // YAG-7.3 (решение владельца 2026-09-25): в забеге Sector Zero строки ленты нет.
          // Противник там один — Рой, и его объявление войны на старте штурма повторяло
          // «Экспедиция начата — Рой уже идёт» служебной строкой с именем фракции игрока.
          // Реплика в треде дипломатии выше остаётся.
          if (!sectorRunActive) note(`${na} → ${nb}: ${stanceRu(st)}`);
        }
        if (diploOpen && diploTab === 'diplo') renderDiplo();
        break;
      }
      case 'diplomacy.offered': {
        const from = p.from as string;
        const to = p.to as string;
        const st = p.stance as DiplomaticStance;
        // Кому адресовано предложение — `diploAudience.ts` (REFM-182): своё исходящее
        // объявляется, только если ответа надо ЖДАТЬ (бот отвечает в той же пачке, и
        // строка «отправлено» у него живёт долю секунды и читается как сбой).
        const heard = offerAudience(from, to, ME, isAiSeat(to));
        if (heard === 'incoming') {
          note(
            t('log.diplo.offer', {
              who: NAME[from] ?? from,
              stance: stanceRu(st),
            }),
          );
          pushOffer(from, st, from, t('log.diplo.offer.short', { stance: stanceRu(st) }));
        } else if (heard === 'sent') {
          note(
            t('log.diplo.sent', {
              who: NAME[to] ?? to,
              stance: stanceRu(st),
            }),
          );
          // Своё предложение тоже ложится в личку — запросом «ждём ответа» до ответа.
          pushOffer(to, st, ME, t('log.diplo.offer.short', { stance: stanceRu(st) }));
        }
        if (offerUnread(heard)) markUnread();
        if (diploOpen && diploTab === 'diplo') renderDiplo();
        break;
      }
      case 'diplomacy.withdrawn':
        showWithdrawnOffer(p.from as string, p.to as string, p.stance as DiplomaticStance);
        break;
      case 'diplomacy.declined': {
        const from = p.from as string;
        const to = p.to as string;
        const st = p.stance as DiplomaticStance;
        // Отказ читает только предлагавший (`diploAudience.ts`, правило 5): отклонившему
        // сообщать нечего — он сам только что нажал «отказать».
        if (declineHeard(from, ME)) {
          pushMsg(
            to,
            t('log.diplo.rejected', {
              who: NAME[to] ?? to,
              stance: stanceRu(st),
            }),
            true,
            to,
          );
          note(t('log.diplo.rejected.short', { who: NAME[to] ?? to, stance: stanceRu(st) }));
        }
        if (diploOpen && diploTab === 'diplo') renderDiplo();
        break;
      }
      // RECAP-FOG. Стройка и производство ДРУГОГО игрока в мой журнал не попадают —
      // а журнал и есть источник сводки возвращения (`buildRecap`), так что чужая
      // экономика утекала и в дайджест, и в пуш. Сводка — про МОЮ империю; чужое
      // строительство я узнаю разведкой, а не уведомлением.
      // Что говорит каждое из трёх событий стройки — `buildLog.ts` (REFM-175): «улучшено»
      // называет УРОВЕНЬ, якорь на мир несёт только РАЗРУШЕНИЕ (взрыв — происшествие, к
      // которому игрок прыгнет камерой), а зенитки включает только готовая крепость.
      // Гейт `admits('<тип>')` намеренно стоит В КАЖДОМ case отдельной строкой: его
      // сторожит опись в `recapGate.test.ts`, и общий `admits(e.type, …)` её обходит.
      case 'building.constructed':
        if (!admits('building.constructed', p)) break;
        tellBuild('constructed', p);
        noticeFlash(s.planets[p.planetId as string]?.position); // UIX-4.1: малая вспышка
        break;
      case 'building.upgraded':
        if (!admits('building.upgraded', p)) break;
        tellBuild('upgraded', p);
        noticeFlash(s.planets[p.planetId as string]?.position);
        break;
      // Разрушение — исключение по туману: своё узнаю всегда, чужое лишь там, где ВИЖУ
      // (тот же фог-гейт, что у `aa.fired`). Взрыв на наблюдаемом мире — наблюдение, а
      // не раскрытие.
      case 'building.destroyed':
        if (!admits('building.destroyed', p)) break;
        tellBuild(p.cleared === true ? 'cleared' : 'destroyed', p);
        break;
      case 'unit.built':
        if (!admits('unit.built', p)) break;
        note(
          `🛠️ ${p.count}× ${displayUnit(p.unit as string)} · ${game.placeName(p.planetId as string)}`,
        );
        break;
      case 'army.load.cancelled':
        // AUDM-4: вылет снял идущую погрузку. Своё — чужая погрузка это разведданные.
        if (!admits('army.load.cancelled', p)) break;
        note(
          t('log.army.load-cancelled', {
            n: String(p.count),
            u: displayUnit(p.unit as string),
            at: game.placeName(p.planetId as string),
          }),
          p.planetId as string,
        );
        break;
      case 'fleet.halted':
        // FOG-LEAK: флот встал у закрытой границы, которой игрок не видел (или она закрылась
        // в пути). Своё — строка называет хозяина чужого мира.
        if (!admits('fleet.halted', p)) break;
        note(
          t('log.fleet.halted', {
            f: game.fleetTitleOf(p.fleetId as string),
            to: game.placeName(p.blocked as string),
            who: NAME[p.blocker as string] ?? String(p.blocker),
          }),
          (p.at as string | null) ?? (p.blocked as string),
        );
        break;
      case 'army.unload.cancelled':
        // AUDM-4 и для выгрузки (MSB-9): вылет снял идущую выгрузку, десант остался на борту.
        if (!admits('army.unload.cancelled', p)) break;
        note(
          t('log.army.unload-cancelled', {
            n: String(p.count),
            u: displayUnit(p.unit as string),
            at: game.placeName(p.planetId as string),
          }),
          p.planetId as string,
        );
        break;
      case 'assault.landing': {
        // MSB-9: высадка идёт полтора часа, и прилёт врага её срывает — защитнику нужно
        // узнать о ней сразу, иначе ответить нечем. Видна всем, кто видит мир.
        if (!admits('assault.landing', p)) break;
        const landing: CombatNotice = {
          kind: 'landing',
          fleetId: p.fleetId as string,
          planetId: p.planetId as string,
          owner: p.owner as string,
          doneAt: p.doneAt as number,
        };
        note(
          t('log.assault.landing', {
            at: game.placeName(landing.planetId),
            t: timeLeft(landing.doneAt),
          }),
          landing.planetId,
          { alert: landing },
        );
        break;
      }
      case 'assault.interrupted':
        if (!admits('assault.interrupted', p)) break;
        note(
          t('log.assault.interrupted', { at: game.placeName(p.planetId as string) }),
          p.planetId as string,
        );
        break;
      case 'assault.cancelled':
        if (!admits('assault.cancelled', p)) break;
        note(
          t('log.assault.cancelled', { at: game.placeName(p.planetId as string) }),
          p.planetId as string,
        );
        break;
      // UIX-4.1: свой флот дошёл — малая вспышка на месте (скилл `mobile-game-feel`). Стоянка
      // в точке дороги (`fleet.parked`) — тот же приход, только не в мир. Чужой приход —
      // не моя новость: его видно по самому флоту.
      case 'fleet.arrived':
      case 'fleet.parked': {
        const fleet = s.fleets[p.fleetId as string];
        if (fleet?.owner === ME) noticeFlash(fleetPos(fleet));
        break;
      }
      case 'fleet.launched':
        // Вылет — событие КАРТЫ: чужой флот, поднявшийся на мире, который я вижу,
        // это наблюдение. Но за туманом его быть не должно (как у `aa.fired`).
        if (!admits('fleet.launched', p)) break;
        note(
          t('log.fleet.launched', {
            who: NAME[p.owner as string] ?? (p.owner as string),
            at: game.placeName(p.planetId as string),
          }),
        );
        break;
      case 'aa.fired': {
        const planet = s.planets[p.planetId as string];
        if (!planet || !known(p.planetId as string)) break; // fogged flak stays unseen
        const id = p.fleetId as string;
        const target = s.fleets[id];
        const visible = target && target.location === planet.id && !target.movement && (target.owner === ME || fleetKnown(target));
        const tier = flakTier(p.tier === 'close');
        const sharedCharge = tier === 'orbital' && charged.has(planet.id);
        if (tier === 'orbital') charged.add(planet.id);
        const before = visible && fleetBadgeBox(id)?.model;
        const after = before && fleetPools(target, data);
        addFlak({
          from: { ...planet.position },
          to: aaImpact(visible ? planet.position : lostHullPoint(id), planet.position),
          targetFleetId: visible ? id : undefined,
          hit: before && after ? armorLoss(before, after) : undefined,
          at: performance.now(),
          tier, sharedCharge,
        });
        break;
      }
      // ВСТРЕЧНЫЙ ПЕРЕХВАТ (SHU-1.3) — база подняла дежурное звено навстречу чужому
      // вылету. На карте это ТРЕТИЙ тир огня (`flakTiers.ts`), а не зенитка: спутав их,
      // игрок решит, что его прикрывает пушка, тогда как тратится топливо порта.
      // Современный сервер фиксирует точку попадания до удаления сбитого вылета.
      case 'shuttle.intercepted': {
        const base = { kind: p.baseKind, id: p.baseId } as StrikeBase;
        // Перехват ИЗ ПАТРУЛЯ (SHU-6.3) бьёт из круга, а не с базы: `patrolId` — вылет,
        // который стрелял, и залп выходит из его точки. Иначе — с базы, как подъём звена.
        const patrol = typeof p.patrolId === 'string' ? strikeWorldPos(p.patrolId) : null;
        const home = patrol ?? strikeBasePos(base); // одна функция на «где база» — и здесь, и у трассы
        if (!home) break;
        const carrier = base.kind === 'fleet' ? s.fleets[base.id] : undefined;
        const node = base.kind === 'planet' ? base.id : carrier ? fleetNode(carrier) : null;
        if (p.owner !== ME && !known(node) && !(carrier && fleetKnown(carrier))) break;
        addFlak({
          from: { ...home },
          to: aaImpact((p.impact as { x: number; y: number } | null) ?? strikeWorldPos(p.strikeId as string), home),
          at: performance.now(),
          tier: 'intercept',
        });
        break;
      }
      case 'pd.fired': {
        const ship = s.fleets[p.fleetId as string];
        const from = ship ? fleetPos(ship) : null;
        if (!ship || !from) break;
        if (p.owner !== ME && !fleetKnown(ship))
          break;
        const contact = defenseContact(e);
        addFlak({
          sourceFleetId: ship.id,
          from: { ...from },
          to: aaImpact(contact?.impact ?? (p.impact as { x: number; y: number } | null) ?? strikeWorldPos(p.strikeId as string), from),
          at: contact?.at ?? performance.now(),
          tier: 'pointDefense',
        });
        break;
      }
      // УДАР ШАТТЛОВ ПО ЦЕЛИ (SHU-6.11, `decisions/shuttleHit.ts`) — и налёт по прибытии, и
      // каждый тик патруля. Пятый тир огня (`flakTiers.ts`, правило 7): трасса из видимого
      // источника и вспышка у цели. Концы — СЕЙЧАС, как у зениток (правило 1
      // `fireEffects.ts`): добитый этим ударом флот из мира уже ушёл, и вспышка встаёт над
      // узлом, где он стоял. Жертве — строка в журнале, одна на налёт по цели.
      case 'shuttle.hit': {
        const hit = {
          strikeId: p.strikeId as string,
          owner: p.owner as string,
          targetId: p.targetId as string,
          targetOwner: p.targetOwner as string | null | undefined,
        };
        const planet = s.planets[hit.targetId];
        const fleet = planet ? undefined : s.fleets[hit.targetId];
        const node = planet
          ? hit.targetId
          : fleet
            ? fleetNode(fleet)
            : (p.location as string) || null;
        const targetKnown = planet ? known(hit.targetId) : fleet ? fleetKnown(fleet) : known(node);
        const view = shuttleHitView(hit, ME, targetKnown, announcedHits);
        if (!view.show) break;
        // Флот — в его значок на орбите, а не в центр мира: удар пришёлся по кораблям.
        const anchor = fleet ? fleetAnchor(fleet) : null;
        const to = planet
          ? planet.position
          : anchor
            ? unworld(anchor)
            : node
              ? s.planets[node]?.position
              : null;
        if (to) {
          // Свой вылет — из его точки, чужой — только из патруля, который я вижу (правило 3).
          const from =
            hit.owner === ME
              ? strikeWorldPos(hit.strikeId)
              : seenPatrolOver(vision?.seenPatrols ?? [], hit.owner, to);
          addFlak({
            from: { ...(from ?? to) },
            to: { ...to },
            at: performance.now(),
            tier: 'strike',
          });
        }
        if (view.journal) {
          announcedHits.add(hitKey(hit));
          note(
            t('log.shuttle.hit', {
              what: planet ? game.placeName(hit.targetId) : game.fleetTitleOf(hit.targetId),
            }),
            node ?? undefined,
          );
        }
        break;
      }
      // ROS-2.2 — ответка по челнокам в момент удара. Две точки зрения на одно
      // событие, и обе нужны: свои машины сбили — это счёт за налёт, свои зенитки
      // отработали — это то, ради чего их и строили. Чужую ответку по чужим челнокам
      // журнал не показывает: она не про меня.
      case 'shuttle.repelled': {
        const mine = p.owner === ME;
        if (!mine && p.targetOwner !== ME) break;
        if ((p.downed as number) <= 0) break; // залп был, машин не сбил — строка ни о чём
        note(
          t(mine ? 'log.shuttle.repelled.mine' : 'log.shuttle.repelled.theirs', {
            n: p.downed as number,
            at: game.placeName(p.targetId as string),
          }),
        );
        break;
      }
      // Ракету сбили челноки (SM-3.7b): одна строка обеим сторонам, как у перехвата ПРО.
      // `fleet.destroyed` следом помечен `spent` — «флот уничтожен» о ней не пишется.
      case 'shuttle.missileDowned':
        if (p.owner === ME || p.playerId === ME) note(t('log.shuttle.missile-downed'));
        break;
      // Мину сняли челноки (SM-3.6): так же одна строка обеим сторонам, а `fleet.destroyed`
      // следом помечен `spent`.
      case 'shuttle.mineCleared':
        if (p.owner === ME || p.playerId === ME) note(t('log.shuttle.mine-cleared'));
        break;
      // …и зональное ПВО корабля (решение владельца 2026-10-13) — так же обеим сторонам.
      case 'pd.mineCleared':
        if (p.owner === ME || p.playerId === ME) note(t('log.pd.mine-cleared'));
        break;
      // «Держать патруль» снят ядром (SHU-6.6): помеха сама не пройдёт — эскадра больше не
      // висит, точка за радиусом. Без строки игрок ждал бы патруль над базой, который уже
      // не встанет, и не знал бы почему.
      case 'shuttle.hold.ended':
        if (p.owner !== ME) break;
        note(
          t('log.shuttle.hold-ended', {
            name: squadronCallsignOf(p.squadronId as string),
            why: errText(p.code as string),
          }),
          p.baseKind === 'planet' ? (p.baseId as string) : undefined,
        );
        break;
      case 'market.bought':
        // Сделка слышна обеим сторонам, и сторона выбирает СЛОВО, а не знак числа —
        // `fleetNews.ts` (REFM-181): «купил» и «продал» это разные события в голове.
        if (tradeHeard(p.buyer, p.seller, ME))
          note(
            t('log.market.trade', {
              n: String(p.amount),
              res: TECH_CUR[p.resource as string] ?? tData(p.resource as string),
              paid: String(p.paid ?? '?'),
              side: t(tradeSide(p.buyer, ME)),
            }),
          );
        break;
      case 'fleet.merged':
        if (reorgHeard(p.owner, ME))
          note(t(reorgKey('merged'), { at: game.placeName(p.at as string) }));
        break;
      case 'fleet.split':
        // Чужую реорганизацию наблюдать нечем — на карте виден значок, а не то, что
        // два соединения свели в одно (`fleetNews.ts`, правило 2). В пути места нет.
        if (reorgHeard(p.owner, ME))
          note(
            typeof p.at === 'string'
              ? t(reorgKey('split'), { at: game.placeName(p.at) })
              : t('log.fleet.split-transit'),
          );
        {
          const pick = splitSelectTarget(game.splitAwait(), p, ME);
          if (pick) {
            game.endSplitAwait();
            game.setFleetSelection([pick]);
          }
        }
        break;
      // AUD-16: герой больше не гибнет молча. Только свой — в сети геройские события и
      // так строго адресны владельцу, соло повторяет тот же фильтр (`heroNews.ts`).
      case 'hero.died':
        tellHero(
          heroDiedNews(p, s.heroes?.[p.heroId as string], ME, s.time, (id) => !!s.planets[id]),
        );
        break;
      case 'hero.respawned':
        tellHero(heroRespawnedNews(p, ME, (id) => !!s.planets[id]));
        break;
      // PVR-4.7: босс — часть штурма, и забег объявляет его, как объявляет волны. Имя —
      // ключом по архетипу: у каждой фразы свой падеж, подстановкой его не собрать.
      case 'pve.boss.spawned':
      case 'pve.boss.slain':
        note(t(`boss.${p.hero as string}.${e.type === 'pve.boss.spawned' ? 'spawned' : 'slain'}`));
        break;
      // Глава IV (PVR-7.5): встреча с союзником — связь, общий обзор и приказы. Чип «⬡
      // Союзник» мигает несколько секунд: сама встреча и есть приглашение открыть связь.
      case 'ally.contact':
        if (p.owner !== ME) break;
        note(t('ally.contact.note'));
        game.pulseAlly();
        break;
      // Глава VI (PVR-8.4, §8.4): доки найдены — своим зрением или зрением союзника. Живой
      // сигнал общины; адресат — тот, кто получил сведения (`owner`).
      case 'refuge.found':
        if (p.owner === ME) note(t('refuge.signal'), p.at as string);
        break;
      case 'ally.order.done':
      case 'ally.order.lost':
        if (p.by !== ME) break;
        note(t(e.type === 'ally.order.done' ? 'ally.done' : 'ally.lost'));
        break;
      case 'extraction.completed':
        if (p.owner === ME) note(t('chain.carrier-warning'));
        break;
      // Глава V (PVR-9.5): пленный взят или потерян. Доставку объявляет страница комикса.
      case 'captive.taken':
        note(t(p.by === ME ? 'captive.taken.note' : 'captive.taken.ally'));
        break;
      case 'captive.lost':
        note(t('captive.lost.note'));
        break;
      // PVR-4.7: осада «Поглощения мира» над СВОИМ миром — начало, срыв и гибель мира. Фраза —
      // по архетипу героя, как у появления босса; отсчёт — тем же часам, что у волн.
      case 'hero.siege.started':
      case 'hero.siege.broken':
      case 'hero.siege.done': {
        if (p.victim !== ME) break;
        const arch = s.heroes?.[p.heroId as string]?.archetype;
        if (!arch) break;
        const phrase =
          e.type === 'hero.siege.started'
            ? 'siege'
            : e.type === 'hero.siege.done'
              ? 'devoured'
              : 'siege-broken';
        const world = game.placeName(p.target as string);
        note(
          t(`boss.${arch}.${phrase}`, { world, in: countdownHMS((p.until as number) - s.time) }),
        );
        break;
      }
      case 'fleet.destroyed':
        // Слышит только владелец флота, как в сети (`fleetNews.ts`, правило 4, решение
        // владельца 2026-10-06): чужая гибель — раскрытие информации.
        if (destroyHeard(p, ME))
          note(t('log.fleet.destroyed', { who: NAME[p.owner as string] ?? (p.owner as string) }));
        break;
      // Тёмное событие (`data/events.json`). Гейт СВОЙ, а не общий `admits()`: тот читает
      // `p.owner`, а здесь адресат приезжает как `playerId` — чужая аномалия прошла бы
      // мимо проверки и утекла бы ко мне в журнал вместе с чужой экономикой.
      // Подстановки берутся из `params` правила: карта `resources` даёт по ключу на
      // ресурс (`{metal}`), одиночная пара — `{n}`. Знак несёт сама строка локали, поэтому
      // в подстановку едет модуль: «сожгла 60 энергии», а не «сожгла −60».
      case 'effect.applied': {
        if (p.playerId !== ME) break;
        const params = data.events[p.ruleId as string]?.params ?? {};
        const bundle = params['resources'];
        const amount = params['amount'];
        const vars =
          typeof bundle === 'object' && bundle !== null && !Array.isArray(bundle)
            ? Object.fromEntries(
                Object.entries(bundle).map(([res, v]) => [res, Math.abs(Number(v) || 0)]),
              )
            : { n: Math.abs(Number(amount) || 0) };
        note(
          t(`event.${(p.ruleId as string).replace(/_/g, '-')}`, vars),
          p.planetId as string | undefined,
        );
        break;
      }
      // EVT-2: трофеи с поля боя. Гейт тот же, что у тёмного события, и по той же
      // причине: адресат приезжает как `playerId`, а чужая добыча — чужая экономика.
      // Мешок печатается значками (`costText`), а не прозой: склонять «20 металла /
      // 4 кредита» пришлось бы в коде, а ресурсы задаются данными и список открыт.
      case 'salvage.paid': {
        if (p.playerId !== ME) break;
        const bag = p.resources as Record<string, number> | undefined;
        if (!bag || Object.keys(bag).length === 0) break;
        note(t('log.salvage', { what: costText(bag) }), p.location as string | undefined);
        break;
      }
      // SM-3.5: мины сработали. Жертва и хозяин поля видят сообщение и вспышку на узле;
      // остальным поле неизвестно, и срабатывание тоже.
      case 'mines.triggered': {
        const at = p.at as string;
        const victim = p.owner === ME;
        if (!victim && !(p.by as string[] | undefined)?.includes(ME)) break;
        note(t(victim ? 'log.mines.hit' : 'log.mines.triggered', { n: Number(p.lost) || 0 }), at);
        flashMines(at, p.position as { x: number; y: number } | undefined);
        break;
      }
      case 'unit.died': {
        // Счёт и ведомость наполняются по РАЗНЫМ условиям — `warTally.ts` (REFM-180):
        // счёт это личная статистика (только мои бои), ведомость питает строку ленты,
        // а чужой бой на опознанном узле игрок видит и о цене исхода читает.
        const at = p.at as string;
        if (myBattleLocs.has(at)) killStats = tallyDeath(killStats, p.owner, ME, p.count);
        // Бой блока зрения на неопознанном узле — и мгновенный — платит ведомость той же
        // видимостью, что его начало и итог, иначе строка итога выходит без потерь
        // (замечание Codex на #1418).
        // Вне боя (ПКО, обстрел, челноки) — своя строка, когда огонь стихнет. Ракета не
        // гибнет как юнит (её сбитие пишет `shuttle.missileDowned`), мины пишут своё.
        if (
          typeof p.battleId !== 'string' &&
          typeof at === 'string' &&
          (p.owner === ME || p.killedBy === ME) &&
          !mineLocs.has(at) &&
          !unitHasTrait(data, p.unit as string, MISSILE_TRAIT)
        )
          strayDeath(at, p.owner === ME, p.unit as string, deathCount(p.count), nowMs);
        const lossSeen = battleEngaged(p.battleId) || flashSeen(p.battleId);
        if (seenTail(myBattleLocs.has(at), known(at) || lossSeen)) {
          battleLosses.set(
            at,
            recordLoss(battleLosses.get(at), p.owner, p.unit as string, p.count),
          );
        }
        break;
      }
      case 'assault.ashore': // свой десант ступил на мир — вспышка высадки; последний case, без break
        if (p.owner === ME) flashLanding(s.planets[p.planetId as string]?.position);
    }
  }
  trackBattles(s, ME);
  // Очки за бои (BAL-16) меняются только итогом боя: прирост пакета — награда последнего
  // своего боя в нём. Первый пакет матча — отсчёт, а не награда.
  const points = s.match.battlePoints?.[ME] ?? 0;
  const gained = lastBattlePoints === null ? 0 : points - lastBattlePoints;
  lastBattlePoints = points;
  rewarded.forEach((r, i) => {
    const parts = rewardParts({ points: i === rewarded.length - 1 ? gained : 0, veterans: r.veterans, medals: r.medals });
    if (parts.length > 0)
      note(t('log.battle.reward', { at: game.placeName(r.loc), what: partsText(parts, ', ') }), r.loc);
  });
  flushStrayLosses(nowMs);
  refreshDiplomacyAfterEvents(events, ME);
}

function refreshDiplomacyAfterEvents(events: DomainEvent[], me: string): void {
  if (!events.some(e => e.type.startsWith('diplomacy.') || e.type.startsWith('coalition.'))) return;
  if (events.some(e => (e.type === 'diplomacy.treaty.changed' || e.type === 'diplomacy.embargo.changed') && (e.payload as { to?: string }).to === me)) markUnread();
  refreshThreadDiplo();
  refreshOpenPlayerCard();
  syncCoalitions();
}

/** Смена матча начинает новый журнал, сводку и учёт боёв. */
export function resetEventFeed(): void {
  killStats = { destroyed: 0, lost: 0 };
  myBattleLocs.clear();
  engagedBattleIds.clear(); // id боёв (`battle:0`…) повторяются от матча к матчу (замечание Codex на #1417)
  battleLosses.clear();
  battleBook.clear(); // рапорт о бое и очки — тоже старого матча
  lastBattlePoints = null;
  strays.clear();
  announcedHits.clear();
  lastNoteMsg = '';
  lastNoteAtMs = -Infinity;
  clearEventNotices();
  matchJournal.reset();
}

function showMissileDefense(p: Record<string, unknown>, me: string): void {
  if (p.owner !== me && p.playerId !== me) return;
  const from = p.fromPoint as { x: number; y: number } | undefined;
  const to = p.toPoint as typeof from;
  if (!from || !to || ![from.x, from.y, to.x, to.y].every(Number.isFinite)) return;
  const sourceFleetId = typeof p.sourceFleetId === 'string' ? p.sourceFleetId : undefined;
  addFlak({ tier: 'missileDefense', from, to, sourceFleetId, destroyed: p.destroyed === true, at: performance.now() });
}

// Only classify a hit when two visible gauge readings confirm the loss.
function armorLoss(before: ReturnType<typeof fleetPools>, after: ReturnType<typeof fleetPools>) {
  if (after.hull.cur < before.hull.cur) return 'hull';
  if (after.shield.cur < before.shield.cur) return 'shield';
  return undefined;
}
