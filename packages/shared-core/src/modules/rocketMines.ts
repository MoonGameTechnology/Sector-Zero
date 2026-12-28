import { fittedCycleMs } from '../util/moduleCycles';
import type { GameModule, HandlerContext } from '../kernel/module';
import type { GameData, RocketMineDef } from '../data/schemas';
import type { Fleet, RoadPoint } from '../state/gameState';
import { hoursToMs } from '../action/types';
import {
  emptyOrdnance,
  inRadius,
  isMissileFleet,
  isOrdnanceFleet,
  isRocketMineFleet,
  missileModule,
  missileWarhead,
  MISSILE_TRAIT,
  MISSILE_UNIT,
  rocketMinelayer,
  rocketMineModule,
  ROCKET_MINE_TRAIT,
  ROCKET_MINE_UNIT,
  type RocketMineControl,
  type RocketMineMode,
} from '../state/ordnance';
import { MINE_TRAIT } from '../state/minefields';
import { defHasTrait } from '../data/traits';
import { flightPointAt, fleetNodeAt, fleetPositionAt } from '../state/fleetPosition';
import type { MissileFlew } from './shuttle';
import { isCorridorEdge } from '../state/corridor';
import { laneRoad, polylineLength } from '../state/roads';
import { distance } from '../state/route';
import { getStance, stanceToRelation } from '../state/diplomacy';
import { isVisibleTo, sightCircles, type SightCircle } from '../state/visibility';
import { detectSignals, fleetSignalStrength, type SignalEmitter } from '../state/radarSignals';
import { requireOwnedUnengagedFleet } from '../util/fleet';
import {
  engageMissileTarget,
  guidedAim,
  missileFlightStep,
  missileReportContext,
  reportMissileBurst,
  retargetMissile,
  scheduleMissileStep,
  spawnMissile,
} from '../util/missileFlight';
import { wearStructures } from '../util/structureDamage';
import { effectiveStats } from '../util/loadout';
import { applyDamageToSide, hookedDamage, removeIfWiped } from '../util/combat';
import {
  fleetMissileDefense,
  fleetPDRange,
  planetPointDefense,
  PD_RANGE,
} from '../util/pointDefense';
import { canAfford, payCost } from '../util/treasury';
import { recordValues } from '../util/records';

/** Точка цели и флот под ней. Флот нужен только наведению (решение владельца 2026-11-09)
 *  и хозяину мины не проецируется: радар отдаёт ему одни координаты. Ложная цель флота
 *  не имеет, и ракета идёт в её точку. */
function targetPoint(
  h: HandlerContext,
  mine: Fleet,
  position: { x: number; y: number },
  def: RocketMineDef,
  mode: RocketMineMode,
): { x: number; y: number; fleetId?: string } | null {
  // Круги зрения владельца собираются, только когда в радаре кто-то есть: хук `time.stop`
  // спрашивает мину о каждой минуте, а пустой радар — обычный ответ.
  let circles: SightCircle[] | null = null;
  const identified = (at: { x: number; y: number }): boolean =>
    inRadius(at, position, def.sightRange) ||
    (circles ??= sightCircles(h.state, mine.owner, h.ctx.data)).some((c) =>
      inRadius(at, c, c.identify),
    );
  const emitters: SignalEmitter[] = [];
  const sources: { x: number; y: number; id: string }[] = [];
  const confirmed: { x: number; y: number; id: string }[] = [];
  for (const fleet of recordValues(h.state.fleets)) {
    if (fleet.owner === mine.owner) continue; // свой отряд целью не бывает (стойка «союз»)
    const at = fleetPositionAt(h.state, fleet, h.ctx.now);
    if (!at || !inRadius(at, position, def.radarRange)) continue;
    // IFF for own/allied fleets. Other contacts' hidden owner is NOT a radar gate.
    const stance = getStance(h.state, mine.owner, fleet.owner);
    if (stance === 'alliance' || !fleet.units.some((u) => u.count > 0)) continue;
    // A mine (SM-3.7a) or a missile (SM-3.7b) is not a target: the warhead is for ships, and
    // a missile is shot down by point defense and shuttles only (owner's resolution 2026-10-06).
    if (isOrdnanceFleet(fleet, h.ctx.data)) continue;
    const location = fleetNodeAt(h.state, fleet, h.ctx.now);
    if (!location) continue;
    const known = identified(at);
    if (known && stance !== 'war') continue;
    if (mode !== 'any') {
      // Only visually identified hull classes. Never inspect a hidden manifest.
      if (known && (mode==='confirmed'||fleet.units.some(u=>u.count>0&&
        (u.unit==='swarm_brood_mother'||u.unit==='shuttle_carrier')))) confirmed.push({ ...at, id: fleet.id });
    } else {
      sources.push({ x: at.x, y: at.y, id: fleet.id });
      emitters.push({
        ...at,
        location,
        inTransit: true,
        strength: fleetSignalStrength(fleet, h.ctx.data),
      });
    }
  }
  if (mode !== 'any') {
    confirmed.sort(
      (a, b) => distance(a, position) - distance(b, position) || (a.id < b.id ? -1 : 1),
    );
    const p = confirmed[0];
    return p ? { x: p.x, y: p.y, fleetId: p.id } : null;
  }
  // A false radar signal can lure the permissive mode; direct sight unmasks it.
  for (const hero of Object.values(h.state.heroes ?? {})) {
    if (!hero.alive || getStance(h.state, mine.owner, hero.owner) === 'alliance') continue;
    for (const decoy of hero.activeDecoys ?? []) {
      const at = h.state.planets[decoy.at]?.position;
      if (at && decoy.until > h.ctx.now && !identified(at)) {
        emitters.push({ ...at, location: decoy.at, strength: decoy.signature });
      }
    }
  }
  const contacts = detectSignals(emitters, [
    { ...position, range: def.radarRange, level: def.radarLevel },
  ]);
  const points = contacts
    .flatMap((c) => {
      const p = c.position ?? h.state.planets[c.location]?.position;
      return p ? [p] : [];
    })
    .sort((a, b) => distance(a, position) - distance(b, position) || a.x - b.x || a.y - b.y);
  const point = points[0];
  if (!point) return null;
  // Отметка стоит ровно на флоте, который её дал (`detectSignals` берёт его позицию).
  const under = sources
    .filter((f) => f.x === point.x && f.y === point.y)
    .sort((a, b) => (a.id < b.id ? -1 : 1))[0];
  return under ? { x: point.x, y: point.y, fleetId: under.id } : { x: point.x, y: point.y };
}

/** The hull of the missile this layer would launch. Zero means point defense has nothing
 *  to shoot at: the missile would vanish with neither a hit nor an interception (Codex,
 *  #1503) — so the deployment is refused instead. */
function missileHull(data: GameData, layerId: string): number {
  const unit = data.units[MISSILE_UNIT];
  if (!unit) return 0;
  return effectiveStats(unit, { modules: [layerId] }, data).hp ?? 0;
}

/** A standing rocket mine of `owner` under `id` — its own fleet, never a prototype key. */
function ownMine(h: HandlerContext, id: string, owner: string): Fleet | null {
  const fleet = Object.prototype.hasOwnProperty.call(h.state.fleets, id)
    ? h.state.fleets[id]
    : undefined;
  return fleet && fleet.owner === owner && isRocketMineFleet(fleet, h.ctx.data) ? fleet : null;
}

/** A flying missile under `id` — a fleet of the missile unit, never a prototype key. */
function missileFleet(h: HandlerContext, id: string): Fleet | null {
  const fleet = Object.prototype.hasOwnProperty.call(h.state.fleets, id)
    ? h.state.fleets[id]
    : undefined;
  return fleet && fleet.flight && isMissileFleet(fleet, h.ctx.data) ? fleet : null;
}

/** The missile leaves the map — it struck or was shot down. Not a lost fleet (`spent`): the
 *  launch and the outcome are announced by their own events. */
function endMissile(h: HandlerContext, missile: Fleet): void {
  delete h.state.fleets[missile.id];
  if (h.state.ordnance?.warheads) delete h.state.ordnance.warheads[missile.id];
  if (h.state.ordnance?.guidance) delete h.state.ordnance.guidance[missile.id];
  h.emit('fleet.destroyed', { fleetId: missile.id, owner: missile.owner, spent: true });
}

/** The mine leaves the map — launched or disarmed. Not a loss (`spent`, as for a contact
 *  mine that used its last charge): the journal does not announce a destroyed fleet. */
function liftMine(h: HandlerContext, mine: Fleet): void {
  delete h.state.fleets[mine.id];
  if (h.state.ordnance?.controls) delete h.state.ordnance.controls[mine.id];
  h.emit('fleet.destroyed', { fleetId: mine.id, owner: mine.owner, spent: true });
}

function scan(h: HandlerContext, mine: Fleet): void {
  const ord = h.state.ordnance;
  const control = ord?.controls?.[mine.id];
  const layer = rocketMineModule(mine, h.ctx.data);
  const position = fleetPositionAt(h.state, mine, h.ctx.now);
  if (!ord || !control || !layer || !position) return;
  const def = layer.def;
  const target = targetPoint(h, mine, position, def, control.mode);
  if (target) {
    // Remove first: a repeated timer/mode action cannot fire this mine a second time.
    liftMine(h, mine);
    // The missile is a fleet without orders (SM-3.7b) and passes the ordinary fog. Its id
    // names no owner; its warhead stays with the owner. It homes on the fleet behind the
    // signal while that fleet stays within radar range plus the reserve from the launch
    // point (owner, 2026-11-09).
    const missile = spawnMissile(h, {
      owner: mine.owner,
      from: position,
      to: { x: target.x, y: target.y },
      stack: { unit: MISSILE_UNIT, count: 1, modules: [layer.id] },
      speed: def.speed,
      minFlightHours: def.minFlightHours,
      warhead: control.damage,
      ...(target.fleetId !== undefined
        ? {
            guidance: {
              fleetId: target.fleetId,
              range: def.radarRange * (1 + def.guidanceReserve),
            },
          }
        : {}),
    });
    h.emit('rocketMine.launched', { owner: mine.owner, mineId: mine.id, missileId: missile.id });
  } else {
    const first = h.ctx.now + scanStep(h, def);
    settle(h, mine, position, def, control, first);
  }
}

/**
 * Как мина ждёт следующую минуту своей сетки `first`. Если до радара никто не дойдёт, она
 * спит до первой минуты, когда кто-то может, — по таймеру (`nextScanAt`). Иначе следит
 * (`watch`): минуты проверяет хук `time.stop`, и мир останавливается только там, где поиск
 * найдёт цель. Раньше такая мина ставила таймер на каждую минуту, и каждая минута была
 * шагом мира со всей экономикой и туманом.
 */
function settle(
  h: HandlerContext,
  mine: Fleet,
  position: { x: number; y: number },
  def: RocketMineDef,
  control: RocketMineControl,
  first: number,
): void {
  const wake = quietUntil(
    h,
    mine,
    position,
    def,
    first,
    first + MAX_QUIET_STEPS * scanStep(h, def),
  );
  if (wake === first) {
    delete control.nextScanAt;
    control.watch = first;
    return;
  }
  delete control.watch;
  control.nextScanAt = wake;
  h.schedule(wake, 'rocketMine.scan', { mineId: mine.id, at: wake });
}

/** Первая минута сетки следящей мины, не раньше `since` (сетка — `watch + k·шаг`). */
function gridFrom(watch: number, step: number, since: number): number {
  return watch >= since ? watch : watch + Math.ceil((since - watch) / step) * step;
}

/** Нашёл бы поиск мины цель в миг `at`, если до него мир меняется только со временем.
 *  Тот же `targetPoint`, на виде мира, сдвинутом в этот миг. */
function targetAt(
  h: HandlerContext,
  mine: Fleet,
  def: RocketMineDef,
  mode: RocketMineMode,
  at: number,
): boolean {
  const view: HandlerContext = {
    ...h,
    state: { ...h.state, time: at },
    ctx: { ...h.ctx, now: at },
  };
  const position = fleetPositionAt(view.state, mine, at);
  return !!position && targetPoint(view, mine, position, def, mode) !== null;
}

/** Шаг поиска цели — игровая минута данных (`scanHours`). */
function scanStep(h: HandlerContext, def: RocketMineDef): number {
  return Math.max(1, Math.ceil(hoursToMs(h.ctx, def.scanHours)));
}

/** Самый долгий сон мины без единого поиска — страховка на случай, если когда-нибудь
 *  появится способ сдвинуть отряд, которого `quietUntil` не знает. Шесть игровых часов. */
const MAX_QUIET_STEPS = 360;

/**
 * Первая минута сетки поиска мины (`first`, `first + шаг`, …), в которую чужой отряд может
 * оказаться в радиусе её радара, но не позже `limit`.
 *
 * Мина ищет цель раз в игровую минуту, и раньше каждая минута была шагом мира — с полным
 * копированием состояния и начислением экономики, тумана и счёта за отрезок. На FFA-20 к
 * 12-му дню пустые поиски мин давали девять шагов из десяти, и мир тормозил тем сильнее, чем
 * больше мин ставили боты. Цель же бывает только в радиусе радара (оба режима это требуют),
 * поэтому минуты, в которые туда заведомо никто не попадёт, мина пропускает. Пропуск не
 * меняет правило: в минуту, когда цель есть, мина ищет — как и раньше.
 *
 * Почему пропуск честен. Позиция отряда — функция его записи (`fleetPositionAt`): стоит на
 * узле или на дороге, идёт по отрезку пути. Запись меняется только шагом мира, и каждое
 * изменение здесь учтено:
 * · новый отрезок пути объявляет `fleet.leg` — мина пересчитывает срок (`wakeFor`);
 * · стоянку на дороге новым отрядом (орудия крепости на развилке) объявляет `fleet.parked`;
 * · остановка оставляет отряд там, где он был, — подходов становится только меньше;
 * · всё, что появляется или переносится скачком (постройка флота, возрождение и прыжок героя,
 *   волна Роя, ложная цель), появляется на мире — поэтому мина, у которой мир в радиусе
 *   радара, не спит вовсе;
 * · отделившийся отряд стоит или идёт ровно там, где его родитель.
 * Свои отряды мины не цель никогда, мины и ракеты — тоже; все прочие считаются, даже
 * союзные: союз может распасться.
 */
function quietUntil(
  h: HandlerContext,
  mine: Fleet,
  position: { x: number; y: number },
  def: RocketMineDef,
  first: number,
  limit: number,
): number {
  for (const planet of recordValues(h.state.planets))
    if (inRadius(planet.position, position, def.radarRange)) return first;
  let wake = limit;
  for (const fleet of recordValues(h.state.fleets)) {
    const at = wakeFor(h, mine, position, def, fleet, first, wake);
    if (at !== null) wake = at;
    if (wake === first) break;
  }
  return wake;
}

/**
 * Первая минута сетки `first + k·шаг` (не позже `limit`), когда `fleet` может быть в радиусе
 * радара мины, — или `null`, если до `limit` не может. Позиция проверяется настоящей
 * `fleetPositionAt`, а пропуск между проверками — по скорости отрезка: отряд на дороге не
 * может приблизиться к мине быстрее, чем идёт по дороге.
 */
function wakeFor(
  h: HandlerContext,
  mine: Fleet,
  position: { x: number; y: number },
  def: RocketMineDef,
  fleet: Fleet,
  first: number,
  limit: number,
): number | null {
  if (fleet.owner === mine.owner || isOrdnanceFleet(fleet, h.ctx.data)) return null;
  const step = scanStep(h, def);
  const leg = fleet.flight ?? fleet.movement;
  // Сколько пути в единицах карты отряд проходит за мс на своём отрезке: верхняя граница
  // того, насколько он приблизится к мине.
  let rate = 0;
  let endsAt = -Infinity;
  if (fleet.flight) {
    const fl = fleet.flight;
    rate = Math.sqrt((fl.to.x - fl.from.x) ** 2 + (fl.to.y - fl.from.y) ** 2);
    rate /= fl.arrivesAt - fl.departedAt;
    endsAt = fl.arrivesAt;
  } else if (fleet.movement && fleet.location === null) {
    const mv = fleet.movement;
    const road = laneRoad(h.state, mv.from, mv.to);
    const start = mv.startT ?? 0;
    const end = mv.endT ?? 1;
    const border = mv.border;
    const fastest = border ? Math.max(
      (border.t - start) / (border.at - mv.departedAt),
      (end - border.t) / (mv.arrivesAt - border.at),
    ) : (end - start) / (mv.arrivesAt - mv.departedAt);
    rate = (road ? polylineLength(road) : 0) * fastest;
    endsAt = mv.arrivesAt;
  }
  for (let t = first; t <= limit;) {
    const at = fleetPositionAt(h.state, fleet, t);
    if (!at) return null;
    if (inRadius(at, position, def.radarRange)) return t;
    // Стоящий отряд или дошедший до конца отрезка дальше не сдвинется — до нового шага мира.
    if (!leg || t >= endsAt) return null;
    const gap = Math.sqrt((at.x - position.x) ** 2 + (at.y - position.y) ** 2) - def.radarRange;
    const skip = rate > 0 && Number.isFinite(rate) ? Math.floor(gap / rate / step) : 1;
    t += Math.max(1, skip) * step;
  }
  return null;
}

/** Перенести поиск мины раньше, если `fleet` теперь может войти в её радар до назначенного
 *  поиска: отряд встал на новый отрезок пути или новым отрядом на дорогу. Старый поиск
 *  остаётся в очереди и гаснет сам — его `at` больше не совпадёт с `nextScanAt`. */
function rescheduleFor(h: HandlerContext, fleetId: string): void {
  const fleet = h.state.fleets[fleetId];
  const controls = h.state.ordnance?.controls;
  if (!fleet || !controls) return;
  for (const mineId of Object.keys(controls).sort()) {
    const control = controls[mineId]!;
    const mine = h.state.fleets[mineId];
    const def = mine && rocketMineModule(mine, h.ctx.data)?.def;
    const position = mine && fleetPositionAt(h.state, mine, h.ctx.now);
    if (!mine || !def || !position || control.nextScanAt === undefined) continue;
    const step = scanStep(h, def);
    // Первая минута сетки мины после «сейчас»: сетка — `nextScanAt` минус целые шаги.
    let first = control.nextScanAt - Math.floor((control.nextScanAt - h.ctx.now) / step) * step;
    if (first <= h.ctx.now) first += step;
    if (first >= control.nextScanAt) continue;
    const at = wakeFor(h, mine, position, def, fleet, first, control.nextScanAt - step);
    if (at === null) continue;
    control.nextScanAt = at;
    h.schedule(at, 'rocketMine.scan', { mineId, at });
  }
}

function missileDefenseShot(
  h: HandlerContext, missile: Fleet, owner: string, source: { fleetId: string } | { planetId: string },
  from: RoadPoint, to: RoadPoint, destroyed: boolean,
): void {
  // Only the defender and an attacker who can identify the firing position may see the trace.
  const observed = !missile.flight?.blindLaunch && isVisibleTo(h.state, missile.owner, source, h.ctx.data);
  h.emit('missileDefense.fired', {
    ...('fleetId' in source ? { sourceFleetId: source.fleetId } : {}),
    owner, playerId: observed ? missile.owner : owner, fromPoint: { ...from }, toPoint: { ...to }, destroyed,
  });
  if (destroyed)
    reportMissileBurst(h, missile, to, 'intercept', new Set([missile.owner, owner]));
}

/** Finite volleys along the flight, with the same reload pool as shuttle PD. They wear down
 *  the missile's hull (its unit, SM-3.7b) — the same hull shuttles hit. */
function intercepted(
  h: HandlerContext,
  m: Fleet,
  targetPlanetId = h.state.ordnance?.guidance?.[m.id]?.planetId,
): boolean {
  const flight = m.flight;
  const stack = m.units.find((st) => st.count > 0);
  const unit = stack && h.ctx.data.units[stack.unit];
  const full = unit && stack ? (effectiveStats(unit, stack, h.ctx.data).hp ?? 0) * stack.count : 0;
  const warhead = missileWarhead(m, h.ctx.data);
  if (!flight || !stack || !(full > 0) || !warhead) return true;
  let hp = stack.hp ?? full;
  const position = flightPointAt(flight, h.ctx.now);
  for (const f of Object.values(h.state.fleets).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (f.battleId || (f.pdCooldownUntil ?? 0) > h.ctx.now) continue;
    // Neutral fleets defend themselves when they are inside the predicted blast radius.
    const relation = stanceToRelation(getStance(h.state, m.owner, f.owner));
    if (relation !== 'hostile' && !(flight.blindLaunch && relation === 'neutral')) continue;
    const at = fleetPositionAt(h.state, f, h.ctx.now);
    if (!at || (relation === 'neutral' && !inRadius(at, flight.to, warhead.blastRadius))) continue;
    const power = inRadius(at, position, fleetPDRange(f, h.ctx.data))
      ? fleetMissileDefense(f, h.ctx.data)
      : 0;
    if (power <= 0) continue;
    const dealt = hookedDamage(h, power, {
      phase: 'pointDefense',
      location: fleetNodeAt(h.state, f, h.ctx.now) ?? '',
      attacker: f.owner,
      defender: m.owner,
      attackerFleet: f.id,
    });
    hp -= dealt;
    missileDefenseShot(h, m, f.owner, { fleetId: f.id }, at, position, hp <= 0);
    f.pdCooldownUntil = h.ctx.now + fittedCycleMs(f.units, 'pointDefense', h.ctx);
    if (hp <= 0) {
      h.emit('rocketMine.intercepted', {
        owner: m.owner,
        playerId: f.owner,
        missileId: m.id,
        mine: missileModule(m, h.ctx.data) !== null,
      });
      return true;
    }
  }
  if (hp < full) stack.hp = hp;
  // Planetary point defense guards the terminal approach, as for shuttles.
  if (h.ctx.now < flight.arrivesAt) return false;
  for (const planet of Object.values(h.state.planets)) {
    if (
      !planet.owner ||
      !inRadius(planet.position, flight.to, PD_RANGE)
    )
      continue;
    const relation = stanceToRelation(getStance(h.state, m.owner, planet.owner));
    if (relation !== 'hostile' && !(flight.blindLaunch && relation === 'neutral' && targetPlanetId === planet.id)) continue;
    const power = planetPointDefense(planet, h.ctx.data);
    hp -= hookedDamage(h, power, {
      phase: 'pointDefense',
      location: planet.id,
      attacker: planet.owner,
      defender: m.owner,
    });
    if (power > 0) missileDefenseShot(h, m, planet.owner, { planetId: planet.id }, planet.position, position, hp <= 0);
    if (hp <= 0) {
      h.emit('rocketMine.intercepted', {
        owner: m.owner,
        playerId: planet.owner,
        missileId: m.id,
        mine: missileModule(m, h.ctx.data) !== null,
      });
      return true;
    }
  }
  return false;
}

function flightStep(h: HandlerContext): number {
  return missileFlightStep(h.ctx);
}

/** Время последнего шага полёта до попадания (или пуск, если шагов не было): шаги идут
 *  через `flightStep` от пуска, пока строго раньше прибытия (см. `scheduleMissileStep`). */
function lastStepAt(h: HandlerContext, fl: { departedAt: number; arrivesAt: number }): number {
  const step = flightStep(h);
  const steps = Math.max(0, Math.ceil((fl.arrivesAt - fl.departedAt) / step) - 1);
  return fl.departedAt + steps * step;
}

/** Взрыв: враждебные флоты в радиусе. `mine` в событии — ракета мины или из ангара: у
 *  них разные строки журнала. */
function blastFleets(
  h: HandlerContext,
  missile: Fleet,
  to: RoadPoint,
  radius: number,
  warhead: number,
  witnesses: Set<string>,
): void {
  const mine = missileModule(missile, h.ctx.data) !== null;
  for (const fleet of Object.values(h.state.fleets).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    // Мина и ракета взрывом не ранятся, как и прицелом не выбираются: мину снимают
    // челноки (SM-3.6), ракету — ПРО и челноки (SM-3.7b).
    if (isOrdnanceFleet(fleet, h.ctx.data)) continue;
    const at = fleetPositionAt(h.state, fleet, h.ctx.now);
    if (!at || !inRadius(at, to, radius)) continue;
    const hostile = missile.flight?.blindLaunch
      ? engageMissileTarget(h, missile.owner, fleet.owner, 'missile.impact')
      : getStance(h.state, missile.owner, fleet.owner) === 'war';
    if (!hostile) continue;
    const damage = hookedDamage(h, warhead, {
      phase: 'missile',
      location: fleetNodeAt(h.state, fleet, h.ctx.now) ?? '',
      attacker: missile.owner,
      defender: fleet.owner,
      defenderFleet: fleet.id,
    });
    witnesses.add(fleet.owner);
    h.emit('rocketMine.hit', {
      owner: missile.owner,
      playerId: fleet.owner,
      missileId: missile.id,
      damage,
      mine,
    });
    applyDamageToSide(
      h,
      { kind: 'fleet', fleetId: fleet.id },
      damage,
      h.ctx.data,
      fleetNodeAt(h.state, fleet, h.ctx.now) ?? '',
      undefined,
      undefined,
      missile.owner,
    );
    removeIfWiped(h, fleet.id);
  }
}

/** Ракета по МИРУ бьёт и его здания (решение 2026-11-09): гарнизон взрыв не трогает. Свой,
 *  союзный и мирный мир не задевается, как и флоты в радиусе. */
function strikePlanet(h: HandlerContext, owner: string, planetId: string, warhead: number): void {
  const planet = h.state.planets[planetId];
  if (!planet?.owner || getStance(h.state, owner, planet.owner) !== 'war') return;
  const dealt = hookedDamage(h, warhead, {
    phase: 'missile',
    location: planet.id,
    attacker: owner,
    defender: planet.owner,
  });
  if (dealt > 0) wearStructures(h, planet.id, dealt, planet.owner);
}

/** Ракета ушла мимо: цель-флот дальше её дальности от точки пуска (решение владельца
 *  2026-11-09). Отряд уходит с карты, как после попадания, но без взрыва. */
function missMissile(h: HandlerContext, missile: Fleet): void {
  endMissile(h, missile);
  h.emit('missile.missed', { owner: missile.owner, missileId: missile.id });
}

export const rocketMinesModule: GameModule = {
  id: 'rocketMines',
  // 2.0.0: стоящая мина — отряд во `fleets` (юнит `rocket_mine`, SM-3.7a); её режим и боевая
  // часть — в `ordnance.controls`; мина не целится в мины, и взрыв их не задевает.
  // 3.0.0: ракета — отряд во `fleets` (юнит `missile`, полёт по прямой, SM-3.7b); её боевая
  // часть — в `ordnance.warheads`; мина не целится в ракеты, и взрыв их не задевает.
  // 3.1.0: шаг полёта ракеты и последний отрезок до цели (перед попаданием) уходят возможности
  //        `missile.flew` — тем, кто ловит ракету на влёте (SM-3.7d, замечание Codex на #1644).
  // 3.2.0: мина не ищет цель в минуты, когда к её радару заведомо никто не подойдёт
  //        (`quietUntil`): пустой поиск был шагом мира каждую минуту.
  // 3.3.0: мина, к которой цель может подойти, не ставит поиск в очередь каждую минуту, а
  //        сторожит (`watch`): хук `time.stop` останавливает мир в ту минуту сетки, где поиск
  //        найдёт цель, и поиск идёт на `time.stopped`. Пуски в те же минуты.
  // 3.4.0: ракета самонаводящаяся (решение владельца 2026-11-09): идёт за флотом под
  //        отметкой, пока он не дальше радиуса радара мины с запасом от точки пуска, иначе
  //        промах (`missile.missed`). Полёт и попадание общие с ракетой из ангара
  //        (`util/missileFlight.ts`); ракета по миру бьёт и его здания.
  version: '3.7.2',
  setup(api) {
    api.on('fleet.merged', (event, h) => {
      const { from, into } = event.payload as { from: string; into: string };
      for (const guidance of Object.values(h.state.ordnance?.guidance ?? {})) {
        if (guidance.fleetId === from) guidance.fleetId = into;
      }
    });
    api.onAction('fleet.deployRocketMine', (action, h) => {
      const p = action.payload as { fleetId?: string; mode?: string } | null;
      if (typeof p?.fleetId !== 'string' || (p.mode !== 'any' && p.mode !== 'confirmed' && p.mode!=='carrier'))
        return h.reject('E_BAD_PAYLOAD');
      const fleet = requireOwnedUnengagedFleet(h, p.fleetId, action.playerId);
      const layer = rocketMinelayer(fleet, h.ctx.data);
      // Без юнита мины в данных мине негде стоять, а без общего трейта `mine` отряд не был бы
      // миной: воевал бы, мешал захвату и сам ставил мины. Ошибка данных отклоняет установку,
      // а не меняет правила (fail-secure, замечание Codex на #1499).
      // То же для ракеты (SM-3.7b): без юнита с трейтом `missile` ей не стать отрядом, а без
      // корпуса её нечем сбить.
      const unit = h.ctx.data.units[ROCKET_MINE_UNIT];
      if (
        !layer ||
        !defHasTrait(unit, ROCKET_MINE_TRAIT) ||
        !defHasTrait(unit, MINE_TRAIT) ||
        !defHasTrait(h.ctx.data.units[MISSILE_UNIT], MISSILE_TRAIT) ||
        !(missileHull(h.ctx.data, layer.id) > 0)
      )
        return h.reject('E_NO_ROCKET_MINELAYER');
      const edge = fleet.edge;
      if (
        fleet.movement ||
        fleet.location !== null ||
        !edge ||
        !(edge.t > 0 && edge.t < 1) ||
        !laneRoad(h.state, edge.from, edge.to) ||
        !h.state.planets[edge.from]?.links?.includes(edge.to) ||
        isCorridorEdge(h.state, edge.from, edge.to)
      )
        return h.reject('E_MINE_ROAD_REQUIRED');
      const at = fleetPositionAt(h.state, fleet, h.ctx.now);
      const player = h.state.players[action.playerId];
      if (!at || !player) return h.reject('E_NO_FLEET');
      const ord = h.state.ordnance ?? emptyOrdnance();
      if (ord.installations.some((m) => m.fleetId === fleet.id))
        return h.reject('E_MINE_INSTALLING');
      if ((ord.cooldowns[action.playerId] ?? 0) > h.ctx.now) return h.reject('E_MINES_COOLDOWN');
      // Standing mines and flying missiles are fleets now (SM-3.7a/b); only installations
      // still live in `ordnance`.
      const standing = Object.values(h.state.fleets).filter(
        (f) =>
          f.owner === action.playerId &&
          (isRocketMineFleet(f, h.ctx.data) || isMissileFleet(f, h.ctx.data)),
      ).length;
      const active = standing + ord.installations.filter((m) => m.owner === action.playerId).length;
      if (active >= layer.def.maxActive) return h.reject('E_MINE_LIMIT');
      if (!canAfford(player.resources, layer.def.cost)) return h.reject('E_INSUFFICIENT');
      payCost(player.resources, layer.def.cost);
      h.state.ordnance = ord;
      const seq = (ord.serials[action.playerId] ?? 0) + 1;
      ord.serials[action.playerId] = seq;
      const id = `rocketMine:${action.playerId}:${seq}`;
      const readyAt = h.ctx.now + Math.max(1, Math.ceil(hoursToMs(h.ctx, layer.def.armHours)));
      ord.installations.push({
        id,
        owner: action.playerId,
        moduleId: layer.id,
        position: { ...at },
        damage: layer.def.damage,
        fleetId: fleet.id,
        edge: { ...edge },
        mode: p.mode,
        startedAt: h.ctx.now,
        readyAt,
      });
      ord.cooldowns[action.playerId] = h.ctx.now + hoursToMs(h.ctx, layer.def.cooldownHours);
      h.schedule(readyAt, 'rocketMine.armed', { mineId: id });
      h.emit('rocketMine.installing', { owner: action.playerId, mineId: id });
    });
    api.onAction('rocketMine.mode', (action, h) => {
      const p = action.payload as { mineId?: string; mode?: string } | null;
      if (typeof p?.mineId !== 'string' || (p.mode !== 'any' && p.mode !== 'confirmed' && p.mode!=='carrier'))
        return h.reject('E_BAD_PAYLOAD');
      const mine = ownMine(h, p.mineId, action.playerId);
      const control = mine && h.state.ordnance?.controls?.[mine.id];
      if (!mine || !control) return h.reject('E_NO_ROCKET_MINE');
      control.mode = p.mode;
      h.emit('rocketMine.modeChanged', { owner: action.playerId, mineId: mine.id });
      scan(h, mine);
    });
    api.onAction('rocketMine.disarm', (action, h) => {
      const p = action.payload as { mineId?: string } | null;
      if (typeof p?.mineId !== 'string') return h.reject('E_BAD_PAYLOAD');
      const ord = h.state.ordnance;
      const mine = ownMine(h, p.mineId, action.playerId);
      const job = ord?.installations.find((m) => m.id === p.mineId && m.owner === action.playerId);
      if (!ord || (!mine && !job)) return h.reject('E_NO_ROCKET_MINE');
      if (mine) liftMine(h, mine);
      else ord.installations = ord.installations.filter((m) => m.id !== p.mineId);
      h.emit('rocketMine.disarmed', { owner: action.playerId, mineId: p.mineId });
    });
    api.on('rocketMine.armed', (event, h) => {
      const { mineId } = event.payload as { mineId: string };
      const ord = h.state.ordnance;
      const job = ord?.installations.find((m) => m.id === mineId && m.readyAt === h.ctx.now);
      if (!ord || !job) return;
      ord.installations = ord.installations.filter((m) => m.id !== mineId);
      const fleet = h.state.fleets[job.fleetId];
      const at = fleet && fleetPositionAt(h.state, fleet, h.ctx.now);
      if (
        !fleet ||
        fleet.owner !== job.owner ||
        fleet.movement ||
        fleet.battleId ||
        !at ||
        !inRadius(at, job.position, 0.001) ||
        rocketMinelayer(fleet, h.ctx.data)?.id !== job.moduleId
      ) {
        h.emit('rocketMine.cancelled', { owner: job.owner, mineId });
        return;
      }
      // Мина встаёт отрядом в точке дороги носителя (SM-3.7a): выделение, карточка, туман
      // «только вблизи» и удар челноков достаются ей от общих правил мины-отряда (SM-3.6).
      const mine: Fleet = {
        id: job.id,
        owner: job.owner,
        location: null,
        movement: null,
        edge: { ...job.edge },
        units: [{ unit: ROCKET_MINE_UNIT, count: 1, modules: [job.moduleId] }],
        landing: [],
        traits: [],
        battleId: null,
      };
      h.state.fleets[mine.id] = mine;
      (ord.controls ??= {})[mine.id] = { mode: job.mode, damage: job.damage };
      h.emit('rocketMine.ready', { owner: job.owner, mineId });
      scan(h, mine);
    });
    api.on('rocketMine.scan', (event, h) => {
      const p = event.payload as { mineId: string; at: number };
      const mine = h.state.fleets[p.mineId];
      const control = h.state.ordnance?.controls?.[p.mineId];
      if (mine && control?.nextScanAt === p.at && h.ctx.now === p.at) scan(h, mine);
    });
    // Следящие мины: первая минута отрезка, в которую поиск какой-нибудь из них найдёт цель,
    // останавливает мир (`time.stop`). Читается мир на начало отрезка: внутри него меняются
    // только позиции, а их `targetAt` берёт на свою минуту.
    api.hook<number>('time.stop', (value, args, h) => {
      const { from, to } = args as { from: number; to: number };
      const controls = h.state.ordnance?.controls;
      if (!controls) return value;
      let stop = value;
      for (const [mineId, control] of Object.entries(controls)) {
        if (control.watch === undefined) continue;
        const mine = h.state.fleets[mineId];
        const def = mine && rocketMineModule(mine, h.ctx.data)?.def;
        if (!mine || !def) continue;
        const step = scanStep(h, def);
        for (let t = gridFrom(control.watch, step, from + 1); t <= to && t < stop; t += step)
          if (targetAt(h, mine, def, control.mode, t)) stop = t;
      }
      return stop;
    });
    // Мир остановлен: следящие мины, чья минута сетки пришлась на этот миг, ищут по-настоящему.
    api.on('time.stopped', (_event, h) => {
      const controls = h.state.ordnance?.controls;
      if (!controls) return;
      for (const mineId of Object.keys(controls).sort()) {
        const control = controls[mineId];
        const mine = h.state.fleets[mineId];
        const def = mine && rocketMineModule(mine, h.ctx.data)?.def;
        if (control?.watch === undefined || !mine || !def) continue;
        if (gridFrom(control.watch, scanStep(h, def), h.ctx.now) === h.ctx.now) scan(h, mine);
      }
    });
    // Конец отрезка: следящая мина, к радару которой больше никто не может подойти, снова
    // засыпает по таймеру. Минуты до этого мига уже проверил хук; мигу `now` ещё может
    // достаться свой шаг `time.stopped`, поэтому срок считается с него.
    api.on('time.advanced', (_event, h) => {
      const controls = h.state.ordnance?.controls;
      if (!controls) return;
      for (const mineId of Object.keys(controls).sort()) {
        const control = controls[mineId]!;
        if (control.watch === undefined) continue;
        const mine = h.state.fleets[mineId];
        const def = mine && rocketMineModule(mine, h.ctx.data)?.def;
        const position = mine && fleetPositionAt(h.state, mine, h.ctx.now);
        if (!mine || !def || !position) continue;
        settle(
          h,
          mine,
          position,
          def,
          control,
          gridFrom(control.watch, scanStep(h, def), h.ctx.now),
        );
      }
    });
    api.on('rocketMine.flight', (event, h) => {
      const { missileId } = event.payload as { missileId: string };
      const missile = missileFleet(h, missileId);
      if (!missile) return;
      h = missileReportContext(h, missile);
      if (intercepted(h, missile)) return endMissile(h, missile);
      // Пройденный за шаг отрезок — тем, кто ловит ракету на влёте (SM-3.7d: патруль челноков
      // стреляет, когда ракета входит в его круг). Начало — точка прошлого шага или пуск.
      const fl = missile.flight!;
      h.capability<MissileFlew>('missile.flew')?.(
        h,
        missileId,
        flightPointAt(fl, Math.max(fl.departedAt, h.ctx.now - flightStep(h))),
        flightPointAt(fl, h.ctx.now),
      );
      if (!missileFleet(h, missileId)) return; // сбита на влёте
      const aim = guidedAim(h.state, missileId, h.ctx.now);
      if (aim === 'lost') return missMissile(h, missile);
      if (aim) retargetMissile(h, missile, aim);
      scheduleMissileStep(h, missile);
    });
    api.on('rocketMine.impact', (event, h) => {
      const { missileId } = event.payload as { missileId: string };
      const missile = missileFleet(h, missileId);
      if (!missile || missile.flight!.arrivesAt !== h.ctx.now) return;
      h = missileReportContext(h, missile);
      // Последний отрезок — от последнего шага до цели: влёт в круг патруля в последнюю минуту
      // (или весь полёт короче минуты) тоже встречает выстрел, и до попадания (Codex на #1644).
      const fl = missile.flight!;
      const aim = guidedAim(h.state, missileId, h.ctx.now);
      // Патруль, ПРО и взрыв видят одну конечную точку. Начало последнего
      // отрезка берём со старой трассы, пока её ещё не поправило наведение.
      const from = flightPointAt(fl, lastStepAt(h, fl));
      if (aim && aim !== 'lost') fl.to = aim;
      h.capability<MissileFlew>('missile.flew')?.(h, missileId, from, fl.to);
      if (!missileFleet(h, missileId)) return; // сбита на подлёте
      if (aim === 'lost') return missMissile(h, missile);
      const to = fl.to;
      const def = missileWarhead(missile, h.ctx.data);
      const warhead = h.state.ordnance?.warheads?.[missile.id];
      const guidance = h.state.ordnance?.guidance?.[missile.id];
      let planetId = guidance?.planetId;
      if (guidance?.fleetId && !missileModule(missile, h.ctx.data)) {
        // Only a fleet actually stationed at a world can relay the hit to its buildings.
        // Resolve before blastFleets removes a destroyed target. A nearby lane is not orbit.
        const target = h.state.fleets[guidance.fleetId];
        const player = h.state.players[missile.owner];
        if (target?.location && getStance(h.state, missile.owner, target.owner) === 'war' &&
            player?.technologies?.completed.some((id) =>
              h.ctx.data.technologies[id]?.unlocks.abilities.includes('orbital_resonance')))
          planetId = target.location;
      }
      // Off the map first: the terminal point defense below hits a missile that is gone.
      endMissile(h, missile);
      if (!def || intercepted(h, missile, planetId)) return;
      // One flash per observer, even if several of their fleets and the planet
      // were hit together. A guided hit must not locate a target lost under fog.
      const witnesses = new Set<string>();
      if (!guidance?.fleetId || !aim ||
          isVisibleTo(h.state, missile.owner, { fleetId: guidance.fleetId }, h.ctx.data))
        witnesses.add(missile.owner);
      blastFleets(h, missile, to, def.blastRadius, warhead ?? def.damage, witnesses);
      if (planetId !== undefined) {
        const owner = h.state.planets[planetId]?.owner;
        if (fl.blindLaunch && owner) engageMissileTarget(h, missile.owner, owner, 'missile.impact');
        if (owner && getStance(h.state, missile.owner, owner) === 'war') witnesses.add(owner);
        strikePlanet(h, missile.owner, planetId, (warhead ?? def.damage) * (def.structureMultiplier ?? 1));
      }
      reportMissileBurst(h, missile, to, 'impact', witnesses);
      h.emit('rocketMine.detonated', { owner: missile.owner, missileId });
    });
    // Movement, loss or transfer invalidates installation permanently, even if the
    // carrier comes back to the same point before the old completion timer fires.
    for (const type of ['fleet.leg', 'fleet.destroyed', 'fleet.merged', 'battle.started'])
      api.on(type, (_event, h) => {
        const ord = h.state.ordnance;
        if (!ord) return;
        ord.installations = ord.installations.filter((job) => {
          const fleet = h.state.fleets[job.fleetId];
          const keep = fleet && fleet.owner === job.owner && !fleet.movement && !fleet.battleId;
          if (!keep) h.emit('rocketMine.cancelled', { owner: job.owner, mineId: job.id });
          return !!keep;
        });
        // A mine or a missile destroyed by shuttles leaves its controls or warhead behind —
        // the private record of a fleet that is gone must not outlive it in the state.
        for (const id of Object.keys(ord.controls ?? {}))
          if (!h.state.fleets[id]) delete ord.controls![id];
        for (const id of Object.keys(ord.warheads ?? {}))
          if (!h.state.fleets[id]) delete ord.warheads![id];
        for (const id of Object.keys(ord.guidance ?? {}))
          if (!h.state.fleets[id]) delete ord.guidance![id];
      });
    // Отряд встал на новый отрезок пути или на дорогу — спящая мина могла проспать его
    // подход: срок поиска пересчитывается от его новой записи (`quietUntil`).
    for (const type of ['fleet.leg', 'fleet.parked'])
      api.on(type, (event, h) => {
        const { fleetId } = (event.payload ?? {}) as { fleetId?: unknown };
        if (typeof fleetId === 'string') rescheduleFor(h, fleetId);
      });
  },
};
