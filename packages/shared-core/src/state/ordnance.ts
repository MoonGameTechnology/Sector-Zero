import type { GameData, RocketMineDef } from '../data/schemas';
import type { Fleet, FleetEdge, GameState, PlayerId, RoadPoint } from './gameState';
import { defHasTrait } from '../data/traits';
import { isMineFleet, isMissileFleet, MINE_TRAIT } from './minefields';
import { moduleStarMultiplier } from '../util/loadout';

import { deepClone } from '../util/clone';

/** A missile's straight flight (SM-3.7b): from the launching mine to the signal's
 *  point, off the lane graph — a missile needs no lanes. Evenly from `departedAt` to
 *  `arrivesAt`; the position is clamped to the ends outside that window. */
export interface FleetFlight {
  /** Fired at an unidentified planet. Its owner receives no remote combat telemetry. */
  blindLaunch?: true;
  from: RoadPoint;
  to: RoadPoint;
  departedAt: number;
  arrivesAt: number;
}

export type RocketMineMode = 'any' | 'confirmed'|'carrier';

/** Юнит ракетной мины (SM-3.7a): стоящая мина — отряд во `fleets`, как обычная (SM-3.6). */
export const ROCKET_MINE_UNIT = 'rocket_mine';
/** Трейт, по которому ядро отличает ракетную мину от контактной. У юнита есть и `mine`:
 *  правила мины-отряда (без приказов, не воюет, видна только вблизи) он получает от него. */
export const ROCKET_MINE_TRAIT = 'rocketMine';
/** Юнит ракеты (SM-3.7b): летящая ракета — отряд без приказов, летит по прямой
 *  (`Fleet.flight`). Корпус и сигнатура — у юнита, скорость и боевая часть — у модуля. */
export const MISSILE_UNIT = 'missile';
// Трейт и признак ракеты живут в `minefields.ts`: глазам мины надо отличать ракету, а этот
// файл сам импортирует тот — обратный импорт замкнул бы круг.
export { isMissileFleet, MISSILE_TRAIT } from './minefields';

/** Private controls of a standing mine, by its fleet id. Absent in an opponent's
 *  projection: the mine itself is visible up close, its doctrine and warhead never. */
export interface RocketMineControl {
  mode: RocketMineMode;
  /** Следующий поиск по таймеру: мина спит до него (никто не дойдёт до радара раньше). */
  nextScanAt?: number;
  /** Мина следит: с этой минуты её сетки каждую минуту проверяет хук `time.stop`, а не
   *  таймер, и мир останавливается только в минуту, когда цель есть. */
  watch?: number;
  /** Warhead strength is fixed when the charge is installed. */
  damage: number;
}
export interface MineInstallation {
  id: string;
  owner: string;
  moduleId: string;
  position: RoadPoint;
  mode: RocketMineMode;
  damage: number;
  fleetId: string;
  edge: FleetEdge;
  startedAt: number;
  readyAt: number;
}
export interface OrdnanceState {
  serials: Record<string, number>;
  cooldowns: Record<string, number>;
  installations: MineInstallation[];
  /** Standing mines' controls, by mine fleet id (SM-3.7a). Absent in a world saved before
   *  SM-3.7a (a Sector Zero run snapshot outlives updates): read it as empty. */
  controls?: Record<string, RocketMineControl>;
  /** A flying missile's warhead, by its fleet id (SM-3.7b): fixed at launch, seen by its
   *  owner only — the missile itself is a fleet and passes the ordinary fog. A world saved
   *  before SM-3.7b keeps its old `missiles` list, which nothing reads any more. */
  warheads?: Record<string, number>;
  /** Наведение летящей ракеты, по id её отряда (решение владельца 2026-11-09): за кем она
   *  идёт и докуда. Никому не проецируется: у ракеты мины целью бывает безымянная радарная
   *  отметка, и её флот хозяину знать нельзя. Нет записи — ракета летит в точку. */
  guidance?: Record<string, MissileGuidance>;
}

/** За чем идёт самонаводящаяся ракета. Ракета не промахивается, пока цель-флот не дальше
 *  `range` от точки пуска `origin`; мир не уходит никуда, и по нему промаха нет. */
/** Largest missile salvo one `missile.launch` may fire; more is a stockpile, not a salvo. */
export const MISSILE_SALVO = 12;

export interface MissileGuidance {
  fleetId?: string;
  planetId?: string;
  origin: RoadPoint;
  range: number;
  /** Скорость ракеты в единицах карты за час, без темпа перемещения матча. */
  speed: number;
}
export function emptyOrdnance(): OrdnanceState {
  return { serials: {}, cooldowns: {}, installations: [], controls: {}, warheads: {} };
}
export function inRadius(a: RoadPoint, b: RoadPoint, radius: number): boolean {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= radius * radius;
}
/** The legendary module that lets a ship lay a rocket mine. A mine is never a layer:
 *  the mine's own stack carries the module too, but a mine takes no orders. */
export function rocketMinelayer(
  fleet: Pick<Fleet, 'units'>,
  data: GameData,
): { id: string; def: RocketMineDef } | null {
  for (const stack of fleet.units) {
    const unit = data.units[stack.unit];
    if (stack.count <= 0 || unit?.domain !== 'space' || defHasTrait(unit, MINE_TRAIT)) continue;
    for (const id of stack.modules ?? []) {
      const mod = data.modules[id];
      if (mod?.rocketMine && mod.rarity === 'legendary')
        return {
          id,
          def: {
            ...mod.rocketMine,
            damage:
              mod.rocketMine.damage * moduleStarMultiplier(stack.moduleStars?.[id] ?? 0, data),
          },
        };
    }
  }
  return null;
}
/** Ракетная мина ли отряд: в нём живы только ракетные мины (как `isMineFleet`). */
export function isRocketMineFleet(fleet: Pick<Fleet, 'units'>, data: GameData): boolean {
  const live = fleet.units.filter((s) => s.count > 0);
  return live.length > 0 && live.every((s) => defHasTrait(data.units[s.unit], ROCKET_MINE_TRAIT));
}
/** The module a standing rocket mine was laid with — its sight, radar and flight. */
export function rocketMineModule(
  fleet: Pick<Fleet, 'units'>,
  data: GameData,
): { id: string; def: RocketMineDef } | null {
  if (!isRocketMineFleet(fleet, data)) return null;
  for (const stack of fleet.units) {
    if (stack.count <= 0) continue;
    for (const id of stack.modules ?? []) {
      const def = data.modules[id]?.rocketMine;
      if (def) return { id, def };
    }
  }
  return null;
}
/** Боеприпас ли отряд — мина или ракета: отряд без приказов, не воюет, не держит игрока в
 *  живых. Свои правила тумана у каждого: мину видно только вблизи, ракету — обычным. */
export function isOrdnanceFleet(fleet: Pick<Fleet, 'units'>, data: GameData): boolean {
  return isMineFleet(fleet, data) || isMissileFleet(fleet, data);
}
/** The module a missile was launched with — its speed, warhead and blast. */
export function missileModule(
  fleet: Pick<Fleet, 'units'>,
  data: GameData,
): { id: string; def: RocketMineDef } | null {
  if (!isMissileFleet(fleet, data)) return null;
  for (const stack of fleet.units) {
    if (stack.count <= 0) continue;
    for (const id of stack.modules ?? []) {
      const def = data.modules[id]?.rocketMine;
      if (def) return { id, def };
    }
  }
  return null;
}
/** Боевая часть летящей ракеты: у ракеты мины — из модуля, с которым её пустили, у
 *  самостоятельной ракеты — из её юнита (`warhead`). Нет ни того, ни другого — ракете нечем
 *  взорваться, и ядро снимает её без удара. */
export function missileWarhead(
  fleet: Pick<Fleet, 'units'>,
  data: GameData,
): NonNullable<GameData['units'][string]['warhead']> | null {
  const mod = missileModule(fleet, data);
  if (mod) return { damage: mod.def.damage, blastRadius: mod.def.blastRadius };
  if (!isMissileFleet(fleet, data)) return null;
  for (const stack of fleet.units) {
    const own = stack.count > 0 ? data.units[stack.unit]?.warhead : undefined;
    if (own) return own;
  }
  return null;
}

/** A viewer's own mine controls, installations and tracked warheads. Guidance stays private. */
export function visibleOrdnance(state: GameState, viewerId: PlayerId): OrdnanceState | undefined {
  const source = state.ordnance;
  if (!source) return undefined;
  const ord = emptyOrdnance();
  if (source.serials[viewerId] !== undefined) ord.serials[viewerId] = source.serials[viewerId]!;
  if (source.cooldowns[viewerId] !== undefined) ord.cooldowns[viewerId] = source.cooldowns[viewerId]!;
  ord.installations = deepClone(source.installations.filter(m => m.owner === viewerId));
  for (const [id, control] of Object.entries(source.controls ?? {})) {
    if (state.fleets[id]?.owner === viewerId) (ord.controls ??= {})[id] = deepClone(control);
  }
  for (const [id, warhead] of Object.entries(source.warheads ?? {})) {
    const missile = state.fleets[id];
    if (missile?.owner === viewerId && !missile.flight?.blindLaunch) (ord.warheads ??= {})[id] = warhead;
  }
  if (ord.installations.length || [ord.serials, ord.cooldowns, ord.controls ?? {}, ord.warheads ?? {}]
    .some(entries => Object.keys(entries).length > 0)) return ord;
  return undefined;
}

/** A blind shot is spent at launch. Removing the shooter's telemetry keeps the time of
 *  interception private. Other players can see the missile through their normal sensors. */
export function projectOrdnance(view: GameState, state: GameState, viewerId: PlayerId): void {
  const ord = visibleOrdnance(state, viewerId);
  if (ord) view.ordnance = ord;
  else delete view.ordnance;
  for (const id of Object.keys(state.ordnance?.warheads ?? {})) {
    const missile = view.fleets[id];
    if (!missile?.flight?.blindLaunch) continue;
    if (missile.owner === viewerId) delete view.fleets[id];
    else delete missile.flight.blindLaunch;
  }
}
