import { expect, it } from 'vitest';
import type { IntelGrant, Spy } from '../../packages/shared-core/src/index';
import { spyFlashOf } from '../../decisions/spyMarks';
import { carrierSpies, spyDuty, spySignal, spyLayer } from './spyDisplay';

const recon: Spy = { id: 1, gen: 0, location: 'N', state: 'work', op: 'recon', posted: true, mission: 18 };
const grant: IntelGrant = { kind: 'planet', target: 'N', mission: 18, layer: 3, until: Number.MAX_SAFE_INTEGER };

it('shows only the live layer of the exact order at the same world', () => {
  expect(spyLayer(recon, [grant], 20)).toBe(3);
  expect(spyLayer(recon, [{ ...grant, layer: undefined }], 20)).toBe(1);
  expect(
    spyLayer(
      recon,
      [
        { ...grant, until: 20 },
        { ...grant, mission: 9 },
        { ...grant, target: 'Z' },
      ],
      20,
    ),
  ).toBe(0);
  expect(spyLayer({ ...recon, posted: undefined }, [grant], 20)).toBe(0);
  expect(spyLayer({ ...recon, fleetId: 'f' }, [grant], 20)).toBe(0);
  expect(spyLayer({ ...recon, mission: undefined }, [{ ...grant, mission: undefined }], 20)).toBe(0);
});

it('groups agents aboard by the carrier, without marking trips or missing agents', () => {
  const agent = { ...recon, fleetId: 'f' };
  expect([
    ...carrierSpies([
      { ...agent, id: 3, state: 'wait' },
      agent,
      { ...agent, id: 2, state: 'travel' },
      { ...agent, id: 4, state: 'hidden' },
      { ...agent, id: 5, state: 'return' },
      { ...recon, id: 6 },
    ]),
  ]).toEqual([['f', [1, 3]]]);
  expect(spyDuty(agent)).toBe('recon');
  expect(spyDuty({ ...agent, state: 'wait' })).toBe('wait');
  expect(spyDuty({ ...recon, op: 'counter' })).toBe('counter');
});

it.each([
  ['intel.stolen', 'recon', 'scan'],
  ['intel.deepened', undefined, 'scan'],
  ['espionage.posted', 'counter', 'guard'],
  ['espionage.counter.caught', undefined, 'guard'],
  ['espionage.detected', undefined, 'alarm'],
  ['espionage.arrived', 'relocate', 'arrive'],
  ['espionage.succeeded', 'research', 'transfer'],
  ['espionage.succeeded', 'theft', 'transfer'],
  ['espionage.succeeded', 'sabotage', 'strike'],
  ['espionage.succeeded', 'delay', 'strike'],
  ['espionage.succeeded', 'disrupt', 'strike'],
  ['espionage.failed', 'theft', 'fail'],
  ['intel.lost', 'recon', 'fail'],
] as const)('shows %s (%s) only to its recipient', (type, kind, expected) => {
  const p = { planetId: 'N', owner: 'a', kind };
  const flash = spyFlashOf(type, p, 'a');
  expect(flash).not.toBeNull();
  expect(spySignal(type, p, flash!)).toBe(expected);
  expect(spyFlashOf(type, p, 'b')).toBeNull();
  expect(spyFlashOf(type, { ...p, planetId: null }, 'a')).toBeNull();
});

it('distinguishes a detected operation from a confirmed death and from a public exposure', () => {
  expect(spySignal('espionage.detected', {}, 'fail')).toBe('alarm');
  expect(spyFlashOf('espionage.exposed', { owner: 'me', planetId: 'X' }, 'me')).toBeNull();
});
