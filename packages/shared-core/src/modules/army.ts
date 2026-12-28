import type { EventHandler, GameModule, HandlerContext } from '../kernel/module';
import type { Fleet, LoadingClaim, Planet, UnloadingClaim } from '../state/gameState';
import { peekValues } from '../util/draft';
import { hoursToMs } from '../action/types';
import { defHasTrait } from '../data/traits';
import { findHealthyStack, mergeStacks } from '../util/stacks';
import {
  armyFreeGroups,
  selectArmySources,
  prepareArmyGroups,
  armyClaimCount,
  takeArmySelection,
  groundClaims,
} from '../util/armySelection';
import { garrisonUnderAssault, requireOwnedIdleFleet } from '../util/fleet';
import { mayLand } from '../util/combat';
import { fleetHoldFree, LOAD_HOURS } from '../state/shuttle';

export type LoadFirst = NonNullable<LoadingClaim['first']>;

interface TransferPayload {
  fleetId: string;
  unit: string;
  count?: number;
  group?: string;
  first?: LoadingClaim['first'];
}

/**
 * CARGO-1 — a ground lift takes a game HOUR, and that hour lives HERE.
 *
 * It used to live in the playable prototype's memory (`pendingLoads` in `main.ts`,
 * pumped every frame): the order was held for an hour by the TAB, and closing the
 * tab — or merely reconnecting — destroyed it silently, with no troops and no
 * message. At the default `TIME_SCALE=1` that hour is a REAL hour, in a game whose
 * whole premise is "give orders that take hours, then leave". So the rule moved to
 * the only actor that is always awake: the world itself.
 *
 * The lift is a CLAIM, not custody. The units never leave the garrison while the
 * hour runs, which settles by construction every question the client copy answered
 * with a separate rule:
 *
 *  · **nothing is ever in limbo** — no half-loaded troops to give back if the world
 *    changes hands, because they were never taken;
 *  · **they still defend** the world they are standing on, which is the truth;
 *  · **nobody double-draws them** — a second order sees the claim and subtracts it,
 *    and so does the hold's free space (two orders cannot promise one bay);
 *  · **flying away cancels it** — the lift completes only while the fleet is still
 *    docked where it started, so departure is the player's own cancel button and
 *    costs exactly the hour it was going to cost anyway.
 *
 * ONE hour per ORDER, not per unit — the shipped behaviour of the copy this ports
 * (`makeLoads` gave every record the same deadline, whatever the count).
 */
export { LOAD_HOURS };

/** Выгрузка на свой или союзный мир — столько же, сколько погрузка (решение владельца
 *  2026-09-26: «на союзном или своём мире — одинаково с погрузкой по времени»). Модель та
 *  же: заявка, а не опека — войска на борту, пока срок не вышел, и улёт её отменяет. */
export const UNLOAD_HOURS = LOAD_HOURS;

function scheduleLoad(h: HandlerContext, fleet: Fleet, planet: Planet, unit: string, count: number,
  sources: NonNullable<LoadingClaim['sources']>, first?: LoadingClaim['first']): void {
  const doneAt = h.ctx.now + hoursToMs(h.ctx, LOAD_HOURS);
  const claim: LoadingClaim = {
    unit,
    count,
    sources,
    ...(first ? { first } : {}),
    from: planet.id,
    startAt: h.ctx.now,
    doneAt,
  };
  fleet.loading = fleet.loading ?? [];
  fleet.loading.push(claim);
  h.schedule(doneAt, 'army.load.done', { fleetId: fleet.id });
  h.emit('army.loading', {
    fleetId: fleet.id,
    planetId: planet.id,
    unit,
    count,
    owner: fleet.owner,
    doneAt,
  });
}

/** Точка сбора остаётся у кораблей, даже если они слились вдали от своей базы. */
const redirectGroundRally: EventHandler = (event, h) => {
  const p = event.payload as { from: string; into: string; owner: string } | null;
  if (!p?.from || !p.into) return;
  for (const planet of peekValues(h.state.planets)) {
    if (planet.owner === p.owner && planet.groundRally?.fleetId === p.from)
      h.state.planets[planet.id]!.groundRally!.fleetId = p.into;
  }
};

/** Reserve only the new recruits, using the same timed claims as manual loading. */
function loadNewTroops(h: HandlerContext, planet: Planet, unit: string, count: number, modules?: string[],
  snapshot?: { stars: Record<string, number>; rarity: Record<string, string> }): void {
  if (!planet.groundRally?.enabled) return;
  const fleet = h.state.fleets[planet.groundRally.fleetId];
  const def = h.ctx.data.units[unit];
  if (!fleet || fleet.owner !== planet.owner || fleet.location !== planet.id || fleet.movement ||
      fleet.battleId || fleet.assaultLanding || !def || def.domain !== 'ground' ||
      defHasTrait(def, 'immobile') || garrisonUnderAssault(h.state, planet.id)) return;
  const size = def.stats.cargoSize;
  const fit = size > 0 ? Math.floor(fleetHoldFree(h.state, fleet, h.ctx.data) / size) : count;
  if (fit <= 0) return;
  const stack = findHealthyStack(planet.garrison, unit, modules, 0,
    snapshot ? { moduleStars: snapshot.stars, moduleRarity: snapshot.rarity } : undefined);
  if (!stack) return;
  const claims = groundClaims(h.state, planet.id);
  prepareArmyGroups(h.state, planet.garrison, claims, h.ctx.data);
  const group = stack.armyGroup!;
  const take = Math.min(count, fit, armyFreeGroups(planet.garrison, claims).get(group) ?? 0);
  if (take > 0) scheduleLoad(h, fleet, planet, unit, take, [{ group, count: take }]);
}

/**
 * Army — a base module (docs/modulesystem.md). Fleets (ships) and the planetary
 * ground army (tanks / drop-infantry / militia) are separate: ground units sit
 * in a planet's garrison and only travel as a fleet's cargo. This module moves
 * ground units between a planet's garrison and a fleet docked there, bounded by
 * the fleet's transport `cargoCapacity` — so a fleet must include enough hull
 * (or a dropship) to carry an invasion force. The carried army is the landing
 * force a ground assault uses (GDD §7.4).
 *
 * Fail-secure: every check rejects with a stable code and moves nothing.
 */
export const armyModule: GameModule = {
  id: 'army',
  version: '1.6.1',
  setup(api) {
    api.onAction('army.rally', (action, h) => {
      const p = action.payload as { planetId?: unknown; fleetId?: unknown; enabled?: unknown } | null;
      if (typeof p?.planetId !== 'string' || typeof p.fleetId !== 'string' || typeof p.enabled !== 'boolean')
        return h.reject('E_BAD_PAYLOAD');
      const planet = h.state.planets[p.planetId];
      if (!planet || planet.owner !== action.playerId) return h.reject('E_FORBIDDEN');
      if (!p.enabled && planet.groundRally?.fleetId === p.fleetId) {
        planet.groundRally.enabled = false;
        return;
      }
      const fleet = h.state.fleets[p.fleetId];
      if (!fleet || fleet.owner !== action.playerId || fleet.location !== planet.id || fleet.movement)
        return h.reject('E_NO_FLEET');
      planet.groundRally = { fleetId: fleet.id, enabled: p.enabled };
    });
    api.on('fleet.merged', redirectGroundRally);
    api.on('unit.built', (event, h) => {
      const p = event.payload as { planetId: string; owner: string; unit: string; count: number;
        modules?: string[]; moduleSnapshot?: { stars: Record<string, number>; rarity: Record<string, string> } };
      if (typeof p?.planetId !== 'string') return;
      const planet = h.state.planets[p.planetId];
      if (planet && planet.owner === p.owner && p.count > 0)
        loadNewTroops(h, planet, p.unit, p.count, p.modules, p.moduleSnapshot);
    });
    api.on('planet.captured', (event, h) => {
      const p = event.payload as { planetId?: unknown } | null;
      if (typeof p?.planetId !== 'string') return;
      const planet = h.state.planets[p.planetId];
      if (planet) delete planet.groundRally;
    });
    api.onAction('army.prepare', (action, h) => {
      const p = action.payload as { fleetId?: unknown } | undefined;
      if (typeof p?.fleetId !== 'string') return h.reject('E_BAD_PAYLOAD');
      const fleet = requireOwnedIdleFleet(h, p.fleetId, action.playerId);
      const planet = h.state.planets[fleet.location];
      if (!planet) return h.reject('E_NO_PLANET');
      if (planet.owner === action.playerId)
        prepareArmyGroups(h.state, planet.garrison, groundClaims(h.state, planet.id), h.ctx.data);
      prepareArmyGroups(h.state, fleet.landing ?? [], fleet.unloading ?? [], h.ctx.data);
    });
    /** Validates a load/unload order and resolves the fleet, its planet and the
     *  ground unit def, or rejects. */
    const resolve = (action: { playerId: string; payload: unknown }, h: HandlerContext) => {
      const p = action.payload as Partial<TransferPayload>;
      if (typeof p?.fleetId !== 'string' || typeof p?.unit !== 'string') {
        return h.reject('E_BAD_PAYLOAD');
      }
      const count = p.count ?? 1;
      if (!Number.isSafeInteger(count) || count <= 0) {
        return h.reject('E_BAD_PAYLOAD');
      }
      if (
        p.group !== undefined &&
        (typeof p.group !== 'string' || !p.group || p.group.length > 128)
      )
        return h.reject('E_BAD_PAYLOAD');
      const fleet = requireOwnedIdleFleet(h, p.fleetId as string, action.playerId);
      const planet = h.state.planets[fleet.location];
      if (!planet) {
        return h.reject('E_NO_PLANET');
      }
      // Владелец мира здесь НЕ проверяется: у погрузки и высадки правила разные
      // (ALLY-LAND). Каждое действие проверяет своё — см. `army.load` / `army.unload`.
      const def = h.ctx.data.units[p.unit];
      if (!def) {
        return h.reject('E_UNKNOWN_UNIT');
      }
      if (def.domain !== 'ground') {
        return h.reject('E_NOT_GROUND'); // only the ground army is transported as cargo
      }
      return { fleet, planet, def, unit: p.unit, count, group: p.group };
    };

    api.onAction('army.load', (action, h) => {
      const { fleet, planet, def, unit, count, group } = resolve(action, h);
      const first = (action.payload as Partial<TransferPayload>).first;
      if (first !== undefined && first !== 'wounded' && first !== 'healthy')
        return h.reject('E_BAD_PAYLOAD');
      // Поднять можно ТОЛЬКО со своего мира. Союзный гарнизон — не твой ресурс:
      // иначе «помощь» превращалась бы в вывоз чужой обороны.
      if (planet.owner !== action.playerId) {
        return h.reject('E_FORBIDDEN');
      }
      if (defHasTrait(def, 'immobile')) {
        return h.reject('E_IMMOBILE'); // fixed emplacements (e.g. orbital AA) can't be lifted
      }
      // No mid-assault evacuation: while a battle holds this garrison, lifting it
      // onto ships would dodge the resolve (defender escapes unbloodied, attacker
      // wins an empty rock).
      if (garrisonUnderAssault(h.state, planet.id)) {
        return h.reject('E_UNDER_ASSAULT');
      }
      // Поднимается ЛЮБОЙ стек этого типа, раненый тоже (решение владельца 2026-11-02):
      // с тех пор как раны переживают бой, правило «только здоровые» запирало выживших
      // на мире, где нет госпиталя. Здоровье, оснастка и выслуга едут вместе с ними.
      const claims = groundClaims(h.state, planet.id);
      prepareArmyGroups(h.state, planet.garrison, claims, h.ctx.data);
      const sources = selectArmySources(
        planet.garrison,
        armyFreeGroups(planet.garrison, claims),
        unit,
        count,
        group,
        first,
      );
      // Уже обещанное вычитается ОБА раза: из гарнизона (два флота у одного мира не
      // вычерпают одну роту) и из трюма (два заказа подряд не пообещают один отсек).
      if (sources.reduce((n, s) => n + s.count, 0) < count) {
        return h.reject('E_NO_ARMY'); // not that many in the garrison
      }
      // Трюм общий с шаттлами (SHU-5.1): места эскадр на борту и улетевших в вылет
      // заняты так же, как места десанта.
      const free = fleetHoldFree(h.state, fleet, h.ctx.data);
      if (count * def.stats.cargoSize > free) {
        return h.reject('E_NO_CAPACITY'); // not enough transport space aboard
      }
      // Час не проходит здесь: заказ встаёт в мир и созревает событием таймлайна.
      // Привязка к ЗАПЛАНИРОВАННОМУ событию, а не к «сколько прошло с прошлого тика»,
      // — требование детерминизма: иначе момент погрузки зависел бы от того, каким
      // шагом звали `advanceTo` (сервер тикает секундами, тест — часами).
      scheduleLoad(h, fleet, planet, unit, count, sources, first);
    });

    /**
     * Созревшая погрузка. Обрабатываются ВСЕ созревшие заявки флота, а не одна: срок
     * у заявок может совпасть, и тогда лишние срабатывания просто не найдут работы —
     * это дешевле и надёжнее, чем адресовать заявку идентификатором.
     *
     * Условия проверяются ЗАНОВО, теми же, что и на заказе: за час мир мог перейти к
     * другому, гарнизон — поредеть, флот — уйти или ввязаться в бой. Не сошлось —
     * заявка просто снимается: терять нечего, войска всё это время стояли в гарнизоне.
     */
    api.on('army.load.done', (event, h) => {
      const p = event.payload as { fleetId?: string };
      if (typeof p?.fleetId !== 'string') return; // malformed → no-op (fail-secure)
      const fleet = h.state.fleets[p.fleetId];
      if (!fleet?.loading?.length) return;
      const keep: LoadingClaim[] = [];
      for (const claim of fleet.loading) {
        if (claim.doneAt > h.ctx.now) {
          keep.push(claim); // ещё не срок — это чужое срабатывание
          continue;
        }
        const planet = h.state.planets[claim.from];
        const docked = fleet.location === claim.from && !fleet.movement && !fleet.battleId;
        if (!planet || !docked || planet.owner !== fleet.owner) continue;
        if (garrisonUnderAssault(h.state, planet.id)) continue;
        const def = h.ctx.data.units[claim.unit];
        const have = armyClaimCount(planet.garrison, claim);
        if (!def || have <= 0) continue;
        // Берём, сколько ЕСТЬ и сколько влезает: за час гарнизон мог поредеть в бою,
        // а трюм — заполниться соседней заявкой. Частичная погрузка честнее отказа:
        // приказ был «подними столько», и он поднимает столько, сколько осталось.
        // Считаем без заявок до округления свободного места к нулю. После потерь
        // бронь может превышать весь трюм. Места авиации по-прежнему заняты.
        const room = fleetHoldFree(h.state, { ...fleet, loading: [] }, h.ctx.data);
        const size = def.stats.cargoSize;
        const take = Math.min(claim.count, have, size > 0 ? Math.floor(room / size) : claim.count);
        if (take <= 0) continue;
        // `takeFromStacks` делит пул ран пропорционально и копирует оснастку и заслугу,
        // `mergeStacks` не сливает раненый стек со здоровым — раны не размазываются.
        const moved = takeArmySelection(planet.garrison, claim, take);
        planet.garrison = planet.garrison.filter((s) => s.count > 0);
        fleet.landing = mergeStacks(fleet.landing ?? [], moved);
        h.emit('army.loaded', {
          fleetId: fleet.id,
          planetId: planet.id,
          unit: claim.unit,
          count: take,
          owner: fleet.owner,
        });
      }
      if (keep.length) fleet.loading = keep;
      else delete fleet.loading;
    });

    /** Ушёл — значит отменил (правило 5 клиентской копии, теперь правило мира).
     *  Снимается СРАЗУ, а не по сроку: иначе бронь держала бы чужой гарнизон ещё час
     *  после того, как носитель за ним уже не придёт. Выгрузка — так же: десант остался на
     *  борту и улетел вместе с флотом.
     *
     *  AUDM-4: отмена больше не молчит — на каждую снятую заявку `army.load.cancelled`
     *  (и `army.unload.cancelled` на выгрузку). Без него игрок узнавал о ней, только когда
     *  флот прилетал к цели пустым — или, у выгрузки, с десантом, который считал сошедшим. */
    api.on('fleet.departed', (event, h) => {
      const p = event.payload as { fleetId?: string };
      if (typeof p?.fleetId !== 'string') return;
      const fleet = h.state.fleets[p.fleetId];
      if (!fleet) return;
      for (const claim of fleet.loading ?? []) {
        h.emit('army.load.cancelled', {
          fleetId: fleet.id,
          planetId: claim.from,
          unit: claim.unit,
          count: claim.count,
          owner: fleet.owner,
        });
      }
      for (const claim of fleet.unloading ?? []) {
        h.emit('army.unload.cancelled', {
          fleetId: fleet.id,
          planetId: claim.to,
          unit: claim.unit,
          count: claim.count,
          owner: fleet.owner,
        });
      }
      delete fleet.loading;
      delete fleet.unloading;
    });

    api.onAction('army.unload', (action, h) => {
      const { fleet, planet, unit, count, group } = resolve(action, h);
      // ALLY-LAND. Высадиться можно на свой мир, на мир СОЮЗНИКА (коалиция) и на мир
      // того, с кем заключён ОБМЕН КАРТАМИ (MAPSHARE-1) — оба права даны по взаимному
      // согласию, поэтому пускать чужие войска на свою землю никого не заставляют.
      // Мир, с чьим владельцем всего лишь мир/пакт без договора, по-прежнему закрыт.
      if (!mayLand(h, action.playerId, planet.owner, planet.id)) {
        return h.reject('E_FORBIDDEN');
      }
      // Высадка в ИДУЩИЙ наземный бой намеренно НЕ запрещена — в отличие от погрузки.
      // Погрузку запрещает уклонение от размена (защитник уплыл бы небитым), а высадка
      // — это подкрепление, ровно тот сценарий, ради которого союзная высадка и нужна.
      // Механически это корректно: ссылка защитника (`kind: 'garrison'`) адресует мир,
      // а не снимок стеков, поэтому подошедшие войска считаются со следующего раунда.
      // Уже обещанное выгрузкам вычитается: два приказа подряд не высадят одну роту.
      // Высаживается любой стек этого типа, раненый тоже — то же правило, что у погрузки.
      const claims = fleet.unloading ?? [];
      prepareArmyGroups(h.state, fleet.landing ?? [], claims, h.ctx.data);
      const sources = selectArmySources(
        fleet.landing ?? [],
        armyFreeGroups(fleet.landing ?? [], claims),
        unit,
        count,
        group,
      );
      if (sources.reduce((n, s) => n + s.count, 0) < count) {
        return h.reject('E_NO_ARMY'); // not that many aboard
      }
      // Час не проходит здесь, как и у погрузки: заявка встаёт в мир и созревает событием.
      const doneAt = h.ctx.now + hoursToMs(h.ctx, UNLOAD_HOURS);
      const claim: UnloadingClaim = {
        unit,
        count,
        sources,
        to: planet.id,
        startAt: h.ctx.now,
        doneAt,
      };
      (fleet.unloading ??= []).push(claim);
      h.schedule(doneAt, 'army.unload.done', { fleetId: fleet.id });
      h.emit('army.unloading', {
        fleetId: fleet.id,
        planetId: planet.id,
        unit,
        count,
        owner: action.playerId,
        doneAt,
      });
    });

    /**
     * Созревшая выгрузка. Условия — ЗАНОВО, теми же, что на приказе: за час мир мог перейти
     * к другому или перестать быть союзным, флот — уйти или ввязаться в бой. Не сошлось —
     * заявка снимается, десант остаётся на борту.
     */
    api.on('army.unload.done', (event, h) => {
      const p = event.payload as { fleetId?: string };
      if (typeof p?.fleetId !== 'string') return; // malformed → no-op (fail-secure)
      const fleet = h.state.fleets[p.fleetId];
      if (!fleet?.unloading?.length) return;
      const keep: UnloadingClaim[] = [];
      for (const claim of fleet.unloading) {
        if (claim.doneAt > h.ctx.now) {
          keep.push(claim); // ещё не срок — это чужое срабатывание
          continue;
        }
        const planet = h.state.planets[claim.to];
        const docked = fleet.location === claim.to && !fleet.movement && !fleet.battleId;
        if (!planet || !docked || !mayLand(h, fleet.owner, planet.owner, planet.id)) continue;
        const take = Math.min(claim.count, armyClaimCount(fleet.landing ?? [], claim));
        if (take <= 0) continue;
        const moved = takeArmySelection(fleet.landing ?? [], claim, take);
        fleet.landing = (fleet.landing ?? []).filter((s) => s.count > 0);
        planet.garrison = mergeStacks(planet.garrison, moved);
        h.emit('army.unloaded', {
          fleetId: fleet.id,
          planetId: planet.id,
          unit: claim.unit,
          count: take,
          owner: fleet.owner,
        });
      }
      if (keep.length) fleet.unloading = keep;
      else delete fleet.unloading;
    });
  },
};
