/**
 * РАКЕТЫ ИЗ АНГАРА (missiles-roadmap, решения владельца 2026-11-09).
 *
 * Ракета строится в «Производстве» как челнок и стоит в порту или трюме носителя эскадрой
 * (`planet.hangar` / `fleet.hangar`): перегрузка, деление и слияние у неё те же, что у
 * эскадр. Удар, патруль и перелёт — не для неё: она ПУСКАЕТСЯ, по одной или залпом.
 *
 * `missile.launch { planetId | fleetId, squadronId, targetFleetId | targetPlanetId, count? }`
 *
 * Пущенная ракета — отряд во `fleets` с прямым полётом, как ракета мины: её видно по
 * обычному туману, сбивают зональное ПВО и челноки, шаги и попадание обрабатывает модуль
 * `rocketMines` (`util/missileFlight.ts`). Ракета САМОНАВОДЯЩАЯСЯ: идёт за целью и не
 * промахивается, пока цель-флот не ушла дальше дальности ракеты от точки пуска. По миру
 * промаха нет, и взрыв задевает его здания.
 */
import type { GameModule, HandlerContext } from '../kernel/module';
import type { Fleet, Planet, RoadPoint, Squadron } from '../state/gameState';
import { fleetPositionAt } from '../state/fleetPosition';
import { distance } from '../state/route';
import { closedSky, crossesClosedSky } from '../state/closedSky';
import { isForkSite } from '../state/forkSite';
import { isVisibleTo } from '../state/visibility';
import { isOrdnanceFleet, MISSILE_SALVO } from '../state/ordnance';
import {
  isMissileStack,
  portDisabled,
  shuttleBayAt,
  squadronReach,
  squadronSize,
} from '../state/shuttle';
import { requireOwnedUnengagedFleet } from '../util/fleet';
import { engageMissileTarget, spawnMissile } from '../util/missileFlight';

interface LaunchBase {
  id: string;
  kind: 'planet' | 'fleet';
  position: RoadPoint;
  hangar: Squadron[];
  setHangar: (next: Squadron[]) => void;
}

/** База пуска: свой мир с целым портом или свой носитель вне боя. */
function launchBase(h: HandlerContext, playerId: string, p: Record<string, unknown>): LaunchBase {
  const fromPlanet = typeof p.planetId === 'string';
  if (fromPlanet === (typeof p.fleetId === 'string')) return h.reject('E_BAD_PAYLOAD');
  if (fromPlanet) {
    const planet: Planet | undefined = h.state.planets[p.planetId as string];
    if (!planet) return h.reject('E_NO_PLANET');
    if (planet.owner !== playerId) return h.reject('E_FORBIDDEN');
    if (shuttleBayAt(planet, h.ctx.data) <= 0) return h.reject('E_NO_PORT');
    if (portDisabled(planet, h.ctx.data)) return h.reject('E_PORT_DAMAGED');
    return {
      id: planet.id,
      kind: 'planet',
      position: planet.position,
      hangar: planet.hangar ?? [],
      setHangar: (next) => {
        planet.hangar = next;
      },
    };
  }
  const fleet: Fleet = requireOwnedUnengagedFleet(h, p.fleetId as string, playerId);
  const position = fleetPositionAt(h.state, fleet, h.ctx.now);
  if (!position) return h.reject('E_NO_PORT');
  return {
    id: fleet.id,
    kind: 'fleet',
    position,
    hangar: fleet.hangar ?? [],
    setHangar: (next) => {
      fleet.hangar = next;
    },
  };
}

/** Цель пуска: видимый флот или координаты мира. Чужой флот за туманом — тот же
 *  отказ, что отсутствующий: иначе перебор id выдавал бы флоты за туманом (A06). */
function launchTarget(
  h: HandlerContext,
  playerId: string,
  p: Record<string, unknown>,
): { fleetId: string; at: RoadPoint; owner: string } |
   { planetId: string; at: RoadPoint; owner: string | null; blind: boolean } {
  const wantFleet = typeof p.targetFleetId === 'string';
  if (wantFleet === (typeof p.targetPlanetId === 'string')) return h.reject('E_BAD_PAYLOAD');
  if (wantFleet) {
    const fleet = h.state.fleets[p.targetFleetId as string];
    if (!fleet || !isVisibleTo(h.state, playerId, { fleetId: fleet.id }, h.ctx.data))
      return h.reject('E_NO_TARGET');
    // Ракета — для кораблей: мину снимают челноки, ракету — ПВО и челноки.
    if (isOrdnanceFleet(fleet, h.ctx.data)) return h.reject('E_INVALID_TARGET');
    const at = fleetPositionAt(h.state, fleet, h.ctx.now);
    if (!at) return h.reject('E_NO_TARGET_POSITION');
    return { fleetId: fleet.id, at, owner: fleet.owner };
  }
  const planet = h.state.planets[p.targetPlanetId as string];
  if (!planet) return h.reject('E_NO_PLANET');
  const identified = isVisibleTo(h.state, playerId, { planetId: planet.id }, h.ctx.data) ||
    (h.state.intel?.[playerId] ?? []).some(g => g.target === planet.id && g.until > h.ctx.now);
  // Ordinary province centres are public coordinates. A hidden fork emplacement isn't.
  if (!identified && isForkSite(planet)) return h.reject('E_NO_PLANET');
  return { planetId: planet.id, at: planet.position, owner: identified ? planet.owner : null, blind: !identified };
}

/** Снять `count` ракет с эскадры, с хвоста стеков. Опустевшая эскадра исчезает. */
function takeMissiles(base: LaunchBase, squad: Squadron, count: number): Array<{ unit: string }> {
  const out: Array<{ unit: string }> = [];
  const units = squad.units.map((st) => ({ ...st }));
  for (let i = units.length - 1; i >= 0 && out.length < count; i--) {
    const st = units[i]!;
    while (st.count > 0 && out.length < count) {
      st.count -= 1;
      out.push({ unit: st.unit });
    }
  }
  const left = units.filter((st) => st.count > 0);
  base.setHangar(
    left.length > 0
      ? base.hangar.map((q) => (q.id === squad.id ? { ...q, units: left } : q))
      : base.hangar.filter((q) => q.id !== squad.id),
  );
  return out;
}

export const missilesModule: GameModule = {
  id: 'missiles',
  // 1.1.0: пуск над закрытым небом (звезда, чёрная дыра, их кольцо) отбит `E_SKY_CLOSED`.
  // 1.1.1: площадка крепости не клетка неба — не отъедает кольцо рядом (`closedSky.ts`).
  version: '1.3.0',
  setup(api) {
    api.onAction('missile.launch', (action, h) => {
      const p = (action.payload ?? {}) as Record<string, unknown>;
      const base = launchBase(h, action.playerId, p);
      const squad = base.hangar.find((q) => q.id === p.squadronId);
      if (!squad) return h.reject('E_NO_SQUADRON');
      if (squad.units.some((st) => st.count > 0 && !isMissileStack(st, h.ctx.data)))
        return h.reject('E_NOT_MISSILE');
      const count = p.count === undefined ? 1 : p.count;
      if (
        typeof count !== 'number' ||
        !Number.isInteger(count) ||
        count < 1 ||
        count > MISSILE_SALVO
      )
        return h.reject('E_BAD_PAYLOAD');
      if (squadronSize(squad) < count) return h.reject('E_NOT_ENOUGH');
      const target = launchTarget(h, action.playerId, p);
      const range = squadronReach(squad, h.ctx.data);
      if (range <= 0) return h.reject('E_NO_RANGE');
      if (distance(base.position, target.at) > range) return h.reject('E_OUT_OF_RANGE');
      // Ракета, как и вылет, не идёт над звездой и её кольцом (`state/closedSky.ts`).
      if (crossesClosedSky(closedSky(h.state, h.ctx.data), base.position, target.at))
        return h.reject('E_SKY_CLOSED');

      if (target.owner && !engageMissileTarget(h, action.playerId, target.owner, 'missile.launch'))
        return h.reject('E_NOT_HOSTILE');

      // Freeze researched speed at launch, including every subsequent guidance step.
      const speedFactor = (h.state.players[action.playerId]?.technologies?.completed ?? []).reduce(
        (factor, id) => factor + (h.ctx.data.technologies[id]?.effects.missileSpeedBonus ?? 0), 1,
      );
      for (const { unit } of takeMissiles(base, squad, count)) {
        const def = h.ctx.data.units[unit];
        const speed = (def?.stats.speed ?? 0) * speedFactor;
        if (!def?.warhead || !(speed > 0) || !((def.stats.hp ?? 0) > 0))
          return h.reject('E_NOT_MISSILE'); // fail-secure: ракета без боевой части или хода
        const missile = spawnMissile(h, {
          owner: action.playerId,
          from: base.position,
          to: target.at,
          stack: { unit, count: 1 },
          speed,
          minFlightHours: 0,
          blindLaunch: 'blind' in target && target.blind,
          warhead: def.warhead.damage,
          guidance: {
            ...('fleetId' in target ? { fleetId: target.fleetId } : { planetId: target.planetId }),
            range: def.stats.strikeRange ?? 0,
          },
        });
        h.emit('missile.launched', {
          owner: action.playerId,
          missileId: missile.id,
          baseId: base.id,
          baseKind: base.kind,
          ...(missile.flight?.blindLaunch ? { blind: true } : {}),
        });
      }
    });
  },
};
