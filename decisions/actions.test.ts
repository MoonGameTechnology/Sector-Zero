import { describe, expect, it } from 'vitest';
import {
  act,
  deployStation,
  deployForkFortress,
  repairStation,
  repairBuilding,
  allyCancel,
  allyOrder,
  assaultFleet,
  attackBattle,
  retreatBattle,
  bombardFleet,
  buildBuilding,
  buildShip,
  buildUnit,
  cancelConstruction,
  canTraverse,
  castHeroAbility,
  chainStamp,
  declareWar,
  fleetModuleOrder,
  deployRocketMine,
  disarmRocketMine,
  setRocketMineMode,
  delegateSteward,
  designateCapital,
  setRallyPoint,
  takeBoon,
  engageFleet,
  equipHeroAbility,
  extractionStart,
  captiveLoad,
  forceMarchFleet,
  engagePatrol,
  holdPatrol,
  installHeroModule,
  selectHeroFlagship,
  cancelHeroMobilization,
  demobilizeHero,
  instantRepairFleet,
  layMinesFleet,
  pulseFleetRadar,
  premiumRepairFleet,
  buySupply,
  abandonRun,
  launchFleet,
  loadArmy,
  prepareArmy,
  loadShuttle,
  marketCancel,
  traderBuy,
  traderSell,
  traderSwap,
  marketList,
  marketTake,
  mergeFleet,
  mergeSquadron,
  moveFleet,
  moveFleetEdge,
  orbitFleet,
  orderAuto,
  orderChain,
  patrolShuttle,
  recallPatrol,
  redirectSquadron,
  relocateAloft,
  recallSteward,
  relocateShuttle,
  releaseHold,
  researchTech,
  queueTech,
  dequeueTech,
  finishQueue,
  moveQueuedTech,
  resumeConstruction,
  retreatFleet,
  orderRetreat,
  setHoldPoint,
  shareMap,
  treatyOrder,
  setResourceEmbargo,
  declineOffer,
  withdrawOffer,
  createCoalition,
  leaveCoalition,
  kickCoalitionMember,
  editCoalition,
  spawnHero,
  splitFleet,
  splitAloft,
  splitSquadron,
  spyOn,
  recallSpy,
  cancelSpy,
  answerDefector,
  stopFleet,
  strikeShuttle,
  launchMissiles,
  swarmAdapt,
  unequipHeroAbility,
  uninstallHeroModule,
  unloadArmy,
  unloadShuttle,
  upgradeBuilding,
} from './actions';
import {
  CLIENT_ACTION_TYPES,
  isValidActionPayload,
  type Action,
  type GameState,
} from '../packages/shared-core/src/index';

/**
 * Каждый строитель, вызванный правдоподобно. Список ведётся руками нарочно: он и есть
 * утверждение «вот все приказы, которые клиент умеет выписать», и разойтись с файлом
 * молча не может — тест ниже сверяет его с каталогом гейта в обе стороны.
 */
const P = 'p1';
const CALLS: ReadonlyArray<readonly [string, Action]> = [
  ['deployStation', deployStation(P, 'a', ['targeting_array'])],
  ['deployForkFortress', deployForkFortress(P, 'a', 0)],
  ['repairStation', repairStation(P, 'station-a')],
  ['repairBuilding', repairBuilding(P, 'a', 'mine', 'uid:mine')],
  ['fleetModuleOrder', fleetModuleOrder(P,'f1','repair_tender','cruiser')],
  ['deployRocketMine', deployRocketMine(P, 'f1', 'confirmed')],
  ['setRocketMineMode', setRocketMineMode(P, 'mine:1', 'any')],
  ['disarmRocketMine', disarmRocketMine(P, 'mine:1')],
  ['moveFleet', moveFleet(P, 'f1', 'beta')],
  ['moveFleetEdge', moveFleetEdge(P, 'f1', { from: 'a', to: 'b', t: 0.5 })],
  ['stopFleet', stopFleet(P, 'f1')],
  ['orbitFleet', orbitFleet(P, 'f1')],
  ['assaultFleet', assaultFleet(P, 'f1')],
  ['attackBattle', attackBattle(P, 'b1', '["fleet","f1"]')],
  ['attackBattle (all)', attackBattle(P, 'b1')],
  ['retreatBattle', retreatBattle(P, 'b1', 'beta')],
  ['retreatFleet', retreatFleet(P, 'f1')],
  ['retreatFleet (с точкой отхода)', retreatFleet(P, 'f1', 'beta')],
  ['orderRetreat', orderRetreat(P, 'f1', true, 0.3, 'beta')],
  ['orderRetreat (снять)', orderRetreat(P, 'f1', false)],
  ['bombardFleet', bombardFleet(P, 'f1', true)],
  ['strikeShuttle', strikeShuttle(P, { planetId: 'alpha' }, 'sq1', { targetPlanetId: 'beta' })],
  ['strikeShuttle (носитель)', strikeShuttle(P, { fleetId: 'f1' }, 'sq1', { targetFleetId: 'f2' })],
  ['launchMissiles', launchMissiles(P, { planetId: 'alpha' }, 'sq1', { targetFleetId: 'f2' }, 3)],
  ['patrolShuttle', patrolShuttle(P, { planetId: 'alpha' }, 'sq1', { x: 120, y: -40 })],
  ['patrolShuttle (корабль)', patrolShuttle(P, { fleetId: 'f1' }, 'sq1', { x: 0.5, y: 3 })],
  ['patrolShuttle (держать)', patrolShuttle(P, { planetId: 'alpha' }, 'sq1', { x: 1, y: 2 }, true)],
  ['recallPatrol', recallPatrol(P, 'strike:p1:0:1')],
  ['redirectSquadron (флот)', redirectSquadron(P, 'strike:p1:0:1', { targetFleetId: 'f2' })],
  ['redirectSquadron (мир)', redirectSquadron(P, 'strike:p1:0:1', { targetPlanetId: 'beta' })],
  ['redirectSquadron (точка)', redirectSquadron(P, 'strike:p1:0:1', { at: { x: 5, y: -2 } })],
  ['relocateAloft', relocateAloft(P, 'strike:p1:0:1', { toPlanetId: 'beta' })],
  ['splitAloft', splitAloft(P, 'strike:p1:0:1', [{ unit: 'u', count: 1 }])],
  ['holdPatrol', holdPatrol(P, 'strike:p1:0:1', true)],
  ['engagePatrol', engagePatrol(P, 'strike:p1:0:1', true)],
  ['releaseHold', releaseHold(P, { planetId: 'alpha' }, 'sq1')],
  ['releaseHold (корабль)', releaseHold(P, { fleetId: 'f1' }, 'sq1')],
  ['relocateShuttle', relocateShuttle(P, { planetId: 'alpha' }, 'sq1', { toFleetId: 'f1' })],
  ['relocateShuttle (с корабля)', relocateShuttle(P, { fleetId: 'f1' }, 'sq1', { toPlanetId: 'beta' })],
  ['loadShuttle', loadShuttle(P, 'f1', 'sq1')],
  ['unloadShuttle', unloadShuttle(P, 'f1', 'sq1')],
  ['splitSquadron', splitSquadron(P, { planetId: 'alpha' }, 'sq1', [{ unit: 'u', count: 2 }])],
  ['mergeSquadron', mergeSquadron(P, { fleetId: 'f1' }, 'sq1', 'sq2')],
  ['loadArmy', loadArmy(P, 'f1', 'infantry', 2)],
  ['prepareArmy', prepareArmy(P, 'f1')],
  ['loadArmy (group)', loadArmy(P, 'f1', 'infantry', 2, 'army:1')],
  ['unloadArmy (group)', unloadArmy(P, 'f1', 'infantry', 1, 'army:2')],
  ['unloadArmy', unloadArmy(P, 'f1', 'infantry')],
  ['launchFleet', launchFleet(P, 'alpha')],
  ['mergeFleet', mergeFleet(P, 'f1', 'f2')],
  ['splitFleet', splitFleet(P, 'f1', [{ unit: 'cruiser', count: 1 }])],
  ['splitFleet (с десантом)', splitFleet(P, 'f1', [{ unit: 'cruiser', modules: ['m'], count: 1 }], [{ unit: 'infantry', count: 1 }])],
  ['buildBuilding', buildBuilding(P, 'alpha', 'metal_mine')],
  ['upgradeBuilding', upgradeBuilding(P, 'alpha', 'metal_mine')],
  ['buildUnit', buildUnit(P, 'alpha', 'cruiser', 2)],
  ['buildUnit (десантный челнок с бойцом)', buildUnit(P, 'alpha', 'landing_shuttle', 1, 'infantry')],
  ['buildShip', buildShip(P, 'alpha', 'cruiser', 1, ['railgun'])],
  ['buildShip (десантный челнок с бойцом)', buildShip(P, 'alpha', 'landing_shuttle', 1, [], 'tank')],
  ['cancelConstruction', cancelConstruction(P, 'alpha', 7)],
  ['resumeConstruction', resumeConstruction(P, 'alpha', 7)],
  ['engageFleet', engageFleet(P, 'f1', 'f2')],
  ['researchTech', researchTech(P, 'optics')],
  ['queueTech', queueTech(P, 'optics')],
  ['dequeueTech', dequeueTech(P, 'optics')],
  ['finishQueue', finishQueue(P, { kind: 'construction', seq: 3 })],
  ['finishQueue:research', finishQueue(P, { kind: 'research', technology: 'optics' })],
  ['moveQueuedTech', moveQueuedTech(P, 'optics', 1)],
  ['delegateSteward', delegateSteward(P, 3_600_000)],
  ['recallSteward', recallSteward(P)],
  ['setHoldPoint', setHoldPoint(P, 'alpha', true)],
  ['treatyOrder', treatyOrder(P, { target:'p2', op:'accept', id:1 })],
  ['treatyOrder (transfer)', treatyOrder(P, { target:'p2', op:'accept', id:1 }, true)],
  ['setResourceEmbargo', setResourceEmbargo(P, 'p2', [{ resource:'metal', mode:'buy' }])],
  ['shareMap', shareMap(P, 'p2', true)],
  ['declineOffer', declineOffer(P, 'p2')],
  ['withdrawOffer', withdrawOffer(P, 'p2', 'pact')],
  ['createCoalition', createCoalition(P)],
  ['leaveCoalition', leaveCoalition(P)],
  ['kickCoalitionMember', kickCoalitionMember(P, 'p2')],
  ['editCoalition', editCoalition(P, 'star', 'вместе')],
  ['declareWar', declareWar(P, 'p2')],
  ['spyOn', spyOn(P, 'alpha', 'recon')],
  ['recallSpy', recallSpy(P, 'alpha')],
  ['spyOn named', spyOn(P, 'alpha', 'relocate', 2)],
  ['cancelSpy', cancelSpy(P, 2)],
  ['answerDefector yes', answerDefector(P, 1, true)],
  ['answerDefector no', answerDefector(P, 1, false)],
  ['castHeroAbility', castHeroAbility(P, 'h1', 'corridor')],
  ['castHeroAbility (по цели)', castHeroAbility(P, 'h1', 'corridor', 'alpha')],
  ['orderAuto', orderAuto(P, 'f1', true)],
  ['orderChain', orderChain(P, 'f1', [{ kind: 'move', to: 'beta' }, { kind: 'assault' }])],
  ['forceMarchFleet', forceMarchFleet(P, 'f1', true)],
  ['instantRepairFleet', instantRepairFleet(P, 'f1')],
  ['pulseFleetRadar', pulseFleetRadar(P, 'f1')],
  ['layMinesFleet', layMinesFleet(P, 'f1')],
  ['marketList', marketList(P, 'sell', 'metal', 10, 3)],
  ['marketTake', marketTake(P, 'lot1', 5)],
  ['marketTake (весь лот)', marketTake(P, 'lot1')],
  ['marketCancel', marketCancel(P, 'lot1')],
  ['traderBuy', traderBuy(P, 'metal', 100)],
  ['traderSell', traderSell(P, 'energy', 10)],
  ['traderSwap', traderSwap(P, 'metal', 'energy', 50)],
  ['designateCapital', designateCapital(P, 'alpha')],
  ['setRallyPoint', setRallyPoint(P, 'alpha', 'beta')],
  ['takeBoon', takeBoon(P, 'boon_gunnery')],
  ['spawnHero', spawnHero(P, 'h1', 'alpha')],
  ['selectHeroFlagship', selectHeroFlagship(P,'h1','frigate',[])],
  ['demobilizeHero', demobilizeHero(P,'h1')],
  ['cancelHeroMobilization', cancelHeroMobilization(P,'h1')],
  ['installHeroModule', installHeroModule(P, 'h1', 'plating')],
  ['uninstallHeroModule', uninstallHeroModule(P, 'h1', 'plating')],
  ['equipHeroAbility', equipHeroAbility(P, 'h1', 'corridor')],
  ['unequipHeroAbility', unequipHeroAbility(P, 'h1', 'corridor')],
  ['extractionStart', extractionStart(P, 'f1')],
  ['captiveLoad', captiveLoad(P, 'f1')],
  ['allyOrder (провинция)', allyOrder(P, 'ally', 'attack', { planet: 'alpha' })],
  ['allyOrder (флот)', allyOrder(P, 'ally', 'guard', { fleet: 'f1' })],
  ['allyCancel', allyCancel(P, 'ally')],
];

describe('строители приказов против схем гейта', () => {
  // Это главное свойство файла. Строитель — клиентская половина контракта, чья вторая
  // половина живёт в ядре (`actionPayloadSchemas`) и проверяется ДО редьюсера. Разъезд
  // половин не роняет ни typecheck, ни сборку: он доезжает до игрока кнопкой, которая
  // молча отвечает `E_BAD_PAYLOAD`. Поэтому сверяем каждый вызов настоящей схемой.
  it.each(CALLS.map(([name, action]) => [name, action] as const))(
    '%s строит payload, который гейт принимает',
    (_name, action) => {
      expect(isValidActionPayload(action.type, action.payload)).toBe(true);
    },
  );

  it('ни один строитель не выписывает тип мимо каталога гейта', () => {
    const gated = new Set(CLIENT_ACTION_TYPES);
    expect([...new Set(CALLS.map(([, a]) => a.type))].filter((t) => !gated.has(t))).toEqual([]);
  });

  it('`chain.stamp` гейтом НЕ признан — клиент не вправе двигать свою же цепочку', () => {
    // Схемы у него нет НАМЕРЕННО (`payloadSchemas.ts` это проговаривает): штамп
    // «голова съедена / ожидание взведено» ставит СЕРВЕРНЫЙ драйвер, и строитель здесь
    // существует ради него (`serverDrivers.ts`), а не ради интерфейса. Если схема для
    // него однажды появится, этот тест упадёт — и это правильный повод остановиться.
    expect(CLIENT_ACTION_TYPES).not.toContain('chain.stamp');
    expect(isValidActionPayload('chain.stamp', chainStamp(P, 'f1', []).payload)).toBe(false);
  });

  it('`fleet.premiumRepair` гейтом НЕ признан — Суверены списывает хост, не клиент', () => {
    // Валюта живёт на счёте, вне матча. Прими гейт этот тип от клиента — корпус чинился
    // бы бесплатно: списание осталось бы на стороне, которую сервер не видит.
    expect(CLIENT_ACTION_TYPES).not.toContain('fleet.premiumRepair');
    expect(isValidActionPayload('fleet.premiumRepair', premiumRepairFleet(P, 'f1').payload)).toBe(
      false,
    );
  });

  it('`pve.supply` гейтом НЕ признан — Суверены за снабжение списывает хост', () => {
    expect(CLIENT_ACTION_TYPES).not.toContain('pve.supply');
    expect(isValidActionPayload('pve.supply', buySupply(P).payload)).toBe(false);
  });

  it('`pve.abandon` гейтом НЕ признан — сдача есть только у одиночного забега', () => {
    // Сетевого PvE нет; принял бы гейт этот тип, у онлайн-матча появилась бы дверь, которой
    // там не должно быть.
    expect(abandonRun(P)).toMatchObject({ type: 'pve.abandon', playerId: P, payload: {} });
    expect(CLIENT_ACTION_TYPES).not.toContain('pve.abandon');
    expect(isValidActionPayload('pve.abandon', abandonRun(P).payload)).toBe(false);
  });

  it('`swarm.adapt` гейтом НЕ признан — проект Роя заказывает драйвер, не клиент', () => {
    // Сетевой клиент играет человеческой фракцией; принял бы гейт этот тип — игрок мог бы
    // хотя бы щупать ядро чужими приказами. Ядро и так откажет (`E_NOT_SWARM`), но первым
    // замком стоит шлюз.
    expect(CLIENT_ACTION_TYPES).not.toContain('swarm.adapt');
    expect(isValidActionPayload('swarm.adapt', swarmAdapt(P, 'veil', 'f1').payload)).toBe(false);
  });

  it('один приказ каталога не имеет строителя — у игрока нет способа их отдать', () => {
    // Не придирка к списку, а честный замер охвата. Список зафиксирован, чтобы новая дыра
    // не появилась молча, а закрытая — заставила его сократить: так и вышло в AUD-18,
    // когда `hero.move` и `planet.annihilate` ушли из ядра и с шлюза (второй был живым
    // обходом правил способностей), и список сократился с пяти до трёх. Затем ушёл
    // `seat.claim`: заявку места подаёт только сервер во входе (`joinSeat.ts`).
    const built = new Set(CALLS.map(([, a]) => a.type));
    expect(CLIENT_ACTION_TYPES.filter((t) => !built.has(t)).sort()).toEqual([
      'technology.boost',
    ]);
  });
});

describe('конверт приказа', () => {
  it('id уникален и называет игрока — иначе сервер не различит два приказа подряд', () => {
    const a = stopFleet('ash', 'f1');
    const b = stopFleet('ash', 'f1');
    expect(a.id).not.toBe(b.id);
    expect(a.id.startsWith('ui:ash:')).toBe(true);
  });

  it('время выставляет НЕ клиент: issuedAt всегда 0', () => {
    // Часы игрока не власть: время приказу ставит сервер, когда приказ до него доедет.
    expect(act('ash', 'fleet.stop', { fleetId: 'f1' }).issuedAt).toBe(0);
  });
});

describe('необязательное поле ОТСУТСТВУЕТ, а не равно undefined', () => {
  // У каждого из этих полей «нет значения» — самостоятельный смысл, а не пропуск:
  // заказ без бойца, весь лот вместо доли, приказ без цели. Ключ со значением
  // `undefined` переживает JSON-сериализацию как ОТСУТСТВИЕ и читался бы так же — но
  // до сериализации он есть, и рукописная проверка `'troops' in payload` (а такие в
  // обработчиках встречаются) увидела бы его и прочла наоборот.
  const keys = (a: Action): string[] => Object.keys(a.payload as object);

  it('заказ юнита без бойца не несёт troop — ядро отбивает его у всех, кроме десантного челнока', () => {
    expect(keys(buildUnit(P, 'alpha', 'cruiser', 2))).not.toContain('troop');
  });
  it('заполнение лота без доли не несёт amount', () => {
    expect(keys(marketTake(P, 'lot1'))).not.toContain('amount');
  });
  it('деление без десанта не несёт takeLanding', () => {
    expect(keys(splitFleet(P, 'f1', [{ unit: 'cruiser', count: 1 }]))).not.toContain('takeLanding');
  });
  it('способность без цели не несёт target', () => {
    expect(keys(castHeroAbility(P, 'h1', 'corridor'))).not.toContain('target');
  });
  it('штамп без ожидания не несёт waitUntil', () => {
    expect(keys(chainStamp(P, 'f1', []))).not.toContain('waitUntil');
  });
  it('патруль без удержания не несёт hold', () => {
    expect(keys(patrolShuttle(P, { planetId: 'alpha' }, 'sq1', { x: 1, y: 2 }))).not.toContain('hold');
  });
});

describe('пропуск флота через чужую провинцию', () => {
  const state = (stance: string | undefined): GameState =>
    ({ diplomacy: stance ? { 'p1|p2': stance } : {} }) as unknown as GameState;

  it('ничей и свой мир проходим всегда', () => {
    expect(canTraverse(state(undefined), 'p1', null)).toBe(true);
    expect(canTraverse(state(undefined), 'p1', 'p1')).toBe(true);
  });

  it('МИР запирает дорогу — это и есть повод объявить войну', () => {
    // Правило неочевидное: запирает именно мир, а не вражда. Флот, посланный через
    // мирного соседа, отскочит от ядра — поэтому `warOrders.ts` объявляет войну ПЕРЕД
    // приказом движения, а не после.
    expect(canTraverse(state('peace'), 'p1', 'p2')).toBe(false);
  });

  it('война, пакт и альянс — проходимы', () => {
    for (const stance of ['war', 'pact', 'alliance']) {
      expect(canTraverse(state(stance), 'p1', 'p2')).toBe(true);
    }
  });
});
