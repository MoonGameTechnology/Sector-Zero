import { t } from '../../localization/runtime';
import type { GameState } from '../../packages/shared-core/src/index';
import { isForkSite } from '../../packages/shared-core/src/state/forkSite';
import { knownOwner } from '../../packages/shared-core/src/state/knownOwner';
import type { Treaty, TreatySide } from '../../packages/shared-core/src/state/treaties';
import { netIncome } from './economy';
import { curIc, esc, round1 } from './format';

type Terms = { give: TreatySide; request: TreatySide };
export function treatyEditor(
  form: HTMLElement,
  state: GameState,
  me: string,
  seat: string,
  name: string,
  goods: string[],
  place: (id: string) => string,
  trade: boolean,
  prior?: Treaty,
): () => Terms | null {
  const draft: Terms = structuredClone(
    prior
      ? prior.from === me
        ? { give: prior.give, request: prior.request }
        : { give: prior.request, request: prior.give }
      : { give: {}, request: {} },
  );
  delete draft.give.payment;
  delete draft.request.payment;
  let direction: keyof Terms = draft.give.passage ? 'give' : 'request';
  const ownIncome = trade ? netIncome(state, me) : {};
  const bilateral = !!(draft.give.passage && draft.request.passage);
  const title = (leg: keyof Terms) =>
    t(leg === 'give' ? 'treaty.supply.own' : 'treaty.supply.theirs', { who: name });
  function tradeLane(leg: keyof Terms): string {
    const shares = draft[leg].shares ?? [];
    const selected = (res: string) => shares.find((x) => x.resource === res);
    const buttons = goods
      .map(
        (res) =>
          `<button type="button" data-share="${esc(res)}" aria-label="${esc(t('hud.resource.' + res))}" title="${esc(t('hud.resource.' + res))}" aria-pressed="${!!selected(res)}">${curIc(res)}</button>`,
      )
      .join('');
    return `<fieldset data-leg="${leg}"><legend>${esc(title(leg))}</legend><div class="res-filters">${buttons}</div>${shares.map((x) => `<label class="tr-share">${curIc(x.resource)} <input type="number" inputmode="numeric" min="1" max="100" step="1" required data-percent="${esc(x.resource)}" aria-label="${esc(t('treaty.percent') + ' · ' + t('hud.resource.' + x.resource))}" value="${Number.isFinite(x.percent) ? x.percent : ''}">% <output></output></label>`).join('')}</fieldset>`;
  }
  function passage(leg: keyof Terms): string {
    const owner = leg === 'give' ? me : seat,
      grant = draft[leg].passage ?? { provinces: null, landing: false };
    const pool = Object.values(state.planets)
      .filter(
        (p) =>
          !isForkSite(p) &&
          (knownOwner(state, me, p.id) === owner || grant.provinces?.includes(p.id)),
      )
      .sort((a, b) => place(a.id).localeCompare(place(b.id)));
    const selected = grant.provinces !== null;
    const controls = (['all', 'selected'] as const)
      .map(
        (key) =>
          `<button type="button" data-scope="${key}" aria-pressed="${selected === (key === 'selected')}">${t(key === 'all' ? 'treaty.all' : 'treaty.selected')}</button>`,
      )
      .join('');
    return `<fieldset data-leg="${leg}"><legend>${esc(leg === 'give' ? t('treaty.my-provinces') : t('treaty.their-provinces', { who: name }))}</legend><div class="tr-seg">${controls}</div>${selected ? `<input type="search" data-find aria-label="${esc(t('treaty.find'))}" placeholder="${esc(t('treaty.find'))}"><div class="tr-provinces">${pool.map((p) => `<label><input type="checkbox" name="province" value="${esc(p.id)}" ${grant.provinces?.includes(p.id) ? 'checked' : ''}>${esc(place(p.id))}</label>`).join('') || esc(t('treaty.no-provinces'))}</div>` : ''}
    <label><input name="landing" type="checkbox" ${grant.landing ? 'checked' : ''}>${t('treaty.landing')}</label></fieldset>`;
  }
  function updateQuote(input: HTMLInputElement): void {
    const leg = input.closest<HTMLElement>('[data-leg]')!.dataset.leg as keyof Terms;
    const res = input.dataset.percent!,
      rate = input.valueAsNumber,
      base = Math.max(0, ownIncome[res] ?? 0);
    const label = input.parentElement!.querySelector('output')!;
    label.textContent =
      leg === 'give' && input.validity.valid
        ? t('treaty.estimate', {
            rate: round1((base * rate) / 100),
            left: round1((ownIncome[res] ?? 0) - (base * rate) / 100),
          })
        : '';
  }
  function paint(): void {
    if (trade)
      form.innerHTML =
        `<p>${t('treaty.share-hint')}</p>` + tradeLane('give') + tradeLane('request');
    else
      form.innerHTML =
        (bilateral
          ? ''
          : `<div class="tr-seg">${(['request', 'give'] as const).map((leg) => `<button type="button" data-direction="${leg}" aria-pressed="${direction === leg}">${t(leg === 'give' ? 'treaty.grant' : 'treaty.ask')}</button>`).join('')}</div>`) +
        (bilateral ? passage('give') + passage('request') : passage(direction));
    form.querySelectorAll<HTMLInputElement>('[data-percent]').forEach(updateQuote);
  }
  form.addEventListener('click', (e) => {
    const button = (e.target as Element).closest('button');
    if (!button) return;
    if (button.dataset.direction) {
      direction = button.dataset.direction as keyof Terms;
      paint();
      return;
    }
    const leg = button.closest<HTMLElement>('[data-leg]')?.dataset.leg as keyof Terms | undefined;
    if (!leg) return;
    const side = draft[leg];
    if (button.dataset.scope) {
      if (button.getAttribute('aria-pressed') === 'true') return;
      (side.passage ??= { provinces: null, landing: false }).provinces =
        button.dataset.scope === 'all' ? null : [];
    } else if (button.dataset.share) {
      const res = button.dataset.share,
        shares = side.shares ?? [];
      const next = shares.some((x) => x.resource === res)
        ? shares.filter((x) => x.resource !== res)
        : [...shares, { resource: res, percent: 10 }];
      if (next.length) side.shares = next;
      else delete side.shares;
    } else return;
    paint();
    const key = button.dataset.share ? 'share' : 'scope';
    form
      .querySelector<HTMLElement>(
        `[data-leg="${leg}"] [data-${key}="${CSS.escape(button.dataset[key]!)}"]`,
      )
      ?.focus();
  });
  form.addEventListener('input', (e) => {
    const input = e.target as HTMLInputElement;
    const leg = input.closest<HTMLElement>('[data-leg]')?.dataset.leg as keyof Terms | undefined;
    if (!leg) return;
    if (input.hasAttribute('data-find')) {
      const q = input.value.trim().toLocaleLowerCase();
      for (const row of input.parentElement!.querySelectorAll<HTMLLabelElement>(
        '.tr-provinces label',
      ))
        row.hidden = !row.textContent?.toLocaleLowerCase().includes(q);
    } else if (input.dataset.percent) {
      const share = draft[leg].shares?.find((x) => x.resource === input.dataset.percent);
      if (share) share.percent = input.valueAsNumber;
      updateQuote(input);
    } else {
      const grant = (draft[leg].passage ??= { provinces: null, landing: false });
      if (input.name === 'landing') grant.landing = input.checked;
      if (input.name === 'province' && grant.provinces)
        grant.provinces = input.checked
          ? [...grant.provinces, input.value]
          : grant.provinces.filter((x) => x !== input.value);
    }
  });
  paint();
  return () => {
    if (trade)
      return [draft.give, draft.request].some((s) => s.shares?.length) &&
        !form.querySelector('input:invalid')
        ? draft
        : null;
    const result: Terms = bilateral ? draft : { give: {}, request: {} };
    if (!bilateral)
      result[direction] = {
        passage: draft[direction].passage ?? { provinces: null, landing: false },
      };
    return [result.give, result.request].some(
      (s) =>
        s.passage?.provinces && (!s.passage.provinces.length || s.passage.provinces.length > 128),
    )
      ? null
      : result;
  };
}
