import type { GameState, Hero, PlanetId, PlayerId, TempLane } from '../../state/gameState';
import type { EventHandler, HandlerContext, ModuleSetupApi } from '../../kernel/module';
import { hoursToMs } from '../../action/types';

/** Adds an undirected `links` edge a→b; returns true if it was newly added. */
function addLink(state: GameState, a: PlanetId, b: PlanetId): boolean {
  const pa = state.planets[a];
  if (!pa) return false;
  const links = pa.links ?? (pa.links = []);
  if (links.includes(b)) return false;
  links.push(b);
  links.sort(); // keep JSON-stable
  return true;
}

function removeLink(state: GameState, a: PlanetId, b: PlanetId): void {
  const pa = state.planets[a];
  if (pa?.links) pa.links = pa.links.filter((x) => x !== b);
}

/** The temp-lane effect body (shared by `hero.path.create` and `hero.ability`):
 *  link both ways, record the lane, schedule expiry, emit. Rejects on a
 *  same-location or unknown-node target; range/cooldown gates belong to callers. */
export function castTempLane(
  h: HandlerContext,
  playerId: PlayerId,
  hero: Hero,
  to: PlanetId,
  opts: { durationHours: number; speedBonus: number; tier?: number },
): void {
  const from = hero.fleetId ? h.state.fleets[hero.fleetId]?.location : hero.location;
  if (!from) return h.reject('E_FLEET_BUSY');
  if (to === from) return h.reject('E_SAME_LOCATION');
  if (!h.state.planets[from] || !h.state.planets[to]) return h.reject('E_NO_PLANET');
  const addedLink = addLink(h.state, from, to);
  addLink(h.state, to, from);
  h.state.topology = (h.state.topology ?? 0) + 1; // invalidate the route cache
  const seq = (h.state.heroSeq ?? 0) + 1;
  h.state.heroSeq = seq;
  const expiresAt = h.ctx.now + hoursToMs(h.ctx, opts.durationHours);
  const lane: TempLane = {
    id: `lane:${seq}`,
    owner: playerId,
    from,
    to,
    speedBonus: opts.speedBonus,
    expiresAt,
    addedLink,
    // HERO-CORRIDOR. Ступень — из ДАННЫХ способности (`params.tier`), а не из
    // константы движка: «кому можно ходить» это правило контента, и менять его
    // должен каталог, а не правка ядра. Дефолт 1 — самый закрытый (fail-secure).
    tier: opts.tier ?? 1,
    heroId: hero.id,
  };
  (h.state.tempLanes ??= []).push(lane);
  h.schedule(expiresAt, 'hero.path.expire', { laneId: lane.id });
  h.emit('hero.path.created', { owner: playerId, from, to, laneId: lane.id });
}

/**
 * Закрыть коридор: снять лейн, убрать добавленное им ребро и объявить закрытие.
 *
 * ОДНА реализация на оба пути закрытия — по сроку (`hero.path.expire`) и по прибытию
 * армии с героем (одноразовый коридор, ступень 1). Две копии этого кода разошлись бы
 * на первой правке: ребро снимается только если его добавил ИМЕННО этот лейн и никакой
 * другой живой лейн ту же пару не держит. Держит — ребро переходит к нему и уйдёт с ним.
 */
function closeTempLane(h: HandlerContext, laneId: string): void {
  const lanes = h.state.tempLanes;
  if (!lanes) return;
  const idx = lanes.findIndex((l) => l.id === laneId);
  if (idx < 0) return;
  const lane = lanes[idx]!;
  lanes.splice(idx, 1);
  const heir = lanes.find(
    (l) => (l.from === lane.from && l.to === lane.to) || (l.from === lane.to && l.to === lane.from),
  );
  if (lane.addedLink && heir)
    heir.addedLink = true; // иначе ребро пережило бы все коридоры
  else if (lane.addedLink) {
    removeLink(h.state, lane.from, lane.to);
    removeLink(h.state, lane.to, lane.from);
  }
  h.state.topology = (h.state.topology ?? 0) + 1;
  // `owner` — ключ МАРШРУТИЗАЦИИ, не украшение: фог-фильтр комнаты сначала сверяет
  // `payload.owner === playerId` и лишь потом смотрит список аудитории, поэтому без
  // него событие не доходило вообще ни до кого — даже до того, чей коридор закрылся
  // (AUD-2). `from`/`to` не помогают: это id узлов, а не игроков.
  h.emit('hero.path.expired', { owner: lane.owner, laneId, from: lane.from, to: lane.to });
}

/** Only a completed traversal consumes a private lane. A teleport has no road origin. */
export function registerCorridors(api: ModuleSetupApi) {
  const consume: EventHandler = (event, h) => {
    const { fleetId, at, from } = event.payload as { fleetId?: string; at?: string; from?: string };
    if (!fleetId || !from || !at || !h.state.tempLanes) return;
    for (const lane of [...h.state.tempLanes]) {
      if (
        (lane.tier ?? 1) !== 1 ||
        !lane.heroId ||
        h.state.heroes?.[lane.heroId]?.fleetId !== fleetId
      )
        continue;
      if ((lane.from === from && lane.to === at) || (lane.from === at && lane.to === from))
        closeTempLane(h, lane.id);
    }
  };
  api.on('fleet.arrived', consume);
  api.on('fleet.transit', consume);
  api.on('hero.path.expire', (event, h) => {
    const { laneId } = event.payload as { laneId?: string };
    if (typeof laneId === 'string') closeTempLane(h, laneId);
  });
}
