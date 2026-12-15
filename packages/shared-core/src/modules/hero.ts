import { corridorBaseSpeedBonus, rankedHeroAbility, rankedPassiveBonus, vanguardEscort } from '../util/heroCardSkills';
import { applyHeroSkillPreset, availableHeroSkillSlots, heroSkillLayout } from '../util/heroSkillPreset';
import { beginHeroChange, registerHeroRefit, type HeroChange } from './hero/refit';
import { heroFlagshipUnit, heroModuleSlots, skillFitsHull } from '../state/heroFlagship';
export { heroModuleSlots, canDemobilizeHero } from '../state/heroFlagship';
import { registerHeroFlagship } from './hero/flagship';
import { carriesHeroFlagship, heroShipStack, rememberHeroModule } from '../util/heroLoadout';
import type { HeroCasualty } from '../util/casualties';
import { activeHeroCount, heroActiveCap } from '../state/heroDeployment';
import { registerHeroDeployment } from './hero/deployment';
import { sectorKindDef } from '../state/sectorKind';
import { hoursToMs } from '../action/types';
import type {
  GameData,
  HeroAbilityDef,
  HeroPassiveDef,
  ModuleDef,
  ShipSlotType,
} from '../data/schemas';
import type { GameModule, HandlerContext } from '../kernel/module';
import type {
  Fleet,
  GameState,
  Hero,
  PlanetId,
  PlayerId,
  ResourceBag,
  TempLane,
} from '../state/gameState';
import { stacksHaveTrait } from '../data/traits';
import { heroByFleet, heroNode } from '../state/heroes';
import { distance } from '../state/route';
import { isCapturable } from '../state/sectorKind';
import { laneIsPublic } from '../state/corridor';
import { isAllied, isHostile } from '../util/combat';
import { canInstall } from '../util/fitting';
import { moduleAllowed } from '../util/loadout';
import { canAfford, payCost } from '../util/treasury';
import { heroRespawnHours } from '../util/heroRespawn';

/**
 * Hero — a per-player roster of heroes, each with a position on the map and ability
 * cooldowns (GDD hero concept). Every ability is cast through ONE data-driven dispatcher,
 * `hero.ability {heroId, abilityId, target?}` (HERO-4), plus the `fleet.speed` bonus for
 * its temp lanes. The `annihilate` ability destroys a planet in range: it stays a node
 * (you can still fly through) but its `kind`/`planetType` flip to a `dead_world`,
 * garrison + buildings are gone, ownership drops. Victory recomputes automatically
 * (lost score + one fewer ownable world).
 *
 * AUD-18 — the last two actions of the one-hero-per-player skeleton are GONE:
 * `hero.move {to}` and `planet.annihilate {planetId}`. Both addressed "the player's first
 * hero by sorted id", neither had a builder or a button, and the second was a live
 * bypass: it cast annihilation from whichever hero sorted first — one that did not own
 * the ability, did not wear it and paid nothing for it — and it was on the wire gate's
 * list, so any client could send it. The same effect is reachable only through
 * `hero.ability`, which checks all three; a reserve hero is raised where the player
 * chooses by `hero.spawn {heroId, at}`, which is what `hero.move` used to approximate.
 *
 * HERO-2 (docs/heroes.md) — the hero's position IS its ship: while deployed
 * (`Hero.fleetId`) every ability acts from the SHIP's current node (`heroNode`), the
 * hero's `location` trails the ship on `fleet.transit`/`fleet.arrived` (ability origin
 * mid-flight + respawn anchor), and `fleet.destroyed` is a death signal alongside
 * `unit.died`.
 *
 * HERO-3 (docs/heroes.md) — manual deploy: `hero.spawn {heroId, at}` raises the hero's
 * ship at an OWNED world (unit from the archetype's `ship.unit`, default `hero`),
 * gated by liveness (`E_HERO_ALIVE`), the respawn cooldown (`E_RESPAWN_COOLDOWN`),
 * spawn legality (`E_BAD_SPAWN`) and the researched active cap (`E_HERO_CAP`);
 * main-game deployment reserves a place until mobilization completes. The scheduled
 * auto-respawn honors the same cap and shares the same deploy body.
 * HERO-8: CARRYING an ability of type `spawn_allied` / `spawn_fleet` widens the legal
 * targets to allied worlds (diplomacy `alliance`) / the player's own fleets (the hero
 * boards the host, which then carries the hero aura).
 *
 * HPR-1.5.2 (hero-progression-roadmap.md) — ship HARDWARE: `hero.install` /
 * `hero.uninstall {heroId, moduleId}` fit ordinary `data.modules` into the hull's typed
 * bays (plus the grade's `moduleSlots` bonus). The set lives on `Hero.modules` so it
 * outlives the ship, and `deployHero` stamps it onto the hull it forms. This REPLACED
 * `hero.fit`/`data.heroFittings` (HERO-6), a second, parallel equipment system whose
 * `statMods` seam was never wired: two of its three entries duplicated skill-tree
 * grants and the third duplicated a real module (HPR-1.5.3/1.5.4).
 *
 * HERO-4 (docs/heroes.md) adds the generic, data-driven dispatcher on top:
 *
 *   - `hero.ability {heroId, abilityId, target?}` — cast an ability the hero carries
 *     (`Hero.abilities`) out of the `data.heroAbilities` catalog. The module validates
 *     ownership / liveness / equipment / cooldown / range / cost generically from the
 *     `HeroAbilityDef`, then dispatches on its `type`: the built-in `temp_lane` /
 *     `annihilate` effects (the two legacy actions above run the SAME effect bodies),
 *     or the capability `hero.effect.<type>` for exotic types plugged in by another
 *     module. Unknown type with no capability → `E_NO_EFFECT` (fail-secure: data may
 *     promise only what some engine piece implements).
 *
 * HERO-5 (docs/heroes.md) — data-driven passives: a living hero contributes its
 * `Hero.passives` (→ `data.heroPassives`, `{hook, scope, params{bonus, radius}}`) into
 * the `fleet.speed` / `combat.damage` pipelines. Scopes: `heroFleet` (the hero's own
 * ship's fleet) and `ownFleetsNear` (owner fleets within `radius` of the hero's node).
 * Applied as ×(1 + Σ bonuses) on top of the lane bonus / base +5% aura; a dead hero
 * or an unknown passive id contributes nothing (graceful degradation).
 *
 * PVR-6.16 — a passive may be SLOTTED (`HeroPassiveDef.slotted`): owned in `passives`, worn
 * through `hero.equip` like an ability, sharing the slot budget, and counting only while
 * worn. An always-on passive is not a slot item (`E_NO_ABILITY`).
 *
 * State lives in `GameState.heroes` / `tempLanes` (JSON, deterministic); durations go
 * through `schedule`; the speed bonus through the `fleet.speed` hook. No kernel change.
 */

// Corridor defaults. NOT a second truth beside the catalogue (that was the legacy
// `hero.path.create` action, retired by HERO-CORRIDOR-СПЕКА — it read these constants
// while `hero.ability` read the data, so the same corridor had two sets of numbers).
// They are what the engine falls back to when the ability's data says nothing, which
// is the module's usual graceful-degradation posture: content decides, the engine
// still works without it.
const PATH_DURATION_HOURS = 6;
const PATH_RANGE = 300; // max Euclidean span the hero can bridge (−50% from 600)
const ANNIHILATE_RANGE = 500;
/** Game-hours a «Devour World» siege must hold before the world dies (PVR-4.7). */
const DEVOUR_SIEGE_HOURS = 4;
const DEAD_KIND = 'dead_world';
const DEAD_PLANET_TYPE = 'dead_world';
// Projection hero — the player's first hero: a ship that rides in a fleet, granting
// it a flat combat aura, and returns to its home world a while after dying.
const HERO_TRAIT = 'hero';
const HERO_UNIT = 'hero';
/** Flat combat bonus the hero grants its whole fleet (both attack and defense). */
const HERO_COMBAT_BONUS = 0.05;
export { HERO_ACTIVE_CAP } from '../state/heroDeployment';

function heroOf(state: GameState, playerId: PlayerId): Hero | undefined {
  // Instance-keyed roster: the player's FIRST hero by SORTED instance id (BF-13).
  // Insertion order is not durable — a JSONB round-trip (hibernation) re-orders
  // object keys, and with several heroes per player an insertion-order find would
  // pick a DIFFERENT hero after a restart than in the replay.
  const heroes = state.heroes ?? {};
  for (const id of Object.keys(heroes).sort()) {
    if (heroes[id]!.owner === playerId) return heroes[id];
  }
  return undefined;
}

/** Does this fleet currently carry a living hero unit? (drives the fleet aura). */
function fleetHasHero(h: HandlerContext, fleetId: string): boolean {
  const fleet = h.state.fleets[fleetId];
  if (!fleet) return false;
  return stacksHaveTrait(h.ctx.data, fleet.units, HERO_TRAIT) || carriesHeroFlagship(h.state, fleetId);
}

/** ms from now after `hours`, compressed by the match timeScale like every duration. */
function after(h: HandlerContext, hours: number): number {
  return h.ctx.now + hoursToMs(h.ctx, hours);
}

function onCooldown(hero: Hero, ability: string, now: number): boolean {
  return ((hero.cooldowns ?? {})[ability] ?? 0) > now;
}

/** Live/deployed gates shared by every hero CAST (the legacy actions and the
 *  generic `hero.ability` dispatcher): a dead hero can't act, and a reserve hero
 *  (never deployed, `alive` undefined) must not cast from the bench — it would
 *  be an invulnerable caster outside HERO_ACTIVE_CAP (bughunt BF-24). */
function gateLiveDeployed(h: HandlerContext, hero: Hero): void {
  if (hero.alive === false) h.reject('E_HERO_DEAD');
  if (hero.alive !== true) h.reject('E_HERO_NOT_DEPLOYED');
}

/** Adds an undirected `links` edge a→b; returns true if it was newly added. */
function addLink(state: GameState, a: PlanetId, b: PlanetId): boolean {
  const pa = state.planets[a];
  if (!pa) return false;
  const links = pa.links ?? (pa.links = []);
  if (links.includes(b)) return false;
  links.push(b);
  links.sort(); // keep JSON-stable
  return true;
}

function removeLink(state: GameState, a: PlanetId, b: PlanetId): void {
  const pa = state.planets[a];
  if (pa?.links) pa.links = pa.links.filter((x) => x !== b);
}

/** Arguments handed to a custom ability effect (capability `hero.effect.<type>`). */
export interface HeroEffectArgs {
  heroId: string;
  hero: Hero;
  abilityId: string;
  ability: HeroAbilityDef;
  /** The ability's params as cast — the catalogue entry with this hero's card rank
   *  already applied. Read these, not `ability.params`. */
  params: Record<string, unknown>;
  owner: PlayerId;
  target?: string;
}
/** A custom ability effect plugged in by another module as `hero.effect.<type>`.
 *  Runs after the generic gates (ownership/liveness/equipment/cooldown/range/cost)
 *  have passed; it must `h.reject(code)` on any failure of its own (fail-secure —
 *  a plain return means success and commits cost + cooldown). */
export type HeroEffect = (args: HeroEffectArgs, h: HandlerContext) => void;

/** Does the ground satisfy the passive's terrain condition (M2.8)? No condition = yes,
 *  which is how every passive behaved before this seam existed. A condition is answered
 *  from `terrainNode` — the province the corrected rule itself reads, NOT the hero's
 *  node — and an unresolvable terrain or an unfamilied one answers NO: a rule that
 *  cannot see its ground does not fire (fail-secure). */
function terrainAllows(
  state: GameState,
  data: GameData,
  passive: HeroPassiveDef,
  terrainNode: PlanetId | undefined,
): boolean {
  if (passive.terrainFamily === undefined) return true;
  if (terrainNode === undefined) return false;
  const terrain = state.planets[terrainNode]?.terrain;
  if (terrain === undefined) return false;
  return data.sectors[terrain]?.family === passive.terrainFamily;
}

/** Does `passive` apply to this fleet/node for a hero? Pure scope evaluation, plus the
 *  terrain condition — two independent questions (whose fleet, which ground) and both
 *  must hold. */
function passiveApplies(
  state: GameState,
  data: GameData,
  hero: Hero,
  passive: HeroPassiveDef,
  args: { fleetId?: string; node?: PlanetId; terrainNode?: PlanetId },
): boolean {
  if (!terrainAllows(state, data, passive, args.terrainNode)) return false;
  if (passive.scope === 'heroFleet') {
    return args.fleetId !== undefined && hero.fleetId === args.fleetId;
  }
  // ownFleetsNear: the affected fleet's node within `radius` of the hero's node.
  if (args.node === undefined) return false;
  const heroPlanet = state.planets[heroNode(state, hero)];
  const nodePlanet = state.planets[args.node];
  if (!heroPlanet || !nodePlanet) return false;
  return distance(heroPlanet.position, nodePlanet.position) <= passive.params.radius;
}

/** Σ of `owner`'s living heroes' passive bonuses feeding `hook`, for a fleet at a node
 *  (HERO-5). Deterministic: heroes in insertion order, passives in list order; unknown
 *  ids and dead heroes contribute nothing. */
function passiveBonus(
  h: HandlerContext,
  hook: HeroPassiveDef['hook'],
  owner: PlayerId,
  args: { fleetId?: string; node?: PlanetId; terrainNode?: PlanetId },
): number {
  if (h.state.heroes === undefined) return 0; // hero-less match: keep the hot hooks free
  let total = 0;
  let escorted = false;
  let ownImpulse = false;
  // DEPLOYED heroes only — a reserve hero (alive undefined) must not radiate
  // passives from the bench (bughunt BF-24). Picked before the sort: this runs on every
  // damage share and speed check, and sorting all heroes of the match each time cost more
  // than the bonus itself.
  const deployed: string[] = [];
  for (const id of Object.keys(h.state.heroes)) {
    const hero = h.state.heroes[id]!;
    if (hero.owner === owner && hero.alive === true) deployed.push(id);
  }
  // Sorted (BF-13): float summation order must not follow JSONB key order.
  for (const id of deployed.sort()) {
    const hero = h.state.heroes[id]!;
    const worn = equippedOf(hero);
    for (const id of hero.passives ?? []) {
      const def = h.ctx.data.heroPassives[id];
      if (!def || def.hook !== hook) continue;
      // A slotted passive (PVR-6.16) is owned from the pool but counts only while worn.
      if (def.slotted && !worn.includes(id)) continue;
      if (passiveApplies(h.state, h.ctx.data, hero, def, args)) {
        total += rankedPassiveBonus(id, def, hero.skillRanks);
        if (id === 'vanguard_impulse') ownImpulse = true;
      } else if (!escorted && id === 'vanguard_impulse' && hero.skillRanks?.vanguard_impulse === 4 && args.fleetId) {
        const escort = { ...def, scope: 'ownFleetsNear' as const, params: vanguardEscort };
        escorted = passiveApplies(h.state, h.ctx.data, hero, escort, args);
      }
    }
  }
  return total + (escorted && !ownImpulse ? vanguardEscort.bonus : 0);
}

/** The hull the hero's ship is made of: the archetype's `ship.unit`, else the default
 *  projection `hero` unit (graceful when the archetype/data is absent). */
function heroShipUnit(h: HandlerContext, hero: Hero): string {
  return heroFlagshipUnit(hero, h.ctx.data);
}

/** Form the hero's ship at `at` — the single deploy path shared by the scheduled
 *  respawn and the manual `hero.spawn`: mint a one-ship fleet (unit resolved from the
 *  archetype's `ship.unit`, defaulting to the `hero` unit), link it, mark alive. */
function formHeroShip(h: HandlerContext, hero: Hero, at: PlanetId): string {
  const seq = (h.state.heroSeq ?? 0) + 1;
  h.state.heroSeq = seq;
  const fleetId = `hero:${hero.owner}:${seq}`;
  const newFleet: Fleet = {
    id: fleetId,
    owner: hero.owner,
    location: at,
    movement: null,
    units: [heroShipStack(h, hero, heroShipUnit(h, hero))],
    traits: [],
    orbit: 'near',
  };
  h.state.fleets[fleetId] = newFleet;
  hero.alive = true;
  hero.location = at;
  hero.fleetId = fleetId;
  return fleetId;
}

/** Map-authored rescue: a real ship must arrive, and the reward is consumed atomically. */
function recruitOnArrival(h: HandlerContext, fleetId: string, at: string): void {
  const fleet = h.state.fleets[fleetId];
  const planet = h.state.planets[at];
  const archetype = planet?.recruitHero;
  const def = archetype ? h.ctx.data.heroes[archetype] : undefined;
  if (!fleet || !planet || !archetype || !def || def.boss) return;
  const player = h.state.players[fleet.owner];
  if (!player || player.ai || player.npc || fleet.location !== at || fleet.movement) return;
  if (!fleet.units.some((u) => u.count > 0 && (u.hp ?? 1) > 0 && h.ctx.data.units[u.unit]?.domain === 'space')) return;
  const facts = (h.state.missionFacts ??= {});
  if (Object.values(facts.recruited ?? {}).some((places) => places.includes(at))) return;
  // An already deployed/owned archetype must not turn into a second copy of that hero.
  let hero = Object.values(h.state.heroes ?? {}).find((x) => x.owner === fleet.owner && x.archetype === archetype);
  if (!hero) {
    if (activeHeroCount(h.state, fleet.owner) >= heroActiveCap(h.state, fleet.owner, h.ctx.data)) return;
    const id = `recruit:${fleet.owner}:${at}`;
    hero = {
      id, owner: fleet.owner, archetype, grade: 'common', location: at,
      home: h.state.capital?.[fleet.owner] ?? at, cooldowns: {},
      abilities: [...def.startAbilities], passives: [...def.startPassives],
      equipped: [
        ...def.startAbilities,
        ...def.startPassives.filter((id) => h.ctx.data.heroPassives[id]?.slotted),
      ].slice(0, def.slots),
    };
    if (Object.values(h.state.heroes ?? {}).some(other => other.owner === fleet.owner && other.stars !== undefined)) hero.stars = 1;
    if (player.heroSkillPresets || hero.stars !== undefined) applyHeroSkillPreset(hero, player.heroSkillPresets ?? {}, h.ctx.data);
    (h.state.heroes ??= {})[id] = hero;
    formHeroShip(h, hero, at);
    h.emit('hero.spawned', { owner: hero.owner, heroId: id, fleetId: hero.fleetId, at });
  }
  ((facts.recruited ??= {})[fleet.owner] ??= []).push(at);
  delete planet.recruitHero;
  h.emit('hero.recruited', { owner: hero.owner, heroId: hero.id, at });
}

/** Charge `cost` to the player's treasury or reject — the shared terminal gate of every
 *  priced hero action (`hero.ability`). Charges the
 *  DRAFT, so a later reject in the same handler still discards the payment. */
function chargeOrReject(h: HandlerContext, playerId: PlayerId, cost: ResourceBag): void {
  const player = h.state.players[playerId];
  if (!player) return h.reject('E_NO_PLAYER');
  if (!canAfford(player.resources, cost)) return h.reject('E_INSUFFICIENT');
  payCost(player.resources, cost);
}

/** The hero a kit change edits, routed through the refit rule (HPR-1.6.1, `hero/refit.ts`). */
function heroForChange(h: HandlerContext, owner: PlayerId, heroId: string): HeroChange {
  const hero = h.state.heroes?.[heroId];
  if (!hero) return h.reject('E_NO_HERO');
  if (hero.owner !== owner) return h.reject('E_FORBIDDEN');
  return beginHeroChange(h, hero);
}

export function heroSkillSlots(hero: Hero, data: HandlerContext['ctx']['data']): number {
  return availableHeroSkillSlots(hero, data);
}

/** What the hero actually WEARS. Absent `equipped` ⇒ legacy loadout, where owning and
 *  wearing were the same thing — everything owned counts as worn, so old saves and
 *  replays behave exactly as before this field existed. `null` holes in the owned list
 *  (empty designer slots) are not abilities and never count. */
export function equippedOf(hero: Hero): string[] {
  if (hero.equipped !== undefined) return hero.equipped;
  return (hero.abilities ?? []).filter((a): a is string => a !== null);
}

/** Put a living hero into the dead/respawning state — the single death path shared by
 *  both death signals (`unit.died` for the hero stack, `fleet.destroyed` for the whole
 *  ship). Caller has checked the hero is alive. A BOSS dies for good (PVR-4.7): no
 *  respawn timer, and `hero.spawn` refuses it (`bossFallen`). */
function killHero(h: HandlerContext, hero: Hero): void {
  hero.alive = false;
  delete hero.fleetId; // its ship is gone
  const boss = hero.archetype !== undefined && h.ctx.data.heroes[hero.archetype]?.boss === true;
  if (!boss) {
    const respawnAt = after(h, heroRespawnHours(hero, h.ctx.data));
    hero.cooldowns = hero.cooldowns ?? {};
    hero.cooldowns.respawn = respawnAt;
    if (hero.stars === undefined) h.schedule(respawnAt, 'hero.respawn', { heroId: hero.id });
  }
  breakSiege(h, hero, 'died');
  h.emit('hero.died', { owner: hero.owner, heroId: hero.id, at: h.ctx.now });
}

/** Resolve a hero hull loss while its fleet link and owner are still available. */
const heroCasualty: HeroCasualty = (h, { unit, fleetId, owner, heroId }) => {
  if (typeof unit !== 'string') return;
  const commander = typeof heroId === 'string'
    ? h.state.heroes?.[heroId]
    : typeof fleetId === 'string' ? heroByFleet(h.state, fleetId) : undefined;
  // Losses aggregate by hull id; losing an escort of the same hull is not the hero's death.
  if (commander?.flagship && commander.fleetId && h.state.fleets[commander.fleetId]?.units.some(st => st.heroId === commander.id && st.count > 0)) return;
  const hero = commander && unit === heroShipUnit(h, commander)
    ? commander
    : unit === HERO_UNIT && typeof heroId !== 'string'
      ? commander ?? (typeof owner === 'string' ? heroOf(h.state, owner) : undefined)
      : undefined;
  if (hero && hero.alive !== false) killHero(h, hero);
  return hero?.id;
};

/** Why a «Devour World» siege ended without the world dying (`hero.siege.broken`). */
type SiegeBreak = 'died' | 'battle' | 'departed' | 'ceased' | 'captured' | 'lapsed';

/** End a hero's siege early, if it has one (PVR-4.7): drop the record and tell the bus.
 *  The scheduled `hero.siege.due` stays on the timeline and finds nothing to finish. */
function breakSiege(h: HandlerContext, hero: Hero, reason: SiegeBreak): void {
  const siege = hero.siege;
  if (!siege) return;
  delete hero.siege;
  h.emit('hero.siege.broken', {
    heroId: hero.id,
    owner: hero.owner,
    target: siege.target,
    victim: siege.victim,
    reason,
  });
}

/** A numeric knob out of an ability's free-form `params`, with an engine fallback. */
function numParam(params: Record<string, unknown>, key: string, fallback: number): number {
  const v = params[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/** Cooldown-ledger key for an ability. Built-in types share the legacy actions' keys
 *  (`path` / `annihilate`) so the generic and legacy routes can never be combined to
 *  double-fire the same effect; a custom type cools down per effect TYPE for the same
 *  reason (two catalog abilities dispatching to one `hero.effect.<x>` share a cooldown).
 *  The `fx:` prefix keeps custom keys clear of the reserved `path`/`annihilate`/`respawn`
 *  ledger slots. Exported (as `heroCooldownKey`) for the same reason as
 *  {@link HERO_ACTIVE_CAP}: a caller deciding WHETHER to cast has to read the ledger the
 *  gate reads, and a second copy of this mapping would drift into silent `E_COOLDOWN`
 *  spam (AI-BAL-8). */
export function cooldownKey(type: string): string {
  if (type === 'temp_lane') return 'path';
  if (type === 'annihilate') return 'annihilate';
  return `fx:${type}`;
}

/** Targeting reach of an ability. The built-in effect types are inherently targeted, so
 *  an omitted/zero `range` falls back to the engine constant the legacy action enforces
 *  (fail-secure: a catalog omission must never mean "unlimited reach"); for custom types
 *  0 keeps the schema meaning "self / untargeted". */
export function abilityRange(def: HeroAbilityDef): number {
  if (def.range > 0) return def.range;
  if (def.type === 'temp_lane') return PATH_RANGE;
  if (def.type === 'annihilate') return ANNIHILATE_RANGE;
  return 0;
}

/** The temp-lane effect body (shared by `hero.path.create` and `hero.ability`):
 *  link both ways, record the lane, schedule expiry, emit. Rejects on a
 *  same-location or unknown-node target; range/cooldown gates belong to callers. */
function castTempLane(
  h: HandlerContext,
  playerId: PlayerId,
  hero: Hero,
  to: PlanetId,
  opts: { durationHours: number; speedBonus: number; tier?: number },
): void {
  const from = heroNode(h.state, hero);
  if (to === from) return h.reject('E_SAME_LOCATION');
  if (!h.state.planets[from] || !h.state.planets[to]) return h.reject('E_NO_PLANET');
  const addedLink = addLink(h.state, from, to);
  addLink(h.state, to, from);
  h.state.topology = (h.state.topology ?? 0) + 1; // invalidate the route cache
  const seq = (h.state.heroSeq ?? 0) + 1;
  h.state.heroSeq = seq;
  const expiresAt = after(h, opts.durationHours);
  const lane: TempLane = {
    id: `lane:${seq}`,
    owner: playerId,
    from,
    to,
    speedBonus: opts.speedBonus,
    expiresAt,
    addedLink,
    // HERO-CORRIDOR. Ступень — из ДАННЫХ способности (`params.tier`), а не из
    // константы движка: «кому можно ходить» это правило контента, и менять его
    // должен каталог, а не правка ядра. Дефолт 1 — самый закрытый (fail-secure).
    tier: opts.tier ?? 1,
    heroId: hero.id,
  };
  (h.state.tempLanes ??= []).push(lane);
  h.schedule(expiresAt, 'hero.path.expire', { laneId: lane.id });
  h.emit('hero.path.created', { owner: playerId, from, to, laneId: lane.id });
}

/**
 * Закрыть коридор: снять лейн, убрать добавленное им ребро и объявить закрытие.
 *
 * ОДНА реализация на оба пути закрытия — по сроку (`hero.path.expire`) и по прибытию
 * армии с героем (одноразовый коридор, ступень 1). Две копии этого кода разошлись бы
 * на первой правке: ребро снимается только если его добавил ИМЕННО этот лейн и никакой
 * другой живой лейн ту же пару не держит. Держит — ребро переходит к нему и уйдёт с ним.
 */
function closeTempLane(h: HandlerContext, laneId: string): void {
  const lanes = h.state.tempLanes;
  if (!lanes) return;
  const idx = lanes.findIndex((l) => l.id === laneId);
  if (idx < 0) return;
  const lane = lanes[idx]!;
  lanes.splice(idx, 1);
  const heir = lanes.find(
    (l) => (l.from === lane.from && l.to === lane.to) || (l.from === lane.to && l.to === lane.from),
  );
  if (lane.addedLink && heir) heir.addedLink = true; // иначе ребро пережило бы все коридоры
  else if (lane.addedLink) {
    removeLink(h.state, lane.from, lane.to);
    removeLink(h.state, lane.to, lane.from);
  }
  h.state.topology = (h.state.topology ?? 0) + 1;
  // `owner` — ключ МАРШРУТИЗАЦИИ, не украшение: фог-фильтр комнаты сначала сверяет
  // `payload.owner === playerId` и лишь потом смотрит список аудитории, поэтому без
  // него событие не доходило вообще ни до кого — даже до того, чей коридор закрылся
  // (AUD-2). `from`/`to` не помогают: это id узлов, а не игроков.
  h.emit('hero.path.expired', { owner: lane.owner, laneId, from: lane.from, to: lane.to });
}

/** The annihilation TARGET gate: a real, ownable world that isn't already a dead
 *  world. Empty space (uncapturable) and a previously-annihilated dead world are
 *  both rejected. Called by the cast body. */
function requireDestructible(
  h: HandlerContext,
  planetId: PlanetId,
): NonNullable<GameState['planets'][string]> {
  const planet = h.state.planets[planetId];
  if (!planet) h.reject('E_NO_PLANET');
  if (!isCapturable(h.ctx.data, planet) || planet.kind === DEAD_KIND) {
    h.reject('E_NOT_DESTRUCTIBLE');
  }
  return planet;
}

/** The annihilation effect body (the `annihilate` type of `hero.ability`): flip the
 *  world to a neutral dead world and emit. Rejects unknown / undestructible targets;
 *  range/cooldown/equip gates belong to the dispatcher. */
function castAnnihilate(h: HandlerContext, playerId: PlayerId, planetId: PlanetId): void {
  const planet = requireDestructible(h, planetId);
  // Peace and alliance hold against the hero too: another player's world falls only at war.
  if (planet.owner && planet.owner !== playerId && !isHostile(h, playerId, planet.owner)) h.reject('E_NOT_HOSTILE');
  const previousOwner = planet.owner;
  planet.owner = null; // neutral again — a depleted world anyone can re-claim
  planet.buildings = [];
  planet.garrison = [];
  planet.kind = DEAD_KIND; // capturable + buildable, but worth only the flat 10
  planet.planetType = DEAD_PLANET_TYPE; // no defense edge, but rich in metal (+30%)
  h.emit('planet.destroyed', { planetId, by: playerId, from: previousOwner });
}

/** «Devour World» (`devour`, PVR-4.7; owner's resolution 2026-09-25: «Поглощение после
 *  4 ч осады») — the Leviathan's annihilation as a siege rather than a snap. The hero
 *  stands over a hostile world with its fleet bombarding it; `siegeHours` later the world
 *  becomes a dead world, unless something interrupted the bombardment first (see
 *  {@link HeroSiege}). The player gets the hours to strike the fleet or kill the hero.
 *  The instant `annihilate` stays as it is for every other hero. */
function castDevour(
  h: HandlerContext,
  hero: Hero,
  target: unknown,
  params: Record<string, unknown>,
): void {
  if (typeof target !== 'string') return h.reject('E_BAD_PAYLOAD');
  const planet = requireDestructible(h, target);
  if (planet.owner === null || planet.owner === hero.owner) return h.reject('E_NOT_HOSTILE');
  const fleet = hero.fleetId !== undefined ? h.state.fleets[hero.fleetId] : undefined;
  if (!fleet || fleet.movement || fleet.location !== target) return h.reject('E_OUT_OF_RANGE');
  if (fleet.battleId) return h.reject('E_IN_BATTLE');
  if (fleet.bombarding !== true) return h.reject('E_NOT_BOMBARDING');
  if (hero.siege) return h.reject('E_FLEET_BUSY');
  const until = after(h, numParam(params, 'siegeHours', DEVOUR_SIEGE_HOURS));
  hero.siege = { target, victim: planet.owner, since: h.ctx.now, until };
  h.schedule(until, 'hero.siege.due', { heroId: hero.id, until });
  h.emit('hero.siege.started', {
    heroId: hero.id,
    owner: hero.owner,
    target,
    victim: planet.owner,
    until,
  });
}

export const heroModule: GameModule = {
  id: 'hero',
  // 4.0.0 — AUD-18: сняты наследные `hero.move` и `planet.annihilate` (контракт действий
  // сузился, отсюда мажор). 3.1.0 — CORE-DMG-3: пассивы и +5% носителю героя во всех
  // каналах, где стреляет флот.
  // 4.1.0 AUD-22: узел, чья награда у архетипа со старта, считается изученным.
  // 4.2.0 PVR-6.16: пассивка может надеваться в слот (slotted).
  // 4.2.1 PVR-6.24: корабль героя выходит со звёздами и редкостью модулей из арсенала места.
  // 4.3.0 PVR-4.7: босс умирает насовсем; смерть героя узнаётся по корпусу его архетипа;
  // «Поглощение мира» (`devour`) — осада мира вместо мгновенной аннигиляции.
  // 4.4.0: map-authored hero rescue on arrival, with one-time persisted recruitment facts.
  // 4.5.0: герой не появляется на крепости у развилки — это не мир (FORT-6.1).
  // 4.6.0: чужая ракета (SM-3.7b) для `hero.spawn` — как отсутствующая цель (`E_NO_PLANET`).
  // 4.10.0 combines remembered loadouts with aura removal before the reply volley.
  // 4.11.0: a closing corridor hands the edge it added to a corridor still on it (BAL-19).
  // 4.12.2: «Аннигиляция» не трогает мир игрока, с которым нет войны.
  version: '5.4.0', // New matches disable flagship modules. Older matches retain the refit rule.
  setup(api) {
    api.on('fleet.arrived', (event, h) => {
      const p = event.payload as { fleetId?: unknown; at?: unknown };
      if (typeof p.fleetId === 'string' && typeof p.at === 'string')
        recruitOnArrival(h, p.fleetId, p.at);
    });

    // HERO-CORRIDOR. Одноразовый коридор (ступень 1) закрывается, когда армия с героем
    // ПРИБЫЛА — не когда вышла: иначе она летела бы по уже закрытому коридору, а
    // «кто вошёл — доезжает» и есть принятое правило. Прибытие — единственный сигнал
    // конца прохода, который у нас есть в состоянии.
    api.on('fleet.arrived', (event, h) => {
      const fleetId = (event.payload as { fleetId?: string })?.fleetId;
      if (typeof fleetId !== 'string' || !h.state.tempLanes) return;
      for (const lane of [...h.state.tempLanes]) {
        if ((lane.tier ?? 1) !== 1 || lane.heroId === undefined) continue;
        const hero = (h.state.heroes ?? {})[lane.heroId];
        if (hero?.fleetId !== fleetId) continue;
        closeTempLane(h, lane.id);
      }
    });

    // PVR-4.7: «Devour World». Anything that interrupts the bombardment breaks the
    // siege at once — a battle involving the hero's fleet, the fleet leaving or ceasing
    // fire, the world changing hands; the hero's death breaks it in `killHero`.
    const besieger = (h: HandlerContext, fleetId: unknown): Hero | undefined => {
      if (typeof fleetId !== 'string') return undefined;
      const hero = heroByFleet(h.state, fleetId);
      return hero?.siege ? hero : undefined;
    };
    api.on('fleet.departed', (event, h) => {
      const hero = besieger(h, (event.payload as { fleetId?: unknown })?.fleetId);
      if (hero) breakSiege(h, hero, 'departed');
    });
    api.on('fleet.bombard', (event, h) => {
      const { fleetId, on } = (event.payload ?? {}) as { fleetId?: unknown; on?: unknown };
      const hero = on === false ? besieger(h, fleetId) : undefined;
      if (hero) breakSiege(h, hero, 'ceased');
    });
    api.on('battle.started', (event, h) => {
      const battleId = (event.payload as { battleId?: unknown })?.battleId;
      if (typeof battleId !== 'string') return;
      for (const hero of Object.values(h.state.heroes ?? {})) {
        const fleet = hero.siege && hero.fleetId !== undefined ? h.state.fleets[hero.fleetId] : undefined;
        if (hero.siege && fleet?.battleId === battleId) breakSiege(h, hero, 'battle');
      }
    });
    api.on('planet.captured', (event, h) => {
      const planetId = (event.payload as { planetId?: unknown })?.planetId;
      if (typeof planetId !== 'string') return;
      for (const hero of Object.values(h.state.heroes ?? {}))
        if (hero.siege?.target === planetId) breakSiege(h, hero, 'captured');
    });
    // The siege clock ran out. The listeners above drop the record the moment the
    // bombardment stops, so a record with THIS `until` still on the hero means the hours
    // of uninterrupted fire were served. The checks here are the last line: a world that
    // can no longer die, or a fleet that is no longer over it, devours nothing.
    api.on('hero.siege.due', (event, h) => {
      const { heroId, until } = (event.payload ?? {}) as { heroId?: unknown; until?: unknown };
      if (typeof heroId !== 'string') return;
      const hero = h.state.heroes?.[heroId];
      const siege = hero?.siege;
      if (!hero || !siege || siege.until !== until) return; // broken, or a newer siege
      const planet = h.state.planets[siege.target];
      const fleet = hero.fleetId !== undefined ? h.state.fleets[hero.fleetId] : undefined;
      const holds =
        hero.alive !== false &&
        planet !== undefined &&
        planet.owner === siege.victim &&
        isCapturable(h.ctx.data, planet) &&
        planet.kind !== DEAD_KIND &&
        fleet !== undefined &&
        fleet.location === siege.target &&
        !fleet.movement &&
        !fleet.battleId &&
        fleet.bombarding === true;
      if (!holds) return breakSiege(h, hero, 'lapsed');
      delete hero.siege;
      castAnnihilate(h, hero.owner, siege.target);
      h.emit('hero.siege.done', {
        heroId,
        owner: hero.owner,
        target: siege.target,
        victim: siege.victim,
      });
    });

    api.on('hero.path.expire', (event, h) => {
      const { laneId } = event.payload as { laneId?: string };
      if (typeof laneId !== 'string') return;
      closeTempLane(h, laneId);
    });

    // HERO-4 — the generic, data-driven ability dispatcher. Every gate is derived
    // from the `HeroAbilityDef`; the effect is picked by its `type` (built-in or a
    // `hero.effect.<type>` capability). Cost + cooldown commit only on success —
    // an effect rejection throws, and the kernel discards the whole draft.
    api.onAction('hero.ability', (action, h) => {
      const { heroId, abilityId, target } = action.payload as {
        heroId?: string;
        abilityId?: string;
        target?: string;
      };
      if (typeof heroId !== 'string' || typeof abilityId !== 'string') {
        return h.reject('E_BAD_PAYLOAD');
      }
      if (target !== undefined && typeof target !== 'string') return h.reject('E_BAD_PAYLOAD');
      const hero = h.state.heroes?.[heroId];
      if (!hero) return h.reject('E_NO_HERO');
      if (hero.owner !== action.playerId) return h.reject('E_FORBIDDEN');
      gateLiveDeployed(h, hero);
      const base = h.ctx.data.heroAbilities[abilityId];
      if (!base) return h.reject('E_NO_ABILITY');
      const def = rankedHeroAbility(abilityId, base, hero.skillRanks);
      // The hero must actually WEAR the ability, not merely own it (HPR-1.2). On a
      // legacy hero (no `equipped`) the two are the same set, so nothing regresses.
      if (!equippedOf(hero).includes(abilityId)) return h.reject('E_NOT_EQUIPPED');
      const key = cooldownKey(def.type);
      if (onCooldown(hero, key, h.ctx.now)) return h.reject('E_COOLDOWN');
      const range = abilityRange(def);
      if (range > 0) {
        if (typeof target !== 'string') return h.reject('E_BAD_PAYLOAD'); // ranged ⇒ targeted
        const origin = h.state.planets[heroNode(h.state, hero)];
        const dest = h.state.planets[target];
        if (!origin || !dest) return h.reject('E_NO_PLANET');
        if (sectorKindDef(h.ctx.data, origin).traversable === false || sectorKindDef(h.ctx.data, dest).traversable === false) return h.reject('E_WRONG_SECTOR');
        if (distance(origin.position, dest.position) > range) {
          return h.reject('E_OUT_OF_RANGE');
        }
      }
      chargeOrReject(h, action.playerId, def.cost); // draft — a later reject discards everything

      if (def.type === 'temp_lane') {
        if (typeof target !== 'string') return h.reject('E_BAD_PAYLOAD');
        const params = def.params;
        castTempLane(h, action.playerId, hero, target, {
          durationHours: numParam(params, 'durationHours', PATH_DURATION_HOURS),
          speedBonus: numParam(params, 'speedBonus', corridorBaseSpeedBonus),
          tier: numParam(params, 'tier', 1),
        });
      } else if (def.type === 'annihilate') {
        if (typeof target !== 'string') return h.reject('E_BAD_PAYLOAD');
        castAnnihilate(h, action.playerId, target);
      } else if (def.type === 'devour') {
        castDevour(h, hero, target, def.params);
      } else {
        const impl = h.capability<HeroEffect>(`hero.effect.${def.type}`);
        if (!impl) return h.reject('E_NO_EFFECT'); // typed in data, absent in the engine
        // Apply the in-match ladder to the instance's ranked cast.
        impl(
          {
            heroId,
            hero,
            abilityId,
            ability: def,
            params: def.params,
            owner: action.playerId,
            target,
          },
          h,
        );
      }

      if (def.cooldownHours > 0) {
        hero.cooldowns = hero.cooldowns ?? {};
        hero.cooldowns[key] = after(h, def.cooldownHours);
      }
      h.emit('hero.ability.used', {
        heroId,
        owner: action.playerId,
        abilityId,
        type: def.type,
        ...(target !== undefined ? { target } : {}),
      });
    });

    // Speed bonus on a leg that runs along one of the fleet owner's active temp lanes,
    // then the owner's hero passives (HERO-5): ×(1 + Σ applicable `fleet.speed` bonuses).
    api.hook<number>('fleet.speed', (speed, args, h) => {
      const { fleetId, from, to } = (args ?? {}) as {
        fleetId?: string;
        from?: string;
        to?: string;
      };
      if (typeof fleetId !== 'string' || typeof from !== 'string' || typeof to !== 'string') {
        return speed;
      }
      const owner = h.state.fleets[fleetId]?.owner;
      if (owner === undefined) return speed;
      let out = speed;
      // Кому достаётся ускорение коридора (заказ владельца):
      //  · владельцу — всегда, на любой ступени;
      //  · СОЮЗНИКУ — только на ОБЩЕЙ ступени (`laneIsPublic`, ступень 3). Ниже неё
      //    коридора для чужих не существует вовсе: пройти по нему союзник не может,
      //    так что и ускорять было бы нечего — а на коридоре поверх УЖЕ существующей
      //    дороги подарок соседу менял бы чужое движение, чего личный коридор делать
      //    не должен;
      //  · противнику — никогда: общий коридор даёт ему дорогу, но не скорость.
      // Союзность спрашивается через `isAllied` (capability `diplomacy`, без модуля —
      // честное чтение D1), а не переписывается здесь второй копией правила (MAPSHARE-1).
      // Порядок условий: сперва дешёвая геометрия и срок, потом дипломатия.
      const lane = h.state.tempLanes?.find(
        (l) =>
          l.expiresAt > h.ctx.now &&
          ((l.from === from && l.to === to) || (l.from === to && l.to === from)) &&
          (l.owner === owner || (laneIsPublic(l) && isAllied(h, l.owner, owner))),
      );
      if (lane) out *= 1 + lane.speedBonus;
      // `terrainNode: to` — СРЕДА ПРИБЫТИЯ, та же клетка, с которой берёт штраф
      // `sectorModule`. Спроси условие про `from`, и навык сработал бы наоборот:
      // бонус на вылете из астероидов и тишина на влёте (M2.8).
      const passives = passiveBonus(h, 'fleet.speed', owner, { fleetId, node: from, terrainNode: to });
      return passives !== 0 ? out * (1 + passives) : out;
    });

    // --- projection hero: fleet combat aura + death/respawn --------------------

    // +5% to a fleet that carries the hero, then the owner's hero passives (HERO-5)
    // for the node the shot is fired at. `args.attacker` is the owner DEALING this hit,
    // so buffing that side's fleet covers both its attack (vs the foe) and its
    // return-fire defense.
    //
    // CORE-DMG-3: сторона берётся из `attackerFleet` и `location`, а НЕ через
    // `battleId`. Раньше здесь стоял `fleetSideDealingHit`, и он требовал боя — вне боя
    // `battleId` нет, хук возвращал базу, и пассивка «+8% урона своим флотам рядом»
    // работала в свалке и молчала на обстреле с орбиты, на челноках и на корабельном
    // ПВО. Решение владельца 2026-09-22: это пробел, а не замысел — бонус героя вещь
    // РАДИУСА, и клетка у выстрела есть всегда, а бой бывает не всегда.
    api.hook<number>('combat.damage', (base, args, h) => {
      const { attacker, attackerFleet, location } = (args ?? {}) as {
        attacker?: string;
        attackerFleet?: string;
        location?: string;
      };
      // Стреляет не флот (ПВО мира, перехватчики с мира, гарнизон) — бонусов нет:
      // семья героев усиливает флоты, и это ровно то правило, что держал
      // `side.ref.kind === 'fleet'` в ближнем бою.
      if (typeof attacker !== 'string' || typeof attackerFleet !== 'string') return base;
      let out = base;
      if (fleetHasHero(h, attackerFleet)) out *= 1 + HERO_COMBAT_BONUS;
      const passives = passiveBonus(h, 'combat.damage', attacker, {
        fleetId: attackerFleet,
        node: location,
        // Выстрел приписан одной клетке — она же и земля под условием трейта.
        terrainNode: location,
      });
      return passives !== 0 ? out * (1 + passives) : out;
    });

    // EVT-3: доля трофеев (`salvage.share`, модуль `salvage`). СКЛАДЫВАЕТСЯ с базой, а
    // не умножает её, в отличие от двух хуков выше: база тут — сама доля (5%), и ×1.1
    // дало бы полпроцента вместо обещанных игроку десяти.
    //
    // «Только бои, в которых участвовал герой» — это не отдельная проверка, а СКОУП
    // пассивки: `ownFleetsNear` с `radius: 0` значит «тот же узел», а узел боя герою
    // и есть поле, на котором он дрался. Своего кода на участие не заводим — иначе у
    // одного правила стало бы две реализации.
    api.hook<number>('salvage.share', (base, args, h) => {
      const { playerId, location } = (args ?? {}) as { playerId?: string; location?: string };
      if (typeof playerId !== 'string' || typeof location !== 'string') return base;
      const bonus = passiveBonus(h, 'salvage', playerId, { node: location, terrainNode: location });
      return bonus !== 0 ? base + bonus : base;
    });

    // Death must remove the aura before surviving units return fire. Keep the
    // event handler for other death paths; the alive guard makes it idempotent.
    api.provideCapability<HeroCasualty>('hero.casualty', heroCasualty);
    api.on('unit.died', (event, h) => heroCasualty(h, (event.payload ?? {}) as Record<string, unknown>));

    // HERO-2: the whole ship went down with its fleet. `fleet.destroyed` covers the
    // removal paths that never drain a hero stack individually; the alive guard makes
    // the two death signals idempotent (whichever fires first wins).
    api.on('fleet.destroyed', (event, h) => {
      const { fleetId } = (event.payload ?? {}) as { fleetId?: string };
      if (typeof fleetId !== 'string') return;
      const hero = heroByFleet(h.state, fleetId);
      if (!hero || hero.alive === false) return;
      killHero(h, hero);
    });

    // HERO-2: the hero's node memory follows its ship — every node the ship confirms
    // (an intermediate transit or the final arrival) becomes `Hero.location`, which is
    // the ability origin mid-flight and the respawn fallback anchor after `home`.
    const followShip = (event: { payload?: unknown }, h: HandlerContext): void => {
      const { fleetId, at } = (event.payload ?? {}) as { fleetId?: string; at?: string };
      if (typeof fleetId !== 'string' || typeof at !== 'string') return;
      const hero = heroByFleet(h.state, fleetId);
      if (!hero || hero.alive === false) return;
      if (h.state.planets[at]) hero.location = at;
    };
    api.on('fleet.transit', followShip);
    api.on('fleet.arrived', followShip);
    // ROADS-2: past a province's world by its fork — the ship is in that province all the
    // same, and the hero rides with it (ability origin, the capital check).
    api.on('fleet.fork', followShip);

    registerHeroDeployment(api, { formHeroShip, heroShipUnit });
    registerHeroFlagship(api, heroModuleSlots);
    registerHeroRefit(api);

    // HPR-1.2 — put an OWNED ability into a slot / take it back out. Owning and
    // wearing became two things here: `Hero.abilities` is the pool the player has
    // collected, `Hero.equipped` is what fits in the rarity's budget and can be cast.
    //
    // Where and at what price: the refit rule (`hero/refit.ts`). The signature skill stays in its slot.
    api.onAction('hero.equip', (action, h) => {
      const { heroId, abilityId } = action.payload as { heroId?: string; abilityId?: string };
      if (typeof heroId !== 'string' || typeof abilityId !== 'string') {
        return h.reject('E_BAD_PAYLOAD');
      }
      const { target: hero, commit } = heroForChange(h, action.playerId, heroId);
      // Wearing what you don't own is the one thing this action must never allow —
      // otherwise the whole collection axis (drops, auction, ownership) is bypassed.
      // A slotted passive (PVR-6.16) is owned from `passives` and worn like an ability.
      const owned =
        (hero.abilities ?? []).includes(abilityId) || (hero.passives ?? []).includes(abilityId);
      if (!owned) return h.reject('E_NOT_OWNED');
      if (hero.stars !== undefined && h.ctx.data.heroAbilities[abilityId]?.type.startsWith('spawn_')) return h.reject('E_NO_ABILITY');
      if (!skillFitsHull(abilityId, heroFlagshipUnit(hero, h.ctx.data), h.ctx.data)) return h.reject('E_WRONG_HULL');
      const equipped = equippedOf(hero);
      const slots = heroSkillSlots(hero, h.ctx.data);
      // Same generic slots+items gate as ship modules (SHIP-4),
      // expressed as a single-category budget — one mechanism, one failure order.
      // A v2 signature occupies a real slot even if its passive is always active.
      const signature = hero.fixedSignatureSlot && hero.archetype ? heroSkillLayout(hero.archetype, h.ctx.data).innate : undefined;
      const gate = canInstall(
        {
          item: (id) =>
            h.ctx.data.heroAbilities[id] ??
            (h.ctx.data.heroPassives[id]?.slotted || id === signature ? h.ctx.data.heroPassives[id] : undefined),
          category: () => 'skill',
          capacity: () => slots,
        },
        equipped,
        abilityId,
      );
      if (!gate.ok) {
        const code = {
          unknown: 'E_NO_ABILITY',
          duplicate: 'E_ALREADY_EQUIPPED',
          no_slot: 'E_NO_SLOTS',
        }[gate.reason as 'unknown' | 'duplicate' | 'no_slot'];
        return h.reject(code ?? 'E_INTERNAL');
      }
      hero.equipped = [...equipped, abilityId];
      commit();
      h.emit('hero.equipped', { owner: action.playerId, heroId, abilityId });
    });

    api.onAction('hero.unequip', (action, h) => {
      const { heroId, abilityId } = action.payload as { heroId?: string; abilityId?: string };
      if (typeof heroId !== 'string' || typeof abilityId !== 'string') {
        return h.reject('E_BAD_PAYLOAD');
      }
      const { target: hero, commit } = heroForChange(h, action.playerId, heroId);
      const equipped = equippedOf(hero);
      if (!equipped.includes(abilityId)) return h.reject('E_NOT_EQUIPPED');
      if ((hero.stars !== undefined || h.state.players[hero.owner]?.heroSkillPresets) && hero.archetype && heroSkillLayout(hero.archetype, h.ctx.data).innate === abilityId)
        return h.reject('E_NO_ABILITY');
      // Writing the filtered list MATERIALISES `equipped` for a legacy hero: from here
      // on it says explicitly what is worn, which is exactly what taking a slot off
      // means. A hero grandfathered over its budget shrinks toward it, never past it.
      hero.equipped = equipped.filter((id) => id !== abilityId);
      commit();
      h.emit('hero.unequipped', { owner: action.playerId, heroId, abilityId });
    });

    // --- the OTHER axis: hardware (HPR-1.5.2) ---------------------------------
    // Skills are what the hero KNOWS; modules are what its SHIP is made of. Both use
    // the same generic gate (`util/fitting.ts`), and that is the point — one mechanism,
    // two budgets from two sources: abilities from the grade (`skillSlots`), bays from
    // the HULL plus the grade's `moduleSlots` bonus (§0.38).
    //
    // Legacy matches keep the kit on the hero across deaths and redeployments.
    //
    // Where and at what price a change lands — reserve free, dead for resources, a living
    // ship only at the capital for resources and time — is the one refit rule of every kit
    // axis (`hero/refit.ts`, HPR-1.6.1); the handlers below only say WHAT changes.
    api.onAction('hero.install', (action, h) => {
      const { heroId, moduleId } = action.payload as { heroId?: string; moduleId?: string };
      if (typeof heroId !== 'string' || typeof moduleId !== 'string') {
        return h.reject('E_BAD_PAYLOAD');
      }
      const { target: hero, commit } = heroForChange(h, action.playerId, heroId);
      if (h.state.match.flagshipModules === false) return h.reject('E_NOT_ALLOWED');
      const arsenal = h.state.players[action.playerId]?.arsenal;
      if (arsenal && !arsenal.modules.includes(moduleId)) return h.reject('E_NOT_OWNED');
      const unit = heroShipUnit(h, hero);
      const def = h.ctx.data.units[unit];
      const slots = heroModuleSlots(hero, unit, h.ctx.data);
      const installed = hero.modules ?? [];
      const gate = canInstall<ModuleDef>(
        {
          item: (id) => h.ctx.data.modules[id],
          category: (m) => m.slot,
          capacity: (category) => slots[category as ShipSlotType],
          wildcard: def?.slots.universal ?? 0,
          // The module's own allow rule still decides — bays did not turn the hero's
          // hull into a universal socket. No hull def ⇒ nothing is allowed (fail-secure).
          allowed: (m) => def !== undefined && moduleAllowed(unit, def, m),
        },
        installed,
        moduleId,
      );
      if (!gate.ok) {
        // Same public codes `unit.build` reports for the same situations — unifying the
        // mechanism must not grow a second vocabulary for one failure.
        const code = {
          unknown: 'E_UNKNOWN_MODULE',
          duplicate: 'E_DUP_MODULE',
          not_allowed: 'E_NOT_ALLOWED',
          no_slot: 'E_NO_SLOT',
        }[gate.reason];
        return h.reject(code);
      }
      rememberHeroModule(hero, moduleId, arsenal);
      commit();
      h.emit('hero.installed', { owner: action.playerId, heroId, moduleId });
    });

    api.onAction('hero.uninstall', (action, h) => {
      const { heroId, moduleId } = action.payload as { heroId?: string; moduleId?: string };
      if (typeof heroId !== 'string' || typeof moduleId !== 'string') {
        return h.reject('E_BAD_PAYLOAD');
      }
      const { target: hero, commit } = heroForChange(h, action.playerId, heroId);
      if (h.state.match.flagshipModules === false) return h.reject('E_NOT_ALLOWED');
      const installed = hero.modules ?? [];
      if (!installed.includes(moduleId)) return h.reject('E_NO_MODULE');
      hero.modules = installed.filter((id) => id !== moduleId);
      commit();
      h.emit('hero.uninstalled', { owner: action.playerId, heroId, moduleId });
    });

  },
};

