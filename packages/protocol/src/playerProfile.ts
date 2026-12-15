import type { GalacticLesson } from './training';
/** Account cosmetics. No player-supplied grade or achievement counter crosses the write API. */
export const PORTRAIT_COUNT = 40;
export const MEDAL_SLOTS = 15;
export const BOT_PROFILE_HISTORY_LIMIT = 10;
export const PROFILE_MEDALS = [
  { id: 'first', metric: 'wins', goals: [1, 10, 50] },
  { id: 'map', metric: 'explored', goals: [20, 60, 150] },
  { id: 'shield', metric: 'defended', goals: [5, 20, 50] },
  { id: 'rescue', metric: 'rescued', goals: [1, 3, 10] },
  { id: 'colony', metric: 'worlds', goals: [1, 5, 20] },
  { id: 'ally', metric: 'teamWins', goals: [5, 20, 50] },
  { id: 'service', metric: 'matches', goals: [20, 100, 300] },
  { id: 'engineer', metric: 'buildings', goals: [50, 250, 1000] },
  { id: 'pirates', metric: 'pirateWins', goals: [5, 20, 50] },
  { id: 'flawless', metric: 'intactWins', goals: [1, 10, 30] },
  { id: 'legend', metric: 'wins', goals: [100, 250, 500] },
  { id: 'explorer', metric: 'explored', goals: [100, 250, 500] },
  { id: 'contribution', metric: 'registered', goals: [1] },
  // The guided first match runs on the device: the claim carries no counter, only a fixed
  // 1 per account (POST /profiles/rewards/tutorial). Like registration, it pays in full; the
  // market gate (`market.minimumAccountXp`) stays above the XP both bring.
  { id: 'tutorial', metric: 'tutorial', goals: [1] },
  // Likes other players gave after network matches (owner 2026-12-02, `matchLikes.ts`).
  { id: 'respect', metric: 'likes', goals: [10, 100, 1000] },
] as const;
export type ProfileMedalId = (typeof PROFILE_MEDALS)[number]['id'];
export type ProfileMetric = (typeof PROFILE_MEDALS)[number]['metric'] | `lesson-${GalacticLesson}`;
export type ProfileProgress = Partial<Record<ProfileMetric, number>>;
export type MedalGrade = 1 | 2 | 3;
/** Registration grants only class III; higher classes have no invented unlock rules. */
export const REGISTRATION_REWARD = { medalId: 'contribution', grade: 3, xp: 25 } as const;
export interface RegistrationReward {
  medalId: 'contribution';
  grade: 3;
  xp: number;
  accepted: boolean;
}
export interface ProfileAppearance {
  /** 1-based shipped asset index. Never an arbitrary image URL. */
  portrait: number;
  /** Stable medal IDs only: a new degree replaces the previous one in this same slot. */
  slots: Array<ProfileMedalId | null>;
  /** Season cosmetics worn (owner 2026-11-26); absent when none. A worn portrait replaces
   *  `portrait` on the card. Ownership is the meta-economy's cosmetics list. */
  look?: ProfileLook;
}
/** Profile cosmetics of the season track, by what they dress. Ids match `data/metaEconomy.json`. */
export const PROFILE_LOOKS = [
  { id: 'frontier_officer_portrait', kind: 'portrait' },
  { id: 'frontier_portrait_frame', kind: 'frame' },
  { id: 'frontier_profile_banner', kind: 'banner' },
] as const;
export type ProfileLookKind = (typeof PROFILE_LOOKS)[number]['kind'];
export type ProfileLookId = (typeof PROFILE_LOOKS)[number]['id'];
export type ProfileLook = Partial<Record<ProfileLookKind, ProfileLookId>>;
/** The profile cosmetics among an account's cosmetics, catalog order. */
export const ownedLooks = (cosmetics: readonly string[]): ProfileLookId[] =>
  PROFILE_LOOKS.filter((l) => cosmetics.includes(l.id)).map((l) => l.id);
/** A season medal degree, from the cosmetic `medal:<seasonId>:<grade>` the season track grants. */
export interface SeasonMedal {
  seasonId: string;
  grade: MedalGrade;
}
/** The highest degree per season, in the order the cosmetics list them. */
export function seasonMedalsOf(cosmetics: readonly string[]): SeasonMedal[] {
  const best = new Map<string, MedalGrade>();
  for (const id of cosmetics) {
    const m = /^medal:([a-z0-9_]{1,64}):([123])$/.exec(id);
    if (!m) continue;
    const grade = Number(m[2]) as MedalGrade;
    best.set(m[1]!, Math.min(best.get(m[1]!) ?? 3, grade) as MedalGrade);
  }
  return [...best].map(([seasonId, grade]) => ({ seasonId, grade }));
}
/** Completed public results only; bot identity and match-seat ownership stay on the server. */
export interface BotProfileMatch {
  matchId: string;
  mapId: string;
  /** UTC epoch milliseconds, not the match's elapsed game clock. */
  endedAt: number;
  outcome: 'win' | 'draw' | 'loss';
  xp: number;
  place: number | null;
}
/** Server-confirmed career only. Missing statistics mean not recorded, never zero. */
export interface PlayerCareer {
  matches: number;
  wins: number;
  since: number;
  pvp: {
    destroyed: number;
    lost: number;
    destroyedCost: Record<string, number>;
    lostCost: Record<string, number>;
  };
  modes: Record<string, { matches: number; wins: number }>;
}
export type ProfileFriendship =
  | { kind: 'none' | 'outgoing' | 'friend' }
  | { kind: 'incoming'; accountId: string };

export interface PlayerProfile extends ProfileAppearance {
  /** Relation to the signed-in viewer. Present on another player’s card when the social graph is available. */
  friendship?: ProfileFriendship;
  career?: PlayerCareer | null;
  statistics?: { matches: number; wins: number };
  corporation?: { id: string; name: string } | null;

  login: string;
  xp: number;
  progress: ProfileProgress;
  /** A running premium account: the profile wears its frame. */
  premium?: boolean;
  /** Owner only, for the hub to retire the frame at expiry. */
  premiumUntil?: number | null;
  /** Season medals the account holds, highest degree per season; absent when none. */
  seasonMedals?: SeasonMedal[];
  /** Owner's card only: the profile cosmetics the account may wear. */
  ownedLooks?: ProfileLookId[];
  /** Completed public results, newest first. */
  matchHistory?: BotProfileMatch[];
  economyTotals?: { explored: number; worlds: number; buildings: number };
  /** Legacy servers included the following fields on roster profiles. */
  kind?: 'bot';
  /** Simulated matches included in a roster bot’s opening record. */
  startingMatches?: number;
  /** At most BOT_PROFILE_HISTORY_LIMIT results, newest first; only supplied for bots. */
  recentMatches?: BotProfileMatch[];
}
export function defaultAppearance(): ProfileAppearance {
  return { portrait: 1, slots: Array.from({ length: MEDAL_SLOTS }, () => null) };
}
export function medalGrade(id: ProfileMedalId, progress: ProfileProgress): MedalGrade | null {
  const medal = PROFILE_MEDALS.find((m) => m.id === id)!;
  const value = progress[medal.metric] ?? 0;
  return medal.goals[2] !== undefined && value >= medal.goals[2]
    ? 1
    : medal.goals[1] !== undefined && value >= medal.goals[1]
      ? 2
      : value >= medal.goals[0]
        ? 3
        : null;
}
/** One reached degree of one medal; grade 3 is class III, the first goal. */
export interface MedalGradeRef {
  medalId: ProfileMedalId;
  grade: MedalGrade;
}
/** What one medal degree paid, once per account (`POST /profiles/rewards/medals`). */
export interface MedalRewardGrant extends MedalGradeRef {
  sovereigns: number;
  warrants: number;
  xp: number;
}
/** Every degree the progress has reached, lower classes included: a counter that jumps
 *  straight past class III still pays class III. */
export function earnedMedalGrades(progress: ProfileProgress): MedalGradeRef[] {
  return PROFILE_MEDALS.flatMap((medal) => {
    const value = progress[medal.metric] ?? 0;
    return (medal.goals as readonly number[]).flatMap((goal, i) =>
      value >= goal ? [{ medalId: medal.id, grade: (3 - i) as MedalGrade }] : [],
    );
  });
}
/** Exact write shape, bounded slots and no duplicate medals. Ownership is checked by the server. */
export function parseAppearance(raw: unknown): ProfileAppearance | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const v = raw as Record<string, unknown>;
  if (Object.keys(v).some((k) => k !== 'portrait' && k !== 'slots' && k !== 'look')) return null;
  if (
    !Number.isInteger(v.portrait) ||
    Number(v.portrait) < 1 ||
    Number(v.portrait) > PORTRAIT_COUNT
  )
    return null;
  if (!Array.isArray(v.slots) || v.slots.length !== MEDAL_SLOTS) return null;
  const ids = new Set(PROFILE_MEDALS.map((m) => m.id as string));
  if (v.slots.some((id) => id !== null && (typeof id !== 'string' || !ids.has(id)))) return null;
  const worn = v.slots.filter((id) => id !== null);
  if (new Set(worn).size !== worn.length) return null;
  const look = parseLook(v.look);
  if (look === null) return null;
  return {
    portrait: Number(v.portrait),
    slots: [...v.slots] as ProfileAppearance['slots'],
    ...(Object.keys(look).length ? { look } : {}),
  };
}
/** `look`: absent, or an object whose every key is a kind wearing a cosmetic of that kind. */
function parseLook(raw: unknown): ProfileLook | null {
  if (raw === undefined) return {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const look: ProfileLook = {};
  for (const [kind, id] of Object.entries(raw)) {
    const entry = PROFILE_LOOKS.find((l) => l.kind === kind && l.id === id);
    if (!entry) return null;
    look[entry.kind] = entry.id;
  }
  return look;
}
