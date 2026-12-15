/**
 * What the galaxy generator builds from (owner 2026-12-02: «чтоб легко можно было удалить
 * какой-нибудь тип из генерации или добавить»). The content lives in `data/mapgen.json`:
 * remove a line from `fields` and the type never appears, add one with a weight and it
 * does; a region whose environment names a missing field falls back to the open mix.
 * Everything is checked against the game data before the generator sees it.
 */
import raw from '../../data/mapgen.json';
import { data } from './gameData';

export interface FieldType {
  kind: string;
  terrain: string;
  weight: number;
}

/** One generated board: its seats, cell step, galaxy radius, province corridor and the
 *  published map whose sides, start kit, rules and inhabitants it reuses. */
export interface BoardSpec {
  kit: string;
  seats: number;
  step: number;
  /** Ring: the radius of the ring of starts. Scatter: half the side of the square board. */
  radius: number;
  provinces: [number, number];
  /** `ring` (default): the board is generated round one circle of starts. `reshuffle`: the
   *  published map, mirrored, its region names dealt anew and its fields re-rolled (FFA-20,
   *  FFA-50 — too few provinces a seat to lay out fairly from scratch). */
  layout?: 'ring' | 'reshuffle';
}

/** Where an inhabitant kind stands: beyond the ring of starts, or inside it near the core. */
export type InhabitantBand = 'outer' | 'inner';

export interface MapgenCatalog {
  boards: Record<string, BoardSpec>;
  /** Inhabitant kind (`Player.npc`) → its band. */
  inhabitants: Record<string, InhabitantBand>;
  fields: Record<string, FieldType>;
  /** Region-name suffix → the field type that dominates its environment. */
  biomes: Record<string, string>;
  /** Share of a region's fields recast to its environment. */
  biomeShare: number;
  /** Kinds of the ring around each open-space patch, in turn. */
  approaches: string[];
  /** Star types behind the starts. */
  stars: string[];
  /** Region names: a key `region.ffa-20.<name>` in every locale. */
  regionNames: string[];
}

/** Check the shape and every kind against the game data: a typo fails here, not mid-match. */
export function parseMapgenCatalog(input: MapgenCatalog): MapgenCatalog {
  const bad = (what: string): never => {
    throw new Error('E_MAPGEN: ' + what);
  };
  for (const [id, b] of Object.entries(input.boards ?? {})) {
    if (!(b.seats >= 2 && b.step > 0 && b.radius > 0)) bad(`board ${id}`);
    if (!(b.provinces?.[0] <= b.provinces?.[1])) bad(`board ${id} provinces`);
  }
  for (const [kind, band] of Object.entries(input.inhabitants ?? {}))
    if (band !== 'outer' && band !== 'inner') bad(`inhabitant ${kind} band ${band}`);
  const fields = Object.entries(input.fields ?? {});
  if (!fields.length) bad('no field types');
  for (const [id, f] of fields) {
    if (!data.sectorKinds[f.kind]) bad(`field ${id} kind ${f.kind}`);
    if (!data.sectors[f.terrain]) bad(`field ${id} terrain ${f.terrain}`);
    if (!(f.weight > 0)) bad(`field ${id} weight`);
  }
  if (!(input.biomeShare >= 0 && input.biomeShare <= 1)) bad('biomeShare');
  if (!input.approaches?.length) bad('no approaches');
  for (const kind of input.approaches) if (!data.sectorKinds[kind]) bad(`approach ${kind}`);
  if (!input.stars?.length) bad('no stars');
  for (const star of input.stars) if (!data.sectors[star]) bad(`star ${star}`);
  if ((input.regionNames?.length ?? 0) < 14) bad('fewer region names than seats');
  return input;
}

export const MAPGEN = parseMapgenCatalog(raw as unknown as MapgenCatalog);

/** A weighted pick from the field types; `roll` is a float in [0, 1). */
export function pickField(catalog: MapgenCatalog, roll: number): FieldType {
  const fields = Object.values(catalog.fields);
  const total = fields.reduce((n, f) => n + f.weight, 0);
  let at = roll * total;
  for (const f of fields) {
    at -= f.weight;
    if (at < 0) return f;
  }
  return fields[fields.length - 1]!;
}

/** The field type a region's name points to, or none when that type was removed. */
export function biomeOf(catalog: MapgenCatalog, regionName: string): FieldType | undefined {
  const suffix = Object.keys(catalog.biomes).find((s) => regionName.endsWith(s));
  const id = suffix === undefined ? catalog.biomes.expanse : catalog.biomes[suffix];
  return id === undefined ? undefined : catalog.fields[id];
}
