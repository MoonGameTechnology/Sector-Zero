export const CORP_FOUNDER_LEVEL = 10;

/** Available with active premium or an explicit operator decision. */
export interface CorpFoundingView {
  level: number;
  hasFounder: boolean;
  operatorDecision?: boolean;
}

export function canFoundCorp(view: CorpFoundingView | null): boolean {
  return view?.operatorDecision ?? (view !== null && view.level >= CORP_FOUNDER_LEVEL && view.hasFounder);
}

export function parseCorpFounding(raw: unknown): CorpFoundingView | null {
  if (!raw || typeof raw !== 'object' || !('level' in raw) || !('hasFounder' in raw)) return null;
  if (typeof raw.level !== 'number' || !Number.isSafeInteger(raw.level) || raw.level < 1 ||
      typeof raw.hasFounder !== 'boolean') return null;
  return {
    level: raw.level,
    hasFounder: raw.hasFounder,
    ...('operatorDecision' in raw && typeof raw.operatorDecision === 'boolean'
      ? { operatorDecision: raw.operatorDecision } : {}),
  };
}
