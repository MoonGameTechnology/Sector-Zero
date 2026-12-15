import { t } from '../../localization/runtime';
import { canFoundCorp, CORP_FOUNDER_LEVEL, type CorpFoundingView } from '../../packages/protocol/src/corpFounding';
import type { CorpEmblemId } from '../../packages/protocol/src/corpIdentity';
import { corpEmblemPicker } from './corpEmblems';
import type { CorpSummary } from './corp';
import { esc, nfmt } from './format';

export function corpFoundingHtml(
  access: CorpFoundingView | null, emblem: CorpEmblemId, busy: boolean, place: 'hub' | 'panel',
): string {
  if (!access) return '';
  const locked = !canFoundCorp(access);
  const reasons = [];
  if (access.operatorDecision === false) reasons.push(t('err.forbidden'));
  else if (access.level < CORP_FOUNDER_LEVEL)
    reasons.push(t('corp.create.level-required', { required: CORP_FOUNDER_LEVEL, current: access.level }));
  if (access.operatorDecision !== false && !access.hasFounder) reasons.push(t('corp.create.founder-required'));

  const hint = place === 'hub' ? 'cb-note' : 'chint';
  const reasonId = `corp-founding-reason-${place}`;
  const button = `<button class="cbtn2 btn-main" data-corpact="create" type="button"` +
    (locked || busy ? ' disabled' : '') + (locked ? ` aria-describedby="${reasonId}"` : '') + '>' +
    (locked ? '<span aria-hidden="true">🔒</span> ' : '') +
    esc(place === 'panel' ? t('corp.create.go') : t('corp.create.title')) + '</button>';
  const content = (locked ? '' : `<p class="${hint}">${esc(t('corp.create.generated'))}</p>` +
    corpEmblemPicker(emblem, busy, true)) +
    `<div class="cb-create">${button}</div>` +
    (locked ? `<p class="${hint}" id="${reasonId}">${esc(reasons.join(' '))}</p>` : '');
  return place === 'hub' ? content : `<section class="ccard"><h4>${esc(t('corp.create.title'))}</h4>${content}</section>`;
}

export function corpNonePanelHtml(
  corpBrowseList: readonly CorpSummary[], founding: CorpFoundingView | null, draftEmblem: CorpEmblemId, intentBusy: boolean,
): string {
  const rows = corpBrowseList
    .map(
      (c) =>
        `<div class="crow2"><button type="button" class="cnm pf-player-link" data-corpact="inspect" data-corparg="${esc(c.corpId)}">${esc(c.name)}</button>` +
        `<span class="cinf">${nfmt(c.influence)} ⟡</span>` +
        `<span class="cpres">${t('corp.members.count', { n: String(c.members) })}</span></div>`,
    )
    .join('');
  return (
    `<div class="ccols">` +
    corpFoundingHtml(founding, draftEmblem, intentBusy, 'panel') +
    `<section class="ccard"><h4>${t('corp.browse.title')}</h4>` +
    `<div class="ctable">${rows || `<p class="chint">${t('corp.browse.empty')}</p>`}</div></section>` +
    `</div>`
  );
}
