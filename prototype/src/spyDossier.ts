/**
 * Досье шпиона «i» в окне «Шпионаж» (SPM-3; заказ владельца 2026-11-22: «веток прокачки не
 * вижу, и через восклицательный знак должна быть инфа о шпионе»). Что показать — решает
 * `decisions/spyRanks.ts`; здесь только разметка.
 *
 *  1. Шапка: фото с суммой рангов, имя, звание шпиона и сумма рангов словами.
 *  2. Четыре ветки плашками (на ПК 2×2, на телефоне столбиком): значок и имя ветки, пять
 *     делений ранга, номер ранга и звание; полоса опыта до следующего ранга с подписью.
 *  3. Под полосой — что дают ранги ветки сейчас; у ветки без ранга — что даёт один ранг.
 *  4. По низу — умения 3-го и 5-го ранга: запертое тусклое, с рангом, на котором откроется.
 */
import { SPY_MAX_RANK, type SpyLine } from '../../packages/shared-core/src/index';
import type { SpyAbilityView, SpyBranchView, SpyDossierView, SpyRankEffectView } from '../../decisions/spyRanks';
import { spyTaskIconSvg } from '../../packages/client/src/spyTaskIcons';
import { LOCALE, t } from '../../localization/runtime';
import { esc } from './format';

/** Опыт — до сотых, разделителем языка игрока. */
export const xpText = (xp: number): string => xp.toLocaleString(LOCALE, { maximumFractionDigits: 2 });

/** Имя ветки. */
export const lineName = (line: SpyLine): string => t(`spy.line.${line}`);

/** Звание шпиона одной строкой: «Мастер на все руки», звание старшей ветки или «без званий». */
export function dossierTitle(d: SpyDossierView): string {
  if (d.allRounder) return t('spy.rank.all-rounder');
  return d.title > 0 ? t(`spy.rank.title.${d.title}`) : t('spy.rank.none');
}

function pips(rank: number): string {
  let out = '';
  for (let i = 1; i <= SPY_MAX_RANK; i++) out += `<i${i <= rank ? ' class="on"' : ''}></i>`;
  return `<span class="sp-pips" aria-hidden="true">${out}</span>`;
}

function effectsHtml(b: SpyBranchView): string {
  const fresh = b.rank === 0;
  const chip = (e: SpyRankEffectView) => `<span class="sp-fx">${esc(t(`spy.effect.${e.effect}`, { n: fresh ? e.perRank : e.now }))}</span>`;
  return (
    `<div class="sp-fxs">${fresh ? `<span class="sp-fx-k">${esc(t('spy.rank.per-rank'))}</span>` : ''}` +
    b.effects.map(chip).join('') +
    `</div>`
  );
}

function abilityHtml(line: SpyLine, a: SpyAbilityView): string {
  const state = a.state === 'locked' ? t('spy.ability.locked', { n: a.rank }) : t(`spy.ability.${a.state}`);
  return (
    `<div class="sp-ab sp-ab-${a.state}">` +
    `<b class="sp-ab-r">${a.rank}</b>` +
    `<span class="sp-ab-t">${esc(t(`spy.ability.${line}.${a.rank}`))}</span>` +
    `<span class="sp-ab-s">${esc(state)}</span>` +
    `</div>`
  );
}

function branchHtml(b: SpyBranchView): string {
  const xp =
    b.next === null
      ? t('spy.rank.xp-max', { n: xpText(b.xp) })
      : t('spy.rank.xp', { n: xpText(b.xp), m: b.next });
  const title = b.title > 0 ? `<span class="sp-br-ti">${esc(t(`spy.rank.title.${b.title}`))}</span>` : '';
  return (
    `<section class="sp-br sp-br-${b.line}${b.rank === 0 ? ' sp-br-zero' : ''}" data-spy-line="${b.line}">` +
    `<div class="sp-br-h">${spyTaskIconSvg(b.line) /* значок ветки — значок её главного задания */}<b>${esc(lineName(b.line))}</b>` +
    `<span class="sp-br-rk">${pips(b.rank)}<span class="sp-br-n">${esc(t('spy.rank.n', { n: b.rank }))}</span>${title}</span></div>` +
    `<span class="sp-xp" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(b.fill * 100)}">` +
    `<i style="width:${Math.round(b.fill * 100)}%"></i></span>` +
    `<span class="sp-xp-t">${esc(xp)}</span>` +
    effectsHtml(b) +
    b.abilities.map((a) => abilityHtml(b.line, a)).join('') +
    `</section>`
  );
}

/** Тело досье под шапкой окна: четыре ветки. */
export function dossierBodyHtml(d: SpyDossierView): string {
  return `<div class="sp-dossier">${d.branches.map(branchHtml).join('')}</div>`;
}
