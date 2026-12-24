/**
 * Контракт площадки (`YAG-1.1a`) — граница, за которую игровой код не заглядывает.
 *
 * Правило одной строкой: игра зовёт `platform.ads.showRewardedAd(...)`, а НЕ `YaGames`.
 * Какой SDK и каким способом выполнит запрос — дело адаптера (`platform-adapters.md`).
 *
 * ## Почему решения принимаются по capability, а не по имени площадки
 *
 * «Не все платформы имеют одинаковые возможности. Нельзя разбрасывать по UI проверки вида
 * `if (platform === 'yandex')`» — прямая цитата контракта. Проверка по имени ломается на
 * второй площадке и врёт на первой же, где возможность выключена настройкой. Поэтому UI
 * спрашивает {@link PlatformCapabilities}, и только её.
 *
 * ## Три исхода, а не два
 *
 * У рекламы и покупки исходов ТРИ: получилось, игрок отказался, площадка не умеет. Свести
 * их к `boolean` — значит потерять разницу между «не захотел» и «здесь этого нет», а она
 * продуктовая: в первом случае кнопка остаётся, во втором её не должно быть вовсе.
 * Отсутствие рекламы — нормальное состояние, а не поломка игрового цикла.
 */
import { TELEMETRY_EVENTS } from '../../../packages/protocol/src/telemetry';

/** Что умеет площадка. UI принимает решения по этим флагам, а не по её названию. */
export interface PlatformCapabilities {
  auth: boolean;
  /** Облачный сейв ВОШЕДШЕГО игрока (`YAG-2.2`). Гость живёт локально (`YAG-1.4`): флаг
   *  говорит, что облако есть у площадки, а есть ли оно у ЭТОГО игрока — `auth.player()`. */
  cloudSave: boolean;
  rewardedAds: boolean;
  interstitialAds: boolean;
  iap: boolean;
  analytics: boolean;
}

/** Исход операции площадки. `unavailable` — площадка не умеет или SDK не поднялся;
 *  `cancelled` — игрок отказался сам. Различать обязательно (см. шапку). */
export type PlatformOutcome = 'ok' | 'cancelled' | 'unavailable';

export interface RewardedAdResult {
  status: PlatformOutcome;
}
export interface InterstitialResult {
  status: PlatformOutcome;
}

/** Игрок площадки в НАШИХ терминах — platform-specific объект наружу не протаскивается. */
export interface PlatformPlayer {
  id: string;
  displayName?: string;
  authenticated: boolean;
}

export interface StoreOffer {
  productId: string;
  price: string;
  amount: number;
}

export interface PlatformPurchase {
  amount?: number;
  status: PlatformOutcome;
  /** Наш внутренний product id, а не id площадки: маппинг — дело адаптера. */
  productId?: string;
  /** Нормализованная квитанция, если площадка её даёт. Проверяет её сервер, не клиент. */
  receipt?: string;
}

/** Исход входа: что вышло и кто играет ПОСЛЕ попытки (вошёл — уже новый игрок). */
export interface PlatformSignIn {
  status: PlatformOutcome;
  player: PlatformPlayer;
}

export interface PlatformAuth {
  player(): Promise<PlatformPlayer>;
  /** Можно ли предложить вход ЗДЕСЬ. `false` — кнопки быть не должно (capability-правило). */
  canSignIn: boolean;
  /** Открыть окно входа площадки — только по нажатию игрока (требование 1.2.1). Отказ
   *  игрока — `cancelled`, а не ошибка; «здесь входа нет» — `unavailable`. */
  signIn(): Promise<PlatformSignIn>;
  /** Optional browser account controls; SDKs without logout keep their existing UI. */
  current?(): PlatformPlayer | null;
  signOut?(): Promise<PlatformOutcome>;
}

/** Загрузка/сохранение метапрогресса. Формат наш; квоты и ретраи — забота адаптера. */
export interface PlatformSave {
  /** `null` — сохранения нет или облака у этого игрока нет (гость). */
  load(): Promise<string | null>;
  /** Промис не отклоняется: облако — копия, сбой не роняет то, что его вызвало.
   *  `flush` — страница уходит: отправить сейчас, а не в ближайшее окно квоты. */
  save(snapshot: string, options?: { flush?: boolean }): Promise<void>;
  /** Примет ли площадка этот снимок по размеру. Нет метода — лимита нет (локальное
   *  хранилище). Хост спрашивает ДО записи (AUD-24): не влезший мир забега уходит из
   *  конверта, а профиль всё равно доезжает. */
  fits?(snapshot: string): boolean;
  status?(): CloudSaveStatus;
  subscribe?(listener: () => void): () => void;
}

export type CloudSaveStatus = 'synced' | 'saving' | 'offline' | 'conflict' | 'expired';

export interface PlatformAds {
  /** Награду выдаёт ИГРА и только после `status: 'ok'` — SDK мету не трогает. */
  showRewardedAd(request: { placement: string }): Promise<RewardedAdResult>;
  showInterstitial(request: { placement: string }): Promise<InterstitialResult>;
}

export interface PlatformIAP {
  offer?(): Promise<StoreOffer | null>;
  acknowledge?(receipt: string): Promise<boolean>;
  catalog(): Promise<string[]>;
  purchase(productId: string): Promise<PlatformPurchase>;
  restore(): Promise<PlatformPurchase[]>;
}

/** Словарь продуктовых событий — НАШ, общий для всех площадок: иначе воронки с разных
 *  площадок не сравнить. Куда и в каком формате их отправить, решает адаптер. Объявлен в
 *  `@void/protocol` (PTM-1.1): тот же список принимает приёмник сервера. */
export const PLATFORM_EVENTS = TELEMETRY_EVENTS;
export type PlatformEvent = (typeof PLATFORM_EVENTS)[number];

export interface PlatformAnalytics {
  emit(event: PlatformEvent, props?: Record<string, string | number | boolean>): void;
}

/**
 * Удалённые флаги площадки (`YAG-6.3`) — сырые строки, как их задали в консоли. Что из них
 * можно применить, решает `decisions/remoteBalance.ts`, а не адаптер. Промис не
 * отклоняется: нет флагов, SDK упал или молчит — пустой объект, и игра идёт на числах
 * поставки.
 */
export interface PlatformConfig {
  flags(): Promise<Record<string, string>>;
}

/** Площадка целиком. */
export interface GamePlatform {
  capabilities: PlatformCapabilities;
  /** Язык игрока, как его сообщила площадка: код ISO 639-1, возможно с регионом. Сырой —
   *  интеграция сама решает, использовать ли подсказку. Первый запуск игры всегда английский
   *  и от этого поля не зависит. */
  language?: string;
  auth: PlatformAuth;
  save: PlatformSave;
  ads: PlatformAds;
  iap: PlatformIAP;
  analytics: PlatformAnalytics;
  config: PlatformConfig;
}
