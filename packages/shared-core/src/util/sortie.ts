import type { GameState } from '../state/gameState';

export type Sortie = NonNullable<GameState['sortie']>;
export const SORTIE_WAVE = { rescue: 6, survey: 4, intercept: 8 } as const;
export const SORTIE_STOCK = { metal: 20, microelectronics: 3 } as const;

// Local stores, never premium supplies, inventory items or end-of-match bonuses.
function deliver(state: GameState, job: Sortie): void {
  const pilot = state.players.p1;
  if (!pilot || job.status === 'paid' || job.status === 'failed') return;
  job.status = 'paid';
  for (const [resource, count] of Object.entries(SORTIE_STOCK)) {
    pilot.resources[resource] = (pilot.resources[resource] ?? 0) + count;
  }
}

/** Only a final stop can pick up survivors. A fly-by does not count. */
export function sortieArrival(state: GameState, fleet: string, at: string): void {
  const job = state.sortie;
  if (job?.kind !== 'rescue' || state.fleets[fleet]?.owner !== 'p1') return;
  if (job.status === 'open' && job.target === at) {
    job.status = 'returning';
    job.carrier = fleet;
  } else if (
    job.status === 'returning' &&
    job.carrier === fleet &&
    state.planets[at]?.owner === 'p1' &&
    state.planets[at]!.buildings.some((b) => b.type === 'shipyard' && b.hp > 0)
  ) {
    deliver(state, job);
  }
}

/** Called only on an orbital victory over the Swarm above a friendly world. */
export function sortieCombat(state: GameState): void {
  const job = state.sortie;
  if (job?.kind === 'intercept' && job.status === 'open') deliver(state, job);
}

/** Judge at the wave event, including skipped broods. No wall clock or frame polling. */
export function sortieWave(state: GameState, wave: number): void {
  const job = state.sortie;
  if (!job || job.status === 'paid' || job.status === 'failed' || wave < SORTIE_WAVE[job.kind])
    return;
  if (
    job.kind === 'survey' &&
    wave === SORTIE_WAVE.survey &&
    job.target &&
    Object.values(state.fleets).some(
      (f) => f.owner === 'p1' && f.location === job.target && f.units.some((u) => u.count > 0),
    )
  ) {
    deliver(state, job);
  } else job.status = 'failed';
}
