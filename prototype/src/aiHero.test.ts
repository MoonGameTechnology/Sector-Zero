// AI-BAL-8: ветка героев у ТЕСТ-бота (профиль `test`, AI-BAL-1.1).
//
// Что здесь закрепляется. Герой ПОСЕЯН во флоте каждого места (`matchSetup`) и исправно
// дерётся как корпус — поэтому «мёртвым контентом» он не числился ни разу, и это скрывало
// настоящую дыру: всё, что вокруг него, в измерении не участвовало. Бот не звал ни одного
// из геройских действий, а значит матч не видел ни спящих героев ростера (`hero.spawn`),
// ни фитингов (`hero.fit`), ни диспетчера способностей (`hero.ability`). Дерево навыков
// (`hero.skill.unlock`) снято вместе с действием (HPR-1.7.1).
//
// Форма правил — та же, что у технологий (AI-BAL-1): бот не «строит билд», он просто не
// оставляет пустыми выданные ему слоты. Всё, что можно проверить ядром (казна, кэп
// активных, кулдаун), ядром и проверяется — тесты ниже пиннят
// именно ЗЕРКАЛО этих гейтов, то есть что бот не сыплет заведомо отбиваемыми приказами.
import { describe, expect, it } from 'vitest';
import { newGame, aiOrders, START_CANDIDATES } from './game';
import { data } from './gameData';
import type { Action, GameState, Hero } from '../../packages/shared-core/src/index';
import { atWeakTurn } from './weakTurnFixture';

function game2(): GameState {
  return newGame({
    seats: [
      { id: 'p1', name: 'A', faction: 'azure', start: START_CANDIDATES[0]!, ai: true },
      { id: 'p2', name: 'B', faction: 'crimson', start: START_CANDIDATES[1]!, ai: true },
    ],
  });
}

const only = (actions: Action[], type: string): Action[] => actions.filter((a) => a.type === type);
const payloads = <T>(actions: Action[], type: string): T[] =>
  only(actions, type).map((a) => a.payload as T);
const orders = (s: GameState, profile: 'weak' | 'strong' = 'strong'): Action[] =>
  aiOrders(s, 'p2', 'expand', profile);

/** Домашний мир места — тот, где стоит ВЕРФЬ (тем же признаком его ищет бот). */
const homeOf = (s: GameState, seat: string): string =>
  Object.values(s.planets).find(
    (p) => p.owner === seat && p.buildings.some((b) => data.buildings[b.type]?.enablesShipConstruction),
  )!.id;

/** Казна, на которую хватает любого узла дерева и любого фитинга каталога. */
function rich(s: GameState): GameState {
  return {
    ...s,
    players: {
      ...s.players,
      p2: {
        ...s.players.p2!,
        resources: { credits: 4000, metal: 6000, food: 900, energy: 900, microelectronics: 400 },
      },
    },
  };
}

const heroesOf = (s: GameState, seat: string): Hero[] =>
  Object.values(s.heroes ?? {}).filter((x) => x.owner === seat);
/** Главный герой места — единственный, кого матч разворачивает кораблём. */
const mainHero = (s: GameState, seat: string): Hero =>
  heroesOf(s, seat).find((x) => x.alive === true)!;

/** Подменяет одного героя, сохраняя остальных. */
function withHero(s: GameState, id: string, patch: Partial<Hero>): GameState {
  return { ...s, heroes: { ...s.heroes, [id]: { ...s.heroes![id]!, ...patch } } };
}

describe('AI-BAL-8 — подъём ростера (`hero.spawn`)', () => {
  it('поднимает спящих героев ростера — до кэпа активных, который знает ЯДРО', () => {
    // Матч раздаёт четверых, кораблём командует только главный. Кэп ядра — 3 активных,
    // значит подъёмов ровно два: третьего места в кэпе уже нет.
    const s = rich(game2());
    const spawns = payloads<{ heroId: string; at: string }>(orders(s), 'hero.spawn');
    expect(spawns).toHaveLength(2);
    expect(spawns.every((p) => p.at === homeOf(s, 'p2'))).toBe(true);
    expect(new Set(spawns.map((p) => p.heroId)).size).toBe(2); // разные герои
    expect(spawns.some((p) => p.heroId === mainHero(s, 'p2').id)).toBe(false);
  });

  it('упёршись в кэп, приказов больше не отдаёт — а не сыплет `E_HERO_CAP`', () => {
    let s = rich(game2());
    const sleeping = heroesOf(s, 'p2').filter((x) => x.alive !== true);
    // Двое подняты — кэп (3 вместе с главным) выбран.
    for (const x of sleeping.slice(0, 2)) {
      s = withHero(s, x.id, { alive: true, fleetId: 'p2-1' });
    }
    expect(only(orders(s), 'hero.spawn')).toHaveLength(0);
  });

  it('героя на респаун-кулдауне не поднимает', () => {
    let s = rich(game2());
    for (const x of heroesOf(s, 'p2')) {
      if (x.alive !== true) s = withHero(s, x.id, { cooldowns: { respawn: s.time + 3_600_000 } });
    }
    expect(only(orders(s), 'hero.spawn')).toHaveLength(0);
  });

  it('ПРОТУХШИЙ `fleetId` не держит место в кэпе', () => {
    // Ядро считает активными только тех, у кого корабль ЖИВ (`activeHeroCount`); герой
    // со ссылкой на снесённый флот мёртв для кэпа, и бот обязан считать так же — иначе
    // ростер навсегда остался бы неподнятым.
    let s = rich(game2());
    const sleeping = heroesOf(s, 'p2').filter((x) => x.alive !== true);
    for (const x of sleeping.slice(0, 2)) {
      s = withHero(s, x.id, { alive: true, fleetId: 'fleet:gone' });
    }
    expect(only(orders(s), 'hero.spawn').length).toBeGreaterThan(0);
  });

  it('слабый бот ростер поднимает тоже (слабый знает то же, 2026-09-28)', () => {
    const s = atWeakTurn(rich(game2()), 'full');
    expect(only(orders(s, 'weak'), 'hero.spawn').length).toBeGreaterThan(0);
  });
});

it('не отдаёт приказ оснащения флагмана в новой партии', () => {
  expect(only(orders(rich(game2())), 'hero.install')).toEqual([]);
});

describe('AI-BAL-8 — железо корабля (`hero.install`)', () => {
  function legacyGame() {
    const s = game2();
    delete s.match.flagshipModules;
    return s;
  }
  /** Герой ВНЕ ПОЛЯ: ядро переоснащает только такого (`E_HERO_DEPLOYED`), и бот
   *  обязан отбирать так же — иначе он каждый тик отдавал бы отбиваемый приказ. */
  const docked = (s: GameState): GameState => {
    let out = s;
    for (const x of heroesOf(out, 'p2')) out = withHero(out, x.id, { fleetId: undefined });
    return out;
  };

  it('ставит модуль в свободный отсек, по одному за тик', () => {
    const s = docked(rich(legacyGame()));
    const mods = payloads<{ heroId: string; moduleId: string }>(orders(s), 'hero.install');
    expect(mods).toHaveLength(1);
    expect(data.modules[mods[0]!.moduleId]).toBeDefined();
  });

  it('уже поставленный модуль не ставится повторно', () => {
    const s = docked(rich(legacyGame()));
    const first = payloads<{ heroId: string; moduleId: string }>(orders(s), 'hero.install')[0]!;
    const staged = withHero(s, first.heroId, { modules: [first.moduleId] });
    const next = payloads<{ heroId: string; moduleId: string }>(
      orders(staged),
      'hero.install',
    )[0]!;
    expect(next.moduleId).not.toBe(first.moduleId);
  });

  it('приказ всегда адресован герою ВНЕ поля — развёрнутого редьюсер отбил бы', () => {
    // В ростере есть и поднятые, и запасные (активных ядро держит не больше трёх),
    // поэтому проверяем не «приказов нет», а КОМУ они адресованы.
    const s = rich(legacyGame());
    const mods = payloads<{ heroId: string; moduleId: string }>(orders(s), 'hero.install');
    expect(mods.length).toBeGreaterThan(0);
    for (const m of mods) {
      const hero = s.heroes![m.heroId]!;
      expect(hero.fleetId === undefined || s.fleets[hero.fleetId] === undefined).toBe(true);
    }
  });

  it('героя, которого поднимает в этот же тик, не оснащает — после подъёма он уже в поле', () => {
    // Ядро применяет приказы хода по порядку: `hero.install` после `hero.spawn` того же
    // героя получил бы `E_HERO_DEPLOYED`.
    const s = rich(legacyGame());
    const out = orders(s);
    const spawned = new Set(payloads<{ heroId: string }>(out, 'hero.spawn').map((p) => p.heroId));
    expect(spawned.size).toBeGreaterThan(0);
    for (const m of payloads<{ heroId: string }>(out, 'hero.install'))
      expect(spawned.has(m.heroId)).toBe(false);
  });

  it('маскировочное поле не ставит, даже когда другого модуля в арсенале нет (SM-4.3)', () => {
    const s = docked(rich(legacyGame()));
    const arsenal = s.players.p2!.arsenal;
    s.players.p2!.arsenal = { hulls: arsenal?.hulls ?? Object.keys(data.units), modules: ['cloak_field'] };
    const mods = payloads<{ heroId: string; moduleId: string }>(orders(s), 'hero.install');
    expect(mods.map((m) => m.moduleId)).not.toContain('cloak_field');
  });

  it('слабый бот железо ставит тоже (слабый знает то же, 2026-09-28)', () => {
    const s = atWeakTurn(docked(rich(legacyGame())), 'full');
    expect(only(orders(s, 'weak'), 'hero.install').length).toBeGreaterThan(0);
  });
});

describe('AI-BAL-8 — способности (`hero.ability`)', () => {
  /** Ставит флот главного героя в бой — единственный повод для боевых способностей. */
  function heroInBattle(s: GameState): GameState {
    const hero = mainHero(s, 'p2');
    const fleet = s.fleets[hero.fleetId!]!;
    return {
      ...s,
      battles: {
        'battle:1': {
          id: 'battle:1',
          location: fleet.location!,
          phase: 'orbital',
          sides: [
            { ref: { kind: 'fleet', fleetId: fleet.id }, owner: 'p2', role: 'attacker' as const },
            { ref: { kind: 'fleet', fleetId: 'f:foe' }, owner: 'p1', role: 'defender' as const },
          ],
          round: 2,
        },
      },
      fleets: {
        ...s.fleets,
        [fleet.id]: { ...fleet, battleId: 'battle:1' },
        'f:foe': {
          id: 'f:foe',
          owner: 'p1',
          location: fleet.location!,
          units: [{ unit: 'cruiser', count: 3 }],
          landing: [],
          traits: [],
          movement: null,
          orbit: 'near',
          battleId: 'battle:1',
        },
      },
    };
  }

  it('боевая аура кастуется, когда флот героя ДЕРЁТСЯ', () => {
    const s = heroInBattle(rich(game2()));
    const casts = payloads<{ heroId: string; abilityId: string }>(orders(s), 'hero.ability');
    const types = casts.map((c) => data.heroAbilities[c.abilityId]!.type);
    expect(types).toContain('aura');
  });

  it('без боя боевых кастов нет — аура живёт часами, а кулдаун идёт впустую', () => {
    const s = rich(game2());
    const casts = payloads<{ abilityId: string }>(orders(s), 'hero.ability');
    const types = new Set(casts.map((c) => data.heroAbilities[c.abilityId]!.type));
    expect(types.has('aura')).toBe(false);
    expect(types.has('reveal')).toBe(false);
  });

  it('кулдаун читается ТЕМ ЖЕ ключом, что ведёт гейт: rally и bulwark делят окно', () => {
    // Ключ кулдауна в ядре — по ТИПУ (`fx:aura`), а не по id способности. Знай бот это
    // неверно, он кастовал бы вторую ауру каждый тик и получал `E_COOLDOWN`.
    const s = heroInBattle(rich(game2()));
    const hero = mainHero(s, 'p2');
    const staged = withHero(s, hero.id, { cooldowns: { 'fx:aura': s.time + 3_600_000 } });
    const casts = payloads<{ abilityId: string }>(orders(staged), 'hero.ability');
    expect(casts.map((c) => data.heroAbilities[c.abilityId]!.type)).not.toContain('aura');
  });

  it('кастуется только НАДЕТАЯ способность: открытую, но снятую ядро отбило бы', () => {
    // HPR-1.2: ядро кастует то, что герой носит (`E_NOT_EQUIPPED`). Бот перебирал всё
    // открытое, и снятая аура забирала ход героя отказом вместо надетой.
    const s = heroInBattle(rich(game2()));
    const hero = mainHero(s, 'p2');
    const staged = withHero(s, hero.id, { abilities: ['rally', 'bulwark'], equipped: ['bulwark'] });
    const casts = payloads<{ heroId: string; abilityId: string }>(orders(staged), 'hero.ability')
      .filter((c) => c.heroId === hero.id);
    expect(casts.map((c) => c.abilityId)).toEqual(['bulwark']);
  });

  it('одна способность на героя за тик', () => {
    const s = heroInBattle(rich(game2()));
    const byHero = new Map<string, number>();
    for (const c of payloads<{ heroId: string }>(orders(s), 'hero.ability')) {
      byHero.set(c.heroId, (byHero.get(c.heroId) ?? 0) + 1);
    }
    expect([...byHero.values()].every((n) => n === 1)).toBe(true);
  });

  it('`recall` и маркеры `spawn_*` не кастуются вовсе', () => {
    // Отзыв выдёргивает героя с фронта ровно тогда, когда он нужнее всего; маркеры
    // вообще не кастуемы — ядро читает их наличием и ответило бы `E_NO_EFFECT`.
    const s = heroInBattle(rich(game2()));
    const casts = payloads<{ abilityId: string }>(orders(s), 'hero.ability');
    const types = casts.map((c) => data.heroAbilities[c.abilityId]!.type);
    expect(types).not.toContain('recall');
    expect(types.some((t) => t.startsWith('spawn_'))).toBe(false);
  });

  it('аннигиляция — только по миру, который бот ОСАЖДАЕТ и не может взять', () => {
    // Синергия с AI-BAL-7: размен «мир противника на мёртвый мир, богатый металлом» —
    // единственный способ, которым в матче вообще появляется `dead_world`.
    const s = rich(game2());
    const ravager = heroesOf(s, 'p2').find(
      (x) => (x.abilities ?? []).includes('annihilate'),
    )!;
    const target = Object.values(s.planets).find(p => p.kind === 'planet' &&
      !Object.values(s.capital ?? {}).includes(p.id))!.id;
    s.planets[target]!.owner = 'p1';
    const staged: GameState = {
      ...withHero(s, ravager.id, { alive: true, fleetId: 'f:siege', location: target }),
      diplomacy: { ...(s.diplomacy ?? {}), 'p1|p2': 'war' },
      fleets: {
        ...s.fleets,
        'f:siege': {
          id: 'f:siege',
          owner: 'p2',
          location: target,
          units: [{ unit: 'hero', count: 1 }],
          landing: [],
          traits: [],
          movement: null,
          orbit: 'near',
          bombarding: true,
        },
      },
    };
    const casts = payloads<{ heroId: string; abilityId: string; target?: string }>(
      orders(staged),
      'hero.ability',
    );
    const shot = casts.find((c) => data.heroAbilities[c.abilityId]!.type === 'annihilate');
    expect(shot).toBeDefined();
    expect(shot!.target).toBe(target);
    const protectedWorld = { ...staged, capital: { p1: target } };
    expect(payloads<{ abilityId: string }>(orders(protectedWorld), 'hero.ability')
      .some(c => c.abilityId === 'annihilate')).toBe(false);

    // …а тот же герой над тем же миром БЕЗ осады не стреляет: мир, который берут,
    // разрушать незачем.
    const notSieging: GameState = {
      ...staged,
      fleets: { ...staged.fleets, 'f:siege': { ...staged.fleets['f:siege']!, bombarding: false } },
    };
    expect(
      payloads<{ abilityId: string }>(orders(notSieging), 'hero.ability').some(
        (c) => data.heroAbilities[c.abilityId]!.type === 'annihilate',
      ),
    ).toBe(false);
  });

  it('слабый бот способности кастует тоже (слабый знает то же, 2026-09-28)', () => {
    const s = atWeakTurn(heroInBattle(rich(game2())), 'full');
    expect(only(orders(s, 'weak'), 'hero.ability').length).toBeGreaterThan(0);
  });
});

describe('PVR-4.7 — павший босс', () => {
  it('бот не поднимает, не оснащает и не учит босса, чья смерть окончательна', () => {
    // Босса выставляет штурм, а не ростер; погибнув, он не возвращается, и ядро отбивает
    // о нём любой приказ (`E_HERO_FALLEN`). Бот обязан это знать, иначе слал бы подъём
    // каждый тик до конца забега.
    const bossId = 'hero:p2:boss';
    const fallen: Hero = {
      id: bossId,
      owner: 'p2',
      location: homeOf(game2(), 'p2'),
      cooldowns: {},
      archetype: 'leviathan',
      abilities: [...data.heroes.leviathan!.startAbilities],
      passives: [...data.heroes.leviathan!.startPassives],
      alive: false,
    };
    // Спящих героев ростера убираем: иначе подъём упёрся бы в кэп раньше, чем дошёл до
    // босса, и сторож ниже проверял бы кэп, а не правило.
    const g = rich(game2());
    const main = mainHero(g, 'p2');
    const s0: GameState = {
      ...g,
      heroes: Object.fromEntries(
        Object.entries(g.heroes ?? {}).filter(([, x]) => x.owner !== 'p2' || x.id === main.id),
      ),
    };
    const s: GameState = { ...s0, heroes: { ...s0.heroes, [bossId]: fallen } };
    const aboutBoss = orders(s).filter(
      (a) => a.type.startsWith('hero.') && (a.payload as { heroId?: string }).heroId === bossId,
    );
    expect(aboutBoss).toEqual([]);
    // Сторож самой проверки: тот же босс ЖИВЫМ и без корабля — обычный кандидат на подъём.
    const sleeping: GameState = { ...s0, heroes: { ...s0.heroes, [bossId]: { ...fallen, alive: undefined } } };
    expect(
      payloads<{ heroId: string }>(orders(sleeping), 'hero.spawn').some((p) => p.heroId === bossId),
    ).toBe(true);
  });
});

describe('AI-BAL-8 — инвариант #1 цел', () => {
  it('решение — чистая функция состояния: повтор даёт тот же набор приказов', () => {
    const s = rich(game2());
    const shape = (st: GameState): string =>
      JSON.stringify(orders(st).map((a) => [a.type, a.payload]));
    expect(shape(s)).toBe(shape(s));
  });

  it('поток ядра не двигается и ростер не мутируется', () => {
    const s = rich(game2());
    const rng = JSON.stringify(s.rng);
    const heroes = JSON.stringify(s.heroes);
    orders(s);
    expect(JSON.stringify(s.rng)).toBe(rng);
    expect(JSON.stringify(s.heroes)).toBe(heroes);
  });
});
