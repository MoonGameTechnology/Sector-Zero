import type { HandlerContext, ModuleSetupApi } from '../../kernel/module';
import type { Spy } from '../../state/gameState';
import { noteScouted } from '../../state/spyKnowledge';
import { recruited, rosterOf, staffFirstBureau, stepSpy, type SpyStep } from '../../util/spyLife';

/** Travel, the first bureau agent, and replacements for lost agents. */
export function registerSpyTravel(
  api: ModuleSetupApi,
  arrive: (h: HandlerContext, owner: string, spy: Spy) => void,
): void {
  api.on('espionage.timer.waypoint', (event, h) => {
    const step = event.payload as SpyStep & { world: string };
    const spy = stepSpy(h.state, step);
    if (
      (spy?.state === 'travel' || spy?.state === 'return') &&
      spy.way?.some((p) => p.at === step.world && p.t === h.ctx.now)
    ) {
      noteScouted(h.state, step.spy, step.world, h.ctx.now);
    }
  });

  api.on('espionage.arrive', (event, h) => {
    const step = event.payload as SpyStep;
    const spy = stepSpy(h.state, step);
    if (!spy || (spy.state !== 'travel' && spy.state !== 'return')) return;
    arrive(h, step.spy, spy);
  });

  api.on('building.constructed', (event, h) => {
    const { building, owner, planetId } = event.payload as { building: string; owner: string; planetId: string };
    if (building !== 'counterintel' || h.state.match.startingSpies !== 0) return;
    const player = h.state.players[owner];
    if (player?.status !== 'active' || player.npc || h.state.planets[planetId]?.owner !== owner) return;
    rosterOf(h, owner);
    const spy = staffFirstBureau(h.state, owner, planetId);
    if (spy) h.emit('espionage.recruited', { owner, spyId: spy.id });
  });

  api.on('espionage.recruited', (event, h) => {
    const step = event.payload as SpyStep;
    const spy = stepSpy(h.state, step);
    if (spy?.state !== 'recruit') return;
    recruited(h, step.spy, spy);
    h.emit('espionage.recruited', { owner: step.spy, spyId: spy.id });
  });
}
