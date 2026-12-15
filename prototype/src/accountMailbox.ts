import { materialArt } from './collectionArt';
import { currencyHtml } from './currencyIcons';
import { cardRewardLabel } from './heroCardLabels';
import type { AccountMail } from '../../packages/protocol/src/accountMail';
import { LOCALE, t, tData } from '../../localization/runtime';
import { displayUnit, esc } from './format';
import { data } from './gameData';
import type { MetaSession } from './metaEconomyClient';

const subjectKeys: Record<AccountMail['source'], string> = {
  match: 'mail.match',
  season: 'mail.season',
  ava: 'mail.ava',
  compensation: 'mail.compensation',
};

export async function openMailbox(
  session: () => Promise<MetaSession | null>,
  wallet: (auth: MetaSession, balance: unknown) => void,
): Promise<void> {
  if (document.getElementById('account-mailbox')) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'legal-document';
  dialog.id = 'account-mailbox';
  dialog.setAttribute('aria-labelledby', 'mailbox-title');
  dialog.innerHTML = `<header><h2 id="mailbox-title">${t('mail.inbox')}</h2><button type="button" class="btn-x" data-close aria-label="${esc(t('hud.close'))}">×</button></header><div class="legal-body" aria-live="polite"></div>`;
  const body = dialog.querySelector<HTMLElement>('.legal-body')!;
  const close = dialog.querySelector('button')!;
  close.onclick = () => dialog.close();
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  const auth = await session();
  if (!auth) {
    body.textContent = t('mail.signin');
    return;
  }
  const headers = { authorization: 'Bearer ' + auth.token };
  const load = async () => {
    const response = await fetch(auth.base + '/mailbox', { headers, cache: 'no-store' });
    if (!response.ok) throw Error();
    const { letters } = (await response.json()) as { letters: AccountMail[] };
    const current = await session();
    if (auth.token !== current?.token || auth.base !== current.base) {
      dialog.close();
      return;
    }
    body.innerHTML =
      letters
        .map((letter) => {
          const rewards: string[] = [];
          const addReward = (label: string, icon = '') => rewards.push(`<strong>${icon}${currencyHtml(label)}</strong>`);
          if (letter.sovereigns) addReward('◆ +' + letter.sovereigns.toLocaleString(LOCALE));
          if (letter.warrants) addReward('⌖ +' + letter.warrants.toLocaleString(LOCALE));
          for (const [id, n] of Object.entries(letter.materials ?? {}))
            addReward(t('meta.material.' + id) + ' ×' + n, materialArt(id));
          if (letter.moduleId)
            addReward(tData(data.modules[letter.moduleId]?.name ?? letter.moduleId));
          const grant = letter.collection;
          const card = grant?.skillCard && cardRewardLabel(grant.skillCard);
          if (card) addReward(card);
          if (grant?.pursuitRank) addReward(tData('Interception Course') + ' · ' + grant.pursuitRank);
          if (grant?.hero)
            addReward(
              tData(data.heroes[grant.hero]?.name ?? grant.hero) +
                ' · ' +
                (grant.copies
                  ? t('collection.copies', { n: grant.copies })
                  : t('collection.shards', { n: grant.shards })),
            );
          if (grant?.scientist)
            addReward(
              tData(data.scientists[grant.scientist]?.name ?? grant.scientist) +
                ' · ' +
                t('collection.shards', { n: grant.scientistShards ?? 0 }),
            );
          if (grant?.hull)
            addReward(displayUnit(grant.hull) + ' · ' + t('collection.shards', { n: grant.hullShards ?? 0 }));
          return `<article><time>${esc(new Date(letter.at).toLocaleDateString(LOCALE))}</time><h3>${esc(letter.subject ?? t(subjectKeys[letter.source]))}</h3><p>${rewards.join(' ')}</p>${letter.claimedAt !== undefined ? `<small>✓ ${t('mail.credited')}</small>` : `<button class="btn-main" data-claim="${esc(letter.id)}">${t('mail.claim')}</button>`}</article>`;
        })
        .join('') || t('mail.empty');
  };
  body.onclick = async (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-claim]');
    if (!button || button.disabled) return;
    button.disabled = true;
    try {
      const current = await session();
      if (auth.token !== current?.token || auth.base !== current.base) {
        dialog.close();
        return;
      }
      const result = await fetch(
        auth.base + '/mailbox/' + encodeURIComponent(button.dataset.claim!) + '/claim',
        { method: 'POST', headers },
      );
      if (!result.ok) throw Error();
      wallet(auth, (await result.json()).balance);
      await load();
    } catch {
      button.disabled = false;
      button.textContent = t('arsenal.heroes.retry');
    }
  };
  try {
    await load();
  } catch {
    body.textContent = t('acc.server-down');
  }
}
