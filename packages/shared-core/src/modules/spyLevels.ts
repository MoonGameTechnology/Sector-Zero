import { hoursToMs } from '../action/types';
import type { GameModule, HandlerContext } from '../kernel/module';
import type { PlayerId, Spy, SpyLine } from '../state/gameState';
import {
  roundXp,
  SPY_GUARD_RANK_BONUS,
  SPY_RANK_STEP,
  SPY_RECON_XP_HOURS,
  SPY_XP,
  spyLineOf,
  spyLineXp,
  spyOpRank,
  spyRank,
  spyRankFee,
  spyRankTime,
  splitGuardXp,
} from '../state/spyLevel';
import { findSpy, stepSpy, type SpyStep } from '../util/spyLife';

/**
 * Spy experience by line and ranks (SPM-2; owner's resolution 2026-11-20, SPM-0). It
 * listens to what the espionage module announces and keeps `Spy.lines`; the rank of the
 * deed's line (`state/spyLevel.ts`) bends the espionage pipelines. Without this module
 * every spy works as a recruit.
 *
 * Experience goes to the line of the deed:
 *   - a successful theft, research theft, sabotage, queue delay or economic disruption —
 *     `SPY_XP.deed`; a failed one the spy walked away from alive — `SPY_XP.failed`; a spy
 *     killed on the deed takes nothing home;
 *   - a recon spy on post — `SPY_XP.reconStep` for every full `SPY_RECON_XP_HOURS` it
 *     survives there; an unfinished span earns nothing, an earned step is kept;
 *   - Контрразведка: a hostile spy caught on a world where guards stood — catch / kill /
 *     turn (`SPY_XP`), split between every guard there, allies' included (`splitGuardXp`:
 *     the one most experienced in Контрразведка takes the most). A catch by the bureau
 *     alone, with no guard on the world, gives nobody experience. A guard's own sweep that
 *     catches a hostile guard gives that one guard the catch or the kill.
 *
 * Each rank of the deed's line (`SPY_RANK_STEP`): success chance, lower odds of detection,
 * a shorter deed (`espionage.hours`) and a dearer one (`espionage.cost`). The best rank of
 * Контрразведка among the guards on the world raises the odds a hostile spy is detected
 * there (`SPY_GUARD_RANK_BONUS`).
 */

interface SpyArgs {
  playerId?: string;
  spyId?: number;
  kind?: string;
}

/** The spy a pipeline call names, if any. */
function spyOf(h: HandlerContext, args: unknown): Spy | undefined {
  const { playerId, spyId } = (args ?? {}) as SpyArgs;
  if (typeof playerId !== 'string' || typeof spyId !== 'number') return undefined;
  return findSpy(h.state, playerId, spyId);
}
/** The rank the named spy brings to the deed the call names; 0 when it names none. */
function rankOf(h: HandlerContext, args: unknown): number {
  const spy = spyOf(h, args);
  const kind = (args as SpyArgs | undefined)?.kind;
  return spy && typeof kind === 'string' ? spyOpRank(spy, kind) : 0;
}

function guardBonus(h: HandlerContext, args: unknown): number {
  const guards = (args as { guards?: { owner: string; spyId: number }[] } | undefined)?.guards ?? [];
  let guard = 0;
  for (const g of guards) {
    const mine = findSpy(h.state, g.owner, g.spyId);
    if (mine) guard = Math.max(guard, spyRank(spyLineXp(mine).counter));
  }
  return SPY_GUARD_RANK_BONUS * guard;
}

function award(h: HandlerContext, owner: PlayerId, spyId: number, line: SpyLine, points: number): void {
  const spy = findSpy(h.state, owner, spyId);
  if (!spy || points <= 0) return;
  const lines = spyLineXp(spy);
  const before = spyRank(lines[line]);
  lines[line] = roundXp(lines[line] + points);
  spy.lines = Object.fromEntries(Object.entries(lines).filter(([, n]) => n > 0));
  delete spy.xp;
  const rank = spyRank(lines[line]);
  h.emit('espionage.xp', { owner, spyId, line, xp: lines[line], gained: points, rank });
  if (rank > before) h.emit('espionage.rankUp', { owner, spyId, line, rank });
}

const DEEDS: ReadonlySet<string> = new Set(['theft', 'research', 'sabotage', 'delay', 'disrupt']);

export const spyLevelsModule: GameModule = {
  id: 'spy-levels',
  version: '2.2.0',
  setup(api) {
    api.hook<number>(
      'espionage.chance',
      (v, args, h) => v + SPY_RANK_STEP.chance * rankOf(h, args),
    );
    api.hook<number>('espionage.detect', (v, args, h) => {
      return v - SPY_RANK_STEP.detect * rankOf(h, args) + guardBonus(h, args);
    });
    api.hook<number>('espionage.kill', (v, args, h) => v + guardBonus(h, args));
    api.hook<number>('espionage.hours', (v, args, h) => v * spyRankTime(rankOf(h, args)));
    api.hook<Record<string, number>>('espionage.cost', (fee, args, h) =>
      spyRankFee(fee, rankOf(h, args)),
    );

    api.on('espionage.succeeded', (event, h) => {
      const p = event.payload as { owner: string; spyId?: number; kind: string; agentLost?: true };
      // A spy lost on the deed is already replaced: the recruit earned nothing.
      if (typeof p.spyId === 'number' && !p.agentLost && DEEDS.has(p.kind))
        award(h, p.owner, p.spyId, spyLineOf(p.kind)!, SPY_XP.deed);
    });

    api.on('espionage.failed', (event, h) => {
      const p = event.payload as { owner: string; spyId?: number; kind: string; agentLost?: true };
      const line = spyLineOf(p.kind);
      if (typeof p.spyId === 'number' && !p.agentLost && line)
        award(h, p.owner, p.spyId, line, SPY_XP.failed);
    });

    // Recon: a surviving spy took up its post — the first full day starts now.
    api.on('intel.stolen', (event, h) => {
      const p = event.payload as { owner: string; spyId?: number; layer?: number };
      if (typeof p.spyId !== 'number' || p.layer === undefined) return;
      const spy = findSpy(h.state, p.owner, p.spyId);
      if (!spy?.posted || spy.mission === undefined) return;
      const step: SpyStep = { spy: p.owner, spyId: p.spyId, mission: spy.mission };
      h.schedule(h.ctx.now + hoursToMs(h.ctx, SPY_RECON_XP_HOURS), 'spyLevels.reconDay', step);
    });

    // A fleet watch starts at its first report. Recall or loss invalidates the day below.
    api.on('espionage.started', (event, h) => {
      const p = event.payload as { owner: string; spyId: number; kind: string; until: number };
      if (p.kind !== 'recon') return;
      const spy = findSpy(h.state, p.owner, p.spyId);
      if (!spy?.fleetId || spy.mission === undefined) return;
      const step: SpyStep = { spy: p.owner, spyId: p.spyId, mission: spy.mission };
      h.schedule(p.until + hoursToMs(h.ctx, SPY_RECON_XP_HOURS), 'spyLevels.reconDay', step);
    });

    api.on('spyLevels.reconDay', (event, h) => {
      const step = event.payload as SpyStep;
      const spy = stepSpy(h.state, step);
      if (!spy?.posted || spy.op !== 'recon') return; // recalled or caught before the day was out
      award(h, step.spy, step.spyId, 'recon', SPY_XP.reconStep);
      h.schedule(h.ctx.now + hoursToMs(h.ctx, SPY_RECON_XP_HOURS), 'spyLevels.reconDay', step);
    });

    // Контрразведка: the guards on the world share the catch.
    api.on('espionage.detected', (event, h) => {
      const p = event.payload as {
        guards?: { owner: string; spyId: number }[];
        killed?: true;
        turned?: true;
      };
      const guards = (p.guards ?? []).filter((g) => findSpy(h.state, g.owner, g.spyId));
      if (guards.length === 0) return;
      const total = p.turned ? SPY_XP.turn : p.killed ? SPY_XP.kill : SPY_XP.catch;
      const split = splitGuardXp(
        total,
        guards.map((g) => spyLineXp(findSpy(h.state, g.owner, g.spyId)!).counter),
      );
      guards.forEach((g, i) => award(h, g.owner, g.spyId, 'counter', split[i]!));
    });

    api.on('espionage.counter.caught', (event, h) => {
      const p = event.payload as { owner: string; guardSpyId?: number; killed?: true };
      if (typeof p.guardSpyId === 'number')
        award(h, p.owner, p.guardSpyId, 'counter', p.killed ? SPY_XP.kill : SPY_XP.catch);
    });
  },
};
