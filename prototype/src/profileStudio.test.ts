import { describe, expect, it } from 'vitest';
import {
  defaultAppearance,
  PROFILE_MEDALS,
  type PlayerProfile,
} from '../../packages/protocol/src/playerProfile';
import {
  appearanceOf,
  lookBannerClass,
  toggleLook,
  medalEmblem,
  portraitSrc,
  profileSaveBarHtml,
  profileStudioHtml,
  type StudioState,
} from './profileStudio';
import { setLocale } from '../../localization/runtime';
import { LOOK_PORTRAITS, PORTRAITS, RESPECT_MEDAL, TUTORIAL_MEDAL } from './profileArt';
import { tutorialMedalHtml } from './tutorialMedal';

const state: StudioState = {
  owner: true,
  preview: false,
  selected: 0,
  ready: true,
  saving: false,
  dirty: false,
  notice: '',
};
const profile: PlayerProfile = {
  ...defaultAppearance(),
  login: '<img src=x onerror=alert(1)>',
  xp: 0,
  progress: { wins: 10 },
};
describe('profile editor and public portrait', () => {
  it('offers all forty portraits and no empty medal positions', () => {
    const html = profileStudioHtml(profile, state);
    expect([...html.matchAll(/data-portrait="/g)]).toHaveLength(40);
    expect(html).not.toContain('data-slot=');
    expect(html).not.toContain('data-ps="remove"');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img src=x');
  });
  it('public and owner preview render the same tunic, and no editing controls', () => {
    const worn = { ...profile, slots: [...profile.slots] };
    worn.slots[9] = 'first';
    const publicView = profileStudioHtml(worn, { ...state, owner: false });
    const preview = profileStudioHtml(worn, { ...state, preview: true });
    const cloth = (html: string) => /<div class="ps-cloth".*?<\/div>/.exec(html)?.[0];
    expect(cloth(preview)).toBe(cloth(publicView));
    expect(publicView).not.toMatch(/data-portrait=|data-slot=|data-medal=|data-ps=/);
    for (const html of [publicView, preview]) {
      expect(html).toContain('data-award="first" aria-haspopup="dialog"');
      expect(html).toContain('<span class="ar-art"><span class="ps-medal"');
      expect(html).toContain('<template><h3>');
      expect(html).toContain('class="earned" aria-current="true">II · 10');
      expect(html).toMatch(/<details class="ps-achievements">\s*<summary>[^<]+<\/summary>\s*<details class="ps-medal-section">/);
      expect(html.match(/<details/g)).toHaveLength(2);
    }
    expect(publicView).toContain('>II</i>');
    expect(publicView).not.toContain('>III</i>');
  });
  it('opens a single-class award with its own requirement and no extra thresholds', () => {
    setLocale('ru');
    const slots = [...profile.slots];
    slots[0] = 'tutorial';
    const html = profileStudioHtml({ ...profile, slots, progress: { tutorial: 1 } }, { ...state, owner: false });
    expect(html).toContain('data-award="tutorial" aria-haspopup="dialog"');
    expect(html).toContain('<b>Выпускник академии</b><small>III степень</small>');
    expect(html).toContain('Обучение пройдено целиком');
    expect(html).not.toContain('ps-goals');
  });
  it('pins the first five and folds the next ten into two ribbon rows', () => {
    const full = { ...profile, slots: PROFILE_MEDALS.map((m) => m.id) };
    const html = profileStudioHtml(full, { ...state, tab: 'medals' });
    expect([...html.matchAll(/data-slot="/g)]).toHaveLength(15);
    expect(html).toContain('data-ps="earlier" disabled');
    expect(html).not.toContain('data-ps="later" disabled');
    for (const n of [1, 5, 6, 10, 11, 15]) {
      const pub = profileStudioHtml({ ...full, slots: full.slots.slice(0, n) }, { ...state, owner: false });
      expect([...pub.matchAll(/class="ps-pin"/g)]).toHaveLength(Math.min(n, 5));
      expect([...pub.matchAll(/class="ps-ribbon"/g)]).toHaveLength(Math.max(0, n - 5));
      expect([...pub.matchAll(/class="ps-ribbons"/g)]).toHaveLength(Math.ceil(n / 5) - 1);
    }
  });
  it('every medal tells the chest rack where its ribbon starts', () => {
    for (const { id } of PROFILE_MEDALS) {
      const style = /style="([^"]*)"/.exec(medalEmblem(id, 3))?.[1] ?? '';
      const rx = Number(/--rx:([\d.]+)/.exec(style)?.[1]);
      const ry = Number(/--ry:([\d.]+)/.exec(style)?.[1]);
      expect(rx, id).toBeGreaterThan(0.4);
      expect(rx, id).toBeLessThan(0.6);
      expect(ry, id).toBeGreaterThan(0);
      expect(ry, id).toBeLessThan(0.15);
    }
  });
  it('English and Russian both localize the collection and grade guidance', () => {
    for (const locale of ['en', 'ru'] as const) {
      setLocale(locale);
      const html = profileStudioHtml(profile, state);
      expect(html).not.toMatch(/profile\.(metric|medal|portrait|autoGrade)/);
      expect(html).toContain(locale === 'en' ? 'Class II' : 'II степень');
    }
  });
});

describe('profile tabs, collection order and save bar (UIX-15.3)', () => {
  const panel = (html: string, id: string) =>
    new RegExp(`<div class="ps-panel" role="tabpanel" id="ps-panel-${id}"[^>]*>`).exec(html)?.[0] ??
    '';
  const panelBody = (html: string, id: string) => {
    const open = panel(html, id);
    const from = html.indexOf(open) + open.length;
    const next = html.indexOf('<div class="ps-panel"', from);
    return html.slice(from, next < 0 ? undefined : next);
  };

  it('the owner editor opens on the portrait tab and hides the other two', () => {
    const html = profileStudioHtml(profile, state, '<div class="pf-grid">career</div>');
    expect([...html.matchAll(/role="tab" /g)]).toHaveLength(3);
    expect(html).toMatch(/data-pstab="portrait"[^>]*aria-selected="true"[^>]*tabindex="0"/);
    expect(html).toMatch(/data-pstab="medals"[^>]*aria-selected="false"[^>]*tabindex="-1"/);
    expect(panel(html, 'portrait')).not.toContain('hidden');
    expect(panel(html, 'medals')).toContain('hidden');
    expect(panel(html, 'career')).toContain('hidden');
    expect(panelBody(html, 'portrait')).toContain('data-portrait="1"');
    expect(panelBody(html, 'medals')).not.toContain('data-slot=');
    expect(panelBody(html, 'medals')).toContain('data-medal=');
    expect(panelBody(html, 'career')).toContain('career');
  });

  it('the open tab follows the state', () => {
    const html = profileStudioHtml(profile, { ...state, tab: 'career' });
    expect(html).toMatch(/data-pstab="career"[^>]*aria-selected="true"/);
    expect(panel(html, 'career')).not.toContain('hidden');
    expect(panel(html, 'portrait')).toContain('hidden');
  });

  it('the preview and the public card have no tabs and print the career under the card', () => {
    for (const view of [
      { ...state, preview: true },
      { ...state, owner: false },
    ]) {
      const html = profileStudioHtml(profile, view, '<div class="pf-grid">career</div>');
      expect(html).not.toContain('role="tablist"');
      expect(html).toMatch(/<\/div><\/div><div class="pf-grid">career<\/div><\/section>$/);
    }
  });

  it('the preview toggle sits on the card, for the owner only', () => {
    const own = profileStudioHtml(profile, state);
    expect(own).toMatch(/<div class="ps-card">.*data-ps="mode".*<\/div><div class="ps-side">/);
    expect(profileStudioHtml(profile, { ...state, owner: false })).not.toContain('data-ps="mode"');
  });

  it('earned medals come first, each with its progress share for the bar', () => {
    // 25 completed matches: «Ветеран» (service) has grade III, every other medal is locked.
    const veteran = { ...profile, progress: { matches: 25 } };
    const order = [...profileStudioHtml(veteran, state).matchAll(/data-medal="([a-z]+)"/g)].map(
      (m) => m[1],
    );
    expect(order[0]).toBe('service');
    expect(order).toHaveLength(15); // «Слово чести» (likes) joined 2026-12-02
    const card = /<button data-medal="service"[^>]*>/.exec(profileStudioHtml(veteran, state))?.[0];
    expect(card).toContain('--p:25%'); // 25 of the 100 matches for grade II
    expect(card).not.toContain('locked');
  });

  it('the tutorial medal wears its own art and opens with the course', () => {
    const graduate = { ...profile, progress: { tutorial: 1 } };
    const card =
      /<button data-medal="tutorial".*?<\/button>/.exec(profileStudioHtml(graduate, state))?.[0] ??
      '';
    expect(card).toContain(TUTORIAL_MEDAL);
    expect(card).not.toContain('<i>');
    expect(card).not.toContain('locked');
    const locked = /<button data-medal="tutorial"[^>]*>/.exec(
      profileStudioHtml(profile, state),
    )?.[0];
    expect(locked).toContain('locked');
    for (const locale of ['en', 'ru'] as const) {
      setLocale(locale);
      const win = tutorialMedalHtml('later');
      expect(win).toContain(TUTORIAL_MEDAL);
      expect(win).not.toMatch(/profile\.(tutorial|medal)\./);
      expect(tutorialMedalHtml('saving')).toMatch(/role="status" aria-live="polite"><\/p>/);
    }
  });

  it('the save bar exists only for the owner with unsaved changes', () => {
    expect(profileSaveBarHtml(state)).toBe('');
    expect(profileSaveBarHtml({ ...state, owner: false, dirty: true })).toBe('');
    const bar = profileSaveBarHtml({ ...state, dirty: true });
    expect(bar).toContain('data-ps="cancel"');
    expect(bar).toContain('data-ps="save"');
    expect(bar).not.toContain('disabled');
    const saving = profileSaveBarHtml({ ...state, dirty: true, saving: true });
    expect([...saving.matchAll(/disabled/g)]).toHaveLength(2);
    // The editor itself no longer carries Save and Cancel.
    expect(profileStudioHtml(profile, { ...state, dirty: true })).not.toMatch(
      /data-ps="(save|cancel)"/,
    );
  });
});

describe('respect medal (likes, owner 2026-12-02)', () => {
  it('wears its own art and, unlike the single-class medals, shows its degree', () => {
    const liked = { ...profile, progress: { likes: 120 } };
    const card = /<button data-medal="respect".*?<\/button>/.exec(profileStudioHtml(liked, state))?.[0] ?? '';
    expect(card).toContain(RESPECT_MEDAL);
    expect(card).toContain('<i>II</i>');
    expect(card).not.toContain('locked');
  });
});

describe('season looks on the card (owner 2026-11-26)', () => {
  const dressed: PlayerProfile = {
    ...profile,
    portrait: 7,
    look: { portrait: 'frontier_officer_portrait', frame: 'frontier_portrait_frame' },
    ownedLooks: ['frontier_officer_portrait', 'frontier_portrait_frame', 'frontier_profile_banner'],
    seasonMedals: [{ seasonId: 'frontier_fleet_2026', grade: 1 }],
  };
  it('a worn season portrait replaces the numbered one, and the frame dresses the stage', () => {
    expect(portraitSrc(dressed)).toBe(LOOK_PORTRAITS.frontier_officer_portrait);
    expect(portraitSrc({ portrait: 7 })).toBe(PORTRAITS[6]);
    const html = profileStudioHtml(dressed, { ...state, preview: true });
    expect(html).toContain('ps-stage look-frame');
    expect(html).toContain(`src="${LOOK_PORTRAITS.frontier_officer_portrait}"`);
    expect(lookBannerClass(dressed)).toBe('');
    expect(lookBannerClass({ look: { banner: 'frontier_profile_banner' } })).toBe(' look-banner');
  });
  it('the owner toggles only owned looks; nothing to wear means no season block', () => {
    setLocale('ru');
    const html = profileStudioHtml(dressed, state);
    expect(html).toContain('<h3>Сезон</h3>');
    expect(html).toMatch(/data-look="frontier_officer_portrait"\s+aria-pressed="true"/);
    expect(html).toMatch(/data-look="frontier_profile_banner"\s+aria-pressed="false"/);
    expect(profileStudioHtml(profile, state)).not.toContain('data-look=');
  });
  it('a toggle wears an owned look, replaces its kind, and takes it off on a second press', () => {
    expect(toggleLook(dressed, 'frontier_profile_banner')).toEqual({
      look: { ...dressed.look, banner: 'frontier_profile_banner' },
      stage: false,
    });
    expect(toggleLook(dressed, 'frontier_officer_portrait')).toEqual({
      look: { frame: 'frontier_portrait_frame' },
      stage: true,
    });
    expect(toggleLook({ ...dressed, ownedLooks: [] }, 'frontier_profile_banner')).toBeNull();
    expect(toggleLook(dressed, 'livery')).toBeNull();
    expect(appearanceOf({ ...dressed, look: {} })).not.toHaveProperty('look');
    expect(appearanceOf(dressed).look).toEqual(dressed.look);
  });
  it('season medals show on the public card, highest degree', () => {
    setLocale('ru');
    const html = profileStudioHtml(dressed, { ...state, owner: false });
    expect(html).toContain('ps-season-medal');
    expect(html).toContain('data-award="season-frontier_fleet_2026" aria-haspopup="dialog"');
    expect(html).toContain('Пограничный флот · Уровень 50 · Флотский пропуск');
    expect(html).toContain('Медаль сезона · I степень');
    expect(html).not.toContain('data-look=');
  });
});
