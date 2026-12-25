import { describe, expect, it } from 'vitest';
import type { Fleet, GameState } from '../../packages/shared-core/src/index';
import { fleetHoldFree } from '../../packages/shared-core/src/index';
import { t } from '../../localization/runtime';
import { fleetCargo } from './fleetCargo';
import { effectText, gaugeFor } from './fleetGauge';
import { fleetHoldsHtml } from './fleetHoldView';
import { data } from './gameData';
import { fleetSummary } from './fleetSummary';

function scenario() {
  const f = {
    id: 'group',
    owner: 'p',
    location: 'home',
    movement: null,
    battleId: null,
    units: [{ unit: 'cruiser', count: 13, modules: ['shield_booster'], hp: 751, shieldHp: 68 }],
    landing: [{ unit: 'tank', count: 10 }],
    hangar: [
      { id: 'm', units: [{ unit: 'cruise_missile', count: 10 }] },
      { id: 'a', units: [{ unit: 'heavy_striker', count: 8 }] },
    ],
  } as Fleet;
  const s = {
    time: 100,
    players: { p: {} },
    forcedMarch: { group: true },
    fleets: { group: f },
    strikes: [
      {
        base: { kind: 'fleet', id: f.id },
        id: 'away',
        units: [{ unit: 'heavy_striker', count: 2 }],
      },
    ],
  } as unknown as GameState;
  return { s, f };
}

describe('fleet readout', () => {
  it('uses the same pools as the card, including embarked troops, with two march effects and the formation penalty', () => {
    const { s, f } = scenario();
    const m = gaugeFor(s, f, 'p', data, true);
    const summary = fleetSummary(f, data, s.time);
    expect(m.hull).toEqual(summary.hull);
    expect(m.shield).toEqual(summary.shield);
    expect(m.effects.map((e) => e.kind)).toEqual(['march', 'wear', 'formation']);
    expect(m.effects.map(effectText).join(' ')).toContain('−23%');
    expect(gaugeFor(s, f, 'other', data, true)).toMatchObject({ cargo: null, effects: [] });
    expect(gaugeFor(s, f, 'p', data, false)).toMatchObject({ cargo: null, effects: [] });
    expect(fleetHoldsHtml(s, f, data, 'other')).toBe('');
  });

  it('shows only cargo aboard to the marker and hides pending orders in both game modes', () => {
    const { s, f } = scenario();
    Object.assign(f, { loading: [{ unit: 'tank', count: 2, startAt: 100, doneAt: 140 }] });
    f.units[0]!.marks = [{ owner: 'hunter', hero: 'atlas', start: 0, end: 1, until: 200 }];
    expect(gaugeFor(s, f, 'hunter', data, true)).toMatchObject({
      effects: [], cargo: { used: 46, capacity: 65, reserved: 0, aloft: 0 },
    });
    expect(fleetHoldsHtml(s, f, data, 'other')).toBe('');
    const solo = fleetHoldsHtml(s, f, data, 'hunter');
    expect(solo).toContain('46 / 65');
    expect(solo).not.toContain(t('cargo.table.flying'));
    expect(solo).not.toContain(t('cargo.table.reserved'));
    delete f.units[0]!.marks;
    f.markedUntil = 200;
    expect(fleetHoldsHtml(s, f, data, 'hunter')).toBe(solo);
    s.time = 200;
    expect(fleetHoldsHtml(s, f, data, 'hunter')).toBe('');
    expect(gaugeFor(s, f, 'hunter', data, true).cargo).toBeNull();
  });

  it('counts units separately from places, leaves space for returning aircraft and pending boarding', () => {
    const { s, f } = scenario();
    Object.assign(f, {
      loading: [{ unit: 'tank', count: 2, startAt: 100, doneAt: 140 }],
      aircraftLoading: [{ volume: 3, startAt: 100, doneAt: 120 }],
      unloading: [{ unit: 'tank', count: 1, startAt: 100, doneAt: 140 }],
    });
    const m = fleetCargo(s, f, data)!;
    expect(m.rows.map((r) => [r.kind, r.count, r.places])).toEqual([
      ['missiles', 10, 10],
      ['aircraft', 8, 16],
      ['ground', 10, 20],
    ]);
    expect(m).toMatchObject({ capacity: 65, used: 46, aloft: 4, reserved: 7, free: 8, over: 0 });
    expect(m.free).toBe(fleetHoldFree(s, f, data));
    const html = fleetHoldsHtml(s, f, data, 'p');
    expect(html).toContain(t('cargo.table.aircraft'));
    expect(html).toContain('46 / 65');
    expect(html).toContain('25%');
    expect(html).toContain(t('cargo.table.flying'));
    expect(html).toContain(t('cargo.table.reserved'));
    expect(html).not.toContain('NaN');
  });

  it('recomputes free space when ships are destroyed, with no negative or overflowing bars', () => {
    const { s, f } = scenario();
    s.strikes = [];
    expect(fleetCargo(s, f, data)?.free).toBe(19);
    f.units[0]!.count = 11;
    expect(fleetCargo(s, f, data)).toMatchObject({ capacity: 55, free: 9 });
    f.units[0]!.count = 1;
    expect(fleetCargo(s, f, data)).toMatchObject({ free: 0, over: 41 });
    expect(fleetHoldsHtml(s, f, data, 'p')).toContain(t('cargo.meter.over', { n: 41 }));
  });
});
