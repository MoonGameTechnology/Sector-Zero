import type { DomainEvent, GameState, Hero } from '../../packages/shared-core/src/index';
import { distance } from '../../packages/shared-core/src/state/route';

type Buff = NonNullable<Hero['activeAuras']>[number];
type Skill = 'rally' | 'bulwark';
export interface AuraStatus {
  kind: 'aura';
  skill: Skill;
  heroId: string;
  archetype?: string;
  bonus: number;
  until: number;
}
export interface AuraEffect extends AuraStatus {
  remaining: number;
  age?: number;
}
export interface AuraField {
  ring: { x: number; y: number; radius: number };
  effect: AuraEffect;
}

// Saves keep the result of the cast, not the skill id. Hive Call also raises
// damage, but it belongs to the Leviathan and keeps its existing map circle.
export function auraStatus(hero: Hero, buff: Buff): AuraStatus | undefined {
  if (hero.archetype === 'leviathan' || !(buff.bonus > 0)) return;
  return {
    kind: 'aura',
    skill: buff.defensive ? 'bulwark' : 'rally',
    heroId: hero.id,
    archetype: hero.archetype,
    bonus: buff.bonus,
    until: buff.until,
  };
}

// A snapshot restores the status. Only a confirmed private cast plays the
// entrance. Keep its deadline even when motion is off or the pulse has ended.
const casts = new Map<string, { owner: string; until: number; start?: number }>();
export function clearAuraCasts(): void {
  casts.clear();
}

export function noteAuraCast(
  s: GameState,
  me: string,
  event: DomainEvent,
  now: number,
  motion: boolean,
): void {
  if (event.type !== 'hero.aura') return;
  const p = event.payload as Partial<Buff> & {
    owner?: string;
    heroId?: string;
    unobservedBy?: string;
  };
  if (!p?.heroId || p.owner !== me || p.unobservedBy === me || !p.until || p.until <= s.time)
    return;
  const hero = s.heroes?.[p.heroId];
  if (!hero?.alive || hero.owner !== me || !hero.fleetId || s.fleets[hero.fleetId]?.owner !== me)
    return;
  const buff = hero.activeAuras?.find((a) => a.until === p.until && a.defensive === p.defensive);
  if (!buff || !auraStatus(hero, buff)) return;
  const previous = casts.get(hero.id);
  if (previous?.owner === me && previous.until >= buff.until) return;
  casts.set(hero.id, { owner: me, until: buff.until, start: motion ? now : undefined });
  if (casts.size > 32) casts.delete(casts.keys().next().value!);
}

export function auraEffect(
  status: AuraStatus,
  me: string,
  worldTime: number,
  now: number,
  motion: boolean,
): AuraEffect {
  const cue = casts.get(status.heroId);
  let age: number | undefined;
  if (cue?.owner === me && cue.until === status.until && cue.start !== undefined) {
    if (!motion || now - cue.start >= 1150) cue.start = undefined;
    else age = Math.max(0, now - cue.start);
  }
  return { ...status, remaining: status.until - worldTime, age };
}

// The origin is a node or a point on a road, never the rotating orbit slot.
export function aurasAt(
  fields: readonly AuraField[],
  at: { x: number; y: number },
): AuraEffect[] | undefined {
  let effects: AuraEffect[] | undefined;
  for (const { ring, effect } of fields) {
    if (distance(at, ring) <= ring.radius) (effects ??= []).push(effect);
  }
  return effects;
}
