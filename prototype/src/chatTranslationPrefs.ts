import { readBool, readRaw, writeBool, writeRaw } from './prefs';

export const CHAT_LANGUAGES = [
  'en',
  'ru',
  'de',
  'es',
  'pl',
  'fr',
  'uk',
  'pt',
  'it',
  'tr',
  'ja',
  'ko',
  'zh',
  'ar',
  'hi',
] as const;
type ChatLanguage = (typeof CHAT_LANGUAGES)[number];
export type TranslationTarget = '' | ChatLanguage;

const targetKey = 'vd.chat.translation.target';
const mobileKey = 'vd.chat.translation.mobileData';

function validTarget(value: string | null): TranslationTarget {
  return CHAT_LANGUAGES.find((id) => id === value) ?? '';
}

let target = validTarget(readRaw(targetKey));
let mobileData = readBool(mobileKey, false);

export const translationTarget = (): TranslationTarget => target;
export const translationMobileData = (): boolean => mobileData;
export function setTranslationTarget(value: string): void {
  target = validTarget(value);
  writeRaw(targetKey, target);
}
export function setTranslationMobileData(value: boolean): void {
  mobileData = value;
  writeBool(mobileKey, value);
}
