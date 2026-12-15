/**
 * M5.3 — the layout the server drew for a match, taken for the seat preview so the phone
 * does not redraw it (0.3–2 s). The answer is checked before it reaches the map: the board
 * and seed it names must be the ones asked for, the map must parse, and every junction must
 * lead to its sectors. Anything else — `null`, and `mapPreset` draws the layout itself.
 */
import { parseMatchMap } from '../../packages/shared-core/src/index';
import type { FfaLayout, GeneratedMap } from './galaxyGenerator';

export function serverLayout(body: unknown, id: GeneratedMap, seed: string): FfaLayout | null {
  if (typeof body !== 'object' || body === null) return null;
  const { map: raw, junctions } = body as { map?: unknown; junctions?: unknown };
  let map: FfaLayout['map'];
  try {
    map = parseMatchMap(raw);
  } catch {
    return null;
  }
  if (map.id !== id || map.seed !== seed) return null;
  if (typeof junctions !== 'object' || junctions === null) return null;
  for (const junction of Object.values(junctions)) {
    const { position, exits } = (junction ?? {}) as { position?: { x?: unknown; y?: unknown }; exits?: unknown };
    if (!Number.isFinite(position?.x) || !Number.isFinite(position?.y)) return null;
    if (!Array.isArray(exits) || !exits.every((e) => typeof e === 'string' && Object.hasOwn(map.sectors, e)))
      return null;
  }
  return { map, junctions: junctions as FfaLayout['junctions'] };
}
