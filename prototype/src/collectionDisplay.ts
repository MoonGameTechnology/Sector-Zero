import { t } from '../../localization/runtime';
import { esc } from './format';

export const collectionLock = '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></svg>';

export function collectionBadge(unlocked: boolean) {
  return `<span aria-hidden="true" class="ar-sc-badge">${unlocked ? '✓' : collectionLock}</span>`;
}

/** A starter or a fully assembled hull needs no further shards. */
export function collectionMeter(progress: { unlocked: boolean; have: number; cost: number }, detail = false) {
  const { have, cost, unlocked } = progress;
  const status = t(unlocked ? 'arsenal.scientist.open' : 'arsenal.scientist.locked');
  const shards = cost ? `${t('collection.shards', { n: have })}/${cost}` : '';
  const description = shards ? `${status} · ${shards}` : status;
  const label = detail ? description : unlocked ? status : `${have}/${cost}`;
  const pct = unlocked ? 100 : Math.floor(100 * have / cost);
  return `<span class="ar-sc-status${unlocked ? ' unlocked' : ''}" role="img" aria-label="${esc(description)}">
    <b>${esc(label)}</b><span class="ar-bar${unlocked ? ' ok' : ''}"><i style="width:${pct}%"></i></span></span>`;
}
