/** Fixed, code-owned insignia. A corporation never supplies SVG, markup or URLs. */
export const CORP_EMBLEMS = [
  'falcon',
  'phoenix',
  'wolf',
  'dragon',
  'lion',
  'shield',
  'blade',
  'compass',
  'orbit',
  'nova',
  'comet',
  'crystal',
  'forge',
  'beacon',
  'eye',
  'crown',
  'spire',
  'wing',
  'anchor',
  'helix',
] as const;

export const FREE_MARKS = [...CORP_EMBLEMS, 'mantis', 'pulsar', 'lynx', 'trident'] as const;
export const CORP_MARKS = [...FREE_MARKS, 'sunbird', 'titan', 'vortex', 'aurora',
  'sentinel', 'griffin', 'cosmos', 'citadel'] as const;
export const CORP_FRAMES = ['hex', 'diamond', 'round', 'crest', 'laurel', 'corona', 'circuit', 'royal', 'star', 'spireguard'] as const;
export type CorpMark = typeof CORP_MARKS[number];
export type CorpFrame = typeof CORP_FRAMES[number];
export type CorpEmblemId = CorpMark | `${CorpMark}.${Exclude<CorpFrame, 'hex'>}`;

export function isCorpEmblemId(value: unknown): value is CorpEmblemId {
  if (typeof value !== 'string' || value.length > 40) return false;
  const [mark, frame, extra] = value.split('.');
  return extra === undefined && (CORP_MARKS as readonly string[]).includes(mark!) &&
    (frame === undefined || (frame !== 'hex' && (CORP_FRAMES as readonly string[]).includes(frame)));
}

export const emblemParts = (id: CorpEmblemId): [CorpMark, CorpFrame] => {
  const [mark, frame = 'hex'] = id.split('.');
  return [mark as CorpMark, frame as CorpFrame];
};
export function emblemCode(mark: CorpMark, frame: CorpFrame): CorpEmblemId {
  return frame === 'hex' ? mark : `${mark}.${frame}`;
}

export const CORP_UNLOCKS: Partial<Record<CorpMark | CorpFrame, string>> = {
  sunbird: 'ava_first_victory', titan: 'ava_champion_5', vortex: 'ava_veteran_10', aurora: 'ava_champion_5',
  sentinel: 'high_tech', griffin: 'imperial', cosmos: 'soviet_retrofuturism', citadel: 'imperial_gothic',
  circuit: 'high_tech', royal: 'imperial', star: 'soviet_retrofuturism', spireguard: 'imperial_gothic',
  crest: 'ava_first_victory', laurel: 'ava_veteran_10', corona: 'ava_champion_5',
};
export function emblemRequirements(id: CorpEmblemId): string[] {
  return [...new Set(emblemParts(id).flatMap(part => CORP_UNLOCKS[part] ?? []))];
}

/** Legacy corporations get the same emblem everywhere without rewriting their rows. */
export function corpEmblemId(corpId: string, selected?: unknown): CorpEmblemId {
  if (isCorpEmblemId(selected)) return selected;
  let hash = 2166136261;
  for (let i = 0; i < corpId.length; i++) hash = Math.imul(hash ^ corpId.charCodeAt(i), 16777619);
  return CORP_EMBLEMS[(hash >>> 0) % CORP_EMBLEMS.length]!;
}
