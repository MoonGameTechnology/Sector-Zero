import { describe, it, expect } from 'vitest';
import { createKernel } from '../kernel/kernel';
import type { GameModule } from '../kernel/module';
import { ASSAULT_LANDING_HOURS, combatModule } from './combat';
import { orbitalModule } from './orbital';
import { interceptModule } from './intercept';
import { diplomacyModule } from './diplomacy';
import { movementModule } from './movement';
import {
  createInitialState,
  type Fleet,
  type GameState,
  type Planet,
  type Player,
  type UnitStack,
} from '../state/gameState';
import { parseGameData, type GameData } from '../data/schemas';
import { setStance } from '../state/diplomacy';
import type { Action, AdvanceResult, ApplyResult, Context } from '../action/types';

/** The combat family in canonical manifest order — the split of the old monolith
 *  (orbital stamps orbit before combat engages), so these kernels behave exactly
 *  like the pre-split single module. */
const combatFamily = [orbitalModule, combatModule, interceptModule];

const data: GameData = parseGameData({
  version: '0.1.0',
  resources: ['metal'],
  units: {
    fighter: { faction: 'x', stats: { attack: 10, defense: 0, speed: 10, hp: 20 }, line: 'front' },
    shield: { faction: 'x', stats: { attack: 0, defense: 0, speed: 5, hp: 50 }, line: 'front' },
    // Shielded hull: 50 hull + 15 ablative shield. Inert (attack/defense 0) so a
    // scenario deals it a known, un-returned amount of damage.
    aegis: {
      faction: 'x',
      stats: { attack: 0, defense: 0, speed: 5, hp: 50, shield: 15 },
      line: 'front',
    },
    backliner: { faction: 'x', stats: { attack: 5, defense: 0, speed: 5, hp: 10 }, line: 'rear' },
    lancer: { faction: 'x', stats: { attack: 15, defense: 0, speed: 5, hp: 8 }, line: 'rear' },
    marine: { faction: 'x', stats: { attack: 10, defense: 0, speed: 1, hp: 20 }, line: 'front' },
    militia: { faction: 'x', stats: { attack: 3, defense: 0, speed: 1, hp: 10 }, line: 'front' },
    aggressor: {
      faction: 'x',
      stats: { attack: 30, defense: 5, speed: 5, hp: 100 },
      line: 'front',
    },
    guardian: { faction: 'x', stats: { attack: 7, defense: 20, speed: 5, hp: 100 }, line: 'front' },
  },
  factions: {},
  buildings: {},
  events: {},
});
const HOUR = 3_600_000;
/** Срок высадки штурмом (решение владельца 2026-09-26): бой начинается, когда десант ступил
 *  на землю плацдармом, и первый раунд идёт в сам этот момент. */
const LANDED = ASSAULT_LANDING_HOURS * HOUR;

function ctx(now: number, timeScale?: number): Context {
  return timeScale === undefined ? { now, data } : { now, data, config: { timeScale } };
}
function stacks(list: Array<[string, number]>): UnitStack[] {
  return list.map(([unit, count]) => ({ unit, count }));
}
function fleet(
  id: string,
  owner: string,
  location: string | null,
  list: Array<[string, number]>,
  landing?: Array<[string, number]>,
): Fleet {
  return {
    id,
    owner,
    location,
    movement: null,
    units: stacks(list),
    landing: landing ? stacks(landing) : undefined,
    traits: [],
  };
}
function planet(
  id: string,
  owner: string | null,
  x = 0,
  y = 0,
  garrison?: Array<[string, number]>,
): Planet {
  return {
    id,
    owner,
    position: { x, y },
    resources: {},
    buildings: [],
    garrison: garrison ? stacks(garrison) : [],
    traits: [],
  };
}
function baseState(fleets: Fleet[], planets: Planet[] = []): GameState {
  const s = createInitialState({ seed: 'cmb', version: { data: '0.1.0', manifest: '1' } });
  const f: Record<string, Fleet> = {};
  for (const x of fleets) f[x.id] = x;
  const p: Record<string, Planet> = {};
  for (const x of planets) p[x.id] = x;
  return { ...s, fleets: f, planets: p };
}

// Test fixture: emit `fleet.arrived` for a fleet without going through movement.
const arrivalModule: GameModule = {
  id: 'test-arrival',
  version: '1.0.0',
  setup(api) {
    api.onAction('arrive', (a, h) => {
      const fleetId = (a.payload as { fleetId: string }).fleetId;
      h.emit('fleet.arrived', { fleetId, at: h.state.fleets[fleetId]?.location });
    });
  },
};
function arrive(fleetId: string, playerId = 'p1'): Action {
  return { id: `s:${playerId}:1`, type: 'arrive', playerId, payload: { fleetId }, issuedAt: 0 };
}
function move(fleetId: string, to: string, playerId = 'p1'): Action {
  return {
    id: `s:${playerId}:1`,
    type: 'fleet.move',
    playerId,
    payload: { fleetId, to },
    issuedAt: 0,
  };
}
function stop(fleetId: string, playerId = 'p1'): Action {
  return { id: `s:${playerId}:9`, type: 'fleet.stop', playerId, payload: { fleetId }, issuedAt: 0 };
}
function assault(fleetId: string, playerId = 'p1'): Action {
  return {
    id: `s:${playerId}:3`,
    type: 'fleet.assault',
    playerId,
    payload: { fleetId },
    issuedAt: 0,
  };
}
function retreat(fleetId: string, playerId = 'p1'): Action {
  return {
    id: `s:${playerId}:6`,
    type: 'fleet.retreat',
    playerId,
    payload: { fleetId },
    issuedAt: 0,
  };
}

function okApply(r: ApplyResult) {
  if (!r.ok) throw new Error(`apply failed: ${r.code}`);
  return r;
}
function rej(r: ApplyResult): string {
  if (r.ok) throw new Error('expected rejection, got ok');
  return r.code;
}
function okAdvance(r: AdvanceResult) {
  if (!r.ok) throw new Error(`advance failed: ${r.code}`);
  return r;
}
function stackOf(f: Fleet | undefined, unit: string): UnitStack | undefined {
  return f?.units.find((s) => s.unit === unit);
}
const types = (events: { type: string }[]): string[] => events.map((e) => e.type);

describe('combat — engagement (GDD §7)', () => {
  it('starts a battle when a fleet arrives where a hostile fleet sits', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const st = baseState(
      [fleet('A', 'p1', 'P', [['fighter', 2]]), fleet('D', 'p2', 'P', [['fighter', 1]])],
      [planet('P', null)],
    );
    const r = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));

    expect(Object.keys(r.state.battles)).toHaveLength(1);
    expect(r.state.fleets.A?.battleId).toBeTruthy();
    expect(r.state.fleets.D?.battleId).toBeTruthy();
    expect(r.state.scheduled.some((e) => e.type === 'combat.tick')).toBe(true);
    expect(types(r.events)).toContain('battle.started');
  });

  it('does not start a battle when only friendly fleets are present', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const st = baseState(
      [fleet('A', 'p1', 'P', [['fighter', 2]]), fleet('B', 'p1', 'P', [['fighter', 1]])],
      [planet('P', null)],
    );
    const r = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    expect(Object.keys(r.state.battles)).toHaveLength(0);
    expect(types(r.events)).not.toContain('battle.started');
  });

  it('does not start a battle when the two owners are at peace (diplomacy)', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const st = baseState(
      [fleet('A', 'p1', 'P', [['fighter', 2]]), fleet('D', 'p2', 'P', [['fighter', 1]])],
      [planet('P', null)],
    );
    setStance(st, 'p1', 'p2', 'peace'); // hold fire until war is declared
    const r = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    expect(Object.keys(r.state.battles)).toHaveLength(0);
    expect(r.state.fleets.A?.battleId).toBeFalsy();
    expect(types(r.events)).not.toContain('battle.started');
  });

  it('starts the battle once that peace turns to war', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const st = baseState(
      [fleet('A', 'p1', 'P', [['fighter', 2]]), fleet('D', 'p2', 'P', [['fighter', 1]])],
      [planet('P', null)],
    );
    setStance(st, 'p1', 'p2', 'peace');
    setStance(st, 'p1', 'p2', 'war'); // declaration overrides the peace
    const r = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    expect(Object.keys(r.state.battles)).toHaveLength(1);
    expect(types(r.events)).toContain('battle.started');
  });
});

describe('combat — resolution over real hours', () => {
  it('resolves in hourly rounds; the stronger side wins and the loser is destroyed', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const st = baseState(
      [fleet('A', 'p1', 'P', [['fighter', 3]]), fleet('D', 'p2', 'P', [['fighter', 1]])],
      [planet('P', null)],
    );
    const started = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    const r = okAdvance(kernel.advanceTo(started.state, ctx(2 * HOUR)));

    const resolved = r.events.find((e) => e.type === 'battle.resolved');
    expect((resolved?.payload as { winner: string | null }).winner).toBe('p1'); // attacker's owner
    expect(types(r.events)).toContain('unit.died');
    expect(r.state.fleets.D).toBeUndefined(); // destroyed & removed
    expect(r.state.fleets.A?.battleId).toBe(null); // survivor released
    expect(Object.keys(r.state.battles)).toHaveLength(0);
  });

  it('each death names whose fire killed it — `killedBy` (PVR-6.20)', () => {
    // The expedition's combat tally credits kills by this field: a melee death belongs to
    // the side that landed the most damage on it — here, the only enemy.
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const st = baseState(
      [fleet('A', 'p1', 'P', [['fighter', 3]]), fleet('D', 'p2', 'P', [['fighter', 1]])],
      [planet('P', null)],
    );
    const started = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    const r = okAdvance(kernel.advanceTo(started.state, ctx(2 * HOUR)));
    const deaths = r.events
      .filter((e) => e.type === 'unit.died')
      .map((e) => e.payload as { owner?: string; killedBy?: string });
    expect(deaths.some((d) => d.owner === 'p2')).toBe(true);
    for (const d of deaths) expect(d.killedBy).toBe(d.owner === 'p2' ? 'p1' : 'p2');
  });

  it('timeScale compresses the round interval', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const st = baseState(
      [fleet('A', 'p1', 'P', [['fighter', 3]]), fleet('D', 'p2', 'P', [['fighter', 1]])],
      [planet('P', null)],
    );
    const started = okApply(kernel.applyAction(st, arrive('A'), ctx(0, 2)));
    const r = okAdvance(kernel.advanceTo(started.state, ctx(HOUR, 2)));
    // First round fires at 0.5h instead of 1h.
    expect(r.events.some((e) => e.type === 'battle.resolved')).toBe(true);
    expect(r.state.time).toBe(HOUR);
  });
});

describe('combat — damage lines (GDD §7.2)', () => {
  it('splits one volley across every line present — 60/40 with front + rear', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const st = baseState(
      [
        fleet('A', 'p1', 'P', [['fighter', 1]]), // deals 10/round
        fleet('D', 'p2', 'P', [
          ['shield', 1], // front, hp 50
          ['backliner', 1], // rear, hp 10
        ]),
      ],
      [planet('P', null)],
    );
    const started = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    const r = okAdvance(kernel.advanceTo(started.state, ctx(0))); // one round (CMB-4: на встрече)

    // Средней линии нет: её 30% делятся поровну → фронт 65%, тыл 35% (ROS-2.1).
    const d = r.state.fleets.D;
    expect(stackOf(d, 'shield')?.hp).toBe(43.5); // 50 − 65% от 10
    expect(stackOf(d, 'backliner')?.hp).toBe(6.5); // 10 − 35% от 10 — тыл не щадят
    expect(stackOf(d, 'backliner')?.count).toBe(1);
  });

  it('тыловой корабль получает свою долю того же залпа, что и фронт', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const st = baseState(
      [
        fleet('A', 'p1', 'P', [['fighter', 1]]), // deals 10/round
        fleet('D', 'p2', 'P', [
          ['fighter', 1], // front, hp 20
          ['lancer', 1], // тыл, hp 8
        ]),
      ],
      [planet('P', null)],
    );
    const started = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    const r = okAdvance(kernel.advanceTo(started.state, ctx(0))); // one round (CMB-4: на встрече)

    // Средней линии нет: её 30% делятся поровну → фронт 65%, тыл 35%.
    const d = r.state.fleets.D;
    expect(stackOf(d, 'fighter')?.hp).toBe(13.5); // 20 − 65% of 10
    expect(stackOf(d, 'lancer')?.hp).toBe(4.5); // 8 − 35% от 10
    expect(stackOf(d, 'lancer')?.count).toBe(1);
  });

  it('a line that dies spills its leftover onto the lines still standing', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const st = baseState(
      [
        fleet('A', 'p1', 'P', [['fighter', 3]]), // deals 30/round
        fleet('D', 'p2', 'P', [
          ['shield', 1], // front, hp 50 (defense 0 — it cannot answer)
          ['backliner', 1], // rear, hp 10
        ]),
      ],
      [planet('P', null)],
    );
    const started = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    const r = okAdvance(kernel.advanceTo(started.state, ctx(0))); // one round (CMB-4: на встрече)

    // Pass 1: front 60% = 18, rear 40% = 12 — the rear can only take 10 and dies.
    // Pass 2: the 2 left over re-split over the front alone (100%) → 18 + 2 = 20.
    const d = r.state.fleets.D;
    expect(stackOf(d, 'backliner')).toBeUndefined(); // wiped
    expect(stackOf(d, 'shield')?.hp).toBe(30); // 50 − 20, not 50 − 18: nothing is wasted
  });
});

describe('shields (ablative)', () => {
  const kernel = createKernel([...combatFamily, arrivalModule]);
  // Fleet A (attacker) strikes with `attack`; fleet D (inert aegis) can't return fire,
  // so D takes exactly the attackers' Σ count×attack. One round at HOUR.
  function oneRound(attacker: Array<[string, number]>): GameState {
    const st = baseState(
      [fleet('A', 'p1', 'P', attacker), fleet('D', 'p2', 'P', [['aegis', 1]])],
      [planet('P', null)],
    );
    const started = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    // РОВНО один раунд. С CMB-4 первый залп назначен на сам миг встречи, поэтому
    // продвижение на час дало бы ДВА раунда (встреча + следующий час) и помощник
    // перестал бы соответствовать своему имени. Продвигаемся на тот же миг: событие,
    // назначенное на `now`, ядро подхватывает (`earliestDue`, ветка `at === time`).
    return okAdvance(kernel.advanceTo(started.state, ctx(0))).state;
  }

  it('absorbs damage into the shield before the hull', () => {
    const d = stackOf(oneRound([['fighter', 1]]).fleets.D, 'aegis'); // 10 dmg < 15 shield
    expect(d?.shieldHp).toBe(5); // 15 − 10
    expect(d?.hp).toBeUndefined(); // hull untouched = full
    expect(d?.count).toBe(1);
  });

  it('spills the overflow past a depleted shield into the hull', () => {
    const d = stackOf(oneRound([['fighter', 2]]).fleets.D, 'aegis'); // 20 dmg > 15 shield
    expect(d?.shieldHp).toBe(0); // shield gone
    expect(d?.hp).toBe(45); // 50 − (20 − 15)
    expect(d?.count).toBe(1); // still alive — hull remains
  });

  it('kills a ship only when its HULL is exhausted, not its shield', () => {
    // 60 dmg = 15 shield + 45 hull → 5 hull left, survives.
    const lives = stackOf(oneRound([['fighter', 6]]).fleets.D, 'aegis');
    expect(lives?.count).toBe(1);
    expect(lives?.hp).toBe(5);
    // 70 dmg = 15 shield + 50 hull (=65) → hull gone, destroyed (wiped fleet removed).
    expect(stackOf(oneRound([['fighter', 7]]).fleets.D, 'aegis')).toBeUndefined();
  });
});

describe('combat — hooks & graceful degradation', () => {
  it('lets an admiral scale damage through the combat.damage hook', () => {
    const admiral: GameModule = {
      id: 'admiral',
      version: '1.0.0',
      setup(api) {
        api.hook<number>('combat.damage', (cur, args) => {
          const a = args as { attacker?: string } | null;
          return a?.attacker === 'p1' ? cur * 2 : cur; // boost the p1 admiral's fleet
        });
      },
    };
    const kernel = createKernel([...combatFamily, admiral, arrivalModule]);
    const st = baseState(
      [fleet('A', 'p1', 'P', [['fighter', 1]]), fleet('D', 'p2', 'P', [['fighter', 3]])],
      [planet('P', null)],
    );
    const started = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    const r = okAdvance(kernel.advanceTo(started.state, ctx(HOUR)));

    const round = r.events.find((e) => e.type === 'combat.round');
    expect((round?.payload as { dmgToDefender: number }).dmgToDefender).toBe(20); // 10 × 2
  });

  it('publishes unit.died that a reactive module can respond to', () => {
    const salvager: GameModule = {
      id: 'salvager',
      version: '1.0.0',
      setup(api) {
        api.on('unit.died', (event, h) => {
          const { count } = event.payload as { count: number };
          h.state.planets.P?.garrison.push({ unit: 'salvage', count });
        });
      },
    };
    const kernel = createKernel([...combatFamily, salvager, arrivalModule]);
    const st = baseState(
      [fleet('A', 'p1', 'P', [['fighter', 3]]), fleet('D', 'p2', 'P', [['fighter', 1]])],
      [planet('P', 'p2')],
    );
    const started = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    const r = okAdvance(kernel.advanceTo(started.state, ctx(2 * HOUR)));

    // Combat ran to completion AND the reactive module spawned from the dead unit.
    expect(r.events.some((e) => e.type === 'battle.resolved')).toBe(true);
    const salvaged = (r.state.planets.P?.garrison ?? []).find((s) => s.unit === 'salvage');
    expect(salvaged?.count).toBe(1);
  });
});

describe('combat — integration with movement', () => {
  it('flies to a hostile planet, beats its fleet, then lands from the near orbit', () => {
    const kernel = createKernel([movementModule, ...combatFamily]);
    const q = planet('Q', 'p1', 0, 0);
    const p = planet('P', 'p2', 10, 0); // 10 apart, fighter speed 10 → 1h
    q.links = ['P'];
    p.links = ['Q'];
    const st = baseState(
      [fleet('A', 'p1', 'Q', [['fighter', 3]], [['marine', 1]]), fleet('D', 'p2', 'P', [['fighter', 1]])],
      [q, p],
    );
    const ordered = okApply(kernel.applyAction(st, move('A', 'P'), ctx(0)));
    const arrived = okAdvance(kernel.advanceTo(ordered.state, ctx(3 * HOUR)));

    // Auto orbital battle on arrival; the victor then holds the (single) orbit and
    // the world is NOT taken just by arriving.
    expect(arrived.state.fleets.A?.location).toBe('P');
    expect(arrived.state.fleets.A?.orbit).toBe('near');
    expect(arrived.state.fleets.D).toBeUndefined();
    expect(arrived.state.planets.P?.owner).toBe('p2');
    expect(types(arrived.events)).toEqual(
      expect.arrayContaining(['fleet.arrived', 'battle.started', 'battle.resolved']),
    );

    // Land: the world is undefended now → occupied. Arrival already parked the
    // fleet in the single orbit, so no orbit step is needed.
    const near = arrived;
    const landing = okApply(kernel.applyAction(near.state, assault('A'), ctx(3 * HOUR)));
    const taken = okAdvance(kernel.advanceTo(landing.state, ctx(landing.state.fleets.A!.assaultLanding!.doneAt)));
    expect(taken.state.planets.P?.owner).toBe('p1');
    expect(types(taken.events)).toContain('planet.captured');
  });
});

describe('combat — two-phase planet capture (GDD §7.4)', () => {
  it('requires troops and a completed assault landing even on a vacant hostile planet', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    for (const troops of [0, 2]) {
      const st = baseState([fleet('A', 'p1', 'P', [['fighter', 1]], [['marine', troops]])], [planet('P', 'p2')]);
      const arrived = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
      const order = kernel.applyAction(arrived.state, assault('A'), ctx(0));
      if (!troops) {
        expect(order).toMatchObject({ ok: false, code: 'E_NO_TROOPS' });
        continue;
      }
      const started = okApply(order);
      expect(started.state.planets.P?.owner).toBe('p2');
      const end = okAdvance(kernel.advanceTo(started.state, ctx(started.state.fleets.A!.assaultLanding!.doneAt)));
      expect(end.state.planets.P?.owner).toBe('p1');
      expect(end.state.planets.P?.garrison).toContainEqual({ unit: 'marine', count: 2 });
    }
  });

  it('storms a garrison from the near orbit and captures the planet', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const st = baseState(
      [fleet('A', 'p1', 'P', [['fighter', 1]], [['marine', 2]])], // 2 marines as landing
      [planet('P', 'p2', 0, 0, [['militia', 1]])], // 1 militia garrison
    );
    const arrived = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    const near = arrived; // arrival already parks the fleet in the single orbit
    const started = okApply(kernel.applyAction(near.state, assault('A'), ctx(0)));
    // Приказ начинает ВЫСАДКУ, а не бой: флот стоит на орбите, десант ещё на борту.
    expect(Object.keys(started.state.battles)).toHaveLength(0);
    expect(started.state.fleets.A?.assaultLanding).toEqual({
      planetId: 'P',
      startAt: 0,
      doneAt: LANDED,
      troops: { marine: 2 },
    });
    const r = okAdvance(kernel.advanceTo(started.state, ctx(LANDED + HOUR)));

    expect(r.state.planets.P?.owner).toBe('p1');
    expect(types([...started.events, ...r.events])).toContain('planet.captured');
    // Surviving marines become the new garrison; the fleet keeps its ships and is free.
    const garrisonMarine = (r.state.planets.P?.garrison ?? []).find((s) => s.unit === 'marine');
    expect(garrisonMarine?.count).toBe(2);
    expect(r.state.fleets.A?.battleId ?? null).toBe(null);
    expect(r.state.fleets.A?.assaultLanding).toBeUndefined();
    expect(r.state.fleets.A?.landing).toEqual([]);
    expect(r.state.fleets.A?.units[0]?.unit).toBe('fighter');
  });

  it('cannot storm a defended world without a landing force', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const st = baseState(
      [fleet('A', 'p1', 'P', [['fighter', 1]])], // no landing troops
      [planet('P', 'p2', 0, 0, [['militia', 1]])],
    );
    const arrived = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    const near = arrived; // arrival already parks the fleet in the single orbit
    expect(rej(kernel.applyAction(near.state, assault('A'), ctx(0)))).toBe('E_NO_TROOPS');
    expect(near.state.planets.P?.owner).toBe('p2'); // holds
  });

  it('runs both phases: auto orbital on arrival, then a deliberate landing', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const st = baseState(
      [
        fleet('A', 'p1', 'P', [['fighter', 3]], [['marine', 2]]),
        fleet('D', 'p2', 'P', [['fighter', 1]]),
      ],
      [planet('P', 'p2', 0, 0, [['militia', 1]])],
    );
    const started = okApply(kernel.applyAction(st, arrive('A'), ctx(0))); // orbital battle starts
    const afterOrbital = okAdvance(kernel.advanceTo(started.state, ctx(3 * HOUR)));
    expect(afterOrbital.state.fleets.D).toBeUndefined(); // orbital phase cleared the defender
    expect(afterOrbital.state.planets.P?.owner).toBe('p2'); // not captured yet

    const near = afterOrbital; // the victor already holds the single orbit
    const land = okApply(kernel.applyAction(near.state, assault('A'), ctx(3 * HOUR))); // ground battle
    const final = okAdvance(kernel.advanceTo(land.state, ctx(8 * HOUR)));

    expect(final.state.planets.P?.owner).toBe('p1'); // ground phase captured the world
    const allEvents = [...started.events, ...afterOrbital.events, ...land.events, ...final.events];
    const phases = allEvents
      .filter((e) => e.type === 'battle.started')
      .map((e) => (e.payload as { phase: string }).phase);
    expect(phases).toEqual(['orbital', 'ground']);
    expect(types(allEvents)).toContain('planet.captured');
  });

  it('arrives into the single orbit; a fleet not in orbit cannot assault', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const st = baseState([fleet('A', 'p1', 'P', [['fighter', 1]])], [planet('P', 'p2')]);
    const arrived = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    expect(arrived.state.fleets.A?.orbit).toBe('near'); // the single orbit, set on arrival

    // an idle fleet that never entered orbit (orbit undefined) can't assault
    const grounded = fleet('C', 'p1', 'P', [['fighter', 1]]); // orbit undefined
    const st3 = baseState([grounded], [planet('P', 'p2')]);
    expect(rej(kernel.applyAction(st3, assault('C'), ctx(0)))).toBe('E_WRONG_ORBIT');
  });

  // --- RULES-3: незахватываемая цель отказывает, а не «успешно» ничего не делает ---
  // Раньше приказ проходил, а `capturePlanet` молча выходил по isCapturable: снаружи
  // это выглядело как успех без последствий. Молчаливый no-op нарушает fail-secure и
  // делает правило неспрашиваемым — поэтому каждый драйвер постоянных приказов держал
  // свою копию `isCapturable`, чтобы не сыпать пустыми штурмами каждое пробуждение.
  it('штурм незахватываемого сектора отбивается кодом, а не проходит вхолостую', () => {
    const voidData = parseGameData({
      version: '0.1.0',
      resources: ['metal'],
      units: { fighter: { faction: 'x', stats: { attack: 10, defense: 0, speed: 10, hp: 20 } } },
      factions: {},
      buildings: {},
      sectorKinds: { empty: { capturable: false, buildable: false, orbit: false } },
      events: {},
    });
    const kernel = createKernel([...combatFamily]);
    const f = fleet('A', 'p1', 'P', [['fighter', 1]]);
    f.orbit = 'near'; // орбита выставлена — отказ должен быть именно про захватываемость
    const nowhere = planet('P', null);
    nowhere.kind = 'empty';
    const st = baseState([f], [nowhere]);
    const r = kernel.applyAction(st, assault('A'), { now: 0, data: voidData });
    expect(rej(r)).toBe('E_NOT_CAPTURABLE');
  });

  it('мир без объявленного kind по-прежнему штурмуется (дефолт схемы — разрешительный)', () => {
    const kernel = createKernel([...combatFamily]);
    const f = fleet('A', 'p1', 'P', [['fighter', 1]]);
    f.orbit = 'near';
    const st = baseState([f], [planet('P', null)]); // kind не задан
    expect(kernel.applyAction(st, assault('A'), ctx(0))).toMatchObject({ ok: false, code: 'E_NO_TROOPS' });
  });
});

describe('combat — shipless fleet capture (bug fix)', () => {
  it('a fleet with no ships but surviving landing troops still captures the planet', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    // Fleet A has zero ships but carries marines; planet has a weak garrison.
    const shipless = fleet('A', 'p1', 'P', [], [['marine', 2]]);
    shipless.orbit = 'near';
    const st = baseState([shipless], [planet('P', 'p2', 0, 0, [['militia', 1]])]);
    const started = okApply(kernel.applyAction(st, assault('A'), ctx(0)));
    expect(started.state.fleets.A?.assaultLanding?.planetId).toBe('P'); // высадка идёт

    const r = okAdvance(kernel.advanceTo(started.state, ctx(LANDED + HOUR)));
    // The landing force should have captured the planet even though the fleet
    // had no ships (previously releaseOrDestroyFleet deleted the fleet first).
    expect(r.state.planets.P?.owner).toBe('p1');
    expect(types(r.events)).toContain('planet.captured');
    // Marines deposited as garrison.
    const marines = (r.state.planets.P?.garrison ?? []).find((s) => s.unit === 'marine');
    expect(marines?.count).toBe(2);
    // Fleet itself is destroyed (no ships left).
    expect(r.state.fleets.A).toBeUndefined();
  });
});

describe('combat — attack vs defense stats (return-fire mechanic)', () => {
  it('the aggressor uses attack; the standing defender answers with defense only', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const st = baseState(
      [fleet('A', 'p1', 'P', [['aggressor', 1]]), fleet('D', 'p2', 'P', [['guardian', 1]])],
      [planet('P', null)],
    );
    const started = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    const r = okAdvance(kernel.advanceTo(started.state, ctx(0))); // one round (CMB-4: на встрече)
    const round = r.events.find((e) => e.type === 'combat.round');
    const p = round?.payload as { dmgToDefender: number; dmgToAttacker: number };

    expect(p.dmgToDefender).toBe(30); // A (aggressor) strikes with its attack stat
    expect(p.dmgToAttacker).toBe(20 * 0.7); // D (standing) returns defense, not its attack (7)
  });
});

describe('combat — lane intercept (crossing ON a lane, GDD §7.4)', () => {
  // A(0,0) — B(60,0), a single lane; fighter speed 10 ⇒ 6h end-to-end.
  function lane(): Planet[] {
    const a = planet('A', null, 0, 0);
    const b = planet('B', null, 60, 0);
    a.links = ['B'];
    b.links = ['A'];
    return [a, b];
  }

  it('intercepts two hostile fleets crossing head-on, mid-lane', () => {
    const kernel = createKernel([...combatFamily, movementModule]);
    const st = baseState(
      [fleet('F1', 'p1', 'A', [['fighter', 2]]), fleet('F2', 'p2', 'B', [['fighter', 2]])],
      lane(),
    );
    const m1 = okApply(kernel.applyAction(st, move('F1', 'B', 'p1'), ctx(0)));
    const m2 = okApply(kernel.applyAction(m1.state, move('F2', 'A', 'p2'), ctx(0)));
    // Not met yet — a crossing is scheduled for the lane midpoint (3h in), no battle.
    expect(Object.keys(m2.state.battles)).toHaveLength(0);
    expect(m2.state.scheduled.some((e) => e.type === 'fleet.intercept')).toBe(true);

    // Довести ровно до ВСТРЕЧИ (3 ч): с CMB-4 первый залп приходится на неё, и лишний
    // час здесь означал бы второй раунд — а два фрегата против двух за два раунда друг
    // друга уничтожают, и проверять «оба приколоты к середине полосы» стало бы не на чем.
    const r = okAdvance(kernel.advanceTo(m2.state, ctx(3 * HOUR)));
    expect(types(r.events)).toContain('battle.started');
    // Both pinned to the SAME mid-lane point — neither at a node, both off-transit.
    const f1 = r.state.fleets.F1;
    const f2 = r.state.fleets.F2;
    expect(f1?.location).toBeNull();
    expect(f1?.movement).toBeNull();
    expect(f1?.edge).toEqual({ from: 'A', to: 'B', t: 0.5 });
    expect(f2?.edge).toEqual({ from: 'A', to: 'B', t: 0.5 });
    // The battle is live and its hourly round clock (the combat timer) is exposed.
    const battle = Object.values(r.state.battles)[0];
    expect(battle).toBeDefined();
    expect(battle?.nextRoundAt).toBe(4 * HOUR); // встреча в 3h → залп там же → следующий в 4h
  });

  it('a parked fleet is caught by a hostile fleet running down its lane', () => {
    const kernel = createKernel([...combatFamily, movementModule]);
    const parked: Fleet = {
      id: 'P',
      owner: 'p1',
      location: null,
      movement: null,
      edge: { from: 'A', to: 'B', t: 0.5 },
      units: stacks([['fighter', 2]]),
      traits: [],
    };
    const st = baseState([parked, fleet('E', 'p2', 'A', [['fighter', 2]])], lane());
    const m = okApply(kernel.applyAction(st, move('E', 'B', 'p2'), ctx(0)));
    expect(m.state.scheduled.some((e) => e.type === 'fleet.intercept')).toBe(true);

    // До самой встречи (середина полосы, 3 ч): с CMB-4 залп приходится на неё, и лишний
    // час дал бы второй раунд — двое на двое за два раунда гибнут, и проверять
    // «бегун приколот к точке стоянки» стало бы не на чем.
    const r = okAdvance(kernel.advanceTo(m.state, ctx(3 * HOUR)));
    expect(types(r.events)).toContain('battle.started');
    expect(Object.keys(r.state.battles)).toHaveLength(1);
    // The runner was pinned to the parked fleet's point — not carried on to node B.
    expect(r.state.fleets.E?.edge).toEqual({ from: 'A', to: 'B', t: 0.5 });
    expect(r.state.fleets.E?.location).toBeNull();
  });

  it('degrades gracefully WITHOUT the intercept module: fleets only collide at nodes', () => {
    const kernel = createKernel([orbitalModule, combatModule, movementModule]);
    const st = baseState(
      [fleet('F1', 'p1', 'A', [['fighter', 2]]), fleet('F2', 'p2', 'B', [['fighter', 2]])],
      lane(),
    );
    const m1 = okApply(kernel.applyAction(st, move('F1', 'B', 'p1'), ctx(0)));
    const m2 = okApply(kernel.applyAction(m1.state, move('F2', 'A', 'p2'), ctx(0)));
    expect(m2.state.scheduled.some((e) => e.type === 'fleet.intercept')).toBe(false); // nobody scans
    const r = okAdvance(kernel.advanceTo(m2.state, ctx(7 * HOUR)));
    // They pass each other mid-lane and swap nodes: no lane meeting, no battle.
    expect(Object.keys(r.state.battles)).toHaveLength(0);
    expect(r.state.fleets.F1?.location).toBe('B');
    expect(r.state.fleets.F2?.location).toBe('A');
  });

  it('degrades gracefully WITHOUT the melee module: a scheduled crossing harmlessly fades', () => {
    const kernel = createKernel([interceptModule, movementModule]);
    const st = baseState(
      [fleet('F1', 'p1', 'A', [['fighter', 2]]), fleet('F2', 'p2', 'B', [['fighter', 2]])],
      lane(),
    );
    const m1 = okApply(kernel.applyAction(st, move('F1', 'B', 'p1'), ctx(0)));
    const m2 = okApply(kernel.applyAction(m1.state, move('F2', 'A', 'p2'), ctx(0)));
    expect(m2.state.scheduled.some((e) => e.type === 'fleet.intercept')).toBe(true); // scheduled…
    const r = okAdvance(kernel.advanceTo(m2.state, ctx(7 * HOUR)));
    // …but nobody resolves it: no battle, no dead-letter, both journeys complete.
    expect(Object.keys(r.state.battles)).toHaveLength(0);
    expect(r.failures).toHaveLength(0);
    expect(r.state.fleets.F1?.location).toBe('B');
    expect(r.state.fleets.F2?.location).toBe('A');
  });

  it('a re-route off the lane before contact makes the crossing a stale no-op', () => {
    const kernel = createKernel([...combatFamily, movementModule]);
    // A — B — C colinear; F2 can break off down B–C instead of meeting F1 on A–B.
    const a = planet('A', null, 0, 0);
    const b = planet('B', null, 60, 0);
    const c = planet('C', null, 120, 0);
    a.links = ['B'];
    b.links = ['A', 'C'];
    c.links = ['B'];
    const st = baseState(
      [fleet('F1', 'p1', 'A', [['fighter', 2]]), fleet('F2', 'p2', 'B', [['fighter', 2]])],
      [a, b, c],
    );
    const m1 = okApply(kernel.applyAction(st, move('F1', 'B', 'p1'), ctx(0)));
    const m2 = okApply(kernel.applyAction(m1.state, move('F2', 'A', 'p2'), ctx(0)));
    // Up to just before the 3h crossing — still no battle.
    const at2 = okAdvance(kernel.advanceTo(m2.state, ctx(2 * HOUR)));
    expect(Object.keys(at2.state.battles)).toHaveLength(0);
    // F2 breaks off: stop, then run the other way to C, leaving the A–B lane.
    const s = okApply(kernel.applyAction(at2.state, stop('F2', 'p2'), ctx(2 * HOUR)));
    const m3 = okApply(kernel.applyAction(s.state, move('F2', 'C', 'p2'), ctx(2 * HOUR)));
    // Past the original crossing and on to journey's end: they never meet.
    const r = okAdvance(kernel.advanceTo(m3.state, ctx(8 * HOUR)));
    expect(types(r.events)).not.toContain('battle.started');
    expect(Object.keys(r.state.battles)).toHaveLength(0);
    expect(r.state.fleets.F1).toBeDefined();
    expect(r.state.fleets.F2).toBeDefined();
  });
});

describe('combat — бой на дороге втягивает проходящего (MSB-3 на дороге)', () => {
  // A(0,0) — B(60,0); скорость 5 ⇒ 12h от края до края, середина — 6h. Стороны — девять
  // щитов (hp 50) и один истребитель (10 урона за раунд): бой тянется десятки раундов, и
  // проходящему есть во что вступать.
  function lane(): Planet[] {
    const a = planet('A', null, 0, 0);
    const b = planet('B', null, 60, 0);
    a.links = ['B'];
    b.links = ['A'];
    return [a, b];
  }
  const parked = (): Fleet => ({
    id: 'P',
    owner: 'p1',
    location: null,
    movement: null,
    edge: { from: 'A', to: 'B', t: 0.5 },
    units: stacks([['shield', 9], ['fighter', 1]]),
    traits: [],
  });

  it('враг, выехавший на дорогу ПОСЛЕ начала боя, вступает в него, а не проходит насквозь', () => {
    const kernel = createKernel([...combatFamily, movementModule]);
    const st = baseState(
      [parked(), fleet('E', 'p2', 'A', [['shield', 9], ['fighter', 1]]), fleet('E2', 'p2', 'A', [['guardian', 1]])],
      lane(),
    );
    const m = okApply(kernel.applyAction(st, move('E', 'B', 'p2'), ctx(0)));
    const fight = okAdvance(kernel.advanceTo(m.state, ctx(6 * HOUR)));
    const battleId = fight.state.fleets.P?.battleId;
    expect(battleId).toBeDefined();
    const m2 = okApply(kernel.applyAction(fight.state, move('E2', 'B', 'p2'), ctx(6 * HOUR)));
    const r = okAdvance(kernel.advanceTo(m2.state, ctx(13 * HOUR)));
    const e2 = r.state.fleets.E2;
    expect(e2?.location).not.toBe('B'); // не проехал сквозь бой
    expect(e2?.battleId).toBe(battleId);
    expect(e2?.edge).toEqual({ from: 'A', to: 'B', t: 0.5 });
    expect(r.state.battles[battleId!]?.sides.map((x) => x.ref.kind === 'fleet' && x.ref.fleetId)).toContain('E2');
    expect(types(r.events)).toContain('battle.joined');
  });

  it('враг, уже ехавший по дороге, когда там завязался бой, тоже вступает', () => {
    const kernel = createKernel([...combatFamily, movementModule]);
    const st = baseState(
      [parked(), fleet('E', 'p2', 'A', [['shield', 9], ['fighter', 1]]), fleet('E2', 'p2', 'A', [['guardian', 1]])],
      lane(),
    );
    const m1 = okApply(kernel.applyAction(st, move('E', 'B', 'p2'), ctx(0)));
    const at1 = okAdvance(kernel.advanceTo(m1.state, ctx(1 * HOUR)));
    const m2 = okApply(kernel.applyAction(at1.state, move('E2', 'B', 'p2'), ctx(1 * HOUR)));
    const r = okAdvance(kernel.advanceTo(m2.state, ctx(8 * HOUR)));
    const battleId = r.state.fleets.P?.battleId;
    expect(battleId).toBeDefined();
    expect(r.state.fleets.E2?.location).not.toBe('B');
    expect(r.state.fleets.E2?.battleId).toBe(battleId);
    expect(r.state.fleets.E2?.edge).toEqual({ from: 'A', to: 'B', t: 0.5 });
  });

  it('свой флот, проезжающий мимо боя своего флота, вступает на его стороне', () => {
    const kernel = createKernel([...combatFamily, movementModule]);
    const st = baseState(
      [parked(), fleet('E', 'p2', 'A', [['shield', 9], ['fighter', 1]]), fleet('P2', 'p1', 'B', [['guardian', 1]])],
      lane(),
    );
    const m = okApply(kernel.applyAction(st, move('E', 'B', 'p2'), ctx(0)));
    const fight = okAdvance(kernel.advanceTo(m.state, ctx(6 * HOUR)));
    const battleId = fight.state.fleets.P?.battleId;
    const m2 = okApply(kernel.applyAction(fight.state, move('P2', 'A', 'p1'), ctx(6 * HOUR)));
    const r = okAdvance(kernel.advanceTo(m2.state, ctx(13 * HOUR)));
    expect(r.state.fleets.P2?.location).not.toBe('A');
    expect(r.state.fleets.P2?.battleId).toBe(battleId);
  });
});

describe('combat — ships keep hull damage; ground troops keep their wounds too', () => {
  it('leaves a surviving fleet at its battle-end hull, so damage carries forward', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    // A (aggressor, attack 30) beats D (guardian) but takes return-fire (guardian defense 20).
    const st = baseState(
      [fleet('A', 'p1', 'P', [['aggressor', 1]]), fleet('D', 'p2', 'P', [['guardian', 1]])],
      [planet('P', null)],
    );
    const started = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    // Mid-battle the survivor carries a partial HP pool... Один раунд теперь приходится
    // на сам миг встречи (CMB-4), поэтому «после одного раунда» — это `ctx(0)`, а не час.
    const mid = okAdvance(kernel.advanceTo(started.state, ctx(0)));
    expect(stackOf(mid.state.fleets.A, 'aggressor')?.hp).toBe(86);
    // ...and once the battle resolves the SHIP keeps its reduced hull — no auto-heal,
    // so a battered fleet limps off and only mends at a repair base (construction.ts).
    const r = okAdvance(kernel.advanceTo(started.state, ctx(6 * HOUR)));
    expect(r.state.fleets.A?.battleId).toBe(null);
    expect(r.state.fleets.D).toBeUndefined(); // loser destroyed
    expect(stackOf(r.state.fleets.A, 'aggressor')?.count).toBe(1);
    const hp = stackOf(r.state.fleets.A, 'aggressor')?.hp;
    expect(hp).toBeDefined();
    expect(hp!).toBeLessThan(100); // hull damage persists out of combat (was reset to full before)
  });

  // Владелец 2026-11-01: «после боя гарнизон сразу восстанавливает себе хп» — баг. Бой
  // больше не возвращает выживших целыми; раны лечит госпиталь (`construction`), а в этой
  // сборке модулей его нет, поэтому раны просто остаются.
  it('deposits a won ground assault as the new garrison WITH its wounds', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    // Shipless lander carries aggressors; the world is defended by a guardian (defense 20),
    // so the landing takes return-fire, wins, and is deposited as the new garrison.
    const lander = fleet('A', 'p1', 'P', [], [['aggressor', 2]]);
    lander.orbit = 'near';
    const st = baseState([lander], [planet('P', 'p2', 0, 0, [['guardian', 1]])]);
    const started = okApply(kernel.applyAction(st, assault('A'), ctx(0)));
    const r = okAdvance(kernel.advanceTo(started.state, ctx(6 * HOUR)));

    expect(r.state.planets.P?.owner).toBe('p1');
    const g = (r.state.planets.P?.garrison ?? []).find((s) => s.unit === 'aggressor');
    expect(g?.count).toBe(2);
    // The partial battle pool rides into the garrison — no instant heal on capture.
    expect(g?.hp).toBeDefined();
    expect(g!.hp!).toBeLessThan(2 * 100);
  });

  it('a garrison that repels an assault keeps its wounds (no instant heal)', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    // Two guardians (defense 20 each) shoot down a lone militia lander; its attack 3
    // still lands, so the defenders end the fight hurt — and must stay hurt.
    const lander = fleet('A', 'p1', 'P', [], [['militia', 1]]);
    lander.orbit = 'near';
    const st = baseState([lander], [planet('P', 'p2', 0, 0, [['guardian', 2]])]);
    const started = okApply(kernel.applyAction(st, assault('A'), ctx(0)));
    const r = okAdvance(kernel.advanceTo(started.state, ctx(6 * HOUR)));

    expect(Object.keys(r.state.battles)).toEqual([]);
    expect(r.state.planets.P?.owner).toBe('p2');
    const g = (r.state.planets.P?.garrison ?? []).find((s) => s.unit === 'guardian');
    expect(g?.count).toBe(2);
    expect(g?.hp).toBeDefined();
    expect(g!.hp!).toBeLessThan(2 * 100);
  });

  it('an untouched ground stack leaves the fight healthy, so it still embarks and merges', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    // An unarmed lander (attack 0) cannot dent the guardian: keeping wounds must not
    // brand an UNHURT defender as wounded, or it would stop embarking and merging.
    const lander = fleet('A', 'p1', 'P', [], [['shield', 1]]);
    lander.orbit = 'near';
    const st = baseState([lander], [planet('P', 'p2', 0, 0, [['guardian', 1]])]);
    const started = okApply(kernel.applyAction(st, assault('A'), ctx(0)));
    const r = okAdvance(kernel.advanceTo(started.state, ctx(6 * HOUR)));
    expect(Object.keys(r.state.battles)).toEqual([]);
    const g = (r.state.planets.P?.garrison ?? []).find((s) => s.unit === 'guardian');
    expect(g?.count).toBe(1);
    expect(g?.hp).toBeUndefined();
  });
});

describe('combat — a strong defender beats every hostile fleet at the node', () => {
  it('both attackers die and the defender ends free (MSB-3: they fight AT ONCE, not in a queue)', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const st = baseState(
      [
        fleet('D', 'p2', 'P', [['aggressor', 2]]), // strong defender — beats both
        fleet('A1', 'p1', 'P', [['fighter', 1]]),
        fleet('A2', 'p1', 'P', [['fighter', 1]]),
      ],
      [planet('P', null)],
    );
    const s1 = okApply(kernel.applyAction(st, arrive('A1'), ctx(0))); // A1 vs D starts
    expect(s1.state.fleets.A1?.battleId).toBeTruthy();
    expect(s1.state.fleets.D?.battleId).toBeTruthy();
    // MSB-3 changed what happens next, and deliberately (owner's decision 2026-09-11):
    // A2 no longer idles waiting for a free enemy — the node is swept and every hostile
    // fleet standing on it is pulled into the fight. Standing by stopped being a move.
    expect(s1.state.fleets.A2?.battleId).toBe(s1.state.fleets.A1?.battleId);

    const battle = s1.state.battles[s1.state.fleets.A1!.battleId!]!;
    expect(battle.sides.find(s => s.ref.kind === 'fleet' && s.ref.fleetId === 'A2')?.stance).toBe('defense');
    const order = { ...arrive('A2'), type: 'battle.attack', payload: { battleId: battle.id, side: JSON.stringify(['fleet', 'A2']) } };
    const attacking = okApply(kernel.applyAction(s1.state, order, ctx(0)));
    const r = okAdvance(kernel.advanceTo(attacking.state, ctx(12 * HOUR)));
    expect(r.state.fleets.A1).toBeUndefined(); // both losers gone
    // A2 dies too. Before MSB-3 this proved the defender re-scanned the node after
    // winning; now it proves the CHAIN (§0.0 №5): A1's death closes the battle and the
    // survivors re-engage, so D has to finish A2 in a second fight.
    expect(r.state.fleets.A2).toBeUndefined();
    expect(r.state.fleets.D?.battleId).toBe(null); // D won both, now free
  });
});

it('holds a new course during battle and departs as soon as the opponent retreats', () => {
  const kernel = createKernel([...combatFamily, movementModule, arrivalModule]);
  const p = planet('P', null);
  const q = planet('Q', 'p2', 120, 0);
  p.links = ['Q'];
  q.links = ['P'];
  const st = baseState([
    fleet('A', 'p1', 'P', [['fighter', 2]]),
    fleet('D', 'p2', 'P', [['fighter', 2]]),
    fleet('D2', 'p2', 'P', [['fighter', 2]]),
  ], [p, q]);
  const engaged = okApply(kernel.applyAction(st, arrive('A'), ctx(0))).state;
  const order = move('D2', 'Q', 'p2');
  const held = okApply(kernel.applyAction(engaged, order, ctx(0))).state;
  expect(held.fleets.D2).toMatchObject({ location: 'P', movement: null, resume: { to: 'Q', ordered: true } });
  expect(held.fleets.D2?.battleId).toBe(engaged.fleets.A?.battleId);
  const edge = { from: 'P', to: 'Q', t: 0.4 };
  const replaced = okApply(kernel.applyAction(held, { ...order, payload: { fleetId: 'D2', toEdge: edge, attackApproach: true } }, ctx(0))).state;
  expect(kernel.applyAction(replaced, move('D2', 'missing', 'p2'), ctx(0)).ok).toBe(false);
  const leaving = okApply(kernel.applyAction(replaced, retreat('A'), ctx(0))).state;
  expect(leaving.fleets.D2?.movement?.attackApproach).toBe(true);
  const parked = okAdvance(kernel.advanceTo(leaving, ctx(leaving.fleets.D2!.movement!.arrivesAt))).state;
  expect(parked.fleets.D2?.edge).toEqual(edge);
  const cancelled = okApply(kernel.applyAction(held, stop('D2', 'p2'), ctx(0))).state;
  expect(cancelled.fleets.D2?.resume).toBeUndefined();
  const waiting = okApply(kernel.applyAction(cancelled, order, ctx(0))).state;
  const free = okApply(kernel.applyAction(waiting, retreat('A'), ctx(0))).state;
  expect(free.fleets.D?.movement).toBeNull();
  expect(free.fleets.D2?.movement?.to).toBe('Q');
  expect(free.fleets.D2?.resume).toBeUndefined();
  const arrival = free.fleets.D2!.movement!.arrivesAt;
  expect(okAdvance(kernel.advanceTo(free, ctx(arrival))).state.fleets.D2?.location).toBe('Q');
});

describe('fleet retreat', () => {
  const kernel = createKernel([...combatFamily, arrivalModule]);
  // A (p1) arrives onto D (p2) at P → an orbital battle. Returns the state + battle id.
  function engaged(aUnits: Array<[string, number]>) {
    const st = baseState(
      [fleet('A', 'p1', 'P', aUnits), fleet('D', 'p2', 'P', [['fighter', 3]])],
      [planet('P', null)],
    );
    const started = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    return { state: started.state, battleId: started.state.fleets.A?.battleId ?? undefined };
  }

  it('disengages: leaves the battle, dissolves it, frees the opponent', () => {
    const { state, battleId } = engaged([['fighter', 2]]);
    expect(battleId).toBeTruthy();
    const r = okApply(kernel.applyAction(state, retreat('A'), ctx(0)));
    expect(r.state.fleets.A?.battleId).toBe(null); // disengaged, still present
    expect(r.state.battles[battleId!]).toBeUndefined(); // battle gone
    expect(r.state.fleets.D?.battleId).toBe(null); // opponent freed to pursue
    expect(r.events.map((e) => e.type)).toContain('fleet.retreated');
  });

  it('costs 40% of the CURRENT hull and shield (full-health fleet)', () => {
    const { state } = engaged([['aegis', 2]]); // 2×(hull 50 + shield 15) → pools 100 hull, 30 shield
    const r = okApply(kernel.applyAction(state, retreat('A'), ctx(0)));
    const a = stackOf(r.state.fleets.A, 'aegis');
    expect(a?.count).toBe(2);
    expect(a?.hp).toBeCloseTo(60); // 0.6 × 100
    expect(a?.shieldHp).toBeCloseTo(18); // 0.6 × 30
  });

  it('a battered fleet loses 40% of what it has LEFT, not of the maximum', () => {
    const { state } = engaged([['aegis', 2]]);
    const pre = stackOf(state.fleets.A, 'aegis');
    if (pre) {
      pre.hp = 50; // half the 100 pool — one hull's worth left across 2 ships
      pre.shieldHp = 30; // shields still full
    }
    const r = okApply(kernel.applyAction(state, retreat('A'), ctx(0)));
    const a = stackOf(r.state.fleets.A, 'aegis');
    expect(a?.count).toBe(1); // 0.6×50 = 30 fills only one 50-hp hull
    expect(a?.hp).toBeCloseTo(30);
    expect(a?.shieldHp).toBeCloseTo(15); // 0.6×30 = 18, capped by the one survivor's 15
  });

  it('opens a temporary speed-boost window on the fleeing fleet', () => {
    const { state } = engaged([['fighter', 2]]);
    const r = okApply(kernel.applyAction(state, retreat('A'), ctx(0)));
    expect(r.state.fleets.A?.retreatHasteUntil).toBeGreaterThan(0);
  });

  it.each([1, 24])('haste ends after three game hours even midway along a lane at ×%i', scale => {
    const { state } = engaged([['fighter', 1]]);
    state.planets.Q = planet('Q', 'p1', 240, 0);
    state.planets.P!.links = ['Q'];
    state.planets.Q.links = ['P'];
    const k = createKernel([...combatFamily, movementModule]);
    const go = { ...retreat('A'), payload: { fleetId: 'A', to: 'Q' } };
    const flight = okApply(k.applyAction(state, go, ctx(0, scale))).state;
    const until = 3 * HOUR / scale;
    expect(flight.fleets.A!.retreatHasteUntil).toBe(until);
    const boostedEta = flight.fleets.A!.movement!.arrivesAt;
    expect(boostedEta).toBeGreaterThan(until);
    const normal = okAdvance(k.advanceTo(flight, ctx(until, scale))).state;
    const leg = normal.fleets.A!.movement!;
    expect(leg.startT).toBeCloseTo(until / boostedEta);
    expect(leg.arrivesAt).toBeCloseTo(until + (boostedEta - until) * 1.5);
    expect(okAdvance(k.advanceTo(normal, ctx(boostedEta, scale))).state.fleets.A!.movement).toBeTruthy();
    expect(okAdvance(k.advanceTo(normal, ctx(leg.arrivesAt, scale))).state.fleets.A!.location).toBe('Q');
  });

  it('the boost actually speeds the next move (via the fleet.speed hook)', () => {
    const kernelM = createKernel([...combatFamily, movementModule]);
    const scene = (haste: boolean) => {
      const P = planet('P', 'p1', 0, 0);
      const Q = planet('Q', 'p1', 240, 0);
      P.links = ['Q'];
      Q.links = ['P'];
      const f = fleet('F', 'p1', 'P', [['fighter', 1]]);
      if (haste) f.retreatHasteUntil = 999 * HOUR;
      return baseState([f], [P, Q]);
    };
    const hasted = okApply(kernelM.applyAction(scene(true), move('F', 'Q'), ctx(0)));
    const normal = okApply(kernelM.applyAction(scene(false), move('F', 'Q'), ctx(0)));
    const tH = hasted.state.fleets.F?.movement?.arrivesAt ?? 0;
    const tN = normal.state.fleets.F?.movement?.arrivesAt ?? 0;
    expect(tH).toBeGreaterThan(0);
    expect(tN / tH).toBeCloseTo(1.5); // ×1.5 speed → travel time ÷1.5
  });

  it('the toll alone never kills: a crippled fleet escapes with 60% of its remains', () => {
    const { state } = engaged([['fighter', 1]]);
    const a = stackOf(state.fleets.A, 'fighter');
    if (a) a.hp = 6; // badly mauled (max 20) — under the old MAX-based toll this died
    const r = okApply(kernel.applyAction(state, retreat('A'), ctx(0)));
    const out = stackOf(r.state.fleets.A, 'fighter');
    expect(out?.count).toBe(1); // still flying — with its carried troops aboard
    expect(out?.hp).toBeCloseTo(3.6); // 0.6 × 6
    expect(r.state.fleets.A?.battleId).toBe(null);
    expect(r.events.map((e) => e.type)).not.toContain('fleet.destroyed');
  });

  it('fail-secure: rejects a fleet not in a battle, a foreign fleet, and bad input', () => {
    const { state } = engaged([['fighter', 2]]);
    const withIdle = {
      ...state,
      fleets: { ...state.fleets, IDLE: fleet('IDLE', 'p1', 'P', [['fighter', 1]]) },
    };
    expect(rej(kernel.applyAction(withIdle, retreat('IDLE'), ctx(0)))).toBe('E_NOT_IN_BATTLE');
    expect(rej(kernel.applyAction(state, retreat('A', 'p2'), ctx(0)))).toBe('E_NO_FLEET'); // A is p1's — not-yours == not-found
    expect(rej(kernel.applyAction(state, retreat('NOPE'), ctx(0)))).toBe('E_NO_FLEET');
    expect(rej(kernel.applyAction(state, { ...retreat('A'), payload: {} }, ctx(0)))).toBe(
      'E_BAD_PAYLOAD',
    );
  });

  it('rejects retreat by the landing force (only the orbital ship can pull out)', () => {
    const f = fleet('F', 'p1', 'P', [['fighter', 1]]);
    f.battleId = 'b1';
    const st = {
      ...baseState([f], [planet('P', 'p2')]),
      battles: {
        b1: {
          id: 'b1',
          location: 'P',
          phase: 'ground' as const,
          sides: [
            { ref: { kind: 'landing' as const, fleetId: 'F' }, owner: 'p1', role: 'attacker' as const },
            { ref: { kind: 'garrison' as const, planetId: 'P' }, owner: 'p2', role: 'defender' as const },
          ],
          round: 0,
        },
      },
    };
    expect(rej(kernel.applyAction(st, retreat('F'), ctx(0)))).toBe('E_CANNOT_RETREAT');
  });
});

// Регрессии батча баг-охоты 2026-07-10 (пять MAJOR боёвки).
describe('combat — bug-hunt batch: assault guards, stalemate, ground chain-engage, pinned bombarder', () => {
  const kernel = createKernel([...combatFamily, arrivalModule]);

  it('a second assault JOINS the live ground battle — still ONE battle per garrison (MSB-4)', () => {
    const a1 = fleet('A1', 'p1', 'P', [['fighter', 1]], [['marine', 2]]);
    const a2 = fleet('A2', 'p1', 'P', [['fighter', 1]], [['marine', 2]]);
    a1.orbit = 'near';
    a2.orbit = 'near';
    const st = baseState([a1, a2], [planet('P', 'p2', 0, 0, [['militia', 5]])]);
    const first = okApply(kernel.applyAction(st, assault('A1'), ctx(0)));
    const landed = okAdvance(kernel.advanceTo(first.state, ctx(LANDED)));
    expect(Object.keys(landed.state.battles)).toHaveLength(1);
    // The refusal was never against a JOINT assault — it was against TWO battles sharing
    // one garrison defender ref (double return fire, stale second capture, garrison
    // overwrite). MSB-4 keeps exactly that guard: the second landing joins the SAME
    // battle, so the garrison still answers once per round. The shore is kept per OWNER
    // («свой плацдарм у каждого»): a second fleet of the same player lands on that shore.
    const second = okApply(kernel.applyAction(landed.state, assault('A2'), ctx(LANDED)));
    const joined = okAdvance(kernel.advanceTo(second.state, ctx(2 * LANDED)));
    expect(Object.keys(joined.state.battles)).toHaveLength(1);
    const ground = Object.values(joined.state.battles)[0]!;
    expect(ground.sides.filter((x) => x.ref.kind === 'garrison')).toHaveLength(1);
    expect(ground.sides.filter((x) => x.ref.kind === 'beachhead')).toHaveLength(1);
    const shore = joined.state.planets.P?.beachheads?.find((b) => b.owner === 'p1');
    expect(shore?.units.reduce((n, x) => n + x.count, 0)).toBe(4); // militia защитой 0 не бьёт
  });

  // Плейтест 2026-09-24: Рой «бесконечно высаживал десант» — драйвер авто-штурма каждый
  // кадр отдавал флоту новый штурм, и ядро вписывало в бой ЕЩЁ ОДНУ копию того же десанта.
  // С высадкой по таймеру копий не бывает по построению: пока высадка идёт, флот занят, а
  // после неё десанта в трюме нет — повторный приказ отбит, на берегу ровно свои войска.
  it('a landing fleet is busy until its troops are down: a repeated assault is refused, no copies', () => {
    const a1 = fleet('A1', 'p1', 'P', [['fighter', 1]], [['marine', 2]]);
    a1.orbit = 'near';
    const st = baseState([a1], [planet('P', 'p2', 0, 0, [['militia', 5]])]);
    const first = okApply(kernel.applyAction(st, assault('A1'), ctx(0)));
    expect(rej(kernel.applyAction(first.state, assault('A1'), ctx(0)))).toBe('E_FLEET_BUSY');
    const landed = okAdvance(kernel.advanceTo(first.state, ctx(LANDED)));
    expect(rej(kernel.applyAction(landed.state, assault('A1'), ctx(LANDED)))).toBe('E_NO_TROOPS');
    const shore = landed.state.planets.P?.beachheads?.find((b) => b.owner === 'p1');
    expect(shore?.units.map((x) => [x.unit, x.count])).toEqual([['marine', 2]]); // ровно свои, без копий
  });

  it('the joining fleet is released when the ground battle ends', () => {
    const a1 = fleet('A1', 'p1', 'P', [['fighter', 1]], [['marine', 3]]);
    const a2 = fleet('A2', 'p1', 'P', [['fighter', 1]], [['marine', 3]]);
    a1.orbit = 'near';
    a2.orbit = 'near';
    const st = baseState([a1, a2], [planet('P', 'p2', 0, 0, [['militia', 1]])]);
    const first = okApply(kernel.applyAction(st, assault('A1'), ctx(0)));
    const second = okApply(kernel.applyAction(first.state, assault('A2'), ctx(0)));
    const done = kernel.advanceTo(second.state, ctx(LANDED + 200 * 3_600_000));
    if (!done.ok) throw new Error(done.code);
    expect(Object.keys(done.state.battles)).toHaveLength(0);
    for (const id of ['A1', 'A2']) {
      const f = done.state.fleets[id];
      if (f) expect(f.battleId ?? null).toBeNull();
    }
  });

  it('no early landing while the orbital fight is undecided (GDD §7.4, two SEQUENTIAL phases)', () => {
    const f2 = fleet('F2', 'p1', 'P', [['fighter', 1]], [['marine', 2]]);
    f2.orbit = 'near';
    const st = baseState(
      [
        fleet('F1', 'p1', 'P', [['fighter', 3]]),
        fleet('E', 'p2', 'P', [['shield', 5]]), // sturdy: the orbital fight lasts
        f2,
      ],
      [planet('P', 'p2', 0, 0, [['militia', 1]])],
    );
    const engaged = okApply(kernel.applyAction(st, arrive('F1'), ctx(0)));
    expect(engaged.state.fleets.F1?.battleId).not.toBeNull(); // orbital battle live
    // The GUARD is unchanged — the landing is refused. The CODE changed with MSB-3, and
    // that is the honest new answer: the troopship is hostile to E and standing in the
    // contested orbit, so the node sweep pulls it into the fight too. It is refused for
    // being IN the battle, not for watching one. Consequence worth knowing: a transport
    // brought before the orbit is won now fights instead of waiting — win the orbit
    // first, then bring the troops.
    expect(engaged.state.fleets.F2?.battleId).toBe(engaged.state.fleets.F1?.battleId);
    expect(rej(kernel.applyAction(engaged.state, assault('F2'), ctx(0)))).toBe('E_FLEET_BUSY');
  });

  it('a zero-damage stalemate releases both fleets and does NOT restart the battle', () => {
    const st = baseState(
      [fleet('A', 'p1', 'P', [['shield', 1]]), fleet('B', 'p2', 'P', [['shield', 1]])],
      [planet('P', null)],
    );
    const engaged = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    expect(Object.keys(engaged.state.battles)).toHaveLength(1);
    // Past the MAX_COMBAT_ROUNDS valve: the battle resolves as a stalemate…
    const after = okAdvance(kernel.advanceTo(engaged.state, ctx(250 * HOUR)));
    expect(Object.keys(after.state.battles)).toHaveLength(0);
    // …and STAYS resolved: the old victor chain-engage restarted the identical
    // zero-damage battle immediately — an unbounded livelock.
    const later = okAdvance(kernel.advanceTo(after.state, ctx(300 * HOUR)));
    expect(Object.keys(later.state.battles)).toHaveLength(0);
    expect(later.state.fleets.A?.battleId).toBeNull();
    expect(later.state.fleets.B?.battleId).toBeNull();
  });

  // Решение владельца 2026-09-26: прилёт вражеского флота ПРЕРЫВАЕТ высадку — десант остаётся
  // на борту, а флоты сходятся на орбите. Срок высадки после этого проходит впустую.
  it('a hostile fleet arriving mid-landing interrupts it: the troops stay aboard, the fleets fight', () => {
    const a = fleet('A', 'p1', 'P', [['fighter', 1]], [['marine', 3]]);
    a.orbit = 'near';
    const st = baseState(
      [
        a,
        fleet('R', 'p2', 'Q', [['fighter', 1]]), // relief, still en route at assault time
      ],
      [planet('P', 'p2', 0, 0, [['militia', 1]])],
    );
    const started = okApply(kernel.applyAction(st, assault('A'), ctx(0)));
    const atHour = okAdvance(kernel.advanceTo(started.state, ctx(HOUR)));
    const mid = structuredClone(atHour.state);
    mid.fleets.R!.location = 'P';
    const relief = okApply(kernel.applyAction(mid, arrive('R', 'p2'), ctx(HOUR)));
    expect(types(relief.events)).toContain('assault.interrupted');
    expect(relief.state.fleets.A?.assaultLanding).toBeUndefined();
    expect(relief.state.fleets.A?.landing).toEqual([{ unit: 'marine', count: 3 }]);
    const orbital = Object.values(relief.state.battles).find((b) => b.phase === 'orbital');
    expect(orbital).toBeDefined();
    expect(relief.state.fleets.A?.battleId).toBe(orbital?.id);
    expect(relief.state.fleets.R?.battleId).toBe(orbital?.id);
    const later = okAdvance(kernel.advanceTo(relief.state, ctx(LANDED)));
    expect(later.state.planets.P?.beachheads).toBeUndefined();
    expect(later.state.planets.P?.owner).toBe('p2');
  });

  it('a bombarding fleet pinned in a melee stops shelling until released', () => {
    const bomber = fleet('B', 'p1', 'P', [['fighter', 3]]);
    bomber.orbit = 'near';
    bomber.bombarding = true;
    const st = baseState([bomber, fleet('D', 'p2', 'P', [['shield', 5]])], [planet('P', 'p2')]);
    // Control: alone, the bombardment accrues.
    const solo = okAdvance(
      kernel.advanceTo(baseState([{ ...bomber, units: stacks([['fighter', 3]]) }], [planet('P', 'p2')]), ctx(HOUR)),
    );
    expect(solo.events.some((e) => e.type === 'planet.bombarded')).toBe(true);
    // Pinned: the defender engages the bomber; while battleId is set it must NOT
    // shell (it is also invisible to AA — shelling from inside a melee made the
    // defender's relief fleet PROTECT the bombarder).
    const engaged = okApply(kernel.applyAction(st, arrive('D', 'p2'), ctx(0)));
    expect(engaged.state.fleets.B?.battleId).not.toBeNull();
    const r = okAdvance(kernel.advanceTo(engaged.state, ctx(HOUR)));
    expect(r.events.some((e) => e.type === 'planet.bombarded')).toBe(false);
  });
});

describe('planet.captured — СПОСОБ захвата различается (AI-BAL-10)', () => {
  const kernel = createKernel([...combatFamily, arrivalModule]);
  /** `via` последнего события захвата в результате. */
  const capturedVia = (events: { type: string; payload?: unknown }[]): string | undefined => {
    const e = events.filter((x) => x.type === 'planet.captured').at(-1);
    return (e?.payload as { via?: string } | undefined)?.via;
  };

  it('занятие НЕОБОРОНЯЕМОГО чужого мира с орбиты — `occupy`, а не «штурм»', () => {
    // Ровно этот способ стал массовым после AI-BAL-7, и пока он попадал в ту же корзину,
    // что и высадка, строка отчёта «захваты штурмом» читалась наоборот происходящему:
    // росла вчетверо при том, что наземных боёв становилось МЕНЬШЕ.
    const f = fleet('A', 'p1', 'P', [['fighter', 1]], [['marine', 2]]);
    f.orbit = 'near';
    const st = baseState([f], [{ ...planet('P', 'p2'), kind: 'asteroid' }]); // чужой мир, гарнизона нет
    const r = okApply(kernel.applyAction(st, assault('A'), ctx(0)));
    expect(capturedVia(r.events)).toBe('occupy');
    // Десант остаётся на борту — гарнизона он не оставляет, потому что боя не было.
    expect(r.state.planets.P?.garrison ?? []).toHaveLength(0);
    expect(r.state.fleets.A?.landing?.[0]?.count).toBe(2);
  });

  it('победа над ЖИВЫМ гарнизоном — `assault`, и десант становится гарнизоном', () => {
    const f = fleet('A', 'p1', 'P', [['fighter', 1]], [['marine', 5]]);
    f.orbit = 'near';
    const st = baseState([f], [planet('P', 'p2', 0, 0, [['militia', 1]])]);
    const started = okApply(kernel.applyAction(st, assault('A'), ctx(0)));
    const done = okAdvance(kernel.advanceTo(started.state, ctx(50 * HOUR)));
    expect(capturedVia(done.events)).toBe('assault');
    expect(done.state.planets.P?.garrison?.[0]?.unit).toBe('marine');
  });
});

/**
 * CMB-4 — обмен ударами на самой встрече.
 *
 * Находка владельца с живого плейтеста: «столкнул два флота, они не нанесли друг другу
 * урона». Первый раунд назначался тем же помощником, что и остальные, то есть через
 * игровой час после столкновения. Защиты у задержки не было — она вышла побочно, из
 * переиспользования, — а цена оказалась игровой: КОНТАКТ БЫЛ БЕСПЛАТНЫМ. Подошёл,
 * посмотрел и, успев уйти внутри часа, не получил и не нанёс ни выстрела.
 *
 * Пара берётся не любая: `aggressor` (атака 30) против `guardian` (защита 20) — только
 * у обороняющегося с НЕНУЛЕВОЙ защитой есть ответный огонь, а у `fighter` он нулевой,
 * и «обмен» на нём проверить нечем.
 */
describe('combat — первый раунд на встрече (CMB-4)', () => {
  const kernel = createKernel([...combatFamily, arrivalModule]);
  const AGGRESSOR_HP = 100;
  const GUARDIAN_HP = 100;

  /** Мир сразу после столкновения: время НЕ двигается ни на миллисекунду вперёд. */
  function onContact(): ReturnType<typeof okAdvance> {
    const st = baseState(
      [fleet('A', 'p1', 'P', [['aggressor', 1]]), fleet('D', 'p2', 'P', [['guardian', 1]])],
      [planet('P', null)],
    );
    const started = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    return okAdvance(kernel.advanceTo(started.state, ctx(0)));
  }

  it('ОБЕ стороны получают урон в миг встречи, а не через час', () => {
    const { state } = onContact();
    // Раунд одновременный: нападающий бьёт атакой, обороняющийся отвечает защитой.
    expect(stackOf(state.fleets.D, 'guardian')?.hp).toBeLessThan(GUARDIAN_HP);
    expect(stackOf(state.fleets.A, 'aggressor')?.hp).toBeLessThan(AGGRESSOR_HP);
  });

  it('это именно РАУНД, а не разовая царапина: счётчик и событие на месте', () => {
    const r = onContact();
    expect(types(r.events)).toContain('combat.round');
    expect(Object.values(r.state.battles)[0]?.round).toBe(1);
  });

  it('дальше каданс прежний — следующий раунд ровно через игровой час', () => {
    // Меняется ТОЛЬКО первый залп: ускорять бой целиком владелец не просил, а это был
    // бы уже другой баланс.
    expect(Object.values(onContact().state.battles)[0]?.nextRoundAt).toBe(HOUR);
  });
});


/**
 * CMB-5 — вражда началась, а флоты уже рядом.
 *
 * Бой заводило только ДВИЖЕНИЕ (прибытие, транзит, перехват) и штурм. Обратный случай —
 * «стоят мирно, объявили войну» — не заводил ничего: флоты могли простоять на одном узле
 * сколько угодно. В соло дыры не видно, там покадровый `checkFleetClashes` прототипа
 * выдаёт `fleet.engage` за игрока; на сервере такого цикла нет. Правило жило в КЛИЕНТЕ.
 */
describe('combat — вражда началась: стоящие рядом сходятся сразу (CMB-5)', () => {
  const seat = (id: string): Player => ({
    id,
    name: id,
    faction: 'x',
    status: 'active',
    resources: {},
  });
  const peaceful = (): GameState => {
    const s = baseState(
      [fleet('A', 'p1', 'X', [['fighter', 2]]), fleet('D', 'p2', 'X', [['fighter', 2]])],
      [planet('X', null)],
    );
    const st: GameState = { ...s, players: { p1: seat('p1'), p2: seat('p2') } };
    // Пара без записи в `diplomacy` считается воюющей (FFA), поэтому мир объявляем явно —
    // иначе флоты сцепились бы ещё до объявления и проверять было бы нечего.
    setStance(st, 'p1', 'p2', 'peace');
    return st;
  };
  const declare = (playerId: string, target: string, stance: string): Action => ({
    id: `s:${playerId}:d`,
    type: 'diplomacy.declare',
    playerId,
    payload: { target, stance },
    issuedAt: 0,
  });

  it('мирно стоящие рядом флоты не дерутся — пока мир', () => {
    const kernel = createKernel([...combatFamily, diplomacyModule]);
    const st = peaceful();
    const idle = okAdvance(kernel.advanceTo(st, ctx(2 * HOUR)));
    expect(Object.keys(idle.state.battles)).toEqual([]);
    expect(idle.state.fleets.A?.battleId).toBeUndefined();
  });

  it('объявление войны заводит бой НЕМЕДЛЕННО, не дожидаясь чьего-то хода', () => {
    const kernel = createKernel([...combatFamily, diplomacyModule]);
    const war = okApply(kernel.applyAction(peaceful(), declare('p1', 'p2', 'war'), ctx(0)));
    const ids = Object.keys(war.state.battles);
    expect(ids).toHaveLength(1);
    const battle = war.state.battles[ids[0]!];
    expect(battle?.nextRoundAt).toBe(0); // и первый залп — на самом объявлении (CMB-4)
    expect(war.state.fleets.A?.battleId).toBe(ids[0]);
    expect(war.state.fleets.D?.battleId).toBe(ids[0]);
    expect(war.events.map((e) => e.type)).toContain('battle.started');
  });

  it('смягчение стойки боёв не заводит — правило спрашивает состояние, а не событие', () => {
    const kernel = createKernel([...combatFamily, diplomacyModule]);
    const st = peaceful();
    // Встречное согласие на пакт: `diplomacy.changed` придёт, а враждебности нет.
    const a = okApply(kernel.applyAction(st, declare('p1', 'p2', 'pact'), ctx(0)));
    const b = okApply(kernel.applyAction(a.state, declare('p2', 'p1', 'pact'), ctx(0)));
    expect(b.events.map((e) => e.type)).toContain('diplomacy.changed');
    expect(Object.keys(b.state.battles)).toEqual([]);
  });
});


/**
 * CMB-7 — перемирие посреди боя.
 *
 * Вражда проверялась ровно ОДИН раз: при заведении боя. `combat.tick` дальше спрашивал
 * только «жива ли сторона», поэтому помирившиеся продолжали убивать друг друга до
 * чьей-нибудь смерти. С места игрока это не правило, а сломанная кнопка мира: обе
 * стороны согласились, а флоты стреляют.
 */
describe('combat — перемирие останавливает бой (CMB-7)', () => {
  const seat = (id: string): Player => ({
    id,
    name: id,
    faction: 'x',
    status: 'active',
    resources: {},
  });
  const atWar = (): GameState => {
    const s = baseState(
      [fleet('A', 'p1', 'X', [['fighter', 3]]), fleet('D', 'p2', 'X', [['fighter', 3]])],
      [planet('X', null)],
    );
    return { ...s, players: { p1: seat('p1'), p2: seat('p2') } };
  };
  const declare = (playerId: string, target: string, stance: string): Action => ({
    id: `s:${playerId}:d`,
    type: 'diplomacy.declare',
    playerId,
    payload: { target, stance },
    issuedAt: 0,
  });

  it('согласованный мир расцепляет бой НЕМЕДЛЕННО, без ещё одного залпа', () => {
    const kernel = createKernel([...combatFamily, arrivalModule, diplomacyModule]);
    // Пара без записи в `diplomacy` воюет (FFA): прибытие заводит бой сразу.
    const war = okApply(kernel.applyAction(atWar(), arrive('A'), ctx(0)));
    expect(Object.keys(war.state.battles)).toHaveLength(1);
    const hullBefore = stackOf(war.state.fleets.A, 'fighter')?.hp;

    // Мир — по взаимному согласию (D3): первый declare кладёт офер, встречный коммитит.
    const a = okApply(kernel.applyAction(war.state, declare('p1', 'p2', 'peace'), ctx(0)));
    expect(Object.keys(a.state.battles)).toHaveLength(1); // один офер боя не рвёт
    const b = okApply(kernel.applyAction(a.state, declare('p2', 'p1', 'peace'), ctx(0)));

    expect(Object.keys(b.state.battles)).toEqual([]);
    expect(b.state.fleets.A?.battleId).toBeFalsy();
    expect(b.state.fleets.D?.battleId).toBeFalsy();
    // Ни одного лишнего залпа: корпус не изменился с момента заключения мира.
    expect(stackOf(b.state.fleets.A, 'fighter')?.hp).toBe(hullBefore);
    const resolved = b.events.find((e) => e.type === 'battle.resolved');
    expect((resolved?.payload as { winner?: unknown; end?: unknown })?.winner).toBeNull();
    expect((resolved?.payload as { end?: unknown })?.end).toBe('ceasefire');
  });

  it('и раунд боя сам спрашивает вражду заново — правило, а не только реакция', () => {
    // Стойку меняем МИМО события (прямо в состоянии): так проверяется, что бой держится
    // на правиле в ТАКТЕ, а не на одной подписке.
    //
    // Стороны нарочно неравные и толстые: у `fighter` защита 0, поэтому ответного огня
    // нет, и 20 корпусов защитника двумя раундами не выбить. Иначе бой кончился бы
    // сам — исходом, а не перемирием, и тест проходил бы, ничего не проверяя (поймано
    // порчей: с отключённым `ceasefired` он всё равно зеленел).
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const big = baseState(
      [fleet('A', 'p1', 'X', [['fighter', 3]]), fleet('D', 'p2', 'X', [['fighter', 20]])],
      [planet('X', null)],
    );
    const st0: GameState = { ...big, players: { p1: seat('p1'), p2: seat('p2') } };
    const war = okApply(kernel.applyAction(st0, arrive('A'), ctx(0)));
    expect(Object.keys(war.state.battles)).toHaveLength(1);

    const st = { ...war.state };
    setStance(st, 'p1', 'p2', 'peace');
    const later = okAdvance(kernel.advanceTo(st, ctx(HOUR)));
    expect(Object.keys(later.state.battles)).toEqual([]);
    expect(later.state.fleets.A?.battleId).toBeFalsy();
    const resolved = later.events.find((e) => e.type === 'battle.resolved');
    expect((resolved?.payload as { end?: unknown })?.end).toBe('ceasefire');
  });

  it('бой с НИЧЕЙНЫМ гарнизоном перемирием не кончается: стойки у него нет', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const s = baseState(
      [fleet('A', 'p1', 'X', [['fighter', 3]], [['fighter', 2]])],
      [planet('X', null, 0, 0, [['fighter', 2]])],
    );
    const st: GameState = { ...s, players: { p1: seat('p1') } };
    // Прибытие само паркует флот в единственную орбиту — иначе штурм отобьётся
    // `E_WRONG_ORBIT`.
    const parked = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    const stormed = okApply(kernel.applyAction(parked.state, assault('A'), ctx(0)));
    const landed = okAdvance(kernel.advanceTo(stormed.state, ctx(LANDED)));
    expect(types(landed.events)).toContain('battle.started');
    const on = okAdvance(kernel.advanceTo(landed.state, ctx(LANDED + HOUR)));
    // Бой продолжается (или уже решён исходом) — но НЕ расцеплен перемирием.
    const resolved = [...landed.events, ...on.events].find((e) => e.type === 'battle.resolved');
    expect((resolved?.payload as { end?: unknown })?.end).not.toBe('ceasefire');
  });
});


/**
 * ASSAULT-1 — штурм, плейтест 2026-09-24: «штурмую планету и ничего не происходит. Бой
 * зависает. Так ещё и утаскивает туда флот. Рой прилетел и не вступил в бой с моим флотом».
 *
 * Две поломки. Первая: залп спрашивал стойку пары и ничейную сторону (`owner === null`)
 * отбрасывал целиком, так что десант и гарнизон ничейного мира не стреляли друг в друга —
 * бой стоял до предохранителя, а флот над миром был заперт. Вторая: флот, чей десант
 * дерётся на земле, держал `battleId` наземного боя, и прилетевший враг его не видел.
 */
describe('combat — штурм: ничейный гарнизон и бой на орбите во время штурма (ASSAULT-1)', () => {
  const kernel = createKernel([...combatFamily, arrivalModule]);
  const HOLD = 'p2';

  it('десант и НИЧЕЙНЫЙ гарнизон бьют друг друга с первого раунда', () => {
    const a = fleet('A', 'p1', 'X', [['fighter', 1]], [['marine', 1]]);
    a.orbit = 'near';
    // guardian: 100 hp, отвечает `defense` 20 — десантник (20 hp) падает в первом раунде.
    const st = baseState([a], [planet('X', null, 0, 0, [['guardian', 1]])]);
    const stormed = okApply(kernel.applyAction(st, assault('A'), ctx(0)));
    const r = okAdvance(kernel.advanceTo(stormed.state, ctx(LANDED + HOUR)));
    const round = r.events.find((e) => e.type === 'combat.round');
    const sides = (round?.payload as { sides: Array<{ owner: string | null; damage: number }> })
      .sides;
    expect(sides.find((x) => x.owner === 'p1')?.damage).toBeGreaterThan(0);
    expect(sides.find((x) => x.owner === null)?.damage).toBeGreaterThan(0);
    expect(types(r.events)).toContain('battle.resolved');
    expect(r.state.battles).toEqual({});
    expect(r.state.fleets.A?.battleId ?? null).toBeNull(); // флот свободен, не заперт
  });

  it('ничейный мир берётся штурмом, а не стоит до предохранителя', () => {
    const a = fleet('A', 'p1', 'X', [['fighter', 1]], [['marine', 2]]);
    a.orbit = 'near';
    const st = baseState([a], [planet('X', null, 0, 0, [['militia', 3]])]);
    const stormed = okApply(kernel.applyAction(st, assault('A'), ctx(0)));
    // militia: 10 hp, два десантника кладут по 20 за раунд — три раунда, не 240.
    const r = okAdvance(kernel.advanceTo(stormed.state, ctx(LANDED + 3 * HOUR)));
    expect(r.state.planets.X?.owner).toBe('p1');
    expect(r.state.battles).toEqual({});
  });

  /** Штурм до высадки включительно: десант p1 на земле плацдармом, бой с гарнизоном идёт,
   *  флот A над миром свободен; подмога R стоит у соседнего мира. */
  const ashore = (ships: Array<[string, number]>, relief: Array<[string, number]>, militia: number) => {
    const a = fleet('A', 'p1', 'P', ships, [['marine', 1]]);
    a.orbit = 'near';
    const st = baseState([a, fleet('R', HOLD, 'Q', relief)], [planet('P', HOLD, 0, 0, [['militia', militia]])]);
    const started = okApply(kernel.applyAction(st, assault('A'), ctx(0)));
    const landed = okAdvance(kernel.advanceTo(started.state, ctx(LANDED)));
    const groundId = Object.values(landed.state.battles).find((b) => b.phase === 'ground')!.id;
    const mid = structuredClone(landed.state);
    mid.fleets.R!.location = 'P';
    return { landed, groundId, arrived: okApply(kernel.applyAction(mid, arrive('R', HOLD), ctx(LANDED))) };
  };

  it('враг, прилетевший к миру посреди штурма, сразу бьётся с кораблями на орбите', () => {
    // militia 5 при защите 0: наземный бой идёт пять раундов, десант не теряет никого.
    const { landed, groundId, arrived } = ashore([['fighter', 1]], [['fighter', 1]], 5);
    expect(landed.state.fleets.A?.battleId ?? null).toBeNull(); // высадился — свободен
    const orbital = Object.values(arrived.state.battles).find((b) => b.phase === 'orbital');
    expect(orbital?.sides.map((x) => x.ref)).toEqual([
      { kind: 'fleet', fleetId: 'R' },
      { kind: 'fleet', fleetId: 'A' },
    ]);
    expect(arrived.state.fleets.A?.battleId).toBe(orbital?.id);
    // Внизу дерётся ПЛАЦДАРМ — десант уже не в трюме флота.
    const ground = arrived.state.battles[groundId];
    expect(ground?.sides.some((x) => x.ref.kind === 'beachhead' && x.ref.owner === 'p1')).toBe(true);
  });

  it('выигранный бой на орбите отпускает флот — плацдарм берёт мир без него', () => {
    // guardian отвечает 20 — истребитель подмоги (20 hp) падает в первом раунде.
    const { groundId, arrived } = ashore([['guardian', 1]], [['fighter', 1]], 5);
    const r = okAdvance(kernel.advanceTo(arrived.state, ctx(LANDED + HOUR)));
    expect(r.state.fleets.R).toBeUndefined();
    expect(Object.keys(r.state.battles)).toEqual([groundId]);
    expect(r.state.fleets.A?.battleId ?? null).toBeNull(); // не заперт наземным боем
    const done = okAdvance(kernel.advanceTo(r.state, ctx(LANDED + 6 * HOUR)));
    expect(done.state.planets.P?.owner).toBe('p1');
  });

  it('потеряв корабли на орбите, флот расформирован, а плацдарм дерётся дальше и берёт мир', () => {
    // aggressor бьёт 30 — единственный истребитель A (20 hp) гибнет в первом раунде.
    const { arrived } = ashore([['fighter', 1]], [['aggressor', 1]], 3);
    const r = okAdvance(kernel.advanceTo(arrived.state, ctx(LANDED)));
    expect(r.state.fleets.A).toBeUndefined(); // кораблей нет, десант уже на земле
    const done = okAdvance(kernel.advanceTo(r.state, ctx(LANDED + 4 * HOUR)));
    expect(done.state.planets.P?.owner).toBe('p1');
    expect(done.state.planets.P?.garrison.some((x) => x.unit === 'marine')).toBe(true);
  });

  it('штурм не запирает флот: высадка держит его на орбите, после неё он уходит, плацдарм дерётся', () => {
    // Решение владельца 2026-09-26: «штурм не запирает флот — только на таймер высадки».
    const k = createKernel([movementModule, ...combatFamily, arrivalModule]);
    const a = fleet('A', 'p1', 'P', [['fighter', 1]], [['marine', 1]]);
    a.orbit = 'near';
    const p = planet('P', HOLD, 0, 0, [['militia', 5]]);
    const q = planet('Q', 'p1', 10, 0);
    p.links = ['Q'];
    q.links = ['P'];
    const started = okApply(k.applyAction(baseState([a], [p, q]), assault('A'), ctx(0)));
    // Пока идёт высадка, повторный штурм отбит (курс её отменяет — тест ниже).
    expect(rej(k.applyAction(started.state, assault('A'), ctx(0)))).toBe('E_FLEET_BUSY');
    const landed = okAdvance(k.advanceTo(started.state, ctx(LANDED)));
    const groundId = Object.values(landed.state.battles).find((b) => b.phase === 'ground')!.id;
    const left = okApply(k.applyAction(landed.state, move('A', 'Q'), ctx(LANDED)));
    expect(left.state.fleets.A?.movement).not.toBeNull();
    expect(left.state.battles[groundId]).toBeDefined();
    expect(left.state.planets.P?.beachheads?.some((b) => b.owner === 'p1')).toBe(true);
  });

  // Заказ владельца 2026-11-01: «отмена высадки — так же, как с погрузкой». Вылет снимает
  // высадку сразу: десант не сходил и улетает в трюме, а срок по старому таймеру ничего не
  // делает. Отмена называет себя событием, иначе игрок узнал бы о ней по пустому берегу.
  it('вылет отменяет высадку: десант на борту, срок по старому таймеру ничего не делает', () => {
    const k = createKernel([movementModule, ...combatFamily, arrivalModule]);
    const a = fleet('A', 'p1', 'P', [['fighter', 1]], [['marine', 1]]);
    a.orbit = 'near';
    const p = planet('P', HOLD, 0, 0, [['militia', 5]]);
    const q = planet('Q', 'p1', 10, 0);
    p.links = ['Q'];
    q.links = ['P'];
    const started = okApply(k.applyAction(baseState([a], [p, q]), assault('A'), ctx(0)));
    expect(started.state.fleets.A?.assaultLanding?.planetId).toBe('P');
    const left = okApply(k.applyAction(started.state, move('A', 'Q'), ctx(0)));
    expect(left.state.fleets.A?.assaultLanding).toBeUndefined();
    expect(left.state.fleets.A?.movement).not.toBeNull();
    expect(left.state.fleets.A?.landing?.[0]?.count).toBe(1);
    const cancelled = left.events.find((e) => e.type === 'assault.cancelled');
    expect(cancelled?.payload).toEqual({ fleetId: 'A', planetId: 'P', owner: 'p1' });
    const later = okAdvance(k.advanceTo(left.state, ctx(LANDED)));
    expect(later.state.planets.P?.beachheads).toBeUndefined();
    expect(types(later.events)).not.toContain('assault.ashore');
  });

  it('курс, который не увёл флот (та же точка), высадку не трогает', () => {
    const k = createKernel([movementModule, ...combatFamily, arrivalModule]);
    const a = fleet('A', 'p1', 'P', [['fighter', 1]], [['marine', 1]]);
    a.orbit = 'near';
    const p = planet('P', HOLD, 0, 0, [['militia', 5]]);
    const started = okApply(k.applyAction(baseState([a], [p]), assault('A'), ctx(0)));
    expect(rej(k.applyAction(started.state, move('A', 'P'), ctx(0)))).toBe('E_SAME_LOCATION');
    expect(started.state.fleets.A?.assaultLanding?.planetId).toBe('P');
  });
});


/**
 * Высадка по таймеру (решение владельца 2026-09-26): «Штурм не запирает флот. Только на
 * таймер высадки. Высадка занимает чуть больше времени, чем погрузка». Флот держит орбиту
 * полтора часа, затем десант ступает на землю плацдармом, и флот свободен.
 */
describe('combat — высадка штурмом идёт по таймеру и кончается плацдармом', () => {
  const kernel = createKernel([...combatFamily, arrivalModule]);
  const storm = (garrison: Array<[string, number]>, owner = 'p2') => {
    const a = fleet('A', 'p1', 'P', [['fighter', 1]], [['marine', 2]]);
    a.orbit = 'near';
    return okApply(kernel.applyAction(baseState([a], [planet('P', owner, 0, 0, garrison)]), assault('A'), ctx(0)));
  };

  it('полтора часа — дольше погрузки: до срока десант на борту, в срок — на земле', () => {
    const started = storm([['militia', 5]]);
    expect(types(started.events)).toContain('assault.landing');
    const before = okAdvance(kernel.advanceTo(started.state, ctx(LANDED - 1)));
    expect(before.state.planets.P?.beachheads).toBeUndefined();
    expect(before.state.fleets.A?.landing?.[0]?.count).toBe(2);
    const at = okAdvance(kernel.advanceTo(before.state, ctx(LANDED)));
    expect(types(at.events)).toEqual(expect.arrayContaining(['assault.ashore', 'beachhead.landed', 'battle.started']));
    expect(at.state.planets.P?.beachheads?.[0]?.owner).toBe('p1');
    expect(at.state.fleets.A?.landing).toEqual([]);
    expect(at.state.fleets.A?.assaultLanding).toBeUndefined();
    expect(ASSAULT_LANDING_HOURS).toBeGreaterThan(1); // погрузка — час (`LOAD_HOURS`)
  });

  it('мир, ставший за срок не вражеским, десант не принимает — войска остаются на борту', () => {
    const started = storm([['militia', 5]]);
    const peace = structuredClone(started.state);
    peace.planets.P!.owner = 'p1'; // мир уже наш (взят кем-то из своих)
    const r = okAdvance(kernel.advanceTo(peace, ctx(LANDED)));
    expect(r.state.planets.P?.beachheads).toBeUndefined();
    expect(r.state.fleets.A?.landing?.[0]?.count).toBe(2);
    expect(r.state.fleets.A?.assaultLanding).toBeUndefined();
  });

  it('гарнизон пал, пока шла высадка, — десант берёт мир сразу, без боя', () => {
    const started = storm([['militia', 5]]);
    const emptied = structuredClone(started.state);
    emptied.planets.P!.garrison = []; // скажем, добит обстрелом
    const r = okAdvance(kernel.advanceTo(emptied, ctx(LANDED)));
    expect(r.state.planets.P?.owner).toBe('p1');
    expect(r.state.planets.P?.garrison).toEqual([{ unit: 'marine', count: 2 }]);
    expect(types(r.events)).not.toContain('battle.started');
  });
});

/**
 * Замечания Codex на #1392 (MSB-9): заявка высадки, перемирие на плацдарме и союзные берега.
 */
describe('combat — высадка: заявка, перемирие и берега союзников (замечания Codex на #1392)', () => {
  const seat = (id: string): Player => ({ id, name: id, faction: 'x', status: 'active', resources: {} });
  const declare = (playerId: string, target: string, stance: string): Action => ({
    id: `s:${playerId}:${stance}`,
    type: 'diplomacy.declare',
    playerId,
    payload: { target, stance },
    issuedAt: 0,
  });
  const marines = (list: UnitStack[] | undefined): number =>
    (list ?? []).filter((x) => x.unit === 'marine').reduce((n, x) => n + x.count, 0);

  it('влитое в трюм после начала высадки остаётся на борту: сходит только заявка', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const a = fleet('A', 'p1', 'P', [['fighter', 1]], [['marine', 2]]);
    a.orbit = 'near';
    const st = baseState([a], [planet('P', 'p2', 0, 0, [['militia', 5]])]);
    const started = okApply(kernel.applyAction(st, assault('A'), ctx(0)));
    // Под конец окна срыва к флоту подсадили основную силу (слияние флотов).
    const reinforced = structuredClone(started.state);
    reinforced.fleets.A!.landing = [{ unit: 'marine', count: 6, hp: 96, shieldHp: 12 }];
    const r = okAdvance(kernel.advanceTo(reinforced, ctx(LANDED)));
    const ashore = (r.state.planets.P?.beachheads ?? []).flatMap((b) => b.units);
    expect(marines(ashore)).toBe(2);
    expect(marines(r.state.fleets.A?.landing)).toBe(4);
    expect(ashore[0]).toMatchObject({ hp: 32, shieldHp: 4 });
    expect(r.state.fleets.A?.landing?.[0]).toMatchObject({ hp: 64, shieldHp: 8 });
  });

  it('перемирие на плацдарме закрывает бой и НЕ заводит его заново', () => {
    const kernel = createKernel([...combatFamily, arrivalModule, diplomacyModule]);
    const a = fleet('A', 'p1', 'P', [['fighter', 1]], [['marine', 1]]);
    a.orbit = 'near';
    const st = {
      ...baseState([a], [planet('P', 'p2', 0, 0, [['militia', 20]])]),
      players: { p1: seat('p1'), p2: seat('p2') },
    };
    const started = okApply(kernel.applyAction(st, assault('A'), ctx(0)));
    const landed = okAdvance(kernel.advanceTo(started.state, ctx(LANDED)));
    expect(Object.keys(landed.state.battles)).toHaveLength(1);
    const offer = okApply(kernel.applyAction(landed.state, declare('p1', 'p2', 'peace'), ctx(LANDED)));
    const peace = okApply(kernel.applyAction(offer.state, declare('p2', 'p1', 'peace'), ctx(LANDED)));
    expect(Object.keys(peace.state.battles)).toEqual([]);
    const resolvedAt = types(peace.events).indexOf('battle.resolved');
    expect(resolvedAt).toBeGreaterThanOrEqual(0);
    expect(types(peace.events).slice(resolvedAt)).not.toContain('battle.started');
    // Берег стоит на земле без боя и не оживает со временем.
    expect(peace.state.planets.P?.beachheads?.[0]?.owner).toBe('p1');
    const later = okAdvance(kernel.advanceTo(peace.state, ctx(LANDED + 3 * HOUR)));
    expect(Object.keys(later.state.battles)).toEqual([]);
    expect(later.state.planets.P?.owner).toBe('p2');
  });

  it('совместный штурм союзников: выжившие войска второго не исчезают при захвате', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const a = fleet('A', 'p1', 'P', [['fighter', 1]], [['marine', 2]]);
    const c = fleet('C', 'p3', 'P', [['fighter', 1]], [['marine', 2]]);
    a.orbit = 'near';
    c.orbit = 'near';
    const st = baseState([a, c], [planet('P', 'p2', 0, 0, [['militia', 1]])]);
    setStance(st, 'p1', 'p3', 'alliance');
    const one = okApply(kernel.applyAction(st, assault('A'), ctx(0)));
    const two = okApply(kernel.applyAction(one.state, assault('C', 'p3'), ctx(0)));
    const r = okAdvance(kernel.advanceTo(two.state, ctx(LANDED + HOUR)));
    const p = r.state.planets.P!;
    expect(p.owner).toBe('p1');
    // У носителей нет трюма — войска союзника остаются гарнизоном взятого вместе мира.
    expect(marines(p.garrison)).toBe(4);
    expect(p.beachheads).toBeUndefined();
  });
});

/**
 * CMB-6 — двое свели вничью, третий стоял рядом.
 *
 * Предохранитель `MAX_COMBAT_ROUNDS` намеренно не сцепляет пару заново: иначе те же двое
 * мгновенно начинали бы тот же нулевой бой. Но запрет был шире своей причины — он глушил
 * сцепку ВООБЩЕ, поэтому третий враждебный флот, который всё это время не мог вступить
 * (у всех был `battleId`), после развода так и оставался стоять.
 */
describe('combat — после ничьей третий получает свой бой (CMB-6)', () => {
  it('третий вступает СРАЗУ, а не дожидается, пока пара разойдётся (MSB-3)', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    // A и B инертны друг против друга (`shield`: атака 0, защита 0), C вооружён.
    const st = baseState(
      [
        fleet('A', 'p1', 'P', [['shield', 1]]),
        fleet('B', 'p2', 'P', [['shield', 1]]),
        fleet('C', 'p3', 'P', [['fighter', 2]]),
      ],
      [planet('P', null)],
    );
    const engaged = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    const ids = Object.keys(engaged.state.battles);
    expect(ids).toHaveLength(1);
    // Раньше здесь стояло «третий только смотрит»: он не мог вступить, потому что оба
    // врага заняты. Решение владельца 2026-09-11 это отменило — выжидание было
    // доминирующей стратегией (дождись, пока двое обескровят друг друга, и добей).
    expect(engaged.state.fleets.C?.battleId).toBe(ids[0]);
    expect(engaged.state.battles[ids[0]!]!.sides.map((x) => x.owner).sort()).toEqual([
      'p1',
      'p2',
      'p3',
    ]);
    // Стоящий C уже в бою и может сам открыть огонь по приказу.
    const order = { ...arrive('C', 'p3'), type: 'battle.attack', payload: { battleId: ids[0] } };
    const attacking = okApply(kernel.applyAction(engaged.state, order, ctx(0)));
    const after = okAdvance(kernel.advanceTo(attacking.state, ctx(250 * HOUR)));
    expect(after.state.fleets.C).toBeDefined();
    expect(after.state.fleets.A).toBeUndefined();
    expect(after.state.fleets.B).toBeUndefined();
  });

  it('но САМА пара вничью заново не сцепляется — предохранитель цел', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    const st = baseState(
      [fleet('A', 'p1', 'P', [['shield', 1]]), fleet('B', 'p2', 'P', [['shield', 1]])],
      [planet('P', null)],
    );
    const engaged = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    const after = okAdvance(kernel.advanceTo(engaged.state, ctx(250 * HOUR)));
    expect(Object.keys(after.state.battles)).toHaveLength(0);
    const later = okAdvance(kernel.advanceTo(after.state, ctx(300 * HOUR)));
    expect(Object.keys(later.state.battles)).toHaveLength(0);
  });

  it('решённый бой по-прежнему сцепляет ПОБЕДИТЕЛЯ, а не обоих', () => {
    const kernel = createKernel([...combatFamily, arrivalModule]);
    // A убивает B первым же залпом (5 истребителей × 10 = 50 = весь корпус `shield`),
    // C ждёт своей очереди.
    const st = baseState(
      [
        fleet('A', 'p1', 'P', [['fighter', 5]]),
        fleet('B', 'p2', 'P', [['shield', 1]]),
        // Третий нарочно ЖИВУЧИЙ (10 × 50 = 500 корпуса против 50 урона в раунд):
        // иначе тот же A добивает и его внутри окна, бой успевает кончиться, и тест
        // смотрел бы на пустое поле, ничего не проверяя. Ловилось дважды: сперва C
        // умирал за один залп, потом за три.
        fleet('C', 'p3', 'P', [['shield', 10]]),
      ],
      [planet('P', null)],
    );
    const engaged = okApply(kernel.applyAction(st, arrive('A'), ctx(0)));
    // MSB-3: C не «ждёт своей очереди» — он в бою с самого начала (решение владельца
    // 2026-09-11). Проверяемое здесь правило от этого не меняется: гибель B закрывает
    // бой (§0.0 №5 «цепочка»), и заново сцепляются ВЫЖИВШИЕ — A и C, а не мёртвый B.
    expect(engaged.state.fleets.C?.battleId).toBe(engaged.state.fleets.A?.battleId);
    const after = okAdvance(kernel.advanceTo(engaged.state, ctx(2 * HOUR)));
    expect(after.state.fleets.B).toBeUndefined(); // проигравший уничтожен
    expect(after.state.fleets.A?.battleId).toBeTruthy(); // победитель сцепился с C
    expect(after.state.fleets.C?.battleId).toBe(after.state.fleets.A?.battleId);
  });
});

describe('fleet retreat — точка отхода (RETR-1)', () => {
  // С модулем ДВИЖЕНИЯ: он и предоставляет возможность `fleet.course`.
  const kernel = createKernel([movementModule, ...combatFamily, arrivalModule]);

  function retreatTo(fleetId: string, to: string, playerId = 'p1'): Action {
    return {
      id: `s:${playerId}:7`,
      type: 'fleet.retreat',
      playerId,
      payload: { fleetId, to },
      issuedAt: 0,
    };
  }

  /** P (поле боя) соединён с H (дом p1); X висит в стороне без единой линии. */
  function engagedOnLane(): GameState {
    const p = planet('P', null, 0, 0);
    const home = planet('H', 'p1', 100, 0);
    const lone = planet('X', null, 500, 0);
    p.links = ['H'];
    home.links = ['P'];
    const st = baseState(
      [fleet('A', 'p1', 'P', [['fighter', 2]]), fleet('D', 'p2', 'P', [['fighter', 3]])],
      [p, home, lone],
    );
    return okApply(kernel.applyAction(st, arrive('A'), ctx(0))).state;
  }

  it('уводит флот курсом на названный узел, а не просто расцепляет бой', () => {
    const r = okApply(kernel.applyAction(engagedOnLane(), retreatTo('A', 'H'), ctx(0)));
    expect(r.state.fleets.A?.battleId).toBe(null);
    expect(r.state.fleets.A?.movement?.to).toBe('H'); // курс поставлен
    expect(r.state.fleets.A?.location).toBe(null); // уже не на поле боя
    expect(r.events.map((e) => e.type)).toContain('fleet.departed');
  });

  it('недостижимая точка отбивает ВЕСЬ приказ — флот остаётся в бою, а не стоит под огнём', () => {
    const before = engagedOnLane();
    const r = kernel.applyAction(before, retreatTo('A', 'X'), ctx(0));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('E_NO_ROUTE');
    // Черновик отброшен целиком: бой на месте, пошлина не взята.
    expect(before.fleets.A?.battleId).toBeTruthy();
  });

  it('без точки — прежнее поведение: расцепился и стоит', () => {
    const r = okApply(kernel.applyAction(engagedOnLane(), retreat('A'), ctx(0)));
    expect(r.state.fleets.A?.battleId).toBe(null);
    expect(r.state.fleets.A?.location).toBe('P');
    expect(r.state.fleets.A?.movement ?? null).toBe(null);
  });

  it('без модуля движения возможности нет — отступление всё равно расцепляет', () => {
    // Деградация к базовому поведению (инвариант №3): точка просто не сработает,
    // и это НЕ падение и не отказ.
    const bare = createKernel([...combatFamily, arrivalModule]);
    const p = planet('P', null, 0, 0);
    const home = planet('H', 'p1', 100, 0);
    p.links = ['H'];
    home.links = ['P'];
    const st = baseState(
      [fleet('A', 'p1', 'P', [['fighter', 2]]), fleet('D', 'p2', 'P', [['fighter', 3]])],
      [p, home],
    );
    const started = okApply(bare.applyAction(st, arrive('A'), ctx(0))).state;
    const r = okApply(bare.applyAction(started, retreatTo('A', 'H'), ctx(0)));
    expect(r.state.fleets.A?.battleId).toBe(null);
    expect(r.state.fleets.A?.location).toBe('P');
  });
});
