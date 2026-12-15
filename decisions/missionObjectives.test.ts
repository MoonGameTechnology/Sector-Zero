/**
 * ДОПОЛНИТЕЛЬНЫЕ ЗАДАЧИ ЗАБЕГА (PVR-5.2; решение владельца 2026-09-22).
 *
 * Задача здесь — ЧИСТОЕ УСЛОВИЕ над состоянием матча, а не сущность в нём. Тест держит
 * именно это свойство: одна и та же функция отвечает и живой строке в интерфейсе, и
 * выплате в конце попытки, поэтому разойтись «что показали» и «за что заплатили» не могут.
 */
import { describe, expect, it } from 'vitest';
import {
  captiveStage,
  missionProgress,
  objectiveBonus,
  objectiveProgress,
  type MissionObjective,
} from './missionObjectives';
import { setStance, type GameState, type Planet } from '../packages/shared-core/src/index';

const planet = (id: string, owner: string | null, buildings: Array<[string, number]> = []): Planet => ({
  id,
  owner,
  position: { x: 0, y: 0 },
  resources: {},
  buildings: buildings.map(([type, hp]) => ({ type, level: 1, hp })),
  garrison: [],
  traits: [],
});

function world(planets: Planet[], fog: string[] = []): GameState {
  return {
    planets: Object.fromEntries(planets.map((p) => [p.id, p])),
    fog: fog.length ? { p1: Object.fromEntries(fog.map((id) => [id, {}])) } : undefined,
  } as unknown as GameState;
}

const salvage: MissionObjective = {
  id: 'mission.salvage',
  kind: 'control',
  targets: ['w1', 'w2'],
  reward: 3,
};
const raze: MissionObjective = {
  id: 'mission.raze-biomass',
  kind: 'raze',
  targets: ['biomass_pit'],
  reward: 3,
};
const recon: MissionObjective = { id: 'mission.recon', kind: 'scout', targets: [], count: 3, reward: 2 };

describe('сбор материалов — взять названные узлы', () => {
  it('считает ВЗЯТЫЕ, а не все подряд', () => {
    const s = world([planet('w1', 'p1'), planet('w2', 'swarm')]);
    expect(objectiveProgress(salvage, s, 'p1')).toMatchObject({ done: 1, total: 2, complete: false });
  });

  it('выполняется, когда взяты ВСЕ', () => {
    const s = world([planet('w1', 'p1'), planet('w2', 'p1')]);
    expect(objectiveProgress(salvage, s, 'p1').complete).toBe(true);
  });

  it('чужой владелец не считается — контроль именно СВОЙ', () => {
    const s = world([planet('w1', 'swarm'), planet('w2', 'swarm')]);
    expect(objectiveProgress(salvage, s, 'p1')).toMatchObject({ done: 0, complete: false });
  });
});

describe('зачистка производства — чтобы построек не осталось', () => {
  it('пока постройка цела — не выполнено', () => {
    const s = world([planet('h', 'swarm', [['biomass_pit', 30]])]);
    expect(objectiveProgress(raze, s, 'p1').complete).toBe(false);
  });

  it('без названных целей не выполняется сама собой (ревью Sector Zero)', () => {
    // Схема карты допускает пустой `targets`; без предохранителя задача платила бы с первой
    // секунды каждого забега и закрывалась навсегда.
    const s = world([planet('h', 'swarm', [['biomass_pit', 30]])]);
    expect(objectiveProgress({ ...raze, targets: [] }, s, 'p1').complete).toBe(false);
  });

  it('РАЗРУШЕННАЯ постройка уже не считается стоящей', () => {
    // Иначе задача выполнялась бы только полным исчезновением записи, а её там не будет:
    // снос оставляет здание с нулевым `hp` ровно до следующей сверки.
    const s = world([planet('h', 'swarm', [['biomass_pit', 0]])]);
    expect(objectiveProgress(raze, s, 'p1').complete).toBe(true);
  });

  it('СВОИ постройки того же вида задачу не ломают', () => {
    // Контроль: считать «все такие здания на карте» значило бы запретить игроку строить
    // биореактор самому — задача про ПРОТИВНИКА, а не про вид здания.
    const s = world([planet('mine', 'p1', [['biomass_pit', 30]]), planet('h', 'swarm')]);
    expect(objectiveProgress(raze, s, 'p1').complete).toBe(true);
  });
});

describe('разведка — решается ходьбой', () => {
  it('считает опознанные провинции и упирается в потолок', () => {
    expect(objectiveProgress(recon, world([], ['a', 'b']), 'p1')).toMatchObject({ done: 2, complete: false });
    expect(objectiveProgress(recon, world([], ['a', 'b', 'c', 'd']), 'p1')).toMatchObject({
      done: 3,
      total: 3,
      complete: true,
    });
  });

  it('развилка сгенерированной карты в разведку не засчитывается (M5.1)', () => {
    expect(objectiveProgress(recon, world([], ['a', 'junction~a~b~c']), 'p1')).toMatchObject({ done: 1 });
  });

  it('без памяти тумана — ноль, а не падение', () => {
    // Забег может идти на хосте, который тумана не ведёт; задача обязана это пережить.
    expect(objectiveProgress(recon, world([]), 'p1')).toMatchObject({ done: 0, complete: false });
  });
});

describe('награда', () => {
  it('платит только за ВЫПОЛНЕННЫЕ и складывает их', () => {
    const s = world([planet('w1', 'p1'), planet('w2', 'p1'), planet('h', 'swarm')], ['a', 'b', 'c']);
    expect(objectiveBonus([salvage, raze, recon], s, 'p1')).toBe(3 + 3 + 2);
  });

  it('ни одной выполненной — ноль, и это нормальный забег', () => {
    const s = world([planet('w1', 'swarm'), planet('w2', 'swarm'), planet('h', 'swarm', [['biomass_pit', 30]])]);
    expect(objectiveBonus([salvage, raze, recon], s, 'p1')).toBe(0);
  });

  it('карта без задач ничего не добавляет', () => {
    expect(objectiveBonus([], world([]), 'p1')).toBe(0);
  });

  it('ОДНА функция кормит и показ, и выплату', () => {
    // Смысл всей формы: разойтись «что показали игроку» и «за что заплатили» не могут,
    // потому что источник один. Разведи их — и первое же расхождение увидит игрок.
    const s = world([planet('w1', 'p1'), planet('w2', 'p1')]);
    const shown = missionProgress([salvage], s, 'p1');
    expect(shown[0]!.complete).toBe(true);
    expect(objectiveBonus([salvage], s, 'p1')).toBe(shown[0]!.reward);
  });
});

describe('новые задачи владельца 2026-09-24: крепость, эвакуация, спасение, маяк', () => {
  const HOUR = 3_600_000;
  const withFacts = (s: GameState, facts: GameState['missionFacts'], time = 0): GameState =>
    ({ ...s, missionFacts: facts, time, fleets: {} }) as GameState;

  it('крепость в провинции — считается только в названном месте', () => {
    const fort: MissionObjective = { id: 'm.fort', kind: 'build', targets: ['starfort'], at: ['gate'], count: 1, reward: 3 };
    const elsewhere = world([planet('home', 'p1', [['starfort', 50]]), planet('gate', 'p1')]);
    expect(objectiveProgress(fort, elsewhere, 'p1').complete).toBe(false);
    const there = world([planet('home', 'p1'), planet('gate', 'p1', [['starfort', 50]])]);
    expect(objectiveProgress(fort, there, 'p1').complete).toBe(true);
  });

  it('эвакуация — счёт доставленных из памяти фактов', () => {
    const evac: MissionObjective = { id: 'm.evac', kind: 'evac', targets: [], count: 4, reward: 3 };
    const s = withFacts(world([]), { evacuated: { p1: 3 } });
    expect(objectiveProgress(evac, s, 'p1')).toMatchObject({ done: 3, total: 4, complete: false });
    expect(objectiveProgress(evac, withFacts(world([]), { evacuated: { p1: 5 } }), 'p1').complete).toBe(true);
  });

  it('спасение — выполнено, когда мир твой и врага у него нет; пал — провал до конца забега', () => {
    const rescue: MissionObjective = { id: 'm.rescue', kind: 'rescue', targets: ['keep'], reward: 3 };
    const besieged = {
      ...world([planet('keep', 'p1')]),
      fleets: { s: { id: 's', owner: 'swarm', location: 'keep', movement: null, units: [{ unit: 'x', count: 2 }], traits: [] } },
    } as unknown as GameState;
    expect(objectiveProgress(rescue, besieged, 'p1')).toMatchObject({ complete: false, failed: false });
    const relieved = { ...world([planet('keep', 'p1')]), fleets: {} } as unknown as GameState;
    expect(objectiveProgress(rescue, relieved, 'p1').complete).toBe(true);
    // Гарнизон пал и мир отбит назад — задача всё равно провалена (решение владельца).
    const retaken = withFacts(world([planet('keep', 'p1')]), { fallen: { p1: ['keep'] } });
    expect(objectiveProgress(rescue, retaken, 'p1')).toMatchObject({ complete: false, failed: true });
  });

  it('маяк — N часов подряд; выполненная серия не отменяется потерей после', () => {
    const beacon: MissionObjective = { id: 'm.beacon', kind: 'beacon', targets: ['b'], count: 6, reward: 3 };
    const holding = withFacts(world([planet('b', 'p1')]), { held: { b: { owner: 'p1', since: 2 * HOUR } } }, 5 * HOUR);
    expect(objectiveProgress(beacon, holding, 'p1')).toMatchObject({ done: 3, total: 6, complete: false, holdMs: 3 * HOUR, needMs: 6 * HOUR });
    const done = withFacts(world([planet('b', 'p1')]), { held: { b: { owner: 'p1', since: 0 } } }, 6 * HOUR);
    expect(objectiveProgress(beacon, done, 'p1').complete).toBe(true);
    // Серия 7 ч состоялась, потом маяк отбит Роем — задача выполнена.
    const lostAfter = withFacts(world([planet('b', 'swarm')]), { held: { b: { owner: 'swarm', since: 9 * HOUR } }, longest: { b: { p1: 7 * HOUR } } }, 10 * HOUR);
    expect(objectiveProgress(beacon, lostAfter, 'p1').complete).toBe(true);
    // Две серии по 4 ч — не «подряд».
    const broken = withFacts(world([planet('b', 'p1')]), { held: { b: { owner: 'p1', since: 10 * HOUR } }, longest: { b: { p1: 4 * HOUR } } }, 14 * HOUR);
    expect(objectiveProgress(beacon, broken, 'p1').complete).toBe(false);
  });
});

describe('разрыв сети Роя (2026-09-24)', () => {
  const cutNest: MissionObjective = { id: 'm.cut', kind: 'isolate', targets: ['nest'], reward: 3 };
  it('засчитан, когда ядро записало разрыв названного мира', () => {
    const s = (cut?: string[]) =>
      ({ planets: {}, fleets: {}, ...(cut ? { swarmNet: { holders: {}, cut } } : {}) }) as unknown as GameState;
    expect(objectiveProgress(cutNest, s(), 'p1').complete).toBe(false);
    expect(objectiveProgress(cutNest, s(['other']), 'p1').complete).toBe(false);
    expect(objectiveProgress(cutNest, s(['nest']), 'p1').complete).toBe(true);
  });
});

describe('совместный зачёт: успехи назначенного союзника — наравне с нашими (§7.5, §8.3)', () => {
  const HOUR = 3_600_000;
  /** Мир с местом встречи `camp` (союзник `ally`); `contacted` — связь установлена. */
  const allied = (planets: Planet[], contacted = true, extra: Partial<GameState> = {}): GameState =>
    ({
      ...world([...planets, { ...planet('camp', 'ally'), rendezvous: 'ally' }]),
      fleets: {},
      missionFacts: contacted ? { contacted: { p1: ['camp'] } } : {},
      ...extra,
    }) as unknown as GameState;

  it('захват: цель, взятая союзником, засчитана — отбирать её у него не нужно', () => {
    const s = allied([planet('w1', 'ally'), planet('w2', 'p1')]);
    expect(objectiveProgress(salvage, s, 'p1')).toMatchObject({ done: 2, total: 2, complete: true });
  });

  it('без связи и чужой ИИ в союзе — не засчитываются: союзник назначенный', () => {
    expect(objectiveProgress(salvage, allied([planet('w1', 'ally'), planet('w2', 'p1')], false), 'p1').complete).toBe(false);
    const bot = allied([planet('w1', 'bot'), planet('w2', 'p1')]);
    setStance(bot, 'p1', 'bot', 'alliance');
    expect(objectiveProgress(salvage, bot, 'p1').complete).toBe(false);
  });

  it('зачистка: постройка в мире союзника уже не у врага — последний удар игрока не нужен', () => {
    expect(objectiveProgress(raze, allied([planet('nest', 'ally', [['biomass_pit', 40]])]), 'p1').complete).toBe(true);
    expect(objectiveProgress(raze, allied([planet('nest', 'swarm', [['biomass_pit', 40]])]), 'p1').complete).toBe(false);
  });

  it('маяк: идущая серия союзника и его прошлая серия засчитаны', () => {
    const beacon: MissionObjective = { id: 'm.beacon', kind: 'beacon', targets: ['b'], count: 6, reward: 3 };
    const holding = allied([planet('b', 'ally')], true, { time: 7 * HOUR });
    holding.missionFacts = { ...holding.missionFacts, held: { b: { owner: 'ally', since: HOUR } } };
    expect(objectiveProgress(beacon, holding, 'p1').complete).toBe(true);
    const past = allied([planet('b', 'swarm')], true, { time: 9 * HOUR });
    past.missionFacts = { ...past.missionFacts, longest: { b: { ally: 6 * HOUR } } };
    expect(objectiveProgress(beacon, past, 'p1').complete).toBe(true);
  });

  it('платит один раз — игроку, кто бы ни выполнил', () => {
    const s = allied([planet('w1', 'ally'), planet('w2', 'ally')]);
    expect(objectiveBonus([salvage], s, 'p1')).toBe(salvage.reward);
  });
});

describe('пленный «Голос Единения» — три этапа (PVR-9.5)', () => {
  const voice: MissionObjective = {
    id: 'mission.voice-of-unity',
    kind: 'captive',
    targets: ['hideout'],
    reward: 4,
  };
  /** Мир главы V: союзник на связи с первой минуты, пленный в укрытии ковенанта. */
  const five = (captive: Partial<NonNullable<GameState['captive']>> = {}): GameState =>
    ({
      ...world([
        planet('hideout', 'covenant'),
        planet('staging', 'p1'),
        { ...planet('camp', 'ally'), rendezvous: 'ally' },
      ]),
      fleets: {},
      missionFacts: { contacted: { p1: ['camp'] } },
      captive: { hideout: 'hideout', zone: 'staging', ...captive },
    }) as unknown as GameState;

  it('взят, на борту, доставлен — и союзник на связи засчитан наравне', () => {
    expect(captiveStage(five(), 'p1')).toBe(0);
    expect(objectiveProgress(voice, five(), 'p1')).toMatchObject({
      done: 0,
      total: 3,
      complete: false,
      failed: false,
    });
    expect(captiveStage(five({ takenBy: 'ally', takenAt: 1 }), 'p1')).toBe(1);
    expect(captiveStage(five({ takenBy: 'p1', carrier: 'p1_1' }), 'p1')).toBe(2);
    expect(objectiveProgress(voice, five({ takenBy: 'p1', deliveredAt: 3 }), 'p1')).toMatchObject({
      done: 3,
      complete: true,
      failed: false,
    });
  });

  it('взял чужой — этап не наш; без связи союзник не засчитан', () => {
    expect(captiveStage(five({ takenBy: 'swarm' }), 'p1')).toBe(0);
    const stranger = { ...five({ takenBy: 'ally' }), missionFacts: {} } as GameState;
    expect(captiveStage(stranger, 'p1')).toBe(0);
  });

  it('потерянный пленный — провал до конца забега; доставленный провалом не становится', () => {
    const lost = five({ takenBy: 'p1', carrier: 'p1_1', lostAt: 3 });
    expect(objectiveProgress(voice, lost, 'p1')).toMatchObject({ done: 2, complete: false, failed: true });
    expect(objectiveProgress(voice, five({ lostAt: 1 }), 'p1')).toMatchObject({ done: 0, failed: true });
    const safe = five({ takenBy: 'p1', deliveredAt: 2, lostAt: 3 });
    expect(objectiveProgress(voice, safe, 'p1')).toMatchObject({ complete: true, failed: false });
  });
});
