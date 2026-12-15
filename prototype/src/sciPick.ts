import { collectionLock } from './collectionDisplay';
import { collectionRarity } from './arsenalRarity';
import { collectionArt } from './collectionArt';
import { scientistProgress, type ScientistShelf } from './scientistStock';
/**
 * Выбор совета учёных — двое научных руководителей, которых игрок посвящает перед
 * партией (GDD §5.2, REFM-18).
 *
 * Это «посвящение на старте»: выбор снимается в матч снимком и внутри матча уже
 * неизменен. Поэтому окно показывает ВЛИЯНИЕ каждого кандидата заранее — какую ветку
 * дерева технологий он открывает и какие узлы расгейчивает, — чтобы первый постоянный
 * выбор новичка не был выбором вслепую.
 *
 * Сам список выбранных (`setupScientists`) принадлежит сетапу и живёт у хоста: его
 * читает старт матча. Модуль берёт его хуками `chosen()`/`setChosen()`.
 *
 * Форма REFM: разметка чистая и тестируемая (`sciInfluenceText`, `sciPickBodyHtml`),
 * DOM трогает только `initSciPick(host)`.
 */
import type { GameData } from '../../packages/shared-core/src/index';
import { t, tData } from '../../localization/runtime';
import { esc } from './format';

/** Сколько руководителей входит в совет. Больше двух посвятить нельзя. */
export const COUNCIL_SIZE = 2;

/** Что этот кандидат открывает игроку — одной строкой. Генералист не привязан к ветке;
 *  у остальных перечисляем технологии их ветки, которые без учёного просто закрыты
 *  (`has_scientist`), — это и есть влияние, которое игрок просил показать заранее. Узел,
 *  запертый на учёного по имени (линия Наместника, BAL-19), открывает только он. */
export function sciInfluenceText(
  id: string,
  data: GameData,
  branchLabel: (branch: string) => string,
): string {
  const def = data.scientists[id];
  if (!def) return '';
  const opensFor = (branch: string | undefined) =>
    Object.values(data.technologies)
      .filter((td) =>
        (td.conditions ?? []).some(
          (c) =>
            c.type === 'has_scientist' &&
            (c.scientist !== undefined ? c.scientist === id : td.branch === branch),
        ),
      )
      .map((td) => tData(td.name));
  if (!def.branch) {
    const own = opensFor(undefined);
    return own.length ? t('scipick.opens-own', { list: own.join(', ') }) : t('scipick.generalist');
  }
  const opens = opensFor(def.branch);
  const br = branchLabel(def.branch);
  return opens.length
    ? t('scipick.opens', { br, list: opens.join(', ') })
    : t('scipick.focus', { br });
}

function canChoose(id: string, shelf?: ScientistShelf): boolean {
  if (!shelf) return true;
  // A pending or failed read can only guarantee the starter.
  return typeof shelf === 'string' ? id === 'overseer' : !!scientistProgress(shelf, id)?.unlocked;
}

const swap = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 8h17l-5-5M21 16H4l5 5"/></svg>';

function shortEffect(id: string, data: GameData, branchLabel: (branch: string) => string): string {
  const branch = data.scientists[id]?.branch;
  if (id === 'overseer') return t('data.steward-protocol');
  if (id === 'viceroy') return t('data.viceroyalties');
  if (!branch) return t('scipick.extra-slot');
  return branch === 'space' ? t('scipick.branch', { br: branchLabel(branch) }) : branchLabel(branch);
}

function defaultSlot(chosen: readonly string[]): number {
  return chosen.length < COUNCIL_SIZE ? chosen.length : 0;
}

/** Occupied places and candidates are disjoint. A marked place can be replaced in one tap. */
export function sciPickBodyHtml(
  chosen: readonly string[],
  data: GameData,
  branchLabel: (branch: string) => string,
  shelf?: ScientistShelf,
  active = defaultSlot(chosen),
): string {
  const stock = typeof shelf === 'object' ? shelf : undefined;
  const notice = shelf === 'loading' ? `<p role="status">${esc(t('seatpick.loading'))}</p>`
    : typeof shelf === 'string' ? `<p role="status">${esc(t('arsenal.scientist.failed'))} <button type="button" class="sp-retry">${esc(t('arsenal.retry'))}</button></p>` : '';
  const others = Object.keys(data.scientists).filter(id => !chosen.includes(id));
  const available: string[] = [];
  const locked: string[] = [];
  for (const id of others) (canChoose(id, shelf) ? available : locked).push(id);
  const onlyOne = !!stock && !available.length && chosen.length === 1;
  const name = (id: string) => esc(tData(data.scientists[id]?.name ?? id));
  const color = (id: string) => collectionRarity('scientist', id).color;
  const effect = (id: string) => esc(shortEffect(id, data, branchLabel));
  const description = (id: string) => esc(sciInfluenceText(id, data, branchLabel) +
    (shelf && data.scientists[id]?.branch ? ' · ' + t('collection.research') : ''));
  const slots = Array.from({ length: COUNCIL_SIZE }, (_, i) => {
    const id = chosen[i];
    const selected = i === active && available.length > 0;
    if (!id) {
      return `<button type="button" class="sp-slot empty" data-spslot="${i}" aria-pressed="${selected}"${!available.length ? ' disabled' : ''}>` +
        `<span class="sp-plus">${onlyOne ? collectionLock : '＋'}</span><span>${t(onlyOne ? 'scipick.unlock' : 'scipick.pick')}</span></button>`;
    }
    const label = description(id);
    return `<div class="sp-slot filled" style="--rar:${color(id)}">` +
      `<button type="button" class="sp-select" data-spslot="${i}" aria-pressed="${selected}" title="${label}" aria-description="${label}">` +
      collectionArt('scientist', id) + (selected ? `<span class="sp-swap">${swap}</span>` : '') +
      `<span class="sp-sn"><b>${name(id)}</b><small>${effect(id)}</small></span></button>` +
      `<button type="button" class="sp-rm btn-x${stock && chosen.length === COUNCIL_SIZE ? ' optional' : ''}" data-sprm="${i}" aria-label="${esc(t('ping.remove'))} ${name(id)}">×</button></div>`;
  }).join('');
  const roster = [...available, ...locked].map(id => {
    const blocked = locked.includes(id);
    const progress = blocked && stock && scientistProgress(stock, id);
    const label = description(id);
    const status = blocked
      ? `<span class="sp-lock">${collectionLock}${progress ? `<span>${progress.have}/${progress.cost}</span>` : ''}</span>`
      : swap;
    return `<button type="button" class="sp-card" style="--rar:${color(id)}" title="${label}" aria-description="${label}" data-spadd="${esc(id)}"${blocked ? ' disabled' : ''}>` +
      `${collectionArt('scientist', id)}<span class="sp-cn"><b>${name(id)}</b><small class="sp-short">${effect(id)}</small><small class="sp-explain">${label}</small></span>${status}</button>`;
  }).join('');
  const details = chosen.map(id => `<div><b>${name(id)}</b> ${description(id)}</div>`).join('');
  const hint = onlyOne ? t('scipick.one')
    : stock && !available.length ? t('arsenal.scientist.count', { n: chosen.length, total: chosen.length + others.length })
    : t(chosen.length === COUNCIL_SIZE ? 'scipick.full' : 'scipick.pick');
  const ready = chosen.length >= (shelf ? 1 : COUNCIL_SIZE);
  return `<div class="sp-scroll"><div class="sp-team"><div class="sp-guide"><span>${esc(hint)}</span><b>${chosen.length} / ${COUNCIL_SIZE}</b></div>` +
    `<div class="sp-slots">${slots}</div></div><div class="sp-pool">${notice}<div class="sp-heading"><span>${t('scipick.candidates')} <b>${others.length}</b></span>` +
    `<button type="button" class="sp-more" aria-pressed="false">${t('arsenal.details')}</button></div>` +
    (details ? `<div class="sp-explain">${details}</div>` : '') +
    `<div class="sp-roster">${roster}</div></div></div>` +
    `<div class="sp-warn">${collectionLock}${t('scipick.note')}</div>` +
    `<button class="sp-go" id="sp-go"${ready ? '' : ' disabled'}>${ready ? t('scipick.confirm') : t(shelf ? 'scipick.pick' : 'scipick.need-two')}</button>`;
}

/** Строка совета НА экране настройки: кого посвятили и вход в окно (REFM-126.1).
 *  Окно открывается только с этой строки: рекомендованная пара уже стоит, и экран
 *  настройки не заставляет проходить окно ради выбора, который игрок не менял. Закрыть
 *  окно можно и Back'ом мимо запертого подтверждения, поэтому неполный совет строка
 *  помечает: пустой совет не должен выглядеть как полный. */
export function sciCouncilRowHtml(chosen: readonly string[], data: GameData, size = COUNCIL_SIZE): string {
  // `tData`, а не `t`: в каталоге лежит АНГЛИЙСКОЕ имя (`'Void Admiral'`), а перевод —
  // под слагом `data.void-admiral`. `t()` на имени промахивался и отдавал его как есть,
  // поэтому строка совета показывала «Void Admiral» рядом с карточкой «Космоадмирал» —
  // та рисовалась через `tData` с самого начала. Остаток CONV-12b, ставший заметным на
  // шести учёных (BAL-13).
  const names = chosen.map((id) => esc(tData(data.scientists[id]?.name ?? id)));
  const full = names.length >= size;
  return (
    `<button class="scouncil${full ? '' : ' partial'}" type="button" data-council="open">` +
    `<span class="sc-h">${t('setup.council.label')}</span>` +
    `<span class="sc-n">${names.length ? names.join(' · ') : t('setup.council.empty')}</span>` +
    `<span class="sc-go">${t('setup.council.change')}</span></button>`
  );
}

/** Что окно берёт у экрана настройки матча. */
export interface SciPickHost {
  /** Окно (`#scipick`) — показывается и слушает клики здесь. */
  root(): HTMLElement;
  /** Контейнер тела (`#scipickbody`) — в него кладётся разметка. */
  body(): HTMLElement;
  /** Игровые данные (учёные + дерево технологий). */
  data(): GameData;
  /** Подпись ветки — словарь дерева технологий, общий с его экраном. */
  branchLabel(branch: string): string;
  /** Выбранный совет — им владеет сетап, его читает старт матча. */
  stock?(): ScientistShelf | undefined;
  retry?(): void;
  chosen(): string[];
  setChosen(ids: string[]): void;
}

/** Собрать окно. `open()` зовёт строка совета на экране настройки. */
export function initSciPick(host: SciPickHost): { open: () => void; render: () => void } {
  let active = 0;
  let expanded = false;
  function showDetails(): void {
    const body = host.body();
    const list = body.querySelector?.('.sp-scroll');
    list?.classList.toggle('expanded', expanded);
    list?.querySelector('.sp-more')?.setAttribute('aria-pressed', String(expanded));
  }
  const render = (): void => {
    const body = host.body();
    const top = body.querySelector?.('.sp-scroll')?.scrollTop;
    body.innerHTML = sciPickBodyHtml(host.chosen(), host.data(), host.branchLabel, host.stock?.(), active);
    showDetails();
    if (top) body.querySelector('.sp-scroll')!.scrollTop = top;
  };

  host.root().addEventListener('click', (e) => {
    const tg = e.target as HTMLElement;
    // «Закрыть» возвращает на экран настройки. Раньше окно открывалось первым и эта
    // кнопка уводила из настройки целиком; теперь окно — шаг внутри экрана.
    if (tg.closest('.sp-retry')) {
      host.retry?.();
      render();
      return;
    }
    if (tg.closest('.sp-cancel')) {
      host.root().classList.remove('show');
      return;
    }
    if (tg.closest('.sp-more')) {
      expanded = !expanded;
      showDetails();
      return;
    }
    const slot = tg.closest('[data-spslot]') as HTMLElement | null;
    if (slot) {
      active = Number(slot.dataset.spslot);
      render();
      host.body().querySelector?.<HTMLElement>(`[data-spslot="${active}"]`)?.focus({ preventScroll: true });
      return;
    }
    const add = tg.closest('[data-spadd]') as HTMLElement | null;
    if (add && !add.hasAttribute('disabled')) {
      const id = add.dataset.spadd ?? '';
      const chosen = host.chosen();
      if (!host.data().scientists[id] || chosen.includes(id) || !canChoose(id, host.stock?.())) return;
      const next = [...chosen];
      if (active < 0 || active >= COUNCIL_SIZE || !Number.isInteger(active)) return;
      next[Math.min(active, next.length)] = id;
      host.setChosen(next);
      active = next.length < COUNCIL_SIZE ? next.length : active;
      render();
      host.body().querySelector?.('.sp-scroll')?.scrollTo?.(0, 0);
      return;
    }
    const rm = tg.closest('[data-sprm]') as HTMLElement | null;
    if (rm) {
      const chosen = [...host.chosen()];
      chosen.splice(Number(rm.dataset.sprm), 1);
      host.setChosen(chosen);
      active = defaultSlot(chosen);
      render();
      return;
    }
    if (tg.id === 'sp-go' && host.chosen().length >= (host.stock?.() ? 1 : COUNCIL_SIZE)) {
      host.root().classList.remove('show');
    }
  });

  return {
    open: () => {
      expanded = false;
      active = defaultSlot(host.chosen());
      host.root().classList.add('show');
      render();
      host.body().querySelector?.('.sp-scroll')?.scrollTo?.(0, 0);
    },
    render,
  };
}
