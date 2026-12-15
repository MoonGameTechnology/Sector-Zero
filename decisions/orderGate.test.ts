import { describe, expect, it } from 'vitest';
import {
  READY,
  aloftSquadronGates,
  isBlocked,
  loadGate,
  parkedSquadronGates,
  readyFirst,
  unloadGate,
  type ParkedFacts,
} from './orderGate';

const parked = (over: Partial<ParkedFacts> = {}): ParkedFacts => ({
  missiles: false,
  baseBattle: false,
  refuelLeft: null,
  patrolKind: true,
  cargo: false,
  relocateSpots: 1,
  machines: 3,
  mixedCargo: false,
  mergePartners: 1,
  mergeReady: 1,
  ...over,
});

describe('orderGate — три состояния кнопки', () => {
  it('готовая эскадра: всё, что у неё есть, готово; ракетного пуска у неё нет', () => {
    const g = parkedSquadronGates(parked());
    expect(g).toEqual({
      strike: READY,
      patrol: READY,
      relocate: READY,
      launch: null,
      split: READY,
      merge: READY,
    });
  });

  it('заправка: кнопки вылета видны и называют срок, а не пропадают', () => {
    const g = parkedSquadronGates(parked({ refuelLeft: '2ч 10м' }));
    for (const gate of [g.strike, g.patrol, g.relocate, g.merge])
      expect(gate).toEqual({ key: 'order.why.refuel', vars: { time: '2ч 10м' } });
    // Деление заправке не мешает: ядро режет состав и на стоянке.
    expect(g.split).toBe(READY);
  });

  it('бой базы объясняется раньше заправки', () => {
    const g = parkedSquadronGates(parked({ baseBattle: true, refuelLeft: '5м' }));
    expect(g.strike).toEqual({ key: 'order.why.base-battle' });
  });

  it('патруль с десантом на борту — блок с причиной; без радиуса патруля нет вовсе', () => {
    expect(parkedSquadronGates(parked({ cargo: true })).patrol).toEqual({ key: 'order.why.patrol-cargo' });
    expect(parkedSquadronGates(parked({ patrolKind: false })).patrol).toBeNull();
  });

  it('перелёт без другой базы виден с причиной', () => {
    expect(parkedSquadronGates(parked({ relocateSpots: 0 })).relocate).toEqual({ key: 'order.why.no-base' });
  });

  it('одиночку не делят (кнопки нет), смешанный десант — блок', () => {
    expect(parkedSquadronGates(parked({ machines: 1 })).split).toBeNull();
    expect(parkedSquadronGates(parked({ mixedCargo: true })).split).toEqual({ key: 'order.why.mixed-cargo' });
  });

  it('слияние: не с кем — кнопки нет; партнёры заправляются — блок', () => {
    expect(parkedSquadronGates(parked({ mergePartners: 0 })).merge).toBeNull();
    expect(parkedSquadronGates(parked({ mergeReady: 0 })).merge).toEqual({ key: 'order.why.partners-refuel' });
  });

  it('ракеты: только пуск, заправки нет, мешает лишь бой базы', () => {
    const g = parkedSquadronGates(parked({ missiles: true, refuelLeft: '1ч' }));
    expect([g.strike, g.patrol, g.relocate]).toEqual([null, null, null]);
    expect(g.launch).toBe(READY);
    expect(parkedSquadronGates(parked({ missiles: true, baseBattle: true })).launch).toEqual({
      key: 'order.why.base-battle',
    });
  });
});

describe('orderGate — «На борт» и «В порт»', () => {
  const load = { carriers: 1, carrierBattle: false, carrierMoving: false, need: 6, free: 6 };

  it('нет носителя у мира — кнопки нет', () => {
    expect(loadGate({ ...load, carriers: 0 })).toBeNull();
  });

  it('места ровно хватает — готово; не хватает — блок с числами', () => {
    expect(loadGate(load)).toBe(READY);
    expect(loadGate({ ...load, free: 4 })).toEqual({ key: 'order.why.no-room', vars: { need: 6, free: 4 } });
  });

  it('два носителя у мира, бой и путь — каждый со своей причиной', () => {
    expect(loadGate({ ...load, carriers: 2 })).toEqual({ key: 'order.why.many-carriers', vars: { n: 2 } });
    expect(loadGate({ ...load, carrierBattle: true })).toEqual({ key: 'order.why.carrier-battle' });
    expect(loadGate({ ...load, carrierMoving: true })).toEqual({ key: 'order.why.carrier-moving' });
  });

  it('выгрузка: у эскадры на носителе кнопка есть всегда', () => {
    const at = { battle: false, moving: false, atOwnWorld: true, port: true };
    expect(unloadGate(at)).toBe(READY);
    expect(unloadGate({ ...at, moving: true })).toEqual({ key: 'order.why.carrier-moving' });
    expect(unloadGate({ ...at, atOwnWorld: false })).toEqual({ key: 'order.why.not-own-world' });
    expect(unloadGate({ ...at, port: false })).toEqual({ key: 'order.why.no-port' });
  });
});

describe('orderGate — эскадра в воздухе', () => {
  const aloft = { returning: false, patrolKind: true, cargo: false, relocateSpots: 1, canSplit: true };

  it('повернувшая домой: удар и отзыв видны с причиной', () => {
    const g = aloftSquadronGates({ ...aloft, returning: true });
    expect(g.strike).toEqual({ key: 'order.why.returning' });
    expect(g.recall).toEqual({ key: 'order.why.returning' });
    expect(g.split).toBe(READY);
  });

  it('нечего делить — кнопки нет', () => {
    expect(aloftSquadronGates({ ...aloft, canSplit: false }).split).toBeNull();
  });
});

describe('readyFirst', () => {
  it('готовые раньше заблокированных, порядок внутри групп сохраняется', () => {
    const items = [READY, { key: 'a' }, READY, { key: 'b' }] as const;
    expect(readyFirst(items, isBlocked)).toEqual([READY, READY, { key: 'a' }, { key: 'b' }]);
  });
});
