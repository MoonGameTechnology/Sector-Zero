import { pairKey, type DomainEvent, type GameState } from '../../packages/shared-core/src/index';
import { corridorLines, type CorridorLine } from './corridorView';

export interface CorridorFrame extends CorridorLine {
  /** Visual seconds since opening and (only while collapsing) since closure. */
  age: number;
  closing?: number;
}

interface Cue {
  owner: string;
  line: CorridorLine;
  at: number;
  closing: boolean;
}

const cues = new Map<string, Cue>();

export function clearCorridors(): void {
  cues.clear();
}

/** Only an owner's live events can start a transition. A snapshot restores a steady beam. */
export function noteCorridor(s: GameState, me: string, event: DomainEvent, now: number, motion: boolean): void {
  const p = event.payload as { owner?: string; from?: string; to?: string; laneId?: string };
  if (!motion || p?.owner !== me || !p.from || !p.to || !p.laneId) return;
  const { from, to, laneId } = p;
  const key = pairKey(from, to);
  const closing = event.type === 'hero.path.expired';
  const live = (s.tempLanes ?? []).filter(l => l.owner === me && pairKey(l.from, l.to) === key);
  // A second cast on the same pair does not close or re-open the shared drawing.
  if (closing ? live.length > 0 : live.length !== 1 || live[0]!.id !== laneId) return;
  const prev = cues.get(key);
  if (prev?.line.laneId === laneId && prev.closing === closing) return;
  const passage = !s.planets[from]?.links?.includes(to);
  const line = { from, to, laneId, passage, mine: true, tier: 1, blink: true, msLeft: null };
  cues.set(key, { owner: me, line, at: now, closing });
  if (cues.size > 32) cues.delete(cues.keys().next().value!);
}

export function corridorFrames(
  s: GameState, me: string, known: (id: string) => boolean, gameTime: number, now: number, motion: boolean,
): CorridorFrame[] {
  if (!motion) clearCorridors();
  if (!s.tempLanes?.length && !cues.size) return [];
  const frames = new Map<string, CorridorFrame>();
  for (const line of corridorLines(s, me, gameTime, known)) {
    const key = pairKey(line.from, line.to);
    const existing = frames.get(key);
    if (existing && (existing.mine || !line.mine)) continue;
    frames.set(key, { ...line, age: motion ? now / 1000 + 2 : 2 });
  }
  for (const [key, cue] of cues) {
    const dt = (now - cue.at) / 1000;
    const live = frames.get(key);
    if (cue.owner !== me || dt < 0 || (cue.closing && (live || dt >= 0.82))) {
      cues.delete(key);
    } else if (cue.closing) {
      frames.set(key, { ...cue.line, age: 2 + dt, closing: dt });
    } else if (live?.mine && live.laneId === cue.line.laneId) {
      live.age = dt;
    } else {
      cues.delete(key);
    }
  }
  return [...frames.values()];
}
