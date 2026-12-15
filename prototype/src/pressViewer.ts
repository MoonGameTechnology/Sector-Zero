import type { PressFrame, PressMap } from '../../packages/protocol/src/pressMatch';
import { matchNumberText } from '../../decisions/matchNumber';
import { LOCALE, t } from '../../localization/runtime';
import { esc } from './format';
import { detach } from './detach';
import { preparationCountdown } from './preparationCountdown';
import { mapWorldName } from './planetName';

const num = (n: number): number => (Number.isFinite(n) ? n : 0);
const pollMs = 2000;

function mapDrawing(
  map: PressMap,
  frame: PressFrame,
  colors: Map<string, string>,
  names: Map<string, string>,
): string {
  if (!map.nodes.length) return '';
  const xs = map.nodes.map((p) => num(p.x)),
    ys = map.nodes.map((p) => num(p.y));
  const x = Math.min(...xs),
    y = Math.min(...ys);
  const w = Math.max(20, Math.max(...xs) - x),
    h = Math.max(20, Math.max(...ys) - y);
  const radius = Math.max(w, h) / (map.nodes.length > 200 ? 520 : 205);
  const pad = 5 * radius;
  const color = (owner?: string | null) => colors.get(owner ?? '') ?? '#718895';
  const lines = map.lanes
    .map(
      (points) => `<polyline points="${points.map((p) => `${num(p.x)},${num(p.y)}`).join(' ')}"/>`,
    )
    .join('');
  const active = new Set(frame.battles.map((b) => b.location));
  const nodes = map.nodes
    .map((p) => {
      const owner = frame.owners[p.id];
      const world = mapWorldName(map.mapId, map.nodes, p.id);
      const title = esc(owner ? world + ' · ' + (names.get(owner) ?? owner) : world);
      return (
        `<g data-press-object="${title}" transform="translate(${num(p.x)} ${num(p.y)})"><title>${title}</title>` +
        (active.has(p.id)
          ? `<circle r="${radius * 3}" fill="none" stroke="#ffb452" stroke-width="${radius / 2}"/>`
          : '') +
        `<circle r="${p.kind === 'planet' ? radius * 1.4 : radius * 0.8}" fill="${color(owner)}"/></g>`
      );
    })
    .join('');
  const fleets = frame.fleets
    .map(
      (f) =>
        `<path data-press-object="${esc(names.get(f.owner) ?? f.owner)} · ${esc(f.id)} · ${esc(t('fleet.console.ships', { n: num(f.units) }))}" transform="translate(${num(f.x)} ${num(f.y)}) scale(${radius})" d="M0 -3 2 0 0 -0.5 -2 0Z" fill="${color(f.owner)}" stroke="#d7f6fc" stroke-width=".28">` +
        `<title>${esc(names.get(f.owner) ?? f.owner)} · ${esc(f.id)} · ${esc(t('fleet.console.ships', { n: num(f.units) }))}</title></path>`,
    )
    .join('');
  return (
    `<svg viewBox="${x - pad} ${y - pad} ${w + pad * 2} ${h + pad * 2}" role="img" aria-label="${esc(t('setup.map'))}">` +
    `<g fill="none" stroke="#294651" stroke-width="${radius * 0.22}">${lines}</g>${nodes}${fleets}</svg>`
  );
}

export function openPressViewer(base: string, token: string, current: () => boolean): void {
  if (document.querySelector('.press-view')) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'press-view';
  dialog.setAttribute('aria-labelledby', 'press-title');
  dialog.innerHTML =
    `<header><h2 id="press-title"></h2><button class="btn-x" data-exit aria-label="${esc(t('card.close'))}">×</button></header>` +
    `<p class="press-status" role="status"></p><div class="press-body"></div>`;
  document.body.append(dialog);
  const heading = dialog.querySelector('h2')!;
  const status = dialog.querySelector<HTMLElement>('.press-status')!;
  const body = dialog.querySelector<HTMLElement>('.press-body')!;
  let generation = 0,
    zoom = 1;
  let timer: ReturnType<typeof setTimeout>;
  let stopPreparation: (() => void) | undefined;
  let controller = new AbortController();
  const reset = () => {
    clearTimeout(timer);
    stopPreparation?.();
    controller.abort();
    controller = new AbortController();
    return ++generation;
  };
  const valid = (n: number) => {
    if (!current() && dialog.open) dialog.close();
    return n === generation && dialog.open && current();
  };
  const request = (path: string) =>
    fetch(base + path, {
      headers: { authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
    });
  const denied = (code: number) => [401, 403, 404].includes(code);
  const list = async (refresh = false) => {
    const n = reset();
    heading.textContent = t('press.title');
    if (!refresh) {
      status.textContent = t('report.loading');
      body.replaceChildren();
    }
    try {
      const res = await request('/matches/press');
      if (!valid(n)) return;
      if (denied(res.status)) {
        status.textContent = t('press.closed');
        body.replaceChildren();
        return;
      }
      if (!res.ok) throw Error();
      const { matches } = (await res.json()) as {
        matches: Array<{ matchId: string; name?: string }>;
      };
      if (!valid(n)) return;
      status.textContent = matches.length ? '' : t('press.empty');
      const entries =
        `<div class="press-matches">` +
        matches
          .map((m) => {
            const label = m.name
              ? m.name + ' · ' + matchNumberText(m.matchId)
              : matchNumberText(m.matchId);
            return `<button type="button" class="btn-second press-entry" data-watch="${esc(m.matchId)}">${esc(label)}</button>`;
          })
          .join('') +
        `</div>`;
      if (body.innerHTML !== entries) body.innerHTML = entries;
    } catch {
      if (valid(n)) status.textContent = t('press.retrying');
    }
    if (valid(n))
      timer = setTimeout(() => {
        detach('press listings', list(true));
      }, 10000);
  };
  const watch = (id: string, label: string) => {
    const n = reset();
    heading.textContent = label;
    status.textContent = t('report.loading');
    body.innerHTML =
      `<nav class="press-tools"><button class="btn-second" data-back>${esc(t('press.title'))}</button>` +
      `<button class="btn-second" data-zoom="-1" aria-label="${esc(t('press.zoom-out'))}">−</button>` +
      `<button class="btn-second" data-zoom="1" aria-label="${esc(t('press.zoom-in'))}">+</button></nav>` +
      `<div class="press-canvas"></div><output class="press-object"></output><ul class="press-standings"></ul><ul class="press-battles"></ul>`;
    const canvas = body.querySelector<HTMLElement>('.press-canvas')!;
    zoom = 1;
    let map: PressMap | undefined;
    const names = new Map<string, string>();
    let namesAt = 0;
    const tick = async () => {
      if (!valid(n)) return;
      try {
        const refreshNames = Date.now() - namesAt > 30000;
        const suffix = !map ? '?map=1' : refreshNames ? '?names=1' : '';
        const res = await request('/matches/press/' + encodeURIComponent(id) + suffix);
        if (!valid(n)) return;
        stopPreparation?.();
        if (denied(res.status)) {
          status.textContent = t('press.closed');
          body.replaceChildren();
          return;
        }
        if (!res.ok) throw Error();
        const f = (await res.json()) as PressFrame;
        if (!valid(n)) return;
        map = f.map ?? map;
        if (!map) throw Error();
        if (suffix) {
          names.clear();
          namesAt = Date.now();
        }
        const colors = new Map<string, string>();
        for (const [i, p] of f.players.entries()) {
          if (p.name) names.set(p.id, p.name);
          colors.set(p.id, `hsl(${(i * 137 + 172) % 360} 74% 66%)`);
        }
        const day = t('browser.day', {
          n: 1 + Math.floor(Math.max(0, f.time - f.startedAt) / 86400000),
        });
        status.textContent =
          (f.status === 'ended'
            ? t('admin.ended') + (f.winner ? ' · ' + (names.get(f.winner) ?? f.winner) : '')
            : t(f.running ? 'press.live' : 'press.waiting')) +
          ' · ' +
          day;
        if (f.preparationRemainingMs) {
          stopPreparation = preparationCountdown(f.preparationRemainingMs, label => {
            status.textContent = (label ?? t('press.live')) + ' · ' + day;
          });
        }
        canvas.innerHTML = mapDrawing(map, f, colors, names);
        const svg = canvas.querySelector('svg');
        if (svg) svg.style.width = zoom * 100 + '%';
        body.querySelector('.press-standings')!.innerHTML = f.players
          .sort((a, b) => b.score - a.score)
          .map(
            (p) =>
              `<li><i style="background:${colors.get(p.id)}"></i>${esc(names.get(p.id) ?? p.id)} · ${num(p.score).toLocaleString(LOCALE)}</li>`,
          )
          .join('');
        body.querySelector('.press-battles')!.innerHTML = f.battles
          .map(
            (b) =>
              `<li>${esc(mapWorldName(map!.mapId, map!.nodes, b.location))} · ${esc(t(b.phase === 'ground' ? 'battle.win.phase.ground' : 'battle.win.phase.orbit'))} · ${esc(t('hud.battle.round', { n: num(b.round) }))}</li>`,
          )
          .join('');
        if (f.status === 'ended') return;
      } catch {
        if (valid(n)) { stopPreparation?.(); status.textContent = t('press.retrying'); }
      }
      if (valid(n)) timer = setTimeout(tick, pollMs);
    };
    detach('press frame', tick());
  };
  dialog.addEventListener('click', (event) => {
    const btn = (event.target as Element).closest<HTMLElement>('button');
    if (!btn) {
      const object = (event.target as Element).closest<SVGElement>('[data-press-object]');
      const output = body.querySelector('output');
      if (object && output) output.textContent = object.dataset.pressObject ?? '';
      return;
    }
    if (btn.hasAttribute('data-exit')) dialog.close();
    if (btn.hasAttribute('data-back')) detach('press listings', list());
    if (btn.dataset.watch) watch(btn.dataset.watch, btn.textContent ?? '');
    if (btn.dataset.zoom) {
      zoom = Math.max(1, Math.min(8, zoom * (btn.dataset.zoom === '1' ? 1.5 : 1 / 1.5)));
      const svg = body.querySelector('svg');
      if (svg) svg.style.width = zoom * 100 + '%';
    }
  });
  dialog.addEventListener(
    'close',
    () => {
      reset();
      dialog.remove();
    },
    { once: true },
  );
  dialog.showModal();
  detach('press listings', list());
}
