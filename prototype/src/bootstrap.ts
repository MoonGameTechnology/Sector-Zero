import { embeddedPlayer } from './platform/android';
import { installCollectionArt } from './installCollectionArt';
import { preferPhonePortrait } from './phonePortrait';
// Entry labels must not depend on game/map initialization reaching the welcome
// handlers. esbuild keeps this dynamic import inside the self-contained bundle;
// no network request is needed to start the game, including in the APK.
import {
  localizeStaticDom,
  LOCALE,
  LOCALE_LABEL,
  registerMessages,
  suggestLocale,
} from '../../localization/runtime';
import { platformLocale } from '../../decisions/platformLocale';
import { currentBuild } from './updater';
import {
  createPlatform,
  getPlatform,
  setPlatform,
  setRemoteFlags,
  type PlatformHost,
  type YaGamesGlobal,
} from './platform/host';
import { sdkLoaderPresent } from './platform/sdkWait';
import { loadLocaleAsset } from './platform/localeAsset';
import { measureViewport } from './viewport';
import { createBrowserTelemetrySink } from './platform/telemetrySink';
import { createErrorReporter, installErrorReporter } from './platform/errorReporter';
import { telemetryTarget } from '../../decisions/telemetryEndpoint';
import { appLoadedProps } from '../../decisions/sessionAnalytics';
import { anyToken } from '../../decisions/sessionStore';
import { DEV_NOTICE_KEY, devNoticeAckValue, needsDevNotice } from '../../decisions/devNotice';
import { readRaw, writeRaw } from './prefs';
import { createCloudflarePlatform } from './platform/cloudflare';

/** Сборка игрока (esbuild define). Дев-сборке нужна симуляция рекламы и покупок. */
declare const __PLAYER_BUILD__: boolean;
declare const __SECTOR_ZERO_ONLY__: boolean;
declare const __CLOUDFLARE__: boolean | undefined;
/** Архив площадки (esbuild define, см. `main.ts`). Здесь он решает одно: тексты едут
 *  файлом одного языка (`YAG-1.1d`), а не лежат в бандле. */
declare const __EXTERNAL_LOCALES__: boolean;

/** Статическая разметка и подпись переключателя — на текущем языке рантайма. */
function labelStaticDom(): void {
  localizeStaticDom();
  const language = document.getElementById('clang');
  if (language) language.textContent = LOCALE_LABEL[LOCALE] + ' ▾';
}

/** Архив площадки: скачать тексты языка, на котором игра запустится, и подписать ими
 *  разметку. До этого текстов нет вовсе — подпись раньше показала бы игроку ключи. */
async function loadActiveLocale(): Promise<void> {
  registerMessages(LOCALE, await loadLocaleAsset(LOCALE));
  labelStaticDom();
}

document.body.classList.add('app-starting');
preferPhonePortrait();
// Prevent navigation from regular forms. A native dialog submission only closes
// the modal. Cancelling it leaves the whole game underneath inert.
document.addEventListener('submit', (event) => {
  if (!(event.target instanceof HTMLFormElement && event.target.method === 'dialog')) event.preventDefault();
});
installCollectionArt(document.documentElement.style);
// The standalone store edition starts in the device language. Saved choices take precedence.
if (document.getElementById('sz-data')) {
  const language = platformLocale(navigator.language);
  if (language) suggestLocale(language);
}
if (!__EXTERNAL_LOCALES__) labelStaticDom();

/**
 * BOOT-1 — первый кадр сразу в новом виде (заказ владельца: «убрать вспышку старого
 * интерфейса при заходе на сайт»).
 *
 * Вид консоли включает класс `holo-ui`, а ставит его кадровый цикл игры
 * (`holographicUi.sync`) — то есть после загрузки всей игры. До того браузер успевал
 * нарисовать разметку в прежнем виде: замер, 1440×900 — старый вход с 157 до 360 мс, потом
 * новый. Поэтому страница рождается под покровом (`app-booting` в разметке), а здесь, в
 * первом же синхронном шаге скрипта, получает классы консоли по ТОМУ ЖЕ правилу, что у
 * цикла (`supportsHolography` = не телефонный вьюпорт), и только потом открывается.
 * Цикл дальше ведёт эти классы сам, при повороте и ресайзе.
 */
function revealBoot(): void {
  const holo = !measureViewport().mobile;
  document.body.classList.toggle('holo-available', holo);
  document.body.classList.toggle('holo-ui', holo);
  document.body.classList.remove('app-booting');
  offerDevNotice();
}

/**
 * Окно «игра в разработке» (`decisions/devNotice.ts`): поверх входа, пока игра грузится
 * под ним, и только до согласия с текущей версией текста. Под автоматикой
 * (`navigator.webdriver` — смоук-харнесы на Playwright) окно не показывается: оно
 * перекрыло бы кнопки, которые харнесы нажимают, а проверяет его отдельный тест решения.
 */
function offerDevNotice(): void {
  const dialog = document.getElementById('dev-notice');
  const ack = document.getElementById('dev-notice-ack');
  // Старый WebView без Dialog API: само имя `HTMLDialogElement` там бросает — окно не
  // показываем вовсе (плашка остаётся), запуск игры важнее.
  if (typeof HTMLDialogElement === 'undefined') return;
  if (!(dialog instanceof HTMLDialogElement) || !ack || navigator.webdriver) return;
  if (!needsDevNotice(readRaw(DEV_NOTICE_KEY))) return;
  // Esc закрыл бы модальный диалог без согласия — окно закрывает только кнопка.
  dialog.addEventListener('cancel', (event) => event.preventDefault());
  ack.addEventListener(
    'click',
    () => {
      writeRaw(DEV_NOTICE_KEY, devNoticeAckValue());
      dialog.close();
    },
    { once: true },
  );
  dialog.showModal();
}
// Архиву площадки нечем подписать разметку, пока не скачан язык, — там покров снимается
// после загрузки текстов (ниже), чтобы не показать кнопки без подписей.
if (!__EXTERNAL_LOCALES__) revealBoot();

/**
 * Площадка поднимается ДО игры (`YAG-1.1b`).
 *
 * Причина техническая, а не вкусовая: `main.ts` собирается в `iife`/es2020, где нет
 * top-level await, поэтому дождаться `YaGames.init()` внутри игры невозможно. Здесь же
 * ждать можно — игра импортируется динамически, и до её импорта площадка уже известна.
 *
 * Лоадер `<script async src="/sdk.js">` может доехать и ПОЗЖЕ этого кода, поэтому ждём
 * либо уже готовый `window.YaGames`, либо событие `ya-sdk-ready`, которое шлёт `onload`
 * тега (см. `SDK_LOADER` в `prototype/build.mjs`). Ждём недолго и с потолком: игра
 * обязана стартовать и там, где площадки нет вовсе, — тогда это обычный браузер.
 */
const SDK_WAIT_MS = 3000;

function loaderReady(): Promise<YaGamesGlobal | undefined> {
  const at = () => (window as unknown as { YaGames?: YaGamesGlobal }).YaGames;
  if (at()) return Promise.resolve(at());
  // Без тега лоадера `ya-sdk-ready` не придёт никогда — не держать игру весь потолок.
  if (!sdkLoaderPresent(document)) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const done = (): void => {
      window.removeEventListener('ya-sdk-ready', done);
      clearTimeout(timer);
      resolve(at());
    };
    const timer = setTimeout(done, SDK_WAIT_MS);
    window.addEventListener('ya-sdk-ready', done, { once: true });
  });
}

/**
 * PTM-1.1: продуктовые события веб-адаптера уходят на игровой сервер — тот, что стоит в
 * поле «сервер» (`decisions/telemetryEndpoint.ts`). Архив площадки их туда не шлёт: там
 * события принимает сама площадка, а запросы к нашему серверу из её сборки — сторонний
 * сервис. Сток живёт до импорта игры, поэтому событие `session_started` уже доедет.
 */
function telemetrySink(): ReturnType<typeof createBrowserTelemetrySink> | undefined {
  if (__SECTOR_ZERO_ONLY__) return undefined;
  const sha = currentBuild()?.sha ?? '';
  const sink = createBrowserTelemetrySink({
    target: () => {
      // Поле «сервер» первым: вход идёт туда, куда смотрит поле, а в `void.server` адрес
      // попадает только после удачного запроса — отказ входа уехал бы на прежний сервер.
      const typed = (document.getElementById('csrv') as HTMLInputElement | null)?.value.trim();
      const fromField = typed ? telemetryTarget(typed, location) : null;
      if (fromField) return fromField;
      let stored: string | null = null;
      try {
        stored = localStorage.getItem('void.server');
      } catch {
        /* хранилище закрыто — остаётся адрес страницы */
      }
      return telemetryTarget(stored, location);
    },
    token: (base) => {
      try {
        return anyToken(localStorage, base);
      } catch {
        return null;
      }
    },
    build: /^[0-9a-f]{7,40}$/i.test(sha)
      ? `apk-${sha.slice(0, 12)}`
      : __PLAYER_BUILD__
        ? 'web'
        : 'dev',
  });
  return sink;
}
const telemetry = telemetrySink();

/**
 * PTM-1.3: необработанные ошибки — событием `client_error` (тип и место, без текста;
 * правила — `decisions/clientErrorReport.ts`). Слушатели ставятся до загрузки игры, чтобы
 * поймать и её старт. Событие идёт через площадку, как любое другое: в архиве площадки
 * его примет она сама.
 */
const errors = createErrorReporter({
  emit: (props) => getPlatform().analytics.emit('client_error', props),
  later: (fn, ms) => {
    setTimeout(fn, ms);
  },
  ownPage: () => location.origin + location.pathname,
});
installErrorReporter(errors);
// Уходящая страница: сначала дописать ожидающие отчёты, потом отправить всё маяком.
window.addEventListener('pagehide', () => {
  // PTM-1.2: длина визита — от начала загрузки страницы.
  getPlatform().analytics.emit('session_ended', { ms: Math.round(performance.now()) });
  errors.flush();
  telemetry?.pageHide();
});

loaderReady()
  .then((yaGames) =>
    createPlatform({
      ...(telemetry ? { sink: (event, props) => telemetry.emit(event, props) } : {}),
      simulate: !__PLAYER_BUILD__,
      yaGames,
      // Сбой чужого SDK — в лог разработчика, а не на экран игроку: сообщение или стек
      // могут нести URL и данные. Игра при этом продолжает запускаться.
      onSdkError: (where, error) => console.error('E_PLATFORM_SDK', where, error),
    }),
  )
  .then((platform) =>
    typeof __CLOUDFLARE__ !== 'undefined' && __CLOUDFLARE__
      ? createCloudflarePlatform(platform)
      : platform,
  )
  .then(__EXTERNAL_LOCALES__ || !__PLAYER_BUILD__ || __CLOUDFLARE__ ? (platform) => platform : embeddedPlayer)
  .then((platform) => {
    setPlatform(platform);
    // Язык площадки (`YAG-1.3`, требование 2.14) — ДО импорта игры: её рендереры строятся
    // один раз и на том языке, что стоит в момент импорта, а переключение языка в игре
    // вообще перезагружает страницу. Статика выше уже отрисована на языке браузера —
    // сменился язык, перерисовываем её. Явный выбор игрока подсказка не перебивает.
    const locale = platformLocale(platform.language);
    // YAG-1.1d: в архиве тексты ещё не скачаны — подписывать нечем; язык качается
    // следующим шагом, уже ПОСЛЕ подсказки площадки: ровно тот, на котором игра запустится.
    if (__EXTERNAL_LOCALES__) {
      if (locale) suggestLocale(locale);
    } else if (locale && suggestLocale(locale)) labelStaticDom();
  })
  .then(() =>
    Promise.all([
      __EXTERNAL_LOCALES__ ? loadActiveLocale().then(revealBoot) : undefined,
      // Удалённый конфиг баланса (`YAG-6.3`) — тоже ДО импорта игры: каталог собирается
      // один раз при импорте. Промис не отклоняется: нет флагов — числа поставки.
      getPlatform().config.flags().then(setRemoteFlags),
    ]),
  )
  .then(() => import('./main'))
  .then(
    () => {
      document.body.classList.remove('app-starting');
      // PTM-1.2: игра загрузилась и отвечает — сколько это заняло и у кого.
      getPlatform().analytics.emit(
        'app_loaded',
        appLoadedProps({
          loadMs: performance.now(),
          entry: document.body.dataset.entry,
          mobile: measureViewport().mobile,
          lang: LOCALE,
          search: location.search,
        }),
      );
      // `LoadingAPI.ready()` — РОВНО здесь, и это не стилистика. Модерация смотрит
      // debug-панель покадрово и в двух сценариях (загрузочный экран площадки скрыт
      // тапом и исчез сам), поэтому привязка ко времени провалила бы один из них.
      // Момент «игра загрузилась и отвечает на нажатия» знает только хост — вот он.
      (getPlatform() as Partial<PlatformHost>).ready?.();
    },
    (error: unknown) => {
      // Raw errors belong in developer logs, not in the player's UI: a message or
      // stack may contain a URL or stored data. The screen reports only safe codes.
      console.error('E_CLIENT_STARTUP', error);
      errors.report('error', error);
      // Сбой до снятия покрова (архив площадки: не скачался язык) — экран ошибки обязан
      // быть виден, покров его не прячет.
      document.body.classList.remove('app-booting');
      document.body.classList.add('app-startup-failed');
      // Модальное окно «в разработке» лежит в верхнем слое и делает фон инертным —
      // экран ошибки и его «Повторить» под ним были бы недоступны.
      (document.getElementById('dev-notice') as HTMLDialogElement | null)?.close?.();
      const panel = document.getElementById('startup-error');
      if (panel) panel.hidden = false;
      const kinds = ['TypeError', 'ReferenceError', 'RangeError', 'SyntaxError', 'SecurityError'];
      const kind = error instanceof Error && kinds.includes(error.name) ? error.name : 'Error';
      const sha = currentBuild()?.sha ?? '';
      const build = /^[0-9a-f]{7,40}$/i.test(sha) ? sha : 'web';
      const engine = /(?:Chrome|Chromium)\/(\d+)/.exec(navigator.userAgent)?.[1] ?? '?';
      const code = document.getElementById('startup-code');
      if (code) code.textContent = `E_CLIENT_STARTUP / ${kind} / ${build} / Chromium-${engine}`;
      // No retry timer and no storage clearing. Only the player's explicit action
      // reloads the document, so persistent failures stay readable and stable.
      document.getElementById('startup-retry')?.addEventListener('click', () => location.reload());
    },
  );
