import { describe, expect, it } from 'vitest';
import { actionPayloadSchemas, isValidActionPayload } from './payloadSchemas';

// SV-1.2 — the per-action-type payload schemas the gate enforces before the reducer.

const CLIENT_ACTION_TYPES = [
  'fleet.move',
  'fleet.stop',
  'fleet.deployRocketMine',
  'rocketMine.mode',
  'rocketMine.disarm',
  'fleet.orbit',
  'fleet.assault',
  'fleet.bombard',
  'fleet.retreat',
  'battle.attack',
  'battle.retreat',
  'fleet.layMines',
  'fleet.radarPulse',
  'fleet.moduleOrder',
  'army.prepare',
  'army.load',
  'army.unload',
  'hero.ability',
  'hero.flagship',
  'hero.mobilization.cancel',
  'hero.demobilize',
  'hero.spawn',
  'hero.equip',
  'hero.unequip',
  'hero.install',
  'hero.uninstall',
  'pve.boon',
  'station.deploy',
  'station.repair',
  'building.repair',
  'building.construct',
  'building.upgrade',
  'unit.build',
  'construction.cancel',
  'construction.resume',
  'technology.research',
  'technology.boost',
  'queue.finish',
  'technology.queue',
  'technology.dequeue',
  'technology.queue.move',
  'diplomacy.declare',
  'diplomacy.decline',
  'diplomacy.withdraw',
  'diplomacy.embargo',
  'diplomacy.treaty',
  'diplomacy.transfer',
  'diplomacy.mapshare',
  'coalition.create',
  'coalition.edit',
  'coalition.leave',
  'coalition.kick',
  'espionage.spy',
  'espionage.cancel',
  'espionage.defector.accept',
  'espionage.defector.refuse',
  'espionage.recall',
  'market.list',
  'market.cancel',
  'trader.buy',
  'trader.sell',
  'trader.swap',
  'extraction.start',
  'captive.load',
  'ally.order',
  'ally.cancel',
  'missile.launch',
  // REL-2 — the prototype-host intents (the netserver runs the prototype's kernel):
  'market.take',
  'fleet.launch',
  'fleet.merge',
  'fleet.split',
  'fleet.engage',
  'shuttle.engage',
  'shuttle.hold',
  'shuttle.load',
  'shuttle.merge',
  'shuttle.patrol',
  'shuttle.recall',
  'shuttle.redirect',
  'shuttle.relocate',
  'shuttle.split',
  'shuttle.strike',
  'shuttle.unload',
  'capital.designate',
  'rally.point',
  'steward.delegate',
  'steward.recall',
  'steward.holdpoint',
  'order.auto',
  'order.retreat',
  'order.chain',
  'fleet.forcemarch',
  'fleet.instantRepair',
];

describe('SV-1.2 · action payload schemas', () => {
  it('covers exactly the client-submittable action set', () => {
    expect(Object.keys(actionPayloadSchemas).sort()).toEqual([...CLIENT_ACTION_TYPES].sort());
  });

  it('accepts a valid payload for every client action type', () => {
    const valid: Array<[string, unknown]> = [
      ['fleet.move', { fleetId: 'f1', to: 'p1' }],
      ['fleet.move', { fleetId: 'f1', toEdge: { from: 'a', to: 'b', t: 0.5 } }],
      ['fleet.stop', { fleetId: 'f1' }],
      ['fleet.orbit', { fleetId: 'f1', orbit: 'near' }],
      ['fleet.assault', { fleetId: 'f1' }],
      ['fleet.bombard', { fleetId: 'f1', on: true }],
      ['battle.attack', { battleId: 'b1' }],
      ['battle.attack', { battleId: 'b1', side: '["fleet","f1"]' }],
      ['battle.retreat', { battleId: 'b1', to: 'p1' }],
      ['fleet.retreat', { fleetId: 'f1' }],
      ['fleet.retreat', { fleetId: 'f1', to: 'p1' }],
      ['order.retreat', { fleetId: 'f1', on: false }],
      ['order.retreat', { fleetId: 'f1', on: true, at: 0.3, to: 'p1' }],
      // CONV-9: книга двусторонняя, поэтому `side` обязателен; дробное количество
      // по-прежнему законно (ресурсы копятся непрерывно). `market.buy` и отмена по
      // `orderId` принадлежали односторонней версии и ушли вместе с ней.
      ['market.list', { side: 'sell', resource: 'metal', amount: 12.5, price: 3 }],
      ['market.cancel', { id: 'market:1' }],
      ['army.load', { fleetId: 'f1', unit: 'marine' }],
      ['army.unload', { fleetId: 'f1', unit: 'marine', count: 3 }],
      ['hero.ability', { heroId: 'hero:p1', abilityId: 'corridor', target: 'p2' }],
      ['hero.ability', { heroId: 'hero:p1', abilityId: 'recall' }], // untargeted cast
      ['hero.spawn', { heroId: 'hero:p1', at: 'home_a' }],
      ['hero.equip', { heroId: 'hero:p1', abilityId: 'corridor' }],
      ['hero.install', { heroId: 'hero:p1', moduleId: 'ion_engine' }],
      ['hero.unequip', { heroId: 'hero:p1', abilityId: 'corridor' }],
      ['pve.boon', { tech: 'boon_gunnery' }],
      ['station.deploy', { planetId: 'p1' }],
      ['building.construct', { planetId: 'p1', building: 'radar' }],
      ['building.upgrade', { planetId: 'p1', building: 'radar' }],
      ['unit.build', { planetId: 'p1', unit: 'cruiser', count: 2 }],
      ['unit.build', { planetId: 'p1', unit: 'cruiser' }], // count optional (defaults to 1)
      ['construction.cancel', { planetId: 'p1', seq: 3 }],
      ['construction.resume', { planetId: 'p1', id: 3 }],
      ['technology.research', { technology: 'railgun' }],
      ['technology.boost', { technology: 'railgun' }], // SES-3: premium research sink
      ['technology.queue', { technology: 'railgun' }], // RQ-1: research queue
      ['technology.dequeue', { technology: 'railgun' }],
      ['technology.queue.move', { technology: 'railgun', to: 0 }],
      ['diplomacy.declare', { target: 'p2', stance: 'war' }],
      ['diplomacy.declare', { target: 'p2', stance: 'alliance' }], // friendly declare = an offer
      ['diplomacy.mapshare', { target: 'p2', on: true }], // MAPSHARE-1: предложить/принять
      ['diplomacy.mapshare', { target: 'p2', on: false }], // расторгнуть / отозвать
      ['coalition.create', {}],
      ['espionage.spy', { planetId: 'home_b', op: 'recon' }],
      ['espionage.spy', { planetId: 'home_b', op: 'relocate', fleetId: 'f2', spyId: 65 }],
      ['espionage.cancel', { spyId: 1000 }],
      ['espionage.spy', { planetId: 'home_b', op: 'sabotage' }],
      ['espionage.spy', { planetId: 'home_b', op: 'research' }],
      ['espionage.spy', { planetId: 'home_a', op: 'counter' }], // SPY-11: your own world too
      ['espionage.recall', { planetId: 'home_a' }],
      ['espionage.spy', { planetId: 'home_b', op: 'relocate', spyId: 2 }], // SPY-23: a named spy moves
      ['espionage.cancel', { spyId: 1 }],
      ['espionage.defector.accept', { offerId: 1 }], // take a turned agent in
      ['espionage.defector.refuse', { offerId: 1 }],
      // REL-2 — prototype-host intents
      ['market.list', { side: 'buy', resource: 'metal', amount: 4, price: 2 }], // two-sided book
      ['market.take', { id: 'lot:1', amount: 2 }],
      ['market.take', { id: 'lot:1' }], // amount optional (fill the whole lot)
      ['market.cancel', { id: 'lot:1' }], // the prototype book cancels by `id`
      ['missile.launch', { planetId: 'A', squadronId: 'sq:p:1', targetFleetId: 'f1', count: 3 }],
      ['fleet.launch', { planetId: 'p1' }],
      ['fleet.merge', { from: 'f1', into: 'f2' }],
      ['fleet.split', { fleetId: 'f1', take: [{ unit: 'interceptor', count: 2 }] }],
      ['fleet.engage', { fleetId: 'f1', targetId: 'f2' }],
      ['capital.designate', { planetId: 'p1' }],
      ['rally.point', { planetId: 'p1', to: 'p2' }],
      ['rally.point', { planetId: 'p1', to: null }], // null снимает точку
      ['steward.delegate', { posture: 'defend', until: 123456 }],
      ['steward.recall', {}],
      ['steward.holdpoint', { planetId: 'p1', on: true }],
      ['order.auto', { fleetId: 'f1', on: true }],
      ['fleet.forcemarch', { fleetId: 'f1', on: true }],
      ['fleet.instantRepair', { fleetId: 'f1' }],
      ['order.chain', { fleetId: 'f1', steps: [] }], // [] = cancel the plan
      [
        'order.chain',
        {
          fleetId: 'f1',
          steps: [
            { kind: 'wait', hours: 2 },
            { kind: 'move', to: 'p1' },
            { kind: 'assault' },
            { kind: 'ability', abilityId: 'corridor', target: 'p1' },
            { kind: 'ability', abilityId: 'rally' }, // self/aura cast — no target
          ],
        },
      ],
      ['unit.build', { planetId: 'p1', unit: 'cruiser', modules: ['targeting_array'] }],
      // SHU-6.2: патруль — точка карты вместо цели; отзыв — по id вылета.
      ['shuttle.patrol', { planetId: 'p1', squadronId: 'sq:p1:1', at: { x: 100, y: -40.5 } }],
      ['shuttle.patrol', { fleetId: 'f1', squadronId: 'sq:p1:1', at: { x: 0, y: 0 } }],
      ['shuttle.recall', { strikeId: 'strike:p1:0:1' }],
      // SHU-6.6: «Держать патруль» — флагом при вылете, у вылета и снятие у эскадры дома.
      ['shuttle.patrol', { planetId: 'p1', squadronId: 'sq:p1:1', at: { x: 0, y: 0 }, hold: true }],
      ['shuttle.hold', { strikeId: 'strike:p1:0:1', on: true }],
      ['shuttle.hold', { planetId: 'p1', squadronId: 'sq:p1:1', on: false }],
      ['shuttle.hold', { fleetId: 'f1', squadronId: 'sq:p1:1', on: false }],
      ['shuttle.engage', { strikeId: 'strike:p1:0:1', radar: true }],
      // SHU-6.4: перелёт — с мира на корабль и с корабля на мир.
      ['shuttle.relocate', { planetId: 'p1', squadronId: 'sq:p1:1', toFleetId: 'f1' }],
      ['shuttle.relocate', { fleetId: 'f1', squadronId: 'sq:p1:1', toPlanetId: 'p2' }],
      // SHU-6.13: эскадра в воздухе — новая цель, новая точка, перелёт и делёж по id вылета.
      ['shuttle.redirect', { strikeId: 'strike:p1:0:1', targetFleetId: 'f2' }],
      ['shuttle.redirect', { strikeId: 'strike:p1:0:1', targetPlanetId: 'p2' }],
      ['shuttle.redirect', { strikeId: 'strike:p1:0:1', at: { x: 12, y: -3.5 } }],
      ['shuttle.relocate', { strikeId: 'strike:p1:0:1', toPlanetId: 'p2' }],
      ['shuttle.split', { strikeId: 'strike:p1:0:1', units: [{ unit: 'interceptor', count: 1 }] }],
      [
        'shuttle.split',
        { planetId: 'p1', squadronId: 'sq:p1:1', units: [{ unit: 'x', count: 2 }] },
      ],
    ];
    for (const [type, payload] of valid) {
      expect(isValidActionPayload(type, payload), `${type}: ${JSON.stringify(payload)}`).toBe(true);
    }
  });

  it('rejects malformed payloads', () => {
    const bad: Array<[string, unknown]> = [
      ['fleet.move', { fleetId: 'f1' }], // neither to nor toEdge
      ['fleet.move', { fleetId: 123, to: 'p1' }], // fleetId not a string
      ['fleet.move', { fleetId: 'f1', toEdge: { from: 'a', to: 'b' } }], // toEdge missing t
      ['fleet.orbit', { fleetId: 'f1', orbit: 'sideways' }], // not the single 'near' orbit
      ['fleet.orbit', { fleetId: 'f1', orbit: 'far' }], // the old far/near switch is gone
      ['fleet.orbit', { fleetId: 'f1' }], // missing orbit
      ['fleet.bombard', { fleetId: 'f1', on: 'yes' }], // on not a boolean
      ['battle.attack', {}],
      ['battle.attack', { battleId: 'b1', side: 2 }],
      ['battle.retreat', { battleId: 'b1' }],
      ['fleet.retreat', {}], // missing fleetId
      ['order.chain', { fleetId: 'f1' }], // missing steps
      ['order.chain', { fleetId: 'f1', steps: [{ kind: 'warp' }] }], // unknown step kind
      ['order.chain', { fleetId: 'f1', steps: [{ kind: 'wait', hours: 0 }] }], // no zero waits
      ['order.chain', { fleetId: 'f1', steps: [{ kind: 'strike', target: null, hours: 0 }] }], // no zero fire windows
      ['order.chain', { fleetId: 'f1', steps: [{ kind: 'move' }] }], // move without a target
      ['order.chain', { fleetId: 'f1', steps: [{ kind: 'ability' }] }], // ability without an id
      [
        'order.chain',
        { fleetId: 'f1', steps: Array.from({ length: 9 }, () => ({ kind: 'assault' })) },
      ], // over the 8-step cap
      ['chain.stamp', { fleetId: 'f1', steps: [] }], // driver-only stamp must stay off the wire
      ['market.list', { resource: 'metal', amount: 0, price: 3 }], // nothing to sell
      ['market.list', { resource: 'metal', amount: 5, price: -1 }], // negative price
      ['market.list', { resource: 'metal', amount: 5, price: 0 }], // SEC-A06-5: zero price = free transfer (wash-trade vector)
      ['market.list', { resource: 'metal', amount: Infinity, price: 3 }], // not finite
      ['market.buy', { orderId: 'market:1', amount: -2 }], // negative amount
      ['market.buy', { orderId: 'market:1' }], // missing amount
      ['unit.build', { planetId: 'p1', unit: 'c', count: 0 }], // count not positive
      ['unit.build', { planetId: 'p1', unit: 'c', count: 1.5 }], // count not an integer
      ['construction.cancel', { planetId: 'p1', seq: -1 }], // negative seq
      ['construction.cancel', { planetId: 'p1' }], // missing seq
      ['construction.resume', { planetId: 'p1', id: 1.5 }], // id not an integer
      ['army.load', { fleetId: 'f1' }], // missing unit
      ['technology.research', {}], // missing technology
      ['technology.boost', {}], // missing technology
      ['technology.queue', {}], // missing technology
      ['technology.dequeue', { technology: '' }], // empty id
      ['technology.queue.move', { technology: 'railgun' }], // missing target place
      ['technology.queue.move', { technology: 'railgun', to: -1 }], // negative place
      ['technology.queue.move', { technology: 'railgun', to: 1.5 }], // place not an integer
      ['technology.queue.move', { technology: 'railgun', to: 99 }], // beyond the queue cap
      ['station.deploy', { planetId: '' }], // empty id
      ['hero.ability', { heroId: 'hero:p1' }], // missing abilityId
      ['hero.ability', { heroId: 'hero:p1', abilityId: 'corridor', target: 7 }], // target not an id
      ['hero.spawn', { heroId: 'hero:p1' }], // missing spawn world
      ['hero.install', { heroId: 'hero:p1' }], // missing moduleId
      ['diplomacy.declare', { target: 'p2', stance: 'frenemy' }], // not a known stance
      ['diplomacy.declare', { target: 'p2' }], // missing stance
      ['diplomacy.declare', { stance: 'war' }], // missing target
      ['diplomacy.mapshare', { target: 'p2' }], // MAPSHARE-1: нет `on`
      ['diplomacy.mapshare', { target: 'p2', on: 'yes' }], // `on` не булев
      ['espionage.spy', { op: 'recon' }], // an operation needs a target world
      ['espionage.spy', { planetId: 'home_b', op: 'pings' }], // not an operation (yet)
      ['espionage.recall', {}], // recall needs the world
      ['espionage.spy', { planetId: 'home_b', op: 'recon', spyId: 0 }], // spies count from 1
      ['espionage.spy', { planetId: 'home_b', op: 'recon', spyId: 1.5 }],
      ['espionage.cancel', {}], // which spy?
      ['espionage.defector.refuse', { offerId: 'x' }],
      ['espionage.defector.accept', {}], // which offer?
      ['shuttle.patrol', { planetId: 'p1', squadronId: 'sq:p1:1' }], // SHU-6.2: no point
      ['shuttle.patrol', { planetId: 'p1', squadronId: 'sq:p1:1', at: { x: 5 } }], // half a point
      ['shuttle.patrol', { planetId: 'p1', squadronId: 'sq:p1:1', at: { x: NaN, y: 0 } }], // not finite
      ['shuttle.patrol', { planetId: 'p1', at: { x: 0, y: 0 } }], // missing squadronId
      ['shuttle.recall', {}], // missing strikeId
      // SHU-6.6: флаг удержания — только булев, и без `on` снимать/ставить нечего.
      ['shuttle.patrol', { planetId: 'p1', squadronId: 'sq:p1:1', at: { x: 0, y: 0 }, hold: 1 }],
      ['shuttle.hold', { strikeId: 'strike:p1:0:1' }], // missing on
      ['shuttle.hold', { strikeId: 'strike:p1:0:1', on: 'yes' }], // `on` не булев
      ['shuttle.engage', { strikeId: 'strike:p1:0:1' }], // без правила
      ['shuttle.engage', { strikeId: 'strike:p1:0:1', radar: 'any' }], // правило не булево
      ['shuttle.relocate', { planetId: 'p1', toPlanetId: 'p2' }], // SHU-6.4: missing squadronId
      ['shuttle.relocate', { planetId: 'p1', squadronId: 'sq:p1:1', toPlanetId: 7 }], // not an id
      // SHU-6.13: без id вылета эскадры в воздухе нет; точка — целиком и конечная.
      ['shuttle.redirect', { targetPlanetId: 'p2' }], // missing strikeId
      ['shuttle.redirect', { strikeId: 'strike:p1:0:1', at: { x: Infinity, y: 0 } }],
      ['shuttle.relocate', { toPlanetId: 'p2' }], // neither squadronId nor strikeId
      ['shuttle.split', { strikeId: 'strike:p1:0:1', units: [] }], // nothing to take
      ['shuttle.split', { planetId: 'p1', units: [{ unit: 'x', count: 1 }] }], // no squadron
    ];
    for (const [type, payload] of bad) {
      expect(isValidActionPayload(type, payload), `${type}: ${JSON.stringify(payload)}`).toBe(
        false,
      );
    }
  });

  it.each(['__proto__', 'constructor', 'toString', 'valueOf', 'hasOwnProperty'])(
    'rejects inherited action name %s without throwing',
    (type) => {
      expect(isValidActionPayload(type, {})).toBe(false);
    },
  );

  it('rejects internal and unknown action types (not client-submittable)', () => {
    expect(isValidActionPayload('arrive', { fleetId: 'f1', at: 'p1' })).toBe(false);
    expect(isValidActionPayload('fleet.arrival', { fleetId: 'f1' })).toBe(false);
    expect(isValidActionPayload('nonsense.type', {})).toBe(false);
    // Ремонт за Суверены: валюта — на счёте, вне матча; действие выпускает ХОСТ после
    // списания. Прими его гейт от клиента — корпус чинился бы бесплатно.
    expect(isValidActionPayload('fleet.premiumRepair', { fleetId: 'f1' })).toBe(false);
    // Ремонт за металл у дока снят (заказ владельца 2026-11-01): у дока корпус чинится
    // только постепенно, и гейт старый приказ больше не принимает.
    expect(isValidActionPayload('fleet.repair', { fleetId: 'f1' })).toBe(false);
    // Снабжение забега — по той же причине: платят Сувернами на счёте, пакет выдаётся
    // только после списания. Прими его гейт — пакеты шли бы бесплатно (2026-09-24).
    expect(isValidActionPayload('pve.supply', {})).toBe(false);
  });

  // Действия места (`seatClaim.ts`) — все серверные. Схемы у них нет НАМЕРЕННО: это и
  // есть замок. Игрок не должен уметь закрепить за собой место в обход прихода на карту,
  // отпустить чужое, выкинуть соседа властью администратора — и заявить место мимо входа:
  // дом сверяется со списком ЭТОГО матча и с ростером AvA только во входе (`joinSeat.ts`).
  it('seat.claim / seat.confirm / seat.release / seat.kick — серверные, от клиента не принимаются', () => {
    for (const type of ['seat.claim', 'seat.confirm', 'seat.release', 'seat.kick']) {
      expect(isValidActionPayload(type, {})).toBe(false);
      expect(isValidActionPayload(type, { playerId: 'p1' })).toBe(false);
    }
    // Реестр схем при этом жив: иначе тест выше проходил бы и на пустом.
    expect(isValidActionPayload('fleet.stop', { fleetId: 'f1' })).toBe(true);
  });

  it('H4-REVERT: division.* больше не client-submittable', () => {
    // Надгробие сноса H4. Схемы действий — это ВНЕШНЯЯ дверь: пока тип здесь описан,
    // гейтованный сервер принимает его от клиента и несёт в редьюсер, где обработчика
    // больше нет. Оставить схему живой после сноса модуля значит оставить дверь в
    // пустую комнату, а не закрыть её.
    for (const type of [
      'division.mobilize',
      'division.template',
      'division.rename',
      'division.load',
      'division.unload',
    ]) {
      expect(isValidActionPayload(type, { planetId: 'p1', template: 0 })).toBe(false);
    }
  });
});

describe('AUD-18 — наследные действия героя сняты с шлюза', () => {
  it('`hero.move` и `planet.annihilate` больше не клиентские: схемы нет — шлюз не примет', () => {
    // `planet.annihilate` был живым обходом: аннигилировал мир ПЕРВЫМ по id героем игрока,
    // даже если тот не владел способностью, не носил её и ничего за неё не платил. Путь
    // к эффекту остался один — `hero.ability`, где проверены все три условия.
    expect(actionPayloadSchemas['hero.move']).toBeUndefined();
    expect(actionPayloadSchemas['planet.annihilate']).toBeUndefined();
    expect(isValidActionPayload('hero.move', { to: 'p1' })).toBe(false);
    expect(isValidActionPayload('planet.annihilate', { planetId: 'p1' })).toBe(false);
  });
});
