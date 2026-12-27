/**
 * Run mission panel (owner's order 2026-09-24) — what to do, how much is done, what the
 * debrief will pay; a mission with a target on the map is a button: a tap moves the camera
 * to the target, the next tap to the following one.
 *
 * Same REFM shape as the other screens: pure markup (`missionPanelHtml`) +
 * `initMissionPanel(host)` takes its host dependencies explicitly. The rows themselves are
 * decided in `decisions/missionView.ts`; the map rings for targets stay with the renderer.
 */
import { currencyIcon } from './currencyIcons';
import { t } from '../../localization/runtime';
import { missionLabelN, type MissionReward, type MissionRow } from '../../decisions/missionView';
import { runClockText } from '../../decisions/runClock';
import type { ChapterStep } from '../../decisions/chapterChain';
import { esc } from './format';

export interface MissionPanelHost {
  report?:()=>string;
  signal?: () => string;
  root: HTMLElement;
  /** Missions of the current run (the same rows as the chip and the map marks). */
  rows: () => MissionRow[];
  /** Training range: missions pay nothing there, so no reward is promised. */
  training: () => boolean;
  /** Move the camera to a mission target. */
  jump: (planetId: string) => void;
  /** Chapter main chain: IV (PVR-7.5) contact → archive → package → extraction; VI (PVR-8.5)
   *  docks → evacuation → production → main forces; `null` — none. */
  chain?: () => ChapterStep[] | null;
  /** Fleets that can start extracting right now, with their labels. */
  extractors?: () => Array<{ id: string; label: string }>;
  /** Start extracting with this fleet (`extraction.start`). */
  extract?: (fleetId: string) => void;
  /** Chapter V captive (PVR-9.5): own fleets that can take the captive aboard right now. */
  captiveLoaders?: () => Array<{ id: string; label: string }>;
  /** Take the captive aboard this fleet (`captive.load`). */
  loadCaptive?: (fleetId: string) => void;
  /** Panel opened or closed — the host redraws the chip (`aria-expanded`). */
  onToggle: () => void;
}

/** Mission reward in both currencies — the same glyphs as the header wallet. */
export const missionRewardHtml = (r: MissionReward): string =>
  `<span class="mp-reward"><i class="tw-data">◇ +${r.research}</i><i class="tw-warrants">${currencyIcon('warrants')} +${r.warrants}</i></span>`;

/**
 * Главная цепочка главы (IV — PVR-7.5, VI — PVR-8.5, V — PVR-9.7) — над задачами пула: она
 * решает исход главы и ничего не платит. Шаг — кнопка к своей цели; у текущего шага
 * извлечения — доля работы и кнопки «Извлечь флотом N» с предупреждением о носителе (§6.7:
 * сообщается ДО назначения). У результатов операции глав VI и V — счёт «сделано из нужного»,
 * а порог эвакуации виден с начала главы, пока она не выполнена (§8.8: правило — до риска).
 */
export function chapterChainHtml(
  chain: readonly ChapterStep[],
  extractors: ReadonlyArray<{ id: string; label: string }>,
): string {
  const steps = chain
    .map((st) => {
      const mark = st.done ? '✓' : st.active ? '▶' : '·';
      const prog = st.count
        ? `<b class="mp-prog">${st.count.done}/${st.count.total}</b>`
        : st.id === 'extract' && !st.done && (st.progress ?? 0) > 0
          ? `<b class="mp-prog">${Math.floor((st.progress ?? 0) * 100)}%</b>`
          : '';
      const body =
        `<i class="mp-mark" aria-hidden="true">${mark}</i><span class="mp-name">${esc(t(st.key))}</span>${prog}` +
        (st.target && !st.done ? `<span class="mp-go">${t('hud.missions.show')}</span>` : '');
      return st.target && !st.done
        ? `<button type="button" class="mp-row mp-chain${st.active ? ' on' : ''}" data-chain-go="${esc(st.target)}">${body}</button>`
        : `<div class="mp-row mp-chain${st.done ? ' done' : ''}">${body}</div>`;
    })
    .join('');
  const rule = chain.find((st) => st.rule && !st.done)?.rule;
  const ruleHtml = rule
    ? `<p class="mp-warn">${esc(t('chain.evacuate-rule', { need: rule.need, of: rule.of }))}</p>`
    : '';
  const extracting = chain.some((st) => st.id === 'extract' && st.active);
  const acts =
    extracting && extractors.length > 0
      ? `<p class="mp-warn">${esc(t('chain.carrier-warning'))}</p>` +
        extractors
          .map(
            (f) =>
              `<button type="button" class="mp-extract" data-extract="${esc(f.id)}">${esc(t('chain.extract-with', { name: f.label }))}</button>`,
          )
          .join('')
      : '';
  return `<div class="mp-chainbox"><b class="mp-sub">${esc(t('chain.title'))}</b>${steps}${ruleHtml}${acts}</div>`;
}

/** Этап задания «Голос Единения» (PVR-9.5) → что делать дальше. Ключи — литералы: так их
 *  видит сторож локализации. */
const CAPTIVE_HINT = ['captive.hint.take', 'captive.hint.load', 'captive.hint.carry'] as const;

/**
 * Под строкой пленного главы V — следующий шаг задания (штурм, погрузка, доставка), а на
 * этапе погрузки — кнопка «Принять на борт флотом N» на каждый свой флот у убежища и
 * предупреждение о носителе ДО назначения. Решённое и проваленное задание подсказок не держит.
 */
export function captiveStepHtml(
  row: MissionRow,
  loaders: ReadonlyArray<{ id: string; label: string }>,
): string {
  if (row.kind !== 'captive' || row.complete || row.failed) return '';
  const hint = CAPTIVE_HINT[row.done];
  if (!hint) return '';
  const load =
    row.done === 1 && loaders.length > 0
      ? `<p class="mp-warn">${esc(t('captive.carrier-warning'))}</p>` +
        loaders
          .map(
            (f) =>
              `<button type="button" class="mp-extract" data-captive-load="${esc(f.id)}">${esc(t('captive.load-with', { name: f.label }))}</button>`,
          )
          .join('')
      : '';
  return `<p class="mp-hint">${esc(t(hint))}</p>${load}`;
}

export function missionPanelHtml(
  rows: readonly MissionRow[],
  training: boolean,
  chainHtml = '',
  captiveLoaders: ReadonlyArray<{ id: string; label: string }> = [],
): string {
  return (
    `<div class="mp-head"><b>${t('hud.missions.title')}</b><button type="button" class="mp-close btn-x" data-missions-close="1" aria-label="${t('hud.close')}">✕</button></div>` +
    chainHtml +
    // Полигон пока не платит за задачи — награду не обещаем (§14.5: не определяют победу).
    `<p class="mp-hint">${t(training ? 'training.missions.hint' : 'hud.missions.hint')}</p>` +
    rows
      .map(r => {
        // Маяк считает время удержания — реальным временем забега, как его таймеры;
        // проваленная задача (гарнизон пал) говорит об этом, а не висит «0/1».
        const progress = r.failed
          ? t('hud.missions.failed')
          : r.needMs !== undefined
            ? `${runClockText(r.holdMs ?? 0)}/${runClockText(r.needMs)}`
            : `${r.done}/${r.total}`;
        const body =
          `<i class="mp-mark" aria-hidden="true">${r.complete ? '✓' : r.failed ? '✗' : '⚑'}</i>` +
          `<span class="mp-name">${esc(t(r.id, { n: missionLabelN(r) }))}</span>` +
          `<b class="mp-prog">${progress}</b>` +
          (r.kind === 'recruit' ? `<span class="mp-reward">${t('hud.missions.recruit-reward')}</span>` : '') +
          (training ? '' : missionRewardHtml(r.reward)) +
          (r.targets.length ? `<span class="mp-go">${t('hud.missions.show')}</span>` : '');
        const row = r.targets.length
          ? `<button type="button" class="mp-row" data-mission-go="${esc(r.id)}">${body}</button>`
          : `<div class="mp-row${r.complete ? ' done' : r.failed ? ' failed' : ''}">${body}</div>`;
        return row + captiveStepHtml(r, captiveLoaders);
      })
      .join('')
  );
}

export interface MissionPanel {
  isOpen: () => boolean;
  toggle: (open?: boolean) => void;
  /** Repaint from this frame's rows; no-op while closed, closes itself when rows run out. */
  render: (rows: MissionRow[]) => void;
}

export function initMissionPanel(host: MissionPanelHost): MissionPanel {
  const panel = host.root;
  let open = false;
  let lastHtml = '';
  const focus = new Map<string, number>();

  function toggle(next = !open): void {
    open = next;
    panel.hidden = !next;
    host.onToggle();
    lastHtml = '';
    // На широком экране панель встаёт прямо под чипом: справа её место занято досье Роя.
    // Узкий экран — во всю ширину (CSS), позицию не трогаем.
    const chip = document.querySelector('#devline .dl-missions');
    // Чип и экран меряются в экранных px, а панель под зумом ПК (UIX-2.1) — в своих,
    // растянутых зумом: делим на него, иначе панель уезжала бы вправо и вниз от чипа.
    if (next && chip && window.innerWidth > 700) {
      const zoom = panel.currentCSSZoom || 1;
      const r = chip.getBoundingClientRect();
      const width = Math.min(360 * zoom, window.innerWidth - 24);
      panel.style.left = `${Math.max(12, Math.min(r.left, window.innerWidth - width - 12)) / zoom}px`;
      panel.style.right = 'auto';
      panel.style.top = `${(r.bottom + 8) / zoom}px`;
    }
  }

  function render(rows: MissionRow[]): void {
    if (!open) return;
    const signal = host.signal?.() ?? '';
    if (rows.length === 0 && !signal) {
      toggle(false);
      return;
    }
    const chain = host.chain?.() ?? null;
    const html = missionPanelHtml(
      rows,
      host.training(),
      (chain ? chapterChainHtml(chain, host.extractors?.() ?? []) : '') + signal,
      host.captiveLoaders?.() ?? [],
    )+(host.report?.()??'');
    if (html === lastHtml) return;
    lastHtml = html;
    panel.innerHTML = html;
  }

  panel.addEventListener('click', event => {
    const el = event.target as Element;
    if (el.closest('[data-missions-close]')) {
      toggle(false);
      return;
    }
    const fleetId = el.closest<HTMLElement>('[data-extract]')?.dataset.extract;
    if (fleetId) {
      host.extract?.(fleetId);
      lastHtml = '';
      return;
    }
    const loader = el.closest<HTMLElement>('[data-captive-load]')?.dataset.captiveLoad;
    if (loader) {
      host.loadCaptive?.(loader);
      lastHtml = '';
      return;
    }
    const chainAt = el.closest<HTMLElement>('[data-chain-go]')?.dataset.chainGo;
    if (chainAt) {
      toggle(false);
      host.jump(chainAt);
      return;
    }
    const go = el.closest<HTMLElement>('[data-mission-go]')?.dataset.missionGo;
    if (!go) return;
    const row = host.rows().find(r => r.id === go);
    if (!row || row.targets.length === 0) return;
    const i = (focus.get(go) ?? -1) + 1;
    focus.set(go, i);
    // Панель закрывается: иначе она сама закрыла бы цель, к которой ведёт камера.
    toggle(false);
    host.jump(row.targets[i % row.targets.length]!);
  });

  return { isOpen: () => open, toggle, render };
}
