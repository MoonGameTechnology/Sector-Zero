/**
 * Оверлей настроек — витрина клиентских предпочтений (REFM-22).
 *
 * Всё здесь client-only и чисто косметическое: на сервер не уходит, симуляции не
 * касается. Радарная механика (обнаружение контактов) не меняется ни при одной
 * настройке — прозрачность развёртки красит картинку, а не то, что игрок ВИДИТ.
 *
 * Модуль ничем не владеет: каждая настройка живёт там, где её читают (графика — в
 * `graphicsPrefs.ts`, цвета — в `sideColors.ts`, звук — в `sound.ts`, развёртка и метки —
 * в `main.ts`). Здесь только форма: как это показать и куда отдать изменение. Поэтому
 * разметка полностью чистая — её можно проверить, не открывая браузер.
 */
import { t } from '../../localization/runtime';
import { LOCALE_IDS, LOCALE_LABEL, type LocaleId } from '../../localization/index';
import { controlsFor } from '../../decisions/controls';
import {
  DEFAULT_PHONE_BAR,
  PHONE_PINNABLE,
  phoneItem,
  placeInBar,
  type PhoneItemId,
} from '../../decisions/phoneNav';
import { phoneIcon } from './phoneIcons';
import { esc } from './format';
import { CHAT_LANGUAGES, type TranslationTarget } from './chatTranslationPrefs';
import { PUSH_KIND_LABEL, PUSH_KINDS, type PushKind } from '../../decisions/pushNotice';
import { RATE_UNITS, RATE_WORD_KEY, type RateUnit } from '../../decisions/rateUnit';

import type { PushView } from './pushSetup';
import { matchNumberText } from '../../decisions/matchNumber';
import { BORDER_STYLES, type BorderStyle } from './borderStyle';
import { FRAME_RATES, isFrameRate, type FrameRate } from '../../decisions/frameRate';

/** Снимок всех настроек на момент отрисовки. */
export interface SettingsView {
  /** Прозрачность радарной развёртки, 0..1. */
  sweepOpacity: number;
  /** Показывать ли СВОИ метки на карте (чужие видны всегда). */
  ownPings: boolean;
  regionNames: boolean;
  glow: boolean;
  borderStyle: BorderStyle;
  /** Чёткая карта (`decisions/mapSharpness.ts`). Нет — нет и тумблера: экрану с плотностью в
   *  пиксель на точку понижать нечего. */
  mapSharp?: boolean;
  starfield: boolean;
  /** Непрерывное «дыхание» слоёв карты. Выкл замораживает их, но не прячет. */
  motion: boolean;
  /** Запрошенный режим карты и режим, выбранный при запуске, могут отличаться. */
  renderCompatibility?: boolean;
  renderCompatibilityActive?: boolean;
  renderCompatibilitySupported?: boolean;
  fps: boolean;
  frameRate: FrameRate;
  musicOn: boolean;
  effectsOn: boolean;
  soundOn: boolean;
  /** Громкость звука, 0..1. */
  volume: number;
  musicVolume: number;
  youColor: string;
  neutralColor: string;
  /** Выбранная палитра соперников (`classic` | `warm` | `cvd`). */
  palette: string;
  /** Интерфейс телефона: в «Управлении» — только жесты, клавиш у пальца нет. */
  touchOnly?: boolean;
  /** У ПК есть кнопки скорости ×1…×7200 (дев-управление временем): без них в «Управлении» нет
   *  и клавиш 1–4 (UIX-9.1). */
  speedKeys?: boolean;
  /** Непрозрачность окон ПК и планшета, 0..1. Нет — нет и ползунка: у телефона стеклянных
   *  окон нет, и строка двигала бы то, чего на экране не бывает. */
  windowOpacity?: number;
  /** «Размер интерфейса» ПК (UIX-2.2), доля 0,8..1,5. Нет — нет и ползунка: масштаб есть
   *  только у ПК с мышью. */
  uiScale?: number;
  /** Окна на местах нижней панели телефона (UIX-3.3). Нет — нет и редактора: у ПК панели нет. */
  phoneBar?: readonly PhoneItemId[];
  /** Push-уведомления (UIX-4.4). Отсутствует в сборке без сетевой игры. */
  push?: PushView;
  /** Доход ресурсов в час или в сутки (`decisions/rateUnit.ts`). Нет — нет и вкладки «Игра»:
   *  в сборке одного Sector Zero скорость всегда читается за минуту забега. */
  rateUnit?: RateUnit;
  /** Номер партии, в которой игрок сейчас (FRIENDS-2). Нет — вне сетевой партии, и строки
   *  с кнопкой «Скопировать номер» нет: копировать нечего. */
  matchId?: string;
  locale?: LocaleId;
  translation?: { target: TranslationTarget; mobileData?: boolean };
  news?: string;
  account?: boolean;
  webAds?: boolean;
}

/** Палитры соперников: id и ключ подписи. Порядок — порядок кнопок. */
export const PALETTES: ReadonlyArray<{ id: string; key: string }> = [
  { id: 'classic', key: 'settings.palette.classic' },
  { id: 'warm', key: 'settings.palette.warm' },
  { id: 'cvd', key: 'settings.palette.colorblind' },
];

const onOff = (v: boolean): string => (v ? t('settings.on') : t('settings.off'));
const pct = (v: number): number => Math.round(v * 100);
const renderCompatibilityPending = (view: SettingsView): string =>
  (view.renderCompatibility ?? false) !== (view.renderCompatibilityActive ?? false)
    ? t('settings.gfx.render-compat.pending')
    : '';

/** Строка-тумблер: подпись с пояснением слева, переключатель и его состояние справа. */
function switchRow(id: string, label: string, hint: string, on: boolean, status = ''): string {
  return (
    `<div class="set-row">` +
    `<div class="set-lbl">${label}<span class="set-sub">${hint}</span>${status}</div>` +
    `<div class="set-ctl"><label class="set-switch"><input id="set-${id}" type="checkbox"${on ? ' checked' : ''} aria-label="${label}"><span class="sw-track"></span><span class="sw-knob"></span></label>` +
    `<span id="set-${id}-val" class="set-val">${onOff(on)}</span></div>` +
    `</div>`
  );
}

/** Строка-ползунок в процентах. `aria` — отдельная подпись для скринридера, когда
 *  видимая («Развёртка радара») менее точна, чем то, чем ползунок управляет
 *  («Прозрачность развёртки»). По умолчанию совпадает с видимой. `range` — пределы и шаг
 *  в процентах. */
function rangeRow(
  id: string,
  label: string,
  hint: string,
  value: number,
  aria = label,
  range = { min: 0, max: 100, step: 5 },
): string {
  const v = pct(value);
  return (
    `<div class="set-row">` +
    `<div class="set-lbl">${label}${hint ? `<span class="set-sub">${hint}</span>` : ''}</div>` +
    `<div class="set-ctl"><input id="set-${id}" type="range" min="${range.min}" max="${range.max}" step="${range.step}" value="${v}" aria-label="${aria}">` +
    `<span id="set-${id}-val" class="set-val">${v}%</span></div>` +
    `</div>`
  );
}

/** Вкладки окна (UX-SET-1, заказ владельца 2026-09-23: «разнеси по вкладкам звук,
 *  графику и т. д.»). Справка по управлению жила отдельно и раньше — таблица клавиш
 *  длинная и в общем списке прятала под собой кнопку «Готово» (UX-KEYS-1). */
export type SettingsTab = 'sound' | 'graphics' | 'map' | 'controls' | 'game' | 'push' | 'news' | 'account';

/** Вкладки по порядку кнопок; первая — та, на которой окно открывается. Каждая настройка
 *  живёт ровно в одной вкладке (сторож в тесте), иначе её было бы две правды на экране. */
export const SETTINGS_TABS: ReadonlyArray<{ id: SettingsTab; key: string }> = [
  { id: 'sound', key: 'settings.snd.title' },
  { id: 'graphics', key: 'settings.gfx.title' },
  { id: 'map', key: 'settings.tab.map' },
  { id: 'controls', key: 'settings.controls.title' },
];

const DEFAULT_TAB: SettingsTab = SETTINGS_TABS[0]!.id;

/** «Игра» — единица дохода ресурсов; есть там, где есть {@link SettingsView.rateUnit}. */
export const GAME_TAB: { id: SettingsTab; key: string } = { id: 'game', key: 'settings.tab.game' };

/** «Уведомления» (UIX-4.4) в сетевой игре. */
export const PUSH_TAB: { id: SettingsTab; key: string } = { id: 'push', key: 'settings.tab.push' };

/** Вкладки этого окна: постоянные плюс «Игра» и «Уведомления», когда они есть. */
export function tabsFor(view: SettingsView): ReadonlyArray<{ id: SettingsTab; key: string }> {
  return [
    ...SETTINGS_TABS,
    ...(view.rateUnit || view.matchId || view.locale ? [GAME_TAB] : []),
    ...(view.news !== undefined ? [{ id: 'news' as const, key: 'news.title' }] : []),
    ...(view.push ? [PUSH_TAB] : []),
    ...(view.account ? [{ id: 'account' as const, key: 'settings.tab.account' }] : []),
  ];
}

/** Вкладка по её id из разметки; чужое значение — вкладка по умолчанию. */
function tabOf(id: string | undefined, tabs = SETTINGS_TABS): SettingsTab {
  return tabs.find((x) => x.id === id)?.id ?? DEFAULT_TAB;
}

/** «Управление» (UX-KEYS-1): что нажать → что будет. Таблица и её сторож —
 *  `decisions/controls.ts`. На телефоне сверху — редактор нижней панели (UIX-3.3), и тогда у
 *  таблицы свой заголовок. */
function controlsHtml(view: SettingsView, barSlot: number): string {
  const keys = `<dl class="set-keys">${controlsFor(!!view.touchOnly, !!view.speedKeys)
    .map((row) => `<div><dt>${t(row.keys)}</dt><dd>${t(row.does)}</dd></div>`)
    .join('')}</dl>`;
  if (!view.phoneBar) return keys;
  const title = view.touchOnly ? t('settings.controls.gestures') : t('settings.controls.keys');
  return phoneBarHtml(view.phoneBar, barSlot) + `<div class="pc-sec">${title}</div>` + keys;
}

/** «Нижняя панель» телефона (UIX-3.3, правила 7–8 `decisions/phoneNav.ts`): три места между
 *  Картой и «Ещё» слева направо и окна, которые на них ставят. Нажатое место подсвечено, окно
 *  на нём — тоже; окно с другого места несёт номер своего места. Края панели в ряд не входят:
 *  в окне настроек телефона пять столбцов режут «Производство», а нажать края всё равно нельзя. */
export function phoneBarHtml(bar: readonly PhoneItemId[], slot: number): string {
  const name = (id: PhoneItemId): string => t(phoneItem(id).label);
  const slots = bar
    .map(
      (id, i) =>
        `<button type="button" class="set-bar-slot${i === slot ? ' on' : ''}" data-barslot="${i}"` +
        ` aria-pressed="${i === slot}" aria-label="${t('settings.bar.slot', { n: i + 1, name: name(id) })}">` +
        `${phoneIcon(id)}<span>${name(id)}</span><b class="set-bar-at">${i + 1}</b></button>`,
    )
    .join('');
  const picks = PHONE_PINNABLE.map((id) => {
    const at = bar.indexOf(id);
    const mark = at >= 0 && at !== slot ? `<b class="set-bar-at">${at + 1}</b>` : '';
    const aria = at >= 0 ? ` aria-label="${t('settings.bar.pick-at', { n: at + 1, name: name(id) })}"` : '';
    return (
      `<button type="button" class="set-bar-pick${at === slot ? ' on' : ''}" data-baritem="${id}"` +
      ` aria-pressed="${at === slot}"${aria}>${phoneIcon(id)}<span>${name(id)}</span>${mark}</button>`
    );
  }).join('');
  const changed = bar.join(',') !== DEFAULT_PHONE_BAR.join(',');
  return (
    `<div class="pc-sec">${t('settings.bar.title')}</div>` +
    `<p class="set-bar-hint">${t('settings.bar.hint')}</p>` +
    `<div class="set-bar" role="group" aria-label="${t('settings.bar.title')}">${slots}</div>` +
    `<div class="set-bar-picks" role="group" aria-label="${t('settings.bar.picks')}">${picks}</div>` +
    `<button type="button" class="btn-quiet set-bar-reset" id="set-bar-reset"${changed ? '' : ' disabled'}>${t('settings.bar.reset')}</button>`
  );
}

/** Окно настроек целиком. Чистая функция от снимка — ни DOM, ни хранилища. */
export function settingsBoxHtml(
  view: SettingsView,
  renderingReportAvailable = false,
  tab: SettingsTab = DEFAULT_TAB,
  barSlot = 0,
): string {
  // Кнопки вкладок — по образцу WAI-ARIA «tabs»: в Tab-обходе только выбранная
  // (остальные — стрелками), панель подписана своей вкладкой.
  const tabs = tabsFor(view).map(
    ({ id, key }) =>
      `<button type="button" role="tab" id="set-tab-${id}" data-settab="${id}" aria-controls="set-panel"` +
      ` aria-selected="${tab === id}" tabindex="${tab === id ? 0 : -1}"${tab === id ? ' class="on"' : ''}>${t(key)}</button>`,
  ).join('');
  return (
    `<div class="setbox">` +
    `<div class="pc-head"><span class="pc-dia" style="background:var(--cyan)"></span><b>${t('settings.title')}</b><span class="pc-tag">${t('settings.tag')}</span>` +
    `<button class="set-close btn-x" id="set-close" type="button" aria-label="${t('card.close')}">✕</button></div>` +
    `<div class="set-tabs" role="tablist" aria-label="${t('settings.title')}">${tabs}</div>` +
    `<div class="set-panel" id="set-panel" role="tabpanel" aria-labelledby="set-tab-${tab}">${tabHtml(view, tab, renderingReportAvailable, barSlot)}</div>` +
    `</div>`
  );
}

function tabHtml(
  view: SettingsView,
  tab: SettingsTab,
  renderingReportAvailable: boolean,
  barSlot: number,
): string {
  switch (tab) {
    case 'sound':
      return soundHtml(view);
    case 'graphics':
      return graphicsHtml(view, renderingReportAvailable);
    case 'map':
      return mapHtml(view);
    case 'controls':
      return controlsHtml(view, barSlot);
    case 'game':
      return gameHtml(view);
    case 'push':
      return pushHtml(view.push);
    case 'news':
      return view.news ?? '';
    case 'account':
      return `<div class="set-row"><button type="button" class="btn-second" id="set-change-password">${t('welcome.reset.go')}</button>` +
        `<button type="button" class="btn-second" id="set-delete-account" hidden>${t('account.delete.title')}</button></div>` +
        (view.webAds ? switchRow('web-ads', t('shop.ads.title'), `<span id="set-web-ads-hint">${t('shop.ads.agree')}</span>`, false,
          `<a href="/ad-consent.txt" target="_blank" rel="noopener">${t('shop.ads.details')}</a><span id="set-web-ads-status" role="status"></span>`) : '');
  }
}

/** «Игра»: в чём читать скорость ресурсов — в час или в сутки. Выбор из двух кнопок, а не
 *  тумблер: у тумблера «вкл/выкл», а здесь оба положения — значения. */
function gameHtml(view: SettingsView): string {
  // Язык, номер сетевой партии и единица дохода.
  const language = view.locale ? `<label class="set-row set-language"><span class="set-lbl">${t('settings.language')}<span class="set-sub">${t('settings.language.reload')}</span></span>` +
    `<select id="set-language">${LOCALE_IDS.map(id => `<option value="${id}"${id === view.locale ? ' selected' : ''}>${LOCALE_LABEL[id]}</option>`).join('')}</select></label>` : '';
  let translation = '';
  if (view.locale && view.translation) {
    const names = new Intl.DisplayNames([view.locale], { type: 'language' });
    translation = `<label class="set-row set-language"><span class="set-lbl">${t('translate.target')}</span>` +
      `<select id="set-translation-target"><option value="">${t('translate.interface')}</option>` +
      CHAT_LANGUAGES.map(id => `<option value="${id}"${id === view.translation?.target ? ' selected' : ''}>${esc(names.of(id) ?? id)}</option>`).join('') +
      '</select></label>';
    if (view.translation.mobileData !== undefined)
      translation += switchRow('translation-mobile', t('translate.mobile'), '', view.translation.mobileData);
  }
  const match = view.matchId
    ? `<div class="set-row">` +
      `<div class="set-lbl">${t('settings.match.number')}<span class="set-sub">${esc(matchNumberText(view.matchId))}</span></div>` +
      `<div class="set-ctl"><button type="button" class="set-pal" id="set-copy-match">${t('hub.mine.copy')}</button></div>` +
      `</div>`
    : '';
  if (!view.rateUnit) return language + translation + match;
  const units = RATE_UNITS.map(
    (u) =>
      `<button type="button" class="set-pal${view.rateUnit === u ? ' on' : ''}" data-rate="${u}"` +
      ` aria-pressed="${view.rateUnit === u}">${t(RATE_WORD_KEY[u])}</button>`,
  ).join('');
  return (
    language + translation + match +
    `<div class="set-row">` +
    `<div class="set-lbl">${t('settings.rate')}<span class="set-sub">${t('settings.rate.hint')}</span></div>` +
    `<div class="set-ctl set-pals set-rate" role="group" aria-label="${t('settings.rate')}">${units}</div>` +
    `</div>`
  );
}

/** «Уведомления» (UIX-4.4): общий выключатель и четыре вида. Без входа и при запрете в
 *  браузере выключателей нет — есть только то, что игроку сделать. */
function pushHtml(push: PushView | undefined): string {
  if (!push) return '';
  if (push.state === 'unsupported')
    return `<p class="set-bar-hint">${t('settings.push.unsupported', { site: location.hostname })}</p>`;
  if (push.state === 'guest') return `<p class="set-bar-hint">${t('settings.push.guest')}</p>`;
  if (push.state === 'blocked') return `<p class="set-bar-hint">${push.android ? t('settings.push.android-blocked') : t('settings.push.blocked')}</p>`;
  const on = push.state === 'on';
  const failed = push.failed
    ? `<p class="set-bar-hint" role="alert">${push.android ? t('settings.push.android-failed') : t('settings.push.failed')}</p>`
    : '';
  const kinds = on
    ? `<div class="pc-sec">${t('settings.push.kinds')}</div>` +
      PUSH_KINDS.map((k) =>
        switchRow(`push-${k}`, t(PUSH_KIND_LABEL[k]), '', push.kinds.includes(k)),
      ).join('')
    : '';
  return (
    switchRow('push', t('settings.push.on'), t('settings.push.on.hint'), on) + failed + kinds
  );
}

/** «Звук» (SND-1): тумблер синтезированных откликов и громкость. */
function soundHtml(view: SettingsView): string {
  return (
    switchRow('snd', t('settings.snd.ui'), t('settings.snd.ui.hint'), view.soundOn) +
    switchRow('music-on', t('settings.snd.music'), '', view.musicOn) +
    rangeRow('music-vol', t('settings.snd.music'), '', view.musicVolume) +
    switchRow('effects-on', t('settings.snd.vol'), '', view.effectsOn) +
    rangeRow('snd-vol', t('settings.snd.vol'), '', view.volume)
  );
}

/** «Карта»: развёртка радара, свои метки и цвета сторон — всё, чем окрашена карта. */
function mapHtml(view: SettingsView): string {
  const palettes =
    PALETTES.map(
      (p) =>
        `<button type="button" class="set-pal${view.palette === p.id ? ' on' : ''}" data-pal="${p.id}">${t(p.key)}</button>`,
    ).join('') +
    `<button type="button" class="set-pal" id="set-colreset" title="${t('settings.colors.reset')}">⟲</button>`;
  return (
    rangeRow(
      'sweep',
      t('settings.sweep'),
      t('settings.sweep.hint'),
      view.sweepOpacity,
      t('settings.sweep.opacity'),
    ) +
    switchRow('ownpings', t('settings.own-pins'), t('settings.own-pins.hint'), view.ownPings) +
    switchRow('region-names', t('settings.region-names'), t('settings.region-names.hint'), view.regionNames) +
    `<div class="pc-sec">${t('settings.colors.title')}</div>` +
    `<div class="set-row">` +
    `<div class="set-lbl">${t('settings.colors.own')}<span class="set-sub">${t('settings.colors.own.hint')}</span></div>` +
    `<div class="set-ctl"><input id="set-colyou" type="color" value="${view.youColor}" aria-label="${t('settings.colors.own')}"></div>` +
    `</div>` +
    `<div class="set-row">` +
    `<div class="set-lbl">${t('settings.colors.neutral')}<span class="set-sub">${t('settings.colors.neutral.hint')}</span></div>` +
    `<div class="set-ctl"><input id="set-colneutral" type="color" value="${view.neutralColor}" aria-label="${t('settings.colors.neutral')}"></div>` +
    `</div>` +
    `<div class="set-row">` +
    `<div class="set-lbl">${t('settings.colors.palette')}<span class="set-sub">${t('settings.colors.palette.hint')}</span></div>` +
    `<div class="set-ctl set-pals">${palettes}</div>` +
    `</div>`
  );
}

function borderChoices(selected: BorderStyle): string {
  const labels = {
    classic: t('settings.gfx.borders.classic'),
    aurora: t('settings.gfx.borders.aurora'),
    honeycomb: t('settings.gfx.borders.honeycomb'),
    beacons: t('settings.gfx.borders.beacons'),
  };
  const edge = 'M2 12 18 5 38 10 54 4 70 8';
  const samples = {
    classic: '',
    aurora: [12, 8, 4].map(w => `<path d="${edge}" transform="translate(0 ${w / 2})" stroke-width="${w}" opacity="${1.4 / w}"/>`).join(''),
    honeycomb: `<path opacity=".68" d="M10 10v5l5 3 5-3v-6l-5-3m5 3 5-2 5 3v6l-5 3-5-4m10-5 5-1 5 3v6l-5 3-5-5m10-4 5-3 5 3v6l-5 3-5-3m10-6 5-3 5 3v6l-5 3-5-3m10-6 5-3 5 3"/>`,
    beacons: `<path d="${edge}" transform="translate(0 5)" opacity=".55"/><path fill="currentColor" d="M18 5l3 3-3 3-3-3zM54 4l3 3-3 3-3-3z"/>`,
  };
  return `<div class="set-row" role="group" aria-labelledby="set-border-title">` +
    `<div class="set-lbl" id="set-border-title">${t('settings.gfx.borders')}</div><div class="set-borders">` +
    BORDER_STYLES.map(style =>
      `<button type="button" class="set-pal" id="set-border-${style}" aria-pressed="${selected === style}">` +
      `<svg aria-hidden="true" viewBox="0 0 72 22" fill="none" stroke="currentColor" stroke-linejoin="round">` +
      `${samples[style]}<path d="${edge}" stroke-width="1.5"/></svg>${labels[style]}</button>`,
    ).join('') + '</div></div>';
}

/** «Графика»: размер интерфейса, стекло окон, чёткость карты, свечение, звёзды, движение,
 *  счётчик кадров, совместимость отрисовки. */
function graphicsHtml(view: SettingsView, renderingReportAvailable: boolean): string {
  return (
    (view.uiScale !== undefined
      ? rangeRow(
          'ui-scale',
          t('settings.gfx.ui-scale'),
          t('settings.gfx.ui-scale.hint'),
          view.uiScale,
          t('settings.gfx.ui-scale'),
          { min: 80, max: 150, step: 10 },
        )
      : '') +
    (view.windowOpacity !== undefined
      ? rangeRow(
          'window-opacity',
          t('settings.gfx.window-opacity'),
          t('settings.gfx.window-opacity.hint'),
          view.windowOpacity,
        )
      : '') +
    (view.mapSharp !== undefined
      ? switchRow(
          'map-sharp',
          t('settings.gfx.map-sharp'),
          t('settings.gfx.map-sharp.hint'),
          view.mapSharp,
        )
      : '') +
    borderChoices(view.borderStyle) +
    switchRow('glow', t('settings.gfx.glow'), t('settings.gfx.glow.hint'), view.glow) +
    switchRow(
      'starfield',
      t('settings.gfx.starfield'),
      t('settings.gfx.starfield.hint'),
      view.starfield,
    ) +
    switchRow('motion', t('settings.gfx.motion'), t('settings.gfx.motion.hint'), view.motion) +
    `<div class="set-row"><label class="set-lbl" for="set-frame-rate">${t('settings.gfx.frame-rate')}<span id="set-frame-rate-hint" class="set-sub">${t('settings.gfx.frame-rate.hint')}</span></label>` +
    `<div class="set-ctl"><select id="set-frame-rate" class="set-frame-rate" aria-describedby="set-frame-rate-hint">` +
    FRAME_RATES.map((mode) => `<option value="${mode}"${view.frameRate === mode ? ' selected' : ''}>${mode === 'auto' ? t('settings.gfx.frame-rate.auto') : t('settings.gfx.frame-rate.value', { n: Number(mode) })}</option>`).join('') +
    `</select></div></div>` +
    switchRow('fps', t('settings.gfx.fps'), t('settings.gfx.fps.hint'), view.fps) +
    (view.renderCompatibilitySupported
      ? switchRow(
          'render-compat',
          t('settings.gfx.render-compat'),
          t('settings.gfx.render-compat.hint'),
          view.renderCompatibility ?? false,
          `<span id="set-render-compat-pending" class="set-sub" role="status">${renderCompatibilityPending(view)}</span>`,
        )
      : '') +
    (renderingReportAvailable
      ? `<div class="set-row"><button type="button" class="set-pal" id="set-render-report" aria-expanded="false" aria-controls="set-render-report-panel">${t('settings.gfx.render-report')}</button>` +
        `<div id="set-render-report-panel" hidden><div class="set-lbl"><span class="set-sub">${t('settings.gfx.render-report.hint')}</span></div>` +
        `<textarea id="set-render-report-text" class="set-render-report-text" readonly spellcheck="false" rows="8" aria-label="${t('settings.gfx.render-report')}"></textarea></div></div>`
      : '')
  );
}

/** Что оверлей берёт у клиента. Настройками он не владеет — только показывает и отдаёт. */
export interface SettingsHost {
  /** Окно (`#settings`). */
  root(): HTMLElement;
  /** Снимок всех настроек на момент отрисовки. */
  view(): SettingsView;
  setSweepOpacity(v: number): void;
  setTranslationTarget?(value: string): void;
  setTranslationMobileData?(on: boolean): void;
  setLocale?(locale: LocaleId): void;
  mountNews?(root: HTMLElement): void;
  mountAccount?(): void;
  /** Непрозрачность окон, 0..1 (есть только там, где есть {@link SettingsView.windowOpacity}). */
  setWindowOpacity?(v: number): void;
  /** Размер интерфейса, доля 0,8..1,5 (есть только там, где есть {@link SettingsView.uiScale}). */
  setUiScale?(v: number): void;
  setOwnPings(v: boolean): void;
  setRegionNames(v: boolean): void;
  setGlow(v: boolean): void;
  setBorderStyle(style: BorderStyle): void;
  /** Чёткая карта (есть там, где есть {@link SettingsView.mapSharp}). */
  setMapSharp?(v: boolean): void;
  setStarfield(v: boolean): void;
  setMotion(v: boolean): void;
  setRenderCompatibility?(on: boolean): void;
  /** Локальный технический отчёт; читается только по запросу игрока. */
  renderingReport?(): string;
  setFps(v: boolean): void;
  setFrameRate(mode: FrameRate): void;
  setMusicEnabled(v: boolean): void;
  setEffectsEnabled(v: boolean): void;
  setSound(v: boolean): void;
  setVolume(v: number): void;
  setMusicVolume(v: number): void;
  /** Короткий отклик: включил звук или двигаешь громкость — слышно, что именно вышло. */
  previewSound(): void;
  /** Цвета сторон меняются втроём (свой / нейтральный / палитра) — одним вызовом. */
  setColors(you: string, neutral: string, palette: string): void;
  /** Вернуть цвета к заводским. */
  resetColors(): void;
  /** Доход ресурсов в час или в сутки (есть там, где есть {@link SettingsView.rateUnit}). */
  setRateUnit?(unit: RateUnit): void;
  /** Скопировать номер партии в буфер обмена; `false` — буфер недоступен. */
  copyMatchId?(): Promise<boolean>;
  /** Новая раскладка нижней панели телефона (есть там, где есть {@link SettingsView.phoneBar}). */
  setPhoneBar?(bar: readonly PhoneItemId[]): void;
  /** Включить или выключить push (есть там, где есть {@link SettingsView.push}). */
  setPush?(on: boolean): Promise<void>;
  /** Выключатель одного вида push. */
  setPushKind?(kind: PushKind, on: boolean): Promise<void>;
}

/** Собрать оверлей. `open()` зовут и хаб, и рельса матча. */
export function initSettings(host: SettingsHost): { open: (tab?: SettingsTab) => void; render: () => void } {
  const q = <T extends HTMLElement>(id: string): T | null => host.root().querySelector<T>(`#${id}`);

  /** Подписать значение рядом с контролом, если оно на месте. */
  const label = (id: string, text: string): void => {
    const el = q(`${id}-val`);
    if (el) el.textContent = text;
  };

  let tab: SettingsTab = DEFAULT_TAB;
  /** Нажатое место нижней панели в редакторе «Управления». */
  let barSlot = 0;

  /** Открыть вкладку и вернуть фокус на её кнопку: перерисовка снесла прежнюю. */
  const select = (next: SettingsTab): void => {
    tab = next;
    render();
    host.root().querySelector<HTMLElement>(`[data-settab="${tab}"]`)?.focus();
  };

  function render(): void {
    const v = host.view();
    tab = tabOf(tab, tabsFor(v));
    host.root().innerHTML = settingsBoxHtml(
      v,
      typeof host.renderingReport === 'function',
      tab,
      barSlot,
    );
    host.mountNews?.(host.root());
    if (tab === 'account') host.mountAccount?.();
    q<HTMLSelectElement>('set-language')?.addEventListener('change', e => {
      const locale = LOCALE_IDS.find(id => id === (e.target as HTMLSelectElement).value);
      if (locale && locale !== v.locale) host.setLocale?.(locale);
    });
    const target = q<HTMLSelectElement>('set-translation-target');
    target?.addEventListener('change', () => host.setTranslationTarget?.(target.value));
    for (const b of Array.from(host.root().querySelectorAll<HTMLElement>('[data-settab]'))) {
      b.addEventListener('click', () => select(tabOf(b.dataset.settab, tabsFor(host.view()))));
      // Стрелки ходят по кругу, Home/End — к краям (образец WAI-ARIA «tabs»).
      b.addEventListener('keydown', (e: KeyboardEvent) => {
        const list = tabsFor(host.view());
        const at = list.findIndex((x) => x.id === tab);
        const n = list.length;
        const to =
          e.key === 'ArrowRight' ? (at + 1) % n
          : e.key === 'ArrowLeft' ? (at + n - 1) % n
          : e.key === 'Home' ? 0
          : e.key === 'End' ? n - 1
          : -1;
        if (to < 0) return;
        e.preventDefault();
        select(list[to]!.id);
      });
    }

    // Тумблеры: каждый пишет настройку и тут же обновляет свою подпись — иначе значение
    // рядом с переключателем разъедется с ним до следующей перерисовки.
    const toggle = (id: string, apply: (on: boolean) => void, after?: (on: boolean) => void) => {
      const el = q<HTMLInputElement>(`set-${id}`);
      el?.addEventListener('change', () => {
        apply(el.checked);
        label(`set-${id}`, onOff(el.checked));
        after?.(el.checked);
      });
    };
    toggle('translation-mobile', on => host.setTranslationMobileData?.(on));
    toggle('ownpings', host.setOwnPings);
    toggle('region-names', host.setRegionNames);
    for (const style of BORDER_STYLES) {
      q('set-border-' + style)?.addEventListener('click', () => {
        host.setBorderStyle(style);
        for (const id of BORDER_STYLES) q('set-border-' + id)?.setAttribute('aria-pressed', String(id === style));
      });
    }
    toggle('glow', host.setGlow);
    toggle('map-sharp', (on) => host.setMapSharp?.(on));
    toggle('starfield', host.setStarfield);
    toggle('motion', host.setMotion);
    toggle('fps', host.setFps);
    const frameRate = q<HTMLSelectElement>('set-frame-rate');
    frameRate?.addEventListener('change', () => {
      if (isFrameRate(frameRate.value)) host.setFrameRate(frameRate.value);
    });
    // Push: ответ приходит после разрешения браузера и сервера — перерисовка по нему, а
    // не по галочке (отказ браузера оставляет выключатель выключенным).
    const pushToggle = q<HTMLInputElement>('set-push');
    pushToggle?.addEventListener('change', () => {
      pushToggle.disabled = true;
      (host.setPush?.(pushToggle.checked) ?? Promise.resolve()).then(render, render);
    });
    for (const k of PUSH_KINDS) {
      toggle(`push-${k}`, (on) => {
        host.setPushKind?.(k, on).catch(() => undefined); // отказ сервера покажет перерисовка
      });
    }
    toggle('music-on', host.setMusicEnabled);
    toggle('effects-on', host.setEffectsEnabled);
    toggle('snd', host.setSound, (on) => {
      if (on) host.previewSound(); // включил — сразу слышно, ЧТО включил
    });

    const compatibility = q<HTMLInputElement>('set-render-compat');
    if (host.setRenderCompatibility) {
      compatibility?.addEventListener('change', () => {
        if (compatibility.checked || window.confirm(t('settings.gfx.render-compat.disable-confirm'))) {
          host.setRenderCompatibility?.(compatibility.checked);
        }
        // Хранилище может отклонить запись: показываем фактически сохранённый выбор.
        const current = host.view();
        compatibility.checked = current.renderCompatibility ?? false;
        label('set-render-compat', onOff(compatibility.checked));
        const pending = q('set-render-compat-pending');
        if (pending) pending.textContent = renderCompatibilityPending(current);
      });
    }

    const reportButton = q('set-render-report');
    const reportPanel = q('set-render-report-panel');
    const reportText = q<HTMLTextAreaElement>('set-render-report-text');
    reportButton?.addEventListener('click', () => {
      if (!reportPanel || !reportText) return;
      const show = reportPanel.hidden;
      // Сведения о среде остаются текстом, даже если содержат HTML-разметку.
      if (show) reportText.value = host.renderingReport?.() ?? '';
      reportPanel.hidden = !show;
      reportButton.setAttribute('aria-expanded', String(show));
    });

    const sweep = q<HTMLInputElement>('set-sweep');
    sweep?.addEventListener('input', () => {
      const value = Number(sweep.value) / 100;
      host.setSweepOpacity(value);
      label('set-sweep', `${pct(value)}%`);
    });

    // Окна перекрашиваются на ходу: само окно настроек — такое же стекло, и игрок видит
    // результат, пока тянет ползунок.
    const opacity = q<HTMLInputElement>('set-window-opacity');
    opacity?.addEventListener('input', () => {
      const value = Number(opacity.value) / 100;
      host.setWindowOpacity?.(value);
      label('set-window-opacity', `${pct(value)}%`);
    });

    // Размер интерфейса меняется, когда ползунок отпустили: окно настроек растёт вместе со
    // всем интерфейсом, и на каждом `input` ползунок уезжал бы из-под курсора посреди жеста.
    const scale = q<HTMLInputElement>('set-ui-scale');
    scale?.addEventListener('input', () => label('set-ui-scale', `${scale.value}%`));
    scale?.addEventListener('change', () => host.setUiScale?.(Number(scale.value) / 100));

    const music = q<HTMLInputElement>('set-music-vol');
    music?.addEventListener('input', () => {
      const value = Number(music.value) / 100;
      host.setMusicVolume(value);
      label('set-music-vol', `${pct(value)}%`);
    });

    const vol = q<HTMLInputElement>('set-snd-vol');
    vol?.addEventListener('input', () => {
      const value = Number(vol.value) / 100;
      host.setVolume(value);
      label('set-snd-vol', `${pct(value)}%`);
      host.previewSound(); // живой предпросмотр уровня
    });

    const you = q<HTMLInputElement>('set-colyou');
    const neutral = q<HTMLInputElement>('set-colneutral');
    you?.addEventListener('input', () =>
      host.setColors(you.value, host.view().neutralColor, host.view().palette),
    );
    neutral?.addEventListener('input', () =>
      host.setColors(host.view().youColor, neutral.value, host.view().palette),
    );
    for (const b of Array.from(host.root().querySelectorAll<HTMLElement>('.set-pal[data-pal]'))) {
      b.addEventListener('click', () => {
        const v2 = host.view();
        host.setColors(v2.youColor, v2.neutralColor, b.dataset.pal ?? 'classic');
        render(); // выбранная палитра подсвечивается — перерисовываем
      });
    }
    q('set-colreset')?.addEventListener('click', () => {
      host.resetColors();
      render();
    });
    // Нижняя панель (UIX-3.3): место запоминается, окно встаёт на него, перерисовка показывает
    // новую раскладку. Прокрутка окна и фокус на нажатой кнопке переживают перерисовку: окна
    // лежат ниже панели, и окно настроек не должно уезжать к началу после каждого нажатия.
    const refocus = (selector: string): void => {
      const top = host.root().querySelector<HTMLElement>('.setbox')?.scrollTop ?? 0;
      render();
      const box = host.root().querySelector<HTMLElement>('.setbox');
      if (box) box.scrollTop = top;
      host.root().querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
    };
    for (const b of Array.from(host.root().querySelectorAll<HTMLElement>('[data-barslot]'))) {
      b.addEventListener('click', () => {
        barSlot = Number(b.dataset.barslot);
        refocus(`[data-barslot="${barSlot}"]`);
      });
    }
    for (const b of Array.from(host.root().querySelectorAll<HTMLElement>('[data-baritem]'))) {
      b.addEventListener('click', () => {
        const bar = host.view().phoneBar;
        if (!bar) return;
        host.setPhoneBar?.(placeInBar(bar, barSlot, b.dataset.baritem as PhoneItemId));
        refocus(`[data-baritem="${b.dataset.baritem}"]`);
      });
    }
    q('set-bar-reset')?.addEventListener('click', () => {
      host.setPhoneBar?.(DEFAULT_PHONE_BAR);
      refocus(`[data-barslot="${barSlot}"]`);
    });
    // Единица дохода: выбранная кнопка подсвечивается — перерисовка с фокусом на ней.
    for (const b of Array.from(host.root().querySelectorAll<HTMLElement>('[data-rate]'))) {
      b.addEventListener('click', () => {
        const unit = RATE_UNITS.find((u) => u === b.dataset.rate);
        if (!unit) return;
        host.setRateUnit?.(unit);
        refocus(`[data-rate="${unit}"]`);
      });
    }
    q('set-copy-match')?.addEventListener('click', () => {
      // Не вышло — номер остаётся написанным в строке, его можно выделить вручную.
      const said = (ok: boolean): void => {
        const btn = q('set-copy-match');
        if (btn) btn.textContent = ok ? t('hub.mine.copied') : t('hub.mine.copy-manual');
      };
      (host.copyMatchId?.() ?? Promise.resolve(false)).then(said, () => said(false));
    });
    q('set-close')?.addEventListener('click', () => host.root().classList.remove('show'));
  }

  host.root().addEventListener('click', (e) => {
    if (e.target === host.root()) host.root().classList.remove('show'); // тап по фону → закрыть
  });

  return {
    open: (requested) => {
      tab = tabOf(requested, tabsFor(host.view())); // окно открывается на первой вкладке, а не там, где его закрыли
      barSlot = 0;
      render();
      host.root().classList.add('show');
    },
    render,
  };
}
