import type { UnitStack } from '../../packages/shared-core/src/index';
import { isLander } from '../../decisions/landerTroops';
import { medalBadges } from '../../decisions/unitMedals';
import { t } from '../../localization/runtime';
import { displayUnit, esc } from './format';
import { data } from './game';
import { unitIconHtml } from './icons';
import { youColor } from './mapPalette';
import { medalBadgesHtml } from './panelKit';

function cargoHtml(cargo: readonly UnitStack[], capacity: number): string {
  const counts = new Map<string, number>();
  let loaded = 0;
  for (const { unit, count } of cargo) {
    if (count <= 0) continue;
    counts.set(unit, (counts.get(unit) ?? 0) + count);
    loaded += count;
  }
  const labels = [...counts].map(
    ([unit, count]) =>
      `<span class="sq-load" data-cargo-unit="${esc(unit)}"><i aria-hidden="true">${unitIconHtml(unit, data, youColor, 16)}</i> ${esc(displayUnit(unit))} ×${count}</span>`,
  );
  if (capacity > loaded)
    labels.push(
      `<span class="sq-empty">${esc(t('side.squad.empty-boards', { n: capacity - loaded }))}</span>`,
    );
  return labels.length
    ? `<div class="sq-cargo"><small>${esc(t('cargo.meter.troops'))}</small>${labels.join('')}</div>`
    : '';
}

/** В состоянии есть общий трюм эскадры. Привязываем его к плитке лишь при единственном стеке десантных челноков. */
export function squadronTilesHtml(
  stacks: readonly UnitStack[],
  cargo: readonly UnitStack[],
  faction?: string,
): string {
  const boards = stacks.filter((st) => st.count > 0);
  if (!boards.length) return `<div class="row dim">${esc(t('side.none'))}</div>`;
  const landers = boards.filter((st) => isLander(data.units[st.unit]));
  const manifest = cargoHtml(
    cargo,
    landers.reduce((sum, st) => sum + st.count, 0),
  );
  const tiles = boards.map((st) => {
    const key = `u:${esc(st.unit)}`;
    const name = esc(displayUnit(st.unit));
    const icon = unitIconHtml(st.unit, data, youColor, 36, faction);
    const payload = landers.length === 1 && landers[0] === st ? manifest : '';
    return `<div class="sq-tile"><button type="button" data-codex="${key}" data-desc="${key}" data-name="${name}"><span class="sq-silhouette" aria-hidden="true">${icon}</span><span class="sq-count">×${st.count}</span><b>${name}</b>${medalBadgesHtml(medalBadges(st, data))}</button>${payload}</div>`;
  });
  return `<div class="sq-tiles">${tiles.join('')}${landers.length === 1 ? '' : manifest}</div>`;
}
