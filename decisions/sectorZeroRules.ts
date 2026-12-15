/**
 * Правила профиля Sector Zero, которые нужны не только самому профилю, но и витрине
 * (`sectorZeroShop.ts`), жетонам героев (`heroTokens.ts`) и найму (`heroRecruits.ts`).
 *
 * Лист без значимых импортов из соседей — так он рвёт круг импорта: профиль зовёт витрину
 * и жетоны, а те раньше тянули эти правила обратно из `sectorZeroProgress.ts` (SLIM-7).
 * Публичные имена `sectorZeroProgress.ts` по-прежнему реэкспортирует.
 */
import type { GameData } from '../packages/shared-core/src/index';
import type { SectorHero, SectorZeroProgress } from './sectorZeroProgress';

/** Множитель награды за забег, переведённый в Варранты (§2 роадмапа экономики: вторая
 *  половина награды). **v0**: забег с четырьмя волнами и победой даёт 40 ⌖, первая звезда
 *  стоит 20, полная лестница одного модуля — 695. Числа калибруются телеметрией. */
export const WARRANTS_PER_REWARD = 5;

/** Варранты последнего засчитанного забега — вся сумма, с уничтоженными. Итог без разбивки
 *  (засчитан до неё) — по старому правилу, от данных. */
export function lastRunWarrants(progress: SectorZeroProgress): number {
  return progress.lastRun?.attempt === progress.settledThrough
    ? progress.lastRun.warrants
    : progress.lastReward * WARRANTS_PER_REWARD;
}

/** Герой, только что пришедший в отряд: первая ступень, с одной стартовой
 *  способностью (призывы — не в счёт). Один рецепт на все пути прихода: стартовый герой,
 *  покупка за данные и награда за главу (`heroRecruits.ts`). */
export function newSectorHero(id: string, data: GameData): SectorHero {
  return {
    level: 1,
    equipped: (data.heroes[id]?.startAbilities ?? [])
      .filter((key) => !data.heroAbilities[key]?.type.startsWith('spawn_'))
      .slice(0, 1),
  };
}

/** Сколько раз в сутки витрину можно обновить за ролик — резолюция владельца (§0.7
 *  роадмапа экономики): «1 раз в сутки + 1 раз за рекламу». */
export const SHOP_AD_REFRESHES_PER_DAY = 1;

/**
 * Запись таблицы по id — только СОБСТВЕННЫЙ ключ (AUD-30). `data.modules['constructor']`
 * находит не запись каталога, а наследство `Object.prototype`, и профиль из `localStorage`
 * или облака принимал такие «модули» и «героев»: «Новый забег» падал на
 * `selectedHero: "constructor"`, Мастерская — на модуле `constructor`, а действие с id
 * `__proto__` дописывало поле прямо в `Object.prototype` — все объекты игры получали
 * `level: NaN`. `hasOwnProperty.call`, а не `Object.hasOwn`: клиент идёт и в старые WebView.
 */
export function own<T>(table: Readonly<Record<string, T>>, id: unknown): T | undefined {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(table, id)
    ? table[id]
    : undefined;
}
