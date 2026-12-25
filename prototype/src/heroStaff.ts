import { activeCardRank, cardDescription, cardRankLabel, cardStats } from './heroCardLabels';
import { isHeroCardId, isInnatePassiveCardId } from '../../packages/shared-core/src/util/heroCardSkills';
import { heroWindowLayout, skillInformation, moduleInformation, heroShipStats, productionHeroEquipment, productionHardwareEmpty } from './productionHeroLayout';
import { effectChip } from './moduleEffect';
import { canInstall } from '../../packages/shared-core/src/util/fitting';
import { collectionArt } from './collectionArt';
import { moduleIcon } from './moduleIcons';
import { heroFlagshipHtml, retainedHeroModules } from './heroFlagshipView';
import { cancelHeroMobilization, selectHeroFlagship } from '../../decisions/actions';
import { heroFlagshipUnit } from '../../packages/shared-core/src/state/heroFlagship';
/**
 * «Штаб героев» — the hero pane of the Верфь (STAFF-1, REFM-14).
 *
 * One place for the whole hero loop: deploy reserves (`hero.spawn`), cast abilities
 * (`hero.ability` — built-ins live, typed-but-unwired honestly say «скоро») and
 * refit the hero's ship (`hero.install`). All gates
 * (range/cooldown/cost/slots) are the core's — this only shows them.
 *
 * The pane has no window of its own: it lives inside `shipyard.ts`'s «Герои» tab, so
 * this module hands the yard exactly the two things it asks for — `paneHtml()` and
 * `click(target)`. Ranged casts and deploys cannot resolve here (their target is a tap
 * on the MAP), so they arm the host through `armCast`/`armSpawn` and answer `'close'`.
 *
 * Same REFM shape as the other screens: the markup is pure (`heroStaffBodyHtml` and the
 * per-tab builders) and the view state is a plain value (`HeroView`) normalised by a
 * pure `normalizeHeroView`; only `initHeroStaff(host)` holds anything mutable.
 */
import {
  availableHeroSkillSlots, heroSkillLayout, canDemobilizeHero, heroRefitMode, heroWithPendingKit,
  type HeroRefitMode,
  effectiveStats,
  activeHeroCount,
  heroActiveCap,
  HERO_ACTIVE_CAP,
  matchUnitCost,
  heroModuleSlots,
  moduleAllowed,
  slotUsage,
  type Action,
  type GameState,
  type HeroPassiveDef,
  type ShipSlotType,
  type SlotCounts,
} from '../../packages/shared-core/src/index';
import { t, tData } from '../../localization/runtime';
import { data } from './gameData';
import { esc, cost, fmtHrs, displayUnit } from './format';
import { liveTimerHtml } from './liveTimers';
import { techNeed } from '../../decisions/techNeed';
import { techOfferLabel, techWhyHtml } from './techOffer';
import {
  castHeroAbility,
  installHeroModule,
  uninstallHeroModule,
  equipHeroAbility,
  demobilizeHero,
  unequipHeroAbility,
} from '../../decisions/actions';
import { houseDisplayName } from './setupSeats';
import { heroGradeKey, heroIdentity } from '../../decisions/heroIdentity';
import { commanderAppearance } from './commanderPortrait';
import { paradePortrait } from './profileStudio';
import { heroPortraitHtml } from '../../packages/client/src/heroPortraits';
import { heroRingOf, ringedPortraitHtml } from './heroRingView';
import { worldName } from './planetName';
import { heroDeployHours, heroDeployWorlds } from './heroDeployTargets';
import { emblemTally } from './fleetTally';
import { isWingUnit } from './planetSummary';
import { matchHeroRewards, type HeroReward } from '../../decisions/heroRewards';

type HeroInst = NonNullable<GameState['heroes']>[string];
export type HeroTab = 'overview' | 'abilities' | 'ship';
type Bag = Record<string, number>;

/** What the pane is showing: which hero is focused and which tab is open.
 *  Client-only view state. */
export interface HeroView {
  sel: string | null;
  flagship?: string;
  tab: HeroTab;
}

/** Your heroes, in a stable order (the roster is a map — sort so the chips never jump). */
export function ownHeroes(state: GameState, me: string): HeroInst[] {
  return Object.keys(state.heroes ?? {})
    .sort()
    .map((id) => state.heroes![id]!)
    .filter((h) => h.owner === me && h.stars !== 0);
}

/**
 * What to CALL a hero on screen (AUD-12, tightened by AUD-13). The two kinds of hero
 * are named from two different places, and telling them apart is the whole job:
 *
 * - the MAIN hero is named after its SEAT (`matchSetup` writes `name`): the commander's
 *   callsign in a network match, the house id in a solo one. Neither is a localization
 *   key — `houseDisplayName` translates the house and lets a callsign through untouched;
 * - every other hero is nameless in the state (AUD-13: display text can't live in
 *   `GameState` — one state, one locale per viewer) and is named from its ARCHETYPE,
 *   the same catalog text the selector chips show, so header and chips can't drift.
 *   The `hero.id` fallback below is the broken-data path only.
 */
export function heroDisplayName(hero: HeroInst): string {
  const fallback = hero.name ?? hero.id;
  if (hero.grade === 'main') return houseDisplayName(fallback);
  const identity = heroIdentity(hero.archetype);
  if (identity?.name) return t(identity.name);
  const def = hero.archetype !== undefined ? data.heroes[hero.archetype] : undefined;
  // Две РАЗНЫЕ формы, и один вызов на обе не годится (CONV-12b). Имя архетипа приходит
  // из каталога и теперь английское (`Ravager`) — его переводит `tData()` по слагу
  // `data.ravager`. Запасной путь берёт имя из СОСТОЯНИЯ (`HeroLoadout.name`), а там
  // лежит ключ локали (`hero.arch.destroyer`) — его переводит `t()`.
  return def?.name !== undefined ? tData(def.name) : t(fallback);
}

/** Pull the view back onto legal ground before it is rendered: a focus on a hero you no
 *  longer own (or none yet) snaps to the first of your roster. Pure — it returns the
 *  corrected view instead of editing it, so the markup never writes to state. */
export function normalizeHeroView(state: GameState, me: string, view: HeroView): HeroView {
  const mine = ownHeroes(state, me);
  if (!mine.length) return view.sel === null ? view : { ...view, sel: null };
  if (mine.some((h) => h.id === view.sel)) return view;
  return { ...view, sel: mine[0]!.id };
}

const HERO_BRANCH_RU: Record<string, string> = {
  transhuman: 'hero.branch.transhuman',
  psionic: 'hero.branch.psionic',
};
// Ключи степеней — ОДИН дом на карточку, чип и досье (HERO-12). Раньше эта карта жила
// локальной переменной внутри досье, и «редкость» была подписана ровно в одном месте
// экрана; теперь по ней же красится обводка, и вторая копия разошлась бы молча.
const HERO_GRADE_KEY: Record<string, string> = {
  common: 'hero.grade.common',
  rare: 'hero.grade.rare',
  legendary: 'hero.grade.legendary',
  main: 'hero.grade.main',
};
/** The cooldown slot an ability occupies — mirrors the core's `cooldownKey`. Exported
 *  because the map's command menu shows the same cooldown on the same ability. */
export const heroCdKey = (type: string): string =>
  type === 'temp_lane' ? 'path' : type === 'annihilate' ? 'annihilate' : `fx:${type}`;
// Ability types the game kernel can actually resolve: the three heroModule
// built-ins (`temp_lane`, `annihilate` and the boss's siege `devour`, PVR-4.7) + every
// `hero.effect.<type>` the kernel's MODULES provide (heroEffects →
// recall/aura/reveal/jump/decoy). Types not here have no engine effect yet → the «скоро»
// badge. Keeping this list in step with `heroEffectsModule` is the whole job of the
// parity test in `heroStaff.test.ts`: a provider added there and forgotten here gives a
// silently uncastable ability — exactly how `station.deploy` sat unreachable for months.
export const HERO_CASTABLE = new Set([
  'pursuit',
  'temp_lane',
  'annihilate',
  'devour',
  'recall',
  'aura',
  'reveal',
  'jump',
  'decoy',
]);
// STAFF-1 shape: one focused hero + tabs (Обзор / Способности / Корабль). The skill tree
// is gone (HPR-1.7.1, owner 2026-12-07).

/** Human short labels for a passive's hook (what the bonus actually does). */
const HERO_HOOK_RU: Record<string, string> = {
  'fleet.speed': 'hero.hook.fleet-speed',
  'combat.damage': 'hero.hook.combat-damage',
};
/** A passive rendered as a one-line bonus, e.g. «+10% скорость флота» / «+8% урон · r300». */
function heroPassiveLine(pid: string, hero?: HeroInst): string {
  const rank = activeCardRank(pid, hero?.skillRanks);
  if (rank && isInnatePassiveCardId(pid)) return cardStats(pid, rank);
  const p = data.heroPassives[pid];
  if (!p) return t(pid);
  const pct = Math.round((p.params.bonus ?? 0) * 100);
  const r = p.params.radius ? ` · r${p.params.radius}` : '';
  return `+${pct}% ${t(HERO_HOOK_RU[p.hook] ?? p.hook)}${r}`;
}

/** The «Герои» pane body: selector chips → identity header → tabs → active tab. */
function heroStaffBodyHtml(state: GameState, me: string, view: HeroView, res: Bag): string {
  const mine = Object.keys(state.heroes ?? {})
    .sort()
    .map((id) => state.heroes![id]!)
    .filter((h) => h.owner === me && h.stars !== 0);
  if (!mine.length) return `<div class="hx-note">${t('hero.hq.empty')}</div>`;
  const active = activeHeroCount(state, me);
  const cap = heroActiveCap(state, me, data);
  const hero = mine.find((h) => h.id === view.sel) ?? mine[0]!;
  const def = hero.archetype !== undefined ? data.heroes[hero.archetype] : undefined;
  const dead = hero.alive === false;
  const fleet = !dead && hero.fleetId !== undefined ? state.fleets[hero.fleetId] : undefined;

  // Roster: the ring and one status line say where each hero is (HPR-1.8.3 mock-up); the
  // «on the map a of c» count sits in the window's head (`heroWindow.ts`).
  let chips = `<div class="hx-chips">`; let statusLabel = ''; let statusTone = '';
  for (const h of mine) {
    const d = h.archetype !== undefined ? data.heroes[h.archetype] : undefined;
    const ring = heroRingOf(state, h);
    const st = heroStatusHtml(state, h);
    if (h.id === hero.id) { statusLabel = st; statusTone = ring.tone; }
    chips +=
      `<button class="hx-chip g-${heroGradeKey(h.grade)}${h.id === hero.id ? ' sel' : ''}${d?.branch === 'psionic' ? ' ps' : ''}" data-hsel="${h.id}">` +
      `${ringedPortraitHtml(h.archetype, ring)}<span class="hx-cname" title="${esc(heroDisplayName(h))}">${esc(heroDisplayName(h))}</span>` +
      `<span class="hx-cst t-${ring.tone}">${st}</span><span class="hx-cshort t-${ring.tone}">${heroStatusShort(state, h)}</span></button>`;
  }
  chips += `</div>`;
  if (state.techRules?.ruleset === 'main' && cap < HERO_ACTIVE_CAP)
    chips += `<div class="hx-note">${t('hero.hq.slot-research')}</div>`;

  // identity header — name, branch, deploy state, aggregated build bonuses
  const mobilizing = hero.mobilization
    ? hero.mobilization.queued ? t('build.state.waiting') : t('hero.hq.mobilizing', { time: liveTimerHtml(hero.mobilization.readyAt, 'hms') })
    : null;
  const deployLabel = state.techRules?.ruleset === 'main' ? t('hero.win.go') : t('hero.hq.deploy');
  const canRecall = fleet && hero.stars !== undefined && canDemobilizeHero(state, hero);
  const recall = fleet && hero.stars !== undefined
    ? `<button class="hx-btn btn-second" data-hrecall="${esc(hero.id)}" ${canRecall ? '' : 'disabled'}>${t('hero.hq.recall')}</button>`
      + (canRecall ? '' : `<small class="hx-note">${t('hero.hq.recall-requirements')}</small>`)
    : '';
  // A hero an older save left waiting on a world's line (before HPR-1.8.2) is cancelled
  // here: the production queue no longer lists heroes.
  const unqueue = hero.mobilization?.queued
    ? `<button class="hx-btn btn-second danger" data-hcancel="${esc(hero.id)}">${t('hero.win.cancel')}</button>` : '';
  const deploy = mobilizing ? `<span class="hx-note">${mobilizing}</span>${unqueue}` : dead && ((hero.stars === undefined && state.techRules?.ruleset !== 'main') || (hero.cooldowns.respawn ?? 0) > state.time)
    ? (hero.cooldowns.respawn ?? 0) > state.time
      ? heroFallenHtml(hero.cooldowns.respawn!)
      : `<span class="hx-dead">${t('hero.hq.dead')}</span>`
    : fleet
      ? `<span class="hx-dep">⚓ ${esc(typeof fleet.location === 'string' ? fleet.location : t('hero.hq.enroute'))}</span>` + recall
      : heroDeployActions(state, me, hero, deployLabel, active >= cap, res);
  const portrait = ringedPortraitHtml(hero.archetype, heroRingOf(state, hero));
  const gradeKey = heroGradeKey(hero.grade);
  const ident =
    `<div class="hx-ident g-${gradeKey}${def?.branch === 'psionic' ? ' ps' : ''}">` +
    `<div class="hx-irow">${portrait}<span class="hx-name">${esc(heroDisplayName(hero))}</span>` +
    // Редкость подписана СЛОВОМ, а не только цветом обводки: цветом одним нельзя —
    // его не различит дальтоник и не передаст скриншот в оттенках серого.
    `<span class="hx-tag hx-gtag">${esc(t(HERO_GRADE_KEY[gradeKey] ?? 'hero.grade.common'))}</span>` +
    (def?.branch
      ? `<span class="hx-tag">${esc(t(HERO_BRANCH_RU[def.branch] ?? def.branch))}</span>`
      : '') +
    `<span class="hx-role">${esc(tData(def?.name ?? ''))}</span><span class="pw-hero-status t-${statusTone}">${statusLabel}</span></div>` +
    `</div>`;


  // HPR-1.6.1: while a refit runs the screen shows the ORDERED kit — otherwise the player's
  // change would look ignored until the dock time ends; `mode` says where and at what price.
  const mode = heroRefitMode(state, hero, data);
  const shown = heroWithPendingKit(state, hero);
  const locked = mode.kind === 'blocked';
  const refit = refitLineHtml(mode, res);
  const hardware = state.match.flagshipModules !== false;
  const ship = heroFlagshipHtml(state, shown, view.flagship) +
    (hardware ? heroShipHtml(shown, state.players[hero.owner], locked) : heroShipStats(shown, heroHullOf(shown)));


  const innate = (hero.stars !== undefined || state.players[hero.owner]?.heroSkillPresets) && hero.archetype ? heroSkillLayout(hero.archetype, data).innate : undefined;
  return heroWindowLayout(chips, ident + refit, deploy, heroAbilitiesHtml(shown, state.time, innate, locked, hero), ship, heroOverviewHtml(shown, state.time, innate, hardware, fleet, locked, hero));
}

/** Where and at what price a kit change goes right now (HPR-1.6.1/1.6.2) — said BEFORE the
 *  press: the price, the dock time, or why not («only at the capital»). Reserve says nothing. */
function refitLineHtml(mode: HeroRefitMode, res: Bag): string {
  const line =
    mode.kind === 'dead' ? t('hero.refit.dead', { c: cost(mode.cost, res) })
    : mode.kind === 'dock' ? mode.hours > 0
      ? t('hero.refit.dock', { c: cost(mode.cost, res), h: fmtHrs(mode.hours) })
      : t('hero.refit.dock-now', { c: cost(mode.cost, res) })
    : mode.kind === 'refitting' ? t('hero.refit.running', { time: liveTimerHtml(mode.doneAt, 'hms') })
    : mode.kind === 'blocked' ? t(REFIT_BLOCKED_KEY[mode.code])
    : '';
  return line ? `<p class="hx-note pw-hero-refit">${line}</p>` : '';
}
const REFIT_BLOCKED_KEY: Record<Extract<HeroRefitMode, { kind: 'blocked' }>['code'], string> = {
  E_NOT_AT_CAPITAL: 'hero.refit.not-at-capital',
  E_IN_BATTLE: 'hero.refit.in-battle',
  E_HERO_MOBILIZING: 'hero.refit.mobilizing',
};

function skillSlotsOf(hero: HeroInst): number {
  return availableHeroSkillSlots(hero, data);
}

/** The hull the hero's ship is made of — mirrors the core's `heroShipUnit`. */
function heroHullOf(hero: HeroInst): string { return heroFlagshipUnit(hero, data); }

/** The reserve hero's actions. «Мобилизовать» shows the hull's price (paid at the start)
 *  and hours, and opens the map: the world is tapped there (HPR-1.8.3). Landing at an allied world / aboard an own fleet is the hero's own skill: a separate
 *  button that picks the place on the map. A missing technology
 *  replaces the buttons with the same requirement row the unit cards show. */
function heroDeployActions(state: GameState, me: string, hero: HeroInst, label: string, full: boolean, res: Bag): string {
  const hull = heroHullOf(hero);
  const need = techNeed(state, me, data, 'unit', hull);
  if (need)
    return `<div class="pw-requirements" role="status"><div class="pw-requirement-row">${techWhyHtml(need)}<button data-bw-tech="${esc(need.offer)}">${techOfferLabel(need)}</button></div></div>`;
  const price = state.techRules?.ruleset === 'main' ? matchUnitCost(state, data.units[hull]) ?? {} : {};
  const deployHours = heroDeployHours(state, hero);
  const hours = deployHours === null ? '' : ` · ◷ ${fmtHrs(deployHours)}`;
  const priced = (Object.values(price).some((v) => v > 0) ? cost(price, res) : '') + hours;
  const off = full ? ' disabled' : '';
  const perks = (hero.abilities ?? []).map((a) => (a !== null ? data.heroAbilities[a]?.type : undefined));
  const land = (['spawn_allied', 'spawn_fleet'] as const)
    .filter((type) => perks.includes(type))
    .map((type) => `<button class="hx-btn btn-second" data-hspawn-map="${esc(hero.id)}"${off}>${t(type === 'spawn_allied' ? 'hero.hq.land-ally' : 'hero.hq.land-fleet')}</button>`)
    .join('');
  // HPR-1.8.3 (owner 2026-12-09): the button opens the MAP — the world is tapped there, and
  // every world it may take carries the hours (`heroDeployTargets.ts`).
  const worlds = heroDeployWorlds(state, me, hero);
  return `<div class="hw-mobilize"><div class="hw-mob-info"><b>${t('hero.win.mobilization')}</b>${priced ? `<span class="hw-mob-cost">${priced}</span>` : ''}<small class="hw-own">${t('hero.win.own-timer')}</small></div>` +
    `<div class="hw-mob-go"><button class="hx-btn btn-main" data-hspawn="${esc(hero.id)}"${worlds.length ? '' : ' disabled'}${off}>${esc(label)}</button></div>${land}</div>`;
}

/** A fallen hero (HPR-1.8.3 mock-up): the return countdown is the screen's news, so it is
 *  set large, and the mobilize button stays in its place, greyed, saying when it wakes. */
function heroFallenHtml(respawnAt: number): string {
  return `<div class="hw-fallen"><div class="hw-fallen-info"><small>${t('hero.win.fallen-back')}</small>` +
    `<b class="hw-fallen-time">${liveTimerHtml(respawnAt, 'hms')}</b></div>` +
    `<button class="hx-btn btn-main" data-hfallen disabled>${t('hero.win.go-after-return')}</button></div>`;
}

/** The phone strip's word under a ring (owner's mock-up): the countdown alone while one
 *  runs, otherwise «на карте» / «резерв». */
function heroStatusShort(state: GameState, h: HeroInst): string {
  const m = h.mobilization;
  if (m) return m.queued ? t('build.state.waiting') : liveTimerHtml(m.readyAt, 'hms');
  if (h.alive === false)
    return (h.cooldowns.respawn ?? 0) > state.time ? liveTimerHtml(h.cooldowns.respawn!, 'hms')
      : h.stars === undefined ? t('hero.hq.dead') : t('hero.hq.reserve');
  return h.fleetId !== undefined && state.fleets[h.fleetId] ? t('hero.win.short-map') : t('hero.hq.reserve');
}

/** One status line under a hero's name: where it is and, while a countdown runs, when it
 *  changes — «на карте · METIS-14», «выйдет через 6:40», «вернётся через 9:52». */
function heroStatusHtml(state: GameState, h: HeroInst): string {
  const m = h.mobilization;
  if (m) {
    if (m.queued) return t('build.state.waiting');
    const w = state.planets[m.target] ? ` · ${esc(worldName(state, m.target))}` : '';
    return t('hero.win.out-in', { time: liveTimerHtml(m.readyAt, 'hms') }) + w;
  }
  if (h.alive === false)
    return (h.cooldowns.respawn ?? 0) > state.time
      ? t('hero.win.back-in', { time: liveTimerHtml(h.cooldowns.respawn!, 'hms') })
      : h.stars === undefined ? t('hero.hq.dead') : t('hero.hq.reserve');
  const fleet = h.fleetId !== undefined ? state.fleets[h.fleetId] : undefined;
  if (!fleet) return t('hero.hq.reserve');
  const at = typeof fleet.location === 'string' && state.planets[fleet.location] ? esc(worldName(state, fleet.location)) : t('hero.hq.enroute');
  return t('hero.win.on-map-at', { w: at });
}

/** Module bays of the hero's ship — the core's own `heroModuleSlots`, not a copy: the
 *  hull's typed slots, the grade's bonus (§0.38 — only the main hero has one) and the
 *  hero's Sector Zero star bays. A mirror here would miss whatever the core adds next, as it
 *  missed the star bays. */
function heroBaysOf(hero: HeroInst): SlotCounts {
  return heroModuleSlots(hero, heroHullOf(hero), data);
}

/** A passive that is worn in a skill slot (PVR-6.16), or undefined for an always-on one. */
function slottedPassive(id: string): HeroPassiveDef | undefined {
  const def = data.heroPassives[id];
  return def?.slotted ? def : undefined;
}

/** Passives that act right now: always-on ones, and slotted ones only while worn — the
 *  same rule the core's `passiveBonus` applies, so the panel never lists a dead bonus. */
function activePassivesOf(hero: HeroInst): string[] {
  const worn = wornOf(hero);
  return (hero.passives ?? []).filter((p) => !slottedPassive(p) || worn.includes(p));
}

/** What the hero WEARS. Mirrors the core's `equippedOf`, including its legacy fallback:
 *  no `equipped` field ⇒ an old loadout where owning and wearing were one thing. */
function wornOf(hero: HeroInst): string[] {
  if (hero.equipped !== undefined) return hero.equipped;
  return (hero.abilities ?? []).filter((a): a is string => a !== null);
}

/**
 * The abilities tab — SLOTS, and a pool to fill them from (HPR-1.2).
 *
 * Reads as the ship loadout does on purpose: a slot is a BAY, the same shape the
 * shipyard uses for hull modules, so the two screens teach one language instead of two.
 * Filling one is tap-a-slot → tap-an-item, the interaction the whole app already uses;
 * dragging is a later layer over exactly this, never instead of it (it is also the only
 * thing that works from a keyboard).
 *
 * Three rules the layout has to keep:
 *  · the budget is a NUMBER (`2/3`), not only pips — pips stop being countable past
 *    four and never say how much room is left;
 *  · an ability that does not fit is shown DIMMED WITH ITS REASON, never hidden —
 *    hiding it would make the screen lie about what the player owns;
 *  · spawn-markers are perks, not slots: they ride in the pool and cost nothing to
 *    carry, because `hero.spawn` reads them from what the hero OWNS.
 */
function heroAbilitiesHtml(hero: HeroInst, now: number, innate: string | undefined, locked = false, active = hero): string {
  const cardSuffix = (id: string): string => {
    if (id === 'pursuit') return ` · ${hero.pursuitRank} · ${t('rarity.legendary')}`;
    const rank = activeCardRank(id, hero.skillRanks);
    return rank && isHeroCardId(id) ? ` · ${cardRankLabel(rank)} · ${esc(cardStats(id, rank))}` : '';
  };
  const dead = hero.alive === false;
  // Slots hold abilities AND slotted passives (PVR-6.16): one list, one budget.
  const owned = [
    ...(hero.abilities ?? []).filter((a): a is string => a !== null && !!data.heroAbilities[a]),
    ...(hero.passives ?? []).filter((p) => !!slottedPassive(p)),
  ];
  const worn = wornOf(hero).filter((a) => a === innate || !!data.heroAbilities[a] || !!slottedPassive(a));
  const current = wornOf(active);
  const pending = '<span class="hx-badge cd">' + t('hero.refit.pending-skill') + '</span>';
  function castControl(ab: string) {
    if (!current.includes(ab)) return pending;
    const ad = data.heroAbilities[ab]!;
    // Срок кулдауна — живой узел (`liveTimers.ts`): цифры в разметке пересобирали бы окно.
    const cdAt = hero.cooldowns?.[heroCdKey(ad.type)] ?? 0;
    return cdAt > now
        ? `<span class="hx-badge cd">${t('hero.abil.cooldown', { h: liveTimerHtml(cdAt, 'hrs') })}</span>`
        : !hero.fleetId ? `<span class="hx-badge">${t('production.after-mobilization')}</span>`
        : HERO_CASTABLE.has(ad.type)
          ? `<button class="hx-btn btn-second" data-hcast="${hero.id}" data-ab="${ab}" ${dead ? 'disabled' : ''}>${ab === 'pursuit' || (ad.range ?? 0) > 0 ? t('hero.abil.pick-target') : t('hero.abil.activate')}</button>`
          : `<span class="hx-badge">${t('hero.abil.soon')}</span>`;
  }
  const slots = skillSlotsOf(hero);
  const free = Math.max(0, slots - worn.length);

  // --- слоты: занятые отсеки + пустые приглашения ---------------------------
  const bays: string[] = [];
  for (const ab of worn) {
    if (ab === innate && data.heroPassives[ab]) {
      const effect = data.heroPassives[ab]!;
      bays.push(`<div class="hx-bay on">${collectionArt('skill', ab)}<div class="hx-grow"><span class="hx-an">${esc(tData(effect.name))}${cardSuffix(ab)}</span>` +
        skillInformation(tData(effect.name), cardDescription(ab, t(effect.description ?? ''), hero.skillRanks), collectionArt('skill', ab)) +
        `</div><span class="hx-badge">🔒 ${t('arsenal.heroes.skills')}</span></div>`);
      continue;
    }
    const pd = slottedPassive(ab);
    if (pd) {
      // A worn passive has nothing to cast: it simply acts while it sits here.
      bays.push(
        `<div class="hx-bay on">${collectionArt('skill', ab)}<div class="hx-grow"><span class="hx-an">${esc(tData(pd.name))}</span>` +
          `${skillInformation(tData(pd.name), t(pd.description ?? ''), collectionArt('skill', ab))}</div>` +
          `<div class="hx-bayact">${current.includes(ab) ? '<span class="hx-badge on">' + t('hero.tree.passive') + '</span>' : pending}` +
          `<button class="pw-skill-remove btn-x" aria-label="${t('hero.slot.remove')}" data-hunequip="${hero.id}" data-ab="${ab}" ${locked ? 'disabled' : ''}>×</button>` +
          `</div></div>`,
      );
      continue;
    }
    const ad = data.heroAbilities[ab]!;
    const cast = castControl(ab);
    bays.push(
      `<div class="hx-bay on">${collectionArt('skill', ab)}<div class="hx-grow"><span class="hx-an">${esc(tData(ad.name))}${cardSuffix(ab)}</span>` +
        `${skillInformation(tData(ad.name), cardDescription(ab, t(ad.description ?? ''), hero.skillRanks), collectionArt('skill', ab))}</div>` +
        `<div class="hx-bayact">${cast}` +
        (ab === innate ? `<span class="hx-badge">🔒 ${t('arsenal.heroes.skills')}</span>` : `<button class="pw-skill-remove btn-x" aria-label="${t('hero.slot.remove')}" data-hunequip="${hero.id}" data-ab="${ab}" ${locked ? 'disabled' : ''}>×</button>`) +
        `</div></div>`,
    );
  }
  for (let i = 0; i < free; i += 1) {
    bays.push(`<button class="hx-bay off" data-htab="abilities">${t('hero.slot.empty')}</button>`);
  }

  if (hero.stars !== undefined) {
    const ceiling = hero.grade ? data.heroGrades[hero.grade]?.skillSlots ?? 1 : 1;
    for (let star = slots + 1; star <= ceiling; star++) {
      bays.push(`<div class="hx-bay off">🔒 ${t('hero.slot.required-stars', { n: star })}</div>`);
    }
  }

  // --- пул: чем владеет, но не носит ----------------------------------------
  const perks = owned.filter(ab => data.heroAbilities[ab]?.type.startsWith('spawn_'));
  const pool = owned.filter((ab) => !worn.includes(ab) && !perks.includes(ab));
  let poolHtml = '';
  // HPR-1.7.2: a skill tied to other hulls stays in the pool, dimmed, naming the hull it needs.
  const needsHull = (ab: string): string => {
    const hulls = (data.heroAbilities[ab] ?? data.heroPassives[ab])?.hulls;
    return hulls && !hulls.includes(heroHullOf(hero))
      ? `<span class="hx-badge">${t('hero.slot.needs-hull', { hull: hulls.map(displayUnit).join(', ') })}</span>`
      : '';
  };
  for (const ab of pool) {
    const pd = slottedPassive(ab);
    if (pd) {
      const action =
        needsHull(ab) ||
        (free > 0
          ? `<button class="hx-btn btn-second" data-hequip="${hero.id}" data-ab="${ab}" ${locked ? 'disabled' : ''}>${t('hero.slot.equip')}</button>`
          : `<span class="hx-badge">${t('hero.slot.full')}</span>`);
      poolHtml +=
        `<div class="hx-row${free > 0 && !needsHull(ab) ? '' : ' dim'}"><div class="hx-grow">` +
        `<span class="hx-an">${collectionArt('skill', ab)}${esc(tData(pd.name))}</span>` +
        `${skillInformation(tData(pd.name), t(pd.description ?? ''), collectionArt('skill', ab))}<span class="hx-badge">${t('hero.tree.passive')}</span></div>${action}</div>`;
      continue;
    }
    const ad = data.heroAbilities[ab]!;
    const live = current.includes(ab);
    const perk = ad.type.startsWith('spawn_');
    // Перк слот не занимает — он всегда «при герое», и кнопки надевания у него нет.
    const action = perk
      ? `<span class="hx-badge">${t('hero.abil.deploy-perk')}</span>`
      : needsHull(ab) || (free > 0
        ? `<button class="hx-btn btn-second" data-hequip="${hero.id}" data-ab="${ab}" ${locked ? 'disabled' : ''}>${t('hero.slot.equip')}</button>`
        : `<span class="hx-badge">${t('hero.slot.full')}</span>`);
    poolHtml +=
      `<div class="hx-row${live || perk || (free > 0 && !needsHull(ab)) ? '' : ' dim'}"><div class="hx-grow">` +
      `<span class="hx-an">${collectionArt('skill', ab)}${esc(tData(ad.name))}${cardSuffix(ab)}</span>` +
      `${skillInformation(tData(ad.name), cardDescription(ab, t(ad.description ?? ''), hero.skillRanks), collectionArt('skill', ab))}</div>` +
      (live ? `<span class="hx-badge on">${t('hero.refit.until-change')}</span>${castControl(ab)}` : '') +
      `${action}</div>`;
  }

  return (
    `<div class="hx-h pw-ability-heading"><b>${t('production.abilities')}</b><span>${t('hero.slot.head', { u: worn.length, n: slots })}</span></div>` +
    `<div class="hx-bays ha-ability-grid">${bays.join('')}</div>` +
    perks.map(ab => `<div class="pw-hero-perk">${collectionArt('skill', ab)}<span><b>${esc(tData(data.heroAbilities[ab]!.name))}</b><small>${t('hero.abil.deploy-perk')}</small></span>${skillInformation(tData(data.heroAbilities[ab]!.name), t(data.heroAbilities[ab]!.description ?? ''), collectionArt('skill', ab))}</div>`).join('') +
    // HPR-1.8.3: the pool is always in view, as tiles under the worn ones (owner's mock-up).
    `<section class="pw-hero-pool"><header class="hw-pool-head">${t('hero.slot.pool')}</header><div class="ha-ability-grid">${poolHtml || `<p>${t('hero.abil.empty')}</p>`}</div></section>`
  );
}

/** Bay-kind label per slot category. A literal map, not `t(`hero.ship.bay.${slot}`)`:
 *  the localisation gate scans for LITERAL keys, so a computed one reads as an orphan
 *  translation and the build goes red — and rightly, since nothing could prove it exists. */
const BAY_KEY: Record<ShipSlotType, string> = {
  weapon: 'hero.ship.bay.weapon',
  defense: 'hero.ship.bay.defense',
  utility: 'hero.ship.bay.utility',
};

/** One line describing a module: its stat deltas. `ModuleDef` carries no description —
 *  and does not need one here, since what a bay does to the ship IS its numbers. */
function moduleLine(id: string): string {
  const md = data.modules[id];
  if (!md) return '';
  return Object.entries(md.effects.stats)
    .map(([k, v]) => effectChip(k, v))
    .join(' · ');
}

/**
 * The ship tab — the hero's HARDWARE (HPR-1.5.2/1.5.4). The SAME bay idiom as the skill
 * slots next door, because it now really is the same mechanism: ordinary ship modules in
 * typed bays, gated by the same `canInstall`. Two screens in one language.
 *
 * What differs from the skills tab is what the DATA differs in, nothing else:
 *  · bays are TYPED, so a free bay says which kind it is — «свободен» alone would lie
 *    when the free slot is a gun mount and the player is holding an engine;
 *  · a module that cannot go in is dimmed WITH ITS REASON (wrong hull / no bay), never
 *    hidden — the same rule as the ability pool;
 *  · where the core would refuse a refit (not at the capital, in battle, mobilizing —
 *    `heroRefitMode`, HPR-1.6.1) the bays are read-only and the hero's header says why: a
 *    button that only ever fails is worse than no button.
 */
function heroShipHtml(hero: HeroInst, owner: GameState['players'][string] | undefined, locked: boolean): string {
  const arsenal = owner?.arsenal;
  const bays = heroBaysOf(hero);
  const total = bays.weapon + bays.defense + bays.utility + (data.units[heroHullOf(hero)]?.slots.universal ?? 0);
  if (total <= 0) return `<div class="hx-note">${t('hero.ship.none')}</div>`;
  const hull = heroHullOf(hero);
  const hullDef = data.units[hull];
  const installed = (hero.modules ?? []).filter((m) => !!data.modules[m]);
  // Refit gate (HPR-1.6.1): only where the core would refuse — not at the capital, in battle,
  // mobilizing. The reason line sits in the hero's header, above every tab.
  const deployed = locked;
  const used = slotUsage(installed, data);
  const free = (c: ShipSlotType): number => Math.max(0, bays[c] - used[c]);

  const rows: string[] = [];
  for (const mid of installed) {
    const md = data.modules[mid]!;
    const off = deployed
      ? `<span class="hx-badge">${t('hero.ship.deployed')}</span>`
      : `<button class="pw-hardware-remove btn-x" aria-label="${t('hero.slot.remove')}" data-huninstall="${hero.id}" data-mod="${mid}">×</button>`;
    rows.push(
      `<div class="hx-bay on pw-hardware-slot r-${esc(hero.moduleSnapshot?.rarity[mid] ?? arsenal?.rarity?.[mid] ?? md.rarity ?? 'simple')}" data-pw-installed-hero="${esc(hero.id)}" data-pw-installed-module="${esc(mid)}" data-pw-hardware-slot="${md.slot}" role="button" tabindex="0"><div class="hx-grow"><span class="hx-an">${moduleIcon(mid)}${esc(tData(md.name))}</span>` +
        `${moduleInformation(tData(md.name), moduleLine(mid))}</div>` +
        `<div class="hx-bayact"><span class="hx-g pa">${t(BAY_KEY[md.slot])}</span>${off}</div></div>`,
    );
  }
  // Пустые отсеки называют СВОЙ тип: «свободен» без типа врал бы, когда свободна
  // оружейная ячейка, а игрок держит в руках двигатель.
  for (const c of ['weapon', 'defense', 'utility'] as ShipSlotType[])
    for (let i = 0; i < free(c); i += 1)
      rows.push(productionHardwareEmpty(c, t(BAY_KEY[c]), deployed));

  const overflow = Object.keys(bays).reduce((n,c) => n + Math.max(0,used[c as ShipSlotType] - bays[c as ShipSlotType]),0);
  for (let i = overflow; i < (hullDef?.slots.universal ?? 0); i++) rows.push(productionHardwareEmpty('universal', t('yard.slot.universal'), deployed));

  let poolHtml = '';
  for (const [mid, md] of Object.entries(data.modules)) {
    const allowed = hullDef !== undefined && moduleAllowed(hull, hullDef, md);
    const owned = !arsenal || arsenal.modules.includes(mid);
    const fits = owned && allowed && canInstall({ item: id => data.modules[id], category: m => m.slot, capacity: c => bays[c as ShipSlotType], wildcard: hullDef?.slots.universal, allowed: m => !!hullDef && moduleAllowed(hull,hullDef,m) }, installed, mid).ok;
    const action = installed.includes(mid) ? `<span class="hx-badge on">${t('production.module-installed')}</span>` : !owned ? `<span class="hx-badge">${t('err.not-owned')}</span>` : !allowed
      ? `<span class="hx-badge">${t('hero.ship.wrong-hull')}</span>`
      : deployed
        ? `<span class="hx-badge">${t('hero.ship.deployed')}</span>`
        : fits
          ? `<button class="hx-btn btn-second" data-hinstall="${hero.id}" data-mod="${mid}">${t('hero.slot.equip')}</button>`
          : `<span class="hx-badge">${t('hero.ship.no-bay')}</span>`;
    poolHtml +=
      `<div class="hx-row pw-hardware-option r-${esc(arsenal?.rarity?.[mid] ?? md.rarity ?? 'simple')}${fits && !deployed ? '' : ' dim'}" data-slot="${md.slot}"><div class="hx-grow">` +
      `<span class="hx-an">${moduleIcon(mid)}${esc(tData(md.name))}</span>` +
      `${moduleInformation(tData(md.name), moduleLine(mid))}</div>` +
      `<span class="hx-g pa">${t(BAY_KEY[md.slot])}</span>${action}</div>`;
  }

  const caption = t('hero.ship.slots', { u: installed.length, n: total });
  return productionHeroEquipment(hero, hull, rows.join(''), poolHtml, caption, owner?.faction);
}

/** The overview tab — archetype line, a stat strip (abilities / ship bays)
 *  and the hero's live passive bonuses. */
function heroOverviewHtml(hero: HeroInst, now: number, innate: string | undefined, hardware: boolean, fleet?: GameState['fleets'][string], locked = false, active = hero): string {
  const def = hero.archetype !== undefined ? data.heroes[hero.archetype] : undefined;
  const abil = (hero.abilities ?? []).filter((a) => a !== null).length;
  const identity = heroIdentity(hero.archetype);
  const appearance = hero.archetype === 'commander' ? commanderAppearance() : undefined;
  const bio = hero.grade === 'main' ? t('hero.person.main.bio') : identity ? t(identity.bio) : '';
  let html =
    `<section class="hx-person">${appearance ? paradePortrait(appearance) : heroPortraitHtml(hero.archetype)}<div>` +
    `<h3>${esc(t('hero.person.dossier'))}</h3><p>${esc(bio)}</p>` +
    `<dl><dt>${t('hero.person.archetype')}</dt><dd>${esc(tData(def?.name ?? hero.archetype ?? ''))}</dd>` +
    `<dt>${t('hero.person.grade')}</dt><dd>${esc(t(HERO_GRADE_KEY[heroGradeKey(hero.grade)] ?? 'hero.grade.common'))}</dd>` +
    `<dt>${t('hero.person.ships')}</dt><dd>${fleet ? emblemTally(fleet.units, [], (id) => isWingUnit(id, data)).ships : esc(t('hero.person.reserve'))}</dd></dl>` +
    `</div></section>` +
    `<div class="hx-note" style="margin-bottom:10px;">${esc(t(def?.description ?? ''))}</div>` +
    `<div class="hx-ov">` +
    `<div class="hx-ovc"><b>${abil}</b><span>${t('hero.stat.abilities')}</span></div>` +
    (hardware ? `<div class="hx-ovc"><b>${(hero.modules ?? []).length}/${(() => {
      const b = heroBaysOf(hero);
      return b.weapon + b.defense + b.utility;
    })()}</b><span>${t('hero.stat.modules')}</span></div>` : '') +
    `</div>`;
  const bonuses = activePassivesOf(hero)
    .map(
      (p) =>
        `<div class="hx-row"><span class="hx-grow hx-an">${esc(heroPassiveLine(p, hero))}</span><span class="hx-badge on">${t('hero.tree.passive')}</span></div>`,
    )
    .join('');
  if (bonuses) html += `<div class="hx-h">${t('hero.stat.bonuses')}</div>${bonuses}`;
  const hull = heroHullOf(hero);
  const hullDef = data.units[hull];
  if (hullDef) {
    const stack = fleet?.units.find((st) => st.unit === hull && st.count > 0);
    const stats = effectiveStats(hullDef, stack ?? { unit: hull, count: 1, modules: hero.modules ?? [] }, data);
    const hullHp = stack ? `${Math.round(stack.hp === undefined ? (stats.hp ?? 0) : stack.hp / stack.count)} / ${Math.round(stats.hp ?? 0)}` : String(Math.round(stats.hp ?? 0));
    const shieldHp = stack ? `${Math.round(stack.shieldHp === undefined ? (stats.shield ?? 0) : stack.shieldHp / stack.count)} / ${Math.round(stats.shield ?? 0)}` : String(Math.round(stats.shield ?? 0));
    const statsRows: Array<[string, string]> = [
      ['dossier.stat.atk.name', String(stats.attack ?? 0)],
      ['dossier.stat.def.name', String(stats.defense ?? 0)],
      ['dossier.stat.hull.name', hullHp],
      ['dossier.stat.shield.name', shieldHp],
      ['dossier.stat.spd.name', String(stats.speed ?? 0)],
    ];
    html += `<div class="hx-h">${t('hero.person.ship-stats')}</div><div class="hx-ov">` +
      statsRows.map(([key, value]) => `<div class="hx-ovc"><b>${esc(value)}</b><span>${t(key)}</span></div>`).join('') + '</div>';
  }
  html += heroAbilitiesHtml(hero, now, innate, locked, active);
  return html;
}

/** What the hero staff needs from the match screen. */
export interface HeroStaffHost {
  identity?(): string;
  resetRewards?(): void;
  received?(rewards: readonly HeroReward[]): void;
  /** The current match state (read fresh on every paint — it is replaced, not mutated). */
  state(): GameState;
  /** Whose roster this is: the seat you are playing. */
  me(): string;
  /** Submit a player order through the host's usual path (gate, net, replay). */
  order(action: Action): void;
  /** Toast line (what the armed map is now waiting for). */
  note(msg: string): void;
  /** A ranged cast needs a target on the map — arm the host, the next world tap fires it. */
  armCast(heroId: string, abilityId: string): void;
  /** A deploy needs a destination on the map — same deal. */
  armSpawn(heroId: string): void;
}

/** Wire the pane up. Returns exactly what `shipyard.ts`'s «Герои» tab asks for: the
 *  markup, and a click router that answers whether the window should repaint or close. */
export function initHeroStaff(host: HeroStaffHost): {
  paneHtml: () => string;
  click: (target: HTMLElement) => 'repaint' | 'close' | null;
  focus: (heroId: string) => boolean;
} {
  let view: HeroView = { sel: null, tab: 'overview' };
  let previous: HeroInst[] | null = null;
  let previousMatch = '';
  let previousTime = 0;
  let previousPlayer = '';

  const paneHtml = (): string => {
    const state = host.state();
    const roster = ownHeroes(state, host.me());
    const sameMatch = previousMatch === (host.identity?.() ?? '') && previousPlayer === host.me() && state.time >= previousTime;
    if (previous && !sameMatch) host.resetRewards?.();
    if (previous && sameMatch) {
      const rewards = matchHeroRewards(previous, roster, data);
      if (rewards.length) host.received?.(rewards);
    }
    previous = structuredClone(roster);
    previousMatch = host.identity?.() ?? '';
    previousTime = state.time;
    previousPlayer = host.me();
    view = normalizeHeroView(state, host.me(), view);
    const res = state.players[host.me()]?.resources ?? {};
    // The `#herobody` id keeps the `.hx-*` styling the pane was designed against.
    return `<div id="herobody">${heroStaffBodyHtml(state, host.me(), view, res)}</div>`;
  };

  const click = (tg: HTMLElement): 'repaint' | 'close' | null => {
    // STAFF-1 view state: focus a hero / switch tab.
    const selBtn = tg.closest('[data-hsel]') as HTMLElement | null;
    if (selBtn) {
      view = { ...view, sel: selBtn.dataset.hsel!, flagship: undefined };
      return 'repaint';
    }
    const selectedHull = tg.closest<HTMLElement>('[data-hflagship]')?.dataset.hflagship;
    if (selectedHull) { view = { ...view, flagship: selectedHull }; return 'repaint'; }
    const hullApply = tg.closest<HTMLElement>('[data-hflagapply]');
    if (hullApply) {
      const hero = host.state().heroes?.[hullApply.dataset.hflagapply!];
      const unit = hullApply.dataset.hull;
      if (hero && unit) host.order(selectHeroFlagship(host.me(), hero.id, unit, host.state().match.flagshipModules === false ? [] : retainedHeroModules(hero, unit)));
      return 'repaint';
    }
    const htab = (tg.closest('[data-htab]') as HTMLElement | null)?.dataset.htab;
    if (htab) {
      view = { ...view, tab: view.tab === htab && htab !== 'abilities' ? 'overview' : htab as HeroTab };
      return 'repaint';
    }
    const castBtn = tg.closest('[data-hcast]') as HTMLElement | null;
    if (castBtn) {
      const heroId = castBtn.dataset.hcast!;
      const abilityId = castBtn.dataset.ab!;
      if (abilityId === 'pursuit' || (data.heroAbilities[abilityId]?.range ?? 0) > 0) {
        host.armCast(heroId, abilityId); // ranged cast → the next world tap is the target
        host.note(t('yard.pick.target'));
        return 'close';
      }
      host.order(castHeroAbility(host.me(), heroId, abilityId));
      return 'repaint';
    }
    // «Мобилизовать» (HPR-1.8.3): the next map tap picks the world; the map rings each one
    // the hero may take with its hours (`drawHeroDeployTargets`).
    const spawnHeroId = tg.closest<HTMLElement>('[data-hspawn]')?.dataset.hspawn;
    if (spawnHeroId) {
      const hero = host.state().heroes?.[spawnHeroId];
      const hours = hero ? heroDeployHours(host.state(), hero) : null;
      host.armSpawn(spawnHeroId);
      host.note(hours === null ? t('hero.win.pick-world-now') : t('hero.win.pick-world', { time: fmtHrs(hours) }));
      return 'close';
    }
    const spawnBtn = tg.closest('[data-hspawn-map]') as HTMLElement | null;
    if (spawnBtn) {
      const heroId = spawnBtn.dataset.hspawnMap!;
      host.armSpawn(heroId);
      host.note(t('yard.pick.landing-target'));
      return 'close';
    }
    const unqueue = tg.closest<HTMLElement>('[data-hcancel]')?.dataset.hcancel;
    if (unqueue) {
      host.order(cancelHeroMobilization(host.me(), unqueue));
      return 'repaint';
    }
    const recall = tg.closest<HTMLElement>('[data-hrecall]')?.dataset.hrecall;
    if (recall) {
      host.order(demobilizeHero(host.me(), recall));
      return 'repaint';
    }
    const equipBtn = tg.closest('[data-hequip]') as HTMLElement | null;
    if (equipBtn) {
      host.order(equipHeroAbility(host.me(), equipBtn.dataset.hequip!, equipBtn.dataset.ab!));
      return 'repaint';
    }
    const unequipBtn = tg.closest('[data-hunequip]') as HTMLElement | null;
    if (unequipBtn) {
      host.order(
        unequipHeroAbility(host.me(), unequipBtn.dataset.hunequip!, unequipBtn.dataset.ab!),
      );
      return 'repaint';
    }
    if (host.state().match.flagshipModules === false) return null;
    const installBtn = tg.closest('[data-hinstall]') as HTMLElement | null;
    if (installBtn) {
      host.order(
        installHeroModule(host.me(), installBtn.dataset.hinstall!, installBtn.dataset.mod!),
      );
      return 'repaint';
    }
    const uninstallBtn = tg.closest('[data-huninstall]') as HTMLElement | null;
    if (uninstallBtn) {
      host.order(
        uninstallHeroModule(host.me(), uninstallBtn.dataset.huninstall!, uninstallBtn.dataset.mod!),
      );
      return 'repaint';
    }
    return null;
  };

  const focus = (heroId: string): boolean => {
    if (host.state().heroes?.[heroId]?.owner !== host.me()) return false;
    view = { ...view, sel: heroId, tab: 'overview' };
    return true;
  };
  return { paneHtml, click, focus };
}
