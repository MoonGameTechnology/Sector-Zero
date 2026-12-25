import type { DomainEvent, GameState, Hero } from '../../packages/shared-core/src/index';
type Signal = NonNullable<Hero['activeDecoys']>[number];
type Cast = { owner: string; at: string; until: number; start?: number };
const casts = new Map<string, Cast>();

export function clearDecoyCasts(): void {
  casts.clear();
}

// Only an accepted private cast can animate the entrance. Snapshot data alone
// restores the marker, including when the node is outside the caster's sight.
export function noteDecoyCast(
  s: GameState,
  me: string,
  e: DomainEvent,
  now: number,
  motion: boolean,
): void {
  if (e.type !== 'hero.decoyed') return;
  const p = e.payload as Partial<Signal> & {
    owner?: string;
    heroId?: string;
    unobservedBy?: string;
  };
  if (
    !p?.heroId ||
    p.owner !== me ||
    p.unobservedBy === me ||
    !p.at ||
    !p.until ||
    p.until <= s.time ||
    !s.planets[p.at]
  )
    return;
  const hero = s.heroes?.[p.heroId];
  if (
    hero?.owner !== me ||
    !hero.alive ||
    !hero.activeDecoys?.some(
      (d) => d.at === p.at && d.until === p.until && d.signature === p.signature && d.signature > 0,
    )
  )
    return;
  const old = casts.get(p.heroId);
  if (old?.owner === me && old.until >= p.until) return;
  casts.set(p.heroId, { owner: me, at: p.at, until: p.until, start: motion ? now : undefined });
  if (casts.size > 32) casts.delete(casts.keys().next().value!);
}

export interface DecoyMark {
  point: { x: number; y: number };
  remaining: number;
  age?: number;
  phase: number;
}

// A phantom is pinned to the target node. It never uses the radar's contact
// list or a fleet anchor, and never needs to know whether anyone detected it.
export function decoyMarks(
  s: GameState,
  me: string,
  clock: number,
  now: number,
  motion: boolean,
): DecoyMark[] {
  const marks: DecoyMark[] = [];
  if (!s.heroes) return marks;
  for (const hero of Object.values(s.heroes)) {
    if (hero.owner !== me || !hero.alive || !hero.activeDecoys?.length) continue;
    for (const d of hero.activeDecoys) {
      if (!(d.until > clock && d.signature > 0)) continue;
      const point = s.planets[d.at]?.position;
      if (!point) continue;
      const cast = casts.get(hero.id);
      let age: number | undefined;
      if (
        cast?.start !== undefined &&
        cast.owner === me &&
        cast.at === d.at &&
        cast.until === d.until
      ) {
        if (!motion || now - cast.start >= 2200) cast.start = undefined;
        else age = Math.max(0, now - cast.start) / 1000;
      }
      marks.push({
        point,
        remaining: d.until - clock,
        age,
        phase: motion ? now / 1000 + point.x * 0.013 + point.y * 0.021 : 0,
      });
    }
  }
  return marks;
}
