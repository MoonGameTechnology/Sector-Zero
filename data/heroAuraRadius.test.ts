/**
 * РАДИУС АУР ГЕРОЯ (HERO-AURA-R).
 *
 * Обе ауры (`rally`, `bulwark`) стоят на 1/16 карты: аура работает в том бою, где герой
 * стоит сам. Ступени шире покупались деревом навыков, а дерево снято (HPR-1.7.1), так
 * что база — это и есть радиус ауры.
 *
 * Число выбрано ОТ КАРТЫ, а не на глаз, и именно это здесь и сторожится: радиус, который
 * вдруг накроет соседа, в JSON выглядит так же безобидно, как прежний.
 */
import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  type Action,
  type ApplyResult,
  type Context,
  type Fleet,
  type GameState,
  type Hero,
  type Planet,
  type Player,
  createKernel,
  heroModule,
  heroEffectsModule,
} from '../packages/shared-core/src/index';
import { shippedGameData } from './bundle';
import skirmish from './maps/skirmish-1.json';
import avaDuel from './maps/ava-duel-1.json';
import ava2v2 from './maps/ava-2v2-1.json';
import pve from './maps/pve-1.json';

const data = shippedGameData();

/** Число решения владельца — здесь оно ПРИБИТО: правка каталога обязана осознанно
 *  пройти через этот тест, а не проехать мимо. */
const BASE = 42;

const auras = ['rally', 'bulwark'] as const;

describe('радиус аур — каталог (HERO-AURA-R)', () => {
  it.each(auras)('аура «%s» ставится на базовом радиусе', (id) => {
    expect(data.heroAbilities[id]!.params.radius).toBe(BASE);
  });
});

/** Расстояния между узлами карты — то, обо что радиус и меряется. */
function spans(map: {
  sectors: Record<string, { position?: { x: number; y: number } }>;
}): number[] {
  const pts = Object.values(map.sectors)
    .map((s) => s.position)
    .filter((p): p is { x: number; y: number } => p !== undefined);
  const out: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      out.push(Math.hypot(pts[i]!.x - pts[j]!.x, pts[i]!.y - pts[j]!.y));
    }
  }
  return out.sort((a, b) => a - b);
}

const maps = {
  'skirmish-1': skirmish,
  'ava-duel-1': avaDuel,
  'ava-2v2-1': ava2v2,
  'pve-1': pve,
};

/** Сколько ПАР узлов карты попадает в круг радиуса `r`. */
const reach = (map: Parameters<typeof spans>[0], r: number): number =>
  spans(map).filter((d) => d <= r).length;

describe('радиус аур — сверка с картами (HERO-AURA-R)', () => {
  it.each(Object.entries(maps))('на карте %s аура не достаёт до соседа', (_id, map) => {
    for (const id of auras) expect(reach(map, data.heroAbilities[id]!.params.radius as number)).toBe(0);
  });
});

describe('радиус ПАССИВНЫХ аур (HERO-PASS-R)', () => {
  // Пассивки — второй, всегда включённый носитель того же обещания «позиция героя решает».
  // Активные ауры опустили до 42 (HERO-AURA-R), а пассивки остались на 300 — почти
  // полкарты, — и обещание для них было неправдой. Теперь база общая.
  const near = Object.entries(data.heroPassives).filter(([, def]) => def.scope === 'ownFleetsNear');

  it('каждая пассивка «рядом» стоит на базе аур или ближе', () => {
    expect(near.length).toBeGreaterThan(0);
    for (const [id, def] of near) {
      expect(def.params.radius, `пассивка ${id}`).toBeLessThanOrEqual(BASE);
    }
  });

  it.each(Object.entries(maps))('на карте %s пассивка не достаёт до соседа', (_id, map) => {
    // Тот же замер, что у активных аур: круг не накрывает НИ ОДНОЙ пары узлов, то есть
    // работает только там, где герой стоит сам.
    for (const [, def] of near) expect(reach(map, def.params.radius)).toBe(0);
  });
});

const ctx = (now = 0): Context => ({ now, data });
const act = (type: string, payload: unknown, seq = 1): Action => ({
  id: `s:p1:${seq}`,
  type,
  playerId: 'p1',
  payload,
  issuedAt: 0,
});
function ok(r: ApplyResult): ApplyResult & { ok: true } {
  if (!r.ok) throw new Error(`apply failed: ${r.code}`);
  return r;
}

const kernel = createKernel([heroModule, heroEffectsModule]);

function world(): GameState {
  const s = createInitialState({ seed: 'aura', version: { data: data.version, manifest: '1' } });
  const at = (id: string, x: number): Planet => ({
    id,
    owner: 'p1',
    position: { x, y: 0 },
    links: [],
    kind: 'planet',
    resources: {},
    buildings: [],
    garrison: [],
    traits: [],
  });
  const fleet: Fleet = {
    id: 'f1',
    owner: 'p1',
    location: 'H',
    movement: null,
    units: [{ unit: 'hero', count: 1 }],
    traits: [],
  };
  const hero: Hero = {
    id: 'hero:p1:1',
    owner: 'p1',
    archetype: 'commander',
    location: 'H',
    home: 'H',
    cooldowns: {},
    alive: true,
    fleetId: 'f1',
    abilities: ['rally'],
  };
  const player: Player = {
    id: 'p1',
    name: 'p1',
    faction: 'x',
    status: 'active',
    resources: { credits: 5000, metal: 5000 },
    technologies: { completed: [] },
  };
  return {
    ...s,
    players: { p1: player },
    planets: { H: at('H', 0) },
    fleets: { f1: fleet },
    heroes: { 'hero:p1:1': hero },
  };
}

/** Радиус ауры, которую герой РЕАЛЬНО поставил (событие `hero.aura`). */
function castRadius(state: GameState, now = 0): number {
  const cast = act('hero.ability', { heroId: 'hero:p1:1', abilityId: 'rally' }, 9);
  const r = ok(kernel.applyAction(state, cast, ctx(now)));
  const ev = r.events.find((e) => e.type === 'hero.aura');
  return (ev?.payload as { radius: number }).radius;
}

describe('радиус аур — поведение на шипнутом каталоге (HERO-AURA-R)', () => {
  it('аура ставится базовым радиусом', () => {
    expect(castRadius(world())).toBe(BASE);
  });
});
