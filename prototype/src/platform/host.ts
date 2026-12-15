/**
 * Хост площадки (`YAG-1.1b`) — единственное место, где решается, НА ЧЁМ мы запущены.
 *
 * Почему это отдельный модуль, а не пара строк в `main.ts`. Адаптеров уже два, и выбор
 * между ними — не «какая площадка», а «поднялся ли её лоадер». Разница существенная:
 * проверка по имени площадки ломается на второй и врёт на первой же, где возможность
 * выключена настройкой (шапка {@link ./types}). Поэтому здесь нет ни одного сравнения
 * с именем — есть только вопрос «дал ли нам кто-то работающий `ysdk`».
 *
 * ## SDK приезжает из РАЗМЕТКИ, а не из графа импортов
 *
 * Требование площадки 1.19.1: лоадер подключается тегом `<script async src="/sdk.js">`
 * строго так, как указано в документации, и модерация отдельно смотрит его версию на
 * debug-панели (`IT` — верный, `IF` — старый). Импорт npm-пакета вместо тега — это другой
 * лоадер и прямой отказ. Поэтому тег живёт в `prototype/build.mjs`, а сюда приходит уже
 * поднятый глобальный объект; тест-сторож рядом падает, если в этом файле появится импорт
 * SDK. Побочная выгода: хост тестируется без сети и без браузера.
 *
 * ## Любой сбой чужого SDK = веб-адаптер, а не сломанная загрузка
 *
 * `init()` может отклониться, бросить синхронно, вернуть мусор, вовсе отсутствовать — или
 * НЕ ОТВЕТИТЬ (AUD-33: без срока игра так и стояла на экране загрузки, `ready()` площадке
 * не уходил никогда). Ни один из этих случаев не должен стоить игроку запуска игры: во
 * всех мы отдаём `createWebPlatform`, у которого реклама и покупки честно `unavailable`.
 * Это тот же fail-secure, что в ядре: ошибка → отказ в возможности, никогда не молчаливый
 * проход.
 */
import { createWebPlatform, type WebPlatformOptions } from './web';
import { createYandexPlatform, type YandexSdk } from './yandex';
import type { GamePlatform } from './types';

/**
 * Разметка жизненного цикла — то, чего нет у веб-фолбэка.
 *
 * Объявлена ЗДЕСЬ, а не импортируется из `yandex.ts`, ради той же границы, что держат
 * capability-флаги: игровому коду незачем знать имя площадки даже в типах. Методы
 * опциональны на стороне вызывающего (`host.ready?.()`), поэтому «площадки нет» — это
 * не ветка `if`, а просто отсутствие метода.
 */
export interface PlatformHost {
  /** Игрок может начать играть. Ровно один раз за сессию (требование 1.19). */
  ready(): void;
  gameplayStart(): void;
  gameplayStop(): void;
  onPlatformPause(listener: (paused: boolean) => void): () => void;
  /** Кнопка «назад» площадки (`YAG-6.4`). */
  onHistoryBack(listener: () => void): () => void;
  /** Игрок выходит из игры (`YAG-6.4`). */
  onExit(listener: () => void): () => void;
}

/** Глобальный объект, который кладёт тег лоадера. Своё описание, а не зависимость. */
export interface YaGamesGlobal {
  init?: (opts?: { signed?: boolean }) => Promise<unknown>;
}

export interface PlatformHostOptions {
  /** Дев-сборка поднимает управляемую симуляцию рекламы и покупок (см. `web.ts`). */
  simulate: boolean;
  /** Лоадер. В браузере — `window.YaGames`; в тестах подставляется руками. */
  yaGames?: YaGamesGlobal;
  /** Куда сообщать о сбоях чужого SDK. Молчать нельзя, падать — тем более. */
  onSdkError?: (where: string, error: unknown) => void;
  /** Сток аналитики веб-адаптера (PTM-1.1). Адаптер площадки шлёт события ей самой. */
  sink?: WebPlatformOptions['sink'];
  analyticsEnabled?: boolean;
}

/**
 * Сколько ждать `YaGames.init()` после того, как лоадер уже поднялся (AUD-33). Щедро: у
 * живого SDK это доли секунды, а поздний ответ после срока уже не нужен — игра запущена
 * веб-адаптером и живёт без рекламы и облака до перезагрузки.
 */
export const SDK_INIT_TIMEOUT_MS = 10_000;

/**
 * Поднять площадку. Всегда резолвится — отказ площадки это тоже рабочий исход.
 */
export async function createPlatform(options: PlatformHostOptions): Promise<GamePlatform> {
  const fallback = (): GamePlatform =>
    createWebPlatform({ simulate: options.simulate, analyticsEnabled: options.analyticsEnabled, ...(options.sink ? { sink: options.sink } : {}) });
  const loader = options.yaGames;
  // Нет тега, старый лоадер без `init`, чужая страница — всё это не ошибка, а просто
  // «мы не на площадке». Сообщать хозяину не о чем, поэтому и не сообщаем.
  if (typeof loader?.init !== 'function') return fallback();
  let stop: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<'late'>((resolve) => {
      stop = setTimeout(() => resolve('late'), SDK_INIT_TIMEOUT_MS);
    });
    const sdk = (await Promise.race([loader.init(), late])) as YandexSdk | null | 'late';
    if (sdk === 'late') {
      options.onSdkError?.('init', new Error('E_SDK_INIT_TIMEOUT'));
      return fallback();
    }
    if (!sdk || typeof sdk !== 'object') return fallback();
    return createYandexPlatform(sdk, { onSdkError: options.onSdkError });
  } catch (error) {
    options.onSdkError?.('init', error);
    return fallback();
  } finally {
    clearTimeout(stop);
  }
}

/**
 * Шов между хостом и игрой.
 *
 * `main.ts` — модуль верхнего уровня без top-level await (сборка идёт в `iife`/es2020,
 * где его попросту нет), поэтому площадку нельзя «дождаться» внутри игры. Вместо этого
 * её поднимает `bootstrap.ts` ДО динамического импорта игры и кладёт сюда. Значение по
 * умолчанию — рабочий веб-адаптер, а не `null`: даже если подстановки не случилось (тест,
 * прямой импорт модуля), игра получает площадку, которая всё умеет отвечать `unavailable`.
 */
let current: GamePlatform = createWebPlatform({ simulate: false });

export function setPlatform(platform: GamePlatform): void {
  current = platform;
}

export function getPlatform(): GamePlatform {
  return current;
}

/**
 * Флаги площадки (`YAG-6.3`), прочитанные до импорта игры. Каталог (`gameData.ts`)
 * собирается один раз при импорте и берёт их отсюда. По умолчанию пусто — числа поставки.
 */
let remoteFlags: Record<string, string> = {};

export function setRemoteFlags(flags: Record<string, string>): void {
  remoteFlags = flags;
}

export function getRemoteFlags(): Record<string, string> {
  return remoteFlags;
}
