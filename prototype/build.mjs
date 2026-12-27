// Standalone Sector Zero builds: inline player/dev HTML and the Yandex archive.
import { build } from 'esbuild';
import { writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { platformBuildOptions, platformLocaleFiles } from './platformBuild.mjs';
import { cursorCss, heatPointers } from './cursors.mjs';

import { startupScreens } from './startupScreens.mjs';
import { GAME_SHEETS, gameSheet } from './gameSheets.mjs';
import { currencyImage, hubIcon, minifiedCss } from './pageAssets.mjs';
const holographicCss = readFileSync(new URL('./holographic.css', import.meta.url), 'utf8');
const bridgeShellCss = readFileSync(new URL('./bridge-shell.css', import.meta.url), 'utf8');
const mobileConsoleCss = readFileSync(new URL('./mobile-console.css', import.meta.url), 'utf8');
const heroCardsCss = readFileSync(new URL('./hero-cards.css', import.meta.url), 'utf8');
const productionPresentationCss = readFileSync(new URL('./production-presentation.css', import.meta.url), 'utf8');
const productionLanesCss = readFileSync(new URL('./production-lanes.css', import.meta.url), 'utf8');
const shipArtCss = readFileSync(new URL('./ship-art.css', import.meta.url), 'utf8');
const mobileStrategyCss = readFileSync(new URL('./mobile-strategy.css', import.meta.url), 'utf8');
const sectorZeroCss = readFileSync(new URL('./sector-zero.css', import.meta.url), 'utf8');
const corpFacilitiesCss = readFileSync(new URL('./corp-facilities.css', import.meta.url), 'utf8');
const pressCss = readFileSync(new URL('./press.css', import.meta.url), 'utf8');
const profileCss = readFileSync(new URL('./profile.css', import.meta.url), 'utf8');
const corpBattlesCss = readFileSync(new URL('./corp-battles.css', import.meta.url), 'utf8');

const bundleOptions = (playerBuild, cloudflare = false) => ({
  entryPoints: ['prototype/src/bootstrap.ts'],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  loader: { '.webp': 'dataurl', '.svg': 'dataurl' },
  minify: true,
  legalComments: 'none',
  write: false,
  define: { __PLAYER_BUILD__: String(playerBuild), __SECTOR_ZERO_ONLY__: 'true', __EXTERNAL_LOCALES__: 'false', __CLOUDFLARE__: String(cloudflare) },
});

const bundle = async (playerBuild, cloudflare = false) => (await build(bundleOptions(playerBuild, cloudflare))).outputFiles[0].text;

const bundlePlatform = async () => (await build(platformBuildOptions)).outputFiles;

// --- Tactical command-console chrome (DEFCON vibe): vector/wireframe, neon
// --- glow, minimalist HUD on near-black, text in one sans font. Responsive.
/** Стили игры (SLIM-2): листы `prototype/styles/` в порядке каскада, его задаёт номер в имени.
 *  Профиль и два листа корпорации встают перед арсеналом, где стояли всегда. */
const rootSheets = `${pressCss}\n${profileCss}\n${corpBattlesCss}\n${corpFacilitiesCss}\n`;
const css = `\n${GAME_SHEETS.map(
  (name) => (name === '07-arsenal-shop-corp.css' ? rootSheets : '') + gameSheet(name),
).join('')}`;

/** Все листы одной строкой: платформенная цель пишет их файлом, остальные — инлайном. */
const allCss = () =>
  `${cursorCss()}\n${heatPointers(
    `${css}\n${holographicCss}\n${bridgeShellCss}\n${mobileConsoleCss}\n${shipArtCss}\n${heroCardsCss}\n${mobileStrategyCss}\n${sectorZeroCss}\n${productionPresentationCss}\n${productionLanesCss}\n${readFileSync(new URL('./pc-frame.css', import.meta.url), 'utf8')}\n${readFileSync(new URL('./hero-window.css', import.meta.url), 'utf8')}`,
  )}`;

/**
 * Лоадер SDK площадки — ДОСЛОВНО как в документации (требование 1.19.1).
 *
 * Путь ОТНОСИТЕЛЬНЫЙ: это вариант «архив загружен через Консоль разработчика», который
 * площадка и рекомендует; абсолютный `https://sdk.games.s3.yandex.net/sdk.js` нужен
 * только при интеграции через свой домен. Модерация смотрит версию лоадера индикатором
 * на debug-панели: `IT` — верно, `IF` — старый. Поэтому тег не «примерно такой», а
 * ровно такой, и сторож `buildTarget.test.mjs` сверяет его по готовому артефакту.
 *
 * `initSDK()` намеренно ничего не инициализирует: и `YaGames.init()`, и фолбэк, и
 * обработка отказа живут в `bootstrap.ts` (`platform/host.ts`). Тег лишь будит хост,
 * если тот уже ждёт, — `<script async>` может доехать и позже игры.
 */
const SDK_LOADER = `<!-- Yandex Games SDK -->
<script async src="/sdk.js" onload="initSDK()"></script>
<script>function initSDK(){window.dispatchEvent(new Event('ya-sdk-ready'));}</script>`;

/** Match categories are shared by every playable page target. */
const matchTabs = () => `<div class="mtabs">
          <button class="mtab active" type="button" data-tab="available"><span data-i18n="welcome.browse.tab.available"></span><i class="mcount"></i></button>
          <button class="mtab" type="button" data-tab="active"><span data-i18n="welcome.browse.tab.active"></span><i class="mcount"></i></button>
          <button class="mtab" type="button" data-tab="corporate"><span data-i18n="welcome.browse.tab.corporate"></span><i class="mcount"></i></button>
          <button class="mtab" type="button" data-tab="archived"><span data-i18n="welcome.browse.tab.archived"></span><i class="mcount"></i></button>
        </div>`;

const page = (js, entry = 'sector-zero', external = false, offlineStore = false) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<style>html{background:#02080e}</style>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#061318"/><rect x="9" y="9" width="14" height="14" rx="2" transform="rotate(45 16 16)" fill="none" stroke="#35d6e6" stroke-width="2.5"/></svg>')}">
<title>${entry === 'sector-zero' ? 'Sector Zero' : 'Averion: Galactic War'}</title>${external ? `${SDK_LOADER}\n<link rel="stylesheet" href="assets/app.css">` : `<style>${minifiedCss(allCss)}</style>`}</head>
<body data-entry="${entry}" class="app-booting">
${startupScreens}
${offlineStore ? '' : `<div id="dev-badge" data-i18n="dev-notice.badge"></div>
<dialog id="dev-notice" aria-labelledby="dev-notice-title" aria-describedby="dev-notice-body">
  <h2 id="dev-notice-title" data-i18n="dev-notice.title"></h2>
  <p id="dev-notice-body" data-i18n="dev-notice.body"></p>
  <button id="dev-notice-ack" type="button" data-i18n="dev-notice.ack"></button>
</dialog>`}
<canvas id="map" tabindex="-1"></canvas>
<section id="comic" role="dialog" aria-modal="true" tabindex="-1" data-i18n-aria="sector-zero.comic.title">
  <button id="comic-skip" type="button" data-i18n="sector-zero.comic.skip"></button>
  <figure class="comic-panel">
    <img id="comic-img" alt="" decoding="async">
    <figcaption id="comic-caption" aria-live="polite"></figcaption>
  </figure>
  <div class="comic-foot"><span id="comic-count" aria-hidden="true"></span><button id="comic-next" type="button"></button></div>
</section>
<section id="maploading" role="dialog" aria-modal="true" aria-labelledby="maploading-title">
  <div class="ml-content">
    <h1 id="maploading-title" data-i18n="map-loading.title"></h1>
    <blockquote id="maploading-quote"></blockquote>
    <div class="ml-work">
      <div class="ml-status"><span id="maploading-status" role="status" aria-live="polite"></span><span id="maploading-percent" aria-hidden="true"></span></div>
      <progress id="maploading-progress" max="1" value="0" aria-labelledby="maploading-title maploading-status"></progress>
      <button id="maploading-cancel" data-i18n="map-loading.cancel"></button>
    </div>
  </div>
</section>
<button id="holo-back" class="holo-back" type="button" data-i18n-title="hud.main-menu" data-i18n-aria="hud.main-menu">‹</button>
<header id="top">
  <div class="tbar">
    <button id="topback" data-i18n-title="hud.back.title" type="button">‹</button>
    <div class="crest" id="tbcrest">
      <button id="crestmark" data-i18n-title="hud.crest.title" type="button">◆</button>
      <div class="who"><b id="tbname"></b><span id="tbplace"></span></div>
    </div>
    <span id="tbscore" class="dstat"></span>
    <div id="tbwallet" class="tbwallet" hidden></div>
    <div id="daycard"><b id="tbday"></b><span id="tbeta"></span><span id="tbetacap" data-i18n="hud.next-day.cap"></span></div>
  </div>
  <div id="purse"></div>
</header>
<nav class="holo-nav" id="holo-nav" data-i18n-aria="hud.map"><button id="holo-tech" type="button" data-i18n="rail.tech.title"></button><button id="holo-constructor" type="button" data-i18n="rail.constructor.label"></button><button id="holo-heroes" type="button"><span class="hw-chip-rings" data-hero-rings></span><span data-i18n="hero.win.title"></span></button></nav>
<div id="devline"><button id="hero-chip" type="button" data-i18n-aria="hero.win.title" hidden></button><span id="devline-head"></span><span id="devline-status"></span></div>
<!-- панель задач забега: открывается чипом «Задачи» на строке статуса (missionView.ts) -->
<div id="missionpanel" role="dialog" data-i18n-aria="hud.missions.title" hidden></div>
<div id="controlpanel" role="dialog" data-i18n-aria="hud.control.title" hidden></div>
<!-- slim left rail: only the wired tools (each opens its window). More icons land here as
     features get wired. -->
<div id="solo-replace" role="dialog" aria-modal="true" aria-labelledby="solo-replace-title">
  <div class="solo-box"><h2 id="solo-replace-title" data-i18n="solo.save.replace.title"></h2>
  <p data-i18n="solo.save.replace.body"></p>
  <button id="solo-replace-cancel" type="button" data-i18n="solo.save.replace.cancel"></button>
  <button id="solo-replace-confirm" type="button" data-i18n="solo.save.replace.confirm"></button></div>
</div>
<nav id="rail">
  <div id="railtools">
    <!-- Досье Роя — там, где на телефоне у панели нет места в строке статуса (заказ владельца
         2026-09-24); показывается в PvE-партии, пока досье не приколото справа -->
    <button id="rail-dossier" type="button" style="display:none">☣<span class="rlbl" data-i18n="swarm.intel.title"></span></button>
    <button id="rail-diplo">⬡<span class="rlbl" data-i18n="rail.diplo.title"></span></button>
    <button id="rail-msgs">✉<span class="rlbl" data-i18n="rail.msgs.title"></span><b id="msgbadge" class="railbadge" style="display:none"></b></button><button id="rail-spy" type="button">🕵<span class="rlbl" data-i18n="rail.spy.title"></span></button>
    <button id="rail-coal">⛨<span class="rlbl" data-i18n="rail.coal.title"></span></button>
    <button id="rail-pings" data-i18n-title="rail.pings.title">📍<span class="rlbl" data-i18n="rail.pings.label"></span></button>
    <button id="rail-tech">⚛<span class="rlbl" data-i18n="rail.tech.label"></span></button>
    <button id="rail-constructor" data-i18n-title="rail.constructor.title">⚒<span class="rlbl" data-i18n="rail.constructor.label"></span></button>
    <button id="rail-steward" data-i18n-title="rail.steward.title">😴<span class="rlbl" data-i18n="steward.name"></span></button>
    <button id="rail-market">⇄<span class="rlbl" data-i18n="rail.market.label"></span></button>
    <!-- Торговец экспедиции («живой курс»): только в забеге с торговцем, видимость — кадр main.ts -->
    <button id="rail-trader" type="button" data-i18n-title="rail.trader.title" style="display:none">⚖<span class="rlbl" data-i18n="rail.trader.label"></span></button>
    <button id="rail-chat" class="desk-only">🗨<span class="rlbl" data-i18n="rail.chat.label"></span></button>
    <button id="rail-log">≡<span class="rlbl" data-i18n="rail.log.label"></span><span class="badge" id="alertbadge" style="display:none">0</span></button>
    <button id="rail-help">?<span class="rlbl" data-i18n="rail.help.title"></span></button>
    <button id="rail-settings">⚙<span class="rlbl" data-i18n="rail.settings.label"></span></button>
    <!-- «Завершить экспедицию» (PVR-6.29): только пока идёт забег, видимость — кадр main.ts -->
    <button id="rail-abandon" type="button" style="display:none">⚑<span class="rlbl" data-i18n="rail.abandon.title"></span></button>
    <button id="rail-exit" data-i18n-title="rail.exit.title">⌂<span class="rlbl" data-i18n="speed.exit"></span></button>
  </div>
  <button id="railtoggle" data-i18n-title="rail.toggle.title" type="button" aria-expanded="false"><span id="railglyph">☰</span><span class="holo-more" data-i18n="hud.tools"></span><span class="badge" id="railalert" style="display:none">0</span></button>
</nav>
<!-- floating chat window (desktop only) — content rendered by renderChat() in main.ts -->
<div id="chatwin" class="desk-only"></div>
<div id="logwin"><div class="lwbox"><div class="lw-head"><b data-i18n="win.log.title"></b><button class="lw-recap" id="lw-recap" type="button" data-i18n-title="win.log.recap">🛰</button><button class="lw-close btn-x">✕</button></div><div id="log-pending"></div><div id="log"></div></div></div>
<!-- technologies window — content rendered by renderTech() in main.ts -->
<div id="tech"><div class="twbox"><div class="lw-head"><b data-i18n="win.tech.title"></b><span class="tt-chips"></span><button class="tw-close btn-x" data-i18n-aria="card.close">✕</button></div><div id="techbody"></div></div></div>
<!-- steward («Хранитель») window — content rendered by renderSteward() in main.ts -->
<div id="steward"><div class="twbox"><div class="lw-head"><b data-i18n="win.steward.title"></b><button class="tw-close btn-x" data-i18n-aria="card.close">✕</button></div><div id="stewardbody"></div></div></div>
<!-- окно боя: открывается тапом по значку боя на карте (battleScreen.ts) -->
<div id="battlewin"><div class="twbox"><div class="lw-head"><div id="battlewinhead" class="bw-hd"><b data-i18n="battle.win.head"></b></div><button class="tw-close btn-x" data-i18n-aria="card.close">✕</button></div><div id="battlewinbody"></div><div id="battlewinsheet" hidden></div></div></div>
<!-- heroes: the roster/штаб now lives INSIDE the «Производство» screen (Герои pane) -->
<!-- scientist council picker (setup-time, before the start-point) — rendered by renderSciPick() -->
<div id="scipick"><div class="twbox"><div class="lw-head"><b data-i18n="win.scipick.title"></b><button class="sp-cancel" type="button" data-i18n="win.scipick.close"></button></div><div id="scipickbody"></div></div></div>
<!-- усиление между волнами (PVR-1.4) — рендерится renderBoonPick() в main.ts -->
<!-- язычок досье Роя у правого края: панель выезжает справа, язычок — её ручка (заказ владельца 2026-09-24) -->
<button id="swarm-tab" type="button" data-i18n-title="swarm.intel.title" data-i18n-aria="swarm.intel.title" hidden><i aria-hidden="true">☣</i><span data-i18n="swarm.intel.tab"></span></button>
<div id="swarm-dossier" role="dialog" aria-modal="true" aria-labelledby="swarm-dossier-title"><div class="twbox"><div class="lw-head"><button id="swarm-dossier-fold" class="sd-fold" type="button" aria-expanded="true" aria-controls="swarm-dossier-body"><b id="swarm-dossier-title" data-i18n="swarm.intel.title"></b><span id="swarm-dossier-badge" class="sd-badge"></span><span class="sd-chev" aria-hidden="true"></span></button><span class="swarm-sync" aria-hidden="true" data-i18n="swarm.intel.updated"></span><button id="swarm-dossier-close" class="sp-cancel" type="button" data-i18n="swarm.intel.close"></button></div><div id="swarm-dossier-body"></div></div></div>
<!-- division template designer (H4, Stellaris-style) — rendered by renderDivDesign() -->
<!-- session market — whole box rendered by renderMarket() in main.ts -->
<div id="market"></div>
<div id="trader"></div>
<!-- Связь с союзником главы IV (PVR-7.5): окно открывает чип «⬡ Союзник» строки статуса -->
<div id="ally"></div>
<!-- constructor («Производство») — unified order screen; whole box rendered by renderConstructor(); heroes — heroWindow.ts -->
<div id="constructor"></div><div id="heroes"></div>
<aside id="side"></aside>
<div id="toasts"></div>
<div id="speedbar" class="spd">
  <!-- time controls. PC: shown only via the developer «speed control» toggle (whole
       bar hidden otherwise); ⌂/▶▶ are PC-hidden (exit lives in the rail). One row of
       multipliers on PC, on the phone and in the match setup: ×1 ×10 ×100 ×3600 (data-mult =
       real wall-clock multiplier, 3600 = an hour per second for testing long timers; owner's
       call 2026-11-25). One notation «×N» everywhere, N = the real multiplier (UIX-5.2). -->
  <span id="spd-ctl"><button id="spd-pause" data-speed="0" data-i18n-title="hud.run.pause" data-i18n-aria="hud.run.pause">‖</button><button id="spd-play" data-speed="1" class="on">▶</button><button id="spd-fast" class="spd-pc-hide" data-speed="3">▶▶</button><!--dev-only--><button id="spd-dev" type="button" data-speed="0" hidden>▶▶▶</button><!--/dev-only--><span class="spddiv"></span><button id="spd-lesson" class="spdmini" data-mult="300" data-i18n-title="speed.mult.lesson" style="display:none">×300</button><span class="spd-mult"><button class="spdmini" data-mult="1" data-i18n-title="speed.mult.real">×1</button><button class="spdmini" data-mult="10" data-i18n-title="speed.mult.ten">×10</button><button class="spdmini" data-mult="100" data-i18n-title="speed.mult.hundred">×100</button><button class="spdmini" data-mult="3600" data-i18n-title="speed.mult.hour">×3600</button></span><span class="sep"></span></span>
  <!--dev-only--><span class="sep" id="restart-sep" style="display:none"></span><button id="restart" data-i18n-title="speed.restart" style="display:none">⟳</button><span class="sep"></span><!--/dev-only--><button id="tomenu" class="spd-pc-hide" data-i18n-title="speed.exit">⌂</button>
</div>
<div id="cmdbar"></div>
<div id="troopswin" role="dialog" aria-modal="true" aria-labelledby="troops-title" hidden><div class="troops-box"><header class="troops-head"><div><b id="troops-title" data-i18n="fleet.console.load"></b><span class="troops-fleet"></span></div><button type="button" class="btn-x" data-cmd="tcancel" data-i18n-aria="card.close">✕</button></header><div class="troops-content"></div></div></div>
<div id="codex"></div>
<div id="codexhub"></div>
<div id="intro"></div>
<div id="recap"></div>
<div id="goals"></div>
<aside id="pirate-intro" hidden>
  <b class="pe-title" data-i18n="pve.pirates.title"></b>
  <button type="button" id="pirate-close" class="pe-close btn-x" data-i18n-aria="pve.pirates.hide">✕</button>
  <p id="pirate-copy" class="pe-copy" aria-live="polite"></p>
  <button type="button" id="pirate-action" class="pe-action"></button>
</aside>
<div id="playercard"></div>
<div id="rescard"></div>
<div id="profile"></div>
<div id="settings"></div>
<div id="warprompt"></div>
<!-- «Флот потерян» / «Завершить экспедицию?» (PVR-6.29) / «Выйти из экспедиции?» (⌂): заголовок,
     текст и подписи зависят от повода и ставятся из main.ts; правая всегда сдаёт забег, средняя
     («В меню») видна только у ⌂ -->
<div id="abandon" role="dialog" aria-modal="true" aria-labelledby="abandon-title"><div class="wpbox">
  <div class="wp-head" id="abandon-title"></div>
  <div class="wp-body" id="abandon-text"></div>
  <div class="wp-reward" id="abandon-reward" hidden></div>
  <div class="wp-actions"><button type="button" id="abandon-stay" class="wp-no"></button><button type="button" id="abandon-menu" class="wp-no" data-i18n="run.exit.menu" hidden></button><button type="button" id="abandon-go" class="wp-yes" data-i18n="run.abandon.go"></button></div>
</div></div>
<!-- Вопрос о push-уведомлениях (UIX-4.4, pushSetup.ts): после первой спокойной своей новости в сетевой партии -->
<div id="pushask" role="dialog" aria-modal="true" aria-labelledby="pushask-title"><div class="wpbox">
  <div class="wp-head" id="pushask-title" data-i18n="push.ask.title"></div>
  <div class="wp-body" data-i18n="push.ask.text"></div>
  <div class="wp-actions"><button type="button" id="pushask-no" class="wp-no" data-i18n="push.ask.no"></button><button type="button" id="pushask-yes" class="wp-yes" data-i18n="push.ask.yes"></button></div>
</div></div>
<div id="diplo"></div>
<div id="coalwin" role="dialog" data-i18n-aria="coal.win.title"></div>
<div id="pingpop"></div>
<!-- Всплывашка надбавок параметра флота: тап по «Атаке», «Корпусу»… (fleetCard.ts, renderStatPop) -->
<div id="statpop" role="dialog" aria-live="polite"></div>
  <div id="pingpanel"></div>
<!-- Список «◇ Авиация» (aviationPanel.ts): ПК — панель справа, телефон — лист и плавающая кнопка -->
<div id="aviapanel" role="dialog" data-i18n-aria="avia.title"></div>
<button id="avia-fab" type="button" hidden></button>
<!-- Колонка быстрого доступа ПК и возврат к выделению на телефоне (quickDock.ts) -->
<nav id="qdock" hidden></nav>
<div id="qd-spies" role="dialog" data-i18n-aria="spy.win.title"></div>
<button id="pick-back" type="button" hidden></button>
<div id="tgted"></div>
<div id="objtip"></div>
<div id="splitdlg"></div>
<div id="pingmenu"></div>
<div id="fps"></div>
<div id="banner"></div>
<!-- Отсчёт объявленной контратаки учебного полигона (TRN-3, trainingScenario.ts) -->
<div id="trnraid" role="timer" hidden></div>
<div id="endscreen"></div>
<div id="connect">
  <div class="cwrap">
    <button id="clang" class="clang" type="button"></button>
    <div class="cbox">
      <div id="cwelcome">
        <div class="ccrest">
          <div class="ring"><span class="dia"></span></div>
          <div class="wm" data-i18n="welcome.title"></div>
          <div class="wtag" data-i18n="welcome.tagline"></div>
        </div>
        <p class="csub" data-i18n="welcome.sub"></p>
        <button id="cnew" class="cnew btn-main" type="button" data-i18n="welcome.new"></button>
        <div class="csignin-options">
          <div class="cdiv" data-i18n="welcome.divider"></div>
          <div class="csocial">
            <button id="cvk" class="csoc" type="button" data-i18n-title="welcome.vk" data-i18n-aria="welcome.vk">VK ID</button>
            <button id="cdiscord" class="csoc" type="button" style="display:none" data-i18n-title="welcome.discord" data-i18n-aria="welcome.discord"><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.865-.608 1.25a18.27 18.27 0 0 0-5.487 0c-.163-.393-.406-.874-.618-1.25a.077.077 0 0 0-.078-.037 19.736 19.736 0 0 0-4.885 1.515.07.07 0 0 0-.032.028C.533 9.046-.319 13.58.1 18.058a.082.082 0 0 0 .031.056 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.042-.106 13.1 13.1 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.291.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.3 12.3 0 0 1-1.873.892.077.077 0 0 0-.041.106c.36.698.772 1.363 1.225 1.993a.076.076 0 0 0 .084.029 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.055c.5-5.177-.838-9.674-3.549-13.66a.06.06 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.42 0 1.333-.956 2.419-2.157 2.419zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.42 0 1.333-.946 2.419-2.157 2.419z"/></svg></button>
          </div>
        </div>

        <!-- No single-player entry here: the welcome card is the pre-auth screen, and
             an unauthenticated visitor must not be able to start matches from it. The
             skirmish setup lives behind the login, in the hub. -->
        <div class="cstack">
          <button id="clogin" class="cbtn btn-second" type="button" data-i18n="welcome.login"></button>
        </div>
        <form class="authform">
          <div id="cwlogin" class="cwlogin" style="display:none">
            <input id="cwnick" type="text" autocapitalize="off" autocomplete="username" spellcheck="false" maxlength="24" data-i18n-ph="welcome.nick.ph">
            <button id="cwgo" class="cbtn btn-second" type="button" data-i18n="welcome.go"></button>
          </div>
          <div id="cwpassrow" class="cwlogin password-field" style="display:none">
            <input id="cwpass" type="password" autocomplete="current-password" maxlength="128" data-i18n-ph="welcome.pass.ph">

          </div>
        </form>
        <button id="cwrecover" class="clink btn-quiet" type="button" style="display:none" data-i18n="welcome.recover.link"></button>
      </div>
      <div id="cregister" style="display:none">
        <button id="crback" class="cback btn-quiet" type="button" data-i18n="welcome.back"></button>
        <div class="ctitle"><span class="dia"></span><b data-i18n="welcome.register.title"></b></div>
        <p class="csub password-registration" data-i18n="welcome.register.sub"></p>
        <form class="authform">
          <label class="cfield"><span data-i18n="registration.email"></span>
            <input id="crmail" type="email" autocapitalize="off" autocomplete="email" spellcheck="false" maxlength="254" placeholder="you@mail.com">
            </label>
          <button type="button" class="btn-second" id="crsend" data-i18n="registration.send"></button>
          <label class="cfield"><span data-i18n="registration.code"></span>
            <input id="crcode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required>
          </label>
          <div class="cfield password-registration"><label for="crpass" data-i18n="welcome.register.pass"></label>
            <div class="password-field">
            <input id="crpass" type="password" autocomplete="new-password" minlength="12" maxlength="128" aria-describedby="crpassrule" data-i18n-ph="welcome.pass.min.ph">

            </div>
          </div>
          <p id="crpassrule" class="csub password-registration" data-i18n="acc.pass.rule"></p>
          <div class="cfield password-registration"><label for="crpass2" data-i18n="welcome.register.pass2"></label>
            <div class="password-field">
            <input id="crpass2" type="password" autocomplete="new-password" maxlength="128" data-i18n-ph="welcome.pass.again.ph">

            </div>
          </div>
          </form>
        <div class="crow">
          <button id="crgo" class="cbtn btn-main" type="button" data-i18n="module-reward.continue"></button>
        </div>
      </div>
      <div id="crecover" style="display:none">
        <button id="crecback" class="cback btn-quiet" type="button" data-i18n="welcome.back"></button>
        <div class="ctitle"><span class="dia"></span><b data-i18n="welcome.recover.title"></b></div>
        <p class="csub" data-i18n="welcome.recover.sub"></p>
        <label class="cfield"><span data-i18n="welcome.recover.mail"></span>
          <input id="crecmail" type="email" autocapitalize="off" autocomplete="email" spellcheck="false" maxlength="254" placeholder="you@mail.com">
        </label>
        <div class="crow">
          <button id="crecgo" class="cbtn btn-main" type="button" data-i18n="welcome.recover.go"></button>
        </div>
      </div>
      <div id="creset" style="display:none">
        <div class="ctitle"><span class="dia"></span><b data-i18n="welcome.reset.title"></b></div>
        <p class="csub" data-i18n="welcome.reset.sub"></p>
        <form class="authform">
          <!-- Hidden username: a password form without one leaves the manager unable to
               tell WHICH account the new password belongs to (Chrome: «Password forms
               should have (optionally hidden) username fields»). Filled from the saved
               callsign at reset time; never submitted anywhere. -->
          <input id="cresetuser" type="text" autocomplete="username" hidden aria-hidden="true" tabindex="-1">
          <div class="cfield"><label for="cresetpass" data-i18n="welcome.reset.pass"></label>
            <div class="password-field">
            <input id="cresetpass" type="password" autocomplete="new-password" minlength="12" maxlength="128" aria-describedby="cresetpassrule" data-i18n-ph="welcome.pass.min.ph">

            </div>
          </div>
          <p id="cresetpassrule" class="csub" data-i18n="acc.pass.rule"></p>
          <div class="cfield"><label for="cresetpass2" data-i18n="welcome.reset.pass2"></label>
            <div class="password-field">
            <input id="cresetpass2" type="password" autocomplete="new-password" maxlength="128" data-i18n-ph="welcome.pass.again.ph">

            </div>
          </div>
        </form>
        <div class="crow">
          <button id="cresetgo" class="cbtn btn-main" type="button" data-i18n="welcome.reset.go"></button>
        </div>
      </div>
      <div id="cbrowse" style="display:none">
        <div class="mhead">
          <div class="ctitle"><span class="dia"></span><b data-i18n="welcome.browse.title"></b></div>
        </div>
        <!-- Позывной приходит со входа, а не со страницы (UIX-17.1): поле — спрятанный носитель
             состояния, его читают разбор адреса и вход в партию. Пароль спрашивает только карточка входа. -->
        <form class="mcarry" hidden>
          <input id="cnick" type="text" autocomplete="off" maxlength="24">
        </form>
        ${matchTabs()}
        <div class="mbody">
          <!-- Адрес сервера виден, только когда сервер не ответил (browserFallback.ts, правило 4). -->
          <div id="msrv" class="msrv" style="display:none">
            <b data-i18n="browser.server-down"></b>
            <p class="msrv-wait" data-i18n="browser.server-wait"></p>
            <button id="cgo" class="cbtn btn-second" type="button" data-i18n="browser.server-retry"></button>
            <details class="msrv-other"><summary data-i18n="browser.server-other"></summary><label class="cfield"><span data-i18n="browser.server-addr"></span>
              <input id="csrv" type="text" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="wss://… or ws://host:8788">
            </label></details>
          </div>
          <div id="mfilter" class="mfilter" style="display:none">
            <div class="mfseg" id="mf-mode" role="group" data-i18n-aria="browser.filter.mode">
              <button class="mfbtn active" type="button" data-mode="all" data-i18n="browser.filter.all"></button>
              <button class="mfbtn" type="button" data-mode="pvp" data-i18n="browser.mode.pvp"></button>
              <button class="mfbtn" type="button" data-mode="pve" data-i18n="browser.mode.pve"></button>
            </div>
            <div class="mfdrop" id="mf-mapbox">
              <button class="mfbtn mfwide" type="button" id="mf-map"></button>
              <div class="mfmenu" id="mf-maps" style="display:none"></div>
            </div>
            <div class="mfplayers" id="mf-players">
              <span class="mflabel" data-i18n="browser.filter.players"></span>
              <span class="mfval" id="mf-range"></span>
              <div class="mfdual" id="mf-dual">
                <input id="mf-min" class="mfrange" type="range" min="0" max="0" value="0" data-i18n-aria="browser.filter.min">
                <input id="mf-max" class="mfrange" type="range" min="0" max="0" value="0" data-i18n-aria="browser.filter.max">
              </div>
            </div>
          </div>
          <!-- Вход по номеру партии (плейтест 2026-10-17): номер диктуют и копируют вместо адреса. -->
          <form id="mnum" class="mnum" style="display:none">
            <input id="mnum-in" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" maxlength="80" data-i18n-ph="browser.number.ph" data-i18n-aria="browser.number.ph">
            <button id="mnum-go" class="mbtn btn-second" type="submit" data-i18n="browser.number.find" disabled></button>
          </form>
          <p id="mnum-err" class="mnum-err" role="alert" hidden></p>
          <button type="button" class="mbtn btn-second" id="press-matches" data-i18n="press.title" hidden></button>
          <div id="mlist" class="mlist"></div>
        </div>
        <div id="match-create" class="mcreate" style="display:none">
          <span class="mclabel" data-i18n="browser.create"></span>
          <button id="match-create-go" type="button" class="mbtn btn-main" data-i18n="browser.create.go" disabled></button>
        </div>
      </div>
      <div id="cstatus" class="cstat" role="status" aria-live="polite" aria-atomic="true"></div>
    </div>
    <div class="cbuild">
      <button id="cupd" class="cupd" type="button" style="display:none" data-i18n="welcome.update-check"></button>
      <div id="cver" class="cver"></div>
    </div>
    <!-- DEV TEST MODE — remove this button (and the #testmode block + CSS + main.ts hook) to cut the feature -->
    <!--dev-only--><button id="ctest" class="cbtn tm-open" data-i18n="welcome.testmode"></button><!--/dev-only-->
    <!-- /DEV TEST MODE -->
    <div class="cfoot">
      <a id="cl-terms" href="#legal-terms" data-i18n="welcome.terms"></a>
      <a id="cl-privacy" data-i18n="welcome.privacy"></a>
    </div>
  </div>
</div>
<!-- in-app APK update (APK only; dormant in the browser — driven by updater.ts).
     A GLOBAL fixed banner so it is seen from ANY screen — welcome, hub, or mid-match:
     the returning-player path lands in the hub and never visits #connect, which is
     where this used to live (and why players never saw their updates). -->
<div id="updbar" role="region" aria-live="polite">
  <div class="ub-t" data-i18n="upd.available"></div>
  <p id="ub-status"></p>
  <progress id="ub-progress" max="1" hidden aria-labelledby="ub-status"></progress>
  <div class="ub-row">
    <a id="ub-go" class="ub-go" href="#" rel="noopener" data-i18n="upd.go"></a>
    <button id="ub-later" class="ub-later" type="button" data-i18n="upd.later"></button>
  </div>
</div>
<!--campaign-only--><section id="sector-zero" aria-labelledby="sz-title"${entry === 'sector-zero' ? ' style="display:flex"' : ''}>
  <div class="sz-shell">
    <div class="sz-topline"><span class="sz-mark" data-i18n="sector-zero.title"></span><div class="sz-topactions"><button id="sz-lang" class="sz-lang" type="button"></button><button id="sz-settings" class="sz-gear" type="button"><span class="sz-gear-ic" aria-hidden="true">⚙</span><span data-i18n="hub.tile.settings"></span></button></div></div>
    <div class="sz-main" id="sz-home">
      <div class="sz-content">
        <p class="sz-eyebrow" data-i18n="sector-zero.offline"></p>
        <h1 id="sz-title" data-i18n="sector-zero.title"></h1>
        <p class="sz-intro" data-i18n="sector-zero.intro"></p>
        <div class="sz-run"><div id="sz-save-label" data-i18n="sector-zero.saved" hidden></div><p id="sz-summary" role="status" aria-live="polite" data-i18n="sector-zero.loading"></p></div>
        <div id="sz-actions">
          <div class="sz-actions">
            <button id="sz-continue" class="sz-action sz-primary" type="button" hidden disabled data-i18n="sector-zero.continue"></button>
            <button id="sz-new" class="sz-action sz-primary" type="button" disabled data-i18n="sector-zero.new"></button>
            <button id="sz-training" class="sz-action" type="button" disabled data-i18n="sector-zero.training" data-i18n-title="sector-zero.training.hint"></button>
            <!--dev-only--><button id="sz-dev" class="sz-action" type="button" disabled data-i18n="sector-zero.dev.start" data-i18n-title="sector-zero.dev.hint"></button><!--/dev-only-->
            <button id="sz-prep" class="sz-action" type="button" disabled data-i18n="sector-zero.prep"></button>
            <button id="sz-codex" class="sz-action" type="button" data-i18n="sector-zero.codex.open"></button>
            <button id="sz-album" class="sz-action" type="button" data-i18n="sector-zero.album.open"></button>
          </div>
          <div class="sz-cloud-account"><span id="sz-account-name" hidden></span><button id="sz-signout" type="button" hidden data-i18n="cf.account.logout"></button><p id="sz-cloud-status" role="status" hidden></p><button id="sz-cloud-reload" type="button" hidden data-i18n="cf.cloud.reload"></button></div>
          <p id="sz-signin-row" class="sz-signin" hidden><button id="sz-signin" type="button" data-i18n="sector-zero.signin"></button><span data-i18n="sector-zero.signin.why"></span></p>
          <fieldset class="sz-difficulty sz-route-box">
            <legend data-i18n="sector-zero.mission"></legend>
            <div id="sz-route" class="sz-route"></div>
            <div class="sz-route-ends" aria-hidden="true"><span data-i18n="sector-zero.route.edge"></span><span data-i18n="sector-zero.route.core"></span></div>
            <div class="sz-chapter" role="status" aria-live="polite"><b id="sz-chapter-name"></b><p id="sz-chapter-brief"></p><p id="sz-chapter-stats"></p><ul id="sz-chapter-tasks" class="sz-chapter-tasks" hidden></ul><p id="sz-chapter-hero" class="sz-chapter-hero" hidden></p></div>
          </fieldset>
          <fieldset class="sz-difficulty">
            <legend data-i18n="sector-zero.difficulty"></legend>
            <div class="sz-options">
              <button id="sz-weak" type="button" data-difficulty="weak" aria-pressed="true" data-i18n="setup.pve.difficulty.weak"></button>
              <button id="sz-strong" type="button" data-difficulty="strong" aria-pressed="false" data-i18n="setup.pve.difficulty.strong"></button>
            </div>
            <p id="sz-difficulty-about" aria-live="polite"><span id="sz-difficulty-what"></span> <span data-i18n="sector-zero.difficulty.same"></span></p>
            <p id="sz-difficulty-hint" hidden data-i18n="sector-zero.difficulty.hint"></p>
          </fieldset>
          <fieldset id="sz-trials" class="sz-difficulty" hidden>
            <legend data-i18n="sortie.trials"></legend>
            <div class="sz-options"></div>
            <p id="sz-trial-about" aria-live="polite"></p>
          </fieldset>
          ${offlineStore ? `<details id="sz-data" class="sz-difficulty">
            <summary data-i18n="offline-store.data"></summary>
            <p data-i18n="offline-store.local"></p>
            <p data-i18n="offline-store.erase"></p>
            <p data-i18n="offline-store.support"></p>
          </details>` : ''}
        </div>
        <div id="sz-confirm" hidden role="group" aria-labelledby="sz-confirm-title">
          <h2 id="sz-confirm-title" data-i18n="sector-zero.confirm.title"></h2>
          <p data-i18n="sector-zero.confirm.body"></p>
          <button id="sz-cancel" class="sz-action" type="button" data-i18n="sector-zero.cancel"></button>
          <button id="sz-replace" class="sz-action sz-primary" type="button" data-i18n="sector-zero.confirm"></button>
        </div>
        <div id="sz-cloud-choice" hidden role="group" aria-labelledby="sz-cloud-title">
          <h2 id="sz-cloud-title" data-i18n="sector-zero.cloud.choice.title"></h2>
          <p data-i18n="sector-zero.cloud.choice.body"></p>
          <div class="sz-cloud-side"><b data-i18n="sector-zero.cloud.here"></b><p id="sz-cloud-here"></p><button id="sz-keep-here" class="sz-action" type="button" data-i18n="sector-zero.cloud.keep-here"></button></div>
          <div class="sz-cloud-side"><b data-i18n="sector-zero.cloud.cloud"></b><p id="sz-cloud-cloud"></p><button id="sz-take-cloud" class="sz-action" type="button" data-i18n="sector-zero.cloud.take-cloud"></button></div>
        </div>
        <div id="sz-reset-confirm" hidden role="group" aria-labelledby="sz-reset-title">
          <h2 id="sz-reset-title" data-i18n="sector-zero.reset.title"></h2>
          <p data-i18n="sector-zero.reset.body"></p>
          <button id="sz-reset-cancel" class="sz-action" type="button" data-i18n="sector-zero.reset.cancel"></button>
          <button id="sz-reset-yes" class="sz-action sz-primary" type="button" data-i18n="sector-zero.reset.confirm"></button>
        </div>
        <div class="sz-tools"><button id="sz-back" type="button" data-i18n="sector-zero.back"></button><button id="sz-reset" type="button" data-i18n="sector-zero.reset"></button></div>
      </div>
      <div class="sz-projection" aria-hidden="true">
        <svg viewBox="0 0 500 500" fill="none" xmlns="http://www.w3.org/2000/svg">
          <g class="sz-spin sz-spin-slow" stroke="currentColor" stroke-width=".65" opacity=".32">
            <circle cx="250" cy="250" r="220" stroke-dasharray="2 9"/><circle cx="250" cy="250" r="190"/>
            <path d="M250 15v64m0 342v64M15 250h64m342 0h64M94 94l37 37m238 238 37 37M94 406l37-37m238-238 37-37"/>
            <ellipse cx="250" cy="250" rx="208" ry="75" transform="rotate(-28 250 250)"/>
            <ellipse cx="250" cy="250" rx="170" ry="48" transform="rotate(55 250 250)"/>
          </g>
          <circle cx="250" cy="250" r="131" stroke="currentColor" stroke-width="1.3" opacity=".7"/>
          <path class="sz-spin sz-spin-scan" d="M142 324a131 131 0 0 1 215-149" stroke="#bdede4" stroke-width="3"/>
          <ellipse cx="250" cy="250" rx="65" ry="131" stroke="currentColor" opacity=".15"/>
          <ellipse cx="250" cy="250" rx="131" ry="44" stroke="currentColor" opacity=".22"/>
          <path class="sz-core" d="M223 196h54v108h-54z" stroke="currentColor" stroke-width="2" opacity=".8"/>
          <path d="m223 304 54-108" stroke="currentColor" opacity=".4"/>
          <g class="sz-spin sz-spin-back" fill="#b3e8df"><circle cx="69" cy="332" r="4"/><circle cx="391" cy="132" r="3"/></g>
          <circle cx="332" cy="397" r="5" fill="#e6b777"/><circle class="sz-ping" cx="332" cy="397" r="12" stroke="#e6b777" opacity=".5"/>
          <path d="M332 397h82l30 30" stroke="#e6b777" opacity=".45"/>
        </svg>
      </div>
      <aside id="sz-map-panel" class="sz-map-panel" hidden aria-labelledby="sz-map-title">
        <div class="sz-map-head"><span class="sz-map-eyebrow" data-i18n="sector-zero.map.title"></span><b id="sz-map-title"></b><button id="sz-map-close" class="sz-panel-x btn-x" type="button" data-i18n-aria="sector-zero.map.close" data-i18n-title="sector-zero.map.close"><svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7"/></svg></button></div>
        <div id="sz-map-body" class="sz-map-body"></div>
        <div id="sz-map-task" class="sz-map-task" role="status" aria-live="polite"></div>
        <div id="sz-map-foot" class="sz-map-foot"></div>
      </aside>
    </div>
    <div id="sz-workshop" hidden></div>
    <!-- Досье Роя — своё окно, как «Подготовка» (заказ владельца 2026-09-24): всё, что игрок
         узнал о Рое за прошлые экспедиции (swarmCodex.ts) -->
    <div id="sz-codex-screen" hidden></div>
    <!-- Альбом комиксов — своё окно, как досье (заказ владельца 2026-10-12): страницы, которые
         игрок уже видел (decisions/comicAlbum.ts) -->
    <div id="sz-album-screen" hidden></div>
    <div class="sz-bottomline"><span data-i18n="sector-zero.title"></span><span aria-hidden="true">00 / ∞</span></div>
  </div>
</section><!--/campaign-only-->
<!-- data-panel — видимая вкладка (hubScreen.ts ставит её при каждом переходе); с неё же
     CSS прячет шапку профиля и валют вне «Домой». -->
<div id="hub" data-panel="home">
  <div class="hub-id">
    <button type="button" class="hub-av" id="hubav" data-i18n-title="hub.avatar.title" data-i18n-aria="hub.avatar.title">◆</button>
    <div class="hub-who">
      <div class="hub-profile-title">
      <div class="hub-name" id="hub-name">Командир</div>

      </div>
      <div class="hub-st" data-i18n="hub.status.online"></div>
    </div>
    <div class="hub-wallet-row"><div class="hub-wallet" id="hubwallet"></div>
    ${entry === 'sector-zero' ? '' : `<button class="hub-news" id="hub-news" type="button" data-i18n-aria="news.open" data-i18n-title="news.open" aria-haspopup="dialog" aria-controls="news-sheet" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h15v15a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8h2m0-4v15a2 2 0 0 0 2 2M8 7h9M8 11h3v4H8zM14 11h3m-3 4h3M8 18h9"/></svg><span class="news-dot" aria-hidden="true"></span></button>`}</div>
    <button class="hub-gear" id="hub-gear" type="button" data-i18n-aria="hub.tile.settings"><span class="hg-ic" aria-hidden="true">⚙</span><span class="hg-lbl" data-i18n="hub.tile.settings"></span></button>
    <button class="hub-msg" id="hub-msg" type="button" data-i18n-aria="hub.msgs.aria">✉</button>
  </div>
  <div class="hub-body">
    <div class="hub-panel" id="hp-home">
      <!-- CORP-2: на широком экране лента новостей — колонкой справа, на узком — превью под
           дверью (newsScreen.ts). Раскладку решает ширина панели, а не экрана. -->
      <div class="home-grid">
      <div class="home-main">
      <!-- UIX-10.1: возврат к сохранённой партии и список актов академии. -->
      <button id="hub-solo-continue" class="hub-door" type="button" hidden><b data-i18n="solo.save.continue"></b><span id="hub-continue-sub"></span></button>
      <p id="solo-save-status" role="status"></p>
      <!-- Academy stays available until dismissed or every act is complete. -->
      <div class="hub-tutor" id="onboard-nudge" style="display:none">
        <button id="ob-start" class="hub-door" type="button"><b data-i18n="hub.tile.tutorial"></b><span id="ob-next"></span></button>
        <button id="ob-skip" class="ob-later" type="button" data-i18n="hub.onboard.skip"></button>
      </div>
      <button id="hub-solo" class="hub-mode" type="button"><b data-i18n="hub.solo"></b><span data-i18n="hub.solo.desc"></span></button>
      <!--campaign-only--><button id="hub-sector-zero" class="hub-mode" type="button"><b data-i18n="sector-zero.enter"></b><span data-i18n="hub.sector-zero.desc"></span></button><!--/campaign-only-->
      <!-- M2.15: полигон основной игры — все области и весь каталог, старт песочницей -->
      <button id="hub-proving-ground" hidden style="display:none" class="hub-mode" type="button"><b data-i18n="hub.proving-ground"></b><span data-i18n="hub.proving-ground.desc"></span></button>
      <!-- ADDR-4: свои партии — главный экран, а не вкладка обозревателя. -->
      <div id="hub-season"></div><div class="hub-sec" id="hub-mine-sec" data-i18n="hub.mine.section"></div>
      <div class="hm-list" id="hub-mine"></div>
      </div>
      </div>
    </div>
    <div class="hub-panel" id="hp-games" style="display:none"></div>
    <div class="hub-panel" id="hp-arsenal" style="display:none"></div>
    <div class="hub-panel" id="hp-supply" style="display:none"></div>
    <div class="hub-panel" id="hp-shop" style="display:none"><div id="shop-catalog"></div></div>
    <div class="hub-panel" id="hp-auction" style="display:none"></div>
    <div class="hub-panel" id="hp-rank" style="display:none"></div>
    <div class="hub-panel" id="hp-friends" style="display:none"></div>
    <!-- CORP-3: вкладка «Корпорация» — база, состав, казна, битвы; рисует corpScreen.ts -->
    <div class="hub-panel" id="hp-corp" style="display:none"></div>
    <div class="hub-panel" id="hp-more" style="display:none">
      <div class="hub-grid">
        <!-- UIX-10.1: рейтинг и друзья — из нижней панели сюда, вкладок пять вместо семи -->
        <button class="hub-tile" id="hub-mailbox" type="button"><span class="ht-ic">✉</span><span data-i18n="mail.inbox"></span></button>
        <button class="hub-tile" id="hub-shop" type="button"><span class="ht-ic">◈</span><span data-i18n="hub.tile.shop"></span></button>
        <button class="hub-tile" id="hub-rank" type="button"><span class="ht-ic">▤</span><span data-i18n="hub.nav.rank"></span></button>
        <button class="hub-tile" id="hub-friends" type="button"><span class="ht-ic">☍</span><span data-i18n="hub.nav.friends"></span><span class="friend-attention" role="img" hidden></span></button>
        <button class="hub-tile" id="hub-auction" type="button"><span class="ht-ic">${currencyImage('warrant-seal')}</span><span data-i18n="hub.tile.auction"></span></button>
        <button class="hub-tile" id="hub-tutorial" type="button"><span class="ht-ic">◎</span><span data-i18n="hub.tile.tutorial"></span></button>
        <button class="hub-tile" id="hub-help" type="button"><span class="ht-ic">?</span><span data-i18n="hub.tile.help"></span></button>
        <button class="hub-tile" id="hub-settings" type="button"><span class="ht-ic">⚙</span><span data-i18n="hub.tile.settings"></span></button>
        <button class="hub-tile" id="hub-upd" type="button" style="display:none"><span class="ht-ic">⟳</span><span data-i18n="hub.tile.updates"></span></button>
        <button class="hub-tile" ${external ? 'data-more="Сообщество"' : 'id="hub-community"'} type="button"><span class="ht-ic">◍</span><span data-i18n="hub.tile.community"></span></button>
        <button class="hub-tile" data-more="Поддержка" type="button"><span class="ht-ic">⚠</span><span data-i18n="hub.tile.support"></span></button>
        <button class="hub-tile" data-more="Чат" type="button"><span class="ht-ic">▭</span><span data-i18n="hub.tile.chat"></span></button>
        <a class="hub-tile" href="#legal-terms" data-i18n="welcome.terms"></a><a class="hub-tile" href="#legal-rules" data-i18n="welcome.community-rules"></a>
        <a class="hub-tile" id="hub-privacy" data-i18n="welcome.privacy"></a>
        <button class="hub-tile wide" id="hub-logout" type="button"><span class="ht-ic">↩</span><span data-i18n="hub.tile.logout"></span></button>
      </div>
    </div>
    <div class="hub-panel" id="hp-community" style="display:none">
      <div class="hub-sec" data-i18n="hub.tile.community"></div>
      ${external ? '' : `
      <div class="hub-grid">
        <button class="hub-tile" id="hub-reports"><span class="ht-ic" aria-hidden="true">⚑</span><span data-i18n="report.mine"></span></button>
        <a class="hub-tile hub-discord" id="hub-discord" href="https://discord.gg/DywYCufkK" target="_blank" rel="noopener noreferrer" data-i18n-title="hub.discord.desc"><svg class="ht-ic" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20.32 4.37A19.8 19.8 0 0 0 15.4 2.85a13.7 13.7 0 0 0-.63 1.3 18.4 18.4 0 0 0-5.5 0 13 13 0 0 0-.64-1.3 19.7 19.7 0 0 0-4.93 1.52C.6 9.05-.25 13.6.18 18.1a19.9 19.9 0 0 0 6.04 3.05c.49-.66.92-1.36 1.3-2.1a12.9 12.9 0 0 1-2.04-.98l.5-.39a14.2 14.2 0 0 0 12.07 0l.5.39c-.65.39-1.33.71-2.05.98.38.74.81 1.44 1.3 2.1a19.8 19.8 0 0 0 6.04-3.05c.5-5.2-.86-9.71-3.52-13.73ZM8.02 15.33c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.95-2.42 2.16-2.42s2.18 1.1 2.16 2.42c0 1.34-.96 2.42-2.16 2.42Zm7.97 0c-1.18 0-2.15-1.08-2.15-2.42 0-1.33.95-2.42 2.15-2.42 1.22 0 2.18 1.1 2.16 2.42 0 1.34-.94 2.42-2.16 2.42Z"/></svg><span data-i18n="hub.discord"></span></a>
      </div>`}
    </div>
  </div>
  <div class="hub-note" id="hub-note" role="status" aria-live="polite"></div>
  <nav class="hub-nav">
    <button class="hub-tab active" data-hub="home" type="button"><span class="hn-ic">${hubIcon('house')}</span><span data-i18n="hub.nav.home"></span></button>
    <button class="hub-tab" data-hub="games" type="button"><span class="hn-ic">${hubIcon('play')}</span><span data-i18n="hub.nav.games"></span></button>
    <button class="hub-tab" data-hub="arsenal" type="button"><span class="hn-ic">${hubIcon('sword')}</span><span data-i18n="hub.nav.arsenal"></span></button>
    <button class="hub-tab" data-hub="corp" type="button"><span class="hn-ic">${hubIcon('hexagon')}</span><span data-i18n="hub.nav.corp"></span><i class="news-dot" aria-hidden="true"></i></button>
    <button class="hub-tab" data-hub="more" type="button"><span class="hn-ic">${hubIcon('list')}</span><span data-i18n="hub.nav.more"></span><span class="friend-attention" role="img" hidden></span></button>
  </nav>
  <!-- Шторки арсенала, магазина, ленты новостей и корпорации: вне тела хаба, чтобы его стекло не держало fixed-потомка -->
  <div id="arsenal-sheet"></div>
  <div id="shop-sheet"></div>
  <div id="news-sheet"></div>
  <div id="corp-sheet"></div>
  <!-- Штриховка «идёт стройка» для голограмм зданий корпорации: одна на документ, спрайты ссылаются по id -->
  <svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs><pattern id="corpHatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="rgba(255,180,58,.07)"/><rect width="2.2" height="7" fill="rgba(255,180,58,.5)"/></pattern><filter id="corpGhost" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values=".09 .3 .03 0 .08 .2 .66 .07 0 .3 .2 .69 .07 0 .34 0 0 0 .6 0"/></filter><filter id="corpScaf" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values=".19 .64 .07 0 .35 .13 .44 .05 0 .22 .04 .14 .01 0 .05 0 0 0 .7 0"/></filter><filter id="corpShade" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values=".06 .2 .02 0 .07 .07 .24 .03 0 .11 .08 .28 .04 0 .16 0 0 0 .85 0"/></filter></defs></svg>
</div>
<div id="emblempick">
  <div class="ep-box">
    <div class="ep-head"><b data-i18n="hub.emblem.title"></b><button id="ep-close" class="btn-x" type="button" data-i18n-aria="hub.emblem.close">✕</button></div>
    <div class="ep-grid" id="ep-grid"></div>
  </div>
</div>
<div id="corp">
  <div class="corpbox">
    <div id="corphd" class="corphd"></div>
    <div id="corptabs" class="corptabs"></div>
    <div id="corpbody" class="corpbody"></div>
  </div>
</div>
<div id="setup">
  <div class="sbox">
    <!-- Один экран на оба входа (UIX-16.1): одиночная схватка и сетевая партия. Сетевой режим
         ставит экрану класс «net»: он прячет решения, которые в сетевом матче принимает
         сервер (.solo-only), и показывает шапку партии (.net-only). -->
    <div class="stitle"><span class="dia"></span><b class="solo-only" data-i18n="setup.title"></b><b class="net-only" data-i18n="seatpick.title"></b></div>
    <p id="setup-sub" class="ssub net-only"></p>
    <div id="setup-start" class="spane">
      <div class="scol smatch">
        <div id="setupmaps" class="smaps solo-only" role="group" data-i18n-aria="setup.map"></div>
        <p class="smaphint sinfo solo-only" id="setup-map-info"></p>
        <svg id="setupmap" class="smap" preserveAspectRatio="xMidYMid meet" role="group" data-i18n-aria="setup.map.aria"></svg>
        <div id="setuplegend" class="slegend"></div>
        <p class="smaphint shint" id="setuphint" data-i18n="setup.map-hint"></p>
        <div class="sspeedsec solo-only" data-i18n-title="setup.speed.hint">
          <div class="sspeedlabel" data-i18n="setup.speed.label"></div>
          <p class="sspeedhint" data-i18n="setup.speed.hint"></p>
          <div id="setupspeed" class="sspeed">
            <button class="spdchip" type="button" data-spd="1">×1</button>
            <button class="spdchip" type="button" data-spd="10">×10</button>
            <button class="spdchip" type="button" data-spd="100">×100</button>
            <button class="spdchip" type="button" data-spd="3600">×3600</button>
          </div>
        </div>
        <button id="setup-network-create" class="snetnew btn-second solo-only" type="button" data-i18n="setup.network.create" style="display:none" disabled></button>
      </div>
      <div class="scol sside">
        <div id="setupfactions" class="sfactions"></div>
        <div id="setupcouncil" class="scouncilrow"></div>
        <div id="setupslots" class="sslots solo-only"></div>
        <!-- SANDBOX — setup checkbox; delete this fenced block + the #sandbox markup to cut it -->
        <label id="solo-mod-option" class="sbx-check solo-only" style="display:none"><input id="solo-mod-fog" type="checkbox" checked><span data-i18n="sandbox.tog.fog"></span></label>
        <!--dev-only--><label class="sbx-check solo-only"><input id="setupsandbox" type="checkbox"><span data-i18n="setup.sandbox"></span></label><!--/dev-only-->
      </div>
    </div>
    <div class="sfoot">
      <button id="setupcancel" class="scancel btn-quiet" type="button" data-i18n="setup.cancel"></button>
      <button id="setupgo" class="sgo btn-main" type="button" disabled data-i18n="setup.go"></button>
    </div>
  </div>
</div>
<!-- REL-7: заставка входа в сетевую партию — пока сервер отдаёт места; на отказ — «Повторить».
     Сам выбор места и дома — на экране настройки (ENTRY-2). -->
<div id="seatpick" style="display:none">
  <div class="sbox">
    <div class="stitle"><span class="dia"></span><b data-i18n="seatpick.title"></b></div>
    <div id="seatpick-list" class="sstatus"></div>
    <div class="sfoot">
      <button id="seatpick-cancel" class="scancel btn-quiet" type="button" data-i18n="seatpick.cancel"></button>
      <button id="seatpick-retry" class="sgo btn-main" type="button" style="display:none" data-i18n="seatpick.retry"></button>
    </div>
  </div>
</div>
<!-- hero fitting: the module "on the cursor" — follows the pointer (heroes setup tab) -->
<!-- DEV TEST MODE — content rendered by testmode.ts; delete this one line to cut the markup -->
<!--dev-only--><div id="testmode"></div><!--/dev-only-->
<!-- SANDBOX — floating opener + overlay (content rendered by sandbox.ts); delete to cut the markup -->
<!--dev-only--><button id="sandboxbtn" data-i18n-title="hub.sandbox.title" style="display:none">🧪</button><div id="sandbox"></div><!--/dev-only-->
${external ? '<script src="assets/app.js"></script>' : `<script>${js}</script>`}
</body></html>`;


// Player artifact: drop every <!--dev-only--> … <!--/dev-only--> fence. The matching
// JS is already compiled out by the define, so no handler is left pointing at a hole.
const stripDevMarkup = (html) => html.replace(/<!--dev-only-->[\s\S]*?<!--\/dev-only-->/g, '');

// Only Sector Zero artifacts are produced. Rebuild from a clean output directory.
rmSync('prototype/dist', { recursive: true, force: true });
mkdirSync('prototype/dist', { recursive: true });
const devJs = await bundle(false);
const playerJs = await bundle(true);
writeFileSync('prototype/dist/sector-zero-dev.html', page(devJs));
const sectorZeroHtml = stripDevMarkup(page(playerJs));
writeFileSync('prototype/dist/sector-zero.html', sectorZeroHtml);
writeFileSync('prototype/dist/sector-zero-offline.html', stripDevMarkup(page(playerJs, 'sector-zero', false, true)));
console.log('wrote prototype/dist/sector-zero.html (' + (Buffer.byteLength(sectorZeroHtml) / 1024).toFixed(0) + ' KB)');
const platformFiles = await bundlePlatform();
mkdirSync('prototype/dist/yandex/assets', { recursive: true });
let platformBytes = 0;
for (const file of platformFiles) {
  const rel = file.path.slice(file.path.indexOf('dist/yandex/') + 'dist/yandex/'.length);
  const out = `prototype/dist/yandex/${rel}`;
  mkdirSync(out.slice(0, out.lastIndexOf('/')), { recursive: true });
  writeFileSync(out, file.contents);
  platformBytes += file.contents.byteLength;
}
for (const locale of await platformLocaleFiles()) {
  writeFileSync(`prototype/dist/yandex/${locale.path}`, locale.contents);
  platformBytes += Buffer.byteLength(locale.contents);
}
const platformCss = minifiedCss(allCss);
writeFileSync('prototype/dist/yandex/assets/app.css', platformCss);
platformBytes += Buffer.byteLength(platformCss);
const platformIndex = stripDevMarkup(page('', 'sector-zero', true));
writeFileSync('prototype/dist/yandex/index.html', platformIndex);
platformBytes += Buffer.byteLength(platformIndex);
console.log('wrote prototype/dist/yandex/ (' + (platformBytes / 1024).toFixed(0) + ' KB unpacked)');

// Cloudflare Workers serves this hosted player build plus same-origin account APIs.
mkdirSync('prototype/dist/cloudflare', { recursive: true });
// The hosted build can share cacheable textures. The offline HTML still embeds everything.
const cloudBuild = await build({ ...bundleOptions(true,true),outdir:'prototype/dist/cloudflare',
  loader:{'.webp':'file','.svg':'dataurl'}, assetNames:'assets/[name]-[hash]' });
const cloudScript=cloudBuild.outputFiles.find(file=>file.path.endsWith('.js'));
for (const file of cloudBuild.outputFiles) {
  if(file===cloudScript) continue;
  if(file.contents.length>25*1024*1024)throw new Error('Cloudflare asset too large '+file.path);
  mkdirSync(file.path.slice(0,file.path.lastIndexOf('/')), {recursive:true});
  writeFileSync(file.path,file.contents);
}
const cloudPage = stripDevMarkup(page(cloudScript.text));
const cloudBytes = Buffer.byteLength(cloudPage);
// Wrangler checks the uncompressed size per static asset, not the upload gzip.
if (cloudBytes > 25 * 1024 * 1024) throw new Error(`Cloudflare index exceeds 25 MiB (${cloudBytes} bytes)`);
writeFileSync('prototype/dist/cloudflare/index.html', cloudPage);
writeFileSync('prototype/dist/cloudflare/_headers', '/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n\n/\n  Cache-Control: no-cache\n\n/index.html\n  Cache-Control: no-cache\n');
console.log(`wrote prototype/dist/cloudflare/ (Workers + D1 client, ${cloudBytes} bytes)`);
