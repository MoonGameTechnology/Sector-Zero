import { LOCALE_LABEL } from '../../localization';
import { t } from '../../localization/runtime';
import { parsePlayerProfile } from '../../decisions/playerProfile';
import { CORP_LANGUAGES, CORP_NOTE_MAX, parseCorpRecruitment, type CorpRecruitment } from '../../packages/protocol/src/corpRecruitment';
import { parseCorpRecord, parseMemberships, sortMembers, type CorpRecord, type CorpMembership } from './corp';
import { corpShowcaseHtml } from './corpFacilitiesView';
import { corpEmblem } from './corpEmblems';
import { esc, nfmt } from './format';
import { portraitSrc } from './profileStudio';
import { PublicCorpBattleHistory } from './publicCorpBattleHistory';
import orbit from '../art/corp/backdrops/orbit.webp';
import headquarters from '../art/corp/standard/headquarters-3.webp';

type Session = { base: string; token: string };
type Viewer = 'head' | 'free' | 'member' | 'read' | { pending: string };
const blank: CorpRecruitment = { note: '', experience: 'any', language: null, from: null, to: null };
const experiences = { any: 'corp.public.any', new: 'corp.public.new', experienced: 'corp.public.experienced' };
const roles = { head: 'corp.role.head', officer: 'corp.role.officer', member: 'corp.role.member', recruit: 'corp.role.recruit' };
const clock = (hour: number) => String(hour).padStart(2, '0');
const initial = (name: string) => esc((Array.from(name.trim())[0] ?? '?').toUpperCase());
const icons = {
  people: 'M15 20v-2a6 6 0 0 0-12 0v2M12.5 6.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M16 3a3.6 3.6 0 0 1 0 7m1 3q5 1 5 7',
  time: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 5v7l5 3',
  language: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2c-6 3-6 17 0 20 6-3 6-17 0-20',
  battle: 'M2 2l16 16m-4 0 4-4m0 4 3 3M22 2 6 18m4 0-4-4m0 4-3 3',
  influence: 'M12 1Q13 11 23 12 13 13 12 23 11 13 1 12 11 11 12 1Z',
  send: 'M2 3l20 9-20 9 4-9Z M6 12h16',
};
const icon = (key: keyof typeof icons) =>
  `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="${icons[key]}"/></svg>`;
function editor(d: CorpRecruitment, busy: boolean): string {
  const option = (value: string | number, text: string, current: unknown) =>
    `<option value="${value}"${value === current ? ' selected' : ''}>${esc(text)}</option>`;
  const hour = (field: 'from' | 'to') =>
    `<label>${esc(t(field === 'from' ? 'corp.public.from' : 'corp.public.to'))}<select name="${field}"><option value="">—</option>` +
    Array.from({ length: 24 }, (_, i) => option(i, clock(i) + ':00', d[field])).join('') + '</select></label>';
  return `<form class="pf-recruit"><fieldset${busy ? ' disabled' : ''}><legend>${esc(t('corp.public.edit'))}</legend>` +
    `<label>${esc(t('corp.public.message'))}<textarea name="note" rows="4" maxlength="${CORP_NOTE_MAX}">${esc(d.note)}</textarea></label>` +
    `<label>${esc(t('corp.public.accept'))}<select name="experience">` +
    Object.entries(experiences).map(([v, key]) => option(v, t(key), d.experience)).join('') + '</select></label>' +
    `<label>${esc(t('settings.language'))}<select name="language"><option value="">—</option>` +
    CORP_LANGUAGES.map(id => option(id, LOCALE_LABEL[id], d.language)).join('') + '</select></label>' +
    `<div>${hour('from')}${hour('to')}</div></fieldset></form>`;
}

function readDraft(root: HTMLElement): CorpRecruitment {
  const form = new FormData(root.querySelector<HTMLFormElement>('.pf-recruit')!);
  const hour = (key: string) => form.get(key) ? Number(form.get(key)) : null;
  return { note: String(form.get('note')), experience: form.get('experience') as CorpRecruitment['experience'],
    language: (form.get('language') || null) as CorpRecruitment['language'], from: hour('from'), to: hour('to') };
}

export class PublicCorporationCard {
  readonly battles: PublicCorpBattleHistory;
  private photo = '';
  private confirm = false;
  private busy = false;
  private error = '';
  private draft: CorpRecruitment | null = null;

  constructor(private readonly session: Session, private readonly corp: CorpRecord,
    private readonly members: CorpMembership[], private readonly viewer: Viewer,
    private notice: CorpRecruitment) {
    this.battles = new PublicCorpBattleHistory(`${session.base}/ava/record/${encodeURIComponent(corp.corpId)}`, session.token);
  }

  get editing(): boolean { return !!this.draft; }

  async loadPortrait(paint: () => void): Promise<void> {
    const head = this.members.find(m => m.role === 'head');
    if (!head || this.viewer === 'read') return;
    try {
      const res = await fetch(`${this.session.base}/profiles?login=${encodeURIComponent(head.login)}`,
        { headers: { authorization: `Bearer ${this.session.token}` } });
      const profile = res.ok ? parsePlayerProfile(await res.json()) : null;
      if (profile?.login === head.login) {
        this.photo = portraitSrc(profile);
        paint();
      }
    } catch { /* The initial is already visible. */ }
  }

  html(): string {
    if (this.draft) return editor(this.draft, this.busy);
    const c = this.corp, d = this.notice, played = this.battles.played;
    const pending = typeof this.viewer === 'object' && this.viewer.pending === c.corpId;
    const metric = (id: keyof typeof icons, key: string, value: number | null) =>
      `<div class="pf-cell"><b>${icon(id)}${value === null ? '—' : nfmt(value)}</b>${esc(t(key))}</div>`;
    const row = (id: keyof typeof icons, key: string, value: string) =>
      `<div>${icon(id)}<dt>${esc(t(key))}</dt><dd>${esc(value)}</dd></div>`;
    const head = this.members.find(m => m.role === 'head');
    const showcase = corpShowcaseHtml(c);
    return `<header class="pf-corp-head" style="--orbit:url('${orbit}')"><img src="${headquarters}" alt="">` +
      `<div>${corpEmblem(c.corpId, c.emblemId, 52)}<h2>${esc(c.name)}</h2>` +
      `<small class="${pending ? 'waiting' : ''}">${esc(t(pending ? 'corp.public.pending' : 'corp.public.open'))}</small></div></header>` +
      `<div class="pf-corp-stats">${metric('influence', 'profile.influence', c.influence)}` +
      metric('people', 'corp.tab.members', this.members.length) + metric('battle', 'corp.combat.played', played) + '</div>' +
      `<section class="pf-letter">` + (head ? `<div><span class="pf-corp-avatar">${this.photo ? `<img alt="" src="${esc(this.photo)}">` : initial(head.login)}</span>` +
        `<div><b>${esc(head.login)}</b><small>${esc(t('corp.role.head'))}</small></div></div>` : '') +
      `<p>${esc(d.note || t('corp.public.empty'))}</p></section>` +
      `<dl class="pf-terms">${row('people', 'corp.public.accept', t(experiences[d.experience]))}` +
      row('time', 'corp.public.hours', d.from === null || d.to === null ? '—' :
        t('corp.public.msk', { from: clock(d.from), to: clock(d.to) })) +
      row('language', 'settings.language', d.language ? LOCALE_LABEL[d.language] : '—') + '</dl>' +
      `<details class="pf-corp-roster" aria-label="${esc(t('profile.corporation.members', { n: this.members.length }))}">` +
      `<summary>${icon('people')}${esc(t('corp.hub.tab.members'))}<small>${this.members.length}</small></summary>` +
      (this.members.length ? `<ul class="pf-corp-members">` + this.members.map(m =>
        `<li class="${m.role}"><span class="pf-corp-avatar" aria-hidden="true">${initial(m.login)}</span>` +
        `<div><b>${esc(m.login)}</b><small>${esc(t(roles[m.role]))}</small></div></li>`).join('') + '</ul>'
        : `<p class="pf-hint">${esc(t('corp.empty'))}</p>`) + '</details>' +
      `<details class="pf-corp-record"><summary>${icon('battle')}${esc(t('welcome.browse.tab.corporate'))}<small>${played ?? '—'}</small></summary>` +
      this.battles.html() + '</details>' + showcase;
  }

  footer(): string {
    const button = (act: string, key: string, primary = false) =>
      `<button type="button" class="${primary ? 'btn-main' : 'btn-second'}" data-public-act="${act}"${this.busy ? ' disabled' : ''}>` +
      (act === 'apply' ? icon('send') : '') + esc(t(key)) + '</button>';
    const back = button('back', 'browser.create.cancel');
    let actions = '';
    if (this.viewer === 'free') actions = button('apply', 'corp.public.apply', true);
    if (this.viewer === 'head') actions = this.draft
      ? back + button('save', 'profile.save', true) : button('edit', 'corp.public.edit', true);
    if (typeof this.viewer === 'object') {
      if (this.viewer.pending !== this.corp.corpId) actions = button('mine', 'corp.public.mine');
      else actions = this.confirm ? `<span>${esc(t('corp.public.confirm'))}</span>` + back + button('cancel', 'split.confirm')
        : `<span>${esc(t('corp.hub.pending.text'))}</span>` + button('ask', 'corp.hub.pending.cancel');
    }
    return actions ? `<footer class="pf-corp-footer">${this.error ? `<span role="alert">${esc(this.error)}</span>` : ''}${actions}</footer>` : '';
  }

  async act(action: string, root: HTMLElement, paint: () => void, changed: () => void, visit: (id: string) => void): Promise<void> {
    if (this.busy) return;
    this.error = '';
    const pending = typeof this.viewer === 'object' ? this.viewer.pending : null;
    if (action === 'mine' && pending) return visit(pending);
    if (action === 'back') { this.confirm = false; this.draft = null; return paint(); }
    if (action === 'ask' && pending === this.corp.corpId) { this.confirm = true; return paint(); }
    if (action === 'edit' && this.viewer === 'head') { this.draft = this.notice; return paint(); }
    let value: CorpRecruitment | null = null;
    if (action === 'save' && this.draft && this.viewer === 'head') {
      this.draft = readDraft(root);
      value = parseCorpRecruitment(this.draft);
      if (!value) { this.error = t('corp.public.invalid'); return paint(); }
    } else if (!(action === 'apply' && this.viewer === 'free') &&
        !(action === 'cancel' && this.confirm && pending === this.corp.corpId)) return;
    this.busy = true;
    paint();
    try {
      const path = value ? 'recruitment' : action;
      const response = await fetch(`${this.session.base}/corps/${encodeURIComponent(this.corp.corpId)}/${path}`, {
        method: 'POST', headers: { authorization: `Bearer ${this.session.token}`, 'content-type': 'application/json' },
        body: JSON.stringify(value ?? {}),
      });
      if (!response.ok || (await response.json()).ok !== true) throw new Error('E_CORP');
      if (value) { this.notice = value; this.draft = null; }
      else changed();
    } catch { this.error = t('corp.public.failed'); }
    finally { this.busy = false; paint(); }
  }
}

export async function loadCorporationCard(host: { authorizedBase(): Promise<Session | null> }, id: string): Promise<PublicCorporationCard> {
  const session = await host.authorizedBase();
  if (!session) throw new Error('E_AUTH');
  const response = await fetch(`${session.base}/corps/${encodeURIComponent(id)}`, {
    headers: { authorization: `Bearer ${session.token}` },
  });
  const body = response.ok ? await response.json() : null;
  const corp = parseCorpRecord(body?.corp);
  if (!corp || corp.corpId !== id || !Array.isArray(body.members)) throw new Error('E_NO_CORP');
  const v = body.viewer;
  const viewer: Viewer = v?.kind === 'head' || v?.kind === 'free' ? v.kind :
    v?.kind === 'member' || v?.kind === 'officer' ? 'member' :
    v?.kind === 'pending' && typeof v.corpId === 'string' ? { pending: v.corpId } : 'read';
  return new PublicCorporationCard(session, corp, sortMembers(parseMemberships(body.members).filter(m => m.role !== 'recruit')),
    viewer, parseCorpRecruitment(body.corp.recruitment) ?? blank);
}
