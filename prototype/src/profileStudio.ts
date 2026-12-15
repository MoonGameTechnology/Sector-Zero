import economy from '../../data/metaEconomy.json';
import {
  PROFILE_LOOKS,
  PROFILE_MEDALS,
  medalGrade,
  type ProfileAppearance,
  type ProfileLook,
  type ProfileLookId,
  type MedalGrade,
  type PlayerProfile,
  type ProfileMedalId,
} from '../../packages/protocol/src/playerProfile';
import { tunicFit, profileMetricKey, wornMedals } from '../../decisions/playerProfile';
import { t } from '../../localization/runtime';
import { esc } from './format';
import {
  PORTRAITS,
  MEDAL_ATLAS,
  CONTRIBUTION_MEDAL,
  TUTORIAL_MEDAL,
  RESPECT_MEDAL,
  LOOK_PORTRAITS,
  SEASON_MEDAL,
} from './profileArt';

export const gradeRoman = (grade: number): string => ['', 'I', 'II', 'III'][grade] ?? '';
export const portraitName = (id: number): string => t(`profile.portrait.${id}`);
export function medalName(id: ProfileMedalId, profile: PlayerProfile): string {
  const grade = medalGrade(id, profile.progress);
  return (
    t(`profile.medal.${id}`) +
    (grade ? ` · ${t('profile.grade', { grade: gradeRoman(grade) })}` : '')
  );
}
/** Single-class medals drawn on their own, outside the graded atlas. */
const OWN_ART: Partial<Record<ProfileMedalId, string>> = {
  contribution: CONTRIBUTION_MEDAL,
  tutorial: TUTORIAL_MEDAL,
  respect: RESPECT_MEDAL,
};
/** Where each medal's ribbon starts in its picture, as fractions of the cell: centre x, top
 *  y. The atlas medals are not centred in their 4 × 3 cells, so the chest rack reads these
 *  (`--rx`, `--ry` in profile.css) to hang every ribbon on one line. Atlas order. */
const ATLAS_RIBBON: readonly (readonly [number, number])[] = [
  [0.55, 0.089],
  [0.497, 0.089],
  [0.5, 0.099],
  [0.459, 0.099],
  [0.553, 0.065],
  [0.506, 0.065],
  [0.494, 0.065],
  [0.466, 0.065],
  [0.55, 0.019],
  [0.5, 0.023],
  [0.5, 0.028],
  [0.459, 0.023],
];
/** Both own-art medals share one drawing grid (viewBox 180 × 240). */
const OWN_RIBBON = [0.5, 0.055] as const;
/** A medal's emblem at one degree; also drawn by the medal reward window. */
export function medalEmblem(id: ProfileMedalId, grade?: MedalGrade): string {
  const art = OWN_ART[id];
  // A graded medal with its own art still shows its degree; single-class ones have none.
  const graded = (PROFILE_MEDALS.find((m) => m.id === id)?.goals.length ?? 1) > 1;
  if (art) return `<span class="ps-medal" style="background-image:url('${art}');background-size:100% 100%;--rx:${OWN_RIBBON[0]};--ry:${OWN_RIBBON[1]}" aria-hidden="true">${graded && grade ? `<i>${gradeRoman(grade)}</i>` : ''}</span>`;
  const index = PROFILE_MEDALS.findIndex((m) => m.id === id);
  const [rx, ry] = ATLAS_RIBBON[index] ?? OWN_RIBBON;
  return `<span class="ps-medal" style="background-image:url('${MEDAL_ATLAS}');background-position:${((index % 4) * 100) / 3}% ${Math.floor(index / 4) * 50}%;--rx:${rx};--ry:${ry}" aria-hidden="true">${grade ? `<i>${gradeRoman(grade)}</i>` : ''}</span>`;
}
const emblem = (id: ProfileMedalId, profile: PlayerProfile): string =>
  medalEmblem(id, medalGrade(id, profile.progress) ?? 3);

/** The card's portrait: a worn season portrait replaces the numbered one. */
export function portraitSrc(profile: Pick<PlayerProfile, 'portrait' | 'look'>): string {
  const look = profile.look?.portrait;
  return (look && LOOK_PORTRAITS[look]) ?? PORTRAITS[profile.portrait - 1] ?? PORTRAITS[0]!;
}
/** Classes a worn frame and banner add: the frame to the portrait, the banner to the header. */
export const lookFrameClass = (profile: Pick<PlayerProfile, 'look'>): string =>
  profile.look?.frame ? ' look-frame' : '';
export const lookBannerClass = (profile: Pick<PlayerProfile, 'look'>): string =>
  profile.look?.banner ? ' look-banner' : '';
/** The tile stays in the grid. Only its explanation enters the dialog on demand. */
function awardTile(
  key: string, art: string, name: string, grade: MedalGrade | null,
  reason: string, goals: readonly number[] = [],
): string {
  const degree = grade ? t('profile.grade', { grade: gradeRoman(grade) }) : '';
  const label = esc(degree ? `${name} · ${degree}` : name);
  const levels = goals.length > 1
    ? `<div class="ps-goals">${goals.map((goal, i) =>
      `<span${grade === 3 - i ? ' class="earned" aria-current="true"' : ''}>${gradeRoman(3 - i)} · ${goal}</span>`,
    ).join('')}</div>` : '';
  return `<button type="button" class="ps-award${key.startsWith('season-') ? ' ps-season-medal' : ''}"
      data-award="${esc(key)}" aria-haspopup="dialog" aria-label="${label}">
    <span class="ar-art">${art}</span><b>${esc(name)}</b><small>${esc(degree)}</small>
    <template><h3>${esc(name)}<small>${esc(degree)}</small></h3>
      <strong>${esc(t('arsenal.ways'))}</strong><p>${esc(reason)}</p>${levels}</template>
  </button>`;
}

function publicMedal(id: ProfileMedalId, profile: PlayerProfile): string {
  const medal = PROFILE_MEDALS.find(m => m.id === id)!;
  return awardTile(id, emblem(id, profile), t(`profile.medal.${id}`), medalGrade(id, profile.progress),
    t(profileMetricKey(medal.metric)), medal.goals);
}

const seasonMedalsHtml = (profile: PlayerProfile): string =>
  (profile.seasonMedals ?? []).map(m => {
    const season = economy.seasons.find(s => s.id === m.seasonId);
    const step = season?.milestones.find(s => s.free.medal === m.grade || s.premium.medal === m.grade);
    const terms = season && step
      ? [t(season.nameKey), t('arsenal.way.season.level', { n: step.level }),
        t(step.free.medal === m.grade ? 'season.free' : 'season.pass')].join(' · ')
      : t('arsenal.get.season');
    const art = `<span class="ps-medal" style="background-image:url('${SEASON_MEDAL}');background-size:100% 100%;--rx:.5;--ry:.055" aria-hidden="true"><i>${gradeRoman(m.grade)}</i></span>`;
    return awardTile(`season-${m.seasonId}`, art, t('meta.reward.medal'), m.grade, terms);
  }).join('');
const LOOK_NAME: Record<ProfileLookId, string> = {
  frontier_officer_portrait: 'meta.reward.portrait',
  frontier_portrait_frame: 'meta.reward.portrait_frame',
  frontier_profile_banner: 'meta.reward.banner',
};
/** The owner's season wardrobe: one toggle per owned look; nothing when none is owned. */
function wardrobeHtml(profile: PlayerProfile, disabled: boolean): string {
  const owned = PROFILE_LOOKS.filter((l) => profile.ownedLooks?.includes(l.id));
  if (!owned.length) return '';
  const buttons = owned
    .map(
      (l) =>
        `<button type="button" data-look="${l.id}" ${disabled ? 'disabled' : ''} aria-pressed="${profile.look?.[l.kind] === l.id}">${esc(t(LOOK_NAME[l.id]))}</button>`,
    )
    .join('');
  return `<h3>${t('profile.looks')}</h3><div class="ps-looks">${buttons}</div>`;
}

/** What the dossier saves: the card's portrait, slots and worn looks, copied. */
export function appearanceOf(profile: ProfileAppearance): ProfileAppearance {
  const look = profile.look && Object.keys(profile.look).length ? { look: { ...profile.look } } : {};
  return { portrait: profile.portrait, slots: [...profile.slots], ...look };
}
/** Pressing a wardrobe toggle: wearing a look replaces another of its kind, pressing it again
 *  takes it off. Null for a look the account does not own; `stage` when the portrait changes. */
export function toggleLook(
  profile: PlayerProfile,
  id: string | undefined,
): { look: ProfileLook; stage: boolean } | null {
  const entry = PROFILE_LOOKS.find((l) => l.id === id);
  if (!entry || !profile.ownedLooks?.includes(entry.id)) return null;
  const look: ProfileLook = { ...profile.look };
  if (look[entry.kind] === entry.id) delete look[entry.kind];
  else look[entry.kind] = entry.id;
  return { look, stage: entry.kind === 'portrait' };
}

/** Sections of the owner's editor (UIX-15.3): one job per tab instead of one long scroll. */
export const PROFILE_TABS = ['portrait', 'medals', 'career'] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number];
const TAB_KEY: Record<ProfileTab, string> = {
  portrait: 'profile.tab.portrait',
  medals: 'profile.tab.medals',
  career: 'profile.tab.career',
};
/** A tab id read back from the DOM, or null when it names no section. */
export const parseProfileTab = (raw: unknown): ProfileTab | null =>
  PROFILE_TABS.find((tab) => tab === raw) ?? null;

export interface StudioState {
  owner: boolean;
  preview: boolean;
  selected: number;
  ready: boolean;
  saving: boolean;
  dirty: boolean;
  notice: string;
  /** Open section of the owner's editor; the portrait when omitted. */
  tab?: ProfileTab;
}

// Colours follow the artwork in PROFILE_MEDALS order, independent of wear order.
const RIBBONS = [
  '#942c34', '#196274', '#284681', '#427047', '#226270', '#6e4175', '#b16916', '#216244',
  '#4e2639', '#164479', '#782444', '#264657', '#11536a', '#264d73', '#6b3a73',
];
const EDGES = ['#edc586', '#d2d7cd', '#9facbd', '#e4c47f'];

function paradeRack(worn: ProfileMedalId[]): string {
  const title = (id: ProfileMedalId) => esc(t(`profile.medal.${id}`));
  const pins = worn.slice(0, 5).map((id) =>
    `<span class="ps-pin" title="${title(id)}">${medalEmblem(id)}</span>`,
  );
  let rows = '';
  for (let offset = 5; offset < worn.length; offset += 5) {
    const row = worn.slice(offset, offset + 5).map((id) => {
      const i = PROFILE_MEDALS.findIndex((m) => m.id === id);
      const color = RIBBONS[i];
      return `<span class="ps-ribbon" title="${title(id)}" style="--cloth:${color};--edge-thread:${EDGES[i % 4]};--stripe:${i % 3 ? '#1e2338' : color}"></span>`;
    });
    rows += `<span class="ps-ribbons">${row.join('')}</span>`;
  }
  return `<div class="ps-cloth">${rows}<span class="ps-pins">${pins.join('')}</span></div>`;
}

/** One tunic for the profile, its preview and the player's Commander. */
export function paradePortrait(profile: ProfileAppearance, frame = ''): string {
  const fit = tunicFit(profile.look?.portrait ? 0 : profile.portrait);
  const title = profile.look?.portrait ? t(LOOK_NAME[profile.look.portrait]) : portraitName(profile.portrait);
  return `<div class="ps-stage${frame}" style="${fit}"><img class="ps-portrait" src="${portraitSrc(profile)}" alt="${esc(title)}">${paradeRack(wornMedals(profile))}</div>`;
}

function orderEditor(profile: PlayerProfile, selected: number, disabled: boolean): string {
  const worn = wornMedals(profile);
  const id = worn[selected];
  if (!id) return '';
  const off = (limit = false) => (disabled || limit ? ' disabled' : '');
  const buttons = worn.map((item, i) =>
    `<button type="button" data-slot="${i}"${off()} aria-pressed="${selected === i}" aria-label="${esc(t('profile.slot', { n: i + 1 }) + ' · ' + medalName(item, profile))}"><small>${i + 1}</small>${emblem(item, profile)}</button>`,
  );
  return `<div class="ps-slots" role="group" aria-label="${esc(t('profile.slots'))}">${buttons.join('')}</div>
    <div class="ps-order">
      <div class="ps-zoom" aria-hidden="true">${paradePortrait(profile)}</div>
      <div class="ps-selection" aria-live="polite">${emblem(id, profile)}<div>${t('profile.slot', { n: selected + 1 })}<b>${esc(medalName(id, profile))}</b></div></div>
      <div class="ps-order-actions">
        <button type="button" data-ps="earlier"${off(selected === 0)}>← ${t('profile.earlier')}</button>
        <button type="button" data-ps="later"${off(selected === worn.length - 1)}>${t('profile.later')} →</button>
        <button type="button" data-ps="remove"${off()}>${t('profile.remove')}</button>
      </div>
    </div>`;
}

/** All images come from the static import registry; metadata is escaped text.
 *  `career` is the dossier's own markup: the owner's editor gives it the Career tab,
 *  every other view prints it under the card. */
export function profileStudioHtml(profile: PlayerProfile, state: StudioState, career = ''): string {
  const edit = state.owner && !state.preview;
  const disabled = !state.ready || state.saving;
  const worn = wornMedals(profile);
  // The preview toggle switches the card itself, so it lives under the card.
  const mode = state.owner
    ? `<button type="button" class="ps-mode" data-ps="mode" aria-pressed="${state.preview}">${t(state.preview ? 'profile.customize' : 'profile.preview')}</button>`
    : '';
  const frame = lookFrameClass(profile) + (profile.premium ? ' premium-frame' : '');
  const stage = `<div class="ps-card">${paradePortrait(profile, frame)}<div class="ps-caption"><b>${esc(profile.login || t('auth.commander'))}</b><span>${t('profile.worn', { n: worn.length })}</span></div>${mode}</div>`;
  const gallery = `<h3>${t('profile.portraits')}</h3><div class="ps-portraits">${PORTRAITS.map((src, i) => `<button data-portrait="${i + 1}" ${disabled ? 'disabled' : ''} aria-pressed="${profile.portrait === i + 1}" title="${esc(portraitName(i + 1))}" aria-label="${esc(portraitName(i + 1))}"><img src="${src}" loading="lazy" alt=""></button>`).join('')}</div>`;
  // Earned medals first, in catalog order; the bar under each card draws its «N / M».
  const earnedFirst = [...PROFILE_MEDALS].sort(
    (a, b) =>
      Number(medalGrade(a.id, profile.progress) === null) -
      Number(medalGrade(b.id, profile.progress) === null),
  );
  const collection = `<h3>${t('profile.collection')}</h3><p>${t('profile.auto-grade')}</p><div class="ps-collection">${earnedFirst
    .map((m) => {
      const grade = medalGrade(m.id, profile.progress);
      const next = grade === null ? m.goals[0] : grade === 3 ? m.goals[1] : grade === 2 ? m.goals[2] : undefined;
      const target = next ?? m.goals[m.goals.length - 1]!;
      const progress = profile.progress[m.metric] ?? 0;
      const share = Math.min(100, Math.round((progress / target) * 100));
      return `<button data-medal="${m.id}" ${disabled || grade === null ? 'disabled' : ''} class="${grade === null ? 'locked' : ''}" style="--p:${share}%" aria-pressed="${worn.includes(m.id)}">${emblem(m.id, profile)}<span><b>${esc(medalName(m.id, profile))}</b><small>${t(profileMetricKey(m.metric))}</small><small>${progress} / ${target} · ${t(grade === 1 ? 'profile.highest' : grade === null ? 'profile.locked' : next === undefined ? 'profile.awarded' : 'profile.next-grade')}</small></span></button>`;
    })
    .join('')}</div>`;
  const season = seasonMedalsHtml(profile);
  const publicMedals = `<div class="ps-public-medals">${season}${worn.length ? worn.map(id => publicMedal(id, profile)).join('') : season ? '' : `<p>${t('profile.no-worn')}</p>`}</div>`;
  const tab = state.tab ?? 'portrait';
  const tabs = `<div class="ps-tabs" role="tablist" aria-label="${esc(t('profile.tabs'))}">${PROFILE_TABS.map((id) => `<button type="button" role="tab" id="ps-tab-${id}" data-pstab="${id}" aria-controls="ps-panel-${id}" aria-selected="${id === tab}" tabindex="${id === tab ? 0 : -1}">${t(TAB_KEY[id])}</button>`).join('')}</div>`;
  const panel = (id: ProfileTab, html: string): string =>
    `<div class="ps-panel" role="tabpanel" id="ps-panel-${id}" aria-labelledby="ps-tab-${id}"${id === tab ? '' : ' hidden'}>${html}</div>`;
  const side = edit
    ? tabs +
      panel('portrait', wardrobeHtml(profile, disabled) + gallery) +
      panel(
        'medals',
        `<h3>${t('profile.slots')}</h3><p>${t('profile.choose-slot')}</p>${orderEditor(profile, state.selected, disabled)}${collection}`,
      ) +
      panel('career', career)
    : `<details class="ps-achievements">
        <summary>${esc(t('news.filter.ach'))}</summary>
        <details class="ps-medal-section">
          <summary>${esc(t('profile.tab.medals'))}<span>${worn.length + (profile.seasonMedals?.length ?? 0)}</span></summary>
          ${publicMedals}
        </details>
      </details>`;
  return `<section class="ps-studio"><p class="ps-notice" role="status" aria-live="polite">${esc(state.notice)}</p><div class="ps-layout">${stage}<div class="ps-side">${side}</div></div>${edit ? '' : career}</section>`;
}

/** Cancel and Save as a bar under the dossier, shown only while there is something to
 *  save (UIX-15.3): two greyed-out buttons above the portrait told the player nothing. */
export function profileSaveBarHtml(state: StudioState): string {
  if (!state.owner || !(state.dirty || state.saving)) return '';
  const off = !state.ready || state.saving ? ' disabled' : '';
  return `<div class="ps-savebar"><button type="button" data-ps="cancel"${off}>${t('profile.cancel')}</button><button type="button" class="ps-save" data-ps="save"${off}>${t(state.saving ? 'profile.saving' : 'profile.save')}</button></div>`;
}
