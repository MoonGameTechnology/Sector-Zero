// Standalone Sector Zero builds: inline player/dev HTML and the Yandex archive.
import { build } from 'esbuild';
import { writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { platformBuildOptions, platformLocaleFiles } from './platformBuild.mjs';
import { cursorCss, heatPointers } from './cursors.mjs';

const holographicCss = readFileSync(new URL('./holographic.css', import.meta.url), 'utf8');
const bridgeShellCss = readFileSync(new URL('./bridge-shell.css', import.meta.url), 'utf8');
const mobileConsoleCss = readFileSync(new URL('./mobile-console.css', import.meta.url), 'utf8');
const heroCardsCss = readFileSync(new URL('./hero-cards.css', import.meta.url), 'utf8');
const shipArtCss = readFileSync(new URL('./ship-art.css', import.meta.url), 'utf8');
const mobileStrategyCss = readFileSync(new URL('./mobile-strategy.css', import.meta.url), 'utf8');
const sectorZeroCss = readFileSync(new URL('./sector-zero.css', import.meta.url), 'utf8');
const profileCss = readFileSync(new URL('./profile.css', import.meta.url), 'utf8');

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
const css = `
:root{
  --tbh:84px; /* total #top height (row 1 + resource row) — offsets below hang off it */
  /* resource accent colours (mock): gold coins / steel cube / green sprout /
     orange bolt / orchid chip — inherited everywhere a resource token appears */
  --rc-credits:#d9b872;--rc-metal:#bfc8dc;--rc-food:#8ccf96;--rc-energy:#f09a52;
  --rc-microelectronics:#d795cf;
  /* Валюты Sector Zero (PVR-6.3, решение владельца 2026-09-23): несут смысл, как --rc-*.
     Суверены — донат, золото; Варранты — валюта магазина и кузни, фиолетовый; данные — cyan. */
  --cur-sovereigns:#f2c14e;--cur-warrants:#b48cff;--cur-data:#35d6e6;
  /* Редкость предмета (PVR-6.4) — лестница героев, hero-progression §0.2: простой зелёный,
     уникальный синий, мифический фиолетовый, легендарный красный. */
  --rar-simple:#5fd07a;--rar-unique:#4aa8ff;--rar-mythic:#bb7dff;--rar-legendary:#ff5f57;
  --cyan:#35d6e6;--cyan-dim:#1c6f78;
  --grn:#5ff0c0;--grn-dim:#2b7a66;
  --red:#ff5a4d;--amber:#ffb43a;
  --ink:#bfeee6;--dim:#5f8f8c;
  --line:#0e3b40;--line-hi:#1d6b70;
  --glass:rgba(3,14,18,.82);
  --void:#030810; /* holographicTheme.void — opaque loading surface */
  --up:#5ff0a8;--dn:#ff7a6a;--p1:#35d6e6;
  /* Меню-экраны: настройка схватки, выбор места и остальная семья хаба (UIX-15) — одна палитра
     на телефоне и ПК. Копия surfaceTheme из packages/client/src/theme.ts, правятся парой
     (сторож — surfaceTokens.test.ts). Акцент — прежний cyan: var(--cyan) раскрывается здесь,
     в :root, поэтому голографический вид, где --cyan бледнее, акцент экранов не перекрашивает. */
  --sf-text:#e2f1f6;--sf-dim:#a9c6d1;--sf-head:#b4d3dd;--sf-hi:#f2fdff;
  --sf-card:rgba(8,26,38,.72);--sf-card-off:rgba(6,18,27,.5);--sf-inset:rgba(4,16,25,.9);
  --sf-edge:rgba(118,206,229,.32);--sf-edge-hi:rgba(140,233,242,.7);
  --sf-panel-from:rgba(10,30,43,.985);--sf-panel-to:rgba(3,12,23,.985);--sf-panel-edge:rgba(118,206,229,.45);
  --sf-panel:linear-gradient(155deg,var(--sf-panel-from),var(--sf-panel-to));
  --sf-accent:var(--cyan);
  --sf-sel:color-mix(in srgb,var(--cyan) 14%,transparent);
  --sf-primary:linear-gradient(135deg,color-mix(in srgb,var(--cyan) 32%,transparent),color-mix(in srgb,var(--cyan) 8%,transparent) 70%);
  --sf-primary-hi:linear-gradient(135deg,color-mix(in srgb,var(--cyan) 42%,transparent),color-mix(in srgb,var(--cyan) 12%,transparent) 70%);
  --sf-glow:0 0 0 1px color-mix(in srgb,var(--cyan) 15%,transparent),0 10px 32px color-mix(in srgb,var(--cyan) 16%,transparent);
  --sf-shadow:0 18px 50px rgba(0,0,0,.6);
  --sf-font:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans",sans-serif;
  /* Шкала текста (UIX-1.2): четыре размера, мельче 12 px ничего. Копия typeScale из
     packages/client/src/theme.ts, правятся парой (сторож — typeScale.test.ts). На ПК
     растёт вместе с интерфейсом зумом --pcz (UIX-2.1). */
  --fs-caption:12px;--fs-body:14px;--fs-heading:16px;--fs-title:20px;
}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent;}
html,body{height:100%;}
body{margin:0;overflow:hidden;color:var(--ink);
  font:var(--fs-body)/1.45 var(--sf-font);font-variant-numeric:tabular-nums;
  user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;
  overscroll-behavior:none;touch-action:none;
  background:radial-gradient(125% 105% at 50% 38%,#04141c 0%,#02080e 58%,#01040a 100%);}
/* Тело не выделяется (п. 1.6.1.8), а поле ввода обязано: иначе в Safari не вставить текст. */
input,textarea{user-select:text;-webkit-user-select:text;}
/* Clear optical projection: thin vector strokes stay sharp without a CRT overlay. */
#map{position:fixed;inset:0;z-index:0;display:block;touch-action:none;}
#sector-zero{position:fixed;inset:0;z-index:58;display:none;}

/* Комикс главы (decisions/chapterComics.ts): поверх всего, кроме баннера обновления.
   Остальные правила — в sector-zero.css. */
#comic{position:fixed;inset:0;z-index:90;display:none;flex-direction:column;align-items:center;justify-content:center;
  padding:max(16px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) max(16px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));
  background:#01040a;}

/* Map entry: a calm projection surface, actual work progress, original lore. */
#maploading{position:fixed;inset:0;z-index:70;display:none;align-items:center;justify-content:center;
  padding:max(24px,env(safe-area-inset-top)) max(24px,env(safe-area-inset-right)) max(24px,env(safe-area-inset-bottom)) max(24px,env(safe-area-inset-left));
  background:var(--void);font-family:system-ui,sans-serif;}
#maploading .ml-content{width:min(640px,100%);position:relative;}
#maploading h1{font:inherit;font-size:15px;color:var(--cyan);margin:0 0 28px;}
#maploading blockquote{margin:0;min-height:3.8em;font-size:clamp(23px,4vw,36px);line-height:1.35;text-wrap:balance;color:var(--ink);}
#maploading .ml-work{margin-top:clamp(32px,8vh,80px);}
#maploading .ml-status{display:flex;justify-content:space-between;gap:16px;font-size:var(--fs-body);min-height:22px;color:var(--ink);}
#maploading progress{appearance:none;display:block;width:100%;height:3px;margin:12px 0 22px;border:0;background:var(--line);color:var(--cyan);}
#maploading progress::-webkit-progress-bar{background:var(--line);}
#maploading progress::-webkit-progress-value{background:var(--cyan);box-shadow:0 0 12px var(--cyan-dim);}
#maploading progress::-moz-progress-bar{background:var(--cyan);box-shadow:0 0 12px var(--cyan-dim);}
#maploading button{min-height:44px;padding:10px 16px;border:1px solid var(--line-hi);background:transparent;color:var(--ink);font:inherit;cursor:pointer;}
#maploading button:focus-visible{outline:2px solid var(--cyan);outline-offset:4px;}
@media(max-height:420px){#maploading h1{margin-bottom:16px;}#maploading .ml-work{margin-top:20px;}#maploading blockquote{min-height:0;font-size:23px;}}
/* A failed startup is a stable, readable screen, never an animated empty menu. */
body.app-starting *,body.app-starting *::before,body.app-starting *::after{
  animation:none!important;transition:none!important;}
body.app-starting #map{visibility:hidden;}
/* BOOT-1: до первого шага скрипта — только фон. Разметка большая, и браузер успевал
   нарисовать её раньше, чем выполнится скрипт: вход в СТАРОМ виде (без класса консоли
   \`holo-ui\`) и без подписей, а через полсекунды — новый. Покров снимает \`bootstrap.ts\`,
   уже поставив классы консоли и подписи. */
body.app-booting > *{visibility:hidden!important;}
body.app-startup-failed > :not(#startup-error):not(#dev-badge){display:none!important;}
/* AUD-29: the tab that lost Sector Zero to another tab looks like a stopped start, too. */
#startup-error,#tab-taken{position:fixed;inset:0;z-index:100000;display:flex;flex-direction:column;
  align-items:center;justify-content:center;gap:18px;padding:24px;
  padding-bottom:max(24px,env(safe-area-inset-bottom));background:#041016;
  color:var(--ink);text-align:center;overflow:auto;touch-action:pan-y;}
#startup-error[hidden]{display:none;}
#startup-error h1,#tab-taken h1{font-size:22px;line-height:1.3;margin:0;}
#startup-error p,#tab-taken p{max-width:440px;margin:0;font-size:15px;line-height:1.5;}
#startup-code{max-width:100%;overflow-wrap:anywhere;user-select:text;font-size:var(--fs-body);color:#9bb4c1;}
#startup-retry,#tab-taken button{min-width:160px;min-height:48px;padding:12px 20px;font:inherit;font-size:16px;
  color:var(--ink);background:#0c313b;border:1px solid var(--cyan);border-radius:10px;}
#startup-retry:focus-visible{outline:2px solid var(--ink);outline-offset:4px;}
/* «Игра в разработке»: плашка видна на любом экране, но не ловит касания и не занимает
   места в раскладке; окно согласия — один раз на устройство (\`decisions/devNotice.ts\`). */
#dev-badge{position:fixed;z-index:100001;left:50%;transform:translateX(-50%);
  bottom:max(2px,env(safe-area-inset-bottom));pointer-events:none;user-select:none;
  font:600 var(--fs-caption)/1.2 var(--sf-font);white-space:nowrap;
  color:var(--amber);opacity:.5;text-shadow:0 0 4px #000,0 0 2px #000;}
/* Телефон: снизу стоит панель вкладок — плашка уходит в правый край, в поле экрана. */
@media (max-width:720px),(max-height:500px){
  #dev-badge{left:auto;bottom:auto;top:50%;right:max(1px,env(safe-area-inset-right));
    transform:translateY(-50%);writing-mode:vertical-rl;}
}
/* Окно — \`<dialog>\` через \`showModal()\`: верхний слой и инертный фон, так что Tab и
   автофокус входа (\`fillWelcome\`) не уходят к полям под окном. */
#dev-notice{width:min(400px,calc(100% - 40px));max-width:none;padding:22px 22px 18px;margin:auto;
  background:#091b20;border:1px solid var(--amber);border-radius:12px;color:var(--ink);text-align:center;
  box-shadow:0 0 40px rgba(0,0,0,.6);}
#dev-notice::backdrop{background:rgba(2,8,14,.82);-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px);}
#dev-notice h2{margin:0 0 10px;font-size:18px;line-height:1.3;color:var(--amber);}
#dev-notice p{margin:0 0 18px;font-size:15px;line-height:1.5;}
#dev-notice-ack{min-width:160px;min-height:48px;padding:12px 20px;font:inherit;font-size:16px;cursor:pointer;
  color:var(--ink);background:#0c313b;border:1px solid var(--cyan);border-radius:10px;}
#dev-notice-ack:focus-visible{outline:2px solid var(--ink);outline-offset:4px;}

/* themed scrollbars — angular neon thumb on a dark grid track, in the HUD's tactical key.
   Firefox gets the colour pair; WebKit gets the full glow/gradient treatment. */
*{scrollbar-width:thin;scrollbar-color:var(--cyan-dim) rgba(2,9,13,.5);}
::-webkit-scrollbar{width:10px;height:10px;}
::-webkit-scrollbar-track{background:rgba(2,9,13,.55);
  box-shadow:inset 1px 0 0 var(--line),inset -1px 0 0 var(--line);}
::-webkit-scrollbar-thumb{border-radius:1px;border:1px solid var(--cyan-dim);
  background:linear-gradient(180deg,rgba(53,214,230,.5),rgba(28,111,120,.6));
  box-shadow:inset 0 0 6px rgba(53,214,230,.3),0 0 4px rgba(53,214,230,.15);}
::-webkit-scrollbar-thumb:hover{border-color:var(--cyan);
  background:linear-gradient(180deg,var(--cyan),var(--cyan-dim));
  box-shadow:0 0 10px rgba(53,214,230,.6),inset 0 0 6px rgba(53,214,230,.45);}
::-webkit-scrollbar-thumb:active{background:linear-gradient(180deg,#8ff4fa,var(--cyan));}
::-webkit-scrollbar-corner{background:transparent;}

/* Two-row command bar. Row 1 (.tbar): back chevron, round crest-avatar, nick + live
   standing, the victory chip in the middle gap, day card with a next-day countdown.
   Row 2 (#purse): the resource capsules. The bottom border is the mock's divider. */
#top{position:fixed;top:0;left:0;right:0;height:var(--tbh);z-index:30;display:flex;flex-direction:column;
  background:linear-gradient(180deg,rgba(3,13,18,.94),rgba(2,8,12,.82));border-bottom:1px solid var(--line-hi);
  box-shadow:0 0 22px rgba(40,200,210,.10),inset 0 -1px 0 rgba(53,214,230,.28);}
.tbar{display:flex;align-items:center;height:48px;flex:0 0 auto;min-width:0;padding-right:10px;}
/* the ‹ chevron mirrors the hardware Back (history.back()): close the top layer,
   or arm the double-press "leave the match" hint */
#topback{flex:0 0 auto;width:34px;height:100%;border:0;background:transparent;color:#c2ced0;
  font-size:24px;line-height:1;cursor:pointer;padding:0 0 3px;}
#topback:active{color:var(--cyan);background:rgba(53,214,230,.12);}
.crest{display:flex;align-items:center;gap:9px;padding:0 10px 0 2px;height:100%;flex:0 1 auto;min-width:0;cursor:pointer;}
.crest:active{background:rgba(53,214,230,.12);}
.dia{width:15px;height:15px;transform:rotate(45deg);flex:0 0 auto;border:1.5px solid var(--cyan);
  box-shadow:0 0 9px rgba(53,214,230,.7),inset 0 0 5px rgba(53,214,230,.35);}
/* both identity lines CLIP inside .who. The nick had the ellipsis from the start; the
   standing did not, and an inline nowrap span in a min-width:0 flex item does not stay
   inside its box — it spilled right, and the ✦ chip (painted later) covered the half that
   stuck out. On every phone under ~400px the standing read as garbage under the chip. */
.who{line-height:1.15;min-width:0;overflow:hidden;}
.who b{display:block;color:#eafffb;font-weight:700;font-size:var(--fs-body);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.who span{display:block;color:#8b9c9e;font-size:var(--fs-caption);white-space:nowrap;
  overflow:hidden;text-overflow:ellipsis;}
/* victory chip in the row-1 gap: the ✦ score race the standing is derived from.
   Tap → plain-words breakdown (the .dstat handler on #top). Hidden until it has text. */
#tbscore{flex:0 1 auto;margin:0 auto;padding:3px 10px;border-radius:11px;cursor:pointer;
  color:var(--ink);font-size:var(--fs-caption);font-variant-numeric:tabular-nums;white-space:nowrap;
  border:1px solid var(--line);background:rgba(3,14,18,.55);}
#tbscore.win{color:var(--up);border-color:rgba(95,240,168,.5);font-weight:700;}
#tbscore:empty{display:none;}
/* кошелёк профиля в шапке забега (runWallet.ts) — вместо эмблемы, очков и дня */
#tbwallet{display:flex;align-items:center;gap:8px;margin-left:auto;}
#tbwallet[hidden]{display:none;}
/* Валюта — кнопка: тап раскрывает её описание (.tw-info). Значок крупный, шапке забега места
   хватает (заказ владельца 2026-09-24: «увеличить иконки, а то вон сколько места»). */
:is(#tbwallet,#hubwallet) .tw-cur{display:inline-flex;align-items:center;gap:6px;padding:3px 12px 3px 9px;border:1px solid currentColor;border-radius:999px;
  background:color-mix(in srgb,currentColor 12%,transparent);font:600 var(--fs-body)/1.4 var(--sf-font);font-variant-numeric:tabular-nums;font-variant-numeric:tabular-nums;
  cursor:pointer;}
:is(#tbwallet,#hubwallet) .tw-cur i{font-style:normal;font-size:19px;line-height:1;}
#tbwallet .tw-cur[aria-expanded="true"]{box-shadow:0 0 0 2px color-mix(in srgb,currentColor 45%,transparent);}
:is(#tbwallet,#hubwallet) .tw-cur:focus-visible{outline:2px solid currentColor;outline-offset:2px;}
#tbwallet .tw-info{position:absolute;top:calc(100% + 6px);right:0;z-index:40;margin:0;width:max-content;
  max-width:min(320px,calc(100vw - 24px));padding:10px 14px;border-radius:10px;border:1px solid currentColor;
  background:rgba(4,14,18,.97);box-shadow:0 6px 20px rgba(0,0,0,.5);font:500 var(--fs-body)/1.45 system-ui,sans-serif;white-space:normal;}
#tbwallet .tw-info.tw-sovereigns{color:#ffd978;border-color:rgba(255,207,98,.8);}
#tbwallet .tw-data{color:var(--cur-data);}
:is(#tbwallet,#hubwallet) .tw-warrants{color:var(--cur-warrants);}
/* Суверены в кошельке — та же золотая стеклянная плашка, что фишка на карте (.dl-donate,
   заказ владельца 2026-09-24 «сделай красивой»): тёмное стекло, золотая кромка, светящийся
   самоцвет, число золотым градиентом; «+» — золотая клавиша, приставленная к плашке. */
#tbwallet .tw-sovereigns{color:#ffd978;font-weight:800;border-color:rgba(255,207,98,.75);
  background:linear-gradient(180deg,rgba(66,46,8,.94) 0%,rgba(26,18,4,.96) 100%);
  box-shadow:0 0 10px rgba(255,186,52,.28),inset 0 1px 0 rgba(255,238,176,.28);}
#tbwallet .tw-sovereigns i{display:grid;place-items:center;width:18px;height:18px;color:#fff1bf;
  filter:drop-shadow(0 0 4px rgba(255,196,70,.9));}
#tbwallet .tw-sovereigns i svg{display:block;width:18px;height:18px;fill:rgba(255,190,56,.55);stroke-width:1.2;}
/* «+» у Суверенов раскрывает кнопку ролика под кошельком (run.sovereigns) */
#tbwallet{position:relative;}
#tbwallet .tw-plus{min-width:24px;height:24px;margin-left:-5px;border-radius:7px;border:1px solid #fff0b8;cursor:pointer;
  font:900 15px/1 system-ui,sans-serif;color:#3b2500;
  background:linear-gradient(180deg,#ffec9e 0%,#ffc93f 55%,#e59a17 100%);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.65),inset 0 -1px 0 rgba(120,70,0,.5),0 0 8px rgba(255,190,60,.55);
  transition:transform .12s,filter .2s;}
#tbwallet .tw-plus:hover{filter:brightness(1.1);transform:translateY(-1px);}
#tbwallet .tw-plus:active{transform:translateY(1px);}
#tbwallet .tw-plus:focus-visible{outline:2px solid #ffe28a;outline-offset:2px;}
#tbwallet .tw-ad{position:absolute;top:calc(100% + 6px);right:0;z-index:40;white-space:nowrap;padding:8px 14px;border-radius:10px;
  border:1px solid rgba(255,207,98,.8);color:#ffd978;font:700 var(--fs-body)/1.3 system-ui,sans-serif;cursor:pointer;
  background:linear-gradient(180deg,rgba(66,46,8,.97) 0%,rgba(26,18,4,.98) 100%);
  box-shadow:0 6px 20px rgba(0,0,0,.5),0 0 14px rgba(255,186,52,.3),inset 0 1px 0 rgba(255,238,176,.28);}
#tbwallet .tw-ad:hover{filter:brightness(1.12);}
/* day card: current game day over a countdown to the next one. Mock palette: neutral
   outline, teal day, grey countdown. */
#daycard{flex:0 0 auto;margin-left:10px;padding:5px 12px;border-radius:10px;text-align:center;
  border:1px solid rgba(148,170,173,.28);background:rgba(6,14,16,.5);}
#daycard b{display:block;color:#8fdbe0;font-size:var(--fs-body);}
#daycard span{color:#8b9c9e;font-size:var(--fs-caption);font-variant-numeric:tabular-nums;}
/* «до след. дня» is a separate node so narrow phones can drop the caption and keep the
   digits — see the @media (max-width:480px) rule further down. */
#tbetacap{margin-left:4px;}
/* the five currencies always fit their row — no scroll. Capsules share the width and
   shrink together (flex:1 1 0; min-width:0) so the row scales down instead of
   overflowing. Each capsule = a bare line-glyph + tabular amount + flow, in the mock's
   MUTED palette: neutral grey outline, grey icon, near-white number (no cyan glow). */
#purse{display:flex;align-items:center;flex:1 1 auto;min-width:0;overflow:hidden;gap:0;padding:0 8px 4px;}
/* Содержимое плашки прозрачно для указателя: цель клика — сама плашка .res, которая
   переживает обновление чисел (patchPurse в main.ts), а не её цифры, пересоздаваемые кадром. */
#purse .res *{pointer-events:none;}
.res{display:flex;align-items:center;justify-content:center;gap:6px;padding:0 8px;height:100%;flex:1 1 0;min-width:0;
  position:relative;overflow:hidden;border:1px solid transparent;border-right-color:var(--line);border-radius:0;background:transparent;}
.res:last-child{border-right-color:transparent;}
.res.short{border-color:rgba(255,90,77,.4);}
/* amount + flow share one "value line" (.rv); the amount owns the room (flex:0 0 auto),
   the flow rate clips first (phones stack the two — mobile-console.css). */
.rv{display:flex;align-items:baseline;justify-content:center;gap:3px;min-width:0;overflow:hidden;flex:0 1 auto;}
.res em{font:var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;font-style:normal;white-space:nowrap;
  flex:0 1 auto;min-width:0;overflow:hidden;}
.res em.up{color:var(--grn,#5ff0a8);}
.res em.dn{color:var(--red,#ff5a4d);}
.res.dead{opacity:.34;}
/* bare icon, no boxed background. The icon is an inline SVG (stroke:currentColor),
   tinted with the resource's accent colour; the number stays near-white. */
.res i{flex:0 0 auto;font-style:normal;font-size:14px;line-height:1;color:#a9bec1;
  font-variant-emoji:text;}
.res i svg{display:block;width:15px;height:15px;}
.res[data-res="credits"] i{color:var(--rc-credits);}
.res[data-res="metal"] i{color:var(--rc-metal);}
.res[data-res="food"] i{color:var(--rc-food);}
.res[data-res="energy"] i{color:var(--rc-energy);}
.res[data-res="microelectronics"] i{color:var(--rc-microelectronics);}
/* deficit wins over the accent — a resource in the red reads RED, as before */
.res.short i{color:var(--red,#ff5a4d);text-shadow:0 0 6px rgba(255,90,77,.5);}
/* resource-tinted tokens in prose (costs, market rows, tech/yield lines).
   [data-desc] covers the division designer's self-describing cost spans. */
.rc-credits,[data-desc="res:credits"]{color:var(--rc-credits);}
.rc-metal,[data-desc="res:metal"]{color:var(--rc-metal);}
.rc-food,[data-desc="res:food"]{color:var(--rc-food);}
.rc-energy,[data-desc="res:energy"]{color:var(--rc-energy);}
.rc-microelectronics,[data-desc="res:microelectronics"]{color:var(--rc-microelectronics);}
/* Inline resource icon (curIc): the SAME SVG the top bar draws, sized for prose and
   sitting on the text baseline. One icon + one accent everywhere — the bar teaches
   the player once, every cost/market/tech line reads instantly after that. */
.ri{display:inline-flex;vertical-align:-2px;}
.ri svg{display:block;width:13px;height:13px;}
/* A cost chip (cost()): icon + amount in the resource's accent, tabular digits so
   stacked prices align. Bare like the bar capsules — no boxes, the colour IS the
   grouping. */
.rcost{display:inline-flex;align-items:center;gap:3px;white-space:nowrap;
  font-variant-numeric:tabular-nums;}
/* Not enough of this resource: the chip reads RED (deficit wins over the accent,
   same rule as the bar) and carries the exact gap — «−N», slightly subdued so the
   price stays the loudest number. */
.rcost.short{color:var(--red,#ff5a4d);}
.rcost.short em.lack{font-style:normal;font-size:max(var(--fs-caption),.86em);opacity:.85;
  text-shadow:0 0 6px rgba(255,90,77,.35);}
.rcost-free{opacity:.75;}
/* UI-RES2: суффикс скорости у чипа («/ч», «/д») — приглушён, чтобы громким оставалось
   ЧИСЛО, а единица читалась как сноска при нём. */
.rc-per{font-style:normal;font-size:max(var(--fs-caption),.82em);opacity:.6;margin-left:1px;}
.res b{color:#e6eeef;font-weight:700;font-size:var(--fs-body);font-variant-numeric:tabular-nums;
  white-space:nowrap;flex:0 0 auto;}
/* UIX-4.1: «+N» под плашкой ресурса (purseFloats.ts). Живёт в body, а не в плашке: плашку
   перерисовывает patchPurse и обрезает её overflow. Без движения (.still) число не уплывает,
   а гаснет на месте. 42 — над листом «Ещё» (41), под окнами (44+). */
.purse-float{position:fixed;z-index:42;transform:translate(-50%,0);pointer-events:none;white-space:nowrap;
  font-size:calc(14px * var(--pcz,1));font-weight:700;font-variant-numeric:tabular-nums;
  text-shadow:0 1px 4px #000,0 0 2px #000;animation:purse-float 1s ease-out forwards;}
.purse-float.up{color:var(--grn,#5ff0a8);}
.purse-float.dn{color:var(--red,#ff5a4d);}
.purse-float.still{animation:purse-fade 1s linear forwards;}
@keyframes purse-float{0%{opacity:0;transform:translate(-50%,-2px);}15%{opacity:1;}
  100%{opacity:0;transform:translate(-50%,16px);}}
@keyframes purse-fade{0%,60%{opacity:1;}100%{opacity:0;}}
/* player emblem — a console crest the player picks in the main menu (hub), worn in the
   TOP-LEFT corner. Tap → player dossier (bubbles to the .crest handler). */
#crestmark{width:34px;height:34px;border-radius:50%;flex:0 0 auto;cursor:pointer;padding:0;
  display:grid;place-items:center;font-size:17px;color:var(--cyan);font-variant-emoji:text;
  background:rgba(3,12,16,.7);border:1px solid var(--line-hi);
  box-shadow:inset 0 0 10px rgba(53,214,230,.14),0 0 10px rgba(53,214,230,.12);
  text-shadow:0 0 8px rgba(53,214,230,.5);}
#crestmark:hover,#crestmark:active{background:rgba(53,214,230,.16);}
/* PvE wave readout (PVR-1.2) — стоит сразу за часами, потому что это то же измерение:
   сколько осталось до следующего события мира.
   КРАСНЫЙ, а не амбер: первая редакция была амберной, и на снимке она оказалась близнецом
   золотого чипа Суверенов в двух сантиметрах правее — угроза и деньги читались одинаково.
   Красный (--red) в этой палитре занят опасностью и с золотом не путается.
   Без пульсации: строка висит весь матч, мигающая угроза на полчаса утомляет и перестаёт
   читаться как сигнал вообще. */
/* Задачи забега — мятный чип-кнопка панели (заказ владельца 2026-09-24). Мята, а не
   красный волны и не золото Суверенов: задача — то, что игрок делает сам, и цвет её
   меток на карте тот же. Стоит ПЕРЕД волной, чтобы на узком экране не уехать за край. */
#devline .dl-missions{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;margin-left:10px;padding:2px 10px;
  border-radius:11px;cursor:pointer;color:#8ff5c8;font:700 var(--fs-body)/1.4 inherit;white-space:nowrap;
  font-variant-numeric:tabular-nums;background:rgba(143,245,200,.1);border:1px solid rgba(143,245,200,.5);}
#devline .dl-missions[aria-expanded="true"]{background:rgba(143,245,200,.22);border-color:#8ff5c8;}
#devline .dl-missions i{font-style:normal;}
#missionpanel{position:fixed;top:calc(var(--tbh) + 34px);right:18px;z-index:44;width:min(360px,calc(100vw - 24px));
  max-height:min(60vh,420px);overflow:auto;padding:10px 12px;border-radius:12px;color:var(--ink);
  background:rgba(4,16,18,.98);border:1px solid rgba(143,245,200,.55);box-shadow:0 8px 28px rgba(0,0,0,.55),0 0 16px rgba(143,245,200,.12);}
#missionpanel[hidden]{display:none;}
#missionpanel .mp-head{display:flex;align-items:center;justify-content:space-between;gap:8px;color:#8ff5c8;
  font-size:var(--fs-body);}
#missionpanel .mp-close{min-width:32px;min-height:32px;border-radius:6px;font-size:16px;}
#missionpanel .mp-hint{margin:2px 0 8px;color:var(--dim);font-size:var(--fs-caption);}
#missionpanel .mp-row{display:grid;grid-template-columns:18px 1fr auto;align-items:center;gap:2px 8px;width:100%;
  margin:0 0 6px;padding:8px 10px;border-radius:9px;text-align:left;font:inherit;font-size:var(--fs-body);color:var(--ink);
  background:rgba(143,245,200,.05);border:1px solid rgba(143,245,200,.22);}
#missionpanel button.mp-row{cursor:pointer;}
#missionpanel button.mp-row:hover{background:rgba(143,245,200,.12);border-color:rgba(143,245,200,.5);}
#missionpanel .mp-row.done{opacity:.7;}
#missionpanel .mp-row.failed{opacity:.6;border-color:rgba(255,90,77,.35);}
#missionpanel .mp-row.failed .mp-mark,#missionpanel .mp-row.failed .mp-prog{color:#ff8f86;}
#missionpanel .mp-mark{grid-row:1/3;font-style:normal;color:#8ff5c8;}
#missionpanel .mp-prog{color:#8ff5c8;font-variant-numeric:tabular-nums;}
#missionpanel .mp-reward{grid-column:2;display:flex;gap:10px;font-size:var(--fs-caption);font-variant-numeric:tabular-nums;}
#missionpanel .mp-reward i{font-style:normal;}
#missionpanel .mp-reward .tw-data{color:var(--cur-data);}
#missionpanel .mp-reward .tw-warrants{color:var(--cur-warrants);}
#missionpanel .mp-go{grid-column:3;font-size:var(--fs-caption);color:#8ff5c8;text-decoration:underline;text-underline-offset:2px;}
#devline .dl-wave .dl-short{display:none;}
body.mobile-ui #devline .dl-wave .dl-full{display:none;}
body.mobile-ui #devline .dl-wave .dl-short{display:inline;}
#devline .dl-wave{flex:0 0 auto;margin-left:10px;padding:2px 9px;border-radius:11px;
  color:#ffb3aa;font-weight:700;font-size:var(--fs-body);line-height:1;
  font-variant-numeric:tabular-nums;white-space:nowrap;
  background:rgba(255,90,77,.08);border:1px solid rgba(255,90,77,.42);}
/* PVR-4.7: осада «Поглощения мира» над своим миром — тревога ярче волны. */
#devline .dl-siege{flex:0 0 auto;margin-left:10px;padding:2px 9px;border-radius:11px;
  color:#fff;font-weight:700;font-size:var(--fs-body);line-height:1;
  font-variant-numeric:tabular-nums;white-space:nowrap;
  background:rgba(255,90,77,.5);border:1px solid #ff5a4d;}
/* donate currency (Суверены ◆, gold) sits UNDER the resource bar on the status line,
   pushed to the right end — so the resource chips get the full top-bar width for numbers.
   Заказ владельца 2026-09-23: фишка — ПРИМАНКА; 2026-09-24: «сделай красивой» — прежняя
   сплошная жёлтая таблетка спорила с голографическим HUD. Теперь это та же стеклянная
   плашка, что у HUD, но в золоте: тёмное стекло с золотой кромкой, светящийся гранёный
   самоцвет, число золотым градиентом и золотая кнопка «+» — пополнить. Живость — мягкое
   дыхание кромки и редкий блик, а не мигание всей кнопки. */
/* Строка статуса прокручивается вбок; когда она шире экрана (телефон, сохранение соло,
   досье Роя), фишка уезжала за край. sticky держит её у правого края всегда. */
/* …а хвост соседнего чипа, уехавший в правый отступ строки (14px), прячет маска: сама
   фишка стоит левее отступа и маской не задета. */
#devline{-webkit-mask-image:linear-gradient(to left,transparent 14px,#000 14px);
  mask-image:linear-gradient(to left,transparent 14px,#000 14px);}
:is(#devline,#hubwallet) .dl-donate{position:sticky;right:0;z-index:1;overflow:hidden;margin-left:auto;flex:0 0 auto;display:flex;align-items:center;
  gap:7px;height:26px;padding:0 3px 0 6px;border-radius:8px;cursor:pointer;
  font:800 var(--fs-body)/1 inherit;font-variant-numeric:tabular-nums;white-space:nowrap;
  background:linear-gradient(180deg,rgba(66,46,8,.94) 0%,rgba(26,18,4,.96) 100%);
  border:1px solid rgba(255,207,98,.75);
  box-shadow:0 0 0 1px rgba(0,0,0,.55),0 0 12px rgba(255,186,52,.3),inset 0 1px 0 rgba(255,238,176,.28),
    inset 0 -6px 12px rgba(0,0,0,.35);
  animation:donateBreath 3.2s ease-in-out infinite;transition:transform .12s,filter .2s;}
:is(#devline,#hubwallet) .dl-donate:hover{transform:translateY(-1px);filter:brightness(1.15);}
:is(#devline,#hubwallet) .dl-donate:active{transform:translateY(1px);filter:brightness(.95);}
:is(#devline,#hubwallet) .dl-donate:focus-visible{outline:2px solid #ffe28a;outline-offset:2px;}
/* самоцвет: заливка гранями + свечение — читается даже крошечным на телефоне */
:is(#devline,#hubwallet) .dl-donate i{display:grid;place-items:center;width:18px;height:18px;color:#fff1bf;
  filter:drop-shadow(0 0 4px rgba(255,196,70,.9));}
:is(#devline,#hubwallet) .dl-donate i svg{display:block;width:18px;height:18px;fill:rgba(255,190,56,.55);stroke-width:1.2;}
:is(#devline,#hubwallet) .dl-donate b{font-weight:900;color:#ffd978;
  background:linear-gradient(180deg,#fff6d2 0%,#ffd466 55%,#e9a326 100%);
  -webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;
  text-shadow:0 0 10px rgba(255,190,60,.25);}
/* «+» — пополнить: золотая клавиша внутри плашки */
:is(#devline,#hubwallet) .dl-donate em{display:grid;place-items:center;width:20px;height:20px;border-radius:6px;
  font-style:normal;font-weight:900;font-size:15px;line-height:1;color:#3b2500;
  background:linear-gradient(180deg,#ffec9e 0%,#ffc93f 55%,#e59a17 100%);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.65),inset 0 -1px 0 rgba(120,70,0,.5),0 0 8px rgba(255,190,60,.5);}
/* блик: узкая светлая полоса раз в несколько секунд */
:is(#devline,#hubwallet) .dl-donate::after{content:"";position:absolute;top:-40%;left:-40%;width:22%;height:180%;
  background:linear-gradient(90deg,transparent,rgba(255,244,200,.45),transparent);transform:rotate(18deg);
  animation:donateShine 5s ease-in-out infinite;pointer-events:none;}
@keyframes donateBreath{
  0%,100%{border-color:rgba(255,207,98,.6);
    box-shadow:0 0 0 1px rgba(0,0,0,.55),0 0 8px rgba(255,186,52,.22),inset 0 1px 0 rgba(255,238,176,.28),inset 0 -6px 12px rgba(0,0,0,.35);}
  50%{border-color:rgba(255,226,140,.95);
    box-shadow:0 0 0 1px rgba(0,0,0,.55),0 0 16px rgba(255,196,70,.5),inset 0 1px 0 rgba(255,238,176,.28),inset 0 -6px 12px rgba(0,0,0,.35);}}
@keyframes donateShine{0%,70%{left:-40%;}100%{left:130%;}}
@media (prefers-reduced-motion:reduce){
  :is(#devline,#hubwallet) .dl-donate,:is(#devline,#hubwallet) .dl-donate::after{animation:none;}
  :is(#devline,#hubwallet) .dl-donate::after{display:none;}}
/* ремонт за Суверены в карточке флота (забег Sector Zero): та же золотая плашка в малом */
.chip-sov{flex:0 0 auto;display:inline-flex;align-items:center;gap:4px;padding:3px 8px;font-size:var(--fs-caption);cursor:pointer;
  color:#ffd978;border:1px solid rgba(255,207,98,.7);border-radius:6px;
  background:linear-gradient(180deg,rgba(66,46,8,.9),rgba(26,18,4,.92));
  box-shadow:0 0 8px rgba(255,186,52,.22),inset 0 1px 0 rgba(255,238,176,.25);}
.chip-sov:hover{filter:brightness(1.15);box-shadow:0 0 12px rgba(255,196,70,.4),inset 0 1px 0 rgba(255,238,176,.25);}
.chip-sov i{display:grid;place-items:center;width:12px;height:12px;color:#fff1bf;filter:drop-shadow(0 0 3px rgba(255,196,70,.8));}
.chip-sov i svg{display:block;width:12px;height:12px;fill:rgba(255,190,56,.55);}
.chip-sov b{font-weight:900;}
#toasts{position:fixed;left:50%;top:calc(var(--tbh) + 50px);transform:translateX(-50%);z-index:40;display:flex;
  flex-direction:column;align-items:center;gap:6px;pointer-events:none;max-width:min(92vw,520px);}
#toasts .toast{pointer-events:auto;cursor:pointer;background:rgba(3,14,18,.88);border:1px solid var(--line-hi);
  border-radius:3px;padding:7px 12px;font:var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--fg);
  box-shadow:0 0 14px rgba(40,200,210,.14);animation:toast-in .18s ease-out;max-width:100%;
  overflow-wrap:anywhere;line-height:1.45;}
#toasts .toast.jump{border-color:var(--cyan);}
/* PT-07: хранилище браузера не принимает записи. Плашка — первая в стопке тостов и не
   гаснет сама: её снимает удачная запись или ✕. */
/* Ширина своя (max-content под потолком): стопка стоит от середины экрана, и без неё
   плашка на телефоне сжималась в половину ширины, в шесть строк. */
#savewarn{pointer-events:auto;display:flex;align-items:center;gap:6px;width:max-content;max-width:min(92vw,520px);
  background:rgba(24,15,3,.92);border:1px solid var(--amber);border-radius:3px;padding:0 0 0 12px;
  font:var(--fs-body) var(--sf-font);color:var(--fg);line-height:1.45;overflow-wrap:anywhere;}
#savewarn span{padding:7px 0;}
#savewarn .btn-x{flex:none;width:40px;min-height:40px;margin:2px;border-radius:3px;font-size:20px;line-height:1;}
#toasts .toast.out{opacity:0;transform:translateY(-6px);transition:opacity .4s ease,transform .4s ease;}
@keyframes toast-in{from{opacity:0;transform:translateY(-8px);}to{opacity:1;transform:none;}}
#speedbar{position:fixed;right:14px;bottom:14px;z-index:24;display:flex;align-items:center;gap:4px;
  padding:5px 7px;background:rgba(3,12,16,.78);border:1px solid var(--line-hi);border-radius:3px;
  box-shadow:0 0 16px rgba(40,200,210,.10);transition:bottom .2s ease;}
/* --sheeth = ИЗМЕРЕННАЯ высота листа (ставит renderPanel через ResizeObserver).
   34vh здесь — только фолбэк до первого замера: лист растёт по содержимому при
   max-height:34vh, поэтому догадка в vh отрывала бы плавающие элементы от него. */
body.sheet-open #speedbar{bottom:calc(var(--sheeth,34vh) + 12px);}
#fps{position:fixed;top:calc(var(--tbh) + 36px);right:10px;z-index:25;pointer-events:none;
  font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--grn);opacity:.72;
  text-shadow:0 0 6px rgba(0,0,0,.85);}
.spd button{min-width:30px;height:26px;padding:0 5px;border-radius:2px;cursor:pointer;font:var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;
  background:transparent;color:var(--dim);border:1px solid var(--line-hi);}
.spd button.on{background:rgba(53,214,230,.10);color:var(--cyan);border-color:var(--cyan);box-shadow:inset 0 0 8px rgba(53,214,230,.08);}
.spd .spddiv{width:1px;height:18px;background:var(--line-hi);margin:0 2px;}
.spd .spdmini{min-width:26px;font-size:var(--fs-caption);opacity:.9;}
.spd .sep{width:1px;height:18px;background:var(--line-hi);margin:0 4px;flex:0 0 auto;}
/* забег Sector Zero (matchExits.ts, правило 6): только пауза и его темп — ‖ ▶ ▶▶, на ПК и
   на телефоне (в дев-забеге ещё ▶▶▶). Множители сбили бы темп забега. */
.spd.spd-run .spddiv,.spd.spd-run .spd-mult-legacy,.spd.spd-run .spd-mult-pc{display:none;}
.spd.spd-run #spd-fast{display:inline-block;}
/* speed-multiplier sets: mobile keeps the legacy chips, PC swaps in 1/30/60/120. The
   wrappers are display:contents so their buttons flow in the speedbar flex row. */
.spd .spd-mult-legacy{display:contents;}
.spd .spd-mult-pc{display:none;}
#cmdbar{position:fixed;left:50%;transform:translateX(-50%);bottom:14px;z-index:26;display:none;align-items:center;
  gap:6px;padding:6px 8px;background:rgba(3,12,16,.88);border:1px solid var(--line-hi);border-radius:3px;
  box-shadow:0 0 22px rgba(40,200,210,.14);}
#cmdbar.show{display:flex;}
#cmdbar .cmdlabel{color:var(--dim);font-size:var(--fs-caption);padding-right:4px;white-space:nowrap;}
/* CHAIN-UX: подпись полоски режима «Приказ» — в отличие от .cmdlabel ВИДНА и на
   телефоне (счётчик шагов и «~T» — суть полоски, не декор) */
#cmdbar .chlabel{color:var(--cyan);font-size:var(--fs-caption);padding:0 6px;white-space:nowrap;}
#cmdbar .chlabel b{color:#eafffb;font-variant-numeric:tabular-nums;}
#cmdbar .chlabel .chhint{color:var(--dim);font-style:normal;}
#cmdbar .chlabel .chwarn{color:var(--amber,#f5cf6b);cursor:help;}
/* Вид кнопок ряда — один из трёх стилей (.btn-main/.btn-second/.btn-quiet, UIX-11.1), вместе с
   состояниями: включённый режим (.on), красный «Стоп» (.danger), серая кнопка с причиной
   (aria-disabled — нажатие объясняет запрет). Здесь только размер и раскладка. */
#cmdbar button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;
  min-width:48px;height:44px;padding:4px 7px;font-size:var(--fs-caption);border-radius:9px;}
#cmdbar button .ci{font-size:17px;line-height:1;}
#cmdbar button .cl{font-size:var(--fs-caption);}
/* 🔥 режим огня: поповер-меню над командным рядом (одна кнопка → выбор режима) */
#cmdbar .cmdpop{position:absolute;bottom:calc(100% + 8px);right:0;display:flex;flex-direction:column;gap:4px;
  padding:6px;background:rgba(3,12,16,.94);border:1px solid var(--line-hi);border-radius:3px;
  box-shadow:0 0 18px rgba(40,200,210,.18);min-width:230px;}
#cmdbar .cmdpop button{flex-direction:row;justify-content:flex-start;gap:8px;height:auto;min-width:0;
  padding:7px 10px;text-align:left;}
#cmdbar .cmdpop button b{font-size:var(--fs-caption);white-space:nowrap;}
#cmdbar .cmdpop button span{font-size:var(--fs-caption);color:var(--dim);text-transform:none;}
/* ⮐ окошко авто-отхода (2026-09-23): порог корпуса одним тапом — ряд крупных «таблеток»,
   текущий порог подсвечен; ниже — где флот соберётся. */
#cmdbar .cmdpop.cmdpop-retr{min-width:min(300px,88vw);gap:8px;padding:10px;}
#cmdbar .cmdpop-retr p{margin:0;color:var(--cyan);font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;}
#cmdbar .cmdpop-retr .retr-row{display:flex;gap:6px;}
#cmdbar .cmdpop-retr .retr-row button{flex:1;justify-content:center;padding:9px 4px;border-radius:6px;min-height:38px;}
#cmdbar .cmdpop-retr .retr-row button b{font-size:var(--fs-body);}
#cmdbar .cmdpop-retr .retr-hint{font-size:var(--fs-caption);color:var(--dim);}
/* ⇅ десант (GRND-1): тот же поповер, но не список приказов, а строки «кого и сколько».
   Кнопки в нём — компактные глифы в ряд, поэтому базовые правила .cmdpop button
   (широкая строка с текстом слева) для .tbtns переопределяются. */
#cmdbar .cmdpop.tpop{min-width:min(320px,86vw);max-width:min(360px,92vw);gap:0;padding:8px 10px 10px;
  max-height:min(58vh,420px);overflow-y:auto;-webkit-overflow-scrolling:touch;}
#cmdbar .tpop .thead{color:var(--cyan);font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;
  white-space:nowrap;}
#cmdbar .tpop .tlegend{color:var(--dim);font-size:var(--fs-caption);margin:2px 0 4px;}
#cmdbar .tpop .trow{display:grid;grid-template-columns:1fr auto;gap:6px;align-items:center;
  padding:6px 0;border-top:1px solid var(--line);}
#cmdbar .tpop .tinfo{display:flex;flex-direction:column;gap:1px;min-width:0;}
#cmdbar .tpop .tname{display:flex;align-items:center;gap:4px;color:var(--ink);
  font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
#cmdbar .tpop .tcnt{color:var(--dim);font:var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;font-variant-numeric:tabular-nums;}
#cmdbar .tpop .tcnt em{color:var(--amber);font-style:normal;}
#cmdbar .tpop .tbtns{display:flex;align-items:center;gap:3px;}
#cmdbar .tpop .tbtns button{flex-direction:row;justify-content:center;gap:0;min-width:30px;width:30px;
  height:30px;padding:0;text-align:center;font-size:var(--fs-body);border-radius:5px;}
/* пресеты «до упора» — форма и вес отличаются от мелкого шага, чтобы под пальцем
   ▲ и + не читались как одна кнопка: шаг — вторичная кнопка в рамке, пресет — тихая */
#cmdbar .tpop .tbtns button.tall{font-size:var(--fs-caption);}
#cmdbar .tpop .tdelta{min-width:30px;text-align:center;color:var(--dim);
  font:700 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;font-variant-numeric:tabular-nums;}
#cmdbar .tpop .tdelta.pos{color:var(--grn);}
#cmdbar .tpop .tdelta.neg{color:var(--amber);}
#cmdbar .tpop .tnote{color:var(--dim);font-size:var(--fs-caption);line-height:1.45;margin-top:5px;}
#cmdbar .tpop .tnote.warn{color:var(--amber);}
#cmdbar .tpop .tacts{display:flex;gap:8px;margin-top:9px;}
#cmdbar .tpop .tacts .cbtn{flex-direction:row;justify-content:center;height:auto;min-width:0;
  padding:9px 8px;text-align:center;}
/* Ряд команд ПРИВЯЗАН к листу, а не к догадке о его высоте: лист приклеен к низу и
   растёт по содержимому (max-height:34vh), поэтому короткий лист — мир без построек,
   флот без груза — оставлял между ними дыру в треть экрана. --sheeth приходит замером
   (см. renderPanel), 34vh остаётся фолбэком до первого кадра. */
body.sheet-open #cmdbar{bottom:calc(var(--sheeth,34vh) + 12px);}

/* contextual build/ship tiles — live inside the build menu + fleet panel (icon +
   cost/count); tap one for the full dossier, with a "Build here" action for buildables. */
.ptiles{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 8px;}
.ptile{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:54px;min-height:50px;
  padding:6px 7px;cursor:pointer;background:rgba(53,214,230,.05);border:1px solid var(--line-hi);border-radius:5px;color:var(--cyan);}
.ptile{position:relative;}
.ptile.vet{border-color:rgba(240,196,106,.55);}
.ptile .pt-vet{position:absolute;top:3px;left:4px;line-height:0;}
.sc-vet{display:flex;align-items:center;gap:6px;margin:4px 0 2px;font-size:var(--fs-caption);color:#f0c46a;}
.ptile:hover{border-color:var(--cyan);background:rgba(53,214,230,.14);box-shadow:0 0 8px rgba(53,214,230,.25);}
.ptile:active{background:rgba(53,214,230,.24);}
/* committed one-per-planet building — dimmed, non-ordering (still hover-describes) */
.ptile.locked{opacity:.4;cursor:not-allowed;background:rgba(120,140,150,.05);border-color:var(--line);color:var(--dim);}
.ptile.locked:hover{border-color:var(--line);background:rgba(120,140,150,.08);box-shadow:none;}
.ptile.locked .pt-ic{color:var(--dim);}
.ptile .pt-ic{font-size:18px;line-height:1;}
.ptile .pt-c{font-size:var(--fs-caption);color:var(--dim);white-space:nowrap;}
.pt-mods{display:flex;flex-wrap:wrap;gap:1px;justify-content:center;max-width:70px;}
.pt-mod{font-size:var(--fs-caption);line-height:1.1;padding:0 1px;border-radius:2px;white-space:nowrap;}
/* подпись построенного здания: имя обязано читаться, поэтому плитка растягивается под
   него и переносит длинное имя в две строки, а не режет многоточием — обрезанное
   «Salvage Metal…» отвечает на вопрос «что это» не лучше голой иконки */
.ptile .pt-n{font-size:var(--fs-caption);line-height:1.15;color:var(--ink);text-align:center;max-width:76px;}
.ptile.built{min-width:70px;padding-left:6px;padding-right:6px;}
/* Bytro-карточка: SVG-силуэт в тайле + мини-бар корпуса стека */
.ptile .pt-ic .uglyph{display:block;}
/* Силуэт-глиф корабля, встроенный в текстовые/inline-слоты меню (кнопки корпусов,
   строки состава, шапка досье, «построить здесь») — центрируем по строке. */
.uglyph{vertical-align:middle;}
.bicon .uglyph,.cx-ic .uglyph,.cn-hic .uglyph,.ch-ic .uglyph{display:block;}
.ptile .pt-hp{width:36px;height:3px;background:rgba(255,255,255,.12);border-radius:2px;overflow:hidden;}
.ptile .pt-hp i{display:block;height:100%;background:#3ad17a;}
.ptile .pt-hp.low i{background:#ff5a4d;}
/* числа корпуса стека под полоской: «осталось/всего» (заказ владельца 2026-09-25) */
.ptile .pt-hpn{font-size:var(--fs-caption);line-height:1;color:var(--dim);white-space:nowrap;font-variant-numeric:tabular-nums;}
/* шапочный ХП-бар армии + ненавязчивый золотой чип платного ремонта */
.hullrow{display:flex;align-items:center;gap:7px;}
.hullrow .hico{opacity:.8;flex:0 0 auto;}
.hullrow .hbar{flex:1;height:7px;background:rgba(255,255,255,.09);border:1px solid var(--line);overflow:hidden;}
.hullrow .hbar i{display:block;height:100%;background:#3ad17a;}
.hullrow .hbar.low i{background:#ff5a4d;}
.hullrow .hbar.sh i{background:#35d6e6;}
.hullrow b{flex:0 0 auto;font-size:var(--fs-caption);}
.holdmeters{display:grid;gap:8px;margin:8px 0;padding:9px 10px;background:rgba(5,19,29,.65);border:1px solid var(--line);border-radius:8px;}
.holdmeter-head,.holdmeter-note{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;}
.holdmeter-head{font-size:var(--fs-caption);color:var(--ink);}
.holdmeter-head>span{color:var(--hold-color);}
.holdmeter-head b{font-variant-numeric:tabular-nums;white-space:nowrap;}
.holdmeter-track{display:flex;height:6px;margin:5px 0;background:rgba(190,219,229,.13);border-radius:2px;overflow:hidden;}
.holdmeter-track i{display:block;height:100%;background:var(--hold-color);flex:none;}
.holdmeter-track i.reserved{background:repeating-linear-gradient(120deg,transparent 0 3px,var(--hold-color) 3px 5px);}
.holdmeter-note{font-size:var(--fs-caption);line-height:1.5;color:#a9bcc6;}
.holdmeter-loading{color:var(--hold-color);}
.holdmeter.over .holdmeter-head b,.holdmeter.over .holdmeter-note{color:#ff8b7e;}
.chip-gold{flex:0 0 auto;padding:3px 8px;font-size:var(--fs-caption);cursor:pointer;color:#ffd76a;
  background:rgba(255,215,106,.08);border:1px solid rgba(255,215,106,.45);border-radius:4px;white-space:nowrap;}
.chip-gold:hover{background:rgba(255,215,106,.18);box-shadow:0 0 8px rgba(255,215,106,.25);}
/* ECON-4: net-подпись «→ N ¤» в биде книги (получатель кредитов платит комиссию) */
.mk-net{color:var(--dim);font-size:var(--fs-caption);margin-left:6px;}
/* ECON-3а: экспресс-ремонт за металл у дока — «обычная» пара к золотому чипу */
.chip-metal{flex:0 0 auto;padding:3px 8px;font-size:var(--fs-caption);cursor:pointer;color:var(--cyan);
  background:rgba(53,214,230,.07);border:1px solid rgba(53,214,230,.45);border-radius:4px;white-space:nowrap;}
.chip-metal:hover{background:rgba(53,214,230,.16);box-shadow:0 0 8px rgba(53,214,230,.25);}
/* тап по имени армии (заголовок карточки → сводка) */
.ptitle-btn{background:none;border:0;padding:0;margin:0;cursor:pointer;text-align:left;
  color:var(--ink);font:inherit;font-weight:700;letter-spacing:inherit;}
.ptitle-btn:hover{color:var(--cyan);}
/* пресеты палитры соперников в настройках */
.set-pals{flex-wrap:wrap;}
.set-pal{padding:5px 10px;font-size:var(--fs-caption);cursor:pointer;color:var(--dim);
  background:rgba(53,214,230,.05);border:1px solid var(--line-hi);border-radius:4px;}
.set-pal.on{color:var(--cyan);border-color:var(--cyan);background:rgba(53,214,230,.14);}
.set-ctl input[type=color]{width:42px;height:26px;padding:0;border:1px solid var(--line-hi);
  border-radius:4px;background:none;cursor:pointer;}
/* mini tile (ground garrison): a nameless icon·count chip — hover/tap dossier names it */
.ptile.mini{flex-direction:row;gap:6px;min-width:0;min-height:0;padding:7px 11px;}
.ptile.mini .pt-c{font-size:var(--fs-body);color:var(--ink);font-weight:700;}
/* long-press name bubble over a codex tile (mobile — touch has no hover/title) */
#holdtip{position:fixed;z-index:60;display:none;max-width:70vw;padding:6px 10px;pointer-events:none;
  background:rgba(4,16,22,.96);border:1px solid var(--cyan);border-radius:7px;color:var(--cyan);
  font-size:var(--fs-body);font-weight:600;box-shadow:0 4px 14px rgba(0,0,0,.5);}
/* ONB-1 spotlight — guide-mark overlay (engine: src/spotlight.ts, adapter: src/spotlightDom.ts).
   z-50 sits ABOVE the HUD (top-bar 30, toasts 40) but BELOW critical modals (endscreen 56,
   settings 59, scipick/holdtip 60). The four .sl-dim panels frame the target; the element
   shows through the gap. .sl-passthrough (action/state steps) lets HUD clicks reach the map;
   default (tap steps) swallows them so «Далее» is the only way forward. */
#spotlight{position:fixed;inset:0;z-index:50;display:none;}
#spotlight .sl-dim{position:fixed;background:rgba(2,8,11,.72);pointer-events:auto;}
/* action/state steps: the player must operate the real HUD — let clicks through AND
   drop the dimming so the map stays fully legible (only the ring marks the target).
   BUG (found live: "built the mine window, nothing lets me build"): the four .sl-dim
   panels going pointer-events:none was not enough — #spotlight ITSELF is a
   position:fixed;inset:0 box at z-index 50 covering the full viewport, and a plain
   div defaults to pointer-events:auto, so it kept swallowing every tap in the GAP
   between the dim panels too (i.e. exactly over the real HUD the player was supposed
   to operate) on every non-tap step. The root must go passthrough too; .sl-bubble
   (skip/next) stays clickable because a child's explicit pointer-events:auto
   overrides an ancestor's :none. */
#spotlight.sl-passthrough{pointer-events:none;}
#spotlight.sl-passthrough .sl-dim{pointer-events:none;background:transparent;}
/* Запертый шаг (.sl-gate, src/tourGate.ts): нажать можно ТОЛЬКО подсвеченное место.
   Корень пропускает нажатия (иначе он же, как box inset:0, съел бы тап в самом окне —
   см. разбор выше), а четыре затемняющие панели вокруг цели их ГЛУШАТ и остаются
   видимыми: тёмный экран с одним светлым окном и есть сообщение «жать сюда». */
/* Шаг-подсказка про жесты (.sl-hands, src/tourGate.ts, правило 5): без цели пузырёк
   встаёт по центру экрана — ровно туда, где игрок и будет крутить колесо. Тело пузырька
   пропускает жест на карту, кликабельными остаются только его кнопки. */
#spotlight.sl-hands .sl-bubble{pointer-events:none;}
#spotlight.sl-hands .sl-btns{pointer-events:auto;}
#spotlight.sl-gate{pointer-events:none;}
#spotlight.sl-gate .sl-dim{pointer-events:auto;}
/* Gold blink, not the theme's usual cyan: the ring marks "tap HERE" specifically —
   it needs to read as a distinct call-to-action against the cyan HUD, not blend into
   it as one more glowing panel. */
#spotlight .sl-ring{position:fixed;border:2px solid var(--amber);border-radius:8px;pointer-events:none;
  box-shadow:0 0 0 2px rgba(255,180,58,.35),0 0 18px rgba(255,180,58,.55);animation:sl-pulse 1s ease-in-out infinite;}
@keyframes sl-pulse{0%,100%{box-shadow:0 0 0 2px rgba(255,180,58,.12),0 0 8px rgba(255,180,58,.2);opacity:.5;}
  50%{box-shadow:0 0 0 5px rgba(255,180,58,.6),0 0 28px rgba(255,180,58,.95);opacity:1;}}
#spotlight .sl-bubble{position:fixed;pointer-events:auto;max-width:min(320px,82vw);
  background:rgba(4,16,22,.97);border:1px solid var(--cyan);border-radius:10px;padding:13px 15px;
  box-shadow:0 6px 22px rgba(0,0,0,.55);color:var(--ink);}
#spotlight .sl-arrow{position:absolute;width:12px;height:12px;background:rgba(4,16,22,.97);
  border:1px solid var(--cyan);transform:rotate(45deg);}
#spotlight .sl-arrow[data-dir=up]{top:-7px;left:calc(50% - 6px);border-right:none;border-bottom:none;}
#spotlight .sl-arrow[data-dir=down]{bottom:-7px;left:calc(50% - 6px);border-left:none;border-top:none;}
#spotlight .sl-arrow[data-dir=left]{left:-7px;top:calc(50% - 6px);border-right:none;border-top:none;}
#spotlight .sl-arrow[data-dir=right]{right:-7px;top:calc(50% - 6px);border-left:none;border-bottom:none;}
#spotlight .sl-count{font-size:var(--fs-caption);font-weight:700;color:var(--cyan);margin-bottom:5px;}
#spotlight .sl-copy{font-size:14px;line-height:1.42;color:var(--ink);}
/* UIX-8.1: жесты анимацией вместо абзаца. Плитки (src/spotlightDom.ts, набор —
   decisions/mapGestures.ts): рисунок жеста, имя, что он делает. Палец и курсор — янтарные,
   как кольцо цели: это тот же призыв «сделай так». Рисунок без движения тоже читается —
   при «уменьшить движение» анимация стоит на базовом кадре. */
#spotlight .sl-gest{display:none;grid-template-columns:1fr 1fr;gap:6px;margin-top:10px;}
#spotlight .sl-g{margin:0;padding:6px 6px 7px;border:1px solid var(--line);border-radius:8px;
  background:rgba(255,255,255,.03);text-align:center;}
#spotlight .sl-g svg{display:block;width:64px;height:40px;margin:0 auto 3px;overflow:visible;}
#spotlight .sl-g figcaption{display:flex;flex-direction:column;gap:1px;line-height:1.25;}
#spotlight .sl-g b{font-size:var(--fs-body);color:var(--ink);font-weight:600;}
#spotlight .sl-g span{font-size:var(--fs-caption);color:var(--dim);}
#spotlight .sl-g .f,#spotlight .sl-press .finger{fill:var(--amber);fill-opacity:.85;}
#spotlight .sl-g .cur,#spotlight .sl-press .cur{fill:var(--ink);stroke:#04121a;stroke-width:1;stroke-linejoin:round;}
#spotlight .sl-g .tr{fill:none;stroke:var(--cyan);stroke-width:2;stroke-linecap:round;stroke-dasharray:3 3;opacity:.55;}
#spotlight .sl-g .rp,#spotlight .sl-press .rp{fill:none;stroke:var(--amber);stroke-width:2;opacity:.45;
  transform-box:fill-box;transform-origin:center;}
#spotlight .sl-g .r2{transform:scale(1.6);opacity:.25;}
#spotlight .sl-g .ring{fill:none;stroke:var(--amber);stroke-width:2.5;stroke-dasharray:100;stroke-dashoffset:25;
  transform-box:fill-box;transform-origin:center;transform:rotate(-90deg);}
#spotlight .sl-g .body{fill:none;stroke:var(--ink);stroke-width:2;opacity:.8;}
#spotlight .sl-g .box{fill:rgba(60,200,230,.08);stroke:var(--cyan);stroke-width:1.5;stroke-dasharray:4 3;
  transform-box:fill-box;transform-origin:0 0;}
/* Середина жеста — на 10 px правее и ниже середины цели: палец не закрывает подпись кнопки. */
#spotlight .sl-press{position:fixed;display:none;width:48px;height:48px;margin:-14px 0 0 -14px;pointer-events:none;}
#spotlight .sl-press svg{width:48px;height:48px;overflow:visible;}
#spotlight .sl-press .finger{fill-opacity:.55;stroke:#fff3d6;stroke-width:1.5;transform-box:fill-box;transform-origin:center;}
#spotlight .sl-press .cur{display:none;}
@media (hover:hover) and (pointer:fine){
  #spotlight .sl-press .finger{display:none;}
  #spotlight .sl-press .cur{display:block;}}
@media (prefers-reduced-motion:no-preference){
  #spotlight .sl-g .fa{animation:g-pinch-a 1.8s ease-in-out infinite;}
  #spotlight .sl-g .fb{animation:g-pinch-b 1.8s ease-in-out infinite;}
  #spotlight .sl-g[data-anim=swipe] .m,#spotlight .sl-g[data-anim=drag] .m{animation:g-slide 1.8s ease-in-out infinite;}
  #spotlight .sl-g .r1,#spotlight .sl-g .r2{animation:g-ripple 1.6s ease-out infinite;}
  #spotlight .sl-g .r2{animation-delay:.22s;}
  #spotlight .sl-g .ring{animation:g-hold 1.8s linear infinite;}
  #spotlight .sl-g .wh{animation:g-wheel 1.2s ease-in-out infinite;}
  #spotlight .sl-g .box{animation:g-box 2s ease-in-out infinite;}
  #spotlight .sl-g[data-anim=shift-box] .m{animation:g-box-cur 2s ease-in-out infinite;}
  #spotlight .sl-press .finger,#spotlight .sl-press .cur{animation:g-press 1.4s ease-in-out infinite;}
  #spotlight .sl-press .rp{animation:g-press-rp 1.4s ease-out infinite;}}
@keyframes g-pinch-a{0%,15%,100%{transform:translate(0,0);}55%,70%{transform:translate(-9px,5px);}}
@keyframes g-pinch-b{0%,15%,100%{transform:translate(0,0);}55%,70%{transform:translate(9px,-5px);}}
@keyframes g-slide{0%,10%{transform:translateX(0);opacity:1;}70%{transform:translateX(32px);opacity:1;}
  85%{transform:translateX(32px);opacity:0;}100%{transform:translateX(0);opacity:0;}}
@keyframes g-ripple{0%{transform:scale(.7);opacity:.8;}45%,100%{transform:scale(2.1);opacity:0;}}
@keyframes g-hold{0%{stroke-dashoffset:100;opacity:1;}65%{stroke-dashoffset:0;opacity:1;}100%{stroke-dashoffset:0;opacity:0;}}
@keyframes g-wheel{0%,100%{transform:translateY(0);}50%{transform:translateY(5px);}}
@keyframes g-box{0%,10%{transform:scale(.05);opacity:0;}20%{opacity:1;}70%,90%{transform:scale(1);opacity:1;}100%{transform:scale(1);opacity:0;}}
@keyframes g-box-cur{0%,10%{transform:translate(0,0);}70%,90%{transform:translate(34px,24px);}100%{transform:translate(34px,24px);opacity:0;}}
@keyframes g-press{0%,100%{transform:scale(1);}30%{transform:scale(.82);}45%{transform:scale(1);}}
@keyframes g-press-rp{0%,28%{transform:scale(.6);opacity:0;}32%{opacity:.85;}80%,100%{transform:scale(2.3);opacity:0;}}
#spotlight .sl-btns{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:12px;}
#spotlight .sl-skip{background:none;border:none;color:var(--dim);font-size:var(--fs-body);cursor:pointer;padding:4px 2px;}
#spotlight .sl-skip:hover{color:var(--ink);text-decoration:underline;}
#spotlight .sl-next{background:var(--cyan);border:none;color:#04121a;font-weight:700;font-size:var(--fs-body);
  padding:7px 16px;border-radius:7px;cursor:pointer;}
#spotlight .sl-next:hover{filter:brightness(1.08);}
/* TRN-2: этапное обучение — «Пропустить этап», «Свернуть» и кнопка «Подсказка», которая
   остаётся на экране, пока подсказка свёрнута. Кнопки этапа в строке переносятся: на
   телефоне четыре кнопки в одну строку не встают. */
#spotlight .sl-btns{flex-wrap:wrap;}
#spotlight .sl-skip-stage,#spotlight .sl-fold{background:none;border:1px solid var(--line);color:var(--ink);
  font-size:var(--fs-body);cursor:pointer;padding:5px 9px;border-radius:6px;}
#spotlight .sl-skip-stage:hover,#spotlight .sl-fold:hover{border-color:var(--cyan);}
#spotlight-chip{position:fixed;z-index:50;bottom:100px;right:14px;background:rgba(4,16,22,.95);
  border:1px solid var(--cyan);color:var(--cyan);font-weight:700;font-size:var(--fs-body);
  padding:7px 12px;border-radius:16px;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.5);}
#spotlight-chip:hover{filter:brightness(1.1);}
/* codex popup — full stats + description on tile click */
#codex{position:fixed;inset:0;z-index:46;display:none;align-items:center;justify-content:center;padding:18px;
  background:rgba(1,5,9,.55);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
#codex.show{display:flex;}
#codex .cxbox{width:min(440px,94vw);max-height:84vh;overflow:auto;background:var(--glass);border:1px solid var(--cyan);
  border-radius:10px;padding:16px 18px 14px;box-shadow:0 0 40px rgba(0,0,0,.6),inset 0 0 0 1px rgba(53,214,230,.06);}
.cx-head{display:flex;align-items:center;gap:10px;padding-bottom:10px;margin-bottom:10px;border-bottom:1px solid var(--line-hi);}
.cx-head .cx-ic{font-size:22px;color:var(--cyan);}
.cx-head b{font-size:16px;color:#eafffb;flex:1;}
.cx-head .cx-tag{font-size:var(--fs-caption);color:var(--dim);border:1px solid var(--line);padding:2px 6px;border-radius:2px;}
/* Число рядом с подписью (замечание владельца 2026-09-25): две колонки вместо строки по краям
   окна — на ПК окно шириной 800px, и «60» стояло в 700px от «Корпус». Колонка подписей — по
   самой длинной, но не шире 60%: на узком телефоне длинная подпись переносится. */
.cx-stats{display:grid;grid-template-columns:fit-content(60%) 1fr;margin-bottom:12px;font-size:var(--fs-body);}
.cx-stats>.cx-row{display:contents;}
.cx-stats>.cx-row>span{padding:5px 0;border-bottom:1px solid rgba(14,59,64,.4);}
.cx-stats>.cx-row>.cx-k{color:var(--dim);padding-right:20px;}
.cx-stats>.cx-row>.cx-v{color:var(--ink);font-weight:700;font-variant-numeric:tabular-nums;text-align:left;}
.udmg{margin:2px 0 12px;}
.udmg-h{font-size:var(--fs-caption);color:var(--dim);margin-bottom:6px;}
.udmg-g{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;}
.udmg-c{display:grid;gap:2px;justify-items:center;text-align:center;padding:6px 2px;border:1px solid rgba(14,59,64,.7);border-radius:6px;background:rgba(10,40,46,.35);min-width:0;}
.udmg-c b{font-size:15px;color:var(--ink);font-variant-numeric:tabular-nums;}
.udmg-c span{font-size:var(--fs-caption);color:var(--dim);line-height:1.15;overflow-wrap:anywhere;}
.udmg-c.off{opacity:.4;}
.udmg-c b i{font-style:normal;font-size:var(--fs-body);color:var(--dim);font-weight:600;}
.udmg-h em{font-style:normal;text-transform:none;color:var(--dim);}
.cx-desc{font-size:var(--fs-body);line-height:1.6;color:#9fc9c4;}
.cx-build{margin-top:12px;width:100%;padding:12px;cursor:pointer;border-radius:6px;border:1px solid var(--grn-dim);
  background:rgba(95,240,168,.12);color:var(--grn);font:700 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
.cx-build:active{background:rgba(95,240,168,.24);}
.cx-close{margin-top:8px;width:100%;padding:9px;cursor:pointer;border-radius:6px;border:1px solid var(--cyan-dim);
  background:rgba(53,214,230,.1);color:var(--cyan);font:600 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}

/* ONB-4 codex/help hub — searchable index over units/buildings/mechanics (pure
   index: src/codexIndex.ts). Sits at z-45, one below #codex (46) so tapping a
   result layers the single-article popup on top of the hub. */
#codexhub{position:fixed;inset:0;z-index:45;display:none;align-items:center;justify-content:center;padding:18px;
  background:rgba(1,5,9,.6);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
#codexhub.show{display:flex;}
#codexhub .chbox{width:min(460px,94vw);max-height:86vh;display:flex;flex-direction:column;background:var(--glass);
  border:1px solid var(--cyan);border-radius:10px;padding:14px 16px 12px;box-shadow:0 0 40px rgba(0,0,0,.6),inset 0 0 0 1px rgba(53,214,230,.06);}
#codexhub .ch-head{display:flex;align-items:center;gap:10px;padding-bottom:10px;margin-bottom:10px;border-bottom:1px solid var(--line-hi);}
#codexhub .ch-head .cx-ic{font-size:20px;color:var(--cyan);}
#codexhub .ch-head b{font-size:15px;color:#eafffb;flex:1;}
#codexhub .ch-search{width:100%;box-sizing:border-box;padding:9px 11px;margin-bottom:10px;border-radius:7px;
  border:1px solid var(--line-hi);background:rgba(3,12,16,.7);color:var(--ink);font:var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
#codexhub .ch-search:focus{outline:none;border-color:var(--cyan);}
#codexhub .ch-body{overflow:auto;}
#codexhub .ch-sec{font-size:var(--fs-caption);color:var(--dim);margin:8px 0 6px;}
#codexhub .ch-grid{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-bottom:6px;}
#codexhub .ch-item{display:flex;align-items:center;gap:8px;padding:9px 10px;cursor:pointer;text-align:left;
  border-radius:7px;border:1px solid var(--line-hi);background:rgba(3,12,16,.6);color:#dfeef2;font:600 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
#codexhub .ch-item:active{background:rgba(53,214,230,.12);border-color:var(--cyan);}
#codexhub .ch-item .ch-ic{color:var(--cyan);flex:0 0 auto;}
#codexhub .ch-empty{padding:24px 8px;text-align:center;color:var(--dim);font-size:var(--fs-body);}
#codexhub .cx-close{margin-top:10px;}
/* the always-present in-match «?» help button (rail tool) reuses the rail styles */
/* ONB-3 вводная «впервые» — подсказка одной строкой у низа экрана (UIX-8.1): значок, заголовок,
   строка и «Понятно». Окно, которое она объясняет, не запирает и не затемняет: нажатия мимо
   неё проходят насквозь, и первое действие игрока — нажатие или клавиша — её убирает
   (main.ts). z 61 — над окнами (47) и кабинетами (60), иначе её закрыло бы само
   объясняемое окно. */
#intro{position:fixed;left:0;right:0;bottom:0;z-index:61;display:none;justify-content:center;
  padding:0 max(8px,env(safe-area-inset-right)) calc(16px + env(safe-area-inset-bottom)) max(8px,env(safe-area-inset-left));
  pointer-events:none;}
#intro.show{display:flex;}
#intro .inbox{display:flex;align-items:center;gap:12px;width:min(560px,100%);max-height:42vh;overflow:auto;
  padding:12px 12px 12px 16px;border:1px solid var(--cyan);border-radius:10px;pointer-events:auto;
  background:linear-gradient(155deg,rgba(14,40,54,.99),rgba(4,15,24,.99));
  box-shadow:0 0 0 1px rgba(53,214,230,.45),0 16px 40px rgba(0,0,0,.6);}
#intro .in-ic{flex:none;font-size:20px;color:var(--cyan);}
#intro .in-text{display:flex;flex-direction:column;gap:3px;flex:1;min-width:0;}
#intro .in-text b{font-size:15px;font-weight:600;color:#eafffb;}
#intro .in-text span{font-size:14px;line-height:1.4;color:#cfe9e4;}
#intro .in-ok{flex:none;min-height:44px;padding:0 16px;cursor:pointer;border-radius:7px;border:1px solid var(--cyan-dim);
  background:rgba(53,214,230,.12);color:var(--cyan);font:700 15px var(--sf-font);font-variant-numeric:tabular-nums;}
#intro .in-ok:active{background:rgba(53,214,230,.24);}
/* ONB-5 return digest — "пока тебя не было": events since you left, attention first */
#recap{position:fixed;inset:0;z-index:57;display:none;align-items:center;justify-content:center;padding:18px;
  background:rgba(1,5,9,.62);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
#recap.show{display:flex;}
#recap .rcbox{width:min(440px,94vw);max-height:86vh;display:flex;flex-direction:column;background:var(--glass);
  border:1px solid var(--cyan);border-radius:10px;padding:14px 16px 12px;box-shadow:0 0 40px rgba(0,0,0,.6),inset 0 0 0 1px rgba(53,214,230,.06);}
#recap .rc-head{display:flex;align-items:center;gap:10px;padding-bottom:10px;margin-bottom:8px;border-bottom:1px solid var(--line-hi);}
#recap .rc-head .cx-ic{font-size:19px;color:var(--cyan);}
#recap .rc-head b{font-size:14px;color:#eafffb;flex:1;}
#recap .rc-body{overflow:auto;}
#recap .rc-sec{font-size:var(--fs-caption);color:var(--dim);margin:10px 0 6px;}
#recap .rc-sec.hi{color:var(--amber);}
#recap .rc-item{display:flex;align-items:center;gap:9px;width:100%;text-align:left;padding:8px 10px;margin-bottom:5px;cursor:pointer;
  border-radius:7px;border:1px solid var(--line-hi);background:rgba(3,12,16,.6);color:#dfeef2;font:500 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;line-height:1.4;}
#recap .rc-item[data-jump]:active{background:rgba(53,214,230,.12);border-color:var(--cyan);}
#recap .rc-item .rc-dot{width:6px;height:6px;border-radius:50%;flex:0 0 auto;background:var(--cyan-dim);}
#recap .rc-item.hi{border-color:rgba(255,180,58,.5);}
#recap .rc-item.hi .rc-dot{background:var(--amber);box-shadow:0 0 8px rgba(255,180,58,.6);}
#recap .cx-close{margin-top:10px;}
/* ONB-7 first-session goals — a small collapsible checklist, onboarding match only.
   Top-right under the top bar; z-32 above the HUD but below toasts/modals. */
#goals{position:fixed;top:52px;right:14px;z-index:32;display:none;max-width:min(230px,60vw);}
#goals.show{display:block;}
#pirate-intro{position:fixed;top:calc(var(--tbh) + 78px);left:78px;z-index:32;
  width:min(280px,80vw);padding:12px;background:rgba(4,16,22,.96);border:1px solid #a95e48;
  border-radius:9px;color:var(--ink);font-size:var(--fs-body);line-height:1.5;}
#pirate-intro[hidden]{display:none;}
#pirate-intro .pe-title{color:#ffb399;display:block;padding-right:28px;}
#pirate-intro .pe-copy{margin:8px 0 10px;}
#pirate-intro .pe-close{position:absolute;right:4px;top:4px;width:32px;height:32px;border-radius:5px;}
#pirate-intro .pe-action{min-height:40px;width:100%;border:1px solid #a95e48;border-radius:5px;
  background:#302128;color:var(--ink);font:inherit;cursor:pointer;}
body.holo-ui #pirate-intro{left:84px;} /* правее колонки инструментов слева */
@media(max-width:640px){#pirate-intro,body.holo-ui #pirate-intro{top:auto;left:auto;right:12px;
  bottom:calc(112px + env(safe-area-inset-bottom,0px));}}
body.aim-mode #pirate-intro,body.chain-mode #pirate-intro,body.sheet-open #pirate-intro{display:none;}
#goals .gl-box{background:rgba(4,16,22,.94);border:1px solid var(--cyan-dim);border-radius:9px;overflow:hidden;
  box-shadow:0 4px 16px rgba(0,0,0,.45);}
#goals .gl-head{display:flex;align-items:center;gap:7px;padding:7px 10px;background:rgba(53,214,230,.08);
  border-bottom:1px solid var(--line-hi);}
#goals .gl-head b{flex:1;font-size:var(--fs-caption);color:var(--cyan);}
#goals .gl-count{font-size:var(--fs-caption);font-weight:700;color:var(--ink);font-variant-numeric:tabular-nums;}
#goals .gl-tg{width:20px;height:20px;border:none;background:none;color:var(--dim);cursor:pointer;font-size:var(--fs-caption);padding:0;}
#goals .gl-list{padding:7px 10px 9px;display:flex;flex-direction:column;gap:5px;}
#goals .gl-item{display:flex;align-items:center;gap:8px;font-size:var(--fs-body);color:var(--dim);line-height:1.3;}
#goals .gl-item .gl-ck{color:var(--dim);flex:0 0 auto;font-size:var(--fs-body);}
#goals .gl-item.done{color:#dfeef2;}
#goals .gl-item.done .gl-ck{color:var(--grn);text-shadow:0 0 8px rgba(95,240,192,.5);}
/* the collapsed tray — a small badge, not the full header: gives the map its room
   back instead of just hiding the four rows under a still-full-width bar. */
#goals .gl-tray{display:flex;align-items:center;gap:5px;min-height:32px;padding:0 10px;
  border-radius:16px;border:1px solid var(--cyan-dim);background:rgba(4,16,22,.94);
  color:var(--cyan);font:700 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;
  box-shadow:0 4px 16px rgba(0,0,0,.45);}
#goals .gl-tray .gl-count{color:var(--cyan);}
/* phones: the speed control (⏸▶▶▶ + ×1/×10/×50/×100) wraps onto two ~44px rows
   above its own bottom:12px anchor — a fixed bottom:70px here used to sit the
   goals box's lower half right on top of it. Clear the whole stack instead of
   guessing one row's height. */
@media (max-width:640px){#goals{top:auto;bottom:calc(120px + env(safe-area-inset-bottom,0px));right:8px;}}

/* player card — tap the top-left crest for your session dossier */
#playercard{position:fixed;inset:0;z-index:50;display:none;align-items:center;justify-content:center;padding:18px;
  background:rgba(1,5,9,.55);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
#playercard.show{display:flex;}
#playercard .pcbox{width:min(380px,92vw);max-height:86vh;overflow:auto;background:var(--glass);border:1px solid var(--cyan);
  border-radius:10px;padding:16px 18px 14px;box-shadow:0 0 40px rgba(0,0,0,.6),inset 0 0 0 1px rgba(53,214,230,.06);}
.pc-head{display:flex;align-items:center;gap:10px;padding-bottom:10px;margin-bottom:10px;border-bottom:1px solid var(--line-hi);}
.pc-head .pc-dia{width:14px;height:14px;transform:rotate(45deg);flex:0 0 auto;border-radius:2px;}
.pc-head b{font-size:16px;color:#eafffb;flex:1;}
.pc-head .pc-tag{font-size:var(--fs-caption);color:var(--dim);border:1px solid var(--line);padding:2px 6px;border-radius:2px;}
.pc-stats{display:flex;flex-direction:column;gap:3px;margin-bottom:10px;}
.pc-sec{font-size:var(--fs-caption);color:var(--dim);margin:4px 0 6px;}
.pc-row{display:flex;justify-content:space-between;gap:10px;font-size:var(--fs-body);padding:3px 0;border-bottom:1px solid rgba(14,59,64,.4);}
.pc-row .pc-k{color:var(--dim);}
.pc-row .pc-v{color:var(--ink);font-weight:700;font-variant-numeric:tabular-nums;text-align:right;}
.pc-close{margin-top:10px;width:100%;padding:9px;cursor:pointer;border-radius:6px;border:1px solid var(--cyan-dim);
  background:rgba(53,214,230,.1);color:var(--cyan);font:600 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
/* Match dossier → career dossier. Ghost weight: it leaves the match context, so it
   must not compete with the card's own actions. */
.pc-dossier{margin-top:10px;width:100%;padding:9px;cursor:pointer;border-radius:6px;border:1px solid var(--line-hi);
  background:transparent;color:var(--dim);font:600 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
.pc-dossier:active{border-color:var(--cyan);color:var(--cyan);}
/* resource card — tap a resource chip in the top bar */
#rescard{position:fixed;inset:0;z-index:51;display:none;align-items:center;justify-content:center;padding:18px;
  background:rgba(1,5,9,.55);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
#rescard.show{display:flex;}
#rescard .rc-box{width:min(360px,92vw);max-height:86vh;overflow:auto;background:var(--glass);border:1px solid var(--cyan);
  border-radius:10px;padding:16px 18px 14px;box-shadow:0 0 40px rgba(0,0,0,.6),inset 0 0 0 1px rgba(53,214,230,.06);}
.rc-head{display:flex;align-items:center;gap:10px;padding-bottom:10px;margin-bottom:10px;border-bottom:1px solid var(--line-hi);}
.rc-head .rc-ic{width:28px;height:28px;flex:0 0 auto;color:var(--cyan);}
.rc-head b{font-size:16px;color:#eafffb;flex:1;}
.rc-stat{display:flex;justify-content:space-between;gap:10px;font-size:var(--fs-body);padding:4px 0;border-bottom:1px solid rgba(14,59,64,.4);}
.rc-stat .rc-k{color:var(--dim);}
.rc-stat .rc-v{color:var(--ink);font-weight:700;font-variant-numeric:tabular-nums;text-align:right;}
.rc-sec{font-size:var(--fs-caption);color:var(--dim);margin:8px 0 4px;}
.rc-flow{font-size:18px;font-weight:700;text-align:center;padding:8px 0;font-variant-numeric:tabular-nums;}
.rc-flow.pos{color:#7df0d0;}
.rc-flow.neg{color:#ff6b6b;}
.rc-market,.rc-trader{margin-top:12px;width:100%;padding:10px;cursor:pointer;border-radius:6px;border:1px solid var(--cyan);
  background:rgba(53,214,230,.12);color:var(--cyan);font:600 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
.rc-market:active,.rc-trader:active{background:rgba(53,214,230,.22);}
/* Пакет снабжения за Суверены (решение владельца 2026-09-24): золото — цвет валюты. */
.rc-supply{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;padding:6px 0;font-size:var(--fs-body);}
.rc-buy{margin-top:8px;width:100%;padding:10px;cursor:pointer;border-radius:6px;border:1px solid var(--cur-sovereigns);
  background:color-mix(in srgb,var(--cur-sovereigns) 14%,transparent);color:var(--cur-sovereigns);font:600 var(--fs-body)/1.3 system-ui,sans-serif;}
.rc-buy:disabled{cursor:default;opacity:.45;}
.rc-note{margin-top:6px;text-align:center;font-size:var(--fs-body);color:var(--dim);}
.rc-market.disabled{opacity:.4;cursor:default;border-color:var(--line-hi);color:var(--dim);background:transparent;}
.rc-close{margin-top:8px;width:100%;padding:9px;cursor:pointer;border-radius:6px;border:1px solid var(--cyan-dim);
  background:rgba(53,214,230,.1);color:var(--cyan);font:600 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}

/* settings overlay (hub → «Ещё» → Настройки) — client-only display prefs.
   UX-SET-1: окно прибито к верху, а не к центру. Вкладки разной высоты («Звук» — две
   строки, «Карта» — семь), и по центру ряд вкладок прыгал бы под курсором при каждом
   переключении. */
#settings{position:fixed;inset:0;z-index:59;display:none;align-items:flex-start;justify-content:center;padding:max(18px,8vh) 18px 18px;
  background:rgba(1,5,9,.55);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
#settings.show{display:flex;}
#settings .setbox{width:min(380px,92vw);max-height:86vh;overflow:auto;background:var(--glass);border:1px solid var(--cyan);
  border-radius:10px;padding:16px 18px 14px;box-shadow:0 0 40px rgba(0,0,0,.6),inset 0 0 0 1px rgba(53,214,230,.06);}
.set-row{display:flex;flex-direction:column;gap:9px;padding:6px 0 2px;}
.set-render-report-text{box-sizing:border-box;width:100%;min-height:180px;resize:vertical;
  padding:10px;border:1px solid var(--line);background:var(--bg);color:var(--ink);
  font:var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;user-select:text;-webkit-user-select:text;touch-action:pan-y;}
.set-lbl{display:flex;flex-direction:column;gap:3px;font-size:var(--fs-body);color:var(--ink);}
.set-lbl .set-sub{font-size:var(--fs-caption);color:var(--dim);}
/* «Управление» (UX-KEYS-1): что нажать — слева моноширинной «клавишей», что будет — справа. */
/* UX-SET-1: четыре вкладки (Звук · Графика · Карта · Управление). Ширина — по подписи, а не
   поровну: «Управление» вдвое длиннее «Звука», и равные доли резали бы её на телефоне. */
.set-tabs{display:flex;gap:6px;margin:0 0 12px;}
.set-tabs button{flex:1 1 auto;min-height:36px;padding:0 8px;white-space:nowrap;border:1px solid var(--line-hi);border-radius:6px;background:transparent;color:var(--dim);font:600 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
@media (max-width:360px){.set-tabs{gap:4px;}.set-tabs button{padding:0 5px;font-size:var(--fs-caption);letter-spacing:0;}}
.set-tabs button:focus-visible{outline:2px solid var(--cyan);outline-offset:2px;}
.set-tabs button.on{border-color:var(--cyan);color:var(--cyan);background:rgba(53,214,230,.12);}
.set-keys{display:grid;gap:6px;margin:0 0 12px;}
.set-keys>div{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:10px;align-items:baseline;padding:5px 0;border-bottom:1px solid var(--line);}
.set-keys dt{font:600 var(--fs-caption)/1.4 var(--sf-font);font-variant-numeric:tabular-nums;color:var(--cyan);}
.set-keys dd{margin:0;font-size:var(--fs-caption);line-height:1.45;color:var(--ink);}
/* «Нижняя панель» телефона (UIX-3.3): три места между Картой и «Ещё» и окна для них. Нажатое
   место и окно на нём подсвечены, номер места стоит и на месте, и на окне с другого места. */
.set-bar-hint{margin:0 0 8px;font-size:var(--fs-caption);line-height:1.45;color:var(--dim);}
.set-bar,.set-bar-picks{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:0 0 10px;}
.set-bar{padding:4px;border:1px solid var(--line);border-radius:10px;background:rgba(2,9,15,.6);}
.set-bar-slot,.set-bar-pick{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;
  gap:4px;min-width:0;min-height:56px;padding:6px 3px;border:1px solid var(--line-hi);border-radius:8px;
  background:rgba(53,214,230,.05);color:var(--ink);font:var(--fs-caption)/1.15 var(--sf-font);text-align:center;cursor:pointer;}
.set-bar-slot span,.set-bar-pick span{max-width:100%;overflow-wrap:break-word;hyphens:auto;}
.set-bar-slot.on,.set-bar-pick.on{border-color:var(--cyan);color:var(--cyan);background:rgba(53,214,230,.14);}
.set-bar svg,.set-bar-picks svg{width:22px;height:22px;flex:none;fill:none;stroke:currentColor;stroke-width:1.6;
  stroke-linecap:round;stroke-linejoin:round;}
/* Уже 375 px «Производство» (85 px подписи) в треть окна настроек не входит: места встают
   строками во всю ширину, окна — в два столбца. */
@media (max-width:374px){
  .set-bar{grid-template-columns:1fr;}
  .set-bar-picks{grid-template-columns:repeat(2,minmax(0,1fr));}
  .set-bar-slot{flex-direction:row;justify-content:flex-start;gap:10px;min-height:44px;padding:0 34px 0 10px;text-align:left;}
  .set-bar-slot .set-bar-at{top:50%;transform:translateY(-50%);}
}
.set-bar-at{position:absolute;top:4px;right:5px;min-width:16px;height:16px;border-radius:8px;background:var(--cyan);
  color:#04111a;font:700 var(--fs-caption)/16px var(--sf-font);font-variant-numeric:tabular-nums;}
.set-bar-reset{display:block;min-height:44px;margin:0 0 14px auto;padding:0 14px;}
.set-ctl{display:flex;align-items:center;gap:10px;}
.set-ctl input[type=range]{flex:1;accent-color:var(--cyan);height:22px;cursor:pointer;}
.set-val{min-width:42px;text-align:right;font-variant-numeric:tabular-nums;color:var(--cyan);font-weight:700;}
.set-switch{position:relative;width:46px;height:24px;flex:0 0 auto;cursor:pointer;margin-right:auto;}
.set-switch input{position:absolute;inset:0;opacity:0;margin:0;cursor:pointer;}
.set-switch .sw-track{position:absolute;inset:0;border-radius:12px;border:1px solid var(--line-hi);
  background:rgba(6,18,22,.9);transition:border-color .18s,background .18s,box-shadow .18s;pointer-events:none;}
.set-switch .sw-knob{position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;
  background:var(--dim);transition:left .18s,background .18s,box-shadow .18s;pointer-events:none;}
.set-switch input:checked ~ .sw-track{border-color:var(--cyan);background:rgba(53,214,230,.16);
  box-shadow:inset 0 0 10px rgba(53,214,230,.25);}
.set-switch input:checked ~ .sw-knob{left:25px;background:var(--cyan);box-shadow:0 0 8px rgba(53,214,230,.6);}
.set-switch input:focus-visible ~ .sw-track{border-color:var(--cyan);box-shadow:0 0 0 2px rgba(53,214,230,.35);}

/* war prompt — confirm before a move declares war on a player you're at peace with */
#warprompt,#abandon{position:fixed;inset:0;z-index:48;display:none;align-items:center;justify-content:center;padding:18px;
  background:rgba(20,2,1,.6);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
#warprompt.show,#abandon.show{display:flex;}
#warprompt .wpbox,#abandon .wpbox{width:min(360px,92vw);background:var(--glass);border:1px solid var(--red);
  border-radius:10px;padding:16px 18px 14px;box-shadow:0 0 44px rgba(255,90,77,.22),inset 0 0 0 1px rgba(255,90,77,.06);}
.wp-head{font-size:15px;color:var(--red);text-shadow:0 0 10px rgba(255,90,77,.5);
  padding-bottom:9px;margin-bottom:9px;border-bottom:1px solid #5a201a;}
.wp-body{font-size:var(--fs-body);line-height:1.65;color:#e7c6c2;margin-bottom:14px;}
.wp-body b{color:#ffd9d3;}
.wp-actions{display:flex;gap:8px;}
.wp-actions button{flex:1;padding:11px;cursor:pointer;border-radius:6px;font:700 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
.wp-no{border:1px solid var(--cyan-dim);background:rgba(53,214,230,.1);color:var(--cyan);}
.wp-yes{border:1px solid #7a221c;background:rgba(255,90,77,.16);color:var(--red);}
.wp-yes:active{background:rgba(255,90,77,.3);}
/* ⌂ в экспедиции: три действия столбцом — «Завершить и забрать награду» в треть ряда не влезает */
#abandon.exit .wp-actions{flex-direction:column;}
/* сколько заберёт «Завершить» — цветом данных экспедиций, как кошелёк подготовки */
.wp-reward{font:700 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--cur-data);margin:-4px 0 14px;}

/* session menu — diplomacy roster + message log (rail: Diplomacy / Dispatches) */
#diplo{position:fixed;inset:0;z-index:49;display:none;align-items:center;justify-content:center;padding:16px;
  background:rgba(1,5,9,.62);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
#diplo.show{display:flex;}
#diplo .dpbox{display:flex;flex-direction:column;width:min(460px,96vw);max-height:88vh;background:var(--glass);
  border:1px solid var(--cyan);border-radius:10px;overflow:hidden;
  box-shadow:0 0 44px rgba(0,0,0,.6),inset 0 0 0 1px rgba(53,214,230,.06);}
.dp-head{display:flex;align-items:center;gap:6px;padding:10px 12px;border-bottom:1px solid var(--line-hi);}
.dp-head b{font-size:var(--fs-caption);color:var(--dim);margin-right:2px;}
.dp-tab{padding:6px 11px;border-radius:6px;border:1px solid var(--line);background:transparent;color:var(--dim);
  font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.dp-tab.on{color:var(--cyan);border-color:var(--cyan-dim);background:rgba(53,214,230,.1);}
.dp-close{margin-left:auto;width:28px;height:28px;border-radius:6px;font-size:var(--fs-body);}
.dp-sorts{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:9px 12px;border-bottom:1px solid var(--line);
  font-size:var(--fs-caption);color:var(--dim);}
.dp-sortb{padding:4px 8px;border-radius:5px;border:1px solid var(--line);background:transparent;color:var(--dim);
  font:600 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.dp-sortb.on{color:var(--cyan);border-color:var(--cyan-dim);background:rgba(53,214,230,.1);}
.dp-filters{display:flex;align-items:center;gap:5px;flex-wrap:wrap;padding:0 12px 9px;border-bottom:1px solid var(--line);
  font-size:var(--fs-caption);color:var(--dim);}
.dp-fchip{padding:3px 9px;border-radius:11px;border:1px solid var(--line);background:transparent;color:var(--dim);
  font:600 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.dp-fchip.on{color:var(--sc);border-color:var(--sc);background:rgba(53,214,230,.08);}
.dp-fchip.ty{font-variant-emoji:text;}
.dp-fchip.ty.on{color:var(--cyan);border-color:var(--cyan-dim);}
.dp-fsep{width:1px;height:14px;background:var(--line-hi);margin:0 2px;}
.dp-fclear{margin-left:auto;padding:3px 9px;border-radius:6px;border:1px solid var(--line);background:transparent;
  color:var(--dim);font:600 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.dp-list{overflow:auto;padding:6px;display:flex;flex-direction:column;gap:4px;}
.dp-row{display:flex;align-items:center;flex-wrap:wrap;gap:9px;padding:9px 10px;border-radius:7px;border:1px solid var(--line);
  background:rgba(8,28,32,.5);cursor:pointer;}
.dp-row.me{cursor:default;border-color:var(--cyan-dim);background:rgba(53,214,230,.07);}
.dp-row.open{border-color:var(--cyan-dim);}
.dp-ic{font-size:18px;width:20px;text-align:center;font-variant-emoji:text;flex:0 0 auto;}
.dp-name{flex:1;font-size:var(--fs-body);color:#eafffb;font-weight:700;display:flex;align-items:baseline;gap:6px;min-width:0;}
.dp-name em{font-style:normal;font-size:var(--fs-caption);color:var(--dim);
  border:1px solid var(--line);border-radius:3px;padding:1px 4px;flex:0 0 auto;}
.dp-w{font-size:var(--fs-caption);color:var(--dim);font-variant-numeric:tabular-nums;flex:0 0 auto;}
.dp-stance{font-size:var(--fs-caption);border:1px solid;border-radius:3px;padding:2px 6px;flex:0 0 auto;font-weight:700;}
.dp-tag{font-size:var(--fs-caption);color:var(--dim);flex:0 0 auto;}
/* bot favour (approval) meter — a second line on AI rows: cap ☺ + threshold-ticked bar + tier word */
.dp-fav{flex:1 0 100%;display:flex;align-items:center;gap:7px;margin-top:1px;cursor:help;}
.dp-fav-cap{font-size:var(--fs-caption);color:var(--dim);flex:0 0 auto;font-variant-emoji:text;}
.dp-fav-track{position:relative;flex:1;height:6px;border-radius:3px;background:rgba(120,140,150,.16);
  border:1px solid var(--line);overflow:hidden;min-width:60px;}
.dp-fav-fill{position:absolute;left:0;top:0;bottom:0;border-radius:3px;transition:width .3s;}
.dp-fav-tick{position:absolute;top:-1px;bottom:-1px;width:1px;z-index:2;}
.dp-fav-tick.emb{background:rgba(232,178,74,.85);}
.dp-fav-tick.war{background:rgba(229,72,77,.9);}
.dp-fav.ok .dp-fav-fill{background:linear-gradient(90deg,rgba(53,214,230,.5),var(--cyan));}
.dp-fav.embargo .dp-fav-fill{background:#e8b24a;}
.dp-fav.war .dp-fav-fill{background:#e5484d;}
.dp-fav-lbl{font-size:var(--fs-caption);flex:0 0 auto;color:var(--dim);}
.dp-fav.embargo .dp-fav-lbl{color:#e8b24a;}
.dp-fav.war .dp-fav-lbl{color:#e5484d;}
.dp-actions{display:flex;flex-wrap:wrap;align-items:center;gap:5px;padding:0 10px 9px 39px;}
.dp-act{padding:6px 10px;border-radius:6px;border:1px solid var(--line);background:transparent;color:var(--dim);
  font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.dp-act.on{color:var(--sc);border-color:var(--sc);background:rgba(53,214,230,.08);}
.dp-act.offer{color:var(--sc);border-color:var(--sc);animation:sppulse 1.6s ease-in-out infinite;}
.dp-act.pend{opacity:.55;}
.dp-spy{padding:6px 10px;border-radius:6px;border:1px solid var(--amber-dim,#8a6a2f);background:transparent;
  color:var(--amber);font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.dp-spy:hover{border-color:var(--amber);background:rgba(255,180,58,.1);}
/* MAPSHARE-1: договор об обмене картами — отдельная кнопка, не ступень лестницы стоек,
   поэтому и цвет свой (не STANCE_COLOR): нейтральный «картографический» зелёный. */
.dp-map{padding:6px 10px;border-radius:6px;border:1px solid #3f7a5e;background:transparent;
  color:#6fd6a4;font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.dp-map:hover:not(:disabled){border-color:#6fd6a4;background:rgba(111,214,164,.1);}
.dp-map.on{color:#8ff0c2;border-color:#8ff0c2;background:rgba(111,214,164,.14);}
.dp-map.offer{color:#8ff0c2;border-color:#8ff0c2;animation:sppulse 1.6s ease-in-out infinite;}
.dp-map.pend,.dp-map:disabled{opacity:.5;cursor:default;}
/* FRIENDS-1: вкладка «Друзья» — поиск, заявки, список с присутствием */
.fr-find{display:flex;gap:8px;padding:2px 0 10px;}
.fr-q{flex:1;min-width:0;background:rgba(6,18,22,.9);border:1px solid var(--line);border-radius:8px;
  color:var(--ink);font:inherit;font-size:var(--fs-body);padding:9px 11px;}
.fr-q:focus{outline:none;border-color:var(--cyan);}
.fr-b{border-radius:8px;padding:8px 13px;font:600 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;
  cursor:pointer;white-space:nowrap;}
/* ✕ «убрать из друзей» и «отозвать заявку» — крестик (.btn-x), остальные кнопки строки — свои. */
.fr-b:not(.btn-x){border:1px solid var(--line);background:transparent;color:var(--dim);}
.fr-b:not(.btn-x):hover{border-color:var(--cyan);color:var(--cyan);background:rgba(53,214,230,.12);}
.fr-b.ok:not(.btn-x){border-color:var(--cyan-dim);color:var(--cyan);}
.fr-note{padding:0 0 8px;font-size:var(--fs-caption);color:var(--amber);}
.fr-list{display:flex;flex-direction:column;gap:8px;}
.fr-row{display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--line);
  border-radius:10px;background:rgba(6,16,20,.6);}
.fr-row.req{border-color:var(--cyan-dim);background:rgba(53,214,230,.07);}
.fr-dot{width:9px;height:9px;border-radius:50%;flex:0 0 auto;background:var(--dim);}
.fr-dot.on{background:var(--grn);}
.fr-dot.am{background:var(--amber);}
.fr-dot.off{background:#4a5c62;}
.fr-txt{flex:1;min-width:0;}
.fr-txt b{display:block;font-size:var(--fs-body);color:var(--ink);}
.fr-txt span{display:block;font-size:var(--fs-caption);color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.fr-acts{display:flex;align-items:center;gap:6px;flex:0 0 auto;}
.fr-wait{font-size:var(--fs-caption);color:var(--dim);}
@media(max-width:640px){
  /* кнопки строки — под палец, как в окне меток */
  .fr-b{padding:11px 12px;}
}
/* RANK-1: вкладка «Рейтинги» — доски командиров и корпораций под общими подвкладками */
.rk-tabs{display:flex;gap:6px;padding:0 0 10px;}
.rk-tab{flex:1;padding:9px 10px;border:1px solid var(--line-hi);border-radius:9px;background:transparent;
  color:var(--dim);font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.rk-tab.on{color:var(--sf-hi);background:var(--sf-sel);border-color:var(--sf-accent);box-shadow:inset 0 -2px 0 var(--sf-accent);}
.rk-total{padding:0 2px 8px;font-size:var(--fs-caption);color:var(--dim);}
.rk-list{display:flex;flex-direction:column;gap:6px;}
.rk-row{display:flex;align-items:center;gap:10px;padding:9px 12px;border:1px solid var(--line);
  border-radius:10px;background:rgba(6,16,20,.6);}
/* Своя строка подсвечена НА СВОЁМ месте: поднимать её наверх было бы удобнее и лживее */
.rk-row.me{border-color:var(--cyan);background:rgba(53,214,230,.10);}
.rk-n{flex:0 0 30px;text-align:center;font:700 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;font-style:normal;color:var(--dim);}
.rk-n.top{font-size:15px;}
.rk-txt{flex:1;min-width:0;}
.rk-txt b{display:block;font-size:var(--fs-body);color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.rk-txt span{display:block;font-size:var(--fs-caption);color:var(--dim);}
.rk-sc{flex:0 0 auto;font:700 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--grn);font-variant-numeric:tabular-nums;}
.rk-sc i{margin-left:3px;font-style:normal;font-size:var(--fs-caption);color:var(--dim);font-weight:400;}
/* Моё место, когда оно вне страницы — прикреплено снизу, с НАСТОЯЩИМ номером */
.rk-mine{margin-top:10px;padding-top:10px;border-top:1px dashed var(--line-hi);}
.rk-none{font-size:var(--fs-caption);color:var(--dim);text-align:center;padding:4px 0;}
/* PING-PANEL: список меток коалиции — своих и союзных */
#pingpanel{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:60;display:none;
  width:min(520px,92vw);max-height:70vh;overflow:auto;background:rgba(6,16,20,.97);
  border:1px solid var(--line);border-radius:10px;padding:0;box-shadow:0 10px 40px rgba(0,0,0,.6);}
#pingpanel.show{display:block;}
.pp-row{display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid rgba(46,150,160,.14);}
.pp-row.off{opacity:.45;}
.pp-dot{width:9px;height:9px;border-radius:50%;flex:0 0 auto;}
.pp-txt{flex:1;min-width:0;}
.pp-txt b{display:block;font-size:var(--fs-body);}
.pp-txt span{display:block;font-size:var(--fs-caption);color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
/* Кнопки строки — стандартные квадратные иконко-кнопки интерфейса (метрика .cw-btn /
   .lw-close): раньше у них была своя типографика и свои поля. */
.pp-row button{width:28px;height:28px;flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;
  border-radius:6px;font:700 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
/* ✕ «снять метку» — крестик (.btn-x). */
.pp-row button:not(.btn-x){border:1px solid var(--line);background:transparent;color:var(--dim);}
.pp-row button:not(.btn-x):hover{border-color:var(--cyan);color:var(--cyan);background:rgba(53,214,230,.12);}
.pp-row button:not(.btn-x):active{background:rgba(53,214,230,.2);}
.pp-empty{padding:16px 12px;color:var(--dim);font-size:var(--fs-body);}
.dp-intel{padding:2px 10px 9px 39px;font-size:var(--fs-caption);color:var(--cyan);}
.dp-intel b{color:#eafffb;}
/* SPY-UX: вкладка «Шпионаж» — активные окна интела, операции, сессионный журнал */
.in-hint{margin:2px 0 8px;padding:8px 10px;border:1px solid var(--line-hi);border-radius:8px;
  font-size:var(--fs-caption);color:var(--dim);line-height:1.55;}
.in-sec{margin:12px 0 6px;font-size:var(--fs-caption);color:var(--dim);}
.in-row{display:flex;align-items:center;gap:8px;padding:7px 9px;margin-bottom:6px;
  border:1px solid var(--line);border-radius:8px;background:rgba(53,214,230,.04);font-size:var(--fs-body);color:var(--ink);}
.in-row b{color:#eafffb;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.in-row[data-iw]{cursor:pointer;}
.in-row[data-iw]:active{background:rgba(53,214,230,.12);}
.in-row .in-k{flex:0 0 auto;color:var(--cyan);}
.in-row .in-t{margin-left:auto;flex:0 0 auto;color:var(--amber);font-size:var(--fs-caption);white-space:nowrap;}
.in-row .in-go{flex:0 0 auto;color:var(--dim);}
.in-row .dp-spy{margin-left:auto;}
.in-row .dp-spy + .dp-spy{margin-left:0;}
.in-empty{padding:6px 2px;font-size:var(--fs-caption);color:var(--dim);}
.in-log{padding:4px 2px;font-size:var(--fs-caption);color:var(--dim);line-height:1.45;border-bottom:1px dashed rgba(29,107,112,.25);}
.dp-intel em{font-style:normal;color:var(--dim);font-size:var(--fs-caption);}
.dp-msg{margin-left:auto;padding:6px 11px;border-radius:6px;border:1px solid var(--cyan-dim);
  background:rgba(53,214,230,.1);color:var(--cyan);font-size:var(--fs-body);cursor:pointer;}
.dp-feed{overflow:auto;padding:10px 12px;display:flex;flex-direction:column;gap:7px;flex:1;min-height:0;}
.dp-empty{margin:auto;text-align:center;color:var(--dim);font-size:var(--fs-body);line-height:1.8;}
.dp-line{font-size:var(--fs-body);line-height:1.5;color:#cfe7e3;}
.dp-line b{color:#eafffb;}
.dp-nick{cursor:pointer;}
.dp-nick:hover{text-decoration:underline;}
.dp-line.sys{color:var(--amber);font-size:var(--fs-caption);}
/* diplomacy actions reused inside the player card (opened from a chat nick) — drop the
   roster's icon-column indent so the buttons align to the card's edges */
#playercard .dp-actions{padding:0;}
#playercard .dp-intel{padding:6px 0 0;}
.dp-when{display:inline-block;min-width:60px;color:var(--dim);font-size:var(--fs-caption);
  font-variant-numeric:tabular-nums;margin-right:6px;}
.dp-compose{display:flex;gap:6px;padding:9px 10px;border-top:1px solid var(--line-hi);}
.dp-compose input{flex:1;min-width:0;background:#06181c;color:var(--ink);border:1px solid var(--line);
  border-radius:6px;padding:9px 10px;font:400 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
.dp-compose input:focus{outline:none;border-color:var(--cyan-dim);}
.dp-send{flex:0 0 auto;width:42px;border-radius:6px;border:1px solid var(--cyan-dim);
  background:rgba(53,214,230,.14);color:var(--cyan);font-size:14px;cursor:pointer;}
/* conversations: chat list (left) + open thread (right), coalition pinned on top */
.dp-convo{display:flex;height:min(62vh,440px);}
.dp-cvlist{width:130px;flex:0 0 auto;overflow:auto;border-right:1px solid var(--line-hi);
  padding:6px;display:flex;flex-direction:column;gap:3px;}
.dp-cv{display:flex;align-items:center;gap:7px;width:100%;padding:7px 7px;border-radius:7px;
  border:1px solid transparent;background:transparent;cursor:pointer;text-align:left;}
.dp-cv:hover{background:rgba(53,214,230,.06);}
.dp-cv.on{border-color:var(--cyan-dim);background:rgba(53,214,230,.1);}
.dp-cv.coal{border-bottom:1px solid var(--line);border-radius:7px 7px 0 0;}
.dp-cv-ic{font-size:15px;flex:0 0 auto;font-variant-emoji:text;width:17px;text-align:center;}
.dp-cv-nm{display:flex;flex-direction:column;min-width:0;font-size:var(--fs-body);color:#eafffb;font-weight:700;}
.dp-cv-nm em{font-style:normal;font-weight:400;font-size:var(--fs-caption);color:var(--dim);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:92px;}
.dp-thread{flex:1;min-width:0;display:flex;flex-direction:column;}
.dp-thhead{padding:9px 12px;border-bottom:1px solid var(--line-hi);font-size:var(--fs-body);font-weight:700;
  color:var(--cyan);font-variant-emoji:text;}
.dp-line.me b{color:var(--cyan);}
.dp-line.ping{cursor:pointer;color:var(--amber);}
.dp-line.ping:hover{text-decoration:underline;}
.dp-jump{font-size:var(--fs-caption);color:var(--dim);border:1px solid var(--line);border-radius:3px;
  padding:1px 4px;margin-left:5px;white-space:nowrap;}
.dp-ping{flex:0 0 auto;width:40px;border-radius:6px;border:1px solid var(--amber);
  background:rgba(255,180,58,.12);color:var(--amber);font-size:15px;cursor:pointer;font-variant-emoji:text;}
/* ally ping marker popup (tap a pin on the map) */
#pingpop{position:fixed;z-index:45;display:none;transform:translate(-50%,calc(-100% - 14px));
  width:172px;background:var(--glass);border:1px solid var(--amber);border-radius:8px;padding:8px 10px;
  box-shadow:0 0 22px rgba(0,0,0,.6);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
#pingpop.show{display:block;}
/* Надбавки параметра флота (тап по числу в окне флота): кто и насколько двигает число.
   Ставится JS по getBoundingClientRect параметра, поэтому, как #pingpop, вне списка зума.
   Зелёный — бафы, красный — дебафы; у корпуса и щита строки — входящий урон. */
#statpop{position:fixed;left:0;top:0;z-index:43;display:none;width:min(264px,calc(100vw - 16px));
  overflow:auto;overscroll-behavior:contain;background:var(--glass);border:1px solid var(--line-hi);
  border-radius:8px;padding:8px 11px 9px;box-shadow:0 0 22px rgba(0,0,0,.6);
  -webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);font-size:var(--fs-caption);line-height:1.4;}
#statpop.show{display:block;}
.sp-head{display:flex;justify-content:space-between;align-items:baseline;gap:10px;}
.sp-head b{font-size:var(--fs-caption);color:var(--cyan);}
.sp-val{font-size:14px;font-weight:700;color:var(--ink);font-variant-numeric:tabular-nums;}
.sp-desc{margin:4px 0 0;color:var(--dim);}
.sp-sub{margin:7px 0 1px;font-size:var(--fs-caption);color:var(--dim);}
.sp-row{display:flex;justify-content:space-between;gap:12px;padding:3px 0;border-top:1px solid var(--line);}
.sp-head + .sp-row,.sp-desc + .sp-row{margin-top:6px;}
.sp-row b{font-variant-numeric:tabular-nums;white-space:nowrap;}
.sp-row.total{font-weight:700;border-top-color:var(--line-hi);}
.sp-none{margin-top:6px;padding-top:4px;border-top:1px solid var(--line);color:var(--dim);}
.sp-val.buff,.sp-row.buff b{color:var(--up);}
.sp-val.debuff,.sp-row.debuff b{color:var(--dn);}
/* Слово-термин (UIX-9.4): пунктир снизу значит «у слова есть объяснение». Подсказка
   (.termtip) — свой узел в body, место ставит JS по getBoundingClientRect слова, поэтому,
   как #statpop, вне списка зума. Стопкой: термин в подсказке открывает следующую поверх,
   поэтому фон плотный — сквозь стекло читались бы строки нижней подсказки.
   На сенсорном экране цель касания чуть растёт по вертикали полями — строка от них не растёт.
   Больше 4 px нельзя: поля термина на следующей строке перекрыли бы термин над ним. */
.term{text-decoration:underline dotted;text-decoration-color:var(--cyan-dim);text-underline-offset:3px;
  border-radius:3px;cursor:help;}
.term:hover,.term:focus-visible,.term[aria-describedby]{color:var(--ink);text-decoration-color:var(--cyan);}
.term:focus-visible{outline:1px solid var(--cyan);outline-offset:2px;}
@media (pointer:coarse){.term{padding-block:4px;}}
.termtip{position:fixed;left:0;top:0;z-index:62;width:max-content;max-width:min(300px,calc(100vw - 16px));
  overflow:auto;overscroll-behavior:contain;background:var(--sf-panel),var(--void);border:1px solid var(--line-hi);
  border-radius:8px;padding:8px 11px 9px;box-shadow:0 0 22px rgba(0,0,0,.6);
  font-size:var(--fs-caption);line-height:1.45;text-align:left;}
.termtip b{display:block;margin-bottom:3px;font-size:var(--fs-caption);color:var(--cyan);}
.termtip p{margin:0;color:var(--dim);}
/* Число с надбавками в листе флота: тот же цвет, что в шапке всплывашки, и курсор-указатель —
   по числу можно тапнуть. */
#side [data-stat]{cursor:pointer;}
#side .pstats span.buff,#side .hullrow b.buff{color:var(--up);}
#side .pstats span.debuff,#side .hullrow b.debuff{color:var(--dn);}
/* TGT-1: target-order composer — opens beside the marked world (CC-1 chains) */
#tgted{position:fixed;z-index:46;display:none;transform:translate(-50%,calc(-100% - 16px));
  width:208px;background:var(--glass);border:1px solid var(--cyan);border-radius:8px;padding:8px 10px;
  box-shadow:0 0 22px rgba(0,0,0,.6);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
#tgted.show{display:block;}
.tg-top{display:flex;justify-content:space-between;align-items:baseline;gap:6px;margin-bottom:5px;}
.tg-top b{font-size:var(--fs-caption);color:var(--cyan);font-variant-emoji:text;}
.tg-top span{font-size:var(--fs-caption);color:var(--dim);}
.tg-plan{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px;min-height:22px;}
.tg-plan button{padding:3px 6px;border-radius:5px;border:1px solid var(--cyan-dim);
  background:rgba(53,214,230,.08);color:var(--cyan);font:600 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.tg-plan i{font-size:var(--fs-caption);color:var(--dim);align-self:center;}
.tg-add{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:7px;}
.tg-add button{padding:4px 6px;border-radius:5px;border:1px solid rgba(255,255,255,.22);
  background:rgba(255,255,255,.05);color:#dfe9ec;font:600 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.tg-add button:disabled{opacity:.35;cursor:default;}
.tg-act{display:flex;gap:5px;}
.tg-act button{flex:1;padding:5px 6px;border-radius:5px;border:1px solid var(--cyan-dim);
  background:rgba(53,214,230,.1);color:var(--cyan);font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.tg-act button:disabled{opacity:.35;cursor:default;}
.tg-act .tg-drop{border-color:#7a221c;background:rgba(255,90,77,.12);color:var(--red);flex:0 0 auto;}
.pp-top{display:flex;justify-content:space-between;align-items:baseline;gap:6px;margin-bottom:5px;}
.pp-top b{font-size:var(--fs-caption);font-variant-emoji:text;}
.pp-top span{font-size:var(--fs-caption);color:var(--dim);font-variant-numeric:tabular-nums;}
.pp-desc{font-size:var(--fs-caption);line-height:1.4;color:#e7d6b8;margin-bottom:7px;word-break:break-word;}
.pp-desc i{color:var(--dim);}
.pp-act{display:flex;gap:5px;}
.pp-act button{flex:1;padding:5px 6px;border-radius:5px;border:1px solid var(--cyan-dim);
  background:rgba(53,214,230,.1);color:var(--cyan);font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.pp-act .pp-del{border-color:#7a221c;background:rgba(255,90,77,.12);color:var(--red);}
/* province ping composer: pick a destination (coalition chat / a player's DM) for a
   map ping on the selected province. Centered modal, like #splitdlg. */
#pingmenu{position:fixed;inset:0;z-index:47;display:none;align-items:center;justify-content:center;
  padding:18px;background:rgba(2,8,11,.62);backdrop-filter:blur(2px);}
#pingmenu.show{display:flex;}
#pingmenu .pm-box{width:min(360px,92vw);background:var(--glass);border:1px solid var(--amber);
  border-radius:12px;padding:16px 16px 14px;box-shadow:0 0 30px rgba(0,0,0,.6);}
#pingmenu .pm-head{font-size:var(--fs-body);color:var(--amber);font-variant-emoji:text;margin-bottom:3px;}
#pingmenu .pm-head b{color:#eafffb;}
#pingmenu .pm-sub{color:var(--dim);font-size:var(--fs-caption);line-height:1.5;margin-bottom:11px;}
#pingmenu .pm-text{width:100%;box-sizing:border-box;margin-bottom:12px;padding:8px 10px;border-radius:6px;
  border:1px solid var(--cyan-dim);background:rgba(4,14,18,.7);color:#eafffb;font:inherit;font-size:var(--fs-body);}
#pingmenu .pm-lbl{color:var(--dim);font-size:var(--fs-caption);margin:2px 0 6px;}
#pingmenu .pm-dst{display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;margin-bottom:6px;
  padding:9px 11px;border-radius:7px;border:1px solid var(--line-hi);background:rgba(53,214,230,.06);
  color:var(--ink);font:inherit;font-size:var(--fs-body);font-weight:700;text-align:left;cursor:pointer;font-variant-emoji:text;}
#pingmenu .pm-dst:hover{background:rgba(53,214,230,.14);border-color:var(--cyan);}
#pingmenu .pm-dst.coal{border-color:var(--amber);background:rgba(255,196,90,.08);}
#pingmenu .pm-dst .pm-ic{flex:0 0 auto;}
#pingmenu .pm-dst em{margin-left:auto;color:var(--dim);font-weight:400;font-style:normal;font-size:var(--fs-caption);}
#pingmenu .pm-cancel{display:block;width:100%;margin-top:8px;padding:9px;border-radius:7px;
  border:1px solid var(--line-hi);background:transparent;color:var(--dim);font:inherit;font-size:var(--fs-body);cursor:pointer;}
#pingmenu .pm-cancel:hover{color:var(--ink);border-color:var(--cyan-dim);}

/* status strip below the top bar: the in-game clock + the donate currency on the right
   (day/countdown live in the #daycard, victory progress in the #tbscore chip above).
   The strip is TRANSPARENT — the map runs under it, so it carries no backdrop and no
   divider; the clock leans on its own text-shadow over bright provinces, and the gold
   capsule brings its own. Being see-through it must also be click-through, or it would
   eat map pans along its band — only its two children take input back. */
#devline{position:fixed;top:var(--tbh);left:0;right:0;height:28px;z-index:24;display:flex;align-items:center;gap:14px;
  padding:0 14px;background:transparent;color:var(--dim);font-size:var(--fs-caption);
  white-space:nowrap;overflow-x:auto;scrollbar-width:none;pointer-events:none;}
#devline::-webkit-scrollbar{display:none;}
#devline > *{pointer-events:auto;}
#devline #clock{color:var(--grn);font-variant-numeric:tabular-nums;flex:0 0 auto;
  text-shadow:0 0 7px rgba(0,0,0,.9),0 0 3px rgba(0,0,0,.85);}

/* left-corner tool rail — collapsed to a single hamburger by default; tapping it expands
   the wired tools UPWARD (primary icon nearest the thumb). The tools live in their own
   panel that sizes to its buttons, so nothing overflows the rail. */
#rail{position:fixed;left:10px;bottom:14px;top:auto;z-index:26;display:flex;flex-direction:column;
  align-items:flex-start;gap:8px;}
#railtools{display:none;flex-direction:column;gap:5px;padding:6px;background:rgba(3,12,16,.82);
  border:1px solid var(--line-hi);border-radius:12px;box-shadow:0 0 16px rgba(0,0,0,.5);
  -webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px);
  /* Short viewports (landscape / small phones): the bottom-anchored rail grows UP and
     used to overrun the top bar (z-index 30 > 26), pushing «Дипло» off-screen / under
     the top bar so a tap hit the top bar instead. Cap the tool list to the space above
     the toggle+bottom and below the top bar, and scroll inside it. dvh overrides vh
     where supported (mobile URL-bar aware); no effect on tall screens (list fits). */
  max-height:calc(100vh - 120px);max-height:calc(100dvh - 120px);
  overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;}
#railtools::-webkit-scrollbar{display:none;}
#rail.open #railtools{display:flex;}
/* п. 1.10.1: открытое меню — над всплывающими сообщениями (#toasts, z 40), иначе они лежат
   поверх пунктов и ловят нажатие; окна, которые меню открывает, — выше (44+). */
#rail.open{z-index:41;}
#railtools .rlbl{display:none;font:var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--dim);line-height:1;}
#railtools button{position:relative;width:38px;height:38px;background:transparent;border:0;cursor:pointer;
  font-size:18px;color:var(--dim);border-radius:8px;font-variant-emoji:text;display:grid;place-items:center;}
#railtools button:hover,#railtools button:active{color:var(--cyan);background:rgba(53,214,230,.12);text-shadow:0 0 8px rgba(53,214,230,.6);}
#railtoggle{width:44px;height:44px;display:grid;place-items:center;cursor:pointer;font-size:20px;font-variant-emoji:text;
  color:var(--cyan);background:rgba(3,12,16,.85);border:1px solid var(--line-hi);border-radius:12px;
  box-shadow:0 0 16px rgba(0,0,0,.5);-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px);}
#railtoggle:hover,#rail.open #railtoggle{background:rgba(53,214,230,.16);text-shadow:0 0 8px rgba(53,214,230,.6);}
#rail .railbadge{position:absolute;top:2px;right:2px;min-width:14px;height:14px;border-radius:7px;
  background:var(--amber,#f0b429);color:#08131a;font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;
  display:grid;place-items:center;padding:0 3px;}
.dp-compose.dp-off{align-items:center;gap:8px;}
.dp-compose .dp-offtxt{color:var(--dim);font-size:var(--fs-caption);}
#rail .badge{position:absolute;right:5px;top:4px;min-width:15px;height:15px;border-radius:8px;
  background:var(--red);color:#180605;font:700 var(--fs-caption)/15px var(--sf-font);font-variant-numeric:tabular-nums;text-align:center;
  box-shadow:0 0 8px rgba(255,90,77,.7);}
/* settings/leave-session rail tools are a PC addition — hidden on phones (the PC
   media block below turns them on), so the mobile rail stays exactly as it was.
   Double-id selector: must outweigh the phone query's "#railtools button". */
#railtools #rail-settings,#railtools #rail-exit{display:none;}

#side{position:fixed;left:58px;right:14px;bottom:0;top:auto;width:auto;max-height:34vh;overflow:hidden;z-index:20;
  display:none;align-items:stretch;padding:0;background:rgba(3,14,18,.6);border:1px solid var(--line-hi);
  -webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);
  box-shadow:0 0 26px rgba(0,0,0,.6),0 0 0 1px rgba(53,214,230,.08),inset 0 0 30px rgba(53,214,230,.04);
  clip-path:polygon(0 9px,9px 0,100% 0,100% calc(100% - 9px),calc(100% - 9px) 100%,0 100%);}
/* scrollable content (left) + a dossier pane glued to the right edge, filling the
   panel's otherwise-empty space. The pane shows the hovered object's description. */
.pscroll{flex:1 1 auto;min-width:0;overflow:auto;padding:13px 15px;touch-action:pan-y;}
/* dossier pane: a FIXED-width reserved column (was fit-content, which reflowed the
   left content every time a longer/shorter dossier was hovered — buttons jumped).
   A stable basis keeps .pscroll's width constant no matter what's hovered; a long
   dossier scrolls inside the pane instead of resizing the whole panel. */
.pdesc{flex:0 0 44%;min-width:200px;overflow-y:auto;overflow-x:hidden;
  padding:14px 16px;border-left:1px solid var(--line-hi);border-radius:0 10px 10px 0;
  background:rgba(53,214,230,.045);}
.pdesc .pd-title{font-size:14px;font-weight:700;color:#eafffb;margin-bottom:9px;
  padding-bottom:7px;border-bottom:1px solid var(--line);}
.pdesc .pd-body{font-size:var(--fs-body);line-height:1.65;color:#9fc9c4;}
.pdesc .pd-empty{font-size:var(--fs-caption);line-height:1.6;color:var(--dim);font-style:italic;}
.pdesc .hl{font-style:normal;font-weight:700;color:var(--amber);text-shadow:0 0 7px rgba(255,180,58,.35);}
#side .sec{margin:14px 0 6px;font-size:var(--fs-caption);color:var(--dim);
  border-bottom:1px solid var(--line);padding-bottom:4px;}
#side .row{margin:4px 0;}
#side .dim{color:var(--dim);}
#side .qgo{color:var(--cyan);text-decoration:underline dotted;text-underline-offset:2px;cursor:pointer;}
#side b{color:#eafffb;}
#side .hint{color:#74b0aa;font-size:var(--fs-caption);margin-top:9px;line-height:1.55;border-left:2px solid var(--line-hi);padding-left:8px;}
.phead{display:flex;align-items:center;gap:10px;margin:0 0 10px;padding-bottom:10px;border-bottom:1px solid var(--line-hi);}
.pflag{width:14px;height:14px;transform:rotate(45deg);flex:0 0 auto;box-shadow:inset 0 0 0 1px rgba(0,0,0,.4);}
.ptitle{flex:1 1 auto;min-width:0;}
.ptitle b{display:block;color:#eafffb;font-size:15px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.ptitle span{color:var(--dim);font-size:var(--fs-caption);}
/* Крестик карточки — как у всех окон (.tw-close, .dp-close, .mk-close…): вид даёт .btn-x
   (заказ владельца 2026-09-29 «кнопки где-то красные, где-то не красные» — одинаково везде;
   2026-10-12 — все крестики в красной рамке). */
.pclose{flex:0 0 auto;width:24px;height:24px;font-size:var(--fs-caption);border-radius:7px;}
/* Очки победы мира — в шапке рядом с именем (заказ владельца 2026-09-29). */
.pbadge{flex:none;padding:3px 8px;border:1px solid var(--line);border-radius:4px;font-size:var(--fs-body);
  color:var(--ink);background:rgba(53,214,230,.06);white-space:nowrap;}
.pstats{display:flex;gap:7px;flex-wrap:wrap;margin:2px 0 4px;}
.pstats span{background:rgba(53,214,230,.06);border:1px solid var(--line);padding:4px 9px;font-size:var(--fs-caption);color:var(--ink);}
.effects{display:flex;gap:5px;flex-wrap:wrap;margin:2px 0 4px;}
/* Шапка мира (переработка окна мира, 2026-09-29): под именем — факты о мире и действия с
   ним. Фишка — СВОЙСТВО или СОСТОЯНИЕ мира, а не счётчик: состав считают вкладки. */
.pfacts{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0 0 6px;}
.pfact{display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border:1px solid var(--line);border-radius:4px;
  background:rgba(53,214,230,.06);font-size:var(--fs-caption);line-height:1.35;color:var(--ink);white-space:nowrap;}
.pfact.good{color:var(--grn);border-color:var(--grn-dim);}
.pfact.bad{color:var(--red);border-color:currentColor;}
.pfact.cyan{color:var(--cyan);}
.pfact i{font-style:normal;}
.pfact i.up{color:var(--up);}
.pfact i.dn{color:var(--dn);}
.pacts{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-left:auto;}
/* Выход мира — «/ч» один раз, в конце строки, а не у каждого ресурса. */
.pfact .rcost:not(:last-child) .rc-per{display:none;}
/* Липкие вкладки заходят вверх на 13px (чтобы закрыть отступ листа при прокрутке) и под
   шапкой мира наезжали бы на её последнюю строку. */
.pfacts + .ptabs{margin-top:0;}
.effect-tag{background:rgba(53,214,230,.04);border:1px solid var(--line-hi);padding:3px 8px;font-size:var(--fs-caption);color:var(--dim);border-radius:3px;white-space:nowrap;}
.ptabs{display:flex;gap:6px;margin:10px 0 4px;flex-wrap:wrap;
  position:sticky;top:-13px;z-index:5;padding-top:13px;margin-top:-13px;
  background:rgba(3,14,18,.92);backdrop-filter:blur(4px);}
.ptab{cursor:pointer;background:rgba(53,214,230,.04);border:1px solid var(--line);color:var(--dim);
  padding:6px 10px;font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;border-radius:2px;}
.ptab b{margin-left:7px;color:var(--ink);}
.ptab.on{color:var(--cyan);border-color:var(--cyan);background:rgba(53,214,230,.14);box-shadow:0 0 12px rgba(53,214,230,.2);}
/* wrap (don't overflow) so a trailing Select/Upgrade button never laps onto the
   neighbouring column when the panel is laid out in narrow multi-column blocks */
/* thin outline so each menu object reads as one discrete, selectable card; the
   border warms up on hover, echoing the dossier that lights up on the right. */
.asset-row{display:flex;align-items:center;gap:8px;margin:5px 0;min-height:24px;flex-wrap:wrap;
  padding:5px 8px;border:1px solid var(--line);border-radius:2px;background:rgba(53,214,230,.02);
  transition:border-color .12s ease,background .12s ease;}
.asset-row:hover{border-color:var(--cyan-dim);background:rgba(53,214,230,.07);}
.asset-row b{flex:1 1 auto;min-width:96px;font-size:var(--fs-body);}
.asset-row .b{margin-left:auto;}
.asset-row .prod{color:var(--grn);}
/* VET-5: значок медали ветерана в строке состава. Один символ на линию — всё, что
   влезает рядом с иконкой корпуса, числом и именем на телефоне; имя степени уезжает в
   title. Цвет растёт со степенью, поэтому ветерана видно, не читая подписи: приглушённый
   циан → белый → янтарь → золото с ореолом. Значок НЕ ловит указатель (pointer-events):
   строка целиком — кнопка кодекса, и тап по медали обязан открывать ту же карточку, а не
   проваливаться. */
.umedal{font-size:var(--fs-caption);line-height:1;flex:0 0 auto;opacity:.92;pointer-events:none;}
.umedal.g1{color:var(--dim);}
.umedal.g2{color:#dfe9ec;}
.umedal.g3{color:var(--amb);}
.umedal.g4{color:#ffd76a;text-shadow:0 0 6px rgba(255,215,106,.55);}
/* Список построенного идёт СТОЛБИКОМ, строка на здание (заказ владельца по скриншоту):
   сетка крупных плиток переносилась на два ряда уже на четырёх постройках, длинные
   имена ломались надвое, и секция съедала пол-листа. Строка — кнопка, поэтому ей нужны
   ширина на всю колонку, курсор и сброс кнопочных умолчаний шрифта. */
.blist{display:flex;flex-direction:column;margin:4px 0 8px;}
.asset-row.built,.asset-row.unit,.asset-row.cat{width:100%;margin:3px 0;cursor:pointer;font:inherit;color:inherit;text-align:left;}
.asset-row.built .dim,.asset-row.unit .dim,.asset-row.cat .dim{margin-left:auto;font-size:var(--fs-caption);white-space:nowrap;}
/* Каталог заказа — те же строки: та же ширина, та же правая колонка с ценой. Запертая
   строка гаснет так же, как запертая плитка (.ptile.locked выше), — иначе «серую»
   строку продолжали бы жать, а якорей заказа у неё уже нет и ничего не происходит. */
.asset-row.cat.locked{opacity:.4;cursor:not-allowed;background:rgba(120,140,150,.05);color:var(--dim);}
.asset-row.cat.locked:hover{border-color:var(--line);background:rgba(120,140,150,.08);}
.bicon{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;margin-right:7px;
  border:1px solid var(--line-hi);background:rgba(53,214,230,.07);color:var(--cyan);font-size:var(--fs-body);}
.asset-row .bicon{margin-right:0;flex:0 0 auto;}
.conveyor{margin:6px 0 8px;padding:8px;border:1px solid var(--line);background:rgba(53,214,230,.04);}
.conveyor .current{display:grid;grid-template-columns:auto 1fr auto auto;gap:8px;align-items:center;font-size:var(--fs-caption);}
.conveyor .current span{color:var(--grn);font-size:var(--fs-caption);}
.conveyor .current.idle span{color:var(--dim);}
.conveyor .current em{color:var(--dim);font-style:normal;}
.conveyor .bar{height:4px;margin:7px 0;background:rgba(53,214,230,.08);overflow:hidden;}
.conveyor .bar i{display:block;height:100%;background:linear-gradient(90deg,var(--grn),var(--cyan));box-shadow:0 0 10px rgba(125,240,208,.6);}
.conveyor .queue{display:flex;gap:6px;flex-wrap:wrap;}
.conveyor .queue span{display:flex;align-items:center;gap:4px;border:1px solid var(--line);background:rgba(2,9,13,.55);padding:3px 6px;font-size:var(--fs-caption);color:var(--ink);}
.conveyor .queue em{font-style:normal;color:var(--dim);margin-right:5px;}
.conveyor .queue.empty{color:var(--dim);font-size:var(--fs-caption);}
.conveyor .current button,.conveyor .queue button,.conveyor .paused button{cursor:pointer;
  font:var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;padding:2px 6px;border-radius:2px;line-height:1.3;}
/* ✕ отмены постройки и снятия из очереди — крестики (.btn-x); ▶ возобновить — своя рамка. */
.conveyor .paused button{border:1px solid var(--line-hi);background:transparent;color:var(--dim);}
.conveyor .paused button:hover{color:var(--cyan);border-color:var(--cyan);}
.conveyor .paused{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;}
.conveyor .paused span{display:flex;align-items:center;gap:4px;border:1px solid var(--amber,#f0b429);
  background:rgba(240,180,41,.08);padding:3px 6px;font-size:var(--fs-caption);color:var(--ink);}
.conveyor .paused em{font-style:normal;color:var(--amber,#f0b429);margin-right:2px;}
button.b{border-radius:2px;padding:5px 10px;margin:3px 4px 2px 0;font-size:var(--fs-caption);}
/* Три стиля кнопок (UIX-11.1) — на всю игру, эталон — Sector Zero и дверь хаба. Экран задаёт
   кнопке размер и место, а вид она берёт классом: главная — действие, ради которого карточка
   открыта (одна на карточку), вторичная — остальные действия, тихая — переход и пояснение.
   Правило экрана поэтому не красит такую кнопку: селектор с id перебил бы класс. */
.btn-main,.btn-second,.btn-quiet{font-family:var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.btn-main{border:1px solid var(--sf-accent);background:var(--sf-primary);color:var(--sf-hi);font-weight:700;
  box-shadow:var(--sf-glow);}
.btn-main:hover:not(:disabled,[aria-disabled="true"]){background:var(--sf-primary-hi);}
.btn-second{border:1px solid var(--sf-edge);background:var(--sf-card);color:var(--sf-text);font-weight:600;box-shadow:none;}
.btn-second:hover:not(:disabled,[aria-disabled="true"]){border-color:var(--sf-edge-hi);}
.btn-quiet{border:1px solid transparent;background:none;color:var(--sf-accent);font-weight:500;box-shadow:none;}
.btn-quiet:hover:not(:disabled,[aria-disabled="true"]){text-decoration:underline;text-underline-offset:3px;}
/* Включённый режим (прицел «Курса», порог отхода) — черта снизу, как у выбранной вкладки. */
.btn-second.on{border-color:var(--sf-accent);background:var(--sf-sel);color:var(--sf-hi);
  box-shadow:inset 0 -2px 0 var(--sf-accent);}
.btn-main.on{background:var(--sf-primary-hi);box-shadow:inset 0 -2px 0 var(--sf-hi),var(--sf-glow);}
/* Красный — состояние, а не четвёртый стиль: приказ, который обрывает начатое. */
.btn-second.danger{border-color:color-mix(in srgb,var(--red) 45%,transparent);color:var(--red);}
:is(.btn-main,.btn-second,.btn-quiet):is(:disabled,[aria-disabled="true"]){border-color:var(--sf-edge);
  background:var(--sf-card-off);color:var(--sf-dim);box-shadow:none;opacity:.6;cursor:not-allowed;}
.btn-quiet:is(:disabled,[aria-disabled="true"]){border-color:transparent;background:none;}
/* Серая кнопка с причиной нажимается: нажатие говорит, почему нельзя (cmdBtn, why). */
:is(.btn-main,.btn-second,.btn-quiet)[aria-disabled="true"]{cursor:help;}
:is(.btn-main,.btn-second,.btn-quiet):focus-visible{outline:2px solid var(--sf-accent);outline-offset:2px;}
/* Крестик ✕ — закрыть окно, панель, плашку или убрать строку списка. Заказ владельца
   2026-10-12: «все кнопки крестик обвести красным, чтоб выделялись из общего фона». Вид у всех
   крестиков один и даёт его класс, как у трёх стилей выше: правило экрана задаёт крестику
   размер, место и, если нужна, подложку (background-color). Держит buttonStyles.test.ts. */
.btn-x{border:1px solid var(--red);background:transparent;color:var(--ink);cursor:pointer;}
.btn-x:hover{color:var(--red);background-color:color-mix(in srgb,var(--red) 14%,transparent);}
.btn-x:active{background-color:color-mix(in srgb,var(--red) 24%,transparent);}
.btn-x:focus-visible{outline:2px solid var(--red);outline-offset:2px;}

/* desktop: spread the panel's scrollable sections into side-by-side columns,
   divided by faint vertical rules, instead of one tall single-width stack. Each
   .block stays whole (never split across a column). Phones reset this below. */
.pcols{column-width:240px;column-gap:18px;column-rule:1px solid var(--line);}
.pcols .block{break-inside:avoid;-webkit-column-break-inside:avoid;page-break-inside:avoid;margin-bottom:10px;}
.pcols .block:first-child .sec:first-child{margin-top:0;}

/* split-fleet modal */
#splitdlg{position:fixed;inset:0;z-index:45;display:none;align-items:center;justify-content:center;padding:18px;
  background:rgba(1,5,9,.55);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
#splitdlg .sbox{width:min(440px,94vw);max-height:84vh;overflow:auto;background:var(--glass);
  border:1px solid var(--cyan);border-radius:10px;padding:18px 18px 14px;
  box-shadow:0 0 40px rgba(0,0,0,.6),inset 0 0 0 1px rgba(53,214,230,.06);}
#splitdlg .shead{font-size:14px;color:var(--cyan);}
#splitdlg .shead b{color:#eafffb;}
#splitdlg .ssub{margin:6px 0 12px;color:var(--dim);font-size:var(--fs-caption);line-height:1.5;}
#splitdlg .srow{display:grid;grid-template-columns:1fr auto auto auto;gap:8px;align-items:center;
  padding:7px 0;border-top:1px solid var(--line);}
#splitdlg .sname{display:flex;align-items:center;flex-wrap:wrap;gap:6px;color:var(--ink);font-weight:700;}
#splitdlg .smods{display:flex;flex-wrap:wrap;gap:2px;}
#splitdlg .smod{font:400 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;line-height:1.3;padding:0 3px;border-radius:2px;
  background:rgba(53,214,230,.12);color:var(--cyan);white-space:nowrap;}
#splitdlg .shead2{margin-top:12px;padding-top:9px;border-top:1px solid var(--cyan-dim);
  font-size:var(--fs-caption);color:var(--cyan);}
#splitdlg .scargo{margin-top:7px;color:var(--dim);font-size:var(--fs-caption);text-align:right;}
#splitdlg .scargo b{color:#eafffb;}
#splitdlg .scargo.bad{color:var(--red);}
#splitdlg .scargo.bad b{color:var(--red);}
#splitdlg .scur{min-width:26px;text-align:center;color:#eafffb;font-variant-numeric:tabular-nums;}
#splitdlg .snew{min-width:42px;text-align:right;color:var(--grn);font-weight:700;font-variant-numeric:tabular-nums;}
#splitdlg .sbtns{display:flex;gap:4px;}
/* Флагман героя не отделяется (ядро: E_HERO_UNIT) — строка без кнопок, с пометкой. */
#splitdlg .sstays{justify-self:center;padding:0 8px;color:var(--dim);font-size:var(--fs-caption);}
#splitdlg .ssub.shero{margin-top:-6px;color:#e6c77a;}
#splitdlg .sbtns button{min-width:34px;height:30px;padding:0 7px;border-radius:2px;font-size:var(--fs-caption);}
#splitdlg .sfoot{margin:13px 0 2px;color:var(--dim);font-size:var(--fs-body);text-align:center;}
#splitdlg .sfoot b{color:#eafffb;}
#splitdlg .sactions{display:flex;gap:10px;justify-content:center;margin-top:10px;}
#splitdlg .sactions .cbtn{flex:1;max-width:160px;padding:11px 10px;border-radius:7px;font-size:var(--fs-body);}

/* event log lives in a tap-to-open window (rail ≡), not a permanent panel */
#logwin{position:fixed;inset:0;z-index:46;display:none;align-items:center;justify-content:center;padding:16px;
  background:rgba(1,5,9,.55);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
#logwin.show{display:flex;}
#logwin .lwbox{display:flex;flex-direction:column;width:min(440px,94vw);max-height:70vh;overflow:hidden;
  background:var(--glass);border:1px solid var(--cyan);border-radius:10px;
  box-shadow:0 0 40px rgba(0,0,0,.6),inset 0 0 0 1px rgba(53,214,230,.06);}
.lw-head{display:flex;align-items:center;justify-content:space-between;padding:10px 14px;border-bottom:1px solid var(--line-hi);}
.lw-head b{font-size:var(--fs-body);color:var(--cyan);}
.lw-close{width:28px;height:28px;border-radius:6px;}
#logwin .lw-head b{flex:1;} /* push the buttons to the right when the recap button is present */
.lw-recap{width:28px;height:28px;margin-right:6px;border-radius:6px;border:1px solid var(--cyan-dim);background:rgba(53,214,230,.08);color:var(--cyan);cursor:pointer;}
.lw-recap:active{background:rgba(53,214,230,.2);}
#log{flex:1;min-height:0;overflow:auto;touch-action:pan-y;padding:10px 14px;
  font:var(--fs-caption)/1.6 var(--sf-font);font-variant-numeric:tabular-nums;color:#73b6a2;scrollbar-width:thin;}
#log div::before{content:"> ";color:var(--grn-dim);}

/* technologies + steward + heroes windows (modal, mirror #logwin) */
#tech,#steward,#battlewin{position:fixed;inset:0;z-index:47;display:none;align-items:center;justify-content:center;padding:16px;
  background:rgba(1,5,9,.55);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
#tech.show,#steward.show,#battlewin.show{display:flex;}
/* Окно построек — тот же каркас, но НИЖЕ кодекса (z46): тап по строке открывает
   карточку здания, и она обязана лечь ПОВЕРХ окна, а не под ним. */
#buildwin{position:fixed;inset:0;z-index:45;display:none;align-items:center;justify-content:center;padding:16px;
  background:rgba(1,5,9,.55);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
#buildwin.show{display:flex;}
#tech .twbox,#steward .twbox,#battlewin .twbox,#buildwin .twbox{display:flex;flex-direction:column;width:min(460px,94vw);max-height:82vh;overflow:hidden;
  background:var(--glass);border:1px solid var(--cyan);border-radius:10px;
  box-shadow:0 0 40px rgba(0,0,0,.6),inset 0 0 0 1px rgba(53,214,230,.06);}
.tw-close{width:28px;height:28px;border-radius:6px;}
#techbody,#stewardbody,#battlewinbody,#herobody{flex:1;min-height:0;overflow:auto;touch-action:pan-y;padding:12px 14px;}
#buildwinbody{flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;padding:0;}
/* heroes window: roster cards + abilities / skill tree / fittings */
#herobody .hx-card{border:1px solid var(--line-hi);border-radius:10px;padding:11px 13px;margin-bottom:12px;background:rgba(53,214,230,.04);}
#herobody .hx-card.dead{opacity:.55;border-style:dashed;}
#herobody .hx-name{font-weight:700;color:#eafffb;font-size:var(--fs-body);}
#herobody .hx-sub{font-size:var(--fs-caption);color:var(--dim);margin-top:2px;line-height:1.5;}
#herobody .hx-h{font-size:var(--fs-caption);color:var(--dim);margin:10px 0 4px;}
#herobody .hx-row{display:flex;align-items:center;gap:8px;padding:6px 0;border-top:1px dashed var(--line);font-size:var(--fs-caption);}
#herobody .hx-grow{flex:1;min-width:0;}
#herobody .hx-an{color:var(--cyan);font-weight:600;}
#herobody .hx-note{font-size:var(--fs-caption);color:var(--dim);line-height:1.45;}
#herobody .hx-btn{padding:5px 10px;border-radius:7px;font-size:var(--fs-caption);white-space:nowrap;}
#herobody .hx-badge{font-size:var(--fs-caption);border:1px solid var(--line-hi);border-radius:5px;padding:2px 6px;color:var(--dim);white-space:nowrap;}
#herobody .hx-badge.on{border-color:#7df0d0;color:#9ff0da;}
#herobody .hx-badge.cd{border-color:#e2a15a;color:#e2a15a;}
/* «Штаб героев» redesign (STAFF-1): chips · identity · tabs · real tree · dossier */
#herobody{--hx-ps:#b98cff;
  /* Палитра РЕДКОСТИ (HERO-12). Копия таблицы HERO_GRADE_COLORS из
     decisions/heroIdentity.ts — тот же цвет рисует канвас на карте. Сверяется
     текстом в prototype/src/heroStaff.test.ts: правка там без правки здесь падает. */
  --hx-g-common:#8fa6ad;--hx-g-rare:#5aa9ff;--hx-g-legendary:#e8b45a;--hx-g-main:#b98cff;}
#herobody .hx-chips{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:12px;}
#herobody .hx-chip{display:inline-flex;align-items:center;gap:6px;padding:5px 10px 5px 6px;border-radius:999px;border:1px solid var(--line-hi);background:rgba(53,214,230,.05);color:var(--dim);font:inherit;font-size:var(--fs-caption);cursor:pointer;white-space:nowrap;}
#herobody .hx-chip .hx-cr{width:20px;height:20px;border-radius:50%;display:grid;place-items:center;font-size:var(--fs-caption);background:rgba(53,214,230,.14);color:var(--cyan);}
#herobody .hx-chip.ps .hx-cr{background:rgba(185,140,255,.16);color:var(--hx-ps);}
#herobody .hx-chip.g-common{border-color:var(--hx-g-common);}
#herobody .hx-chip.g-rare{border-color:var(--hx-g-rare);}
#herobody .hx-chip.g-legendary{border-color:var(--hx-g-legendary);}
#herobody .hx-chip.g-main{border-color:var(--hx-g-main);}
#herobody .hx-chip.sel{color:#eafffb;border-color:var(--cyan);box-shadow:0 0 0 1px var(--cyan);background:rgba(53,214,230,.12);}
#herobody .hx-chip.ps.sel{border-color:var(--hx-ps);box-shadow:0 0 0 1px var(--hx-ps);}
/* Фокус НЕ съедает редкость: выбранный чип оставляет рамку своего цвета, а выделение
   несёт ореол. Иначе у правила «обводка = редкость» было бы исключение ровно на том
   герое, которого игрок сейчас и смотрит. Три класса — специфичнее, чем .sel выше. */
#herobody .hx-chip.sel.g-common{border-color:var(--hx-g-common);}
#herobody .hx-chip.sel.g-rare{border-color:var(--hx-g-rare);}
#herobody .hx-chip.sel.g-legendary{border-color:var(--hx-g-legendary);}
#herobody .hx-chip.sel.g-main{border-color:var(--hx-g-main);}
#herobody .hx-chip .hx-cst{font-size:var(--fs-caption);color:var(--dim);}
#herobody .hx-chip .hx-cst.on{color:#9ff0da;}
#herobody .hx-cap{margin-left:auto;font-size:var(--fs-caption);color:var(--dim);}
#herobody .hx-ident{border:1px solid var(--line-hi);border-radius:10px;padding:11px 12px;margin-bottom:10px;background:linear-gradient(180deg,rgba(53,214,230,.07),rgba(53,214,230,.02));}
#herobody .hx-ident.ps{background:linear-gradient(180deg,rgba(185,140,255,.08),rgba(185,140,255,.02));}
/* Обводка карточки героя — по РЕДКОСТИ (HERO-12): рамка плюс мягкий ореол того же
   цвета, чтобы степень читалась и на маленьком экране, где рамка в 1px теряется. */
#herobody .hx-ident.g-common{border-color:var(--hx-g-common);box-shadow:0 0 0 1px rgba(143,166,173,.28);}
#herobody .hx-ident.g-rare{border-color:var(--hx-g-rare);box-shadow:0 0 0 1px rgba(90,169,255,.3);}
#herobody .hx-ident.g-legendary{border-color:var(--hx-g-legendary);box-shadow:0 0 0 1px rgba(232,180,90,.32);}
#herobody .hx-ident.g-main{border-color:var(--hx-g-main);box-shadow:0 0 0 1px rgba(185,140,255,.34);}
#herobody .hx-ident.g-common .hx-gtag{color:var(--hx-g-common);background:rgba(143,166,173,.14);border-color:rgba(143,166,173,.45);}
#herobody .hx-ident.g-rare .hx-gtag{color:var(--hx-g-rare);background:rgba(90,169,255,.14);border-color:rgba(90,169,255,.45);}
#herobody .hx-ident.g-legendary .hx-gtag{color:var(--hx-g-legendary);background:rgba(232,180,90,.14);border-color:rgba(232,180,90,.45);}
#herobody .hx-ident.g-main .hx-gtag{color:var(--hx-g-main);background:rgba(185,140,255,.14);border-color:rgba(185,140,255,.45);}
#herobody .hx-irow{display:flex;align-items:center;gap:8px;}
#herobody .hx-tag{font-size:var(--fs-caption);padding:2px 7px;border-radius:5px;color:var(--cyan);background:rgba(53,214,230,.12);border:1px solid var(--cyan-dim);white-space:nowrap;}
#herobody .hx-ident.ps .hx-tag{color:var(--hx-ps);background:rgba(185,140,255,.14);border-color:rgba(185,140,255,.4);}
#herobody .hx-dstat{margin-left:auto;font-size:var(--fs-caption);}
#herobody .hx-dep{color:#9ff0da;}
#herobody .hx-dead{color:#e2a15a;}
#herobody .hx-traits{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px;}
#herobody .hx-trait{font-size:var(--fs-caption);color:#cfeee8;border:1px solid var(--line);border-radius:5px;padding:3px 7px;}
#herobody .hx-pips{letter-spacing:2px;color:var(--cyan);}
/* Вкладки штаба героев — СЕТКА 2×2, а не четыре равные ячейки в строку: на четверти
   ширины телефона «Способности» не помещались, и ряд читался одним серым пятном. */
#herobody .hx-tabs{display:grid;grid-template-columns:repeat(2,1fr);gap:6px;margin-bottom:12px;}
#herobody .hx-tab{display:flex;align-items:center;justify-content:center;gap:6px;min-height:38px;
  padding:7px 6px;border:1px solid var(--line);border-radius:10px;background:rgba(255,255,255,.02);
  color:var(--dim);font:inherit;font-size:var(--fs-caption);cursor:pointer;}
#herobody .hx-tab i{font-style:normal;font-size:var(--fs-body);opacity:.85;}
#herobody .hx-tab.on{color:var(--cyan);border-color:var(--cyan);background:rgba(53,214,230,.12);font-weight:700;}
#herobody .hx-tree{display:grid;grid-template-columns:1fr 1fr;gap:12px;}
#herobody .hx-rail.foreign{opacity:.5;}
#herobody .hx-rhd{display:flex;align-items:center;gap:6px;font-size:var(--fs-caption);color:var(--cyan);margin-bottom:10px;}
#herobody .hx-rail.ps .hx-rhd{color:var(--hx-ps);}
#herobody .hx-rhd .hx-dot{width:7px;height:7px;border-radius:50%;background:currentColor;box-shadow:0 0 7px currentColor;}
#herobody .hx-rhd .hx-ftag{margin-left:auto;font-size:var(--fs-caption);color:var(--dim);}
#herobody .hx-node{position:relative;border:1px solid var(--line-hi);border-radius:8px;padding:8px 9px;background:rgba(53,214,230,.03);}
#herobody .hx-node+.hx-node{margin-top:22px;}
#herobody .hx-node .hx-conn{position:absolute;top:-18px;left:16px;width:2px;height:16px;background:var(--line-hi);}
#herobody .hx-node .hx-conn.lit{background:linear-gradient(#7df0d0,var(--line-hi));}
#herobody .hx-node.owned{border-color:rgba(125,240,208,.5);background:rgba(125,240,208,.06);}
#herobody .hx-node.avail{border-color:var(--cyan);box-shadow:0 0 0 1px rgba(53,214,230,.35);cursor:pointer;}
#herobody .hx-rail.ps .hx-node.avail{border-color:var(--hx-ps);box-shadow:0 0 0 1px rgba(185,140,255,.35);}
#herobody .hx-node.locked{opacity:.65;cursor:pointer;}
#herobody .hx-node.foreignn{opacity:.55;}
#herobody .hx-nn{display:flex;align-items:center;gap:6px;font-weight:600;font-size:var(--fs-caption);color:#eafffb;}
#herobody .hx-crest{width:16px;height:16px;border-radius:50%;display:inline-grid;place-items:center;font-size:var(--fs-caption);flex:0 0 auto;border:1px solid var(--line-hi);color:var(--dim);}
#herobody .hx-node.owned .hx-crest{background:#7df0d0;color:#04201a;border-color:#7df0d0;}
#herobody .hx-node.avail .hx-crest{color:var(--cyan);border-color:var(--cyan);}
#herobody .hx-nd{font-size:var(--fs-caption);color:var(--dim);line-height:1.4;margin:3px 0 6px;}
#herobody .hx-nf{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}
#herobody .hx-g{font-size:var(--fs-caption);padding:2px 5px;border-radius:4px;}
#herobody .hx-g.ab{color:var(--cyan);background:rgba(53,214,230,.12);}
#herobody .hx-g.pa{color:#9ff0da;background:rgba(125,240,208,.12);}
#herobody .hx-cost{margin-left:auto;font-size:var(--fs-caption);color:#ffb43a;border:1px solid rgba(255,180,58,.4);border-radius:5px;padding:2px 7px;white-space:nowrap;}
#herobody .hx-st{margin-left:auto;font-size:var(--fs-caption);color:var(--dim);text-align:right;}
#herobody .hx-st.on{color:#9ff0da;}
#herobody .hx-ov{display:flex;gap:8px;margin-bottom:6px;}
#herobody .hx-ovc{flex:1;text-align:center;border:1px solid var(--line);border-radius:8px;padding:9px 4px;}
#herobody .hx-ovc b{display:block;font-size:16px;color:var(--cyan);}
#herobody .hx-ovc span{font-size:var(--fs-caption);color:var(--dim);}
#herobody .hx-row[data-hfitd]{cursor:pointer;}
/* HPR-1.2 — слоты под скиллы. Отсек читается как отсек корабля в «Производстве»: рамка держит
   форму и у занятого, и у пустого, поэтому ряд не «прыгает», когда скилл сняли. Занятый
   подсвечен cyan'ом, пустой — приглушённой рамкой: пустота тут приглашение, а не дыра.
   Высота 44px — нижняя граница тач-цели, ниже неё опускаться нельзя даже на 360px. */
#herobody .hx-bays{display:flex;flex-direction:column;gap:6px;margin:6px 0;}
#herobody .hx-bay{display:flex;align-items:center;gap:8px;min-height:44px;padding:6px 10px;border-radius:8px;border:1px solid var(--line);}
#herobody .hx-bay.on{border-color:var(--cyan-dim);background:rgba(53,214,230,.05);}
#herobody .hx-bay.off{justify-content:center;border-style:dashed;color:var(--dim);font-size:var(--fs-caption);}
#herobody .hx-bayact{display:flex;align-items:center;gap:6px;flex-shrink:0;}
/* Не влезающее ПОКАЗЫВАЕТСЯ погашенным, а не прячется: экран не должен врать о том, чем игрок владеет. */
#herobody .hx-row.dim{opacity:.55;}
#herobody .hx-dossier{margin-top:12px;border:1px solid var(--cyan);border-radius:10px;padding:12px;background:var(--glass);}
#herobody .hx-dh{display:flex;align-items:center;gap:8px;}
#herobody .hx-dnm{font-weight:700;color:#eafffb;font-size:var(--fs-body);}
#herobody .hx-dx{margin-left:auto;width:24px;height:24px;border-radius:6px;}
#herobody .hx-give{margin:10px 0;padding:9px 10px;border-radius:7px;background:rgba(53,214,230,.08);border:1px solid var(--cyan-dim);}
#herobody .hx-dgl{font-size:var(--fs-caption);color:var(--cyan);}
#herobody .hx-dgv{font-weight:600;color:#eafffb;font-size:var(--fs-body);margin-top:2px;}
#herobody .hx-drow{display:flex;align-items:center;gap:8px;font-size:var(--fs-caption);padding:5px 0;border-top:1px solid var(--line);}
#herobody .hx-dk{color:var(--dim);}
#herobody .hx-dv{margin-left:auto;text-align:right;display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;}
#herobody .hx-ok{color:#9ff0da;}
#herobody .hx-no{color:#e2a15a;}
#herobody .hx-warn{display:flex;align-items:center;gap:6px;margin:10px 0 0;font-size:var(--fs-caption);color:#ff5a4d;}
#herobody .hx-warn:before{content:"⚠";}
#herobody .hx-dbtn{display:block;width:100%;margin-top:10px;padding:10px;border-radius:7px;font-size:var(--fs-body);}
/* Steward («Хранитель») delegate panel */
/* Окно боя «для взрослых детей» (заказ владельца 2026-09-23): где бой и в какой он фазе
   (в шапке окна: отдельная карточка под это съедала высоту, 2026-09-28), полоса остатка
   сил цветами владельцев, карточки сторон со шкалами корпуса/щита светофором и чипами
   кораблей, свои флоты — с кнопкой отхода. */
#battlewin .lw-head{gap:10px;}
#battlewin .bw-hd{flex:1;min-width:0;display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 12px;}
#battlewin .bw-hd b{overflow-wrap:anywhere;}
#battlewin .bw-phase{font-size:var(--fs-caption);color:var(--dim);}
#battlewin .bw-phase.ground{color:#ffb44d;}
#battlewinbody .bw-ended{margin-bottom:10px;padding:10px 12px;border:1px solid #ffd27a88;border-radius:8px;background:rgba(255,210,122,.08);}
#battlewinbody .bw-ended b{display:block;color:#ffd27a;font-size:14px;}
#battlewinbody .bw-ended p{margin:4px 0 0;font-size:var(--fs-body);color:var(--txt,#e8f6fa);}
#battlewinbody .bw-sub{margin:0 0 6px;font-size:var(--fs-caption);color:var(--dim);}
#battlewinbody .bw-balance{margin-bottom:10px;}
#battlewinbody .bw-bal{display:flex;height:14px;border-radius:7px;overflow:hidden;gap:2px;background:rgba(255,255,255,.05);}
#battlewinbody .bw-bal i{display:block;min-width:3px;transition:flex .6s ease;}
#battlewinbody .bw-legend{display:flex;flex-wrap:wrap;gap:4px 12px;margin-top:6px;font-size:var(--fs-body);color:var(--dim);}
#battlewinbody .bw-legend span{display:inline-flex;align-items:center;gap:5px;}
#battlewinbody .bw-legend span.mine{color:var(--cyan);font-weight:700;}
#battlewinbody .bw-legend i{width:9px;height:9px;border-radius:50%;}
#battlewinbody .bw-side{padding:10px 12px 10px 14px;border:1px solid var(--line);border-left:4px solid var(--own,#8aa0ad);border-radius:10px;
  margin-bottom:8px;background:rgba(255,255,255,.02);}
/* Своя сторона подсвечена рамкой: в свалке на пять сторон «где я» — первый вопрос. */
#battlewinbody .bw-side.mine{border-color:var(--cyan-dim);border-left-color:var(--own,var(--cyan));background:rgba(53,214,230,.08);}
#battlewinbody .bw-who{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin:0 0 7px;font-size:14px;}
#battlewinbody .bw-you{font-style:normal;font-size:var(--fs-caption);font-weight:700;padding:1px 6px;border-radius:8px;background:var(--cyan);color:#05161c;}
#battlewinbody .bw-role{font-size:var(--fs-caption);padding:2px 7px;border-radius:8px;border:1px solid var(--line-hi);}
#battlewinbody .attacker .bw-role{color:#ff7a6b;border-color:rgba(255,122,107,.5);}
#battlewinbody .defender .bw-role{color:#7fc8ff;border-color:rgba(127,200,255,.5);}
#battlewinbody .bw-kind{font-size:var(--fs-caption);color:var(--dim);margin-left:auto;}
/* PERK-3.3: надбавка за пережитые бои. Янтарь — цвет семьи ветерана (ср. .umedal.g3),
   чтобы значок в окне боя читался как продолжение вымпела в строке состава. */
#battlewinbody .bw-vet{font-size:var(--fs-caption);font-variant-numeric:tabular-nums;padding:2px 6px;border-radius:8px;color:var(--amb);border:1px solid rgba(255,190,90,.45);}
#battlewinbody .bw-meter{position:relative;height:18px;border-radius:5px;background:rgba(255,255,255,.06);overflow:hidden;margin-bottom:4px;}
#battlewinbody .bw-meter i{position:absolute;inset:0 auto 0 0;border-radius:5px;transition:width .6s ease;}
#battlewinbody .bw-meter span{position:relative;display:block;padding:0 7px;font-size:var(--fs-caption);line-height:18px;color:#f2fbff;text-shadow:0 1px 2px #000;}
#battlewinbody .bw-meter.tone-ok i{background:linear-gradient(90deg,#1f9d6a,#3ddc97);}
#battlewinbody .bw-meter.tone-hurt i{background:linear-gradient(90deg,#b7791f,#ffc14d);}
#battlewinbody .bw-meter.tone-low i{background:linear-gradient(90deg,#a3261d,#ff5a4d);}
#battlewinbody .bw-meter.shield i{background:linear-gradient(90deg,#1c6aa6,#5fb8ff);}
#battlewinbody .bw-units{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px;}
#battlewinbody .bw-unit{font-size:var(--fs-caption);padding:2px 7px;border-radius:6px;background:rgba(255,255,255,.05);border:1px solid var(--line);color:var(--dim);}
#battlewinbody .bw-unit b{color:var(--txt,#e8f6fa);}
#battlewinbody .bw-orders{margin-top:12px;}
#battlewinbody .bw-ret{display:flex;align-items:center;gap:10px;padding:8px 10px;margin-bottom:6px;border:1px solid var(--cyan-dim);border-radius:9px;background:rgba(53,214,230,.06);}
#battlewinbody .bw-ret div{flex:1;min-width:0;}
#battlewinbody .bw-ret div b{display:block;font-size:var(--fs-body);}
#battlewinbody .bw-ret div span{font-size:var(--fs-caption);color:var(--dim);}
#battlewinbody .bw-ret button{flex:0 0 auto;min-height:36px;}
/* UIX-6.2: прогноз над колонками — слово итога и строка «срок · потери»; цвет тот же, что у
   прогноза в прицеле «Атаки», и лишь дублирует слово. */
#battlewinbody .bw-forecast{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 12px;margin:0 0 10px;padding:8px 12px;border:1px solid var(--line);border-left:4px solid var(--line-hi);border-radius:7px;font-size:var(--fs-body);color:var(--dim);}
#battlewinbody .bw-forecast b{font-size:14px;color:var(--txt,#e8f6fa);}
#battlewinbody .bw-forecast.positive{border-left-color:#7df0d0;}
#battlewinbody .bw-forecast.positive b{color:#7df0d0;}
#battlewinbody .bw-forecast.negative{border-left-color:#ff5a4d;}
#battlewinbody .bw-forecast.negative b{color:#ff5a4d;}
#battlewinbody .bw-forecast.neutral{border-left-color:#ffb43a;}
#battlewinbody .bw-forecast.neutral b{color:#ffb43a;}
/* UIX-6.2: правила отхода и раундов под «?» — на виду одна строка, она же кнопка. */
#battlewinbody .bw-rules-toggle{display:flex;align-items:center;gap:10px;width:100%;min-height:36px;margin-top:8px;padding:6px 0;border:0;border-top:1px solid var(--line);background:transparent;color:var(--dim);font:inherit;font-size:var(--fs-body);line-height:1.4;text-align:left;cursor:pointer;}
#battlewinbody .bw-rules-toggle span{flex:1;min-width:0;}
#battlewinbody .bw-rules-toggle i{flex:0 0 auto;width:22px;height:22px;border:1px solid var(--line-hi);border-radius:50%;font-style:normal;font-weight:700;line-height:20px;text-align:center;color:var(--cyan);}
#battlewinbody .bw-rules-toggle[aria-expanded="true"] i{background:var(--cyan);border-color:var(--cyan);color:#05161c;}
#battlewinbody .bw-rules p{font-size:var(--fs-body);color:var(--dim);line-height:1.45;margin:4px 0 0;}
#battlewinbody .bw-empty{font-size:var(--fs-body);color:var(--dim);}
/* Horizontal command window: ownership is independent from combat stance. */
#battlewin .twbox{width:min(1220px,96vw);max-height:92dvh;}
#battlewinbody{padding:12px 16px;}
#battlewinbody .bw-columns{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;align-items:start;}
#battlewinbody .bw-column{min-width:0;}
#battlewinbody .bw-column h3{display:flex;justify-content:space-between;margin:0 0 8px;padding-bottom:7px;border-bottom:1px solid var(--line-hi);font-size:var(--fs-body);}
#battlewinbody .bw-column h3 span{color:var(--dim);}
#battlewinbody .bw-side{margin-bottom:10px;padding:10px 12px;border-left-color:var(--own);border-radius:7px;background:#0c1a24;}
#battlewinbody .bw-side.mine{border-color:var(--line-hi);border-left-color:var(--own);background:color-mix(in srgb,var(--own) 10%,#0c1a24);}
#battlewinbody .bw-who{gap:8px;align-items:center;}
#battlewinbody .bw-who>div{flex:1;min-width:0;}
#battlewinbody .bw-who b{display:block;color:var(--own);overflow-wrap:anywhere;font-size:14px;}
#battlewinbody .bw-who small{display:block;font-size:var(--fs-caption);color:var(--dim);margin-top:3px;}
#battlewinbody .bw-you{background:transparent;border:1px solid var(--own);color:var(--own);white-space:nowrap;}
#battlewinbody .bw-damage{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:8px 0;}
#battlewinbody .bw-damage>div{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px;background:#07121c;border:1px solid var(--line);border-radius:4px;}
#battlewinbody .bw-damage span{font-size:var(--fs-caption);color:var(--dim);}
#battlewinbody .bw-damage b{font:700 17px var(--sf-font);font-variant-numeric:tabular-nums;color:var(--txt,#e8f6fa);white-space:nowrap;}
#battlewinbody .bw-clock{display:flex;justify-content:space-between;align-items:center;padding:7px 0;color:#ffc36b;font-size:var(--fs-caption);}
#battlewinbody .bw-clock b{font:700 17px var(--sf-font);font-variant-numeric:tabular-nums;}
#battlewinbody .bw-response{margin:8px 0;color:#7fc8ff;font-size:var(--fs-caption);}
#battlewinbody .bw-expand,#battlewinbody .bw-effect-toggle,#battlewinbody .bw-more{display:block;width:100%;text-align:left;min-height:36px;padding:7px 0;background:transparent;border:0;color:var(--txt,#e8f6fa);font:inherit;font-size:var(--fs-caption);cursor:pointer;}
#battlewinbody .bw-effect-toggle{color:#a3d9bd;border-bottom:1px solid var(--line);}
#battlewinbody .bw-no-effects,#battlewinbody .bw-auto{font-size:var(--fs-caption);color:var(--dim);margin:5px 0;}
#battlewinbody .bw-tiles{gap:6px;margin-top:4px;align-items:stretch;}
#battlewinbody .bw-tiles .ptile{flex:0 0 auto;min-width:56px;box-sizing:border-box;color:var(--own);}
#battlewinbody .bw-tiles .ptile.with-art{flex-basis:104px;}
#battlewinbody .bw-tiles .ptile:focus-visible{outline:2px solid var(--own);outline-offset:2px;}
#battlewinbody .bw-actions{display:flex;gap:8px;justify-content:flex-end;margin-top:10px;}
#battlewinbody .bw-actions button,#battlewinbody .bw-orders button{min-height:38px;padding:8px 15px;font-size:var(--fs-body);border-radius:4px;}
#battlewinbody .bw-orders{position:sticky;bottom:-12px;display:flex;justify-content:center;gap:12px;padding:10px;background:#09141ff5;border-top:1px solid var(--line-hi);z-index:1;}
#battlewinbody .bw-effects{padding:8px;background:#07121c;border:1px solid var(--line);border-radius:4px;}
#battlewinbody .bw-effects ul{list-style:none;padding:0;margin:0;display:grid;gap:7px;}
#battlewinbody .bw-effects li{display:grid;grid-template-columns:1fr auto;gap:2px 8px;font-size:var(--fs-caption);}
#battlewinbody .bw-effects .buff b{color:#67dca0;}
#battlewinbody .bw-effects .debuff b{color:#ff887b;}
#battlewinbody .bw-effects small{grid-column:1/-1;color:var(--dim);}
#battlewinbody .bw-effects p{font-size:var(--fs-caption);line-height:1.4;color:var(--dim);margin-bottom:0;}
#battlewinbody button:focus-visible{outline:2px solid #e8f6fa;outline-offset:2px;}
@media(max-width:700px){#battlewinbody{padding:10px;}#battlewinbody .bw-columns{grid-template-columns:1fr;gap:12px;}#battlewin .twbox{max-height:94dvh;}#battlewinbody .bw-orders{bottom:-10px;}#battlewinbody .bw-damage b{font-size:15px;}#battlewinbody .bw-rules-toggle{min-height:44px;}}
#stewardbody .st-status{padding:11px 13px;border:1px solid var(--cyan-dim);border-radius:9px;background:rgba(53,214,230,.08);font-size:var(--fs-body);color:var(--cyan);line-height:1.55;}
#stewardbody .st-status.locked{border-color:var(--line);background:rgba(255,255,255,.03);color:var(--dim);}
#stewardbody .st-status.on{border-color:#7df0d0;background:rgba(125,240,208,.10);color:#9ff0da;}
#stewardbody .st-h{font-size:var(--fs-caption);color:var(--dim);margin:14px 0 8px;}
#stewardbody .st-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;}
#stewardbody .st-btn{flex:1;min-width:92px;padding:9px 10px;border-radius:8px;border:1px solid var(--cyan);background:rgba(53,214,230,.10);color:var(--cyan);cursor:pointer;font-size:var(--fs-body);}
#stewardbody .st-btn:disabled{opacity:.4;cursor:not-allowed;}
#stewardbody .st-btn.warn{border-color:#e2a15a;color:#e2a15a;background:rgba(226,161,90,.10);}
#stewardbody .st-btn.sel{background:rgba(53,214,230,.28);font-weight:700;}
#stewardbody .st-log{max-height:180px;overflow-y:auto;display:flex;flex-direction:column;gap:4px;font-size:var(--fs-body);}
#stewardbody .st-log-line{padding:4px 6px;border-left:2px solid rgba(53,214,230,.35);background:rgba(53,214,230,.05);border-radius:0 6px 6px 0;}
#stewardbody .st-log-when{opacity:.55;margin-right:4px;}
#stewardbody .st-note{margin-top:12px;font-size:var(--fs-caption);color:var(--dim);line-height:1.55;}
/* TT-3.1 + TT-4: technology tree — tabs = branches, the branch's nodes as a
   tier-grouped LIST (one full-width row per node: name, state, effect, cost, time),
   tap → dossier modal. Сетка 52-пиксельных иконок вмещала больше узлов,
   но про каждый молчала: что даёт «⚙», было видно только из досье. */
#tech .twbox{position:relative;width:min(430px,94vw);}
#techbody{padding:0;overflow:hidden;display:flex;flex-direction:column;}
.tt-top{display:flex;align-items:center;justify-content:space-between;padding:9px 12px 0;flex:none;}
.tt-day{font-size:var(--fs-caption);color:var(--grn);border:1px solid var(--grn-dim);border-radius:12px;padding:3px 10px;background:rgba(95,240,192,.06);}
.tt-slots{font-size:var(--fs-caption);color:var(--cyan);margin-left:auto;}
/* Ветки — СЕТКА 3×2, а не лента с прокруткой: пять веток влезают целиком, и «сколько
   ещё осталось» видно по всем сразу, не досвайпывая до края. */
.tt-tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:9px 12px 8px;flex:none;}
.tt-tab{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;
  min-height:40px;padding:6px 4px;border:1px solid var(--line-hi);border-radius:9px;background:transparent;
  color:var(--ink);font:600 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.tt-tab>span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
/* Выбранная ветка — как включённый режим кнопки (UIX-11.1): мятная заливка спорила с главной
   кнопкой «Исследовать» за взгляд. */
.tt-tab.on{color:var(--sf-hi);background:var(--sf-sel);border-color:var(--sf-accent);box-shadow:inset 0 -2px 0 var(--sf-accent);}
/* «готово/всего» на вкладке: где ещё есть что исследовать — видно без обхода веток */
.tt-cnt{font-style:normal;font-size:var(--fs-caption);color:var(--dim);}
.tt-tab.on .tt-cnt{color:var(--sf-text);}
.tt-lead{padding:0 12px 8px;font-size:var(--fs-caption);color:var(--dim);border-bottom:1px solid var(--line);flex:none;}
.tt-lead b{color:#4fe0b0;}
.tt-lead.closed{color:var(--amber);}
.tt-scroll{flex:1;min-height:0;overflow:auto;touch-action:pan-x pan-y;}
/* Закреплённая шапка «исследуется сейчас» — единственное, ради чего экран
   открывают повторно; раньше это приходилось искать глазами по всей сетке. */
.tt-now{flex:none;margin:0 12px 8px;padding:7px 9px;border:1px solid var(--amber-dim,rgba(255,180,58,.35));
  border-radius:10px;background:rgba(255,180,58,.07);display:flex;flex-direction:column;gap:6px;}
.tt-nowrow{position:relative;display:flex;align-items:center;gap:7px;padding-bottom:6px;font-size:var(--fs-caption);color:var(--ink);}
.tt-nowrow b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700;}
.tt-nowdot{flex:none;width:7px;height:7px;border-radius:50%;background:var(--amber);animation:ttpulse 1.6s ease-in-out infinite;}
@keyframes ttpulse{0%,100%{opacity:.35;}50%{opacity:1;}}
.tt-nowt{flex:none;font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--amber);font-variant-numeric:tabular-nums;}
/* Узлы — ПЛИТКАМИ (решение владельца 2026-09-26): сетка вместо столбца строк, ярус —
   заголовком во всю ширину сетки. Эффект, цена и срок видны на плитке, как и в строке. */
.tt-list{padding:0 12px 12px;display:grid;grid-template-columns:repeat(auto-fill,minmax(176px,1fr));gap:7px;align-items:stretch;}
/* Ярус вместо рельсы дней: day-гейт не пропал, он стал ПРИЧИНОЙ замка в самой строке */
.tt-tierh{grid-column:1/-1;margin:9px 0 1px;font:800 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--dim);}
.tt-list > .hint{grid-column:1/-1;}
.tt-tierh:first-child{margin-top:2px;}
.tt-item{position:relative;padding:9px 10px 10px;border:1px solid var(--line);border-radius:10px;
  background:linear-gradient(180deg,rgba(12,32,38,.85),rgba(8,20,24,.85));cursor:pointer;}
.tt-item:active{transform:scale(.995);}
.tt-item{display:flex;flex-direction:column;}
/* На плитке имя — сверху, состояние или кнопка — под ним во всю ширину. */
.tt-ih{display:flex;flex-direction:column;align-items:stretch;gap:6px;}
.tt-ih b{flex:none;min-width:0;font-size:var(--fs-body);font-weight:700;color:#eafffb;}
.tt-ih .tt-st{max-width:none;text-align:left;}
.tt-ifoot{margin-top:auto !important;padding-top:6px;}
.tt-ifx{margin-top:4px;font-size:var(--fs-body);line-height:1.45;color:var(--dim);}
.tt-ifoot{margin-top:6px;display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:var(--fs-caption);color:var(--dim);}
.tt-idur{flex:none;font-variant-numeric:tabular-nums;}
/* Правое поле строки — РОВНО ОДНО состояние: сделано / идёт / можно / причина замка */
.tt-st{flex:none;max-width:56%;font-size:var(--fs-caption);line-height:1.3;text-align:right;color:var(--dim);}
.tt-st.done{color:#4fe0b0;}
.tt-st.run{color:var(--amber);font-weight:700;}
/* Вид «Изучить» — классом .btn-main (UIX-11.1); здесь только размер и место. */
.tt-take{flex:none;padding:6px 11px;border-radius:8px;font-size:var(--fs-body);white-space:nowrap;}
/* Доступный И оплачиваемый узел дышит — то же правило, что зажигает кнопку в досье */
.tt-item.st-avail{border-color:var(--cyan);}
.tt-item.st-res{border-color:var(--amber);}
.tt-item.st-done{opacity:.7;}
.tt-item.st-gate,.tt-item.st-chain,.tt-item.st-cond{opacity:.62;}
@media(hover:hover){
  :where(.tt-item:hover){border-color:var(--line-hi);}
}
.tt-prog{position:absolute;left:9px;right:9px;bottom:4px;height:3px;border-radius:2px;background:rgba(255,180,58,.22);overflow:hidden;}
.tt-prog i{position:absolute;left:0;top:0;bottom:0;background:var(--amber);}
.tt-nowrow .tt-prog{left:0;right:0;bottom:0;}
/* dossier modal over the tree (inside .twbox, so Esc/back close the whole window) */
.tt-modal{position:absolute;inset:0;z-index:8;display:flex;align-items:center;justify-content:center;}
.tt-mback{position:absolute;inset:0;background:rgba(1,6,8,.72);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
.tt-mwin{position:relative;width:min(320px,calc(100% - 28px));background:linear-gradient(180deg,#0c2026,#081418);
  border:1px solid var(--line-hi);border-radius:14px;padding:14px;}
/* Появление анимируется КЛАССОМ, который ставится только на реальное открытие досье
   (techTree.ts). На самом .tt-mwin анимации быть не должно: окно живо ререндерится
   innerHTML'ом каждые ~500мс, пересозданный узел проигрывал бы ttpop заново — досье
   «схлопывалось и выпрыгивало» дважды в секунду (баг живого плейтеста). */
.tt-mwin.pop{animation:ttpop .14s ease-out;}
@keyframes ttpop{from{transform:scale(.94);opacity:.4;}to{transform:scale(1);opacity:1;}}
.tt-mx{position:absolute;top:8px;right:8px;width:28px;height:28px;border-radius:8px;}
.tt-mhead{display:flex;gap:11px;align-items:center;padding-right:30px;}
.tt-mico{flex:none;width:50px;height:50px;border-radius:11px;border:2px solid var(--line-hi);
  background:linear-gradient(180deg,#0f2b31,#0a1a1f);display:grid;place-items:center;font-size:23px;font-variant-emoji:text;}
.tt-mname{font-size:var(--fs-body);font-weight:800;color:#eafffb;}
.tt-mname .tt-tier{font-size:var(--fs-caption);color:var(--dim);margin-left:6px;}
.tt-mtags{margin-top:4px;display:flex;flex-wrap:wrap;gap:5px;}
.tt-tag{font-size:var(--fs-caption);font-weight:800;border-radius:5px;padding:2px 6px;color:#04231c;background:#4fe0b0;}
.tt-tag.dim{background:#0a1a1f;color:var(--dim);border:1px solid var(--line-hi);}
.tt-tag.amb{background:var(--amber);color:#2a1602;}
.tt-mdesc{margin:10px 0 0;padding-left:10px;border-left:2px solid var(--line-hi);font-size:var(--fs-caption);line-height:1.55;color:var(--ink);}
.tt-mstats{margin-top:10px;display:grid;grid-template-columns:1fr;gap:5px;font-size:var(--fs-caption);color:var(--dim);}
.tt-mstats b{color:var(--ink);font-weight:600;}
.tt-mbtn{margin-top:12px;width:100%;padding:10px;border-radius:10px;font-size:var(--fs-caption);}
/* Состояние узла («идёт», «изучено», «закрыто») — ответ, а не запрет: курсор не спорит. */
.tt-mbtn.wait{cursor:default;}
/* BUILD-1: окно построек мира — список категориями, строки «имя+уровень / состояние /
   эффект / цена+срок» в том же языке, что список технологий (TT-4). */
.bw-top{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:10px 12px 8px;flex:none;border-bottom:1px solid var(--line);}
.bw-world b{display:block;font-size:var(--fs-body);font-weight:800;color:#eafffb;}
.bw-world span{display:block;margin-top:2px;font-size:var(--fs-caption);color:var(--dim);}
.bw-cnt{flex:none;font-size:var(--fs-caption);color:var(--cyan);border:1px solid var(--line-hi);border-radius:10px;padding:3px 9px;}
.bw-scroll{flex:1;min-height:0;overflow:auto;touch-action:pan-y;}
.bw-list{padding:0 12px 12px;display:flex;flex-direction:column;gap:7px;}
/* Вкладки прилипают к верху списка (просьба владельца 2026-10-03): прокрутил длинный каталог —
   переключить категорию можно, не листая назад. Плотная подложка во всю ширину списка, иначе
   сквозь вкладки читаются строки. */
.bw-tabs{display:flex;gap:5px;padding:10px 12px 6px;margin:0 -12px;flex:none;overflow-x:auto;touch-action:pan-x;scrollbar-width:none;
  position:sticky;top:0;z-index:2;background:rgba(3,14,18,.92);backdrop-filter:blur(4px);}
.bw-tabs::-webkit-scrollbar{display:none;}
.bw-tab{flex:none;padding:7px 12px;border:1px solid var(--line-hi);border-radius:8px;background:transparent;
  color:var(--dim);font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;white-space:nowrap;}
/* Выбранная категория — как ветка науки (UIX-11.1): заливка остаётся главной кнопке «Строить». */
.bw-tab.on{color:var(--sf-hi);background:var(--sf-sel);border-color:var(--sf-accent);box-shadow:inset 0 -2px 0 var(--sf-accent);}
.bw-cath{margin:10px 0 1px;font:800 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--dim);}
.bw-item{position:relative;padding:9px 10px 10px;border:1px solid var(--line);border-radius:10px;
  background:linear-gradient(180deg,rgba(12,32,38,.85),rgba(8,20,24,.85));cursor:pointer;}
.bw-item:active{transform:scale(.995);}
.bw-ih{display:flex;align-items:center;gap:8px;}
.bw-ic{flex:none;font-size:15px;font-variant-emoji:text;color:var(--cyan);}
.bw-ih b{flex:1;min-width:0;font-size:var(--fs-body);font-weight:700;color:#eafffb;}
.bw-lv{display:inline-block;margin-left:4px;padding:1px 7px;border:1px solid var(--line-hi);border-radius:10px;
  font-style:normal;font-weight:600;font-size:var(--fs-caption);color:var(--cyan);white-space:nowrap;}
.bw-fx{margin-top:4px;font-size:var(--fs-caption);line-height:1.45;color:var(--dim);}
.bw-foot{margin-top:6px;display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:var(--fs-caption);color:var(--dim);}
.bw-dur{flex:none;font-variant-numeric:tabular-nums;}
.bw-next{font-style:normal;color:var(--amber);font-size:var(--fs-caption);}
/* Правое поле строки — РОВНО ОДНО состояние, как у технологий */
.bw-st{flex:none;max-width:56%;font-size:var(--fs-caption);line-height:1.3;text-align:right;color:var(--dim);}
.bw-st.done{color:#4fe0b0;}
.bw-st.run{color:var(--amber);font-weight:700;}
/* Вид «Построить» — классом .btn-main (UIX-11.1); здесь только размер и место. */
.bw-take{flex:none;padding:6px 11px;border-radius:8px;font-size:var(--fs-body);white-space:nowrap;}
/* Улучшаемое здание горит так же, как доступное к стройке: в строке есть что нажать. */
.bw-item:is(.st-avail,.st-up){border-color:var(--cyan);}
.bw-item.st-queued{border-color:var(--amber);}
.bw-item.st-built{opacity:.75;}
.bw-item.st-lock{opacity:.62;}
@media(hover:hover){
  :where(.bw-item:hover){border-color:var(--line-hi);}
}
/* Кнопка панели во всю ширину колонки: «Постройки», «Юниты», крепость, путь к технологиям.
   Вид — классом стиля (UIX-11.2). */
.bw-open{margin-top:8px;width:100%;padding:10px;border-radius:10px;font-size:var(--fs-caption);}
/* Крепость не изучена — причина под серой кнопкой и путь к технологиям (сообщение владельца
   2026-09-24: кнопка горела, а ядро отвечало безымянным «нужна технология»). */
.fort-why{margin-top:6px;font-size:var(--fs-caption);line-height:1.45;color:#e6c77a;}
/* Серая кнопка панели должна БЫТЬ серой: погашенная «Возвести крепость» светилась так же, как
   живая, и нажатие «ничего не делало». Серой её делает класс стиля; цена внутри — цветом
   кнопки, а не бледным .dim. */
.bw-open .dim{color:inherit;opacity:.85;}
/* Листалка уровней в карточке кодекса (BUILD-1) */
.cx-lvls{display:flex;gap:6px;margin:10px 0 0;}
.cx-lv{flex:1;padding:6px 0;border:1px solid var(--line-hi);border-radius:8px;background:transparent;
  color:var(--dim);font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.cx-lv.on{color:var(--sf-hi);background:var(--sf-sel);border-color:var(--sf-accent);box-shadow:inset 0 -2px 0 var(--sf-accent);}
#devline [data-solo-play],#devline [data-solo-save]{flex:0 0 auto;border:1px solid var(--cyan-dim);border-radius:6px;background:var(--glass);color:var(--cyan);font:inherit;padding:3px 9px;cursor:pointer;}
/* YAG-6.2: пауза забега. Идёт мир — неброская «‖» рядом с часами; стоит — янтарная
   «▶ Продолжить»: после ухода со страницы мир ждёт именно её, и её должно быть видно. */
#devline-head,#devline-status{display:contents;}
/* Досье Роя (заказ владельца 2026-09-23): сводка → адаптации → силы → «О Рое».
   Порядок — вопросами игрока, а не разработки; см. шапку prototype/src/swarmDossier.ts. */
.sd-summary{margin:0 0 12px;padding:8px 10px;border:1px solid var(--cyan-dim);border-radius:8px;
  background:rgba(53,214,230,.06);color:var(--ink);font-size:var(--fs-body);}
.sd-sec{margin:0 0 14px;}
.sd-sec h3{margin:0 0 8px;font-size:var(--fs-caption);color:var(--cyan);}
.sd-journal{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;}
.sd-journal li{display:flex;align-items:flex-start;gap:8px;font-size:var(--fs-body);line-height:1.4;color:var(--ink);}
.sd-tag{flex:none;font-size:var(--fs-caption);padding:2px 6px;border-radius:5px;
  border:1px solid var(--line-hi);color:var(--dim);margin-top:1px;}
.sd-journal .j-fact .sd-tag{color:#7df0d0;border-color:rgba(125,240,208,.5);background:rgba(125,240,208,.08);}
.sd-journal .j-hypothesis .sd-tag{color:#e2a15a;border-color:rgba(226,161,90,.5);background:rgba(226,161,90,.08);}
.sd-contact{border:1px solid var(--line);border-radius:9px;padding:8px 10px;margin:0 0 8px;background:rgba(255,255,255,.02);}
.sd-contact.live{border-color:var(--cyan-dim);box-shadow:inset 3px 0 0 var(--cyan);}
.sd-contact header{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 6px;}
.sd-loc{border:0;background:none;padding:0;font:700 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--cyan);cursor:pointer;
  text-decoration:underline dotted;text-underline-offset:3px;overflow-wrap:anywhere;text-align:left;}
.sd-loc:hover,.sd-loc:focus-visible{color:#eafffb;}
.sd-chip{flex:none;font-size:var(--fs-caption);padding:2px 6px;border-radius:5px;
  color:var(--dim);border:1px solid var(--line-hi);}
.sd-contact.live .sd-chip{color:#9ff0da;border-color:rgba(125,240,208,.5);}
.sd-units{list-style:none;margin:0;padding:0;}
.sd-units li{display:flex;justify-content:space-between;gap:12px;padding:3px 0;font-size:var(--fs-body);color:var(--ink);}
.sd-note{margin:6px 0 0;font-size:var(--fs-caption);color:var(--dim);}
.sd-empty{margin:0;font-size:var(--fs-body);color:var(--dim);}
.swarm-biology summary{cursor:pointer;font-size:var(--fs-caption);color:var(--cyan);}
.swarm-biology p{font-size:var(--fs-body);line-height:1.5;color:var(--ink);}
.swarm-biology h4{margin:10px 0 4px;font-size:var(--fs-body);color:var(--cyan);}
/* scientist council picker (setup-time, over the start-point screen). В палитре хаба, как
   настройка схватки (UIX-15.2): окно, слоты и карточки из токенов --sf-*. */
#scipick{position:fixed;inset:0;z-index:60;display:none;align-items:center;justify-content:center;padding:16px;
  background:rgba(1,5,9,.74);-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px);}
#scipick.show{display:flex;}
#scipick .twbox{display:flex;flex-direction:column;width:min(560px,96vw);max-height:88vh;overflow:hidden;
  font-family:var(--sf-font);font-variant-numeric:tabular-nums;color:var(--sf-text);background:var(--sf-panel);
  border:1px solid var(--sf-panel-edge);border-radius:18px;box-shadow:var(--sf-shadow);}
#scipick .lw-head{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:56px;
  padding:10px 12px 10px 18px;border-bottom:1px solid var(--sf-edge);background:none;}
#scipick .lw-head b{font-size:18px;font-weight:700;letter-spacing:0;color:var(--sf-hi);}
#scipick button:focus-visible{outline:2px solid var(--sf-accent);outline-offset:2px;}
/* Досье Роя открывается СПРАВА (заказ владельца 2026-09-23): на телефоне — выдвижная
   панель во всю высоту у правого края, на ПК — приколото в правом столбце (ниже).
   Без затемнения (жалоба владельца 2026-09-24: «экран чернеет, будто поверх открывается
   всё»): досье — справка к карте, а не модальное окно. Подложка прозрачна и пропускает
   нажатия, карта слева видна и живёт; нажатия ловит только сама панель. */
/* Язычок досье Роя у правого края (заказ владельца 2026-09-24): вход в досье там, где оно
   выезжает, — вместо кнопки в строке статуса, которой на телефоне не хватало места. */
#swarm-tab{position:fixed;right:0;top:50%;transform:translateY(-50%);z-index:23;display:flex;flex-direction:column;
  align-items:center;gap:8px;padding:12px 8px;border:1px solid var(--line-hi);border-right:0;border-radius:12px 0 0 12px;
  background:rgba(3,12,16,.86);color:var(--cyan);box-shadow:0 0 14px rgba(40,200,210,.12);cursor:pointer;
  font:700 var(--fs-body)/1 system-ui,sans-serif;}
#swarm-tab[hidden]{display:none;}
#swarm-tab i{font-style:normal;font-size:18px;line-height:1;}
#swarm-tab span{writing-mode:vertical-rl;}
#swarm-tab:focus-visible{outline:2px solid var(--cyan);outline-offset:-3px;}
#swarm-dossier{position:fixed;inset:0;z-index:60;display:none;align-items:stretch;justify-content:flex-end;padding:0;
  background:transparent;pointer-events:none;}
#swarm-dossier.show{display:flex;}
#swarm-dossier .twbox{pointer-events:auto;}
/* без затемнения под панелью карта просвечивала бы сквозь стекло — панель плотнее */
#swarm-dossier:not(.pinned) .twbox{background:rgba(4,14,18,.97);}
#swarm-dossier .twbox{display:flex;flex-direction:column;width:min(420px,88vw);height:100%;overflow:hidden;
  padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom);box-sizing:border-box;
  background:var(--glass);border:1px solid var(--cyan);border-right:0;border-radius:14px 0 0 14px;
  box-shadow:-12px 0 48px rgba(0,0,0,.6),inset 0 0 0 1px rgba(53,214,230,.06);animation:sd-in .22s ease-out;}
@keyframes sd-in{from{transform:translateX(28px);opacity:0;}to{transform:none;opacity:1;}}
@media (prefers-reduced-motion:reduce){#swarm-dossier .twbox{animation:none;}}
#swarm-dossier .lw-head{display:flex;align-items:center;justify-content:space-between;gap:8px;}
.sd-fold{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;column-gap:10px;row-gap:3px;
  flex:1;min-width:0;border:0;background:none;padding:0;font:inherit;color:inherit;text-align:left;cursor:default;}
.sd-fold b{grid-column:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
/* Сводка в шапке — только у СВЁРНУТОГО досье: в развёрнутом она первой строкой тела. */
.sd-badge{grid-column:1 / -1;display:none;font-size:var(--fs-caption);color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.sd-chev{display:none;grid-column:2;grid-row:1;}
.swarm-sync{display:none;}
@keyframes swarm-intel-scan{to{transform:rotate(360deg);}}
#swarm-dossier-body,#scipickbody{flex:1;min-height:0;overflow:auto;touch-action:pan-y;padding:14px 15px;}
.sp-cancel{background:transparent;border:1px solid var(--line-hi);color:var(--dim);border-radius:6px;padding:3px 9px;cursor:pointer;font:inherit;font-size:var(--fs-caption);}
.sp-cancel:hover{border-color:var(--cyan-dim);color:var(--cyan);}
#scipick .sp-cancel{min-height:40px;padding:0 14px;border-color:var(--sf-edge);border-radius:10px;background:var(--sf-card);
  color:var(--sf-text);font-size:14px;}
#scipick .sp-cancel:hover{border-color:var(--sf-edge-hi);color:var(--sf-hi);}
#scipick .sp-slots{display:grid;grid-template-columns:1fr 1fr;gap:10px;}
#scipick .sp-slot{position:relative;display:flex;flex-direction:column;gap:6px;min-height:104px;padding:14px 16px;border-radius:14px;}
#scipick .sp-slot.empty{align-items:center;justify-content:center;text-align:center;color:var(--sf-accent);
  border:1.5px dashed color-mix(in srgb,var(--sf-accent) 55%,transparent);background:color-mix(in srgb,var(--sf-accent) 4%,transparent);}
#scipick .sp-slot.empty .sp-plus{font-size:22px;line-height:1;}
#scipick .sp-slot.empty .sp-hint{font-size:14px;font-weight:600;}
@media (prefers-reduced-motion:no-preference){#scipick .sp-slot.empty{animation:sppulse 1.5s ease-in-out infinite;}}
@keyframes sppulse{0%,100%{border-color:color-mix(in srgb,var(--sf-accent) 55%,transparent);box-shadow:0 0 0 0 transparent;}
  50%{border-color:var(--sf-accent);box-shadow:0 0 18px 1px color-mix(in srgb,var(--sf-accent) 30%,transparent);
  background:color-mix(in srgb,var(--sf-accent) 8%,transparent);}}
#scipick .sp-slot.filled{border:1px solid var(--sf-accent);background:var(--sf-primary);box-shadow:var(--sf-glow);}
/* name reserves the ✕-corner (long names like «Командир крыла» wrapped UNDER the
   remove button and made it look misplaced) */
#scipick .sp-slot .sp-sn{padding-right:36px;font-size:16px;font-weight:700;color:var(--sf-hi);}
#scipick .sp-slot .sp-inf{font-size:14px;line-height:1.45;color:var(--sf-text);}
#scipick .sp-rm{position:absolute;top:8px;right:8px;display:grid;place-items:center;width:32px;height:32px;padding:0;
  border-radius:9px;background-color:var(--sf-inset);font:inherit;font-size:14px;line-height:1;}
#scipick .sp-warn{display:flex;gap:8px;margin-top:12px;padding:12px 14px;border:1px solid #6a4a17;border-radius:12px;
  background:rgba(255,180,58,.09);color:#f4d199;font-size:14px;line-height:1.45;}
#scipick .sp-h{margin:16px 0 10px;font-size:14px;font-weight:600;line-height:1.4;color:var(--sf-head);}
/* Ростер — две колонки, а в узком окне (телефон) одна: в половине телефона описание
   кандидата шло в пять строк по одному слову. */
#scipick .sp-roster{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,max(200px,calc(50% - 4px))),1fr));gap:8px;}
#scipick .sp-card{display:flex;flex-direction:column;gap:4px;min-height:72px;padding:12px 14px;border:1px solid var(--sf-edge);
  border-radius:12px;background:var(--sf-card);color:var(--sf-text);font:inherit;text-align:left;cursor:pointer;}
#scipick .sp-card:hover:not(:disabled){border-color:var(--sf-edge-hi);}
#scipick .sp-card .sp-cn{display:flex;align-items:center;gap:8px;font-size:16px;font-weight:600;line-height:1.3;}
#scipick .sp-card .sp-tick{display:grid;place-items:center;flex:none;width:20px;height:20px;margin-left:auto;border-radius:50%;
  background:var(--sf-accent);color:var(--void);font-size:var(--fs-body);font-weight:800;}
#scipick .sp-card .sp-inf{font-size:14px;line-height:1.45;color:var(--sf-dim);}
/* Полный совет гасит остальных, но имя и влияние читаются: по ним выбирают замену. */
#scipick .sp-card:disabled{cursor:not-allowed;border-style:dashed;background:var(--sf-card-off);color:var(--sf-dim);}
#scipick .sp-card.picked{border-style:solid;border-color:var(--sf-accent);background:var(--sf-sel);color:var(--sf-hi);}
#scipick .sp-card.picked .sp-inf{color:var(--sf-text);}
#scipick .sp-go{width:100%;min-height:52px;margin-top:14px;padding:0 16px;border:1px solid var(--sf-accent);border-radius:12px;
  background:var(--sf-primary);color:var(--sf-hi);font:inherit;font-size:16px;font-weight:700;box-shadow:var(--sf-glow);cursor:pointer;}
#scipick .sp-go:hover:not(:disabled){background:var(--sf-primary-hi);}
#scipick .sp-go:disabled{opacity:.45;box-shadow:none;cursor:not-allowed;}
@media (prefers-reduced-motion:no-preference){
  #scipick :is(.sp-card,.sp-rm,.sp-cancel,.sp-go){transition:border-color .15s,background-color .15s,color .15s;}}
/* Торговец экспедиции («живой курс»): окно того же вида, что рынок (#market). */
#trader{position:fixed;inset:0;z-index:47;display:none;align-items:center;justify-content:center;padding:16px;
  background:rgba(1,5,9,.55);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
#trader.show{display:flex;}
#trader .trbox{display:flex;flex-direction:column;width:min(440px,94vw);max-height:86vh;overflow:hidden;
  background:var(--glass);border:1px solid var(--cyan);border-radius:10px;
  box-shadow:0 0 40px rgba(0,0,0,.6),inset 0 0 0 1px rgba(53,214,230,.06);}
.tr-purse{margin-left:auto;margin-right:10px;font-size:var(--fs-body);color:var(--ink);}
.tr-close{width:28px;height:28px;border-radius:6px;}
.tr-body{flex:1;min-height:0;overflow:auto;touch-action:pan-y;padding:12px 14px;}
.tr-rule{margin:0 0 10px;font-size:var(--fs-caption);line-height:1.45;color:var(--dim);}
.tr-goods{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-bottom:12px;}
.tr-good{display:flex;flex-direction:column;align-items:center;gap:3px;min-height:56px;padding:6px 4px;border-radius:8px;
  border:1px solid var(--line);background:rgba(255,255,255,.02);color:var(--ink);cursor:pointer;font:var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
.tr-good.on{border-color:var(--cyan);background:rgba(53,214,230,.1);}
.tr-shift{font-style:normal;font-size:var(--fs-caption);}
.tr-shift.up{color:var(--amber);}
.tr-shift.down{color:var(--cyan);}
.tr-lbl{font-size:var(--fs-caption);color:var(--dim);margin:4px 0 6px;}
.tr-amts,.tr-swaps{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;}
.tr-amt,.tr-swap{min-width:52px;min-height:40px;padding:6px 10px;border-radius:7px;border:1px solid var(--line);
  background:transparent;color:var(--ink);cursor:pointer;font:var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
.tr-amt.on{border-color:var(--cyan);color:var(--cyan);background:rgba(53,214,230,.1);}
.tr-deal{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;}
.tr-go{min-height:44px;padding:8px;border-radius:8px;border:1px solid var(--cyan);background:rgba(53,214,230,.14);
  color:var(--cyan);cursor:pointer;font:var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
.tr-go.sell{border-color:var(--amber);color:var(--amber);background:rgba(240,180,80,.1);}
.tr-go:disabled,.tr-swap:disabled{opacity:.4;cursor:not-allowed;border-color:var(--line);color:var(--dim);background:transparent;}
.tr-status{min-height:18px;font-size:var(--fs-body);color:var(--ink);}
/* Связь с союзником главы IV (PVR-7.5): окно того же вида, что торговец; синий — цвет союза. */
#ally{position:fixed;inset:0;z-index:47;display:none;align-items:center;justify-content:center;padding:16px;
  background:rgba(1,5,9,.55);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
#ally.show{display:flex;}
#ally .albox{display:flex;flex-direction:column;width:min(420px,94vw);max-height:86vh;overflow:hidden;
  background:var(--glass);border:1px solid #4a8cff;border-radius:10px;
  box-shadow:0 0 40px rgba(0,0,0,.6),inset 0 0 0 1px rgba(74,140,255,.08);}
.al-emblem{font-style:normal;color:#4a8cff;}
.al-tag{margin-left:auto;margin-right:10px;padding:1px 8px;border-radius:9px;border:1px solid #4a8cff;color:#4a8cff;font-size:var(--fs-caption);}
.al-close{width:28px;height:28px;border-radius:6px;}
.al-body{flex:1;min-height:0;overflow:auto;touch-action:pan-y;padding:12px 14px;}
.al-op{padding:10px 12px;margin-bottom:12px;border-radius:8px;border:1px solid rgba(74,140,255,.55);background:rgba(74,140,255,.08);}
.al-op.own{border-style:dashed;}
.al-op-head{font-size:var(--fs-body);color:var(--ink);}
.al-target{color:#9fc0ff;}
.al-own,.al-idle{margin:6px 0 0;font-size:var(--fs-caption);line-height:1.45;color:var(--dim);}
.al-step{margin:6px 0 0;font-size:var(--fs-body);color:var(--cyan);}
.al-step.al-blocked{color:var(--amber);}
.al-op-acts{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;}
.al-act{min-height:36px;padding:6px 10px;border-radius:7px;border:1px solid var(--line);background:transparent;color:var(--ink);cursor:pointer;font:var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
.al-lbl{font-size:var(--fs-caption);color:var(--dim);margin:4px 0 6px;}
.al-orders{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-bottom:10px;}
.al-order{display:flex;flex-direction:column;align-items:flex-start;gap:4px;min-height:64px;padding:8px;border-radius:8px;
  border:1px solid #4a8cff;background:rgba(74,140,255,.1);color:var(--ink);cursor:pointer;font:var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;text-align:left;}
.al-order span{font-size:var(--fs-caption);line-height:1.35;color:var(--dim);overflow-wrap:anywhere;}
.al-order.on{background:rgba(74,140,255,.28);}
.al-order:disabled{opacity:.4;cursor:not-allowed;}
.al-status{min-height:18px;font-size:var(--fs-body);color:var(--ink);}
#devline .dl-ally{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;margin-left:10px;padding:2px 10px;border-radius:10px;
  border:1px solid #4a8cff;background:rgba(74,140,255,.12);color:#9fc0ff;font:inherit;cursor:pointer;}
#devline .dl-ally i{font-style:normal;}
#devline .dl-ally.pulse{animation:ally-pulse 1.2s ease-in-out infinite;}
@keyframes ally-pulse{50%{background:rgba(74,140,255,.38);box-shadow:0 0 12px rgba(74,140,255,.6);}}
@media (prefers-reduced-motion:reduce){#devline .dl-ally.pulse{animation:none;background:rgba(74,140,255,.3);}}
/* Главная цепочка главы IV над задачами пула (PVR-7.5). */
.mp-chainbox{margin:0 0 10px;padding-bottom:8px;border-bottom:1px solid var(--line);}
.mp-sub{display:block;margin:2px 0 6px;font-size:var(--fs-caption);color:var(--dim);}
.mp-chain.on{border-color:#8ff5c8;}
.mp-warn{margin:6px 0;font-size:var(--fs-caption);color:var(--amber);}
.mp-extract{display:block;width:100%;min-height:40px;margin-top:6px;padding:8px;border-radius:8px;border:1px solid var(--amber);
  background:rgba(240,180,80,.1);color:var(--amber);cursor:pointer;font:var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;text-align:left;}
/* session market (modal, mirrors #tech; tabs mirror .dp-tab) */
#market{position:fixed;inset:0;z-index:47;display:none;align-items:center;justify-content:center;padding:16px;
  background:rgba(1,5,9,.55);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
#market.show{display:flex;}
#market .mkbox{display:flex;flex-direction:column;width:min(460px,94vw);max-height:82vh;overflow:hidden;
  background:var(--glass);border:1px solid var(--cyan);border-radius:10px;
  box-shadow:0 0 40px rgba(0,0,0,.6),inset 0 0 0 1px rgba(53,214,230,.06);}
.mk-close{width:28px;height:28px;border-radius:6px;}
.mk-tabs{display:flex;gap:6px;padding:9px 12px;border-bottom:1px solid var(--line);flex-wrap:wrap;}
.mk-tab{padding:6px 11px;border-radius:6px;border:1px solid var(--line);background:transparent;color:var(--dim);
  font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.mk-tab.on{color:var(--cyan);border-color:var(--cyan-dim);background:rgba(53,214,230,.1);}
#marketbody{flex:1;min-height:0;overflow:auto;touch-action:pan-y;padding:12px 14px;}
.mk-form{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:12px;
  padding:10px;border:1px solid var(--line-hi);border-radius:9px;background:rgba(255,255,255,.02);}
.mk-seg{display:flex;border:1px solid var(--line);border-radius:6px;overflow:hidden;}
.mk-seg button{padding:6px 10px;border:0;background:transparent;color:var(--dim);font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.mk-seg button.on{color:var(--cyan);background:rgba(53,214,230,.12);}
.mk-in{width:64px;padding:6px 7px;border:1px solid var(--line-hi);border-radius:6px;background:rgba(0,0,0,.25);
  color:var(--ink);font:var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
.mk-lbl{font-size:var(--fs-caption);color:var(--dim);}
.mk-go{margin-left:auto;padding:7px 12px;border-radius:7px;font-size:var(--fs-caption);}
.mk-sec{margin:12px 0 6px;font-size:var(--fs-caption);color:var(--dim);}
.mk-sec.buy{color:var(--amber);}
.mk-row{display:flex;align-items:center;gap:9px;padding:8px 10px;margin-bottom:6px;border:1px solid var(--line-hi);
  border-radius:8px;background:rgba(255,255,255,.02);}
.mk-row .mk-qp{font-size:var(--fs-body);color:var(--ink);}
.mk-row .mk-qp b{color:var(--cyan);}
.mk-row.buy .mk-qp b{color:var(--amber);}
.mk-row .mk-who{flex:1;min-width:0;font-size:var(--fs-caption);color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.mk-btn{flex:none;padding:6px 11px;border-radius:7px;font-size:var(--fs-caption);white-space:nowrap;}
.mk-empty{padding:10px 2px;font-size:var(--fs-caption);color:var(--dim);opacity:.8;}

/* === CONSTRUCTOR («Производство») — unified order screen; three columns on a PC window === */
#constructor{position:fixed;inset:0;z-index:47;display:none;align-items:center;justify-content:center;padding:16px;
  background:rgba(1,5,9,.6);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
#constructor.show{display:flex;}
#constructor .cnbox{display:flex;flex-direction:column;width:min(960px,96vw);max-height:90vh;overflow:hidden;
  background:var(--glass);border:1px solid var(--cyan);border-radius:12px;
  box-shadow:0 0 48px rgba(0,0,0,.66),inset 0 0 0 1px rgba(53,214,230,.06);}
#constructor .cn-head{display:flex;align-items:center;gap:10px;padding:12px 15px;border-bottom:1px solid var(--line);}
#constructor .cn-head b{font:800 14px var(--sf-font);font-variant-numeric:tabular-nums;color:#eafffb;}
.cn-close{margin-left:auto;width:28px;height:28px;border-radius:6px;}
/* «Как в прошлый раз» (UIX-7.3): rebuilds the last order; a long hull name is cut, not wrapped */
.cn-again{margin-left:auto;min-width:0;padding:6px 10px;border-radius:8px;font-size:var(--fs-caption);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.cn-again+.cn-close{margin-left:0;flex:none;}
.cn-tabs{display:flex;gap:6px;padding:9px 12px;border-bottom:1px solid var(--line);flex-wrap:wrap;}
.cn-tab{padding:6px 12px;border-radius:6px;border:1px solid var(--line);background:transparent;color:var(--dim);
  font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.cn-tab.on{color:var(--cyan);border-color:var(--cyan-dim);background:rgba(53,214,230,.1);}
#constructorbody{flex:1;min-height:0;overflow:auto;touch-action:pan-y;padding:14px 16px;container-type:inline-size;}
#constructorbody #herobody{padding:0;overflow:visible;}/* folded hero pane: no nested pad/scroll */
/* layout (production rework, step 3): one column in the order hulls, ship, the open bay's
   modules, stats; a PC window gets three columns — hulls, the ship with its stats, the open
   bay's modules — and two in between. A hull without bays has no modules column. */
.cn-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;align-items:start;}
.cn-g3{grid-template-areas:"hulls" "card" "slot" "side";}
.cn-g2{grid-template-areas:"hulls" "card" "side";}
.cn-hulls{grid-area:hulls;}
.cn-card{grid-area:card;min-width:0;}
.cn-slot{grid-area:slot;min-width:0;}
.cn-side{grid-area:side;min-width:0;}
@container (min-width:600px){
  body:not(.mobile-ui) .cn-grid{grid-template-columns:minmax(0,1fr) minmax(0,1fr);}
  body:not(.mobile-ui) .cn-g3{grid-template-rows:auto auto 1fr;grid-template-areas:"hulls hulls" "card slot" "side slot";}
  body:not(.mobile-ui) .cn-g2{grid-template-areas:"hulls hulls" "card side";}
}
@container (min-width:820px){
  body:not(.mobile-ui) .cn-grid{grid-template-columns:minmax(150px,175px) minmax(0,1fr) minmax(270px,320px);}
  body:not(.mobile-ui) .cn-g3{grid-template-rows:auto 1fr;grid-template-areas:"hulls card slot" "hulls side slot";}
  body:not(.mobile-ui) .cn-g2{grid-template-columns:minmax(150px,175px) minmax(0,1fr) minmax(0,1fr);grid-template-areas:"hulls card side";}
  body:not(.mobile-ui) .cn-hulls{flex-direction:column;flex-wrap:nowrap;}
  body:not(.mobile-ui) .cn-hulls .cn-hbtn{text-align:left;}
  body:not(.mobile-ui) .cn-slot .cn-pal{grid-template-columns:minmax(0,1fr);}
}
/* hull picker */
.cn-hulls{display:flex;gap:7px;flex-wrap:wrap;}
.cn-hbtn{padding:6px 11px;border-radius:8px;border:1px solid var(--line-hi);background:rgba(53,214,230,.03);color:var(--dim);
  font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.cn-hbtn.on{color:var(--cyan);border-color:var(--cyan);background:rgba(53,214,230,.12);}
/* hull card */
.cn-hull{display:flex;align-items:center;gap:13px;padding:13px 15px;border:1px solid var(--cyan-dim);border-radius:11px;
  background:linear-gradient(180deg,rgba(53,214,230,.08),rgba(53,214,230,.02));margin-bottom:12px;}
.cn-hull .cn-hic{width:50px;height:50px;border-radius:10px;border:1px solid var(--cyan);display:flex;align-items:center;
  justify-content:center;font-size:26px;color:var(--cyan);background:rgba(53,214,230,.06);}
.cn-hull .cn-hn{font:800 16px var(--sf-font);font-variant-numeric:tabular-nums;color:#eafffb;}
.cn-hull .cn-hm{font-size:var(--fs-caption);color:var(--cyan);margin-top:2px;}
/* typed slot bays */
.cn-bay{display:flex;align-items:center;gap:12px;padding:12px 14px;border:1px solid var(--line-hi);border-radius:10px;margin-bottom:8px;
  background:rgba(255,255,255,.02);}
.cn-bay.empty{border-style:dashed;color:var(--dim);}
.cn-bay .cn-bic{width:40px;height:40px;border-radius:9px;border:1px solid var(--line-hi);display:flex;align-items:center;
  justify-content:center;font-size:19px;color:var(--cyan);}
.cn-bay.empty .cn-bic{color:var(--dim);}
.cn-bay .cn-bt{font-size:var(--fs-caption);color:var(--dim);}
.cn-bay .cn-bn{font:700 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--ink);margin-top:2px;}
.cn-bay.empty .cn-bn{color:var(--dim);font-weight:400;}
.cn-bay .cn-bd{margin-left:auto;font:700 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--grn);}
/* a bay row opens its bay, like its tile on the art; the open one is ringed */
.cn-bay[data-cnsel]{cursor:pointer;}
.cn-bay[data-cnsel]:hover{border-color:var(--cyan-dim);}
.cn-bay.sel,.cn-bay.sel:hover{border-color:var(--cyan);box-shadow:inset 0 0 0 1px var(--cyan);}
/* palette */
.cn-ph{font-size:var(--fs-caption);color:var(--cyan);margin:14px 0 8px;}
.cn-ph em{color:var(--dim);font-style:normal;text-transform:none;letter-spacing:0;}
.cn-pal{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;}
/* модули группами по типу отсека (moduleGroups.ts): подпись группы — во всю строку сетки */
.cn-pg{grid-column:1/-1;font-size:var(--fs-caption);color:var(--dim);margin-top:6px;}
.cn-pg:first-child{margin-top:0;}
.cn-mod{text-align:left;padding:11px 11px;border:1px solid var(--line-hi);border-radius:10px;background:rgba(53,214,230,.04);
  cursor:pointer;color:var(--ink);font:inherit;display:flex;flex-direction:column;gap:3px;}
.cn-mod:hover:not(.locked){border-color:var(--cyan);box-shadow:0 0 12px rgba(53,214,230,.18);}
.cn-mod .cn-mic{font-size:20px;line-height:1;color:var(--cyan);}
.cn-mod .cn-mn{font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;color:#eafffb;}
.cn-mod .cn-me{font-size:var(--fs-caption);color:var(--grn);}
.cn-mod .cn-mc{font-size:var(--fs-caption);color:var(--dim);}
.cn-mod.locked{opacity:.42;cursor:not-allowed;background:rgba(255,255,255,.015);}
.cn-mod.locked .cn-mic,.cn-mod.locked .cn-mn{color:var(--dim);}
.cn-mod.locked .cn-me{color:var(--dim);}
/* rarity and stars of a module — the Sector Zero card language: the rarity is the FRAME (edge and
   a top stripe in its colour), its word in that colour, lit stars = upgrade level */
#constructor .r-simple{--rar:var(--rar-simple);}
#constructor .r-unique{--rar:var(--rar-unique);}
#constructor .r-mythic{--rar:var(--rar-mythic);}
#constructor .r-legendary{--rar:var(--rar-legendary);}
#constructor .cn-mod[class*=" r-"]{border-color:color-mix(in srgb,var(--rar) 50%,var(--line-hi));border-top:3px solid var(--rar);}
.cn-mr{display:block;font:600 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--rar,var(--dim));}
.cn-mr .cn-st{text-shadow:0 0 6px color-mix(in srgb,var(--rar,var(--cyan)) 60%,transparent);}
.cn-bay .cn-mr{margin-top:2px;}
/* LARS-4: origin tag on a bay/palette card ("fresh from a drop/craft/auction") */
.cn-mo,.cn-bay .cn-mo{margin-left:6px;padding:1px 6px;border-radius:8px;border:1px solid var(--amber-dim,var(--line-hi));
  color:var(--amber,var(--cyan));font:600 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;vertical-align:middle;}
.cn-note{margin-top:11px;font-size:var(--fs-caption);color:var(--dim);line-height:1.5;}
.cn-note b{color:var(--cyan);}
/* the open bay's modules (step 3): heading with «Снять», fitting modules, the rest folded */
.cn-sh{display:flex;align-items:center;gap:10px;margin-bottom:8px;}
.cn-sh .cn-ph{flex:1;min-width:0;margin:0;}
.cn-rm{flex:none;min-height:32px;padding:6px 12px;border-radius:8px;font-size:var(--fs-caption);}
.cn-unfit{display:block;width:100%;margin-top:8px;padding:8px 10px;border-radius:8px;font-size:var(--fs-caption);text-align:left;}
.cn-unfit+.cn-pal{margin-top:8px;}
.cn-none{grid-column:1/-1;padding:12px;border:1px dashed var(--line-hi);border-radius:10px;font-size:var(--fs-caption);color:var(--dim);text-align:center;}
/* live stat preview bars (right column) */
/* Карточка корабля (заказ владельца 2026-09-24): отсеки стека и надетые модули — языком
   конструктора (.cn-bay, .cn-stat), только без действий: тут ничего не снимают. */
#codex .sc .cn-hull{margin-bottom:8px;}
#codex .sc-n{color:var(--cyan);font-size:var(--fs-body);}
#codex .sc-hp{display:flex;align-items:center;gap:8px;margin:0 0 4px;font-size:var(--fs-caption);color:var(--dim);}
#codex .sc-hp b{color:var(--ink);font-variant-numeric:tabular-nums;}
#codex .sc-hpbar{flex:1;height:5px;border-radius:3px;background:rgba(255,255,255,.08);overflow:hidden;}
#codex .sc-hpbar i{display:block;height:100%;background:var(--grn);}
#codex .sc-hpbar.low i{background:var(--red);}
#codex .sc-sec{margin:14px 0 8px;font-size:var(--fs-caption);color:var(--dim);}
#codex .cn-bay.sc-bay{cursor:default;}
#codex .cn-bay.sc-bay:hover{border-color:var(--line-hi);}
#codex .cn-bay.sc-extra,#codex .cn-bay.sc-extra:hover{border-color:#e6b777;}
#codex .sc-stars{color:#ffd166;letter-spacing:1px;}
#codex .sc-rar{margin-left:4px;padding:1px 5px;border:1px solid var(--line-hi);border-radius:6px;font:600 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--dim);}
#codex .sc-codex{margin-top:12px;width:100%;min-height:36px;border:1px solid var(--line-hi);border-radius:8px;background:transparent;
  color:var(--cyan);font:600 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
#codex .sc-codex:hover{border-color:var(--cyan);}
.cn-stat{margin-bottom:11px;}
.cn-srow{display:flex;align-items:baseline;gap:8px;margin-bottom:5px;}
.cn-snm{font:700 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;color:#eafffb;}
.cn-sval{margin-left:auto;font:var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--dim);}
.cn-sval b{color:#eafffb;}
.cn-up{color:var(--grn);font-weight:700;}
.cn-strack{position:relative;height:7px;border-radius:4px;background:rgba(255,255,255,.06);overflow:hidden;display:flex;}
.cn-sbar{height:100%;background:var(--cyan);opacity:.75;}
.cn-sdelta{height:100%;background:var(--grn);}
/* right column: preview + cost + build */
.cn-side .cn-ph{margin-top:0;}
.cn-trow{display:flex;align-items:center;gap:10px;margin:12px 0 4px;flex-wrap:wrap;font-size:var(--fs-body);color:var(--dim);}
/* Вид — классом .btn-main (UIX-11.1); здесь только размер и место. */
/* Полоса заказа: под прокруткой окна, поэтому цена и «Построить» всегда на экране. Плотная
   подложка — погашенная кнопка полупрозрачна, и сквозь неё не должны читаться строки. */
#constructor .cn-order{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;padding:10px 16px 12px;
  border-top:1px solid var(--line-hi);background:var(--sf-panel-from);}
.cn-oprice{display:flex;align-items:center;flex-wrap:wrap;gap:6px 12px;flex:0 1 auto;min-width:0;
  font:700 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
.cn-otime{color:var(--dim);white-space:nowrap;}
.cn-oworld{display:flex;flex-direction:column;gap:3px;flex:1 1 220px;min-width:0;}
.cn-oworld .cn-plan{flex:none;width:100%;min-width:0;}
.cn-oq{font-size:var(--fs-caption);color:var(--dim);}
.cn-ogo{display:flex;align-items:center;gap:10px;flex:0 1 330px;}
.cn-build{flex:1 1 auto;min-height:44px;padding:12px 14px;border-radius:10px;font-size:14px;}
.cn-lock{margin-top:12px;display:flex;gap:8px;font-size:var(--fs-caption);color:var(--dim);line-height:1.5;}
.cn-lock b{color:var(--amber);}
/* count + planet steppers */
.cn-step{display:flex;align-items:center;border:1px solid var(--line-hi);border-radius:8px;overflow:hidden;}
.cn-step button{width:32px;height:32px;border:0;background:transparent;color:var(--cyan);font-size:16px;cursor:pointer;}
.cn-step button:disabled{opacity:.35;cursor:not-allowed;}
.cn-step .cn-sv{min-width:34px;text-align:center;font:700 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;color:#eafffb;}
.cn-plan{flex:1;min-width:120px;padding:8px 10px;border:1px solid var(--line-hi);border-radius:8px;background:rgba(0,0,0,.25);
  color:var(--ink);font:var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
/* ROS-3.1 — «нет подходящего места» вместо селектора планет: янтарь, а не серый шум.
   Это ОТКАЗ, а не пустой список: игрок должен прочитать его как «сначала построй
   казармы», а не как «сейчас догрузится». Занимает то же место, что и селектор. */
.cn-noplace{flex:1;min-width:120px;padding:8px 10px;border:1px dashed var(--amber,#ffb43a);
  border-radius:8px;background:rgba(255,180,58,.07);color:var(--amber,#ffb43a);
  font:var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;text-align:center;}
.cn-soon{padding:26px 14px;text-align:center;color:var(--dim);font-size:var(--fs-body);line-height:1.6;}
.cn-soon .cn-si{font-size:30px;margin-bottom:8px;opacity:.7;}
/* army pane: 6-slot formation grid + synergies */
.cn-fgrid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:2px;}
.cn-fslot{display:flex;flex-direction:column;align-items:center;gap:4px;padding:14px 6px;border:1px dashed var(--line-hi);
  border-radius:10px;background:rgba(255,255,255,.02);cursor:pointer;color:var(--dim);font:inherit;}
.cn-fslot.filled{border-style:solid;border-color:var(--cyan-dim);background:rgba(53,214,230,.06);}
.cn-fslot:hover{border-color:var(--cyan);}
.cn-fslot .cn-fic{font-size:22px;line-height:1;}
.cn-fslot .cn-fn{font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;color:#eafffb;}
.cn-fslot .cn-fn.dim,.cn-fslot .cn-fic.dim{color:var(--dim);font-weight:400;}
.cn-syn{display:flex;gap:7px;align-items:center;padding:7px 10px;margin-bottom:6px;border:1px solid var(--cyan-dim);
  border-radius:8px;background:rgba(53,214,230,.06);font-size:var(--fs-caption);color:var(--cyan);}
/* --- phone: reclaim width, roomier tap targets, and a 2-col module palette so tiles
   stop wrapping their names (the .cn-grid is one column below 600px of window) --- */
@media (max-width:560px){
  #constructor{padding:9px;}
  #constructorbody{padding:13px 12px;}
  .cn-tabs{gap:5px;padding:9px 10px;}
  .cn-tab{padding:9px 12px;font-size:var(--fs-caption);}
  .cn-close{width:36px;height:36px;}
  .cn-pal{grid-template-columns:repeat(2,1fr);}
  .cn-hbtn{padding:9px 12px;}
  .cn-step button{width:38px;height:38px;}
  .cn-build{padding:15px;}
}

/* === FLOATING CHAT (desktop) — sized/positioned/opacity inline by renderChat() === */
.desk-only{} /* shown by default; the media query below hides it on phones */
@media (max-width:720px), ((hover: none) and (pointer: coarse) and (max-height: 520px)){.desk-only{display:none!important;}}
/* border-color + background alpha are set inline by applyChatGeom() so the
   transparency slider fades the frame too, not just the fill */
#chatwin{position:fixed;z-index:27;display:none;flex-direction:column;overflow:visible;
  background:var(--glass);border:1px solid var(--cyan);border-radius:11px;
  box-shadow:0 0 30px rgba(0,0,0,.6),inset 0 0 0 1px rgba(53,214,230,.06);}
#chatwin.open{display:flex;}
#chatwin.min{height:auto!important;}
#chatwin.min .cw-tabs,#chatwin.min .cw-feed,#chatwin.min .cw-compose{display:none;}
/* the title bar doubles as the drag handle (Windows-style); locked when pinned */
.cw-head{display:flex;align-items:center;gap:6px;padding:6px 6px 6px 9px;border-bottom:1px solid var(--line-hi);
  cursor:move;flex:0 0 auto;border-radius:11px 11px 0 0;}
#chatwin.pinned .cw-head{cursor:default;}
.cw-title{font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--dim);flex:1;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
/* head controls reveal only while the pointer is over the window */
.cw-btn{width:24px;height:24px;flex:0 0 auto;border:1px solid var(--line);border-radius:5px;background:transparent;
  color:var(--dim);font-size:var(--fs-body);line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;
  opacity:0;transition:opacity .12s;}
#chatwin:hover .cw-btn{opacity:1;}
.cw-btn:hover{border-color:var(--cyan);color:var(--cyan);background:rgba(53,214,230,.12);}
.cw-btn.on{border-color:var(--cyan);color:var(--cyan);background:rgba(53,214,230,.16);}
.cw-tabs{display:flex;gap:3px;padding:6px 6px 0;flex-wrap:wrap;flex:0 0 auto;}
.cw-tab{padding:4px 8px;border:1px solid var(--line);border-bottom:0;border-radius:6px 6px 0 0;background:transparent;
  color:var(--dim);font:var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.cw-tab.on{color:var(--cyan);border-color:var(--cyan-dim);background:rgba(53,214,230,.1);}
.cw-feed{flex:1;min-height:0;overflow:auto;padding:9px 11px;display:flex;flex-direction:column;gap:6px;
  border-top:1px solid var(--line-hi);scrollbar-width:thin;}
#chatwin .dp-line{font-size:inherit;}
.cw-empty{color:var(--dim);font-size:var(--fs-caption);text-align:center;margin:auto;padding:14px;line-height:1.5;}
.cw-compose{display:flex;gap:6px;padding:7px 8px;border-top:1px solid var(--line-hi);flex:0 0 auto;}
.cw-compose input{flex:1;min-width:0;padding:7px 9px;background:rgba(2,10,14,.9);border:1px solid var(--line-hi);
  border-radius:6px;color:var(--ink);font:var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
.cw-compose input:focus{outline:none;border-color:var(--cyan);}
.cw-send{flex:0 0 auto;width:34px;border:1px solid var(--cyan);border-radius:6px;background:rgba(53,214,230,.14);
  color:var(--cyan);cursor:pointer;font-size:var(--fs-body);}
/* settings popover — flies out to the right of the window */
.cw-set{position:absolute;left:calc(100% + 8px);top:0;width:230px;padding:12px;background:var(--glass);
  border:1px solid var(--cyan);border-radius:11px;box-shadow:0 0 26px rgba(0,0,0,.6);font:var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;}
.cw-set,.cw-set *{box-sizing:border-box;}
.cw-set h4{margin:0 0 9px;color:var(--cyan);font-size:var(--fs-caption);}
.cw-srow{display:flex;align-items:center;gap:8px;margin:9px 0;color:var(--ink);}
.cw-srow label{flex:1;min-width:0;color:var(--dim);}
.cw-srow input[type=number]{width:52px;padding:4px 6px;background:rgba(2,10,14,.9);border:1px solid var(--line-hi);
  border-radius:5px;color:var(--ink);font:var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;}
.cw-srow input[type=range]{flex:1;min-width:0;accent-color:var(--cyan);}
.cw-srow input[type=color]{width:34px;height:22px;padding:0;border:1px solid var(--line-hi);border-radius:5px;background:none;}
.cw-srow input[disabled]{opacity:.4;cursor:not-allowed;}
.cw-sub{flex:0 0 auto;font-size:var(--fs-caption);color:var(--amber);white-space:nowrap;}
.cw-opval{flex:0 0 auto;font-size:var(--fs-caption);color:var(--dim);width:30px;text-align:right;}
.cw-shdr{margin:13px 0 4px;font-size:var(--fs-caption);color:var(--dim);
  border-top:1px solid var(--line);padding-top:9px;}
/* === /FLOATING CHAT === */

#banner{display:none;position:fixed;inset:0;margin:auto;height:fit-content;width:fit-content;z-index:40;
  padding:18px 34px;font-size:20px;font-weight:700;text-align:center;
  background:rgba(2,9,13,.94);border:1px solid var(--cyan);color:var(--cyan);
  box-shadow:0 0 40px rgba(53,214,230,.25),inset 0 0 30px rgba(53,214,230,.06);
  clip-path:polygon(0 12px,12px 0,100% 0,100% calc(100% - 12px),calc(100% - 12px) 100%,0 100%);}
#banner .bn-btn{display:inline-block;margin-top:16px;padding:10px 22px;cursor:pointer;border:1px solid var(--cyan);
  border-radius:6px;background:rgba(53,214,230,.14);color:var(--cyan);text-transform:none;
  font:700 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
#banner .bn-btn:hover{background:rgba(53,214,230,.26);box-shadow:0 0 12px rgba(53,214,230,.4);}

/* end screen — the match-over overlay: outcome + stats + rematch. z above the banner. */
#endscreen{display:none;position:fixed;inset:0;z-index:56;align-items:center;justify-content:center;
  padding:20px;background:rgba(1,6,9,.78);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);}
#endscreen.show{display:flex;}
#endscreen .es-box{width:min(440px,94vw);max-height:92vh;overflow:auto;background:var(--glass);
  border:1px solid var(--cyan);border-radius:12px;padding:22px 22px 18px;text-align:center;
  box-shadow:0 0 50px rgba(0,0,0,.6),inset 0 0 0 1px rgba(53,214,230,.06);}
#endscreen .es-head{font-size:30px;font-weight:800;line-height:1.1;}
#endscreen .es-head.win{color:#4fe0b0;text-shadow:0 0 18px rgba(79,224,176,.45);}
#endscreen .es-head.lose{color:#e5484d;text-shadow:0 0 18px rgba(229,72,77,.4);}
#endscreen .es-head.draw{color:var(--amber);text-shadow:0 0 18px rgba(232,178,74,.4);}
#endscreen .es-why{margin-top:7px;font-size:var(--fs-body);color:var(--dim);}
#endscreen .es-grid{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin:18px 0 6px;}
/* С боевым счётом PvE (PVR-6.20) клеток шесть: на широком экране — три колонки, иначе лишняя
   строка уводила кнопки итогов под край окна. На телефоне три не помещаются по ширине — там две,
   но плотнее, и панель итогов, как и раньше, встаёт на экран целиком. */
#endscreen .es-grid.tri{grid-template-columns:repeat(3,1fr);}
@media (max-width:600px){
  #endscreen .es-grid.tri{grid-template-columns:1fr 1fr;gap:6px;margin:12px 0 4px;}
  #endscreen .es-grid.tri .es-cell{padding:6px 10px;gap:1px;}
}
#endscreen .es-cell{border:1px solid var(--line-hi);border-radius:8px;padding:9px 10px;background:rgba(6,18,22,.6);
  display:flex;flex-direction:column;gap:3px;}
#endscreen .es-cell.wide{grid-column:1 / -1;}
#endscreen .es-k{font-size:var(--fs-caption);color:var(--dim);}
#endscreen .es-v{font-size:18px;font-weight:700;color:#eafffb;font-variant-numeric:tabular-nums;}
#endscreen .es-v small{font-size:var(--fs-caption);color:var(--dim);font-weight:400;}
#endscreen .es-xp{margin:8px 0 2px;font-size:var(--fs-body);color:var(--amber);font-weight:700;}
#endscreen .es-xp .lvl{display:block;margin-top:3px;font-size:var(--fs-caption);color:var(--cyan);font-weight:400;}
/* Итог забега Sector Zero по частям (PVR-5.4): забег и задачи — строками, сумма — внизу. */
#endscreen .es-run{text-align:left;margin:12px 0 4px;border:1px solid var(--line-hi);border-radius:8px;padding:8px 10px;background:rgba(6,18,22,.6);}
#endscreen .es-rewards h3{margin:0 0 9px;font-size:var(--fs-body);color:var(--cyan);}
#endscreen .es-run ul{list-style:none;margin:0;padding:0;display:grid;gap:5px;}
#endscreen .es-run li{display:flex;justify-content:space-between;gap:10px;font-size:var(--fs-body);color:var(--dim);}
#endscreen .es-run li b{font-variant-numeric:tabular-nums;color:var(--ink);white-space:nowrap;}
#endscreen .es-run li.task.done span{color:var(--ink);}
#endscreen .es-run li.task.done b{color:#5fd07a;}
/* Реплика союзного офицера под итогом операции главы VI (PVR-8.5, §8.9). */
#endscreen .es-op-say{margin:7px 0 0;font-size:var(--fs-caption);color:#4a8cff;}
#endscreen .es-total{display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;margin-top:8px;padding-top:7px;border-top:1px solid var(--line-hi);font-size:var(--fs-body);color:var(--amber);font-weight:700;}
#endscreen .es-next{margin:7px 0 0;font-size:var(--fs-caption);color:var(--cyan);}
#endscreen .es-loot{margin:6px 0 0;font-size:var(--fs-body);color:#e6d8a8;}
#endscreen .es-blueprint{color:#ffcf6b;font-weight:600;}
#endscreen .es-acts{display:flex;flex-wrap:wrap;gap:9px;margin-top:16px;}
/* Вид кнопок итога — классами .btn-main/.btn-second/.btn-quiet (UIX-11.2); здесь только размер и место. */
#endscreen .es-btn{flex:1 1 45%;min-width:120px;padding:12px;border-radius:8px;font-size:var(--fs-body);}
#endscreen .es-btn.wide{flex-basis:100%;}
/* ×2 за ролик (YAG-3.2) — под наградой забега, во всю ширину, золотом наград: так же горит
   предложение ролика в кошельке хаба (.tw-ad). Золото здесь — цвет награды, а не четвёртый стиль. */
#endscreen .es-btn.ad{display:block;width:100%;margin-top:10px;cursor:pointer;font:700 var(--fs-body) var(--sf-font);
  font-variant-numeric:tabular-nums;border:1px solid #c99a3b;color:#ffcf6b;background:rgba(255,190,80,.08);}
#endscreen .es-btn.ad:hover{border-color:#ffcf6b;background:rgba(255,190,80,.16);}
#endscreen .es-note{margin:8px 0 0;font-size:var(--fs-body);color:var(--cyan);}

@media (max-width:720px), ((hover: none) and (pointer: coarse) and (max-height: 520px)){
  /* phones: same two rows, everything a touch tighter (nick + standing stay visible) */
  .crest{padding:0 8px 0 2px;gap:8px;}
  #crestmark{width:30px;height:30px;font-size:15px;}
  .who b{font-size:var(--fs-body);}
  #tbscore{padding:2px 7px;font-size:var(--fs-caption);}
  #daycard{margin-left:8px;padding:4px 9px;}
  /* the resource capsules own a full-width row — icon and number stay inline */
  .res{padding:0 5px;gap:4px;}
  .res i{font-size:var(--fs-body);}
  .res i svg{width:14px;height:14px;}
  .res b{font-size:var(--fs-body);}
  #devline .dl-donate{font-size:var(--fs-body);height:24px;gap:5px;padding:0 2px 0 5px;}
  #devline .dl-wave{font-size:var(--fs-caption);padding:2px 8px;margin-left:8px;}
  #devline .dl-siege{font-size:var(--fs-caption);padding:2px 8px;margin-left:8px;}
  #devline .dl-siege span{display:none;}
  #devline .dl-missions{font-size:var(--fs-caption);padding:2px 8px;margin-left:8px;}
  #devline .dl-missions span{display:none;}
  #devline .dl-ally{font-size:var(--fs-caption);padding:2px 8px;margin-left:8px;}
  #devline .dl-ally span{display:none;}
  #missionpanel{right:12px;left:12px;width:auto;}

  /* phones: three tabs + ✕ no longer fit beside the window title — the tabs alone
     identify the window, so the «ДИПЛОМАТИЯ» caption yields its room to them */
  #diplo .dp-head b{display:none;}
  #diplo .dp-tab{padding:6px 9px;}
  #side{right:0;left:0;bottom:0;top:auto;width:auto;max-height:50vh;z-index:28;clip-path:none;
    border-left:0;border-right:0;border-top:1px solid var(--cyan);
    padding-bottom:env(safe-area-inset-bottom,0px);}
  /* bottom-sheet affordance: the little grab-bar phones use to say "this is a sheet" */
  #side::before{content:'';position:absolute;top:6px;left:50%;transform:translateX(-50%);
    width:42px;height:4px;border-radius:2px;background:rgba(53,214,230,.35);pointer-events:none;}
  /* the bottom-sheet (z-index 28) opens OVER the corner rail: the hamburger stays put at
     the bottom-left and the panel covers it, instead of the rail jumping up into the
     command bar and overlapping it. Hidden while a panel is open (reopen by closing it). */
  body.sheet-open #rail{opacity:0;pointer-events:none;}
  /* CHAIN-UX режим «Приказ»: заказ владельца — «на мобиле убирается нижний хаб».
     Лист прячет формула renderPanel (chainMode → !open); рейл/скорость/цели —
     этими правилами, той же тройкой, что прячет их открытый лист. Полоска плана
     живёт в #cmdbar и остаётся единственным низом экрана. */
  /* HUD-DOCK: тот же низ уезжает во ВСЕХ прицельных режимах, а не только в «Приказе» —
     взведённый «Курс» ждёт тап по карте ровно там, где стоял хаб. Два имени класса
     живут рядом осознанно: chain-mode — режим соседнего кирпича (CHAIN-UX), aim-mode
     ставит renderPanel по общему признаку «карта сейчас рабочая поверхность»
     (курс/слияние/набор группы/цепочка), и в режиме «Приказ» стоят оба. */
  body.chain-mode #rail,body.aim-mode #rail{opacity:0;pointer-events:none;}
  body.chain-mode #speedbar,body.aim-mode #speedbar{display:none;}
  body.chain-mode #goals,body.aim-mode #goals{display:none;}
  /* phones have no hover and no room — drop the dossier pane, content fills width */
  .pdesc{display:none;}
  .pscroll{padding:13px 14px;}
  /* phones: no horizontal columns — a single readable top-to-bottom stack */
  .pcols{column-width:auto;column-count:1;column-rule:none;}
  .pcols .block{margin-bottom:0;}
  /* phones are wide enough for one line — keep asset rows un-wrapped as before */
  .asset-row{flex-wrap:nowrap;}
  .asset-row b{flex:0 1 auto;min-width:120px;}
  .asset-row .b{margin-left:0;}

  /* speed control sits at the bottom-right; it hides under the sheet, and a
     selection opens the sheet, so it never collides with the command bar */
  #speedbar{right:10px;bottom:12px;top:auto;padding:4px 6px;}
  body.sheet-open #speedbar{display:none;}
  /* the first-session goals checklist sits bottom-right too (below the sheet's own
     50vh) — hide it the same way while the sheet is open, or its box floats on top
     of the world/fleet panel the player is actually using. */
  body.sheet-open #goals{display:none;}

  #banner{font-size:16px;padding:14px 20px;}
  /* finger-first targets: everything tappable grows to the 44px rule (hud-inmatch.md) */
  button.b{padding:9px 12px;font-size:var(--fs-body);min-height:44px;}
  #railtools button{width:46px;height:46px;}
  #railtoggle{width:50px;height:50px;font-size:22px;}
  .spd button{min-width:42px;height:44px;font-size:var(--fs-body);}
  .spd .spdmini{min-width:38px;}
  /* УЗКИЙ экран: ряд из семи кнопок и двух разделителей шире 360 CSS-px, и последний
     чип (×100) вытеснялся за край — игрок видел набор, обрывающийся на ×50, и решал,
     что скорость убрали. Ряд переносится на две строки и жмётся к правому краю: все
     множители остаются НА экране, а не «почти помещаются». */
  #speedbar{flex-wrap:wrap;justify-content:flex-end;max-width:calc(100vw - 20px);row-gap:4px;}
  .spd .spdmini{min-width:34px;}
  .pclose{width:38px;height:38px;font-size:var(--fs-body);border-radius:8px;}
  .ptab{min-height:42px;}
  /* market listing form: label+input pairs lock together on a grid, the segment
     switch and the submit span the full width — no orphaned inputs on wrap */
  .mk-form{display:grid;grid-template-columns:auto 1fr auto 1fr;align-items:center;}
  .mk-form .mk-seg{grid-column:1 / -1;justify-self:start;}
  .mk-form .mk-go{grid-column:1 / -1;justify-self:stretch;min-height:44px;}
  /* toasts (goal line etc.) wrap to two lines instead of clipping with an ellipsis
     that hides the rest and offers no way to read it */
  #toasts .toast{white-space:normal;text-overflow:clip;line-height:1.45;}
  /* rail: icons get tiny labels — seven unlabeled glyphs read as a puzzle */
  #railtools button{width:64px;height:54px;display:flex;flex-direction:column;
    align-items:center;justify-content:center;gap:3px;}
  #railtools .rlbl{display:block;}
  /* window close-✕ buttons reach the 44px thumb rule */
  .dp-close,.mk-close,.lw-head button{min-width:44px;min-height:44px;}
  /* row action buttons (ping panel) get thumb-sized too */
  .pp-row button{width:40px;height:40px;}
  /* notched phones: controls step inside the safe area instead of under the notch */
  #top{padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right);
    padding-top:env(safe-area-inset-top,0px);height:calc(var(--tbh) + env(safe-area-inset-top,0px));}
  #devline{top:calc(var(--tbh) + env(safe-area-inset-top,0px));}
  #fps{top:calc(var(--tbh) + 36px + env(safe-area-inset-top,0px));}
  #rail{padding-bottom:env(safe-area-inset-bottom);}
  #speedbar{bottom:calc(12px + env(safe-area-inset-bottom));}
  #cmdbar{bottom:calc(10px + env(safe-area-inset-bottom));gap:5px;
    left:8px;right:8px;transform:none;justify-content:center;flex-wrap:wrap;row-gap:5px;}
  #cmdbar button .cl{font-size:var(--fs-caption);}
  #cmdbar .cmdlabel{display:none;}
  #cmdbar button{min-width:50px;height:46px;border-radius:10px;}
  #cmdbar button .ci{font-size:18px;}
  /* телефон: лист выше (max-height:50vh) и уже несёт safe-area в своей высоте, поэтому
     замер --sheeth годится как есть; 50vh — тот же фолбэк до первого замера */
  body.sheet-open #cmdbar{bottom:calc(var(--sheeth,50vh) + 8px);}
}

/* Row 1 runs out of room before the rest of the phone layout does: back chevron, crest,
   nick + standing, ✦ chip and day card ask for ~480px, so under that the nick starts
   losing letters and the standing gets squeezed out entirely. The one line here that
   carries no information is «до след. дня» — the day number sits right above the
   countdown and says what it counts to (docs/hud-inmatch.md §2 draws the phone bar as
   «День 1 · 23:28»). Dropping it hands ~67px back to the crest, which is what makes the
   nick and the standing readable again on a 360px phone. */
@media (max-width:480px){
  #tbetacap{display:none;}
}
/* connect overlay — entry screen (sign in, then join a live session) */
/* Identity is its OWN page, not an overlay: an OPAQUE full-screen backdrop so the live
   map/skirmish never shows through behind the welcome / registration / browser cards. */
/* align-items:flex-start + margin:auto on .cwrap (NOT align-items:center): a centered
   flex item that outgrows its container is clipped at the TOP with no way to scroll to
   it, and the welcome card is taller than a laptop viewport once the browser's own
   chrome (tab strip + bookmarks bar) eats the height. Auto margins center it while it
   fits and collapse to a scrollable overflow when it does not. */
#connect{position:fixed;inset:0;z-index:50;display:flex;align-items:flex-start;justify-content:center;
  overflow-y:auto;-webkit-overflow-scrolling:touch;
  padding:20px;background:radial-gradient(125% 105% at 50% 38%,#04141c 0%,#02080e 58%,#01040a 100%);}
#connect .cbox{width:min(520px,94vw);background:var(--glass);border:1px solid var(--line-hi);
  border-radius:12px;padding:22px 20px;box-shadow:0 0 40px rgba(0,0,0,.6),inset 0 0 0 1px rgba(53,214,230,.06);}
#connect .ctitle{display:flex;align-items:center;gap:10px;font-size:18px;color:var(--cyan);}
#connect .ctitle .dia{width:12px;height:12px;transform:rotate(45deg);background:var(--cyan);box-shadow:0 0 10px var(--cyan);}
#connect .csub{margin:8px 0 18px;color:var(--dim);font-size:var(--fs-body);line-height:1.5;}
#connect .cfield{display:block;margin:0 0 12px;color:var(--dim);font-size:var(--fs-caption);}
#setup .inp,#match-create .inp,#setup-bot-count{display:block;width:100%;margin:6px 0 10px;padding:10px 12px;
  color:var(--ink);background:#0a1b23;border:1px solid var(--line-hi);border-radius:6px;font:inherit;min-height:44px;}
#setup .inp:focus-visible,#match-create .inp:focus-visible,#setup-bot-count:focus-visible{outline:2px solid var(--cyan);outline-offset:2px;}
#setup-bot-count{max-width:140px;}
/* «Создать сетевую игру» — вторичная кнопка (.btn-second): здесь только размер и место. */
#setup-network-create{display:block;width:100%;min-height:44px;padding:0 16px;border-radius:12px;font-size:16px;}
#connect .cfield input,#connect .cfield select{display:block;width:100%;margin-top:5px;padding:11px 12px;
  background:rgba(2,10,14,.9);border:1px solid var(--line-hi);border-radius:7px;color:var(--ink);
  font:var(--fs-body)/1.4 var(--sf-font);font-variant-numeric:tabular-nums;}
#connect .cfield input:focus,#connect .cfield select:focus{outline:none;border-color:var(--cyan);box-shadow:0 0 0 2px rgba(53,214,230,.2);}
#connect .crow{display:flex;gap:10px;margin-top:18px;}
/* Вид кнопок входа и обозревателя партий — классами .btn-main/.btn-second/.btn-quiet (UIX-11.2);
   правила .cnew, .cbtn, .mbtn, .cback и .clink задают только размер и место. */
#connect .cbtn{flex:1;padding:13px 10px;border-radius:8px;font-size:var(--fs-body);min-height:46px;}
/* Credential fields must sit inside a form element, or the browser refuses to
   pair login+password for its password manager (Chrome warns «Password field is
   not contained in a form»). display:contents makes the wrapper layout-invisible,
   so the existing flex/label rules below keep applying unchanged.
   (No backticks in this comment — the whole stylesheet is a JS template literal.) */
#connect .authform{display:contents;}
#connect .cwlogin{display:flex;gap:8px;margin-top:10px;}
#connect .cwlogin input{flex:1;min-width:0;padding:11px 12px;background:rgba(2,10,14,.9);border:1px solid var(--line-hi);
  border-radius:7px;color:var(--ink);font:var(--fs-body)/1.4 var(--sf-font);font-variant-numeric:tabular-nums;}
#connect .cwlogin input:focus{outline:none;border-color:var(--cyan);box-shadow:0 0 0 2px rgba(53,214,230,.2);}
#connect .cwlogin .cbtn{flex:0 0 auto;min-width:92px;}
#connect .cstat{margin-top:14px;min-height:16px;font-size:var(--fs-body);color:var(--amber);text-align:center;}
/* The status line reserves its row so an appearing message doesn't shove the card's
   buttons down. On a freshly opened welcome card there IS no message, and the reserved
   row read as a dead strip under the last button — collapse it while it is empty. */
#connect .cstat:empty{margin-top:0;min-height:0;}
#connect .clink{display:block;width:100%;margin-top:14px;padding:4px;font-size:var(--fs-body);text-align:center;}
#connect .mtabs{display:flex;gap:6px;margin-top:16px;}
#connect .mtab{flex:1;padding:8px 6px;border-radius:7px;border:1px solid var(--line-hi);background:transparent;
  color:var(--dim);font-family:var(--sf-font);font-size:var(--fs-caption);cursor:pointer;}
#connect .mtab.active{color:var(--sf-hi);background:var(--sf-sel);border-color:var(--sf-accent);box-shadow:inset 0 -2px 0 var(--sf-accent);}
/* Панель фильтров над списком (BRW-3) — только на вкладке «Доступные». */
#connect .mfilter{margin-top:10px;padding:8px 10px;border:1px solid var(--line-hi);border-radius:8px;
  display:flex;flex-direction:column;gap:7px;}
#connect .mfrow{display:flex;align-items:center;gap:8px;}
#connect .mflabel{flex:none;width:64px;color:var(--dim);font-size:var(--fs-caption);}
#connect .mfseg{display:flex;gap:4px;}
#connect .mfbtn{padding:5px 10px;border-radius:6px;border:1px solid var(--line-hi);background:transparent;
  color:var(--dim);font-family:var(--sf-font);font-size:var(--fs-caption);cursor:pointer;}
#connect .mfbtn.active{color:var(--sf-hi);background:var(--sf-sel);border-color:var(--sf-accent);box-shadow:inset 0 -2px 0 var(--sf-accent);}
#connect .mfdrop{position:relative;flex:1;min-width:0;}
#connect .mfwide{width:100%;text-align:left;}
#connect .mfmenu{position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:5;max-height:38vh;overflow-y:auto;
  padding:6px;border:1px solid var(--line-hi);border-radius:7px;background:rgba(3,12,16,.97);}
#connect .mfmenu label{display:flex;align-items:center;gap:7px;padding:5px 6px;border-radius:5px;
  color:var(--txt,#dfeef2);font-size:var(--fs-body);text-transform:capitalize;cursor:pointer;}
#connect .mfmenu label:hover{background:rgba(53,214,230,.08);}
#connect .mfrange{flex:1;min-width:0;accent-color:var(--cyan,#35d6e6);}
#connect .mfval{flex:none;min-width:52px;text-align:right;color:var(--cyan-dim,#6cc);font-size:var(--fs-caption);}
#connect .mlist{margin-top:10px;max-height:46vh;overflow-y:auto;display:flex;flex-direction:column;gap:8px;}
#connect .mempty{padding:18px 8px 8px;text-align:center;color:var(--dim);font-size:var(--fs-body);}
#connect .msolo{padding:6px 8px 16px;text-align:center;}
#connect .msolo .mbtn{font-size:var(--fs-body);padding:10px 18px;}
#connect .msolo-sub{margin-top:6px;color:var(--dim);font-size:var(--fs-caption);}
#connect .mrow{display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--line-hi);
  border-radius:8px;background:rgba(255,255,255,.02);}
#connect .minfo{flex:1;min-width:0;}
#connect .mname{font-size:var(--fs-body);color:var(--txt,#dfeef2);text-transform:capitalize;}
#connect .mname .mid{font-size:var(--fs-caption);color:var(--dim);text-transform:none;margin-left:6px;}
#connect .mmeta{margin-top:3px;font-size:var(--fs-caption);color:var(--dim);}
#connect .mmeta .mmode{font-size:var(--fs-caption);padding:1px 5px;border-radius:3px;border:1px solid currentColor;}
#connect .mmeta .mmode.pve{color:var(--amber,#e0a942);}
#connect .mmeta .mmode.pvp{color:var(--cyan-dim,#6cc);}
#connect .mmeta .mwin{color:var(--cyan-dim,#6cc);}
#connect .mmeta .mwin.soon{color:var(--amber,#e0a942);}
#connect .mmeta .mwin.shut{color:var(--dim);text-decoration:line-through;}
#connect .mbtns{display:flex;gap:6px;flex:none;}
#connect .mbtn{padding:8px 11px;border-radius:7px;font-size:var(--fs-caption);white-space:nowrap;}
/* welcome stage — first-launch identity screen (new commander / sign-in) */
/* The chip above the card and the legal footer below it are absolutely positioned, so
   they carry no height of their own — the padding here RESERVES their strip inside the
   wrap. Without it they hang outside the scroll area and get cut off (the chip slid
   under the browser's bookmarks bar). Same pixels as the old top:-46px / bottom:-50px. */
#connect .cwrap{position:relative;width:min(520px,94vw);margin:auto;padding:46px 0 50px;}
#connect .clang{position:absolute;top:0;right:0;display:flex;align-items:center;gap:7px;
  padding:7px 13px;background:rgba(3,12,16,.72);border:1px solid var(--line-hi);border-radius:7px;
  color:var(--dim);font:var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
#connect .clang:hover{border-color:var(--cyan-dim);color:var(--ink);}
#connect .clang .lm-car{font-size:var(--fs-caption);opacity:.7;}
/* Список языков (localeMenu.ts): висит над всем, под кнопкой, что его открыла. */
.locmenu{position:fixed;z-index:200;display:flex;flex-direction:column;padding:5px;border-radius:9px;
  background:rgba(4,14,20,.97);border:1px solid var(--line-hi,#2c5866);box-shadow:0 10px 28px rgba(0,0,0,.55),0 0 0 1px rgba(53,214,230,.06);}
.locmenu .lm-item{display:flex;align-items:center;gap:9px;min-height:40px;padding:8px 14px 8px 10px;border:0;border-radius:6px;
  background:transparent;color:#cfe7ec;font:600 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;text-align:left;cursor:pointer;}
.locmenu .lm-item:hover,.locmenu .lm-item:focus-visible{background:rgba(53,214,230,.12);color:#fff;outline:none;}
.locmenu .lm-item.on{color:var(--cyan,#35d6e6);}
.locmenu .lm-tick{width:12px;text-align:center;}
.lm-globe{font-size:var(--fs-body);letter-spacing:0;}
#connect .ccrest{display:flex;flex-direction:column;align-items:center;gap:9px;margin:4px 0 24px;}
#connect .ccrest .ring{position:relative;width:62px;height:62px;display:grid;place-items:center;}
#connect .ccrest .ring .dia{width:32px;height:32px;transform:rotate(45deg);border:2px solid var(--cyan);
  background:rgba(53,214,230,.12);box-shadow:0 0 22px rgba(53,214,230,.5),inset 0 0 12px rgba(53,214,230,.3);}
#connect .ccrest .ring::before{content:"";position:absolute;inset:-8px;border:1px solid var(--line-hi);
  border-radius:50%;opacity:.55;}
#connect .ccrest .wm{font-size:clamp(20px,6.5vw,26px);letter-spacing:clamp(3px,2vw,8px);color:var(--cyan);
  font-weight:700;text-shadow:0 0 18px rgba(53,214,230,.45);text-align:center;white-space:nowrap;}
#connect .ccrest .wtag{font-size:var(--fs-caption);letter-spacing:clamp(2px,1.4vw,5px);color:var(--dim);text-transform:uppercase;}
#connect .cnew{width:100%;padding:16px;border-radius:10px;font-size:15px;min-height:54px;}
#connect .cdiv{display:flex;align-items:center;gap:10px;margin:18px 0 14px;color:var(--dim);
  font-size:var(--fs-caption);}
#connect .cdiv::before,#connect .cdiv::after{content:"";flex:1;height:1px;background:var(--line-hi);}
#connect .csocial{display:flex;gap:12px;justify-content:center;}
#connect .csoc{width:52px;height:52px;border-radius:50%;border:1px solid var(--line-hi);background:rgba(3,12,16,.72);
  display:grid;place-items:center;cursor:pointer;color:var(--ink);font:700 17px system-ui,sans-serif;}
#connect .csoc:hover{border-color:var(--cyan);box-shadow:0 0 12px rgba(53,214,230,.3);color:var(--cyan);}
#connect .cstack{display:flex;flex-direction:column;gap:10px;margin-top:18px;}
#connect .cback{align-self:flex-start;padding:0;margin-bottom:8px;font-size:var(--fs-body);}
#connect .cfoot{position:absolute;left:0;right:0;bottom:0;display:flex;flex-wrap:wrap;
  justify-content:center;gap:6px 16px;padding:0 8px;}
#connect .cfoot a{color:var(--dim);font-size:var(--fs-caption);text-decoration:none;cursor:pointer;opacity:.85;}
#connect .cfoot a:hover{color:var(--cyan);opacity:1;}
#setup{position:fixed;inset:0;z-index:58;display:none;align-items:center;justify-content:center;
  background:rgba(2,8,11,.72);}
/* Настройка схватки и выбор места — в палитре хаба (UIX-15.1, заказ владельца 2026-10-01): окно,
   карточки и главная кнопка из токенов --sf-*; текст пропорциональным шрифтом, числа ровными
   столбцами, подписи разделов без КАПС с разрядкой. */
:is(#setup,#seatpick) .sbox{font-family:var(--sf-font);font-variant-numeric:tabular-nums;color:var(--sf-text);}
:is(#setup,#seatpick) :is(button,select,input):focus-visible{outline:2px solid var(--sf-accent);outline-offset:2px;}
/* Окно — колонкой: шапка и ряд кнопок стоят на месте, листается середина (UIX-16.1).
   На телефоне это весь экран, а не окно поверх него: рамка, скругления и поля вокруг
   отнимали ширину у карты и карточек (заказ владельца 2026-10-14). Кнопки — у нижнего
   края, отступы учитывают вырез и полосу жестов. Окном с рамкой экран становится на ПК. */
#setup .sbox{display:flex;flex-direction:column;width:100%;height:100%;overflow:hidden;background:var(--sf-panel);
  padding:calc(14px + env(safe-area-inset-top)) calc(16px + env(safe-area-inset-right))
    calc(12px + env(safe-area-inset-bottom)) calc(16px + env(safe-area-inset-left));}
:is(#setup,#seatpick) .stitle{display:flex;align-items:center;gap:12px;font-size:20px;font-weight:700;line-height:1.3;color:var(--sf-hi);}
:is(#setup,#seatpick) .stitle .dia{width:10px;height:10px;transform:rotate(45deg);background:var(--sf-accent);
  box-shadow:0 0 10px var(--sf-accent);border:none;}
/* Сетевой режим прячет решения сервера (.solo-only), одиночный — шапку партии (.net-only). */
#setup.net .solo-only,#setup:not(.net) .net-only{display:none;}
/* Шапка сетевой партии: карта, номер партии и свободные места — как строка обозревателя. */
#setup .ssub{display:flex;flex-wrap:wrap;gap:2px 12px;margin:6px 0 0;font-size:14px;line-height:1.45;color:var(--sf-dim);}
#setup .ssub b{font-weight:600;color:var(--sf-text);}
#setup .ssub .mid{max-width:18ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
/* Телефон: одна лента. Колонки ПК растворяются (display:contents), и порядок задают разделы:
   карта и старт, потом дом, совет и соперники, темп в конце. */
#setup .spane{flex:1 1 auto;min-height:0;overflow:hidden auto;display:flex;flex-direction:column;gap:12px;margin-top:14px;}
#setup .scol{display:contents;}
#setup .smaps{order:1;}
#setup .sinfo{order:2;}
#setup .smap{order:3;}
#setup .slegend{order:4;}
#setup .shint{order:5;}
#setup .sfactions{order:6;}
#setup .scouncilrow{order:7;}
#setup .sslots{order:8;}
#setup .sspeedsec{order:9;}
#setup .snetnew{order:10;}
#setup .sbx-check{order:11;}
/* Выбор карты — сегментами: карт две, и выбор виден целиком (.btn-second, .on — выбранная). */
/* Карты — сеткой: четыре кнопки в ряд не вмещали «2 на 2 · Разорванный предел», длинное
   слово вылезало на соседку и раздувало ленту вбок. Две в ряд читаются и на телефоне, и в колонке ПК. */
#setup .smaps{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;}
#setup .smapchip{min-width:0;min-height:44px;padding:6px 12px;border-radius:12px;font-size:14px;line-height:1.3;
  overflow-wrap:anywhere;}
/* Карта — главное на экране: на ней выбирают старт и видят, где уже сидят. */
#setup .smap{width:100%;height:220px;display:block;flex:none;border:1px solid var(--sf-edge);border-radius:12px;
  background:radial-gradient(circle at 50% 40%,color-mix(in srgb,var(--sf-accent) 8%,transparent),transparent 70%),var(--sf-inset);}
#setup .smap .cand{cursor:pointer;outline:none;}
#setup .smap .cand.taken{cursor:not-allowed;}
/* Свободный мир светится акцентом; твой — твоим цветом карты; занятый — цветом соперника.
   Цвет приходит переменной --c (настройка «свой цвет» и палитра соперников). */
#setup .smap .cand .ring{fill:color-mix(in srgb,var(--sf-accent) 18%,transparent);stroke:var(--sf-accent);}
#setup .smap .cand .halo{fill:color-mix(in srgb,var(--sf-accent) 12%,transparent);stroke:none;}
#setup .smap .cand.you .halo{fill:color-mix(in srgb,var(--c) 24%,transparent);}
#setup .smap .cand.you .core{fill:var(--c);stroke:var(--sf-hi);}
#setup .smap .cand.taken .core{fill:color-mix(in srgb,var(--c) 55%,transparent);stroke:var(--c);}
#setup .smap .cand.free:hover .ring{stroke:var(--sf-hi);}
#setup .smap .cand:focus-visible :is(.ring,.core){stroke:var(--sf-hi);}
/* Свечение дышит прозрачностью, а не размером: рамка кружка стоит на месте, и палец
   (и робот смоука) попадает в неподвижную цель. */
@media (prefers-reduced-motion:no-preference){
  #setup .smap .cand.free .halo{animation:setuphalo 1.8s ease-in-out infinite;}}
@keyframes setuphalo{0%,100%{opacity:.35;}50%{opacity:1;}}
/* Легенда карты: что значат цвета кружков. */
#setup .slegend{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:var(--fs-caption);line-height:1.4;color:var(--sf-dim);}
#setup .slegend span{display:inline-flex;align-items:center;gap:6px;}
#setup .slegend i{width:10px;height:10px;flex:none;border-radius:50%;}
#setup .slegend .lg-you{background:var(--c);}
#setup .slegend .lg-free{border:2px solid var(--sf-accent);box-shadow:0 0 6px var(--sf-accent);}
#setup .slegend .lg-taken{border:1px solid var(--c);background:color-mix(in srgb,var(--c) 55%,transparent);}
#setup .smaphint{margin:0;font-size:14px;line-height:1.45;color:var(--sf-dim);}
#setup .shint{color:var(--sf-text);}
/* Подписи разделов: «Фракция…», «Скорость времени». */
#setup :is(.fph,.sspeedlabel){display:block;margin:0 0 8px;font-size:14px;font-weight:600;line-height:1.3;color:var(--sf-head);}
#setup :is(.inp,#setup-bot-count){min-height:48px;margin:0;padding:0 14px;border:1px solid var(--sf-edge);border-radius:12px;
  background:var(--sf-inset);color:var(--sf-text);font-size:16px;}
#setup .sslots{display:flex;flex-direction:column;gap:6px;}
/* Фронтир: вместо строк мест — число ботов. */
#setup #setupslots > label{display:block;font-size:14px;font-weight:600;line-height:1.3;color:var(--sf-head);}
#setup #setupslots > label > input{margin-top:8px;}
/* H3 faction picker: four houses, each a pure passive bonus (economy or units).
   Две колонки — только где карточке хватает 200 px: в узкой колонке (телефон, планшет стоя)
   «владычество» шире половины, и карточка вылезала за край. */
#setup .fpick{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;}
#setup .fchip{position:relative;display:flex;flex-direction:column;gap:4px;min-height:60px;padding:10px 12px;
  border:1px solid var(--sf-edge);border-radius:12px;background:var(--sf-card);text-align:left;cursor:pointer;font:inherit;
  overflow-wrap:anywhere;}
#setup .fchip b{padding-right:22px;font-size:14px;font-weight:600;line-height:1.3;color:var(--sf-text);}
#setup .fchip span{font-size:14px;line-height:1.35;color:var(--grn);}
#setup .fchip:hover{border-color:var(--sf-edge-hi);}
#setup .fchip.on{border-color:var(--sf-accent);background:var(--sf-sel);}
#setup .fchip.on b{color:var(--sf-hi);}
/* Выбранный дом — ещё и галочкой: на ПК одна рамка не отличает выбор от наведения. */
#setup .fchip.on::after{content:'✓';position:absolute;top:8px;right:8px;display:grid;place-items:center;width:18px;height:18px;
  border-radius:50%;background:var(--sf-accent);color:var(--void);font-size:var(--fs-body);font-weight:800;}
/* Совет учёных строкой: подпись над именами, «изменить» справа. */
#setup .scouncil{display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"h go" "n go";gap:2px 12px;
  width:100%;min-height:60px;margin:0;padding:10px 14px;border:1px solid var(--sf-edge);border-radius:12px;
  background:var(--sf-card);cursor:pointer;font:inherit;text-align:left;}
#setup .scouncil:hover{border-color:var(--sf-edge-hi);}
#setup .scouncil .sc-h{grid-area:h;font-size:14px;color:var(--sf-dim);}
#setup .scouncil .sc-n{grid-area:n;font-size:16px;font-weight:600;color:var(--sf-text);}
#setup .scouncil .sc-go{grid-area:go;align-self:center;font-size:14px;font-weight:600;color:var(--sf-accent);}
/* Неполный совет должен ЧИТАТЬСЯ как незаконченный: Back закрывает окно мимо запертого
   подтверждения, и без этой пометки потеря выбора выглядит как норма. */
#setup .scouncil.partial{border-color:var(--amber);}
#setup .scouncil.partial .sc-n{color:var(--amber);}
/* Над местами — «Соперники: N» и одна строка правила; подробности — под «?» (UIX-8.2). */
#setup .srivals{display:flex;align-items:flex-start;gap:12px;margin:0 0 10px;}
#setup .srivals > div{flex:1;min-width:0;}
#setup .srivals b{display:block;font-size:14px;font-weight:600;line-height:1.3;color:var(--sf-head);}
#setup .srivals span{display:block;margin-top:4px;font-size:14px;line-height:1.45;color:var(--sf-dim);}
#setup .srivals button{flex:none;width:44px;height:44px;border:1px solid var(--sf-edge);border-radius:12px;background:var(--sf-card);
  color:var(--sf-text);font:inherit;font-size:16px;font-weight:700;cursor:pointer;}
#setup .srivals button[aria-expanded="true"]{border-color:var(--sf-accent);background:var(--sf-sel);color:var(--sf-hi);}
#setup .shelp{margin:0 0 10px;padding:10px 14px;border-radius:12px;background:var(--sf-inset);font-size:14px;line-height:1.5;
  color:var(--sf-dim);}
#setup .srow{display:flex;align-items:center;gap:12px;min-height:52px;padding:6px 6px 6px 14px;border:1px solid var(--sf-edge);
  border-radius:12px;background:var(--sf-card);font-size:16px;color:var(--sf-text);}
#setup .srow .dot{width:12px;height:12px;border-radius:50%;flex:none;box-shadow:0 0 0 2px rgba(0,0,0,.45),0 0 8px currentColor;}
#setup .srow .nm{flex:1;}
#setup .srow .you{margin-right:6px;padding:4px 12px;border:1px solid color-mix(in srgb,var(--sf-accent) 50%,transparent);
  border-radius:999px;background:var(--sf-sel);color:var(--sf-hi);font-size:14px;font-weight:600;}
/* Пустое место — пунктиром, а не полупрозрачностью: имя и кнопка остаются читаемыми. */
#setup .srow.off{border-style:dashed;background:var(--sf-card-off);color:var(--sf-dim);}
#setup .srow.off .dot{opacity:.5;box-shadow:none;}
#setup .srow .stog{min-width:104px;min-height:40px;padding:0 12px;border:1px solid var(--sf-edge);border-radius:10px;
  background:transparent;color:var(--sf-dim);font:inherit;font-size:14px;font-weight:600;cursor:pointer;}
#setup .srow .stog:hover{border-color:var(--sf-edge-hi);}
#setup .srow .stog.ai{border-color:var(--sf-accent);color:var(--sf-hi);background:var(--sf-sel);}
#setup .srow .stog.strong{border-color:var(--amber);color:var(--amber);background:color-mix(in srgb,var(--amber) 14%,transparent);}
#setup .tmrow{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:8px;}
#setup .tmtog{flex:1;min-height:44px;padding:0 14px;border-radius:12px;border:1px solid var(--sf-edge);background:var(--sf-card);
  color:var(--sf-text);font:inherit;font-size:14px;font-weight:600;cursor:pointer;text-align:left;}
#setup .tmtog.on{border-color:var(--amber);color:var(--amber);background:color-mix(in srgb,var(--amber) 12%,transparent);}
/* Сложность забега (PVR-2.1) — спутник кнопки запуска, а не вторая кнопка запуска:
   тише по контрасту, тот же размер, чтобы на телефоне пара читалась как одна строка. */
#setup .pve-diff{flex:0 0 auto;padding:9px 12px;border-radius:8px;border:1px solid rgba(53,214,230,.35);background:transparent;color:var(--dim);}
/* Третья кнопка в строке не влезает в узкий экран: строка переносится (flex-wrap выше),
   а подпись сложности не ломается посередине. */
#setup .pve-diff{white-space:nowrap;}
#setup .tmhint{font-size:14px;color:var(--sf-dim);}
#setup .srow .tmchip{width:36px;height:36px;flex:none;border-radius:9px;border:1px solid var(--sf-edge);
  background:transparent;font:800 14px var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;color:var(--sf-dim);}
#setup .srow .tmchip.sA{border-color:#4fe0b0;color:#4fe0b0;background:rgba(79,224,176,.14);}
#setup .srow .tmchip.sB{border-color:#e5884a;color:#e5884a;background:rgba(229,136,74,.14);}
#setup .srow .tmchip.lock{cursor:default;opacity:.85;}
#setup .sspeedhint{margin:0;font-size:14px;line-height:1.45;color:var(--sf-dim);}
/* Скорость — одним переключателем: дорожка, на ней подсвечен выбранный множитель. */
#setup .sspeed{display:flex;gap:4px;margin:8px 0 0;padding:4px;border:1px solid var(--sf-edge);border-radius:12px;
  background:var(--sf-inset);}
#setup .sspeed .spdchip{flex:1;min-height:40px;padding:0 4px;border:0;border-radius:9px;background:transparent;
  color:var(--sf-dim);font:inherit;font-size:16px;font-weight:600;cursor:pointer;}
#setup .sspeed .spdchip:hover{color:var(--sf-text);background:color-mix(in srgb,var(--sf-accent) 6%,transparent);}
#setup .sspeed .spdchip.on{color:var(--sf-hi);background:var(--sf-sel);box-shadow:inset 0 0 0 1px var(--sf-accent);}
@media (prefers-reduced-motion:no-preference){
  #setup :is(.fchip,.scouncil,.srow .stog,.sspeed .spdchip){transition:background-color .15s,border-color .15s,color .15s;}}
/* Низ окна — одна главная кнопка (.btn-main: «Начать», «Занять место») и тихое «Назад»
   (.btn-quiet) слева: по весу они больше не равны. Вид даёт класс, здесь размер и место. */
:is(#setup,#seatpick) .sfoot{display:flex;align-items:center;gap:10px;flex:none;margin-top:14px;}
:is(#setup,#seatpick) .sgo{flex:1 1 auto;min-height:52px;padding:0 20px;border-radius:12px;font-size:16px;}
:is(#setup,#seatpick) .scancel{flex:none;min-height:48px;padding:0 14px;border-radius:12px;font-size:16px;}
/* REL-7: seat/faction picker for multiplayer — reuses #setup styles */
#seatpick{position:fixed;inset:0;z-index:58;display:none;align-items:center;justify-content:center;
  background:rgba(2,8,12,.86);backdrop-filter:blur(6px);}
#seatpick .sbox{width:min(440px,95vw);max-height:92vh;overflow:auto;background:var(--sf-panel);
  border:1px solid var(--sf-panel-edge);border-radius:18px;padding:22px;box-shadow:var(--sf-shadow);}
#seatpick .sstatus{margin:14px 0 0;font-size:14px;line-height:1.5;}
#seatpick-list{display:flex;flex-direction:column;gap:8px;}
.seat-row{display:flex;align-items:center;gap:12px;padding:10px 14px;border:1px solid var(--line-hi);
  border-radius:8px;background:rgba(2,9,13,.5);cursor:pointer;transition:border-color .15s,background .15s;}
.seat-row:hover:not(.taken){border-color:var(--cyan);background:rgba(53,214,230,.06);}
.seat-row.selected{border-color:var(--cyan);background:rgba(53,214,230,.12);}
.seat-row.taken{opacity:.35;cursor:not-allowed;}
.seat-dot{width:14px;height:14px;border-radius:50%;flex:0 0 auto;border:2px solid rgba(255,255,255,.2);}
.seat-info{flex:1 1 auto;}
.seat-name{font:700 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;color:#eafffb;}
.seat-faction{font:var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--dim);}
.seat-status{font:var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--red);}
.seat-status.free{color:var(--grn);}
/* setup tabs (Старт / Дивизии) + division designer */
#setup .stabs{display:flex;gap:6px;margin:12px 0 14px;}
#setup .stabs button{flex:1;padding:9px;border:1px solid var(--line-hi);border-radius:8px;background:transparent;
  color:var(--dim);font:600 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
#setup .stabs button.on{border-color:var(--cyan);color:var(--cyan);background:rgba(53,214,230,.12);}
#setup .tpl-tabs{display:flex;gap:6px;margin-bottom:12px;}
#setup .tpl-tabs button{flex:1;padding:8px 6px;border:1px solid var(--line-hi);border-radius:7px;background:transparent;
  color:var(--ink);font:var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
#setup .tpl-tabs button.on{border-color:var(--cyan);color:var(--cyan);background:rgba(53,214,230,.12);}
#setup .tpl-slots{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:14px;}
#setup .tslot{padding:12px 6px;border:1px dashed var(--line-hi);border-radius:8px;background:rgba(255,255,255,.02);
  text-align:center;cursor:pointer;min-height:64px;display:flex;flex-direction:column;justify-content:center;gap:3px;}
#setup .tslot .ic{font-size:20px;line-height:1;}
#setup .tslot .nm{font:var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--ink);}
#setup .tslot.empty{opacity:.5;}
#setup .tslot.empty .nm{color:var(--dim);}
#setup .tpl-stats{border:1px solid var(--line-hi);border-radius:8px;padding:12px;margin-bottom:6px;font:var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
#setup .tpl-stats .row{display:flex;gap:14px;color:var(--ink);margin-bottom:8px;flex-wrap:wrap;}
#setup .tpl-stats .syn{display:block;color:var(--cyan);font-size:var(--fs-caption);margin-top:4px;line-height:1.5;}
#setup .tpl-stats .syn.none{color:var(--dim);}
#setup .tpl-cost{color:var(--dim);font-size:var(--fs-caption);margin-top:6px;}
/* polished live stat preview — labelled rows with base→derived + a track bar (the
   approved loadout-menu look). Shared by the ship / hero / shuttle fitting panes. */
.lstats{border:1px solid var(--line-hi);border-radius:10px;padding:13px 14px;margin-bottom:8px;background:rgba(255,255,255,.02);}
.lstats .lhd{font-size:var(--fs-caption);color:var(--dim);font-weight:800;margin-bottom:11px;}
.lstats .lsum{font-size:var(--fs-body);color:var(--ink);line-height:1.7;}
.lstats .lsum b{color:#eafffb;}
.lstats .lsum .lpl{color:var(--amber);}
.lstat{margin-bottom:11px;}
.lstat:last-child{margin-bottom:0;}
.lstat .lrow{display:flex;justify-content:space-between;align-items:baseline;font-size:var(--fs-body);margin-bottom:4px;}
.lstat .lnm{color:var(--dim);font-weight:700;}
.lstat .lval{font-weight:800;color:#eafffb;}
.lstat .lval .lb{color:var(--dim);font-weight:600;}
.lstat .lval .lup{color:var(--grn);}
.lstat .lval .ldn{color:var(--amber);}
.lstat .ltrack{height:7px;border-radius:4px;background:rgba(255,255,255,.06);overflow:hidden;display:flex;}
.lstat .ltrack .lbar{background:var(--cyan-dim);}
.lstat .ltrack .ldelta{background:var(--grn);}
.synlist{border:1px solid var(--line);border-radius:10px;padding:11px 13px;}
.synlist .syn{display:block;color:var(--cyan);font-size:var(--fs-caption);line-height:1.55;margin-bottom:4px;}
.synlist .syn:last-child{margin-bottom:0;}
.synlist .syn em{color:var(--amber);font-style:normal;}
.synlist .syn.none{color:var(--dim);}
/* hero fitting — Minecraft-inventory style: equip "bays" + a module inventory grid you
   grab from (tap to pick onto the cursor, tap a bay to place; a ghost trails the pointer) */
.fitpane .heroslots{grid-template-columns:repeat(2,1fr);}
.fitpane .tslot.drop{border-style:solid;border-color:var(--amber);box-shadow:0 0 12px rgba(255,180,58,.35);}
.fitpane .hpal-h{font-size:var(--fs-caption);color:var(--dim);margin:12px 0 7px;}
.fitpane .mheld{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:10px 0 4px;padding:9px 11px;
  border:1px dashed var(--line-hi);border-radius:8px;color:var(--dim);font-size:var(--fs-body);line-height:1.4;min-height:40px;}
.fitpane .mheld.active{border-style:solid;border-color:var(--amber);color:var(--amber);cursor:pointer;background:rgba(255,180,58,.06);}
.fitpane .mheld b{color:#eafffb;}
.fitpane .minv{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;}
.fitpane .mcell{position:relative;padding:11px 4px;border:1px solid var(--line-hi);border-radius:9px;
  background:rgba(255,255,255,.02);text-align:center;cursor:pointer;display:flex;flex-direction:column;
  align-items:center;justify-content:center;gap:4px;min-height:64px;}
.fitpane .mcell:active{background:rgba(53,214,230,.08);}
.fitpane .mcell .ic{font-size:21px;line-height:1;color:var(--cyan);}
.fitpane .mcell .nm{font:var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--ink);}
.fitpane .mcell.equip{border-color:var(--cyan);background:rgba(53,214,230,.1);}
.fitpane .mcell.held{border-color:var(--amber);box-shadow:0 0 12px rgba(255,180,58,.45);}
.fitpane .mcell.planned{opacity:.55;}
.fitpane .mcell .badge{position:absolute;top:3px;right:6px;font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--cyan);}
/* hero grade (rarity) line — colour by tier */
.fitpane .hgradeline{font:600 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;margin:2px 0 10px;}
.fitpane .hgradeline.g-common{color:#8fa6ad;}
.fitpane .hgradeline.g-rare{color:#5fd0ff;}
.fitpane .hgradeline.g-legendary{color:var(--amber);}
.fitpane .hgradeline.g-main{color:var(--grn);}

/* in-app APK update banner + manual check (APK only; updater.ts toggles visibility).
   GLOBAL fixed banner — floats over ANY screen (welcome / hub / match), z above the
   window overlays (47) and testmode (59): an update prompt is deliberately on top. */
#updbar{display:none;position:fixed;top:calc(10px + env(safe-area-inset-top,0px));left:50%;
  transform:translateX(-50%);z-index:96;width:min(440px,calc(100vw - 20px));
  padding:12px 14px;border:1px solid var(--cyan);border-radius:10px;
  background:rgba(4,20,26,.94);box-shadow:0 6px 28px rgba(0,0,0,.55),0 0 22px rgba(53,214,230,.16);}
#updbar .ub-t{font-size:var(--fs-body);color:var(--dim);line-height:1.5;}
#updbar .ub-t b{color:var(--ink);}
#updbar .ub-row{display:flex;gap:10px;margin-top:10px;}
#updbar .ub-go{flex:1;text-align:center;padding:11px 10px;border-radius:8px;border:1px solid var(--cyan);
  background:rgba(53,214,230,.18);color:var(--cyan);font-size:var(--fs-body);text-decoration:none;cursor:pointer;}
#updbar .ub-go:active{background:rgba(53,214,230,.3);}
#updbar .ub-later{flex:none;padding:11px 16px;border-radius:8px;border:1px solid var(--line-hi);
  background:transparent;color:var(--dim);font-size:var(--fs-body);cursor:pointer;}
#connect .cupd{flex:none;width:100%;margin-top:10px;padding:9px 10px;border:1px dashed var(--line-hi);border-radius:8px;
  background:transparent;color:var(--dim);font-size:var(--fs-body);cursor:pointer;}
#connect .cupd:active{background:rgba(53,214,230,.12);}
#connect .cver{margin-top:8px;text-align:center;font-size:var(--fs-caption);color:var(--dim);opacity:.8;}
/* === DEV TEST MODE — self-contained; delete this whole block to cut the styles === */
#connect .tm-open{flex:none;width:100%;margin-top:10px;border:1px dashed var(--line-hi);background:transparent;color:var(--dim);
  font:600 var(--fs-body) var(--sf-font);}
#connect .tm-open:active{background:rgba(53,214,230,.12);}
#testmode{position:fixed;inset:0;z-index:59;display:none;align-items:center;justify-content:center;padding:18px;
  background:radial-gradient(120% 100% at 50% 30%,rgba(4,20,28,.94),rgba(1,4,10,.98));
  -webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
#testmode .tmbox{width:min(620px,96vw);max-height:92vh;overflow:auto;background:var(--glass);border:1px solid var(--cyan);
  border-radius:12px;padding:20px 20px 16px;box-shadow:0 0 40px rgba(0,0,0,.6),inset 0 0 0 1px rgba(53,214,230,.06);}
#testmode .tm-title{display:flex;align-items:center;gap:10px;font-size:17px;color:var(--cyan);}
#testmode .tm-title .dia{width:12px;height:12px;transform:rotate(45deg);background:var(--cyan);box-shadow:0 0 10px var(--cyan);}
#testmode .tm-dev{margin-left:auto;font-size:var(--fs-caption);color:#0a0f12;background:var(--amber);padding:2px 7px;border-radius:3px;}
#testmode .tm-sub{margin:8px 0 14px;color:var(--dim);font-size:var(--fs-body);line-height:1.5;}
#testmode .tm-label{font-size:var(--fs-caption);color:var(--dim);margin:12px 0 7px;}
#testmode .tm-row{display:flex;gap:8px;flex-wrap:wrap;}
#testmode .tm-spd{min-width:54px;padding:9px 10px;border:1px solid var(--line-hi);border-radius:8px;background:transparent;
  color:var(--dim);font:700 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
#testmode .tm-spd.on{border-color:var(--cyan);color:var(--cyan);background:rgba(53,214,230,.14);box-shadow:0 0 10px rgba(53,214,230,.25);}
#testmode .tm-scn{display:block;width:100%;text-align:left;margin:8px 0;padding:13px 14px;border:1px solid var(--line-hi);
  border-radius:9px;background:rgba(53,214,230,.04);color:var(--ink);cursor:pointer;}
#testmode .tm-scn:hover{border-color:var(--cyan);background:rgba(53,214,230,.1);}
#testmode .tm-scn b{display:block;color:#eafffb;font-size:var(--fs-body);margin-bottom:4px;}
#testmode .tm-scn span{color:var(--dim);font-size:var(--fs-caption);line-height:1.45;}
#testmode .tm-back{width:100%;margin-top:10px;padding:10px;border-radius:8px;border:1px solid var(--line-hi);
  background:transparent;color:var(--dim);cursor:pointer;font:var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
#testmode .tm-sides{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px;}
#testmode .tm-side{border:1px solid var(--line-hi);border-radius:9px;padding:11px;}
#testmode .tm-side-h{font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--cyan);margin-bottom:9px;}
#testmode .tm-slots{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;}
#testmode .tm-slot{padding:9px 4px;border:1px dashed var(--line-hi);border-radius:7px;background:rgba(255,255,255,.02);
  text-align:center;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:3px;}
#testmode .tm-slot:hover{border-color:var(--cyan);}
#testmode .tm-slot .ic{font-size:17px;line-height:1;}
#testmode .tm-slot .nm{font:var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--ink);}
#testmode .tm-slot.empty{opacity:.5;}
#testmode .tm-stats{margin-top:9px;font:var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;color:var(--ink);}
#testmode .tm-fight{width:100%;padding:13px;border-radius:9px;border:1px solid var(--cyan);background:rgba(53,214,230,.14);
  color:var(--cyan);font:700 14px var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
#testmode .tm-fight:active{background:rgba(53,214,230,.26);}
#testmode .tm-result{margin-top:12px;padding:12px 13px;border:1px solid var(--line-hi);border-radius:9px;
  background:rgba(2,9,13,.5);font:var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;line-height:1.6;}
#testmode .tm-result .win{color:var(--grn);}
#testmode .tm-result .draw{color:var(--amber);}
#testmode .tm-result .tm-surv{color:var(--dim);font-size:var(--fs-caption);margin-top:4px;}
#testmode .tm-frow{display:flex;align-items:center;gap:8px;margin:7px 0;}
#testmode .tm-fic{width:18px;text-align:center;color:var(--cyan);font-size:14px;}
#testmode .tm-fnm{flex:1;color:var(--ink);font-size:var(--fs-body);}
#testmode .tm-step{width:28px;height:28px;flex:none;border:1px solid var(--line-hi);border-radius:6px;background:transparent;
  color:var(--cyan);font:700 15px var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
#testmode .tm-step:hover{border-color:var(--cyan);background:rgba(53,214,230,.12);}
#testmode .tm-fn{min-width:22px;text-align:center;color:#eafffb;font:700 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;font-variant-numeric:tabular-nums;}
#testmode .tm-fight:disabled{opacity:.4;cursor:not-allowed;border-color:var(--line);color:var(--dim);background:transparent;}
@media (max-width:520px){#testmode .tm-sides{grid-template-columns:1fr;}}
/* === /DEV TEST MODE === */
/* === SANDBOX — self-contained; delete this whole block to cut the styles === */
.sbx-check{display:flex;align-items:center;gap:9px;margin-top:12px;padding:10px 12px;border:1px solid var(--line-hi);
  border-radius:9px;background:rgba(255,255,255,.02);cursor:pointer;color:var(--ink);font-size:var(--fs-body);line-height:1.4;}
.sbx-check input{width:16px;height:16px;flex:none;accent-color:var(--amber);cursor:pointer;}
#sandboxbtn{position:fixed;right:14px;bottom:96px;z-index:58;width:46px;height:46px;border-radius:50%;
  border:1px solid var(--amber);background:var(--glass);color:var(--amber);font-size:20px;cursor:pointer;
  box-shadow:0 0 14px rgba(0,0,0,.4);backdrop-filter:blur(6px);}
#sandboxbtn:active{background:rgba(255,190,60,.16);}
#sandbox{position:fixed;inset:0;z-index:59;display:none;align-items:center;justify-content:center;padding:18px;
  background:rgba(3,10,14,.72);backdrop-filter:blur(3px);}
#sandbox .sbx-box-w{width:min(440px,96vw);max-height:92vh;overflow:auto;background:var(--glass);border:1px solid var(--amber);
  border-radius:14px;padding:15px 16px 13px;box-shadow:0 0 40px rgba(0,0,0,.5);}
#sandbox .sbx-title{display:flex;align-items:center;gap:10px;font-size:15px;color:var(--amber);}
#sandbox .sbx-title .dia{width:11px;height:11px;transform:rotate(45deg);background:var(--amber);box-shadow:0 0 10px var(--amber);}
#sandbox .sbx-dev{margin-left:auto;font-size:var(--fs-caption);color:#0a0f12;background:var(--amber);padding:2px 7px;border-radius:3px;}
#sandbox .sbx-label{font-size:var(--fs-caption);color:var(--dim);margin:12px 0 6px;}
/* Toggles reuse the «Настройки» switch look (.set-row / .set-switch, defined above);
   the grid just stacks the rows. */
#sandbox .sbx-compare{width:100%;border-collapse:collapse;font-size:var(--fs-body);margin-top:12px;}
#sandbox .sbx-compare th,#sandbox .sbx-compare td{padding:6px;border-bottom:1px solid var(--line-hi);text-align:left;}
#sandbox select{width:100%;min-width:0;background:var(--glass);color:var(--grn);padding:8px;}
#sandbox .sbx-compare-picks{display:grid;grid-template-columns:1fr 1fr;gap:8px;}
#sandbox .sbx-togs{display:grid;gap:2px;}
#sandbox .sbx-cmd{width:100%;margin-top:7px;padding:11px 12px;border-radius:9px;border:1px solid var(--line-hi);
  background:transparent;color:var(--ink);font-size:var(--fs-body);cursor:pointer;text-align:left;}
#sandbox .sbx-cmd:hover{border-color:var(--amber);background:rgba(255,190,60,.08);}
#sandbox .sbx-cmd i{display:inline-block;width:20px;color:var(--amber);font-style:normal;}
#sandbox .sbx-cmds{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-top:7px;}
#sandbox .sbx-cmds .sbx-cmd{margin-top:0;}
#sandbox .sbx-close{width:100%;margin-top:14px;padding:11px;border-radius:9px;border:1px solid var(--amber);
  background:rgba(255,190,60,.12);color:var(--amber);font-size:var(--fs-body);cursor:pointer;}
@media (max-width:520px){#sandbox .sbx-cmds{grid-template-columns:1fr;}}
/* === /SANDBOX === */
/* --- wide landscape (tablets / large landscape): the build/asset panel docks to the
   RIGHT as a full-height side panel instead of a short bottom sheet, so it uses the
   width and keeps the map tall. Phones in landscape are too narrow/short → they keep
   the bottom sheet. Panel overlays the right of the map the same way the sheet overlays
   the bottom, so no camera reframe is needed. --- */
@media (min-width:900px) and (orientation:landscape){
  /* a floating card on the right whose HEIGHT fits its content (grows as rows are
     added, shrinks for a sparse fleet) instead of a fixed full-height column — only
     caps at the viewport, so ordinary panels never need an inner scrollbar */
  #side{left:auto;right:12px;top:calc(var(--tbh) + 28px);bottom:auto;width:min(380px,40vw);height:auto;
    max-height:calc(100vh - 88px);flex-direction:column;clip-path:none;
    border:1px solid var(--cyan);border-radius:12px;
    box-shadow:-8px 0 30px rgba(0,0,0,.55),inset 0 0 30px rgba(53,214,230,.04);}
  /* content stacks: list on top, hovered-object dossier pinned below. The dossier gets
     a FIXED reserved height (was content-sized, which changed the panel's height every
     time a taller/shorter dossier — or none — was hovered, scrolling & jumping the list
     rows the cursor was aiming for). A stable block keeps the list rock-steady; a long
     dossier scrolls inside its own area instead of resizing the panel. */
  #side .pscroll{flex:1 1 auto;min-height:0;}
  #side .pdesc{flex:0 0 auto;width:auto;max-width:none;height:154px;overflow-y:auto;
    border-left:0;border-radius:0;border-top:1px solid var(--line-hi);}
  /* the panel is on the right now, not the bottom: don't lift the bars by a vh fraction,
     just keep them clear of the panel's width */
  body.sheet-open #cmdbar,body.sheet-open #speedbar{bottom:14px;}
  #cmdbar{left:calc((100% - min(380px,40vw)) / 2);}
  #speedbar,body.sheet-open #speedbar{right:calc(min(380px,40vw) + 14px);}
}
/* --- short viewports (landscape phones, split-screen): overlays scroll instead of
   clipping off-screen (#connect already does, see its base rule) --- */
@media (max-height:680px){
  #setup,#codex,#playercard,#settings,#warprompt,#abandon,#diplo,#splitdlg,#pingmenu,#constructor,#market,#trader,#ally{
    align-items:flex-start;overflow-y:auto;-webkit-overflow-scrolling:touch;}
}
/* --- the welcome card is the tallest overlay we have: the roomy version needs ~930px
   of viewport with its language chip and legal footer, which no laptop browser window
   has (a 900px-tall Chrome leaves ~700px of page once the tab strip and bookmarks bar
   take their cut). So it compacts far above the phone-sized breakpoint above — the
   login screen is the first thing anyone sees and must not need scrolling. Below the
   threshold the chip and the footer stack in-flow instead of hanging off the card. --- */
@media (max-height:940px){
  #connect{padding:14px 18px;}
  /* chip + footer go back in-flow here, so drop the strip the base rule reserved for
     their absolute boxes — otherwise it shows up as dead space above and below. */
  #connect .cwrap{display:flex;flex-direction:column;margin:auto;padding:0;}
  #connect .clang{position:static;align-self:flex-end;margin:0 0 10px;top:auto;right:auto;}
  #connect .cfoot{position:static;bottom:auto;margin-top:14px;}
  #connect .ccrest{margin:2px 0 14px;gap:6px;}
  #connect .ccrest .ring{width:48px;height:48px;}
  #connect .ccrest .ring .dia{width:25px;height:25px;}
  #connect .ccrest .wtag{display:none;}
  #connect .cnew{padding:13px;min-height:46px;}
  #connect .cdiv{margin:13px 0 11px;}
  #connect .csoc{width:46px;height:46px;}
  #connect .cstack{margin-top:14px;}
}
/* --- meta-shell hub: post-login home + bottom nav (docs/main-menu.md) --- */
#hub{position:fixed;inset:0;z-index:52;display:none;flex-direction:column;
  background:radial-gradient(130% 80% at 50% 0%,#06161e,#010409);color:var(--ink);}
#hub .hub-banner{position:relative;flex:0 0 auto;height:118px;display:flex;flex-direction:column;
  align-items:center;justify-content:center;gap:8px;border-bottom:1px solid var(--line-hi);overflow:hidden;}
#hub .hub-banner::before{content:"";position:absolute;inset:0;
  background:radial-gradient(62% 130% at 50% -16%,rgba(53,214,230,.18),transparent 70%);}
#hub .hub-crest{position:relative;width:46px;height:46px;display:grid;place-items:center;}
#hub .hub-crest .dia{width:26px;height:26px;transform:rotate(45deg);border:2px solid var(--cyan);
  background:rgba(53,214,230,.12);box-shadow:0 0 18px rgba(53,214,230,.5),inset 0 0 9px rgba(53,214,230,.3);}
#hub .hub-bt{position:relative;font-size:18px;letter-spacing:6px;color:var(--cyan);font-weight:700;
  text-shadow:0 0 14px rgba(53,214,230,.45);}
#hub .hub-id{flex:0 0 auto;display:flex;align-items:center;gap:12px;padding:12px 16px;border-bottom:1px solid var(--line);}
#hub .hub-av{width:44px;height:44px;border-radius:50%;border:1px solid var(--line-hi);background:rgba(3,12,16,.8);
  display:grid;place-items:center;color:var(--cyan);font-size:17px;flex:0 0 auto;box-shadow:inset 0 0 10px rgba(53,214,230,.1);
  cursor:pointer;position:relative;font-variant-emoji:text;}
#hub .hub-av:hover{border-color:var(--cyan);box-shadow:inset 0 0 12px rgba(53,214,230,.22),0 0 12px rgba(53,214,230,.2);}
/* a tiny pencil badge hints the avatar is editable (pick your emblem) */
#hub .hub-av::after{content:"✎";position:absolute;right:-3px;bottom:-3px;width:16px;height:16px;border-radius:50%;
  background:var(--cyan);color:#04141c;font-size:var(--fs-caption);display:grid;place-items:center;box-shadow:0 0 8px rgba(53,214,230,.6);}
/* emblem picker — a small console modal opened from the hub avatar */
#emblempick{position:fixed;inset:0;z-index:60;display:none;align-items:center;justify-content:center;
  background:rgba(1,5,9,.72);-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px);padding:20px;}
#emblempick.show{display:flex;}
#emblempick .ep-box{width:min(340px,92vw);background:var(--glass);border:1px solid var(--line-hi);border-radius:14px;
  box-shadow:0 0 30px rgba(0,0,0,.6),inset 0 0 30px rgba(53,214,230,.05);overflow:hidden;}
#emblempick .ep-head{display:flex;align-items:center;justify-content:space-between;padding:13px 15px;
  border-bottom:1px solid var(--line);color:var(--cyan);font:700 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
#emblempick .ep-head .btn-x{width:32px;height:32px;border-radius:6px;font-size:16px;}
#emblempick .ep-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;padding:16px;}
#emblempick .ep-cell{aspect-ratio:1;display:grid;place-items:center;font-size:24px;cursor:pointer;font-variant-emoji:text;
  color:var(--cyan);background:rgba(3,12,16,.6);border:1px solid var(--line-hi);border-radius:10px;
  text-shadow:0 0 8px rgba(53,214,230,.4);transition:background .12s,border-color .12s;}
#emblempick .ep-cell:hover{background:rgba(53,214,230,.12);}
#emblempick .ep-cell.sel{border-color:var(--cyan);background:rgba(53,214,230,.18);
  box-shadow:inset 0 0 12px rgba(53,214,230,.25),0 0 10px rgba(53,214,230,.3);}
#hub .hub-who{flex:1;min-width:0;}
#hub .hub-name{font-size:15px;color:#eafffb;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
#hub .hub-st{font-size:var(--fs-caption);color:var(--dim);margin-top:3px;}
#hub .hub-st::before{content:"";display:inline-block;width:6px;height:6px;border-radius:50%;background:#3ad17a;
  box-shadow:0 0 6px #3ad17a;margin-right:6px;vertical-align:middle;}
/* Язык и настройки — на виду в шапке хаба (заказ владельца 2026-09-25), а не только в «Ещё». */
#hub .hub-lang,#hub .hub-gear{height:44px;min-width:44px;display:flex;align-items:center;justify-content:center;gap:7px;padding:0 13px;border-radius:10px;
  border:1px solid var(--line-hi);background:rgba(3,12,16,.7);color:#d6eef2;cursor:pointer;flex:0 0 auto;
  font:600 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;}
#hub .hub-lang .lm-car{font-size:var(--fs-caption);opacity:.7;}
#hub .hub-gear{border-color:var(--cyan-dim);color:var(--cyan);font-size:var(--fs-body);
  box-shadow:inset 0 0 10px rgba(53,214,230,.08);}
#hub .hub-gear .hg-ic{font-size:17px;line-height:1;}
#hub .hub-lang:hover,#hub .hub-gear:hover{border-color:var(--cyan);color:#fff;box-shadow:0 0 12px rgba(53,214,230,.22);}
/* На телефоне подписи вытесняли имя командира — остаются значки 🌐 и ⚙. */
@media (max-width:560px){#hub .hub-lang .lm-cur,#hub .hub-gear .hg-lbl{display:none;}
  #hub .hub-lang,#hub .hub-gear{padding:0 11px;}}
#hub .hub-msg{position:relative;width:44px;height:44px;border-radius:10px;border:1px solid var(--line-hi);
  background:rgba(3,12,16,.7);color:var(--cyan);font-size:16px;cursor:pointer;flex:0 0 auto;}
#hub .hub-msg .badge{position:absolute;top:-6px;right:-6px;min-width:18px;height:18px;border-radius:9px;padding:0 4px;
  background:var(--red);color:#180605;font:700 var(--fs-caption)/18px var(--sf-font);font-variant-numeric:tabular-nums;text-align:center;}
/* Кошелёк главного экрана (hubWallet.ts, UIX-10.2): те же плашки, что фишка Суверенов в строке
   статуса партии и кошелёк забега, ростом с кнопки шапки. Клавиша при Варрантах — дверь в аукцион. */
#hub .hub-wallet{display:flex;align-items:center;gap:8px;flex:0 0 auto;}
#hubwallet .dl-donate{position:relative;right:auto;margin-left:0;height:44px;gap:8px;padding:0 5px 0 12px;border-radius:10px;
  font-size:16px;}
#hubwallet .dl-donate :is(i,i svg){width:20px;height:20px;}
#hubwallet .dl-donate em{width:30px;height:30px;border-radius:8px;font-size:18px;}
#hubwallet .tw-cur{height:44px;gap:8px;padding:0 5px 0 14px;font-size:16px;cursor:pointer;}
#hubwallet .tw-cur i{font-size:20px;}
#hubwallet .hw-go{display:inline-flex;align-items:center;height:30px;margin-left:4px;padding:0 12px;border-radius:999px;
  background:color-mix(in srgb,currentColor 24%,transparent);color:color-mix(in srgb,currentColor 30%,var(--ink));
  font:600 14px/1 system-ui,sans-serif;}
#hubwallet .tw-cur:hover .hw-go{background:color-mix(in srgb,currentColor 36%,transparent);}
/* Узкий экран: кошелёк — своей строкой под именем, а не вместо него. */
@media (max-width:900px){#hub .hub-id{flex-wrap:wrap;row-gap:10px;}#hub .hub-wallet{order:10;flex:1 0 100%;}}
#hub .hub-body{flex:1 1 auto;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:18px 16px 14px;}
#hub .hub-panel{display:flex;flex-direction:column;gap:14px;}
/* Главная дверь хаба (UIX-10.1, decisions/hubDoor.ts): крупная кнопка в палитре меню над
   режимами — «Продолжить» с картой и днём партии или, новичку, «Начать обучение». */
#hub .hub-door{display:flex;flex-direction:column;align-items:flex-start;gap:6px;width:100%;padding:20px 22px;
  border-radius:14px;border:1px solid var(--sf-accent);background:var(--sf-primary);box-shadow:var(--sf-glow);
  color:var(--sf-hi);font-family:var(--sf-font);text-align:left;cursor:pointer;}
#hub .hub-door[hidden]{display:none;}
#hub .hub-door b{font-size:22px;font-weight:700;line-height:1.2;}
#hub .hub-door span{font-size:15px;line-height:1.35;color:var(--sf-text);}
#hub .hub-door span:empty{display:none;}
#hub .hub-door:hover:not(:disabled){background:var(--sf-primary-hi);}
#hub .hub-door:active:not(:disabled){transform:translateY(1px);}
#hub .hub-door:disabled{opacity:.5;box-shadow:none;cursor:not-allowed;}
/* «Пропустить» под дверью обучения — тихая ссылка: урок остаётся в «Ещё → Обучение». */
#hub .hub-tutor{flex-direction:column;align-items:flex-start;gap:8px;}
#hub .hub-tutor .ob-later{min-height:44px;padding:0 4px;border:0;background:none;color:var(--sf-dim);
  font:14px var(--sf-font);text-decoration:underline;cursor:pointer;}
#hub .hub-tutor .ob-later:hover{color:var(--sf-text);}
/* Режимы списком: название и строка, чем режим отличается; «›» — строка ведёт дальше. */
#hub .hub-mode{position:relative;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:4px;
  width:100%;min-height:68px;padding:12px 48px 12px 18px;border-radius:12px;border:1px solid var(--sf-edge);
  background:var(--sf-card);color:var(--sf-text);font-family:var(--sf-font);text-align:left;cursor:pointer;}
#hub .hub-mode b{font-size:17px;font-weight:600;line-height:1.25;}
#hub .hub-mode span{font-size:14px;line-height:1.35;color:var(--sf-dim);}
#hub .hub-mode::after{content:"›";position:absolute;right:18px;top:50%;transform:translateY(-52%);
  font-size:26px;font-weight:300;color:var(--sf-accent);}
#hub .hub-mode:hover{border-color:var(--sf-edge-hi);}
#hub .hub-mode:active{transform:translateY(1px);}
#hub .hub-solo{width:100%;padding:12px;border-radius:10px;border:1px solid var(--line-hi);background:transparent;
  color:var(--dim);font:var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
#solo-replace{display:none;position:fixed;inset:0;z-index:60;align-items:center;justify-content:center;background:#000b;padding:20px;}
#solo-replace .solo-box{width:min(440px,100%);padding:24px;background:#091b20;border:1px solid var(--cyan-dim);border-radius:12px;}
#solo-replace button{min-height:44px;padding:10px 16px;margin:6px;border:1px solid var(--line-hi);border-radius:8px;background:var(--glass);color:var(--ink);cursor:pointer;}
/* Под дверью — только беда со слотом (не сохранилось, не читается); пустая строка не занимает места. */
#solo-save-status{margin:0;font-size:14px;line-height:1.4;color:var(--amber);}
#solo-save-status:empty{display:none;}
#hub .hub-sec{margin-top:4px;padding-bottom:6px;border-bottom:1px solid var(--line);
  font:600 14px var(--sf-font);color:var(--sf-head);}
#hub .hub-card{display:flex;gap:12px;align-items:flex-start;border:1px solid var(--line-hi);border-radius:10px;
  padding:13px 14px;background:rgba(255,255,255,.02);}
#hub .hub-card .hc-ic{width:38px;height:38px;border-radius:8px;display:grid;place-items:center;flex:0 0 auto;
  background:rgba(53,214,230,.1);color:var(--cyan);font-size:18px;}
#hub .hub-card .hc-t{font-size:16px;color:#dfeef2;}
#hub .hub-card .hc-s{font-size:14px;color:var(--dim);margin-top:4px;line-height:1.4;}
/* ADDR-4 «Мои партии» — свои партии прямо на главном экране */
#hub .hm-list{display:flex;flex-direction:column;gap:8px;}
#hub .hm-row .hm-body{flex:1;min-width:0;}
#hub .hm-row .hm-addr{font-size:var(--fs-caption);color:var(--dim);margin-top:6px;
  overflow-wrap:anywhere;user-select:all;-webkit-user-select:all;}
#hub .hm-row .hm-btns{display:flex;flex-direction:column;gap:6px;flex:0 0 auto;}
/* «Продолжить» и «Копировать адрес» — классами .btn-second/.btn-quiet (UIX-11.2): правило
   #connect .mbtn сюда не доходит, и без них это были кнопки браузера по умолчанию. */
#hub .hm-row .hm-btns .mbtn{min-height:44px;padding:0 14px;border-radius:10px;font-size:var(--fs-body);white-space:nowrap;}
#hub .hm-more{font-size:var(--fs-caption);color:var(--dim);background:transparent;border:none;padding:2px 0;
  cursor:pointer;text-align:left;text-decoration:underline;}
/* Своих партий нет: строка и дверь туда, где партии берут (правило 6 decisions/myMatches.ts). */
#hub .hm-go{margin-top:10px;min-height:44px;padding:0 18px;border-radius:10px;border:1px solid var(--sf-accent);
  background:var(--sf-sel);color:var(--sf-hi);font:600 15px var(--sf-font);cursor:pointer;}
#hub .hm-go:hover{border-color:var(--sf-edge-hi);}
#hub .hub-empty{padding:54px 16px;text-align:center;color:var(--dim);font-size:14px;line-height:1.9;}
#hub .hub-empty .he-ic{font-size:38px;color:var(--dim);display:block;margin-bottom:14px;
  text-shadow:0 0 16px rgba(53,214,230,.3);}
/* tile grid: auto-fill instead of a hard 1fr 1fr — phones still land on two columns,
   wider screens fill the row instead of stretching two giant tiles across it */
#hub .hub-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(132px,1fr));gap:9px;}
/* compact glass tile: smaller box, thinner type, a faint top highlight for the glass
   read, hover/press feedback. Well over the 44px thumb rule even at min-height 70. */
#hub .hub-tile{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px;padding:13px 9px;
  border-radius:10px;border:1px solid var(--line);color:#cfe7ea;
  background:linear-gradient(180deg,rgba(6,18,23,.72),rgba(3,11,15,.62));
  box-shadow:inset 0 1px 0 rgba(53,214,230,.07);
  font:600 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;min-height:70px;
  transition:border-color .15s ease,background .15s ease,transform .1s ease;}
#hub .hub-tile .ht-ic{font-size:19px;color:var(--cyan);text-shadow:0 0 10px rgba(53,214,230,.3);}
#hub .hub-tile:hover{border-color:var(--cyan-dim);
  background:linear-gradient(180deg,rgba(10,28,34,.8),rgba(4,14,19,.68));}
#hub .hub-tile:active{background:rgba(53,214,230,.12);border-color:var(--cyan);transform:translateY(1px);}
#hub .hub-tile.wide{grid-column:1 / -1;flex-direction:row;gap:10px;min-height:0;padding:11px;color:var(--dim);}
#hub .hub-tile.wide .ht-ic{font-size:15px;color:var(--dim);text-shadow:none;}
#hub .hub-note{flex:0 0 auto;min-height:0;text-align:center;color:var(--amber);font-size:var(--fs-body);
  padding:0 16px;}
#hub .hub-note:not(:empty){padding:8px 16px;}
/* «Прокачка» — meta-progression trees (hub tab) */
#hp-meta{overflow-y:auto;gap:10px;}
.mp-head{display:flex;align-items:baseline;gap:12px;color:#eafffb;}
.mp-head b{font-size:16px;}
.mp-xp{color:var(--dim);font-size:var(--fs-caption);}
.mp-pts{margin-left:auto;color:var(--amber);font-weight:700;font-size:var(--fs-body);}
.mp-track{height:5px;border-radius:3px;background:rgba(53,214,230,.12);overflow:hidden;}
.mp-fill{height:100%;background:var(--cyan);box-shadow:0 0 8px rgba(53,214,230,.5);}
.mp-branch{border:1px solid var(--line-hi);border-radius:10px;padding:10px 12px;}
.mp-bt{font-size:var(--fs-caption);color:var(--dim);margin-bottom:8px;}
.mp-node{padding:7px 0;border-top:1px dashed var(--line);}
.mp-node:first-of-type{border-top:none;}
.mp-nm{color:#eafffb;font-weight:700;font-size:var(--fs-body);}
.mp-nm em{color:var(--dim);font-style:normal;font-weight:400;}
.mp-ds{color:#74b0aa;font-size:var(--fs-caption);margin:2px 0 5px;}
.mp-node.lock{opacity:.5;}
.mp-node.own .mp-nm{color:var(--grn,#5ff0a8);}
.mp-buy{padding:5px 12px;border:1px solid var(--cyan-dim);border-radius:7px;background:transparent;color:var(--cyan);font:700 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.mp-buy:disabled{border-color:var(--line);color:var(--dim);cursor:default;}
.mp-note{color:var(--dim);font-size:var(--fs-caption);margin:2px 0 0;}
/* --- Профиль командира: the career dossier (main-menu.md §4.2). One overlay, two
   entry points: the hub identity strip and the in-match player card, so the mount
   below is a full-screen sheet rather than a hub panel. In the hub palette (UIX-15.3):
   panels, cards and type from the --sf-* tokens, the same on the phone and the PC. */
#profile{position:fixed;inset:0;z-index:57;display:none;flex-direction:column;--pf-pad:18px;
  background:radial-gradient(130% 80% at 50% 0%,#06161e,#010409);color:var(--sf-text);
  font:15px/1.4 var(--sf-font);font-variant-numeric:tabular-nums;}
#profile.show{display:flex;}
/* right padding clears the fixed ✕ in the corner — the capsule must never sit under it */
#profile .pf-top{flex:0 0 auto;display:flex;align-items:center;gap:14px;padding:14px 76px 14px 18px;
  border-bottom:1px solid var(--sf-edge);background:var(--sf-card-off);}
#profile .pf-av{width:56px;height:56px;border-radius:14px;border:1px solid var(--sf-panel-edge);background:var(--sf-inset);
  display:grid;place-items:center;overflow:hidden;color:var(--sf-accent);font-size:22px;font-weight:700;flex:0 0 auto;
  font-variant-emoji:text;}
/* the portrait framed as on the hub avatar: the face, not the whole tunic */
#profile .pf-av.face img{display:block;width:100%;height:100%;object-fit:cover;object-position:center top;
  transform:scale(1.7);transform-origin:50% 8%;}
#profile .pf-who{flex:1;min-width:0;}
#profile .pf-nm{font-size:20px;color:var(--sf-hi);font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
#profile .pf-sub{font-size:14px;color:var(--sf-dim);margin-top:4px;line-height:1.4;}
/* Sovereigns capsule — the premium currency reads GOLD everywhere it appears
   (the hub wallet's plaque), never the UI's cyan. */
#profile .pf-cur{flex:0 0 auto;display:flex;align-items:center;gap:7px;min-height:40px;padding:0 14px;border-radius:999px;
  border:1px solid rgba(255,207,98,.75);background:linear-gradient(180deg,rgba(66,46,8,.94),rgba(26,18,4,.96));
  box-shadow:0 0 10px rgba(255,186,52,.24);color:#ffd978;font-size:16px;font-weight:700;}
#profile .pf-cur i{font-style:normal;font-size:15px;text-shadow:0 0 9px rgba(255,212,94,.85);}
#profile .pf-cur i svg{display:block;width:16px;height:16px;
  filter:drop-shadow(0 0 3px rgba(255,212,94,.75));}
#profile .pf-cur b{font-weight:700;}
#profile .pf-cur em{font-style:normal;color:rgba(255,212,94,.7);font-weight:400;font-size:16px;}
#profile .pf-body{flex:1 1 auto;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:var(--pf-pad);}
#profile :is(.pf-h,.pf-sec){margin:18px 0 10px;font-size:16px;font-weight:600;color:var(--sf-head);}
/* Stat tiles: the end screen's shape (caption under a big tabular number), re-declared
   here because those rules are scoped to #endscreen. */
#profile .pf-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;}
#profile .pf-cell{border:1px solid var(--sf-edge);border-radius:12px;padding:12px 14px;background:var(--sf-card);
  display:flex;flex-direction:column-reverse;gap:4px;min-height:84px;justify-content:flex-end;}
#profile .pf-k{font-size:14px;color:var(--sf-dim);}
#profile .pf-v{font-size:26px;font-weight:700;color:var(--sf-hi);line-height:1.1;}
#profile .pf-v.accent{color:var(--sf-accent);}
#profile .pf-medals{display:flex;flex-wrap:wrap;gap:18px;padding:4px 0 2px;}
#profile .pf-medal{width:92px;display:flex;flex-direction:column;align-items:center;gap:9px;text-align:center;}
#profile .pf-mc{width:76px;height:76px;border-radius:50%;display:grid;place-items:center;font-size:30px;
  border:1px solid var(--sf-accent);color:var(--sf-accent);background:var(--sf-sel);box-shadow:var(--sf-glow);
  font-variant-emoji:text;}
/* Not earned yet: the same silhouette, dashed and drained of colour — the showcase shows
   what is still ahead instead of hiding it. */
#profile .pf-medal.off .pf-mc{border-style:dashed;border-color:var(--sf-edge);color:var(--sf-dim);background:var(--sf-card-off);
  box-shadow:none;}
#profile .pf-mn{font-size:14px;color:var(--sf-text);line-height:1.35;}
#profile .pf-medal.off .pf-mn{color:var(--sf-dim);}
#profile .pf-hint{color:var(--sf-dim);font-size:14px;line-height:1.5;margin:0;}
#profile .pf-close{position:absolute;top:20px;right:16px;width:44px;height:44px;border-radius:12px;
  background-color:var(--sf-card);font-size:18px;z-index:2;}

${profileCss}
/* «Арсенал» — the account's persistent collection (hub tab, ARS-5) */
#hp-arsenal{overflow-y:auto;gap:10px;}
#hp-auction{overflow-y:auto;gap:10px}.mm-head{display:flex;justify-content:space-between;align-items:center;padding:12px;border:1px solid var(--line);background:rgba(53,214,230,.05)}.mm-head div{display:flex;flex-direction:column;gap:3px}.mm-head strong{color:var(--cyan);font-size:18px}.mm-head small,.mm-fee,.mm-card span,.mm-card label{color:var(--dim);font-size:var(--fs-caption)}.mm-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px}.mm-card{display:flex;flex-direction:column;gap:7px;padding:11px;border:1px solid var(--line);background:var(--glass)}.mm-card button{border:1px solid var(--cyan-dim);background:rgba(53,214,230,.08);color:var(--cyan);padding:7px}.mm-card input{width:76px;background:#07131b;border:1px solid var(--line);color:var(--ink);padding:5px}
#hp-supply{overflow-y:auto;gap:16px;padding-bottom:24px}.me-section{display:flex;flex-direction:column;gap:10px}.me-section h3,.me-section h4{margin:0}.me-head{display:flex;align-items:center;justify-content:space-between;gap:12px}.me-head h2{margin:0;color:var(--cyan);font-size:20px}.me-hint{margin:0;color:var(--dim);font-size:var(--fs-caption);line-height:1.45}.me-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:10px}.me-card{display:flex;flex-direction:column;gap:9px;min-width:0;padding:14px;border:1px solid var(--line);border-radius:8px;background:var(--glass)}.me-card.me-goal{border-color:var(--cyan)}.me-card h4{margin:0}.me-amounts{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}.me-amounts span,.me-row span{color:var(--dim)}.me-row{display:flex;justify-content:space-between;gap:12px;font-size:var(--fs-caption)}.me-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:auto}#hp-supply button{min-height:40px;padding:8px 12px;border:1px solid var(--cyan-dim);border-radius:6px;background:rgba(53,214,230,.08);color:var(--cyan);cursor:pointer}#hp-supply button:disabled{opacity:.45;cursor:default}#hp-supply button:focus-visible{outline:2px solid var(--cyan);outline-offset:3px}.me-badge{color:var(--cyan);font-size:var(--fs-caption)}.me-bound{color:#e8b869;font-size:var(--fs-caption);margin:0}.me-error{color:#ef9b9b}.me-track{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:8px}.me-level{border-top:1px solid var(--line);padding-top:10px}.me-track details>summary{cursor:pointer;padding:8px 0}.me-material-list{display:grid;gap:6px}.me-select{width:100%;padding:8px;background:#07131b;color:var(--ink);border:1px solid var(--line);border-radius:6px}.me-reward{margin:0;padding-left:18px;font-size:var(--fs-caption);color:var(--dim)}
.ar-filters{display:flex;align-items:center;gap:5px;flex-wrap:wrap;padding-bottom:9px;border-bottom:1px solid var(--line);}
.ar-fchip{padding:3px 9px;border-radius:11px;border:1px solid var(--line);background:transparent;color:var(--dim);
  font:600 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;}
.ar-fchip.on{color:var(--cyan);border-color:var(--cyan-dim);background:rgba(53,214,230,.08);}
.ar-fsep{width:1px;height:14px;background:var(--line-hi);margin:0 2px;}
/* arsenal cards carry a third line (badges + origin) — a touch taller than a hub tile */
.ar-grid .ar-card{min-height:76px;}
.ar-meta{color:var(--dim);font-size:var(--fs-caption);}
#hub .hub-nav{flex:0 0 auto;display:flex;border-top:1px solid var(--line-hi);background:rgba(2,9,13,.94);
  padding-bottom:env(safe-area-inset-bottom,0);}
#hub .hub-tab{flex:1;display:flex;flex-direction:column;align-items:center;gap:3px;padding:9px 2px 8px;cursor:pointer;
  background:transparent;border:0;color:var(--sf-head);font:var(--fs-body) var(--sf-font);}
#hub .hub-tab .hn-ic{font-size:20px;line-height:1;}
#hub .hub-tab.active{color:var(--cyan);}
#hub .hub-tab.active .hn-ic{text-shadow:0 0 8px rgba(53,214,230,.6);}

/* corporation cabinet — cross-session alliance management (mock, see docs/corporation-ui.md) */
#corp{position:fixed;inset:0;z-index:60;display:none;align-items:center;justify-content:center;
  background:rgba(2,8,11,.72);padding:16px;}
#corp .corpbox{width:min(760px,96vw);max-height:92vh;display:flex;flex-direction:column;
  background:var(--glass);border:1px solid var(--line-hi);border-radius:14px;overflow:hidden;
  box-shadow:0 0 44px rgba(0,0,0,.65),inset 0 0 40px rgba(40,200,210,.05);}
#corp .corphd{padding:16px 18px 12px;border-bottom:1px solid var(--line);}
#corp .chrow{display:flex;align-items:center;gap:12px;}
#corp .cemblem{width:40px;height:40px;display:grid;place-items:center;flex:none;font-size:22px;color:var(--cyan);
  border:1px solid var(--line-hi);border-radius:9px;background:rgba(53,214,230,.08);box-shadow:0 0 12px rgba(53,214,230,.15);}
#corp .cident{flex:1;min-width:0;}
/* Длинное имя обрезается многоточием, а не переносится: перенос гнал шапку вниз и
   отъедал у сетки вкладок целую строку экрана. */
#corp .cident>b{display:block;font-size:17px;color:var(--ink);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
#corp .ctag{color:var(--cyan);font-size:var(--fs-body);}
#corp .cmotto{color:var(--dim);font-size:var(--fs-caption);margin-top:2px;font-style:italic;}
#corp .cx{flex:none;width:32px;height:32px;border-radius:8px;font-size:14px;}
#corp .csub{display:block;margin-top:3px;color:var(--dim);font-size:var(--fs-caption);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
/* Плашка очков корпорации — то самое число, ради которого её и качают. */
#corp .cpoints{flex:none;text-align:center;padding:6px 12px;border:1px solid var(--line-hi);border-radius:10px;}
#corp .cpoints b{display:block;color:var(--cyan);font-size:17px;line-height:1.1;}
#corp .cpoints span{color:var(--dim);font-size:var(--fs-caption);}
/* Corporation tabs stay visible in a wrapping grid on every viewport. */
#corp .corptabs{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:10px;
  border-bottom:1px solid var(--line);}
#corp .ctab{display:flex;align-items:center;justify-content:center;gap:6px;min-height:40px;padding:7px 6px;
  border:1px solid var(--line);border-radius:10px;background:rgba(255,255,255,.02);
  color:var(--dim);font:600 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;cursor:pointer;white-space:nowrap;}
#corp .ctab i{font-style:normal;font-size:var(--fs-body);opacity:.85;}
#corp .ctab.on{color:var(--cyan);border-color:var(--cyan);background:rgba(53,214,230,.12);}
#corp .corpbody{padding:16px 18px;overflow-y:auto;}
#corp .ccols{display:flex;gap:14px;flex-wrap:wrap;}
#corp .ccard{flex:1;min-width:230px;border:1px solid var(--line);border-radius:10px;padding:12px 14px;}
#corp .ccard h4{margin:0 0 8px;color:var(--cyan);font-size:var(--fs-caption);}
#corp .clist{margin:0;padding-left:16px;color:var(--ink);font-size:var(--fs-body);line-height:1.7;}
#corp .chint{margin:10px 0 0;color:var(--dim);font-size:var(--fs-caption);line-height:1.5;font-style:italic;}
#corp .cwarn{margin:0 0 14px;padding:9px 12px;border:1px solid var(--amber);border-radius:8px;
  background:rgba(255,180,58,.08);color:var(--amber);font-size:var(--fs-body);}
#corp .cline{display:flex;justify-content:space-between;gap:10px;padding:5px 0;border-bottom:1px dashed var(--line);font-size:var(--fs-body);}
#corp .cline:last-child{border-bottom:none;}
#corp .cline em{font-style:normal;}
#corp .up{color:var(--up);}
#corp .dn{color:var(--dn);}
#corp .cwhen{color:var(--dim);font-weight:400;font-size:var(--fs-caption);}
#corp .ctable{display:flex;flex-direction:column;gap:6px;}
#corp .crow2{display:flex;align-items:center;gap:10px;padding:9px 11px;border:1px solid var(--line);border-radius:8px;
  font-size:var(--fs-body);flex-wrap:wrap;}
#corp .crow2.me{border-color:var(--cyan-dim);background:rgba(53,214,230,.06);}
#corp .cdot{width:9px;height:9px;border-radius:50%;flex:none;background:currentColor;box-shadow:0 0 7px currentColor;}
#corp .cnm{flex:1;min-width:120px;color:var(--ink);}
#corp .cnm i{color:var(--cyan);font-style:normal;font-size:var(--fs-caption);}
/* Карточка участника: имя и роль сверху, управление — отдельной строкой под ними
   (в один ряд на телефоне кнопки уезжали за край и до них было не дотянуться). */
#corp .cmemb{border:1px solid var(--line);border-radius:10px;padding:10px 12px;
  background:rgba(255,255,255,.02);font-size:var(--fs-body);}
#corp .cmemb.me{border-color:var(--cyan-dim);background:rgba(53,214,230,.06);}
#corp .cm-top{display:flex;align-items:center;gap:10px;}
#corp .cm-role{flex:none;padding:2px 9px;border:1px solid var(--line-hi);border-radius:999px;
  color:var(--dim);font-size:var(--fs-caption);}
#corp .cmemb.me .cm-role{border-color:var(--cyan-dim);color:var(--cyan);}
#corp .cm-act{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px;}
/* Плитки «Штаба» — четыре числа, ради которых экран и открывают. */
#corp .ctab:last-child:nth-child(7){grid-column:1 / -1;}
@media(max-width:600px){#corp .corptabs{grid-template-columns:repeat(2,1fr);}}
#corp .cbuild-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;}
#corp .cbuild-summary{display:flex;flex-wrap:wrap;gap:10px 18px;color:var(--cyan);padding:12px 0;}
#corp .cbuild-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:12px;}
#corp .cbuild-card{min-width:0;border:1px solid var(--line);border-radius:10px;padding:14px;display:flex;flex-direction:column;}
#corp .cbuild-card header{display:flex;flex-direction:column;gap:6px;color:var(--cyan);}
#corp .cbuild-card header span,#corp .cbuild-effects small{color:var(--dim);font-size:var(--fs-caption);}
#corp .cbuild-effects{display:flex;flex-direction:column;gap:4px;margin:8px 0;}
#corp .cbuild-card button{margin-top:auto;min-height:44px;}
#corp .cbuild-card button:disabled{opacity:.45;cursor:default;}
#corp .cbuild-queue{display:flex;flex-direction:column;gap:10px;border:1px solid var(--cyan);border-radius:10px;padding:14px;margin:12px 0;}
#corp .cbuild-queue progress{width:100%;height:10px;accent-color:var(--cyan);}
#corp .chq-tiles{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin-bottom:6px;}
#corp .chq-tile{border:1px solid var(--line);border-radius:10px;padding:10px 12px;
  background:rgba(255,255,255,.02);}
#corp .chq-tile b{display:block;color:var(--cyan);font-size:19px;line-height:1.2;}
#corp .chq-tile span{color:var(--dim);font-size:var(--fs-caption);}
/* Витрина наград: три кубка, тап по любому открывает общий список. */
#corp .chq-cups{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;}
#corp .chq-cup{display:flex;flex-direction:column;align-items:center;gap:6px;padding:12px 6px;
  border:1px dashed var(--line-hi);border-radius:12px;background:transparent;cursor:pointer;
  color:var(--dim);font:600 var(--fs-caption) var(--sf-font);font-variant-numeric:tabular-nums;}
#corp .chq-cup i{font-style:normal;font-size:26px;line-height:1;opacity:.45;}
#corp .chq-cup span{text-align:center;line-height:1.3;}
#corp .chq-cup.on{border-style:solid;border-color:var(--amber);color:var(--ink);
  background:rgba(255,180,60,.08);}
#corp .chq-cup.on i{opacity:1;}
#corp .cmg-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px;}
#corp .cmg-head b{color:var(--cyan);font-size:var(--fs-body);}
#corp .cmg-list{display:flex;flex-direction:column;gap:8px;}
#corp .cmg-row{display:flex;align-items:center;gap:11px;width:100%;text-align:left;padding:10px 12px;
  border:1px solid var(--line);border-radius:10px;background:rgba(255,255,255,.02);cursor:pointer;
  color:var(--ink);font:400 var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
#corp .cmg-row i{font-style:normal;font-size:20px;flex:none;}
#corp .cmg-row span{flex:1;min-width:0;}
#corp .cmg-row b{display:block;color:var(--ink);font-size:var(--fs-body);}
#corp .cmg-row em{display:block;margin-top:2px;color:var(--dim);font-size:var(--fs-caption);font-style:normal;line-height:1.4;}
#corp .cmg-row u{flex:none;color:var(--dim);font-size:var(--fs-caption);text-decoration:none;}
#corp .cmg-row.off{opacity:.5;cursor:default;}
/* Строка боя: исход слева заметной плашкой — победы и поражения читаются пролистыванием. */
#corp .cbats{display:flex;flex-direction:column;gap:8px;}
#corp .cbat{display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--line);
  border-radius:10px;background:rgba(255,255,255,.02);font-size:var(--fs-body);}
#corp .cbat-v{flex:none;padding:3px 10px;border:1px solid var(--line-hi);border-radius:999px;
  font-size:var(--fs-caption);color:var(--dim);}
#corp .cbat-v.v-win{border-color:var(--cyan);color:var(--cyan);}
#corp .cbat-v.v-loss{border-color:var(--red);color:var(--red);}
#corp .cbat-f{flex:1;min-width:0;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
#corp .cinf{color:var(--grn);width:92px;text-align:right;}
#corp .cpres{color:var(--dim);width:64px;}
#corp .cman{display:flex;gap:5px;}
#corp .cbonus{flex:1;min-width:140px;color:var(--grn);}
#corp .cthreat{font-size:var(--fs-caption);padding:2px 7px;border-radius:4px;border:1px solid var(--line-hi);}
#corp .cthreat.t-low{color:var(--grn);}
#corp .cthreat.t-med{color:var(--amber);}
#corp .cthreat.t-high{color:var(--red);border-color:var(--red);}
#corp .cbtn2{padding:7px 11px;border-radius:7px;font-size:var(--fs-caption);}
#corp .cbtn2.wide{width:100%;margin-top:12px;}
#corp .cbig{display:flex;gap:14px;margin-bottom:14px;}
#corp .cbig>div{flex:1;border:1px solid var(--line);border-radius:10px;padding:12px 14px;}
#corp .cbig span{display:block;color:var(--dim);font-size:var(--fs-caption);}
#corp .cbig b{color:var(--cyan);font-size:18px;}
#corp .corpbody h4{margin:0 0 8px;color:var(--cyan);font-size:var(--fs-caption);}
#corp .cledger{margin-bottom:12px;}
#corp .cwars{display:flex;flex-direction:column;gap:10px;}
#corp .cwar{border:1px solid var(--line);border-radius:10px;padding:11px 13px;}
#corp .cwtop{display:flex;justify-content:space-between;align-items:center;}
#corp .cwtop b{color:var(--ink);}
#corp .cst{font-size:var(--fs-caption);padding:2px 8px;border-radius:4px;border:1px solid var(--line-hi);color:var(--dim);}
#corp .cst.st-active{color:var(--red);border-color:var(--red);}
#corp .cst.st-incoming{color:var(--amber);border-color:var(--amber);}
#corp .cwmid{color:var(--dim);font-size:var(--fs-caption);margin:6px 0 9px;}
#corp .cwroster{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 9px;}
#corp .cchat{display:flex;flex-direction:column;gap:8px;margin-bottom:12px;}
#corp .cmsg{border:1px solid var(--line);border-radius:8px;padding:8px 11px;font-size:var(--fs-body);}
#corp .cmsg.audit{border-style:dashed;color:var(--dim);}
#corp .cmsg b{color:var(--cyan);}
#corp .cmsg p{margin:4px 0 0;color:var(--ink);}
#corp .cpin{float:right;}
#corp .cinput{display:flex;gap:8px;}
#corp .cinput input{flex:1;padding:9px 11px;border-radius:7px;border:1px solid var(--line-hi);
  background:rgba(2,10,13,.7);color:var(--ink);font:var(--fs-body) var(--sf-font);font-variant-numeric:tabular-nums;}
#corp .cinput input:focus{outline:none;border-color:var(--cyan);}

/* === PC (mouse-driven desktop): the whole HUD at 1.5× ==========================
   The UI was sized for phones — on a monitor the 12px console text is unreadably
   small. zoom:1.5 scales every font/control coherently. Two gotchas, both handled
   here: (1) vw/vh units inside a zoomed element are ALSO scaled visually (67vw
   renders as the full screen; calc(100vh - N) overflows it), so every vw/vh used
   inside a zoomed layer is re-declared below at 1/1.5 of its base value — keep
   this list in sync when adding vw/vh rules. Для ВЫСОТЫ этой ручной поправки мало:
   зум не всегда 1.5 (лестница --pcz ниже), поэтому всё, что обязано ВЛЕЗТЬ в экран
   (докованная панель, список инструментов рейла), считает не от 66.7vh, а от --vph
   — видимой высоты окна в координатах зумленного слоя; (2) layers whose position/size is
   set in px from JS (#map canvas, #chatwin drag geometry, #pingpop / #holdtip /
   the #spotlight ring anchored to getBoundingClientRect) must stay UNZOOMED, or
   the JS px and the visual px disagree by 1.5× — they are deliberately absent
   from the zoom list. Percentages resolve against the (zoomed) parent, so they
   need no compensation — which is why the hub column below uses % and not vw. */
@media (min-width:900px) and (hover:hover) and (pointer:fine){
  /* PC HUD magnification. 1.5× on a tall monitor, but that fixed factor made the top
     bar + devline + bottom rail eat a short window (laptop with a bookmarks bar, 150%
     OS scale) until the interface clipped off the top and bottom. --pcz steps the zoom
     down with the viewport HEIGHT (ladder below) so the HUD always fits; mobile is
     untouched (this whole query is PC-gated). */
  :root{--pcz:1.5;
    /* ВИДИМАЯ высота окна, выраженная в тех же px, которыми мерит зумленный слой.
       Без неё каждое правило «влезь в экран» несло собственную копию догадки
       «100vh ÷ 1.5» (66.7vh) — и разъезжалось, как только лестница ниже ставила
       зум 1.4/1.3/1.2/1.1: при zoom:1.2 те же 66.7vh — это уже 80% экрана, и низ
       HUD уезжал под край окна (игроку кажется, что интерфейс съела панель задач).
       Считаем от живого зума, а не от «полутора». */
    --vph:calc(100dvh / var(--pcz));}
  #top,#devline,#toasts,#speedbar,#cmdbar,#rail,#side,#logwin,#tech,#steward,#battlewin,#swarm-dossier,#scipick,
  #market,#constructor,#codex,#codexhub,#intro,#recap,#goals,#pirate-intro,#playercard,
  #settings,#warprompt,#abandon,#diplo,#splitdlg,#pingmenu,#banner,#endscreen,#connect,#updbar,
  #hub,#emblempick,#corp,#setup,#testmode,#sandbox,
  /* #buildwin («Здания → Построить») в этом списке не было: окно ехало 1×, пока
     весь остальной интерфейс шёл в 1.5× — игрок видел мелкий чужой шрифт ровно в
     одном окне. Его коробка (.twbox) при этом уже была подогнана под ПК ниже, что
     и маскировало пропажу. Соседи по разметке (#tech, #steward) тут с самого начала. */
  #buildwin{zoom:var(--pcz,1.5);}
  /* vw/vh compensations (base values ÷ 1.5 — see the note above) */
  #toasts{max-width:min(61vw,520px);}
  /* rail tool list: cap at ~7 items and scroll; the sticky ▲/▾ ticks (not buttons)
     hint that the list scrolls both ways */
  /* Список растёт ВВЕРХ от нижнего угла, поэтому его потолок — видимое окно минус
     шапка с devline (--tbh + 28) и минус собственный низ рейла (14 отступ + 44
     кнопка-гамбургер + 8 зазор) и те же 14px воздуха: --tbh + 108. Прежние «-120px»
     этой чехарды не знали и на низком окне (1280×600, зум 1.2) сажали список на
     devline — те же 9px «интерфейс уехал», что и у панели справа. */
  #railtools{max-height:min(330px,calc(var(--vph) - var(--tbh) - 108px));}
  #railtools::before,#railtools::after{display:block;position:sticky;z-index:1;flex:0 0 auto;
    text-align:center;font-size:var(--fs-caption);line-height:1;padding:1px 0;color:var(--dim);
    pointer-events:none;}
  #railtools::before{content:'▲';top:-6px;background:linear-gradient(180deg,rgba(3,12,16,.95) 55%,transparent);}
  #railtools::after{content:'▼';bottom:-6px;background:linear-gradient(0deg,rgba(3,12,16,.95) 55%,transparent);}
  /* ONB-7 goals checklist. The phone anchor (top:52px, right edge) is wrong on PC twice
     over: 52px is INSIDE the 84px top bar, and the right edge is where the sector panel
     docks — the box sat on top of both. Park it in the free left column instead: flush
     under the devline, and pushed past the tool rail (left:10px + a 50px-wide tool list)
     so the rail menu stays uncovered when it is OPEN. The clearance is horizontal on
     purpose — the rail grows UP from the bottom corner and on a short window its tool
     list reaches the devline, so no vertical anchor can stay clear of it. */
  #goals{top:calc(var(--tbh) + 28px);right:auto;left:70px;max-width:min(230px,40vw);}
  /* content windows widen to ~80% of the screen (53.4vw layout × zoom 1.5) — the
     console windows outgrew their phone-sized boxes (long RU copy overflowed) */
  #codex .cxbox{width:53.4vw;max-height:56vh;}
  #codexhub .chbox{width:53.4vw;max-height:57vh;}
  #intro .inbox{width:min(560px,61vw);max-height:28vh;}
  #recap .rcbox{width:min(440px,62.5vw);max-height:57vh;}
  #playercard .pcbox{width:min(380px,61vw);max-height:57vh;}
  #settings .setbox{width:min(380px,61vw);max-height:57vh;}
  #warprompt .wpbox{width:min(360px,61vw);}
  #diplo .dpbox{width:53.4vw;max-height:58.5vh;}
  .dp-convo{height:min(41vh,440px);}
  #splitdlg .sbox{width:min(440px,62.5vw);max-height:56vh;}
  #logwin .lwbox{width:53.4vw;max-height:46.5vh;}
  #tech .twbox,#steward .twbox,#buildwin .twbox{width:53.4vw;max-height:54.5vh;}
  #scipick .twbox{width:53.4vw;max-height:58.5vh;}
  /* Persistent intelligence stays beside the map and never intercepts map input
     outside its own box. Its height follows the desktop HUD's actual zoom. */
  /* Приколото в ПРАВОМ столбце (заказ владельца 2026-09-23); свёрнутое — одна шапка со
     сводкой. В голографическом интерфейсе (единственный на ПК) карточка выбранного плавает
     у объекта и столбец свободен. Без него карточка встаёт в тот же правый столбец — тогда
     досье уступает ей место (body.sheet-open) и возвращается в том виде, в каком его оставили. */
  #swarm-dossier.pinned{inset:auto;right:12px;top:calc(var(--tbh) + 28px);padding:0;z-index:18;
    width:min(300px,24vw);background:none;backdrop-filter:none;align-items:stretch;justify-content:stretch;}
  #swarm-dossier.pinned .twbox{width:100%;height:auto;max-height:calc(var(--vph) - var(--tbh) - 150px);
    padding:0;border-right:1px solid var(--cyan);border-radius:12px;animation:none;}
  body.sheet-open:not(.holo-ui) #swarm-dossier.pinned{display:none;}
  #swarm-dossier.pinned #swarm-dossier-close{display:none;}
  #swarm-dossier.pinned .sd-fold{cursor:pointer;}
  #swarm-dossier.pinned.folded .sd-badge{display:block;}
  #swarm-dossier.pinned .sd-chev{display:inline-block;align-self:center;width:8px;height:8px;
    border-right:1.5px solid var(--cyan);border-bottom:1.5px solid var(--cyan);transform:rotate(45deg);
    transition:transform .15s ease;}
  #swarm-dossier.pinned.folded .sd-chev{transform:rotate(-45deg);}
  #swarm-dossier.pinned.folded #swarm-dossier-body{display:none;}
  #swarm-dossier.pinned .swarm-sync{display:inline-flex;align-items:center;gap:6px;visibility:hidden;
    color:var(--cyan);font-size:var(--fs-caption);font-weight:400;white-space:nowrap;}
  #swarm-dossier.pinned .swarm-sync::before{content:'';width:11px;height:11px;flex:none;
    border:1px solid var(--cyan-dim);border-top-color:var(--cyan);border-right-color:var(--cyan);border-radius:50%;}
  #swarm-dossier.pinned.updating .swarm-sync{visibility:visible;}
  #swarm-dossier.pinned.updating.scan-motion .swarm-sync::before{animation:swarm-intel-scan .7s linear infinite;}

  #market .mkbox{width:53.4vw;max-height:54.5vh;}
  #trader .trbox{width:40vw;max-height:60vh;}
  #ally .albox{width:40vw;max-height:60vh;}
  #constructor .cnbox{width:53.4vw;max-height:60vh;}
  #endscreen .es-box{width:min(440px,62.5vw);max-height:61vh;}
  #connect .cbox,#connect .cwrap{width:min(520px,62.5vw);}
  #connect .mlist{max-height:30.5vh;}
  #connect .ccrest .wm{font-size:clamp(20px,4.33vw,26px);letter-spacing:clamp(3px,1.33vw,8px);}
  #connect .ccrest .wtag{letter-spacing:clamp(2px,.93vw,5px);}
  /* skirmish setup on PC: two card-columns — the match (map choice, start world on the
     map, pace) | the sides (your house, council, rivals) — instead of one narrow scrolling
     stack. The map grows into the free height; each column scrolls on its own; the title
     and the button row never leave the screen (UIX-16.1). */
  #setup .sbox{width:min(1080px,62vw);height:auto;max-height:61vh;padding:18px;
    border:1px solid var(--sf-panel-edge);border-radius:18px;box-shadow:var(--sf-shadow);}
  #setup .spane{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);grid-template-rows:minmax(0,1fr);
    gap:16px;overflow:hidden;}
  #setup .scol{display:flex;flex-direction:column;gap:12px;min-height:0;overflow-y:auto;border:1px solid var(--sf-edge);
    border-radius:14px;padding:16px 18px;background:var(--sf-card-off);}
  #setup .smap{flex:1 1 0;height:auto;min-height:220px;}
  #setup .sgo{flex:0 1 340px;margin-left:auto;}
  #updbar{width:min(440px,calc(66.7vw - 20px));}
  #testmode .tmbox{width:min(620px,64vw);max-height:61vh;}
  #sandbox .sbx-box-w{width:min(460px,44vw);max-height:61vh;}
  #emblempick .ep-box{width:min(340px,61vw);}
  #corp .corpbox{width:53.4vw;max-height:61vh;}
  #railtools #rail-settings,#railtools #rail-exit{display:grid;}
  /* speedbar on PC: exit (⌂) lives in the rail and ▶▶ is dropped; the multiplier set
     swaps to ×1/×1800/×3600/×7200. (The whole bar's show/hide rides the dev toggle in main.ts.) */
  .spd .spd-pc-hide{display:none;}
  .spd .spd-mult-legacy{display:none;}
  .spd .spd-mult-pc{display:contents;}
  /* забег (правило 6): ⌂ на ПК спрятан, и черте перед ним разделять нечего */
  .spd.spd-run .sep{display:none;}
  /* base (portrait) bottom-sheet panel + the bars it lifts (замер --sheeth, 22.5vh —
     фолбэк: третья копия той же догадки, из-за которой дыра между рядом и листом
     вылезала «иногда» — на конкретной раскладке) */
  #side{max-height:22.5vh;}
  body.sheet-open #cmdbar,body.sheet-open #speedbar{bottom:calc(var(--sheeth,22.5vh) + 12px);}
  #fps{top:120px;}
  /* PC: the docked dossier pane is retired — the dossier follows the cursor as a
     translucent tooltip instead (#objtip, filled/positioned by main.ts). The tooltip
     is deliberately NOT in the zoom list (JS places it at pointer coords, and zoom
     would double them) — its type is therefore sized at 1.5× directly. */
  #side .pdesc{display:none;}
  /* Подсказка наведения выше плавающих окон (40) и оверлеев панелей (60): иначе плитка в окне
     флота открывала её ПОД самим окном (плейтест 2026-09-26). */
  #objtip{position:fixed;left:0;top:0;z-index:61;display:none;pointer-events:none;opacity:.8;
    width:max-content;max-width:min(460px,32vw);padding:12px 15px;
    background:rgba(3,14,18,.95);border:1px solid var(--line-hi);border-radius:9px;
    box-shadow:0 6px 24px rgba(0,0,0,.55),inset 0 0 0 1px rgba(53,214,230,.06);}
  #objtip .pd-title{font-size:18px;font-weight:700;color:#eafffb;
    margin-bottom:8px;padding-bottom:7px;border-bottom:1px solid var(--line);}
  #objtip .pd-title:last-child{margin-bottom:0;padding-bottom:0;border-bottom:none;}
  #objtip .pd-body{font-size:16px;line-height:1.55;color:#9fc9c4;}
  #objtip .hl{font-style:normal;font-weight:700;color:var(--amber);text-shadow:0 0 7px rgba(255,180,58,.35);}
  /* main menu (hub): don't stretch the console across the whole monitor — a
     centred column at 80% of the screen; the hub's backdrop still fills it all */
  #hub .hub-banner,#hub .hub-id,#hub .hub-body,#hub .hub-note,#hub .hub-nav{
    width:80%;margin-left:auto;margin-right:auto;
    border-left:1px solid var(--line-hi);border-right:1px solid var(--line-hi);}
}
/* --pcz ladder: shrink the PC HUD magnification as the window gets shorter so the top
   bar, devline and bottom rail stop clipping the interface off the top and bottom edges.
   Same source order = later (smaller max-height) match wins; 1.5× is kept for tall
   monitors. PC-gated, so mobile/touch layouts never see it. */
@media (min-width:900px) and (hover:hover) and (pointer:fine) and (max-height:859px){:root{--pcz:1.4;}}
@media (min-width:900px) and (hover:hover) and (pointer:fine) and (max-height:759px){:root{--pcz:1.3;}}
@media (min-width:900px) and (hover:hover) and (pointer:fine) and (max-height:679px){:root{--pcz:1.2;}}
@media (min-width:900px) and (hover:hover) and (pointer:fine) and (max-height:599px){:root{--pcz:1.1;}}
/* the right-dock panel layout (the ≥900px landscape query above) re-stated at
   vw/vh ÷ 1.5 for the zoomed PC HUD — those base rules would otherwise scale
   to 60vw-wide panels and off-screen heights */
@media (min-width:900px) and (hover:hover) and (pointer:fine) and (orientation:landscape){
  /* Панель докована сверху (top: --tbh + 28px), поэтому её потолок — ровно остаток
     ВИДИМОГО окна под шапкой и devline, минус те же 14px воздуха, что у нижнего ряда.
     Прежняя формула (66.7vh - 88px) вычитала «на глазок» 88px вместо реальных 112 и
     считала зум всегда полуторным: на 1920×935 панель уезжала на 36px под нижний край
     окна, унося с собой конец очереди стройки (и подсвеченную цель обучения). */
  #side{width:min(380px,26.7vw);max-height:calc(var(--vph) - var(--tbh) - 42px);}
  #cmdbar{left:calc((100% - min(380px,26.7vw)) / 2);}
  /* time controls hug the right edge — clear of the (now shorter) sector panel and
     of the fleet command bar centred over the map */
  #speedbar,body.sheet-open #speedbar{right:14px;}
  body.sheet-open #cmdbar,body.sheet-open #speedbar{bottom:14px;}
}
/* Плотная подача секторной панели на ПК — единственная: тесные отступы, мельче
   чипы/строки/плитки, подпись шапки в строку с именем мира. Раньше это жило под
   тумблером «Компактный режим меню» (класс body.compact-panel, выкл по умолчанию);
   тумблер снят, правила стали обычной ПК-раскладкой. Чистый рестайл — разметка и
   поведение панели не при чём. */
@media (min-width:900px) and (hover:hover) and (pointer:fine){
  #side .pscroll{padding:8px 10px;}
  #side .phead{gap:8px;margin:0 0 6px;padding-bottom:6px;}
  #side .phead .pflag{width:12px;height:12px;}
  #side .ptitle{display:flex;align-items:baseline;gap:8px;min-width:0;}
  #side .ptitle b{display:inline;font-size:var(--fs-body);flex:0 0 auto;}
  #side .ptitle span{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;
    white-space:nowrap;font-size:var(--fs-caption);}
  #side .pclose{width:22px;height:22px;font-size:var(--fs-caption);}
  #side .pstats{gap:5px;margin:2px 0 3px;}
  #side .pstats span{padding:2px 7px;font-size:var(--fs-caption);}
  #side .pstats .pl{display:none;} /* icon+number chips, as mocked */
  #side .sec{margin:8px 0 4px;font-size:var(--fs-caption);padding-bottom:3px;}
  #side .row{margin:2px 0;}
  #side .asset-row{gap:6px;margin:3px 0;min-height:20px;padding:3px 7px;}
  #side .asset-row b{min-width:80px;font-size:var(--fs-caption);}
  #side .bicon{width:17px;height:17px;font-size:var(--fs-caption);}
  #side button.b{padding:3px 8px;font-size:var(--fs-caption);}
  #side .ptabs{gap:5px;margin:7px 0 3px;top:-8px;padding-top:8px;margin-top:-8px;}
  #side .ptab{padding:4px 8px;}
  #side .ptiles{gap:5px;margin:3px 0 6px;}
  #side .ptile{min-width:46px;min-height:40px;padding:4px 5px;}
  #side .ptile .pt-ic{font-size:15px;}
  #side .conveyor{margin:4px 0 6px;padding:6px;}
  #side .hint{font-size:var(--fs-caption);margin-top:6px;}
}
`;

/** Все листы одной строкой: платформенная цель пишет их файлом, остальные — инлайном. */
const allCss = () =>
  `${cursorCss()}\n${heatPointers(
    `${css}\n${holographicCss}\n${bridgeShellCss}\n${mobileConsoleCss}\n${shipArtCss}\n${heroCardsCss}\n${mobileStrategyCss}\n${sectorZeroCss}`,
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

const page = (js, entry = 'sector-zero', external = false) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<style>html{background:#02080e}</style>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#061318"/><rect x="9" y="9" width="14" height="14" rx="2" transform="rotate(45 16 16)" fill="none" stroke="#35d6e6" stroke-width="2.5"/></svg>')}">
<title>${entry === 'sector-zero' ? 'Sector Zero' : 'Void Dominion — Sector Command'}</title>${external ? `${SDK_LOADER}\n<link rel="stylesheet" href="assets/app.css">` : `<style>${allCss()}</style>`}</head>
<body data-entry="${entry}" class="app-booting">
<section id="startup-error" hidden role="alert" aria-labelledby="startup-title">
  <h1 id="startup-title" data-i18n="startup.failed.title"></h1>
  <p data-i18n="startup.failed.body"></p>
  <code id="startup-code"></code>
  <button id="startup-retry" type="button" data-i18n="startup.retry"></button>
</section>
<div id="dev-badge" data-i18n="dev-notice.badge"></div>
<dialog id="dev-notice" aria-labelledby="dev-notice-title" aria-describedby="dev-notice-body">
  <h2 id="dev-notice-title" data-i18n="dev-notice.title"></h2>
  <p id="dev-notice-body" data-i18n="dev-notice.body"></p>
  <button id="dev-notice-ack" type="button" data-i18n="dev-notice.ack"></button>
</dialog>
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
<nav class="holo-nav" data-i18n-aria="hud.map"><button id="holo-tech" type="button" data-i18n="rail.tech.title"></button><button id="holo-constructor" type="button" data-i18n="rail.constructor.label"></button></nav>
<div id="devline"><span id="devline-head"></span><span id="devline-status"></span></div>
<!-- панель задач забега: открывается чипом «Задачи» на строке статуса (missionView.ts) -->
<div id="missionpanel" role="dialog" data-i18n-aria="hud.missions.title" hidden></div>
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
    <button id="rail-msgs">✉<span class="rlbl" data-i18n="rail.msgs.title"></span><b id="msgbadge" class="railbadge" style="display:none"></b></button>
    <button id="rail-pings" data-i18n-title="rail.pings.title">📍<span class="rlbl" data-i18n="rail.pings.label"></span></button>
    <button id="rail-tech" data-i18n-title="rail.tech.title">⚛<span class="rlbl" data-i18n="rail.tech.label"></span></button>
    <button id="rail-constructor" data-i18n-title="rail.constructor.title">⚒<span class="rlbl" data-i18n="rail.constructor.label"></span></button>
    <button id="rail-steward" data-i18n-title="rail.steward.title">😴<span class="rlbl" data-i18n="steward.name"></span></button>
    <button id="rail-market">⇄<span class="rlbl" data-i18n="rail.market.label"></span></button>
    <!-- Торговец экспедиции («живой курс»): только в забеге с торговцем, видимость — кадр main.ts -->
    <button id="rail-trader" type="button" data-i18n-title="rail.trader.title" style="display:none">⚖<span class="rlbl" data-i18n="rail.trader.label"></span></button>
    <button id="railcorp">⬢<span class="rlbl" data-i18n="rail.corp.title"></span></button>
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
<div id="logwin"><div class="lwbox"><div class="lw-head"><b data-i18n="win.log.title"></b><button class="lw-recap" id="lw-recap" type="button" data-i18n-title="win.log.recap">🛰</button><button class="lw-close btn-x">✕</button></div><div id="log"></div></div></div>
<!-- technologies window — content rendered by renderTech() in main.ts -->
<div id="tech"><div class="twbox"><div class="lw-head"><b data-i18n="win.tech.title"></b><button class="tw-close btn-x" data-i18n-aria="card.close">✕</button></div><div id="techbody"></div></div></div>
<div id="buildwin"><div class="twbox"><div class="lw-head"><b data-i18n="win.build.title"></b><button class="tw-close btn-x" data-i18n-aria="card.close">✕</button></div><div id="buildwinbody"></div></div></div>
<!-- steward («Хранитель») window — content rendered by renderSteward() in main.ts -->
<div id="steward"><div class="twbox"><div class="lw-head"><b data-i18n="win.steward.title"></b><button class="tw-close btn-x" data-i18n-aria="card.close">✕</button></div><div id="stewardbody"></div></div></div>
<!-- окно боя: открывается тапом по значку боя на карте (battleScreen.ts) -->
<div id="battlewin"><div class="twbox"><div class="lw-head"><div id="battlewinhead" class="bw-hd"><b data-i18n="battle.win.head"></b></div><button class="tw-close btn-x" data-i18n-aria="card.close">✕</button></div><div id="battlewinbody"></div></div></div>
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
<!-- constructor («Производство») — unified order screen; whole box rendered by renderConstructor() -->
<div id="constructor"></div>
<aside id="side"></aside>
<div id="toasts"></div>
<div id="speedbar" class="spd">
  <!-- time controls. PC: shown only via the developer «speed control» toggle (whole
       bar hidden otherwise); ⌂/▶▶ are PC-hidden (exit lives in the rail). Mobile is
       frozen: keeps ⌂/▶▶ and the legacy ×1/×10/×50/×100 chips; PC swaps in ×1/×1800/×3600/×7200
       (data-mult = real wall-clock multiplier: 1800=½h·s, 3600=1h·s, 7200=2h·s). One notation
       «×N» everywhere, N = the real multiplier (UIX-5.2): the PC chips used to read 30×/60×/120×,
       which looked close to the phone's ×100 while running 18–72 times faster. -->
  <span id="spd-ctl"><button id="spd-pause" data-speed="0" data-i18n-title="hud.run.pause" data-i18n-aria="hud.run.pause">‖</button><button id="spd-play" data-speed="1" class="on">▶</button><button id="spd-fast" class="spd-pc-hide" data-speed="3">▶▶</button><!--dev-only--><button id="spd-dev" type="button" data-speed="0" hidden>▶▶▶</button><!--/dev-only--><span class="spddiv"></span><span class="spd-mult-legacy"><button class="spdmini" data-mult="1" data-i18n-title="speed.mult.real">×1</button><button class="spdmini" data-mult="10">×10</button><button class="spdmini" data-mult="50">×50</button><button class="spdmini" data-mult="100">×100</button></span><span class="spd-mult-pc"><button class="spdmini" data-mult="1" data-i18n-title="speed.mult.real">×1</button><button class="spdmini" data-mult="1800" data-i18n-title="speed.mult.half-hour">×1800</button><button class="spdmini" data-mult="3600" data-i18n-title="speed.mult.hour">×3600</button><button class="spdmini" data-mult="7200" data-i18n-title="speed.mult.two-hours">×7200</button></span><span class="sep"></span></span>
  <!--dev-only--><span class="sep" id="restart-sep" style="display:none"></span><button id="restart" data-i18n-title="speed.restart" style="display:none">⟳</button><span class="sep"></span><!--/dev-only--><button id="tomenu" class="spd-pc-hide" data-i18n-title="speed.exit">⌂</button>
</div>
<div id="cmdbar"></div>
<div id="codex"></div>
<div id="codexhub"></div>
<div id="intro"></div>
<div id="recap"></div>
<div id="goals"></div>
<aside id="pirate-intro" hidden>
  <b class="pe-title" data-i18n="pve.pirates.title"></b>
  <button type="button" id="pirate-close" class="pe-close btn-x" data-i18n-aria="pve.pirates.hide">×</button>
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
<div id="diplo"></div>
<div id="pingpop"></div>
<!-- Всплывашка надбавок параметра флота: тап по «Атаке», «Корпусу»… (main.ts, renderStatPop) -->
<div id="statpop" role="dialog" aria-live="polite"></div>
  <div id="pingpanel"></div>
<div id="tgted"></div>
<div id="objtip"></div>
<div id="splitdlg"></div>
<div id="pingmenu"></div>
<div id="fps"></div>
<div id="banner"></div>
<div id="endscreen"></div>
<div id="connect">
  <div class="cwrap">
    <button id="clang" class="clang" type="button"></button>
    <div class="cbox">
      <div id="cwelcome">
        <div class="ccrest">
          <div class="ring"><span class="dia"></span></div>
          <div class="wm">VOID DOMINION</div>
          <div class="wtag" data-i18n="welcome.tagline"></div>
        </div>
        <p class="csub" data-i18n="welcome.sub"></p>
        <button id="cnew" class="cnew btn-main" type="button" data-i18n="welcome.new"></button>
        <div class="cdiv" data-i18n="welcome.divider"></div>
        <div class="csocial">
          <button id="cgoogle" class="csoc" type="button" data-i18n-title="welcome.google" data-i18n-aria="welcome.google">G</button>
          <button id="capple" class="csoc" type="button" data-i18n-title="welcome.apple" data-i18n-aria="welcome.apple"><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M16.4 12.9c0-2.3 1.9-3.4 2-3.4-1.1-1.6-2.8-1.8-3.4-1.8-1.5-.1-2.8.8-3.5.8s-1.8-.8-3-.8c-1.5 0-2.9.9-3.7 2.3-1.6 2.7-.4 6.8 1.1 9 .7 1.1 1.6 2.3 2.8 2.2 1.1 0 1.5-.7 2.9-.7s1.7.7 2.9.7c1.2 0 2-1.1 2.7-2.1.8-1.2 1.2-2.4 1.2-2.4s-2.3-.9-2.3-3zM14.3 6.3c.6-.8 1-1.8.9-2.9-.9 0-2 .6-2.6 1.3-.6.7-1.1 1.7-.9 2.7 1 .1 2-.5 2.6-1.1z"/></svg></button>
        </div>
        <!-- No single-player entry here: the welcome card is the pre-auth screen, and
             an unauthenticated visitor must not be able to start matches from it. The
             skirmish setup lives behind the login, in the hub. -->
        <div class="cstack">
          <button id="clogin" class="cbtn btn-second" type="button" data-i18n="welcome.login"></button>
        </div>
        <form class="authform" onsubmit="return false">
          <div id="cwlogin" class="cwlogin" style="display:none">
            <input id="cwnick" type="text" autocapitalize="off" autocomplete="username" spellcheck="false" maxlength="24" data-i18n-ph="welcome.nick.ph">
            <button id="cwgo" class="cbtn btn-second" type="button" data-i18n="welcome.go"></button>
          </div>
          <div id="cwpassrow" class="cwlogin" style="display:none">
            <input id="cwpass" type="password" autocomplete="current-password" maxlength="128" data-i18n-ph="welcome.pass.ph">
          </div>
        </form>
      </div>
      <div id="cregister" style="display:none">
        <button id="crback" class="cback btn-quiet" type="button" data-i18n="welcome.back"></button>
        <div class="ctitle"><span class="dia"></span><b data-i18n="welcome.register.title"></b></div>
        <p class="csub" data-i18n="welcome.register.sub"></p>
        <form class="authform" onsubmit="return false">
          <label class="cfield"><span data-i18n="welcome.register.nick"></span>
            <input id="crnick" type="text" autocapitalize="off" autocomplete="username" spellcheck="false" maxlength="24" data-i18n-ph="welcome.nick.ph">
          </label>
          <label class="cfield"><span data-i18n="welcome.register.mail"></span>
            <input id="crmail" type="email" autocapitalize="off" autocomplete="email" spellcheck="false" maxlength="254" placeholder="you@mail.com">
          </label>
          <label class="cfield"><span data-i18n="welcome.register.pass"></span>
            <input id="crpass" type="password" autocomplete="new-password" maxlength="128" data-i18n-ph="welcome.pass.min.ph">
          </label>
          <label class="cfield"><span data-i18n="welcome.register.pass2"></span>
            <input id="crpass2" type="password" autocomplete="new-password" maxlength="128" data-i18n-ph="welcome.pass.again.ph">
          </label>
        </form>
        <div class="crow">
          <button id="crgo" class="cbtn btn-main" type="button" data-i18n="welcome.register.go"></button>
        </div>
        <button id="crrecover" class="clink btn-quiet" type="button" data-i18n="welcome.register.recover"></button>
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
        <form class="authform" onsubmit="return false">
          <!-- Hidden username: a password form without one leaves the manager unable to
               tell WHICH account the new password belongs to (Chrome: «Password forms
               should have (optionally hidden) username fields»). Filled from the saved
               callsign at reset time; never submitted anywhere. -->
          <input id="cresetuser" type="text" autocomplete="username" hidden aria-hidden="true" tabindex="-1">
          <label class="cfield"><span data-i18n="welcome.reset.pass"></span>
            <input id="cresetpass" type="password" autocomplete="new-password" maxlength="128" data-i18n-ph="welcome.pass.min.ph">
          </label>
          <label class="cfield"><span data-i18n="welcome.reset.pass2"></span>
            <input id="cresetpass2" type="password" autocomplete="new-password" maxlength="128" data-i18n-ph="welcome.pass.again.ph">
          </label>
        </form>
        <div class="crow">
          <button id="cresetgo" class="cbtn btn-main" type="button" data-i18n="welcome.reset.go"></button>
        </div>
      </div>
      <div id="cbrowse" style="display:none">
        <button id="cback" class="cback btn-quiet" type="button" data-i18n="welcome.back"></button>
        <div class="ctitle"><span class="dia"></span><b data-i18n="welcome.browse.title"></b></div>
        <p class="csub" data-i18n="welcome.browse.sub"></p>
        <label class="cfield"><span data-i18n="welcome.browse.server"></span>
          <input id="csrv" type="text" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="wss://… or ws://host:8788">
        </label>
        <form class="authform" onsubmit="return false">
          <label class="cfield"><span data-i18n="welcome.browse.nick"></span>
            <input id="cnick" type="text" autocapitalize="off" autocomplete="username" spellcheck="false" maxlength="24" data-i18n-ph="welcome.nick.ph">
          </label>
          <label class="cfield" id="cpassrow" style="display:none"><span data-i18n="welcome.browse.pass"></span>
            <input id="cpass" type="password" autocomplete="current-password" maxlength="128" data-i18n-ph="welcome.pass.ph">
          </label>
        </form>
        <div class="crow">
          <button id="cgo" class="cbtn btn-second" type="button" data-i18n="welcome.browse.go"></button>
        </div>
        <div class="mtabs">
          <button class="mtab active" data-tab="available" data-i18n="welcome.browse.tab.available"></button>
          <button class="mtab" data-tab="active" data-i18n="welcome.browse.tab.active"></button>
          <button class="mtab" data-tab="archived" data-i18n="welcome.browse.tab.archived"></button>
        </div>
        <div id="mfilter" class="mfilter" style="display:none">
          <div class="mfrow">
            <span class="mflabel" data-i18n="browser.filter.mode"></span>
            <div class="mfseg" id="mf-mode">
              <button class="mfbtn active" type="button" data-mode="all" data-i18n="browser.filter.all"></button>
              <button class="mfbtn" type="button" data-mode="pvp" data-i18n="browser.mode.pvp"></button>
              <button class="mfbtn" type="button" data-mode="pve" data-i18n="browser.mode.pve"></button>
            </div>
          </div>
          <div class="mfrow">
            <span class="mflabel" data-i18n="browser.filter.map"></span>
            <div class="mfdrop">
              <button class="mfbtn mfwide" type="button" id="mf-map"></button>
              <div class="mfmenu" id="mf-maps" style="display:none"></div>
            </div>
          </div>
          <div class="mfrow">
            <span class="mflabel" data-i18n="browser.filter.players"></span>
            <input id="mf-min" class="mfrange" type="range" min="0" max="0" value="0">
            <input id="mf-max" class="mfrange" type="range" min="0" max="0" value="0">
            <span class="mfval" id="mf-range"></span>
          </div>
        </div>
        <div id="match-create" class="mfilter" style="display:none">
          <label for="match-create-map" data-i18n="setup.map"></label>
          <select id="match-create-map" class="inp">
            <option value="duel-1" data-i18n="setup.map.duel-1"></option>
            <option value="ffa-4" data-i18n="setup.map.ffa-4"></option>
            <option value="team-2v2" data-i18n="setup.map.team-2v2"></option>
            <option value="team-3v3" data-i18n="setup.map.team-3v3"></option>
            <option value="ffa-20" data-i18n="setup.map.ffa-20"></option>
            <option value="ffa-50" data-i18n="setup.map.ffa-50"></option>
          </select>
          <button id="match-create-go" type="button" class="mbtn btn-main" data-i18n="setup.network.create"></button>
        </div>
        <div id="mlist" class="mlist"></div>
      </div>
      <div id="cstatus" class="cstat"></div>
    </div>
    <button id="cupd" class="cupd" type="button" style="display:none" data-i18n="welcome.update-check"></button>
    <div id="cver" class="cver"></div>
    <!-- DEV TEST MODE — remove this button (and the #testmode block + CSS + main.ts hook) to cut the feature -->
    <!--dev-only--><button id="ctest" class="cbtn tm-open" data-i18n="welcome.testmode"></button><!--/dev-only-->
    <!-- /DEV TEST MODE -->
    <div class="cfoot">
      <a id="cl-imprint" data-i18n="welcome.imprint"></a>
      <a id="cl-terms" data-i18n="welcome.terms"></a>
      <a id="cl-privacy" data-i18n="welcome.privacy"></a>
      <a id="cl-support" data-i18n="welcome.support"></a>
    </div>
  </div>
</div>
<!-- in-app APK update (APK only; dormant in the browser — driven by updater.ts).
     A GLOBAL fixed banner so it is seen from ANY screen — welcome, hub, or mid-match:
     the returning-player path lands in the hub and never visits #connect, which is
     where this used to live (and why players never saw their updates). -->
<div id="updbar">
  <div class="ub-t"><span data-i18n="upd.available"></span> <b id="ub-ver"></b></div>
  <div class="ub-row">
    <a id="ub-go" class="ub-go" href="#" rel="noopener" data-i18n="upd.go"></a>
    <button id="ub-later" class="ub-later" type="button" data-i18n="upd.later"></button>
  </div>
</div>
<section id="sector-zero" aria-labelledby="sz-title"${entry === 'sector-zero' ? ' style="display:flex"' : ''}>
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
          <p id="sz-signin-row" class="sz-signin" hidden><button id="sz-signin" type="button" data-i18n="sector-zero.signin"></button><span data-i18n="sector-zero.signin.why"></span></p>
          <div class="sz-cloud-account"><span id="sz-account-name" hidden></span><button id="sz-signout" type="button" hidden data-i18n="cf.account.logout"></button><p id="sz-cloud-status" role="status" hidden></p><button id="sz-cloud-reload" type="button" hidden data-i18n="cf.cloud.reload"></button></div>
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
</section>
<div id="hub">
  <div class="hub-banner">
    <div class="hub-crest"><span class="dia"></span></div>
    <div class="hub-bt">VOID DOMINION</div>
  </div>
  <div class="hub-id">
    <button type="button" class="hub-av" id="hubav" data-i18n-title="hub.avatar.title" data-i18n-aria="hub.avatar.title">◆</button>
    <div class="hub-who">
      <div class="hub-name" id="hub-name">Командир</div>
      <div class="hub-st" data-i18n="hub.status.online"></div>
    </div>
    <div class="hub-wallet" id="hubwallet"></div>
    <button class="hub-lang" id="hub-lang" type="button"></button>
    <button class="hub-gear" id="hub-gear" type="button" data-i18n-aria="hub.tile.settings"><span class="hg-ic" aria-hidden="true">⚙</span><span class="hg-lbl" data-i18n="hub.tile.settings"></span></button>
    <button class="hub-msg" id="hub-msg" type="button" data-i18n-aria="hub.msgs.aria">✉</button>
  </div>
  <div class="hub-body">
    <div class="hub-panel" id="hp-home">
      <!-- UIX-10.1: одна главная дверь — «Продолжить» или, новичку, «Начать обучение»
           (какая из двух — decisions/hubDoor.ts); под ней режимы, у каждого строка отличия. -->
      <button id="hub-solo-continue" class="hub-door" type="button" hidden><b data-i18n="solo.save.continue"></b><span id="hub-continue-sub"></span></button>
      <p id="solo-save-status" role="status"></p>
      <!-- ONB-0 first-run offer: shown only to a not-yet-onboarded commander -->
      <div class="hub-tutor" id="onboard-nudge" style="display:none">
        <button id="ob-start" class="hub-door" type="button"><b data-i18n="hub.onboard.start"></b><span data-i18n="hub.onboard.sub"></span></button>
        <button id="ob-skip" class="ob-later" type="button" data-i18n="hub.onboard.skip"></button>
      </div>
      <div class="hub-sec" data-i18n="hub.modes"></div>
      <button id="hub-solo" class="hub-mode" type="button"><b data-i18n="hub.solo"></b><span data-i18n="hub.solo.desc"></span></button>
      <button id="hub-play" class="hub-mode" type="button"><b data-i18n="hub.play"></b><span data-i18n="hub.play.desc"></span></button>
      <button id="hub-sector-zero" class="hub-mode" type="button"><b data-i18n="sector-zero.enter"></b><span data-i18n="hub.sector-zero.desc"></span></button>
      <!-- M2.15: полигон основной игры — все области и весь каталог, старт песочницей -->
      <button id="hub-proving-ground" hidden style="display:none" class="hub-mode" type="button"><b data-i18n="hub.proving-ground"></b><span data-i18n="hub.proving-ground.desc"></span></button>
      <!-- ADDR-4: свои партии — главный экран, а не вкладка обозревателя. -->
      <div class="hub-sec" id="hub-mine-sec" data-i18n="hub.mine.section"></div>
      <div class="hm-list" id="hub-mine"></div>
      <div class="hub-sec" data-i18n="hub.digest.section"></div>
      <div class="hub-card">
        <div class="hc-ic">◷</div>
        <div><div class="hc-t" data-i18n="hub.digest.empty.title"></div><div class="hc-s" data-i18n="hub.digest.empty.sub"></div></div>
      </div>
      <div class="hub-card">
        <div class="hc-ic">✦</div>
        <div><div class="hc-t" data-i18n="hub.season.title"></div><div class="hc-s" data-i18n="hub.season.sub"></div></div>
      </div>
    </div>
    <div class="hub-panel" id="hp-meta" style="display:none"></div>
    <div class="hub-panel" id="hp-arsenal" style="display:none"><button id="arsenal-supply" class="hub-solo" type="button" data-i18n="hub.tile.supply"></button><div id="arsenal-items"></div></div>
    <div class="hub-panel" id="hp-supply" style="display:none"></div>
    <div class="hub-panel" id="hp-auction" style="display:none"></div>
    <div class="hub-panel" id="hp-rank" style="display:none"></div>
    <div class="hub-panel" id="hp-friends" style="display:none"></div>
    <div class="hub-panel" id="hp-ally" style="display:none">
      <div class="hub-empty"><span class="he-ic">⚑</span><span data-i18n="hub.ally.empty.title"></span><br><span style="font-size:var(--fs-caption);color:var(--dim)" data-i18n="hub.ally.empty.sub"></span></div>
      <button id="ccorp" class="hub-solo" type="button">⬢ <span data-i18n="hub.ally.corp"></span></button>
    </div>
    <div class="hub-panel" id="hp-more" style="display:none">
      <div class="hub-grid">
        <!-- UIX-10.1: рейтинг и друзья — из нижней панели сюда, вкладок пять вместо семи -->
        <button class="hub-tile" id="hub-rank" type="button"><span class="ht-ic">▤</span><span data-i18n="hub.nav.rank"></span></button>
        <button class="hub-tile" id="hub-friends" type="button"><span class="ht-ic">☍</span><span data-i18n="hub.nav.friends"></span></button>
        <button class="hub-tile" id="hub-meta" type="button"><span class="ht-ic">★</span><span data-i18n="hub.tile.meta"></span></button>
        <button class="hub-tile" id="hub-supply" type="button"><span class="ht-ic">⚒</span><span data-i18n="hub.tile.supply"></span></button>
        <button class="hub-tile" id="hub-auction" type="button"><span class="ht-ic">⌖</span><span data-i18n="hub.tile.auction"></span></button>
        <button class="hub-tile" id="hub-tutorial" type="button"><span class="ht-ic">◎</span><span data-i18n="hub.tile.tutorial"></span></button>
        <button class="hub-tile" id="hub-help" type="button"><span class="ht-ic">?</span><span data-i18n="hub.tile.help"></span></button>
        <button class="hub-tile" id="hub-settings" type="button"><span class="ht-ic">⚙</span><span data-i18n="hub.tile.settings"></span></button>
        <button class="hub-tile" id="hub-upd" type="button" style="display:none"><span class="ht-ic">⟳</span><span data-i18n="hub.tile.updates"></span></button>
        <button class="hub-tile" data-more="Аккаунт" type="button"><span class="ht-ic">◉</span><span data-i18n="hub.tile.account"></span></button>
        <button class="hub-tile" data-more="Сообщество" type="button"><span class="ht-ic">◍</span><span data-i18n="hub.tile.community"></span></button>
        <button class="hub-tile" data-more="Поддержка" type="button"><span class="ht-ic">⚠</span><span data-i18n="hub.tile.support"></span></button>
        <button class="hub-tile" data-more="Уведомления" type="button"><span class="ht-ic">◔</span><span data-i18n="hub.tile.notifications"></span></button>
        <button class="hub-tile" data-more="Чат" type="button"><span class="ht-ic">▭</span><span data-i18n="hub.tile.chat"></span></button>
        <button class="hub-tile wide" id="hub-logout" type="button"><span class="ht-ic">↩</span><span data-i18n="hub.tile.logout"></span></button>
      </div>
    </div>
  </div>
  <div class="hub-note" id="hub-note"></div>
  <nav class="hub-nav">
    <button class="hub-tab active" data-hub="home" type="button"><span class="hn-ic">⌂</span><span data-i18n="hub.nav.home"></span></button>
    <button class="hub-tab" data-hub="games" type="button"><span class="hn-ic">▶</span><span data-i18n="hub.nav.games"></span></button>
    <button class="hub-tab" data-hub="arsenal" type="button"><span class="hn-ic">⚔</span><span data-i18n="hub.nav.arsenal"></span></button>
    <button class="hub-tab" data-hub="ally" type="button"><span class="hn-ic">⚑</span><span data-i18n="hub.nav.ally"></span></button>
    <button class="hub-tab" data-hub="more" type="button"><span class="hn-ic">≡</span><span data-i18n="hub.nav.more"></span></button>
  </nav>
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
        <div class="sspeedsec solo-only">
          <div class="sspeedlabel" data-i18n="setup.speed.label"></div>
          <p class="sspeedhint" data-i18n="setup.speed.hint"></p>
          <div id="setupspeed" class="sspeed">
            <button class="spdchip" type="button" data-spd="1">×1</button>
            <button class="spdchip" type="button" data-spd="2">×2</button>
            <button class="spdchip" type="button" data-spd="5">×5</button>
            <button class="spdchip" type="button" data-spd="10">×10</button>
            <button class="spdchip" type="button" data-spd="50">×50</button>
            <button class="spdchip" type="button" data-spd="100">×100</button>
          </div>
        </div>
        <button id="setup-network-create" class="snetnew btn-second solo-only" type="button" data-i18n="setup.network.create"></button>
      </div>
      <div class="scol sside">
        <div id="setupfactions" class="sfactions"></div>
        <div id="setupcouncil" class="scouncilrow"></div>
        <div id="setupslots" class="sslots solo-only"></div>
        <!-- SANDBOX — setup checkbox; delete this fenced block + the #sandbox markup to cut it -->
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

// --- ADM-1: пульт администратора — ОТДЕЛЬНАЯ страница -----------------------
// Отдельный артефакт, а не вкладка в игре: то, что раздаётся игрокам, не должно
// возить в себе админскую разметку. Оформление намеренно спартанское — это
// инструмент того, кто ведёт плейтест, а не витрина.

// Only Sector Zero artifacts are produced. Rebuild from a clean output directory.
rmSync('prototype/dist', { recursive: true, force: true });
mkdirSync('prototype/dist', { recursive: true });
const devJs = await bundle(false);
const playerJs = await bundle(true);
writeFileSync('prototype/dist/sector-zero-dev.html', page(devJs));
const sectorZeroHtml = stripDevMarkup(page(playerJs));
writeFileSync('prototype/dist/sector-zero.html', sectorZeroHtml);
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
const platformCss = allCss();
writeFileSync('prototype/dist/yandex/assets/app.css', platformCss);
platformBytes += Buffer.byteLength(platformCss);
const platformIndex = stripDevMarkup(page('', 'sector-zero', true));
writeFileSync('prototype/dist/yandex/index.html', platformIndex);
platformBytes += Buffer.byteLength(platformIndex);
console.log('wrote prototype/dist/yandex/ (' + (platformBytes / 1024).toFixed(0) + ' KB unpacked)');

// Cloudflare Workers serves this hosted player build plus same-origin account APIs.
mkdirSync('prototype/dist/cloudflare', { recursive: true });
writeFileSync('prototype/dist/cloudflare/index.html', stripDevMarkup(page(await bundle(true, true))));
writeFileSync('prototype/dist/cloudflare/_headers', '/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n\n/\n  Cache-Control: no-cache\n\n/index.html\n  Cache-Control: no-cache\n');
console.log('wrote prototype/dist/cloudflare/ (Workers + D1 client)');
