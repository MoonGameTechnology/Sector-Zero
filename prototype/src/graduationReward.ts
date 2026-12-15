import { collectionArt } from './collectionArt';
import type { MetaEconomyView } from '../../packages/protocol/src/metaEconomyView';
import { t, tData } from '../../localization/runtime';
import { esc } from './format';
import { data } from './gameData';
import { effectChip } from './moduleEffect';
import { moduleCardArt, SLOT_KEY } from './moduleIcons';
import { BRANCH_COLOR, branchIconSvg } from './techIcons';
import type { MetaSession } from './metaEconomyClient';

export type GraduationOffer = NonNullable<MetaEconomyView['graduation']>;

/** The offer as the server sent it, or null: a malformed field shows no dialog. */
export function parseGraduationOffer(raw: unknown): GraduationOffer | null {
  const offer = (raw as { graduation?: unknown } | null)?.graduation as GraduationOffer | undefined;
  if (!offer || !Array.isArray(offer.modules) || !Array.isArray(offer.scientists)) return null;
  const modules = offer.modules.filter((id): id is string => typeof id === 'string');
  const scientists = offer.scientists.filter(
    (s) => typeof s?.id === 'string' && typeof s.shards === 'number' && s.shards > 0,
  );
  return modules.length && scientists.length ? { modules, scientists } : null;
}

const scientistName = (id: string) => tData(data.scientists[id]?.name ?? id);
const moduleName = (id: string) => tData(data.modules[id]?.name ?? id);

/** Act X's reward (ONB-28): a blueprint and a scientist, picked once per account. The hub
 *  calls this after the training sync; nothing to choose → no dialog. */
export async function offerGraduationReward(
  auth: () => Promise<MetaSession | null>,
  claimed: () => void,
): Promise<void> {
  const session = await auth();
  if (!session || document.querySelector('.gw-graduation')) return;
  const response = await fetch(session.base + '/meta-economy/me', {
    headers: { authorization: 'Bearer ' + session.token },
  });
  if (!response.ok) return;
  const offer = parseGraduationOffer(await response.json());
  if (offer) showGraduationChoice(session, offer, claimed);
}

type Pick = 'module' | 'scientist';

/** A module tile, the arsenal's own (`ar-tile ar-mc`): icon, rarity frame, name. */
const moduleTile = (id: string) => {
  const rarity = data.modules[id]?.rarity ?? 'simple';
  return (
    `<button type="button" class="ar-tile ar-mc r-${esc(rarity)}" data-pick="module" data-id="${esc(id)}" aria-pressed="false">` +
    `<span class="ar-art">${moduleCardArt(id)}</span>` +
    `<span class="ar-nm">${esc(moduleName(id))}</span><span class="ar-sub ar-rw">${esc(t('rarity.' + rarity))}</span></button>`
  );
};

/** A scientist tile: the branch icon in the branch colour (as in the tech tree) and the shards. */
const scientistTile = (id: string, shards: number) => {
  const branch = data.scientists[id]?.branch ?? '';
  return (
    `<button type="button" class="ar-tile ar-sc" data-pick="scientist" data-id="${esc(id)}" aria-pressed="false" style="--rar:${BRANCH_COLOR[branch] ?? 'var(--cyan-dim)'}">` +
    `<span class="ar-art">${collectionArt('scientist', id) || branchIconSvg(branch)}</span>` +
    `<span class="ar-nm">${esc(scientistName(id))}</span><span class="ar-sub">${esc(t('gw.graduation.shards', { n: shards }))}</span></button>`
  );
};

/** What the tapped tile gives, read before the choice is confirmed. */
function infoHtml(kind: Pick, id: string, offer: GraduationOffer): string {
  if (kind === 'module') {
    const def = data.modules[id];
    const chips = Object.entries(def?.effects.stats ?? {}).map(([k, v]) => effectChip(k, v));
    return (
      `<div class="ar-dt r-${esc(def?.rarity ?? 'simple')}"><div class="ar-dt-head"><span class="ar-dt-ic" aria-hidden="true">${moduleCardArt(id)}</span>` +
      `<div><h3>${esc(moduleName(id))}</h3><div class="ar-dt-meta"><span class="ar-rw">${esc(t('rarity.' + (def?.rarity ?? 'simple')))}</span>` +
      (def ? `<span>${esc(t('arsenal.slot', { slot: t(SLOT_KEY[def.slot] ?? def.slot) }))}</span>` : '') +
      `</div></div></div>` +
      (chips.length ? `<div class="ar-dt-eff">${chips.map((c) => `<span>${esc(c)}</span>`).join('')}</div>` : '') +
      (def?.description ? `<p class="ar-note">${esc(t(def.description))}</p>` : '') +
      `<p class="ar-note">${esc(t('gw.graduation.module-note'))}</p></div>`
    );
  }
  const sci = data.scientists[id];
  const shards = offer.scientists.find((s) => s.id === id)?.shards ?? 0;
  return (
    `<div class="ar-dt" style="--rar:${BRANCH_COLOR[sci?.branch ?? ''] ?? 'var(--cyan-dim)'}"><div class="ar-dt-head"><span class="ar-dt-ic" aria-hidden="true">${collectionArt('scientist', id) || branchIconSvg(sci?.branch ?? '')}</span>` +
    `<div><h3>${esc(scientistName(id))}</h3><div class="ar-dt-meta"><span>${esc(t('gw.graduation.unlocks', { n: shards }))}</span></div></div></div>` +
    (sci?.description ? `<p class="ar-note">${esc(t(sci.description))}</p>` : '') +
    `</div>`
  );
}

function showGraduationChoice(session: MetaSession, offer: GraduationOffer, claimed: () => void) {
  const requestId = crypto.randomUUID();
  const pick: Record<Pick, string> = { module: '', scientist: '' };
  const dialog = document.createElement('dialog');
  dialog.className = 'gw-lessons gw-completed gw-graduation';
  dialog.setAttribute('aria-labelledby', 'gw-graduation-title');
  dialog.innerHTML = `<header><small>${esc(t('gw.lesson.graduation'))}</small>
    <h2 id="gw-graduation-title">${esc(t('gw.graduation.reward'))}</h2></header>
    <h3>${esc(t('gw.graduation.module'))}</h3>
    <div class="ar-grid" role="group">${offer.modules.map(moduleTile).join('')}</div>
    <h3>${esc(t('gw.graduation.scientist'))}</h3>
    <div class="ar-grid" role="group">${offer.scientists.map((s) => scientistTile(s.id, s.shards)).join('')}</div>
    <div class="gw-info" aria-live="polite"></div>
    <p class="gw-repeat" role="status"></p>
    <div class="gw-result-acts"><button type="button" class="gw-next" disabled>${esc(t('gw.graduation.claim'))}</button>
    <button type="button" class="gw-back">${esc(t('gw.graduation.later'))}</button></div>`;
  const claim = dialog.querySelector<HTMLButtonElement>('.gw-next')!;
  const note = dialog.querySelector<HTMLElement>('.gw-repeat')!;
  const info = dialog.querySelector<HTMLElement>('.gw-info')!;
  for (const tile of dialog.querySelectorAll<HTMLButtonElement>('[data-pick]')) {
    tile.onclick = () => {
      const kind = tile.dataset.pick as Pick;
      pick[kind] = tile.dataset.id!;
      for (const other of dialog.querySelectorAll(`[data-pick="${kind}"]`))
        other.setAttribute('aria-pressed', String(other === tile));
      info.innerHTML = infoHtml(kind, pick[kind], offer);
      info.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
      claim.disabled = !pick.module || !pick.scientist;
    };
  }
  dialog.querySelector<HTMLButtonElement>('.gw-back')!.onclick = () => dialog.close();
  claim.onclick = async () => {
    claim.disabled = true;
    note.textContent = '';
    try {
      const res = await fetch(session.base + '/meta-economy/academy/graduation', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + session.token, 'content-type': 'application/json' },
        body: JSON.stringify({ requestId, ...pick }),
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean } | null;
      if (!res.ok || body?.ok !== true) throw new Error();
      dialog.close();
      claimed();
    } catch {
      note.textContent = t('gw.graduation.failed');
      claim.disabled = false;
    }
  };
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
}
