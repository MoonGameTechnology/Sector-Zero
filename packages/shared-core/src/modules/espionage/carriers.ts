import type { HandlerContext, ModuleSetupApi } from '../../kernel/module';
import { coalitionOf } from '../../state/coalition';
import type { Spy } from '../../state/gameState';
import { goHome, loseSpy, stepSpy, type SpyStep } from '../../util/spyLife';

/** A parked spy waits safely for the owner's next order. */
export function waitThere(spy: Spy): void {
  spy.state = 'wait';
  delete spy.from;
  delete spy.departedAt;
  delete spy.arrivesAt;
  delete spy.op;
  delete spy.posted;
  delete spy.postedAt;
}

/** A fleet that joined the observer's coalition can no longer be an espionage target. */
export function endFriendlyWatch(h: HandlerContext, owner: string, spy: Spy): boolean {
  if (spy.op !== 'recon' || !spy.fleetId) return false;
  const target = h.state.fleets[spy.fleetId]?.owner;
  if (!target || !coalitionOf(h.state, owner)?.members.includes(target)) return false;
  waitThere(spy);
  h.emit('espionage.aborted', { owner, spyId: spy.id, planetId: spy.location, kind: 'recon' });
  return true;
}

function aboard(h: HandlerContext, visit: (owner: string, spy: Spy) => void): void {
  for (const owner of Object.keys(h.state.spies ?? {}).sort()) {
    for (const spy of [...h.state.spies![owner]!]) {
      if (spy.fleetId && (spy.state === 'wait' || spy.state === 'work')) visit(owner, spy);
    }
  }
}

type Arrive = (h: HandlerContext, owner: string, spy: Spy) => void;

/** Start a fleet report once the owner explicitly orders observation. */
export function observeCarrier(h: HandlerContext, owner: string, spy: Spy, durationMs: number): void {
  spy.state = 'work';
  spy.op = 'recon';
  spy.departedAt = h.ctx.now;
  spy.arrivesAt = h.ctx.now + durationMs;
  h.schedule(spy.arrivesAt, 'espionage.timer.fleetReport', {
    owner,
    spy: owner,
    spyId: spy.id,
    mission: spy.mission,
  });
  h.emit('espionage.started', {
    owner,
    spyId: spy.id,
    planetId: spy.location,
    kind: 'recon',
    until: spy.arrivesAt,
  });
}

/** At sea a recall closes observation immediately and the agent leaves at the next port. */
export function recallFromCarrier(h: HandlerContext, owner: string, spy: Spy): boolean {
  const port = h.state.fleets[spy.fleetId!]?.location;
  if (port) {
    spy.location = port;
    return false;
  }
  spy.disembark = true;
  spy.state = 'work';
  delete spy.op;
  delete spy.posted;
  delete spy.arrivesAt;
  h.emit('espionage.cancelled', { owner, spyId: spy.id, planetId: spy.location });
  return true;
}

export function registerSpyCarriers(api: ModuleSetupApi, arrive: Arrive): void {
  function dock(h: HandlerContext, owner: string, spy: Spy, at: string): void {
    spy.location = at;
    if (spy.disembark) goHome(h, owner, spy, arrive);
  }
  api.on('espionage.timer.fleetReport', (e, h) => {
    const step = e.payload as SpyStep;
    const spy = stepSpy(h.state, step);
    if (spy?.state !== 'work' || !spy.fleetId || spy.op !== 'recon' || !h.state.fleets[spy.fleetId])
      return;
    if (endFriendlyWatch(h, step.spy, spy)) return;
    spy.posted = true;
    spy.postedAt = h.ctx.now;
    delete spy.arrivesAt;
  });
  for (const event of ['fleet.arrived', 'fleet.transit']) {
    api.on(event, (e, h) => {
      const p = e.payload as { fleetId: string; at: string };
      aboard(h, (owner, spy) => {
        if (spy.fleetId === p.fleetId) dock(h, owner, spy, p.at);
      });
    });
  }
  api.on('fleet.merged', (e, h) => {
    const p = e.payload as { from: string; into: string };
    aboard(h, (_, spy) => {
      if (spy.fleetId === p.from) spy.fleetId = p.into;
    });
  });
  api.on('fleet.destroyed', (e, h) => {
    const { fleetId } = e.payload as { fleetId: string };
    aboard(h, (owner, spy) => {
      if (spy.fleetId === fleetId) loseSpy(h, owner, spy);
    });
  });
  api.on('coalition.joined', (_, h) => {
    aboard(h, (owner, spy) => endFriendlyWatch(h, owner, spy));
  });
  api.on('time.advanced', (_, h) => {
    aboard(h, (owner, spy) => {
      const fleet = h.state.fleets[spy.fleetId!];
      if (!fleet) loseSpy(h, owner, spy);
      else {
        endFriendlyWatch(h, owner, spy);
        if (fleet.location) dock(h, owner, spy, fleet.location);
      }
    });
  });
}
