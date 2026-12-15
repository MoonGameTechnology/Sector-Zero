/**
 * Портрет героя в кольце-таймере (HPR-1.8.3): одно и то же кольцо в окне «Герои» и на кнопке
 * входа с карты. Что значит кольцо, решает `decisions/heroRing.ts`; здесь только разметка и
 * срок возвращения этого героя (с капсулой — короче).
 */
import { commanderFace } from './commanderPortrait';
import { heroRing, type HeroRing } from '../../decisions/heroRing';
import { heroRespawnHours, hoursToMs, type GameState } from '../../packages/shared-core/src/index';
import { heroPortraitHtml } from '../../packages/client/src/heroPortraits';
import { ctx } from './protoKernel';
import { data } from './gameData';

type HeroInst = NonNullable<GameState['heroes']>[string];

/** Состояние кольца героя сейчас: на карте, в пути на карту, в доке, в ожидании возвращения. */
export function heroRingOf(state: GameState, hero: HeroInst): HeroRing {
  const c = ctx(state.time, state);
  const fleet = hero.alive !== false && hero.fleetId !== undefined ? state.fleets[hero.fleetId] : undefined;
  const refit = fleet?.refit;
  const grade = hero.grade !== undefined ? data.heroGrades[hero.grade] : undefined;
  const refitWindow = refit
    ? { startedAt: refit.doneAt - hoursToMs(c, grade?.refit.hours ?? 0), doneAt: refit.doneAt }
    : undefined;
  return heroRing(hero, state.time, !!fleet, hoursToMs(c, heroRespawnHours(hero, data)), refitWindow);
}

/** Портрет в кольце. Дуга — `pathLength` 100, чтобы доля писалась прямо в процентах. Идущий
 *  отсчёт несёт в разметке срок, а не долю (`pn-ring`, `liveTimers.ts` правило 1): иначе окно
 *  пересобиралось бы каждую секунду и кнопки под пальцем мигали. */
export function ringedPortraitHtml(archetype: string | undefined, ring: HeroRing): string {
  const circle = `class="hw-arc" cx="20" cy="20" r="18.5" pathLength="100"`;
  const arc = ring.at !== undefined && ring.since !== undefined
    ? `<circle ${circle.replace('hw-arc', 'hw-arc pn-ring')} data-since="${ring.since}" data-at="${ring.at}" stroke-dasharray="0 100"/>`
    : ring.frac > 0
      ? `<circle ${circle} stroke-dasharray="${Math.round(ring.frac * 1000) / 10} 100"/>`
      : '';
  return (
    `<span class="hw-ring t-${ring.tone}">${heroPortraitHtml(archetype, commanderFace(archetype))}` +
    `<svg viewBox="0 0 40 40" aria-hidden="true"><circle class="hw-track" cx="20" cy="20" r="18.5"/>${arc}</svg></span>`
  );
}
