/**
 * Графические настройки клиента — косметика и режим верстки (REFM-21).
 *
 * Всё здесь client-only: на сервер не уходит, симуляции не касается. Значения живут в
 * `localStorage` через общее правило чтения/записи (`prefs.ts`, REFM-16), поэтому
 * отсутствие ключа честно означает «значение по умолчанию», а не «выключено».
 *
 * Почему тумблер свечения — это не просто «не рисовать диски». `blitGlow` слушался
 * настройки и раньше, а вот два десятка `cx.shadowBlur = n` по всему рендеру — нет. На
 * мобильных GPU попиксельное размытие едва ли не самая дорогая операция канвы, поэтому
 * «Свечение и ореолы: выкл» убирало картинку, но не стоимость кадра. `fxBlur` — тот
 * единственный кран, через который теперь проходят ВСЕ размытия.
 *
 * Форма REFM: имена функций сохранены (`fxBlur`, `pcUi`), поэтому их вызовы в рендере не
 * изменились — переехало только объявление.
 */
import { mapSharp, motionLive } from '../../decisions/mapSharpness';
import { frameRateOf, type FrameRate } from '../../decisions/frameRate';
import { readBool, readChoice, readNum, readRaw, writeBool, writeRaw } from './prefs';
import { BORDER_STYLES, type BorderStyle } from './borderStyle';
import { breath, type Breath } from './pulseFx';

/**
 * Свечение и ореолы: мягкие диски вокруг миров, флотов и границ, широкие полосы рамки и
 * волны голограммы. По умолчанию — ПО УСТРОЙСТВУ: на сенсорном (телефон, планшет) выкл,
 * с мышью вкл. Замер 2026-09-24 (жалоба владельца «сильно подтормаживает на телефоне»):
 * на телефоне голографическая карта включена всегда, и свечение её рамки и волны — это
 * 15 широких обводок с градиентом в режиме `screen` на кадр; без них кадр возвращается к
 * 60 даже без замедления процессора, с ними — ~50, а на слабом процессоре кадр тянется
 * к 100 мс. Явный тумблер игрока перекрывает умолчание в обе стороны — как у движения.
 */
export function defaultGlowFx(coarsePointer: boolean): boolean {
  return !coarsePointer;
}
function systemCoarsePointer(): boolean {
  // matchMedia нет в node (тесты, харнессы) — там честный ответ «устройство с мышью».
  try {
    return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}
const savedBorder = readRaw('void.borderStyle');
let borders = BORDER_STYLES.find((style) => style === savedBorder) ?? 'classic';
export const borderStyle = (): BorderStyle => borders;
export function setBorderStyle(style: BorderStyle): void {
  borders = style;
  writeRaw('void.borderStyle', style);
}

let glowFx = readBool('void.glowFx', defaultGlowFx(systemCoarsePointer()));
export const glowOn = (): boolean => glowFx;
export function setGlowFx(v: boolean): void {
  glowFx = v;
  writeBool('void.glowFx', v);
}

/** Единственный кран для `cx.shadowBlur`. Выключенное свечение обнуляет ВСЕ размытия —
 *  и картинку, и их цену в кадре (см. шапку модуля). */
export function fxBlur(n: number): number {
  return glowFx ? n : 0;
}

/**
 * Движение: непрерывное «дыхание» живых слоёв карты (метка контакта, свечение владельца,
 * двигатели флота, луч обстрела, кольцо плана — `pulseFx`).
 *
 * ПО УМОЛЧАНИЮ БЕРЁТСЯ ИЗ СИСТЕМЫ. `prefers-reduced-motion: reduce` — это заявленная
 * потребность человека (вестибулярные расстройства, укачивание), а не предпочтение
 * оформления, поэтому она уважается ДО того, как игрок откроет настройки. Слабое устройство
 * слои тоже останавливает: стоящую голограмму кадр не перерисовывает
 * (`decisions/mapSharpness.ts`, правило 5). Явный тумблер перекрывает оба ответа в обе стороны.
 *
 * Выключенное движение НЕ убирает слой, а замораживает его в СЕРЕДИНЕ размаха
 * (`Breath.base`): информация остаётся на экране, уходит только колебание. Убрать слой
 * значило бы отнять у игрока сигнал вместо того, чтобы отнять качание — именно этой
 * ошибкой чаще всего и заканчивается «поддержка reduced motion».
 *
 * Побочная выгода на телефоне: замороженный слой не пересчитывает синус каждый кадр на
 * каждом живом объекте — дешевле и по CPU, и по батарее.
 */
function systemPrefersReducedMotion(): boolean {
  // matchMedia нет в node (тесты, харнессы) — там честный ответ «система молчит».
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}
let motionChoice = readChoice('void.motion');
const reducedMotion = systemPrefersReducedMotion();
/** Выбор игрока; `null` — не выбирал, решают система и кадры. */
export const motionChosen = (): boolean | null => motionChoice;
/** Система просит меньше движения. */
export const reducedMotionAsked = (): boolean => reducedMotion;
export const motionOn = (): boolean => motionLive(motionChoice, reducedMotion, mapSlow);
export function setMotion(v: boolean): void {
  motionChoice = v;
  writeBool('void.motion', v);
}

/** Единственный кран для дыхания слоёв — аналог {@link fxBlur} для движения.
 *  Выключено → середина размаха, то есть слой виден и неподвижен. */
export function fxBreath(now: number, b: Breath): number {
  return motionOn() ? breath(now, b) : b.base;
}

/** Глубокий космос: дрейфующие туманности и звёздные точки, запечённые в статический
 *  слой. Выкл оставляет плоскую заливку и сетку. По умолчанию ВКЛ.
 *  Переключение обязано пересобрать запечённый слой — флаг входит в его сигнатуру. */
let starfield = readBool('void.starfield', true);
export const starfieldOn = (): boolean => starfield;
export function setStarfield(v: boolean): void {
  starfield = v;
  writeBool('void.starfield', v);
}

/**
 * Чёткая карта (`decisions/mapSharpness.ts`): холст карты в полную плотность экрана или в
 * пиксель на точку. По умолчанию — по вердикту кадров: слабое устройство снимает чёткость само
 * и помнит это. Явный тумблер игрока перекрывает вердикт в обе стороны — как у свечения.
 */
let mapSharpChoice = readChoice('void.mapSharp');
const MAP_SLOW_KEY = 'void.mapSlow';
let mapSlow = readBool(MAP_SLOW_KEY, false);
/** Выбор игрока; `null` — не выбирал, решают кадры. */
export const mapSharpChosen = (): boolean | null => mapSharpChoice;
/** Кадры однажды сказали, что устройство слабое (правило 2). */
export const mapSlowSeen = (): boolean => mapSlow;
export const mapSharpOn = (): boolean => mapSharp(mapSharpChoice, mapSlow);
export function setMapSharp(v: boolean): void {
  mapSharpChoice = v;
  writeBool('void.mapSharp', v);
}
/** Запомнить вердикт кадров «устройство слабое». */
export function markMapSlow(): void {
  mapSlow = true;
  writeBool(MAP_SLOW_KEY, true);
}

let regionNames = readBool('void.regionNames', true);
export const regionNamesOn = (): boolean => regionNames;
export function setRegionNames(v: boolean): void {
  regionNames = v;
  writeBool('void.regionNames', v);
}

/** Счётчик кадров в углу. По умолчанию ВЫКЛ (dev-режим и рассинхрон включают его сами). */
let showFps = readBool('void.showFps', false);
export const showFpsOn = (): boolean => showFps;
export function setShowFps(v: boolean): void {
  showFps = v;
  writeBool('void.showFps', v);
}

/** Потолок кадров карты, по умолчанию 60. «auto» — каждый доступный кадр экрана. */
let frameRate = frameRateOf(readRaw('void.frameRate'));
export const frameRateMode = (): FrameRate => frameRate;
export function setFrameRate(mode: FrameRate): void {
  frameRate = frameRateOf(mode);
  writeRaw('void.frameRate', frameRate);
}

/**
 * Непрозрачность окон голографического интерфейса (ПК и планшет) — ползунок «Графики»,
 * заказ владельца 2026-09-27: «от максимального до непрозрачного». Хранится процентом
 * ползунка (0..100), в стекло окон уходит альфой {@link windowAlpha}; вместе с ней
 * слабеет и размытие под окном (`holographic.css`), иначе прозрачное стекло оставалось бы
 * матовым и карты под ним всё равно не было бы видно.
 *
 * Самое прозрачное стекло — почти пустое (`WINDOW_ALPHA_MIN`, заказ владельца 2026-09-28
 * «сделать ещё прозрачнее»: прежнее дно .3 карту не открывало). Совсем пустым оно не
 * бывает: лёгкий тон держит рамку окна отдельной от карты. По умолчанию — 95%, то есть
 * альфа .955: то самое стекло (.94), что было до ползунка, с точностью до его шага.
 */
const WINDOW_ALPHA_MIN = 0.1;
export const WINDOW_OPACITY_DEFAULT = 95;
const clampPct = (v: number): number => Math.max(0, Math.min(100, v));

/** Альфа стекла окон по проценту ползунка. */
export function windowAlpha(pct: number): number {
  const p = Number.isFinite(pct) ? clampPct(pct) : WINDOW_OPACITY_DEFAULT;
  return Math.round((WINDOW_ALPHA_MIN + ((1 - WINDOW_ALPHA_MIN) * p) / 100) * 1000) / 1000;
}

/** Процент из хранилища; ключа нет или там не число — значение по умолчанию. */
function readWindowOpacity(): number {
  const raw = readRaw('void.windowOpacity');
  const n = raw === null || raw.trim() === '' ? NaN : Number(raw);
  return Number.isFinite(n) ? clampPct(n) : WINDOW_OPACITY_DEFAULT;
}
let windowOpacity = readWindowOpacity();
export const windowOpacityPct = (): number => windowOpacity;
export function setWindowOpacity(pct: number): void {
  windowOpacity = Number.isFinite(pct) ? clampPct(pct) : WINDOW_OPACITY_DEFAULT;
  writeRaw('void.windowOpacity', String(windowOpacity));
}

/**
 * «Размер интерфейса» на ПК (UIX-2.2): ползунок «Графики», 80–150 % с шагом 10, множитель
 * поверх масштаба по окну (`decisions/pcScale.ts`). Хранится процентом; ключа нет или там
 * не число из диапазона — 100.
 */
export const UI_SCALE_MIN = 80;
export const UI_SCALE_MAX = 150;
export const UI_SCALE_DEFAULT = 100;
const clampUiScale = (v: number): number =>
  Math.max(UI_SCALE_MIN, Math.min(UI_SCALE_MAX, Math.round(v / 10) * 10));
let uiScale = clampUiScale(readNum('void.uiScale', UI_SCALE_DEFAULT, UI_SCALE_MIN, UI_SCALE_MAX));
export const uiScalePct = (): number => uiScale;
export function setUiScale(pct: number): void {
  uiScale = Number.isFinite(pct) ? clampUiScale(pct) : UI_SCALE_DEFAULT;
  writeRaw('void.uiScale', String(uiScale));
}

/** Медиа-запрос ПК-раскладки — тот же, на котором висит ПК-часть CSS. */
const PC_FINE =
  typeof matchMedia !== 'undefined'
    ? matchMedia('(min-width:900px) and (hover:hover) and (pointer:fine)')
    : null;

/** Правда только в ПК-раскладке. Настольный ввод отделён от телефонного интерфейса
 *  и старого планшетного ввода. */
export function pcUi(): boolean {
  return PC_FINE?.matches ?? false;
}
