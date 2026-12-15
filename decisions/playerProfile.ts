import { parseCareer } from './playerCareer';
import {
  BOT_PROFILE_HISTORY_LIMIT,
  PROFILE_MEDALS,
  ownedLooks,
  parseAppearance,
  medalGrade,
  type PlayerProfile,
  type ProfileFriendship,
  type ProfileAppearance,
  type ProfileMedalId,
  type ProfileProgress,
  type ProfileMetric,
  type BotProfileMatch,
} from '../packages/protocol/src/playerProfile';

export function profileMetricKey(metric: ProfileMetric): string {
  return 'profile.metric.' + metric.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
}

function historyId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(value);
}

function parseBotMatch(raw: unknown): BotProfileMatch | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (
    !historyId(row.matchId) ||
    !historyId(row.mapId) ||
    typeof row.endedAt !== 'number' ||
    !Number.isSafeInteger(row.endedAt) ||
    row.endedAt < 0 ||
    row.endedAt > 8_640_000_000_000_000 ||
    (row.outcome !== 'win' && row.outcome !== 'draw' && row.outcome !== 'loss') ||
    typeof row.xp !== 'number' ||
    !Number.isSafeInteger(row.xp) ||
    row.xp < 0 ||
    (row.place !== null &&
      (typeof row.place !== 'number' || !Number.isSafeInteger(row.place) || row.place < 1))
  )
    return null;
  return {
    matchId: row.matchId,
    mapId: row.mapId,
    endedAt: row.endedAt,
    outcome: row.outcome,
    xp: row.xp,
    place: row.place,
  };
}

function parseFriendship(raw: unknown): ProfileFriendship | undefined {
  if (!raw || typeof raw !== 'object' || !('kind' in raw)) return undefined;
  if (raw.kind === 'incoming' && 'accountId' in raw && typeof raw.accountId === 'string' && raw.accountId)
    return { kind: 'incoming', accountId: raw.accountId };
  if (raw.kind === 'none' || raw.kind === 'outgoing' || raw.kind === 'friend') return { kind: raw.kind };
  return undefined;
}

/** Strict read boundary for cached/network data; no arbitrary URL, CSS or grade. */
export function parsePlayerProfile(raw: unknown): PlayerProfile | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const v = raw as Record<string, unknown>;
  const appearance = parseAppearance({ portrait: v.portrait, slots: v.slots });
  if (
    !appearance ||
    typeof v.login !== 'string' ||
    v.login.length > 64 ||
    typeof v.xp !== 'number' ||
    !Number.isSafeInteger(v.xp) ||
    v.xp < 0 ||
    (v.kind !== undefined && v.kind !== 'bot') ||
    (v.kind === 'bot' && !Number.isSafeInteger(v.xp))
  )
    return null;
  if (!v.progress || typeof v.progress !== 'object' || Array.isArray(v.progress)) return null;
  const source = v.progress as Record<string, unknown>;
  const progress: ProfileProgress = {};
  for (const { metric } of PROFILE_MEDALS) {
    const value = source[metric];
    if (
      value !== undefined &&
      (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    )
      return null;
    if (typeof value === 'number') progress[metric] = value;
  }
  const career = v.career == null ? v.career : parseCareer(v.career);
  if (v.career != null && !career) return null;
  let statistics: PlayerProfile['statistics'];
  if (v.statistics !== undefined) {
    const st = v.statistics as { matches?: unknown; wins?: unknown } | null;
    if (
      !st ||
      !Number.isSafeInteger(st.matches) ||
      !Number.isSafeInteger(st.wins) ||
      Number(st.wins) < 0 ||
      Number(st.matches) < Number(st.wins)
    )
      return null;
    statistics = { matches: Number(st.matches), wins: Number(st.wins) };
  }
  const startingMatches = v.startingMatches;
  if (startingMatches !== undefined && (
    v.kind !== 'bot' || typeof startingMatches !== 'number' || !Number.isSafeInteger(startingMatches) ||
    startingMatches < 0 || startingMatches > (progress.matches ?? 0)
  )) return null;
  let corporation: PlayerProfile['corporation'];
  if (v.corporation === null) corporation = null;
  else if (v.corporation !== undefined) {
    const c = v.corporation as { id?: unknown; name?: unknown } | null;
    if (
      !c ||
      !historyId(c.id) ||
      typeof c.name !== 'string' ||
      !c.name.trim() ||
      c.name.length > 128
    )
      return null;
    corporation = { id: c.id, name: c.name };
  }
  const history = v.matchHistory === undefined ? v.recentMatches : v.matchHistory;
  let recentMatches: BotProfileMatch[] | undefined;
  if (history !== undefined) {
    if (
      (v.matchHistory === undefined && v.kind !== 'bot') ||
      !Array.isArray(history) ||
      history.length > BOT_PROFILE_HISTORY_LIMIT
    )
      return null;
    recentMatches = [];
    for (const raw of history) {
      const match = parseBotMatch(raw);
      if (!match) return null;
      recentMatches.push(match);
    }
  }
  const totals = v.economyTotals as PlayerProfile['economyTotals'];
  if (totals !== undefined && (!totals ||
    ![totals.explored, totals.worlds, totals.buildings].every(n => Number.isSafeInteger(n) && n >= 0))) return null;
  const friendship = parseFriendship(v.friendship);
  // Season cosmetics are decoration: a malformed field drops itself, never the card.
  const look = parseAppearance({ portrait: v.portrait, slots: v.slots, look: v.look })?.look;
  const seasonMedals = Array.isArray(v.seasonMedals)
    ? v.seasonMedals.filter(
        (m): m is { seasonId: string; grade: 1 | 2 | 3 } =>
          !!m &&
          typeof m === 'object' &&
          typeof m.seasonId === 'string' &&
          /^[a-z0-9_]{1,64}$/.test(m.seasonId) &&
          [1, 2, 3].includes(m.grade),
      ).map((m) => ({ seasonId: m.seasonId, grade: m.grade }))
    : [];
  const looks = Array.isArray(v.ownedLooks) && v.kind !== 'bot'
    ? ownedLooks(v.ownedLooks.filter((id): id is string => typeof id === 'string'))
    : undefined;
  return {
    ...appearance,
    ...(look ? { look } : {}),
    ...(seasonMedals.length ? { seasonMedals } : {}),
    ...(looks ? { ownedLooks: looks } : {}),
    ...(friendship ? { friendship } : {}),
    ...(totals ? { economyTotals: { explored: totals.explored, worlds: totals.worlds, buildings: totals.buildings } } : {}),
    ...(career !== undefined ? { career } : {}),
    ...(statistics !== undefined ? { statistics } : {}),
    ...(corporation !== undefined ? { corporation } : {}),
    login: v.login,
    xp: v.xp,
    progress,
    slots: appearance.slots.map((id) => (id && medalGrade(id, progress) ? id : null)),
    ...(v.premium === true ? { premium: true } : {}),
    ...(v.kind === 'bot' ? { kind: 'bot' as const } : {}),
    ...(startingMatches !== undefined ? { startingMatches } : {}),
    ...(v.matchHistory !== undefined ? { matchHistory: recentMatches } : recentMatches !== undefined ? { recentMatches } : {}),
  };
}

// Keep legacy gaps in storage until the owner edits the order. The UI always uses dense indices.
export const wornMedals = (appearance: ProfileAppearance): ProfileMedalId[] =>
  appearance.slots.filter((id) => id !== null);

export function placeProfileMedal(
  appearance: ProfileAppearance,
  slot: number,
  id: ProfileMedalId | null,
): ProfileAppearance {
  if (!Number.isInteger(slot) || slot < 0 || slot >= appearance.slots.length) return appearance;
  const worn = wornMedals(appearance);
  if (id === null) worn.splice(slot, 1);
  else {
    const old = worn.indexOf(id);
    if (old >= 0) worn.splice(old, 1);
    else if (worn.length >= appearance.slots.length) return appearance;
    worn.splice(slot, 0, id);
  }
  return { ...appearance, slots: appearance.slots.map((_, i) => worn[i] ?? null) };
}

/** Left breast in portrait percentages, then the angle of the fabric. The newer tunics
 *  share a cut except for portrait 29. Centre closures need a narrower rack. */
const FITS: Partial<Record<number, readonly [number, number, number, number]>> = {
  // The Frontier officer's gold chest bars end at y=466 in a 640px viewBox.
  0: [56, 74, 18, 0],
  1: [47.5, 60, 26.8, 2.4],
  2: [53, 60.5, 23, 1.4],
  3: [48, 60, 26, 2.8],
  4: [53, 60.5, 23, 1],
  5: [48, 60, 26, 2.4],
  6: [53, 60.6, 22.7, -1.2],
  7: [50, 60.5, 25, 1.6],
  8: [48, 60, 26, 1.4],
  9: [53, 60.5, 23, 2.1],
  10: [53.35, 60.7, 23.1, 1.25],
  29: [53, 60.5, 23, 1.5],
};
export function tunicFit(portrait: number): string {
  const [left, top, width, angle] = FITS[portrait] ?? [47.2, 60.1, 26.1, 1.8];
  return `--rack-x:${left}%;--rack-y:${top}%;--rack-width:${width}%;--rack-angle:${angle}deg`;
}
