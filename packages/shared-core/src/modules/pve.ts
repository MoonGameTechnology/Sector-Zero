/**
 * PvE — a common NPC enemy that attacks in scheduled waves (docs/game-modes-roadmap.md
 * GM-4.6, план реализации `docs/pve-team-modes-roadmap.md` Фаза 3).
 *
 * The whole mechanic is switched on by DATA, not by a flag: the match's mode
 * (`ctx.config.modeId` → `data.modes[id].pve`, PVE-0.2) either carries a `pve` section
 * or it doesn't. A match whose mode has none never grows `state.pve` and never
 * schedules anything, so a PvP match carries no trace of this module — which is what
 * "нет модуля → база, а не падение" has to mean for a module that IS present.
 *
 * Two design points worth stating, because both differ from the roadmap's first sketch:
 *
 * 1. **A wave is a scheduled EVENT, not a player action.** The roadmap wrote
 *    `onAction('pve.spawnWave')`. That would be wrong on purpose-built grounds: an
 *    action type is a client-submittable intent, so a player could summon (or delay)
 *    the wave that is supposed to be attacking them. `h.schedule` + `api.on` keeps the
 *    timeline server-owned and replayable — the wave lives in `state.scheduled`, in
 *    `(at, seq)` order, exactly like a fleet arrival.
 * 2. **The NPC is found by FACTION, not by an `ai` flag.** `Player.ai` also marks the
 *    stand-in bot that takes an abandoned human seat (SES-2.2), so keying off it would
 *    make a disconnected player's chair start spawning the Swarm. The mode names its
 *    `npcFaction`; the seat playing that faction is the enemy. No seat plays it ⇒ the
 *    module stays inert rather than inventing one.
 *
 * Wave composition is deliberately the crudest thing that is data-driven and
 * deterministic: one declared force, fielded N times over on wave N. The mode's own
 * `waveFleet` says what that force is; a mode that omits it falls back to the NPC
 * faction's `startingLoadout.fleet` (the pre-existing behaviour). The fallback is the
 * compatible default, not the intended knob — `startingLoadout` answers "what does a
 * PLAYER of this faction open with", and the Swarm is playable, so balancing the
 * assault through it would re-balance every match someone picks the Swarm (PVR-1.3).
 * Either way every number lives in content (`data/modes.json`), so balancing waves is
 * a JSON edit, never a code change.
 */
import { sortieArrival, sortieCombat, sortieWave } from '../util/sortie';
import type { GameModule, HandlerContext } from '../kernel/module';
import type { Fleet, GameState, Hero, PlayerId, ResourceBag, UnitStack } from '../state/gameState';
import type { ModePve } from '../data/schemas';
import { hoursToMs } from '../action/types';
import { setStance } from '../state/diplomacy';
import { heavyLineShare } from '../util/groundTargets';
import { mergeStacks } from '../util/stacks';
import { campaignWaveId, producedForcesAt, waveStagingWorld } from '../util/pveStaging';
import { colonyIncome, hatch, heavyContacts, incubate, nursery } from '../util/swarmColony';
import { growOrgan, rally } from '../util/swarmOrders';
import { isForkSite } from '../state/forkSite';

/** The scheduled event a due wave fires. Internal: it has no payload schema, so the
 *  action gate treats it as non-submittable — a player cannot call a wave down. */
const INCUBATE = 'pve.incubate';
const WAVE_EVENT = 'pve.wave';

/** The beat at the end of the hold-out (PVR-2.5). It carries no rule of its own: it only
 *  splits the timeline AT the deadline, so `victoryModule` (subscribed to it by name —
 *  modules meet on the bus, never by import) judges the run at that instant rather than
 *  wherever the host's next advance happens to end. Internal, like the wave event. */
const HOLD_EVENT = 'pve.hold';

/** The PvE section of the match's mode, or undefined if this match isn't PvE. */
function pveOf(h: HandlerContext): ModePve | undefined {
  const modeId = h.ctx.config?.modeId;
  return modeId === undefined ? undefined : h.ctx.data.modes[modeId]?.pve;
}

/** The seat playing the mode's NPC faction. Deterministic despite `Object.entries`:
 *  ids are compared, so insertion order can't pick a different seat on a replay. */
function npcSeat(state: GameState, npcFaction: string): PlayerId | undefined {
  let found: PlayerId | undefined;
  for (const [id, player] of Object.entries(state.players)) {
    if (player.faction !== npcFaction) continue;
    if (found === undefined || id < found) found = id;
  }
  return found;
}

/** Where a wave materialises when the hive is lost: a world the NPC holds. Lowest id
 *  wins — a stable choice that survives replay. No world ⇒ nowhere to spawn, and the
 *  wave is skipped rather than dropped into the void. The hive itself (`PveState.home`)
 *  is picked by this same rule at seeding. */
function npcStagingWorld(state: GameState, npcId: PlayerId): string | undefined {
  let found: string | undefined;
  for (const [id, planet] of Object.entries(state.planets)) {
    if (planet.owner !== npcId) continue;
    if (found === undefined || id < found) found = id;
  }
  return found;
}

/**
 * Arm the next wave `waveIntervalHours` after `since`, and echo its time for the HUD.
 * Past the last wave nothing is scheduled and `nextWaveAt` is cleared — the assault
 * is over.
 *
 * `since` is a parameter rather than always `h.ctx.now` because the two callers anchor
 * differently, and getting it wrong is silently wrong: seeding runs inside a
 * `time.advanced` span whose `ctx.now` is the span's END, so anchoring the FIRST wave
 * there would make it land `interval` after whenever the host happened to advance the
 * clock — a restored match that catches up a week in one call would push its opening
 * wave a week out. Anchoring on the span's `from` keeps "N hours into the match"
 * meaning what it says. Later waves anchor on `ctx.now`, which inside a wave's own
 * handler IS that wave's instant.
 */
function armNextWave(
  h: HandlerContext,
  pve: NonNullable<GameState['pve']>,
  cfg: ModePve,
  since: number,
): void {
  if (pve.waveNumber >= pve.totalWaves) {
    delete pve.nextWaveAt;
    return;
  }
  const at = since + hoursToMs(h.ctx, cfg.waveIntervalHours);
  pve.nextWaveAt = at;
  if (h.state.swarmColony) {
    const duration = hoursToMs(h.ctx, h.ctx.data.units.swarm_brood_mother!.buildTimeHours);
    h.schedule(Math.max(since, at - duration), INCUBATE, { wave: pve.waveNumber + 1 });
  }
  h.schedule(at, WAVE_EVENT, { wave: pve.waveNumber + 1 });
}

/**
 * Start the hold-out that clears the run (PVR-2.5, «победа — выстоять»): the humans must
 * still hold a world `holdHours` from now. Once per match — a deadline already set is
 * never pushed back — and only under a mode that declares one. The beat at the deadline
 * splits the timeline there, so `victoryModule` judges the run AT that instant.
 */
function startHoldOut(
  h: HandlerContext,
  pve: NonNullable<GameState['pve']>,
  cfg: ModePve,
): void {
  if (cfg.holdHours === undefined || pve.holdUntil !== undefined) return;
  pve.holdUntil = h.ctx.now + hoursToMs(h.ctx, cfg.holdHours);
  h.schedule(pve.holdUntil, HOLD_EVENT, {});
}

/**
 * Declare the NPC at war with every other seat (PVR-1.5).
 *
 * Without this the mechanic was inert in the only way that matters: waves spawned on
 * schedule and then SAT in the hive. A map that declares plain players seeds every pair
 * at `peace` (the free-for-all convention — the engine's bare default is war, but the
 * loader overrides it), and a bot never opens a war on its own. So a PvE match ran to
 * its last wave without a single battle, and the player met the assault as a growing
 * pile of parked fleets.
 *
 * Declared HERE because this module is the only place that knows who the enemy is: the
 * mode names `npcFaction`, `npcSeat` resolves it. Done at seeding, once, so the stance
 * is set before the first wave is even armed.
 *
 * Only pairs INVOLVING the NPC are touched — an alliance between the human seats is
 * theirs to keep, and co-op PvE is exactly the case where rewriting it would be wrong.
 */
function declareWarOnEveryone(h: HandlerContext, npcPlayerId: PlayerId): void {
  // Ids are compared, not insertion order, so a replay sets the same stances in the
  // same order (determinism, invariant #1).
  for (const id of Object.keys(h.state.players).sort()) {
    if (id === npcPlayerId) continue;
    setStance(h.state, npcPlayerId, id, 'war');
    h.emit('diplomacy.changed', { a: npcPlayerId, b: id, stance: 'war' });
  }
}

/**
 * Owe every surviving human seat one boon pick, for the wave that just landed (PVR-1.4).
 *
 * The beat is the wave's ARRIVAL, not its destruction, and that is deliberate. "Repelled"
 * has no crisp moment on this timeline: waves are six hours apart and take far longer to
 * cross the map, so several are in flight at once, and the seat AI MERGES them — the
 * fleet that dies is rarely the fleet that spawned, so counting dead `pve:wave:N` ids
 * would pay out at the mercy of a merge. "You were still standing when the next one
 * arrived" is the same promise, stated in a way the timeline can actually keep.
 *
 * A seat holding no world is skipped: it is losing, not surviving. Iteration is over
 * sorted ids so a replay owes the same seats in the same order (invariant #1).
 */
function oweBoons(h: HandlerContext, pve: NonNullable<GameState['pve']>, cfg: ModePve): void {
  if (!cfg.boons || cfg.boons.length === 0) return; // режим усилений не объявлял
  const holds = new Set<PlayerId>();
  for (const planet of Object.values(h.state.planets)) {
    // Мир, а не крепость на развилке (FORT-6.1): её одной для «держится» мало, как и для
    // выбывания в `victory`.
    if (isForkSite(planet)) continue;
    if (planet.owner !== null && planet.owner !== pve.npcPlayerId) holds.add(planet.owner);
  }
  for (const id of Object.keys(h.state.players).sort()) {
    if (id === pve.npcPlayerId || h.state.players[id]!.npc || !holds.has(id)) continue;
    pve.boons = pve.boons ?? {};
    pve.boons[id] = (pve.boons[id] ?? 0) + 1;
  }
}

/**
 * Боевой счёт экспедиции (PVR-6.20, заказ владельца 2026-09-25: «в окно наград вывести,
 * сколько было потеряно и уничтожено»). Считает ядро, а не окно итогов: павших видит
 * только шина, а окно берёт готовое число из состояния — как и остальные свои цифры.
 *
 * `loser` теряет, `killer` уничтожает, каждый — только если это МЕСТО игрока: Рой,
 * пираты и нейтралы счёта не ведут (их потери — это и есть чужое «уничтожено»).
 */
function tallyLoss(h: HandlerContext, loser: unknown, killer: unknown, n: unknown): void {
  const pve = h.state.pve;
  if (!pve || typeof n !== 'number' || !(n > 0)) return;
  const seat = (id: unknown): id is PlayerId =>
    typeof id === 'string' && id !== pve.npcPlayerId && !!h.state.players[id] && !h.state.players[id]!.npc;
  const add = (id: PlayerId, field: 'lost' | 'destroyed'): void => {
    const row = { lost: 0, destroyed: 0, ...pve.tally?.[id] };
    row[field] += n;
    pve.tally = { ...pve.tally, [id]: row };
  };
  if (seat(loser)) add(loser, 'lost');
  if (seat(killer) && killer !== loser) add(killer, 'destroyed');
}

/**
 * Field the assault's boss with the last wave (PVR-4.7, owner's resolution 2026-09-24:
 * «Левиафан — босс матёрого Роя … приходит с 10-й волной каждой главы»).
 *
 * Two keys, and the split is the point: the MODE says who the boss is (`cfg.boss`), the
 * HOST says whether this match meets it (`MatchConfig.pveBoss` — Sector Zero sets it for
 * the strong Swarm only). Either missing ⇒ no boss, which is every match before this brick.
 *
 * The boss is a hero of the NPC seat, so everything a hero is comes for free: its
 * abilities cast through `hero.ability`, its passives ride the hero hooks, and its ship
 * is an ordinary fleet the seat's AI moves. It is minted here rather than by `hero.spawn`
 * because nothing about it is a player's intent — the wave schedule brings it, the same
 * way it brings the wave. Its death is final (`boss` archetype, `hero.ts`); `pve.boss`
 * keeps the record the run's bounty is paid from.
 *
 * Once per match: a boss already fielded — alive or slain — is never fielded again.
 */
function fieldBoss(
  h: HandlerContext,
  pve: NonNullable<GameState['pve']>,
  cfg: ModePve,
  at: string,
): void {
  const boss = cfg.boss;
  if (!boss || h.ctx.config?.pveBoss !== true || pve.boss !== undefined) return;
  const def = h.ctx.data.heroes[boss.hero];
  const hull = def?.ship.unit;
  // Only a `boss` archetype: an ordinary hero fielded here would respawn at the hive
  // forever, and the bounty would be paid for a kill that does not stick.
  if (!def || def.boss !== true || hull === undefined || !h.ctx.data.units[hull]) return;
  const owner = pve.npcPlayerId;
  const heroId = `hero:${owner}:boss`;
  const fleetId = 'pve:boss';
  const modules = boss.modules.filter((id) => h.ctx.data.modules[id] !== undefined);
  h.state.fleets[fleetId] = {
    id: fleetId,
    owner,
    location: at,
    movement: null,
    units: [{ unit: hull, count: 1, ...(modules.length > 0 ? { modules } : {}) }],
    traits: [],
    orbit: 'near',
  };
  const hero: Hero = {
    id: heroId,
    owner,
    location: at,
    home: at,
    cooldowns: {},
    archetype: boss.hero,
    abilities: [...def.startAbilities],
    passives: [...def.startPassives],
    ...(modules.length > 0 ? { modules } : {}),
    alive: true,
    fleetId,
  };
  h.state.heroes = { ...h.state.heroes, [heroId]: hero };
  pve.boss = { heroId, hero: boss.hero, spawnedAt: h.ctx.now, reward: boss.reward };
  h.emit('pve.boss.spawned', { owner, heroId, fleetId, location: at, hero: boss.hero });
}

export const pveModule: GameModule = {
  id: 'pve',
  // 1.6.0 — PVR-4.7: the boss joins the last wave when the host asks for it.
  // 1.7.0 — FORT-6.1: крепость на развилке не держит место в раздаче усилений.
  version: '1.10.0',
  setup(api) {
    api.on('fleet.merged', (event, h) => {
      const job = h.state.sortie;
      if (job?.kind !== 'rescue') return;
      const { from, into, owner, at } = event.payload as { from: string; into: string; owner: string; at: string };
      if (owner !== 'p1') return;
      if (job.carrier === from) job.carrier = into;
      // A rendezvous can consume the arriving fleet before our arrival observer runs.
      sortieArrival(h.state, into, at);
    });
    api.on('fleet.destroyed', (event, h) => {
      const job = h.state.sortie;
      if (job?.status === 'returning' && job.carrier === (event.payload as { fleetId: string }).fleetId) job.status = 'failed';
    });
    // These optional drills never pay out or affect the Swarm's decisions. Only
    // real trips and battles involving the player contribute to the debrief.
    api.on('fleet.arrived',(event,h)=>{
      const s=h.state,log=s.expedition;
      if(!log||!s.pve)return;
      const {fleetId,at,from}=event.payload as {fleetId:string;at:string;from?:string};
      const f=s.fleets[fleetId];
      if(!from||from===at||f?.owner!=='p1'||!s.planets[at])return;
      sortieArrival(s, fleetId, at);
      if(s.planets[at]!.owner!=='p1'&&f.units.some(u=>u.count>0&&['scout','picket_frigate','scout_drone'].includes(u.unit))) log.recon=1;
      if(f.landing?.some(u=>u.count>0)&&f.units.reduce((n,u)=>n+u.count,0)>1)log.escort=1;
    });
    api.on('battle.resolved',(event,h)=>{
      const s=h.state,log=s.expedition;
      if(!log||!s.pve)return;
      const {phase,location,winners,losers}=event.payload as {phase:string;location:string;winners?:string[];losers?:string[]};
      if(phase==='orbital'&&s.planets[location]?.owner==='p1'&&winners?.includes('p1')&&losers?.includes(s.pve.npcPlayerId)){
        log.intercept=(log.intercept??0)+1;
        sortieCombat(s);
      }
    });
    api.on('planet.captured',(event,h)=>{
      const s=h.state,log=s.expedition;
      const capture = event.payload as { from?: string; owner: string; planetId: string };
      // Occupation destroys the paid brood even if the Swarm retakes the site before release.
      const colony = s.swarmColony;
      if (colony?.brood?.site === capture.planetId && capture.owner !== colony.owner) {
        delete colony.brood;
      }
      // Match victory and boon eligibility: a surviving fortress is not a province.
      if (log && s.pve && capture.from === 'p1' &&
          !Object.values(s.planets).some((p) => p.owner === 'p1' && !isForkSite(p))) {
        log.lostAt = h.ctx.now;
        if (capture.owner === s.pve.npcPlayerId) log.lostWorld = capture.planetId;
        else delete log.lostWorld;
      }
    });
    for(const kind of ['battle.started','battle.joined']){
      api.on(kind,(event,h)=>{
        const s=h.state,log=s.expedition;
        if(!log||!s.pve||log.spinesWave!==undefined)return;
        const b=s.battles[(event.payload as {battleId:string}).battleId];
        if(!b||b.phase!=='orbital'||!b.sides.some(x=>x.owner==='p1'))return;
        const line: UnitStack[] = [];
        let heavy=0,spines=false;
        for(const side of b.sides){
          if(side.ref.kind!=='fleet')continue;
          for(const u of s.fleets[side.ref.fleetId]?.units??[]){
            if (side.owner === 'p1' && u.count > 0) {
              line.push(u);
              if (h.ctx.data.units[u.unit]?.hullClass === 'heavy') heavy += u.count;
            }
            if(side.owner===s.pve.npcPlayerId&&u.unit==='swarm_brood_mother'&&u.modules?.includes('swarm_spine')) spines=true;
          }
        }
        if (spines) {
          log.spinesWave = s.pve.waveNumber;
          log.heavy = heavy;
          log.heavyPercent = Math.round(100 * heavyLineShare(line, h.ctx.data));
          log.escortedPercent = Math.round(100 * heavyLineShare([...line, { unit: 'frigate', count: 1 }], h.ctx.data));
        }
      });
    }
    api.hook<ResourceBag>('economy.production', (bag, args, h) =>
      colonyIncome(h.state, (args as { planetId: string }).planetId, bag));

    // A breach is tied to one uninterrupted stay in orbit.
    for (const kind of ['fleet.departed', 'fleet.destroyed', 'fleet.merged']) {
      api.on(kind, (event, h) => {
        const c = h.state.swarmColony;
        if (!c?.breaches) return;
        const { fleetId, from } = event.payload as {fleetId?: string; from?: string};
        const id = kind === 'fleet.merged' ? from : fleetId;
        if (!id || !c.breaches[id]) return;
        delete c.breaches[id];
        if (!Object.keys(c.breaches).length) delete c.breaches;
      });
    }
    api.onAction('swarm.rally', (action, h) => rally(h, action.playerId, action.payload));
    api.onAction('swarm.grow', (action, h) => growOrgan(h, action.playerId, action.payload));

    api.onAction('swarm.formation', (action, h) => {
      const c = h.state.swarmColony;
      if (!c || c.owner !== action.playerId) return h.reject('E_NOT_SWARM');
      const armored = (action.payload as { armored?: unknown })?.armored;
      if (typeof armored !== 'boolean') return h.reject('E_BAD_PAYLOAD');
      if (!armored) {
        delete c.armoredSite;
        return;
      }
      const site = nursery(h.state, c);
      if (!site || !heavyContacts(h.state, h.ctx.data, site, null, h.ctx.now)) return h.reject('E_NO_SIGNAL');
      c.armoredSite = site;
    });

    api.on(INCUBATE, (event, h) => {
      const { wave } = event.payload as { wave: number };
      const pve = h.state.pve;
      if (!pve || wave !== pve.waveNumber + 1 || wave > pve.totalWaves) return;
      incubate(h.state, h.ctx.data, wave, h.ctx.config?.pveBoss === true, h.ctx.now);
    });

    // Флоты NPC-стороны идут со множителем режима (`npcSpeedFactor`, решение владельца
    // 2026-09-25). Сторона — засеянная (`state.pve`), до засева — та же, что засеет модуль.
    api.hook<number>('fleet.speed', (speed, args, h) => {
      const cfg = pveOf(h);
      const factor = cfg?.npcSpeedFactor;
      if (!cfg || factor === undefined || factor === 1) return speed;
      const fleetId = (args as { fleetId?: string }).fleetId;
      const owner = fleetId ? h.state.fleets[fleetId]?.owner : undefined;
      const npc = h.state.pve?.npcPlayerId ?? npcSeat(h.state, cfg.npcFaction);
      return owner !== undefined && owner === npc ? speed * factor : speed;
    });

    // Seeding rides on `time.advanced` rather than a match-start event: the kernel
    // emits it for the first continuous span of every match, so a PvE match arms its
    // opening wave the first time its world clock moves — including a match restored
    // from a snapshot taken before this module existed.
    api.on('time.advanced', (event, h) => {
      const job = h.state.sortie;
      if (job?.status === 'returning' && !h.state.fleets[job.carrier ?? '']) job.status = 'failed';
      const cfg = pveOf(h);
      if (!cfg) return; // not a PvE match — this module is inert here
      if (h.state.pve) return; // already seeded; waves ride the schedule from now on
      const npcPlayerId = npcSeat(h.state, cfg.npcFaction);
      if (npcPlayerId === undefined) return; // no seat plays the enemy — stay inert
      const home = h.state.swarmColony?.heart ?? npcStagingWorld(h.state, npcPlayerId);
      const pve = {
        waveNumber: 0,
        totalWaves: cfg.waves,
        npcPlayerId,
        ...(home !== undefined ? { home } : {}),
      };
      h.state.pve = pve;
      declareWarOnEveryone(h, npcPlayerId);
      const { from } = event.payload as { from: number };
      armNextWave(h, pve, cfg, from);
      h.emit('pve.started', { owner: npcPlayerId, waves: cfg.waves });
    });

    api.on(WAVE_EVENT, (_event, h) => {
      // Tolerant of a world that moved on (invariant: a scheduled handler must never
      // wedge the timeline). Every early return here is a wave that quietly doesn't
      // happen, never a throw.
      const cfg = pveOf(h);
      const pve = h.state.pve;
      if (!cfg || !pve) return;
      if (pve.waveNumber >= pve.totalWaves) {
        // The assault already finished — yet a beat is still due. That is a world restored
        // PAST its last wave: a portable save (YAG-2.1) rebuilds a freshly seeded match and
        // sets the counter, so the fresh schedule's beat outlives it while the save carries
        // no deadline. This beat is where the hold-out starts; for a live match it is a
        // no-op, the deadline having been set when the last wave actually landed.
        startHoldOut(h, pve, cfg);
        return;
      }
      pve.waveNumber += 1;
      sortieWave(h.state, pve.waveNumber);

      // Only legacy saves can use the fallback rally point. A failed
      // incubation in a campaign must never fall back to a free fleet.
      const brood = hatch(h.state, h.ctx.data, pve.waveNumber, h.ctx.now);
      const at = h.state.swarmColony ? brood?.site : waveStagingWorld(h.state);
      if (h.state.swarmColony && !brood) pve.skippedWave = pve.waveNumber;
      else delete pve.skippedWave;
      const loadout = brood?.units ?? cfg.waveFleet ?? h.ctx.data.factions[cfg.npcFaction]?.startingLoadout.fleet;
      if (at !== undefined && loadout && loadout.length > 0) {
        const fleetId = campaignWaveId(pve.waveNumber);
        // Wave N fields N times the declared force — the crudest ramp that is
        // deterministic and lives entirely in content.
        const scaled = (
          stacks: readonly { unit: string; count: number; modules?: string[] }[],
        ): UnitStack[] =>
          stacks.map((stack) => ({
            unit: stack.unit,
            count: stack.count * pve.waveNumber,
            ...(stack.modules?.length ? { modules: [...stack.modules] } : {}),
          }));
        const landing = brood?.landing ?? scaled(cfg.waveLanding ?? []);
        // Несомое по одному — без роста с номером волны (малый ретранслятор Роя).
        const fixed: UnitStack[] = (brood ? [] : cfg.waveFixed ?? []).map((stack) => ({
          unit: stack.unit,
          count: stack.count,
          ...(stack.modules?.length ? { modules: [...stack.modules] } : {}),
        }));
        const fleet: Fleet = {
          id: fleetId,
          owner: pve.npcPlayerId,
          location: at,
          movement: null,
          units: brood?.units ?? [...scaled(loadout), ...fixed],
          traits: [],
          orbit: 'near',
          // Omitted rather than empty when the mode declares no landing party: a mode
          // without one keeps producing exactly the fleet shape it produced before.
          ...(landing.length > 0 ? { landing } : {}),
        };
        h.state.fleets[fleetId] = fleet;
        // Построенное Роем уходит с волной (решение владельца 2026-09-24): флоты сбора,
        // ждущие в улье, вливаются в неё вместе с трюмом. Стартовые флоты карты — нет.
        for (const produced of producedForcesAt(h.state, h.ctx.data, pve.npcPlayerId, at)) {
          const from = h.state.fleets[produced]!;
          fleet.units = mergeStacks(fleet.units, from.units);
          const hold = mergeStacks(fleet.landing ?? [], from.landing ?? []);
          if (hold.length > 0) fleet.landing = hold;
          delete h.state.fleets[produced];
          h.emit('fleet.merged', { from: produced, into: fleetId, owner: pve.npcPlayerId, at });
        }
        h.emit('pve.wave.spawned', {
          owner: pve.npcPlayerId,
          fleetId,
          location: at,
          wave: pve.waveNumber,
        });
      }
      // The boss rides with the LAST wave, from the same staging world (PVR-4.7).
      if (at !== undefined && pve.waveNumber >= pve.totalWaves) fieldBoss(h, pve, cfg, at);
      oweBoons(h, pve, cfg);
      // The last wave has landed: start the hold-out (PVR-2.5). Keyed on the COUNTER,
      // not on a spawn — a wave skipped for want of a staging world still ends the
      // assault, so a run that wiped the hive early gets its deadline all the same.
      if (pve.waveNumber >= pve.totalWaves) startHoldOut(h, pve, cfg);
      armNextWave(h, pve, cfg, h.ctx.now);
    });

    // The boss fell (PVR-4.7): its death is final, so the record is written once and the
    // bounty can be paid from it. Keyed on the hero id the boss was fielded under — a
    // roster hero of the same seat dying is none of this module's business.
    api.on('hero.died', (event, h) => {
      const boss = h.state.pve?.boss;
      const { heroId } = (event.payload ?? {}) as { heroId?: string };
      if (!boss || boss.slainAt !== undefined || heroId !== boss.heroId) return;
      boss.slainAt = h.ctx.now;
      h.emit('pve.boss.slain', { owner: h.state.pve!.npcPlayerId, heroId, hero: boss.hero });
    });

    // Забрать усиление. ИНТЕНТ игрока, а не событие: выбор делает человек, и сервер
    // обязан его проверить (инвариант №5). Всё, что не сошлось, — отказ со стабильным
    // кодом, а не тихая выдача (инвариант №4).
    api.onAction('pve.boon', (action, h) => {
      const cfg = pveOf(h);
      const pve = h.state.pve;
      if (!cfg || !pve) return h.reject('E_NOT_PVE');
      const tech = (action.payload as { tech?: unknown })?.tech;
      if (typeof tech !== 'string') return h.reject('E_BAD_PAYLOAD');
      if ((pve.boons?.[action.playerId] ?? 0) <= 0) return h.reject('E_NO_BOON');
      if (!(cfg.boons ?? []).includes(tech)) return h.reject('E_UNKNOWN_BOON');
      const player = h.state.players[action.playerId];
      if (!player) return h.reject('E_FORBIDDEN');
      const completed = player.technologies?.completed ?? [];
      if (completed.includes(tech)) return h.reject('E_ALREADY_TAKEN');
      player.technologies = { ...player.technologies, completed: [...completed, tech] };
      pve.boons![action.playerId] = (pve.boons![action.playerId] ?? 0) - 1;
      h.emit('pve.boon.taken', { owner: action.playerId, tech });
    });

    // Боевой счёт (PVR-6.20). Павшие корабли, войска и гарнизоны — `unit.died` (кого добил
    // чей огонь, пишет место урона); сбитые машины челноков — три события перехвата со
    // стрелком и `shuttle.lost` без стрелка (порт потерян, ангар переполнен).
    api.on('unit.died', (event, h) => {
      const p = event.payload as { owner?: unknown; killedBy?: unknown; count?: unknown };
      tallyLoss(h, p.owner, p.killedBy, p.count);
    });
    api.on('shuttle.repelled', (event, h) => {
      const p = event.payload as { owner?: unknown; targetOwner?: unknown; downed?: unknown };
      tallyLoss(h, p.owner, p.targetOwner, p.downed);
    });
    for (const shot of ['pd.fired', 'shuttle.intercepted'])
      api.on(shot, (event, h) => {
        const p = event.payload as { owner?: unknown; targetOwner?: unknown; downed?: unknown };
        tallyLoss(h, p.targetOwner, p.owner, p.downed);
      });
    api.on('shuttle.lost', (event, h) => {
      const p = event.payload as { owner?: unknown; count?: unknown };
      tallyLoss(h, p.owner, undefined, p.count);
    });

    // «Завершить экспедицию» (PVR-6.29, решение владельца 2026-09-25): флот потерян, а Рой
    // минутами штурмует дом — игрок заканчивает забег сам. Сдавшийся — побеждённый; вердикт
    // выносит `victoryModule` по событию, тем же правилом, что гибель последнего мира
    // (живых людей нет → `pve-failed`). Хостовое, как `pve.supply`: гейт его не принимает.
    api.onAction('pve.abandon', (action, h) => {
      const pve = h.state.pve;
      if (!pveOf(h) || !pve) return h.reject('E_NOT_PVE');
      const player = h.state.players[action.playerId];
      if (!player || player.npc || action.playerId === pve.npcPlayerId || player.status !== 'active')
        return h.reject('E_FORBIDDEN');
      player.status = 'defeated';
      h.emit('pve.abandoned', { owner: action.playerId });
    });

    // Пакет снабжения (решение владельца 2026-09-24). Платят за него Сувернами — валютой
    // АККАУНТА, которой в матче нет: хост сперва проверяет, что профиль может заплатить,
    // потом зовёт это действие и списывает, только если оно прошло. Действие хостовое по
    // построению, как `fleet.premiumRepair`: в `actionPayloadSchemas` его нет, и гейт
    // действий не примет его от клиента — бесплатного снабжения в онлайне не бывает.
    api.onAction('pve.supply', (action, h) => {
      const cfg = pveOf(h);
      const pve = h.state.pve;
      if (!cfg || !pve) return h.reject('E_NOT_PVE');
      const supply = cfg.supply;
      if (!supply || supply.perRun <= 0) return h.reject('E_NO_SUPPLY');
      const player = h.state.players[action.playerId];
      if (!player) return h.reject('E_FORBIDDEN');
      const bought = pve.supplies?.[action.playerId] ?? 0;
      if (bought >= supply.perRun) return h.reject('E_SUPPLY_EXHAUSTED');
      for (const [res, n] of Object.entries(supply.pack))
        player.resources[res] = (player.resources[res] ?? 0) + n;
      pve.supplies = { ...pve.supplies, [action.playerId]: bought + 1 };
      h.emit('pve.supply.delivered', { owner: action.playerId, pack: { ...supply.pack } });
    });
  },
};
