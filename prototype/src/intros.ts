/**
 * ONB-3 · Just-in-time mechanic intros (progressive disclosure). The FIRST time a
 * player opens an advanced panel (tech / market / steward / shipyard / diplomacy),
 * a one-line hint explains it — then never again (UIX-8.1: a non-modal hint at the
 * bottom of the screen, gone on the player's first action). This spreads learning
 * across sessions instead of front-loading it, and only surfaces a system at the
 * moment of first contact (docs/onboarding-roadmap.md ONB-3).
 *
 * Pure module: no DOM, no i18n, no storage — main.ts persists the seen-set
 * per-callsign (`vd.seenIntros.<nick>`) and renders the card copy through `t()`.
 * The parser is fail-secure (garbage → empty set) and every op is idempotent.
 */

export type IntroTrigger = 'panelOpen' | 'firstAvailable' | 'firstFail';

/** One intro card — copy lives in /localization; here are its keys. Shown once. */
export interface IntroCard {
  id: string;
  titleKey: string;
  bodyKey: string;
  trigger: IntroTrigger;
  /** A mechanic newer than the players who already finished a match: they see it too,
   *  the veteran skip is for what they already know (ревизия обучения 2026-11-20). */
  news?: boolean;
}

/** The advanced systems worth a first-contact card. Panel-open triggers for now;
 *  the `trigger` field leaves room for firstAvailable/firstFail (retreat). */
export const INTROS: IntroCard[] = [
  {
    id: 'tech',
    trigger: 'panelOpen',
    titleKey: 'onb.intro.tech.title',
    bodyKey: 'onb.intro.tech.body',
  },
  {
    id: 'market',
    trigger: 'panelOpen',
    titleKey: 'onb.intro.market.title',
    bodyKey: 'onb.intro.market.body',
  },
  {
    id: 'steward',
    trigger: 'panelOpen',
    titleKey: 'onb.intro.steward.title',
    bodyKey: 'onb.intro.steward.body',
  },
  {
    id: 'constructor',
    trigger: 'panelOpen',
    titleKey: 'onb.intro.constructor.title',
    bodyKey: 'onb.intro.constructor.body',
  },
  {
    // ONB-3 remainder: fired on first open of the «Герои» tab inside the shipyard
    // (constructor panel already teases it, this is the actual explainer).
    id: 'hero',
    trigger: 'panelOpen',
    titleKey: 'onb.intro.hero.title',
    bodyKey: 'onb.intro.hero.body',
  },
  {
    id: 'diplomacy',
    trigger: 'panelOpen',
    titleKey: 'onb.intro.diplomacy.title',
    bodyKey: 'onb.intro.diplomacy.body',
  },
  {
    // ONB-8: fired on first open of the corporation cabinet.
    id: 'corp',
    trigger: 'panelOpen',
    titleKey: 'onb.intro.corp.title',
    bodyKey: 'onb.intro.corp.body',
  },
  {
    // ONB-8: fired on first open of the "Войны" (AvA) tab inside the corp cabinet.
    id: 'ava',
    trigger: 'panelOpen',
    titleKey: 'onb.intro.ava.title',
    bodyKey: 'onb.intro.ava.body',
  },
  {
    // ONB-5: fired on the FIRST order that takes real time (a fleet leaving on a
    // course) — the moment the async model becomes tangible.
    id: 'asyncDelay',
    trigger: 'firstAvailable',
    titleKey: 'onb.intro.async-delay.title',
    bodyKey: 'onb.intro.async-delay.body',
  },
  {
    // ONB-3 remainder (docs/onboarding-roadmap.md): fired on the FIRST `fleet.retreat`
    // order — teaches the mechanic's real gotcha BEFORE it costs the player a fleet,
    // instead of leaving it buried in the mid-battle `.hint` (same copy, calmer moment).
    id: 'retreat',
    trigger: 'firstFail',
    titleKey: 'onb.intro.retreat.title',
    bodyKey: 'onb.intro.retreat.body',
  },
  {
    // The FIRST accepted patrol order (SHU-6.18): the circle is a radar, and the squadron
    // dives only on identified targets unless «Бить по радару» is on.
    id: 'patrol',
    trigger: 'firstAvailable',
    titleKey: 'onb.intro.patrol.title',
    bodyKey: 'onb.intro.patrol.body',
    news: true,
  },
  {
    // The FIRST wounded ground stack after a ground battle (`decisions/woundedAfterBattle.ts`):
    // wounds stay until a hospital mends them.
    id: 'hospital',
    trigger: 'firstAvailable',
    titleKey: 'onb.intro.hospital.title',
    bodyKey: 'onb.intro.hospital.body',
    news: true,
  },
  // ONB-26: first contact with a mechanic an academy act teaches as a chain. `news`: a
  // veteran may never have played that act, and the card names it only while unpassed.
  {
    // The first space battle the player fights (`spaceBattleStarted`).
    id: 'spaceBattle',
    trigger: 'firstAvailable',
    titleKey: 'onb.intro.space-battle.title',
    bodyKey: 'onb.intro.space-battle.body',
    news: true,
  },
  {
    // The first battle of three or more sides with the player in it (`inMultiSideBattle`).
    id: 'multiSide',
    trigger: 'firstAvailable',
    titleKey: 'onb.intro.multi-side.title',
    bodyKey: 'onb.intro.multi-side.body',
    news: true,
  },
  {
    // The first open of the spy window.
    id: 'spies',
    trigger: 'panelOpen',
    titleKey: 'onb.intro.spies.title',
    bodyKey: 'onb.intro.spies.body',
    news: true,
  },
  {
    // The first own planet beyond the control limit.
    id: 'beyondLimit',
    trigger: 'firstAvailable',
    titleKey: 'onb.intro.beyond-limit.title',
    bodyKey: 'onb.intro.beyond-limit.body',
    news: true,
  },
];

/** Fast lookup by id. */
export const INTRO_BY_ID: Record<string, IntroCard> = Object.fromEntries(
  INTROS.map((c) => [c.id, c]),
);

/** Fail-secure parse of the persisted seen-set: keep only known intro ids. */
export function parseSeenIntros(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is string => typeof x === 'string' && x in INTRO_BY_ID);
  } catch {
    return [];
  }
}

export function hasSeenIntro(seen: readonly string[], id: string): boolean {
  return seen.includes(id);
}

/** Mark an intro seen (idempotent; no duplicates). */
export function markIntroSeen(seen: readonly string[], id: string): string[] {
  return seen.includes(id) ? [...seen] : [...seen, id];
}

/**
 * Decide what to do on first contact with `id`. An unknown id or an already-seen
 * one is a no-op (`card: null`, seen unchanged). Otherwise the intro is marked
 * seen and returned — UNLESS `veteran` is set, in which case it's marked seen
 * silently (`card: null`) so an experienced player is never nagged ("помечено
 * сразу"); a `news` card is new to veterans too and still shows. Callers persist the
 * returned `seen` and show `card` when present.
 */
export function resolveIntro(
  seen: readonly string[],
  id: string,
  opts: { veteran?: boolean } = {},
): { card: IntroCard | null; seen: string[] } {
  const card = INTRO_BY_ID[id];
  if (!card || hasSeenIntro(seen, id)) return { card: null, seen: [...seen] };
  return { card: opts.veteran && !card.news ? null : card, seen: markIntroSeen(seen, id) };
}
