import { closedInput, containsBlockedLanguage, sanitizeChatText } from './inputPolicy';

/** Public preferences only. Membership and officer approval rules do not change. */
export const CORP_NOTE_MAX = 240;
export const CORP_LANGUAGES = ['ru', 'en', 'de', 'pl', 'es', 'ko', 'ja', 'zh'] as const;
export type CorpRecruitment = {
  note: string;
  experience: 'any' | 'new' | 'experienced';
  language: typeof CORP_LANGUAGES[number] | null;
  /** Whole hours in Moscow time. Both null means no advertised schedule. */
  from: number | null;
  to: number | null;
};
const hour = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 24;

export function parseCorpRecruitment(raw: unknown): CorpRecruitment | null {
  if (!closedInput(raw, ['note', 'experience', 'language', 'from', 'to'])) return null;
  const { note, experience, language, from, to } = raw;
  if (typeof note !== 'string' || note.length > CORP_NOTE_MAX ||
      (experience !== 'any' && experience !== 'new' && experience !== 'experienced') ||
      !(language === null || CORP_LANGUAGES.some(id => language === id)) ||
      !((from === null && to === null) || (hour(from) && hour(to) && from !== to))) return null;
  const text = sanitizeChatText(note, CORP_NOTE_MAX);
  if (containsBlockedLanguage(text)) return null;
  return { note: text, experience, language: language as CorpRecruitment['language'], from, to };
}
