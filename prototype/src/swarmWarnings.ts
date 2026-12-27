import type { SwarmWarning } from '../../decisions/swarmWarnings';
import { t } from '../../localization/runtime';
import { esc } from './format';
import { liveTimerHtml } from './liveTimers';

const labels = {
  border: { title: 'swarm.signal.border', tip: 'swarm.signal.border.tip' },
  incoming: { title: 'swarm.signal.incoming', tip: 'swarm.signal.incoming.tip' },
  converging: { title: 'swarm.signal.converging', tip: 'swarm.signal.converging.tip' },
  shelling: { title: 'swarm.signal.shelling', tip: 'swarm.signal.shelling.tip' },
  landing: { title: 'swarm.signal.landing', tip: 'swarm.signal.landing.tip' },
  spines: { title: 'swarm.signal.spines', tip: 'swarm.signal.spines.tip' },
} satisfies Record<SwarmWarning['kind'], { title: string; tip: string }>;

export function warningHeadline(w: SwarmWarning, placeName: (id: string) => string) {
  return `${t(labels[w.kind].title)} · ${placeName(w.node)}`;
}

export function warningHtml(warnings: SwarmWarning[], placeName: (id: string) => string) {
  return warnings
    .map((w) => {
      const jump = esc(t('swarm.intel.jump'));
      const eta =
        w.at !== undefined
          ? `<span class="sd-eta">${esc(t(w.kind === 'landing' ? 'swarm.signal.landIn' : 'swarm.signal.first'))} ${liveTimerHtml(w.at)}</span>`
          : '';
      const adaptation =
        w.spines && w.kind !== 'spines'
          ? `<span class="sd-adaptation">${esc(t(labels.spines.title))} · ${esc(t(labels.spines.tip))}</span>`
          : '';
      return `<button type="button" class="sd-warning" data-jump="${esc(w.node)}">
      <strong>${esc(t(labels[w.kind].title))}</strong>${eta}
      <span>${esc(t(labels[w.kind].tip))}</span>${adaptation}
      <span class="sd-destination">${esc(placeName(w.node))} · ${jump} <i aria-hidden="true">→</i></span>
    </button>`;
    })
    .join('');
}
