import { RARITIES, type GameData, type Rarity } from '../packages/shared-core/src/index';
import { hashUnit, type ForgeLadder } from './sectorZeroForge';

/**
 * Редкость модуля в профиле Sector Zero (SZE-5.2, решение владельца 2026-09-24).
 *
 * 1. **Редкость поднимается за чертёж и 3 дубля.** Чертёж — той ступени, НА КОТОРУЮ
 *    поднимаешь (мифический чертёж делает уникальный модуль мифическим); дубли — копии
 *    этого же модуля. Легендарный — вершина, выше не поднимается.
 * 2. **Редкость решает потолок звёзд.** Звёзды остались своей осью (Мастерская,
 *    Варранты, шанс и гарантия), но у простого модуля их до 3, у легендарного до 6 —
 *    `capByRarity` в данных. Звёзды, заточенные ДО появления потолков, не отнимаются:
 *    дальше они просто не растут.
 * 3. **Базовая ступень — из каталога.** Профиль хранит только ПОДНЯТУЮ ступень; нет
 *    записи — модуль той редкости, с какой он объявлен в данных.
 */

/** Сколько дублей съедает одно повышение. */
export const RARITY_COPIES = 3;

/** Ступень выше `r`, либо null — это вершина. */
export function nextRarity(r: Rarity): Rarity | null {
  return RARITIES[RARITIES.indexOf(r) + 1] ?? null;
}

interface RarityProfile {
  modules: readonly string[];
  moduleRarity: Readonly<Record<string, string>>;
  moduleCopies: Readonly<Record<string, number>>;
  blueprints: Readonly<Record<string, number>>;
}

/** Текущая редкость модуля: поднятая в профиле, иначе базовая из каталога (правило 3). */
export function profileRarity(
  p: Pick<RarityProfile, 'moduleRarity'>,
  id: string,
  data: GameData,
): Rarity {
  const base: Rarity = data.modules[id]?.rarity ?? 'simple';
  const raised = p.moduleRarity[id] as Rarity | undefined;
  return raised !== undefined && RARITIES.indexOf(raised) > RARITIES.indexOf(base) ? raised : base;
}

export type RaiseRefusal = 'E_RARITY_LOCKED' | 'E_RARITY_TOP' | 'E_NO_BLUEPRINT' | 'E_NO_COPIES';

/** Что нужно для следующей ступени и чего не хватает — одно вычисление на экран и на действие. */
export interface RaiseCheck {
  from: Rarity;
  to: Rarity | null;
  blueprints: number;
  copies: number;
  can: boolean;
  reason: RaiseRefusal | null;
}

export function raiseCheck(p: RarityProfile, id: string, data: GameData): RaiseCheck {
  const from = profileRarity(p, id, data);
  const to = nextRarity(from);
  const blueprints = to ? (p.blueprints[to] ?? 0) : 0;
  const copies = p.moduleCopies[id] ?? 0;
  const reason: RaiseRefusal | null =
    !data.modules[id] || !p.modules.includes(id)
      ? 'E_RARITY_LOCKED'
      : !to
        ? 'E_RARITY_TOP'
        : blueprints < 1
          ? 'E_NO_BLUEPRINT'
          : copies < RARITY_COPIES
            ? 'E_NO_COPIES'
            : null;
  return { from, to, blueprints, copies, can: reason === null, reason };
}

/**
 * Предлагать ли в карточке модуля подъём редкости (решение владельца 2026-09-25: Мастерская
 * переехала в «Корабли»). Только когда на руках чертёж СЛЕДУЮЩЕЙ ступени: без него блок
 * звал бы к тому, на что пути нет, и висел бы в каждой карточке. Дублей может не хватать —
 * счёт «дубли 1/3» и показывает, что копить.
 */
export function rarityOffered(p: RarityProfile, id: string, data: GameData): boolean {
  const check = raiseCheck(p, id, data);
  return check.reason !== 'E_RARITY_LOCKED' && check.to !== null && check.blueprints >= 1;
}

/** Общая лестница заточки вместе с потолками по редкости (`data.sectorZeroStars`). */
export type RarityLadder = ForgeLadder & { capByRarity?: Partial<Record<Rarity, number>> };

/** Лестница заточки КОНКРЕТНОГО модуля: общая, но с потолком его редкости (правило 2). */
export function moduleLadder(ladder: RarityLadder, rarity: Rarity): ForgeLadder {
  const own = ladder.capByRarity?.[rarity];
  return own === undefined ? ladder : { ...ladder, cap: Math.min(ladder.cap, own) };
}

/* ── Откуда дубли и чертежи (SZE-5.3) ─────────────────────────────────────────────── */

/**
 * Добыча итогов забега. Числа — **v0** для плейтеста.
 *
 * 4. **Дубли — за сам забег и за задачи.** 1 дубль за забег, ещё 1 за победу и по 1 за
 *    каждую задачу главы, закрытую ВПЕРВЫЕ. Дубль «за сам забег» наверняка — у победы и у
 *    забега, дожившего до последней волны; сданный раньше даёт его с шансом по доле
 *    пришедших волн ({@link lootShare}). Какой модуль продублирован — бросок из открытых
 *    игроком: дубль того, чего у игрока нет, поднимать было бы нечем.
 * 5. **Чертёж — редкий.** Шанс 25% за победу и 8% за поражение (умноженные на долю
 *    пройденных волн); ступень чаще уникальная, реже мифическая, совсем редко легендарная.
 *    Первая победа в главе даёт чертёж ГАРАНТИРОВАННО — ступень растёт к эпицентру.
 * 6. **Бросок детерминирован**: ключ — сид профиля и номер попытки, тот же хеш, что у
 *    заточки. Перезагрузка страницы итог не перекатывает.
 */
export const RUN_COPIES = { run: 1, win: 1, perTask: 1 } as const;
export const BLUEPRINT_CHANCE = { won: 0.25, lost: 0.08 } as const;
export const BLUEPRINT_TIERS: readonly (readonly [Rarity, number])[] = [
  ['unique', 0.7],
  ['mythic', 0.25],
  ['legendary', 0.05],
];

/** Добыча одного забега: дубли по модулям, чертежи по ступеням и жетоны героя
 *  (`heroTokens.ts`; нет — итог до жетонов). */
export interface RunLoot {
  copies: Record<string, number>;
  blueprints: Record<string, number>;
  heroTokens?: Record<string, number>;
}

/**
 * Доля пройденного забега для добычи «за сам забег» — дубля, жетона героя и шанса чертежа
 * при поражении (баг-репорт владельца 2026-09-28: сдача сразу после первой волны по кругу
 * приносила в разы больше дублей и жетонов, чем честная игра). Не передана — весь забег;
 * мусор — ноль: битый счёт не платит.
 */
export function lootShare(share: number | undefined): number {
  if (share === undefined) return 1;
  return Number.isFinite(share) ? Math.min(1, Math.max(0, share)) : 0;
}

/** Гарантированный чертёж за первую победу в главе `index`: к эпицентру — ступень выше. */
export function chapterBlueprint(index: number): Rarity | null {
  if (!Number.isInteger(index) || index < 0) return null;
  return index === 0 ? 'unique' : index === 1 ? 'mythic' : 'legendary';
}

/**
 * Добыча забега — чистый бросок от ключа.
 *
 * ⚠️ В ключе обязателен `outcome` — отпечаток итогового мира забега (AUD-26). Сид профиля
 * лежит у игрока открытым текстом, хеш — в бандле, а номер попытки проматывается даром:
 * «Новый забег → Заменить» бросает попытку незасчитанной. Ключ «сид + номер» позволял
 * посчитать заранее, какой номер принесёт легендарный чертёж, и промотать до него. Итог
 * мира до конца забега не знает никто, а после конца забег засчитывается ровно один раз
 * (`settleSectorZeroRun`), поэтому перебрать броски нельзя ни так, ни перезагрузкой. Тот же
 * класс, что закрыт поимёнными счётчиками у Мастерской (`SectorZeroProgress.forgeTries`).
 */
export function runLoot(input: {
  seed: string;
  attempt: number;
  modules: readonly string[];
  won: boolean;
  /** Доля пройденного забега ({@link lootShare}): 1 — дубль «за забег» наверняка. */
  share?: number;
  /** One existing victory copy can follow a player's choice. */
  priority?: string;
  newTasks: number;
  firstWinBlueprint: Rarity | null;
  /** Отпечаток итогового мира (`hashState`): один и тот же у живого мира и у его снимка. */
  outcome: string;
}): RunLoot {
  const key = `${input.seed}\u0000${input.attempt}\u0000${input.outcome}\u0000`;
  const copies: Record<string, number> = {};
  const share = lootShare(input.share);
  const count =
    (hashUnit(`${key}run`) < share ? RUN_COPIES.run : 0) +
    (input.won ? RUN_COPIES.win : 0) +
    Math.max(0, input.newTasks) * RUN_COPIES.perTask;
  if (input.modules.length > 0)
    for (let i = 0; i < count; i++) {
      const id =
        i===0 && input.won && input.priority && input.modules.includes(input.priority)
        ? input.priority : input.modules[Math.floor(hashUnit(`${key}copy\u0000${i}`) * input.modules.length)]!;
      copies[id] = (copies[id] ?? 0) + 1;
    }
  const blueprints: Record<string, number> = {};
  const add = (r: Rarity): void => {
    blueprints[r] = (blueprints[r] ?? 0) + 1;
  };
  if (input.firstWinBlueprint) add(input.firstWinBlueprint);
  if (
    hashUnit(`${key}blueprint`) <
    (input.won ? BLUEPRINT_CHANCE.won : BLUEPRINT_CHANCE.lost) * share
  ) {
    let roll = hashUnit(`${key}tier`);
    const tier = BLUEPRINT_TIERS.find(([, w]) => (roll -= w) < 0)?.[0] ?? 'unique';
    add(tier);
  }
  return { copies, blueprints };
}

/** Сложить добычу в счётчики профиля (новые объекты, входы не трогаются). */
export function addLoot<
  T extends { moduleCopies: Record<string, number>; blueprints: Record<string, number> },
>(p: T, loot: RunLoot): Pick<T, 'moduleCopies' | 'blueprints'> {
  const moduleCopies = { ...p.moduleCopies };
  for (const [id, n] of Object.entries(loot.copies)) moduleCopies[id] = (moduleCopies[id] ?? 0) + n;
  const blueprints = { ...p.blueprints };
  for (const [r, n] of Object.entries(loot.blueprints)) blueprints[r] = (blueprints[r] ?? 0) + n;
  return { moduleCopies, blueprints };
}
