import { parseMatchMap } from '../../packages/shared-core/src/index';
import duel from '../../data/maps/ava-duel-1.json';
import teams from '../../data/maps/ava-2v2-1.json';
import { t } from '../../localization/runtime';
import { esc } from './format';
import type { MapNode } from './map';
import { authoredMapNodes, findMapPreset } from './mapCatalog';
import { drawOrder, lanes, mapViewBox } from './setupMap';

/** Схема трасс и миров. При выборе карты подсвечиваются и стартовые места. */
export function mapPreviewSvg(nodes: readonly MapNode[], starts: readonly string[] = []): string {
  const order = drawOrder(nodes, starts);
  const span = mapViewBox(nodes, 0);
  const r = Math.max(span.w, span.h) / 60;
  const box = mapViewBox(nodes, r * 2);
  let svg = '';
  for (const l of lanes(nodes))
    svg += `<line x1="${l.from.x}" y1="${l.from.y}" x2="${l.to.x}" y2="${l.to.y}" class="lane"/>`;
  for (const n of order.plain)
    svg += `<circle cx="${n.x}" cy="${n.y}" r="${n.sector === 'planet' ? r * 0.45 : r * 0.3}" class="node"/>`;
  for (const n of order.candidates) svg += `<circle cx="${n.x}" cy="${n.y}" r="${r}" class="start"/>`;
  return `<svg class="mcd-map" viewBox="${box.x} ${box.y} ${box.w} ${box.h}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(t('setup.map'))}">${svg}</svg>`;
}

export function matchMapPreview(mapId: string): string {
  // Retired corporation maps can still appear in archived matches.
  const retired = mapId === duel.id ? duel : mapId === teams.id ? teams : undefined;
  const nodes = retired ? authoredMapNodes(parseMatchMap(retired)) : findMapPreset(mapId)?.nodes;
  return nodes ? mapPreviewSvg(nodes) : '';
}
