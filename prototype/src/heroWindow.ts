/**
 * Окно «Герои» (HPR-1.8.3, решение владельца 2026-12-09): герои вынесены из «Производства» в
 * своё окно, куда попадают с карты — кнопкой верхнего ряда на ПК и чипом с кольцами на телефоне.
 * Содержимое окна — панель героев (`heroStaff.ts`); здесь только рамка, открытие и закрытие,
 * ежесекундное обновление и проводка нажатий. Оснащение корабля говорит тем же языком, что и
 * отсеки производства, поэтому окно подключает ту же презентацию (`presentProduction`).
 */
import { t } from '../../localization/runtime';
import { holoIcon } from './holographicIcons';
import { patchLiveTimers } from './liveTimers';
import { closeProductionOverlay, presentProduction, rememberProductionDetails } from './productionPresentation';
import { activeHeroCount, heroActiveCap, type GameState } from '../../packages/shared-core/src/index';
import { ownHeroes } from './heroStaff';
import { commanderAppearance } from './commanderPortrait';
import { heroRingOf, ringedPortraitHtml } from './heroRingView';
import { data } from './gameData';

export interface HeroWindowStaff {
  paneHtml(): string;
  click(target: HTMLElement): 'repaint' | 'close' | null;
  focus(heroId: string): boolean;
}

export interface HeroWindowHost {
  root(): HTMLElement;
  state(): GameState;
  me(): string;
  /** Чип входа на телефоне; его кольца обновляются вместе с окном. */
  chip?(): HTMLElement | null;
  /** Место колец на кнопке входа ПК (`#holo-heroes`). */
  rings?(): HTMLElement | null;
  staff: HeroWindowStaff;
  /** Первое открытие — повод для вводной (ONB-3). */
  onOpen?(): void;
  /** Недостающая технология под кнопкой мобилизации ведёт в древо. */
  openTech?(id: string): void;
}

/** Рамка окна: заголовок с закрытием и прокручиваемое тело с панелью героев. */
export function heroWindowHtml(pane: string, count = ''): string {
  return (
    `<div class="cnbox hwbox" role="dialog" aria-modal="true" aria-labelledby="hw-title">` +
    `<div class="cn-head"><b id="hw-title">${holoIcon('sparkle')}${t('hero.win.title')}</b>` +
    (count ? `<span class="hw-count">${count}</span>` : '') +
    `<button class="cn-close btn-x" data-hw-close aria-label="${t('hero.win.close')}">✕</button></div>` +
    `<div class="hw-scroll">${pane}</div></div>`
  );
}

/** Чип входа: кольца героев на карте и в мобилизации и «в деле / мест». Пусто — героев нет, чип скрыт.
 *  `key` — что видно на чипе без портретов: портреты в одном файле сборки весят сотни КБ,
 *  и чип, который обновляется каждую секунду, собирает разметку только при смене ключа. */
export function heroChip(state: GameState, me: string): { key: string; html: () => string; rings: () => string } {
  const mine = ownHeroes(state, me);
  if (!mine.length) return { key: '', html: () => '', rings: () => '' };
  const rings = mine
    .filter((hero) => !hero.mobilization?.queued)
    .map((hero) => [hero.archetype, heroRingOf(state, hero)] as const)
    .filter(([, ring]) => ring.tone === 'map' || ring.tone === 'refit' || ring.tone === 'mobilizing');
  const count = `${activeHeroCount(state, me)}/${heroActiveCap(state, me, data)}`;
  const profile = commanderAppearance();
  const key = JSON.stringify([count, profile?.portrait, profile?.look?.portrait, rings.map(([a, r]) => [a, r.tone, r.since, r.at, r.at === undefined ? r.frac : 0])]);
  const ringsHtml = (): string => rings.map(([a, r]) => ringedPortraitHtml(a, r)).join('');
  return { key, rings: ringsHtml, html: () => `<span class="hw-chip-rings">${rings.length ? ringsHtml() : holoIcon('sparkle')}</span><b>${count}</b>` };
}

/** Под пальцем открыт нативный список мира: перерисовка закрыла бы его. */
function selecting(root: HTMLElement): boolean {
  const active = root.ownerDocument?.activeElement;
  return (active?.tagName === 'SELECT' && root.contains(active)) || !!root.querySelector('select[data-gsel-open]');
}

export function initHeroWindow(host: HeroWindowHost) {
  let rendered = '';
  const isOpen = (): boolean => host.root().classList.contains('show');

  function paint(): void {
    const root = host.root();
    const pane = host.staff.paneHtml();
    const scroller = root.querySelector('.hw-scroll');
    const keep = scroller?.scrollTop ?? 0;
    const restore = rendered ? rememberProductionDetails(root) : () => {};
    const state = host.state(), me = host.me();
    const count = ownHeroes(state, me).length
      ? t('hero.win.on-map', { a: activeHeroCount(state, me), c: heroActiveCap(state, me, data) }) : '';
    root.innerHTML = heroWindowHtml(pane, count);
    restore();
    rendered = pane;
    presentProduction(root);
    patchLiveTimers(root, host.state().time);
    const box = root.querySelector('.hw-scroll');
    if (box) box.scrollTop = keep;
  }

  function open(heroId?: string): void {
    if (heroId) host.staff.focus(heroId);
    rendered = '';
    host.root().classList.add('show');
    paint();
    host.root().querySelector<HTMLElement>('[data-hw-close]')?.focus({ preventScroll: true });
    host.onOpen?.();
  }

  function close(): void {
    host.root().classList.remove('show');
  }

  let chipPainted: string | null = null;
  function paintChip(): void {
    const chip = host.chip?.(), rings = host.rings?.();
    const next = heroChip(host.state(), host.me());
    if (next.key !== chipPainted) {
      chipPainted = next.key;
      if (chip) { chip.innerHTML = next.html(); chip.hidden = !next.key; }
      if (rings) rings.innerHTML = next.rings();
    }
    for (const el of [chip, rings]) if (el) patchLiveTimers(el, host.state().time);
  }

  /** Ежесекундно: тот же вид — только живые таймеры, иначе перерисовка на месте. */
  function refresh(): void {
    paintChip();
    if (!isOpen()) return;
    const root = host.root();
    if (selecting(root) || host.staff.paneHtml() === rendered) {
      patchLiveTimers(root, host.state().time);
      return;
    }
    paint();
  }

  /** Back/Escape: сперва вложенная всплывашка (пул, выбор корпуса, досье), потом окно. */
  function back(): void {
    if (!closeProductionOverlay(host.root())) close();
  }

  const root = host.root();
  root.addEventListener('click', (e) => {
    const tg = e.target as HTMLElement;
    if (tg === root || tg.closest('[data-hw-close]')) {
      close();
      return;
    }
    const tech = tg.closest<HTMLElement>('[data-bw-tech]')?.dataset.bwTech;
    if (tech) {
      host.openTech?.(tech);
      return;
    }
    const answer = host.staff.click(tg);
    if (answer === 'repaint') paint();
    else if (answer === 'close') close();
  });

  return { open, close, isOpen, refresh, back, render: paint };
}
