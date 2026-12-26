import { describe, expect, it } from 'vitest';
import { act, engageFleet } from './actions';
import { fieldReport } from '../prototype/src/fieldReport';
import { t } from '../localization/runtime';
import { dailyOffers, shopRows } from './sectorZeroShop';
import {
  changeSectorZeroProgress as change,
  freshSectorZeroProgress,
  parseSectorZeroProgress,
  prepareSectorZeroRun,
  productionSets,
  sectorHullSlots,
} from './sectorZeroProgress';
import { runLoot } from './moduleRarity';
import { pveState, pveModeId } from '../packages/client/src/gameData';
import { data } from '../prototype/src/gameData';
import { advance, order, setMatchMode } from '../prototype/src/protoKernel';
import { heroRespawnCut, type GameState } from '../packages/shared-core/src/index';
import { safeYard, tethered } from '../packages/shared-core/src/util/moduleOrders';

const fresh = () => freshSectorZeroProgress(data, 'kit');
const restore = (p: unknown) => parseSectorZeroProgress(JSON.stringify(p), data);
const ship = 'sector-zero:flagship';
const captain = 'sector-zero:hero';
function start(id: string) {
  setMatchMode(pveModeId(1));
  const p = fresh();
  p.heroes[p.selectedHero]!.ship = [id];
  p.modules.push(id);
  p.moduleRarity[id] = 'legendary';
  p.stars[id] = 2;
  return advance(prepareSectorZeroRun(pveState(data, 1), p, data), 1).state;
}
const command = (s: GameState, module: string, target = '', owner = 'p1') =>
  order(s, act(owner, 'fleet.moduleOrder', { fleetId: ship, module, target }), s.time);

describe('campaign loadouts', () => {
  it.each(['bomber', 'heavy_striker'])(
    'refuses an unusable second weapon on %s and replaces a legacy one once',
    (hull) => {
      const p = { ...fresh(), warrants: 900 };
      expect(change(p, { kind: 'hull-star', hull, slot: 'weapon' }, data)).toBeNull();
      p.hullStars[hull] = ['weapon'];
      const action = { kind: 'repair-bay', hull, slot: 'defense' } as const;
      const fixed = change(restore(p), action, data)!;
      expect(fixed.warrants).toBe(900);
      expect(fixed.hullStars[hull]).toEqual(['defense']);
      expect(sectorHullSlots(hull, fixed, data).weapon).toBe(1);
      expect(change(fixed, action, data)).toBeNull();
    },
  );
  it('remembers an empty yard preset separately while keeping starter ships fitted', () => {
    const hull = 'cruiser';
    const fit = { kind: 'fit', hull, id: 'cargo_bay' } as const;
    const p = change(fresh(), fit, data)!;
    const fork = change(p, { kind: 'link-kit', hull }, data)!;
    const split = restore(change(fork, { ...fit, production: true }, data));
    expect(productionSets(split)[hull]).toEqual([]);
    const run = prepareSectorZeroRun(pveState(data, 1), split, data);
    const ships = Object.values(run.fleets)
      .filter((f) => f.owner === 'p1')
      .flatMap((f) => f.units)
      .filter((u) => u.unit === hull);
    expect(ships.reduce((n, u) => n + u.count, 0)).toBe(4);
    expect(ships.every((u) => u.modules?.includes(fit.id))).toBe(true);
    expect(productionSets(change(split, { kind: 'link-kit', hull }, data)!)[hull]).toEqual([
      fit.id,
    ]);
  });
  it('rejects stale legendary offers and trades exactly one surplus copy', () => {
    const p = { ...fresh(), warrants: 900 };
    const source = 'rocket_mine_layer';
    const id = 'ion_engine';
    const offer = Object.keys(data.sectorZeroShop.offers).find(
      (k) => data.sectorZeroShop.offers[k]!.grants === source,
    )!;
    expect(offer).toBeTruthy();
    while (p.day < 200 && !dailyOffers(p.seed, p.day, data).some((x) => x.id === offer)) p.day++;
    expect(p.day).toBeLessThan(200);
    p.modules.push(source);
    p.moduleCopies[source] = 1;
    expect(shopRows(p, data, { sovereigns: true, ads: true }).some((x) => x.id === offer)).toBe(
      false,
    );
    expect(change(p, { kind: 'buy', id: offer, pay: 'warrants' }, data)).toBeNull();
    const next = restore(change(p, { kind: 'convert-copy', id }, data));
    expect(next.warrants).toBe(900);
    expect(next.moduleCopies[id]).toBe(1);
    expect(change(next, { kind: 'convert-copy', id }, data)).toBeNull();
    expect(restore(change(next, { kind: 'priority', id }, data)).priorityModule).toBe(id);
  });
  it('redirects one win copy without adding rewards or changing defeat loot', () => {
    const base = {
      seed: 'a',
      outcome: 'b',
      attempt: 5,
      won: true,
      newTasks: 0,
      firstWinBlueprint: null,
      modules: ['ion_engine', 'cargo_bay'],
    };
    const priority = 'cargo_bay';
    const count = (loot: ReturnType<typeof runLoot>) =>
      Object.values(loot.copies).reduce((a, b) => a + b, 0);
    const target = runLoot({ ...base, priority });
    expect(target.copies[priority]).toBeGreaterThanOrEqual(1);
    expect(count(target)).toEqual(count(runLoot(base)));
    expect(runLoot({ ...base, priority, won: false })).toEqual(runLoot({ ...base, won: false }));
  });
});

describe('module orders through the solo kernel', () => {
  it('snapshots revival levels and validates a friendly safe yard', () => {
    const s = start('revival_pod');
    const hero = s.heroes![captain]!;
    expect(heroRespawnCut(hero, data)).toBeGreaterThan(0.25);
    expect(safeYard(s, 'p1', 'landing', data)).toBe(true);
    expect(command(s, 'revival_pod', 'nest').error).toBe('E_BAD_SPAWN');
    expect(command(s, 'revival_pod', 'landing').state.heroes![captain]!.returnYard).toBe('landing');
  });
  it('allows only the owner to activate silent travel, persists cooldown across reload', () => {
    const s = start('cloak_field');
    expect(command(s, 'cloak_field', '', 'swarm').error).toBeTruthy();
    expect(command(s, 'repair_tender', 'cruiser').error).toBe('E_NO_MODULE');
    const a = command(s, 'cloak_field');
    expect(a.error).toBeUndefined();
    expect(a.state.fleets[ship]!.silentUntil).toBeGreaterThan(s.time);
    expect(command(JSON.parse(JSON.stringify(a.state)), 'cloak_field').error).toBe('E_COOLDOWN');
    expect(a.state.expedition?.orders).toBe(1);
  });
  it('conserves a tender’s repair budget and falls back when the target is gone', () => {
    const s = start('repair_tender');
    const f = s.fleets[ship]!;
    f.location = null;
    f.edge = { from: 'landing', to: 'dust_reach', t: 0.5 };
    f.units[0]!.hp = 2;
    f.units.push({ unit: 'cruiser', count: 1, hp: 3 });
    const group = advance(s, 600001).state;
    const focused = command(s, 'repair_tender', 'cruiser');
    expect(focused.error).toBeUndefined();
    const after = advance(JSON.parse(JSON.stringify(focused.state)), 600001).state;
    expect(after.fleets[ship]!.units[1]!.hp!).toBeGreaterThan(group.fleets[ship]!.units[1]!.hp!);
    expect(after.expedition!.tenderHp!).toBeCloseTo(group.expedition!.tenderHp!, 5);
    after.fleets[ship]!.units.pop();
    expect(advance(after, 1200001).state.fleets[ship]!.units[0]!.hp!).toBeGreaterThan(2);
  });
  it('compares the observed battle line with an escort in the contact dossier', () => {
    const s = start('tractor_beam');
    const f = s.fleets[ship]!;
    // Other friendly groups in orbit would automatically join and already fill the mid line.
    for (const other of Object.values(s.fleets)) {
      if (other.owner === f.owner && other.id !== f.id) delete s.fleets[other.id];
    }
    f.units = [{ unit: 'heavy_cruiser', count: 2 }];
    s.fleets.intruder = {
      id: 'intruder',
      owner: s.pve!.npcPlayerId,
      location: f.location,
      units: [{ unit: 'swarm_brood_mother', count: 3, modules: ['swarm_spine'] }],
      traits: [],
      movement: null,
    };
    expect(fieldReport(s.expedition)).not.toContain(t('swarm.spine.desc'));
    const fight = order(s, engageFleet('p1', ship, 'intruder'), s.time);
    expect(fight.error).toBeUndefined();
    const log = fight.state.expedition!;
    expect(log).toMatchObject({ heavy: 2, spinesWave: s.pve!.waveNumber });
    expect(log).toMatchObject({ heavyPercent: 100, escortedPercent: 60 });
    const html = fieldReport(log, true, fight.state);
    expect(html).toContain(t('swarm.spine.desc'));
    expect(html).toContain(t('kit.mix', { a: log.heavyPercent!, b: log.escortedPercent! }));
  });
  it('holds a hostile force for a single window and blocks individual and group retreat', () => {
    const s = start('tractor_beam');
    const enemy = s.pve!.npcPlayerId;
    const f = s.fleets[ship]!;
    f.battleId = 'fixture';
    s.fleets.intruder = {
      id: 'intruder',
      owner: enemy,
      location: f.location,
      units: [{ unit: 'swarm_hunter', count: 8 }],
      traits: [],
      movement: null,
      battleId: 'fixture',
    };
    s.battles.fixture = {
      id: 'fixture',
      location: f.location!,
      phase: 'orbital',
      round: 1,
      sides: [
        { ref: { kind: 'fleet', fleetId: ship }, owner: 'p1', role: 'defender' },
        { ref: { kind: 'fleet', fleetId: 'intruder' }, owner: enemy, role: 'attacker' },
      ],
    };
    const a = command(s, 'tractor_beam', 'intruder');
    expect(a.error).toBeUndefined();
    const held = a.state;
    expect(tethered(held, held.fleets.intruder!, data)).toBe(true);
    const retreat = act(enemy, 'fleet.retreat', { fleetId: 'intruder' });
    expect(order(held, retreat, held.time).error).toBe('E_CANNOT_RETREAT');
    expect(
      order(held, act(enemy, 'battle.retreat', { battleId: 'fixture', to: 'nest' }), held.time)
        .error,
    ).toBe('E_CANNOT_RETREAT');
    const later = { ...held, time: held.time + 900000 };
    expect(tethered(later, later.fleets.intruder!, data)).toBe(false);
    expect(command(held, 'tractor_beam', 'intruder').error).toBe('E_COOLDOWN');
  });
  it('protects combat orders with rarity, battle and type checks', () => {
    setMatchMode(pveModeId(1));
    const p = fresh();
    p.modules.push('siege_platform');
    p.moduleRarity.siege_platform = 'legendary';
    const prepared = change(p, { kind: 'fit', hull: 'cruiser', id: 'siege_platform' }, data)!;
    const s = advance(prepareSectorZeroRun(pveState(data, 1), prepared, data), 1).state;
    const fleet = Object.values(s.fleets).find(
      (f) => f.owner === 'p1' && f.units.some((u) => u.unit === 'cruiser'),
    )!;
    const priority = (target: string) =>
      order(
        s,
        act('p1', 'fleet.moduleOrder', { fleetId: fleet.id, module: 'siege_platform', target }),
        s.time,
      );
    expect(priority('shipyard').state.fleets[fleet.id]!.shellPriority).toBe('shipyard');
    expect(priority('unknown').error).toBe('E_BAD_PAYLOAD');
    for (const u of fleet.units) delete u.moduleRarity;
    expect(priority('shipyard').error).toBe('E_NO_MODULE');
    const tug = start('tractor_beam');
    expect(command(tug, 'tractor_beam', 'missing').error).toBe('E_NOT_IN_BATTLE');
    expect(tethered(tug, tug.fleets[ship]!, data)).toBe(false);
  });
});
