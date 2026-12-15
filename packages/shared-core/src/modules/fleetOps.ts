/**
 * Fleet formation — `fleet.launch` (scramble a planet's garrison into a mobile
 * fleet), `fleet.merge` (fuse two co-located idle fleets), `fleet.split` (peel
 * a chosen set of ships off a fleet into a fresh one), and `fleet.engage`
 * (deliberately open fire on a co-located hostile fleet — arrival already
 * auto-resolves a collision via combatModule's own `fleet.arrived` handling;
 * this is the player-issued path for two fleets that are ALREADY sharing a
 * node without having fought, e.g. one arrived in peacetime and war was
 * declared after). The core already builds ships into a planet's garrison
 * (constructionModule) and lets a fleet carry ground troops as cargo
 * (armyModule), but nothing moved a built ship OUT of the garrison — this
 * module closes that gap, the one missing link between "built" and
 * "playable". Was a port of the prototype's proven `fleetLaunchModule`
 * (REFP-10); since CONV-8 that copy is gone and this is the only implementation —
 * the prototype loads this module. Auto-rally (`unit.built` → a built ship joins
 * the world's RALLY fleet, BF-29) stayed behind at CONV-8 because it was a gap in
 * the canon rather than a duplicate; CONV-10 brought it in as its own module
 * (`autoRally.ts`), so a ship now reaches orbit either way. Adapted for the
 * multiplayer server: fleet
 * lookups from untrusted payload use `ownFleet` (own-key, A06/A08 — a poisoned
 * id like `__proto__` reads as no-fleet); `fleet.engage`'s battle creation is
 * self-contained here rather than reusing `combat.ts`'s private `startBattle`
 * (modules don't import each other — invariant #3), and the combat module pulls
 * the bystanders into it through the `battle.pullIn` capability (ATK-3); the prototype's
 * division-carrier re-pointing on merge is dropped — the canonical core has
 * no division/army-carrier concept (that's prototype-only state,
 * `docs/backlog.md` REFP-13). Hero re-pointing on merge IS kept: heroes are
 * core state (`state.heroes`, `heroModule`).
 */
import type { GameModule, HandlerContext } from '../kernel/module';
import type { Battle, Fleet, UnitStack } from '../state/gameState';
import { hoursToMs, type Action } from '../action/types';
import { defHasTrait } from '../data/traits';
import { heroByFleet } from '../state/heroes';
import { combatantKey, shipsEngaged } from '../state/battle';
import { orderBattleAttack } from '../util/battleClocks';
import { isHostile, ownFleet } from '../util/combat';
import { fleetForOrder, garrisonUnderAssault, nextFleetSeq } from '../util/fleet';
import { sumUnitStat, takeFromStacks, loadoutKey } from '../util/stacks';
import { emplacedFleet, fuseFleets, inheritFleetClocks } from '../util/fleetMerge';
import { hangarSize, strikesReserved, aircraftLoadingPlaces } from '../state/shuttle';
import { isMineFleet, isMissileFleet } from '../state/minefields';
import { isVisibleTo } from '../state/visibility';
import type { BattlePullIn } from './combat';

/** Split selection addresses a hull and optional loadout; hero identity is checked separately. */
function splitMatches(stack: UnitStack, unit: string, modules?: readonly string[]): boolean {
  return stack.unit === unit &&
    (modules === undefined || loadoutKey(stack.modules) === loadoutKey(modules));
}

function engageDuringBattle(h: HandlerContext, action: Action, fleet: Fleet, target: Fleet): void {
  if (!fleet.battleId || fleet.battleId !== target.battleId || !shipsEngaged(h.state, target))
    return h.reject('E_IN_BATTLE');
  const side = combatantKey({ kind: 'fleet', fleetId: fleet.id });
  orderBattleAttack({ ...action, payload: { battleId: fleet.battleId, side } }, h);
}

export const fleetOpsModule: GameModule = {
  id: 'fleet-ops',
  // 1.3.0: неподвижный отряд не сливается и не делится (находка Codex на #1393).
  // 1.4.0: атака мины — подрыв по атакующему, мина сама не атакует (SM-3.6).
  // 1.5.0: флот на высадке штурмом не сливается (замечание Codex на #1409).
  // 1.6.0: слияние, приостановленное высадкой, созревает по её концу (замечание Codex на #1415).
  // 1.8.0: бой «Атаки» втягивает ждавших у мира, «Атака» по дерущейся цели вступает в её бой
  // (ATK-3).
  // 1.9.0: «разминулись» решает прибытие — конец боя или высадки не снимает намерение
  // слияния с догоняющего в пути (ревью #1417).
  // 1.10.0: «Атака» по ракете — отказ `E_NO_FLEET`, как по несуществующему флоту (SM-3.7b);
  //         чужая ракета в поле атакующего, слияния и раскола — тот же `E_NO_FLEET`.
  // 1.11.0: чужой флот в слиянии, расколе и «Атаке» — `E_NO_FLEET`, а не `E_FORBIDDEN`:
  //         разница кодов подтверждала перебором id флот, скрытый туманом (A06).
  // 1.12.0: невидимая атакующему цель «Атаки» — `E_NO_FLEET`, как несуществующая (A06).
  // 1.13.0: раскол, чьи записи «любой лоадаут» и «этот лоадаут» вместе просят больше
  //         кораблей, чем есть, — `E_NOT_ENOUGH`: трюм уходящей половины больше не
  //         считается по одному корпусу дважды.
  // 1.14.0: высадка, отменённая вылетом (`assault.cancelled`), тоже решает слияние, которое
  //         она приостановила.
  // 1.14.1: merged fleets retain bombardment, its reload clock and auto-assault.
  // 1.15.1: раскол и слияние сохраняют часы кораблей (задержку щитов, перезарядку ПРО,
  //         срыв поля); из двух сроков залпа обстрела остаётся поздний.
  version: '1.16.0',
  setup(api) {
    // Scramble a planet's garrison into a mobile fleet: ships → fleet.units,
    // liftable ground troops → fleet.landing (bounded by the ships' summed
    // cargoCapacity, the same bound army.load enforces). Immobile emplacements
    // (e.g. orbital AA) can't be lifted — they stay in the garrison.
    api.onAction('fleet.launch', (action, h) => {
      const payload = action.payload as { planetId?: string };
      if (typeof payload?.planetId !== 'string') {
        return h.reject('E_BAD_PAYLOAD');
      }
      const planet = h.state.planets[payload.planetId];
      if (!planet) {
        return h.reject('E_NO_PLANET');
      }
      if (planet.owner !== action.playerId) {
        return h.reject('E_FORBIDDEN');
      }
      if (planet.garrison.length === 0) {
        return h.reject('E_EMPTY_GARRISON');
      }
      // No mid-assault evacuation: while a battle holds this garrison, scrambling
      // it onto ships would dodge the resolve — same lock as army.load.
      if (garrisonUnderAssault(h.state, planet.id)) {
        return h.reject('E_UNDER_ASSAULT');
      }
      const units = planet.garrison.filter(
        (s) => h.ctx.data.units[s.unit]?.domain !== 'ground',
      );
      const liftable = planet.garrison.filter(
        (s) =>
          h.ctx.data.units[s.unit]?.domain === 'ground' &&
          !defHasTrait(h.ctx.data.units[s.unit], 'immobile'),
      );
      if (units.length === 0) {
        return h.reject('E_NO_SHIPS'); // need at least one ship to form a fleet
      }
      let free = sumUnitStat(units, h.ctx.data, 'cargoCapacity');
      const landing: UnitStack[] = [];
      const stayBehind: UnitStack[] = [];
      for (const s of liftable) {
        const size = h.ctx.data.units[s.unit]?.stats.cargoSize ?? 1;
        const take = size > 0 ? Math.min(s.count, Math.floor(free / size)) : s.count;
        if (take > 0) {
          landing.push({ unit: s.unit, count: take });
          free -= take * size;
        }
        if (take < s.count) stayBehind.push({ unit: s.unit, count: s.count - take });
      }
      const seq = nextFleetSeq(h.state);
      const id = `fleet:${action.playerId}:${h.ctx.now}:${seq}`;
      h.state.fleets[id] = {
        id,
        owner: action.playerId,
        location: planet.id,
        movement: null,
        units: units.map((s) => ({ ...s })),
        landing,
        traits: [],
        battleId: null,
      };
      planet.garrison = planet.garrison
        .filter((s) => h.ctx.data.units[s.unit]?.traits.includes('immobile'))
        .concat(stayBehind);
      h.emit('fleet.launched', { fleetId: id, planetId: planet.id, owner: action.playerId });
    });

    /** Можно ли сплавить эту пару ПРЯМО СЕЙЧАС (оба стоят, свободны, в одном узле). */
    const fusable = (from: Fleet, into: Fleet): boolean =>
      !from.battleId &&
      !into.battleId &&
      !from.movement &&
      !into.movement &&
      !!from.location &&
      from.location === into.location;

    // Fuse `from` into `into` when both are docked, idle and share a location.
    // Если догоняющий УЖЕ ЛЕТИТ в узел цели — приказ не отбивается, а встаёт
    // НАМЕРЕНИЕМ (`mergeInto`) и созревает на прилёте (MRG-1). Раньше вторую половину
    // такого приказа держал клиент в памяти вкладки и досылал `fleet.merge` покадрово:
    // закрыл вкладку — флот долетал и не сливался, приказ исполнялся наполовину.
    api.onAction('fleet.merge', (action, h) => {
      const payload = action.payload as { from?: string; into?: string };
      if (typeof payload?.from !== 'string' || typeof payload?.into !== 'string') {
        return h.reject('E_BAD_PAYLOAD');
      }
      if (payload.from === payload.into) {
        return h.reject('E_SAME_FLEET');
      }
      const from = fleetForOrder(h.state, payload.from, action.playerId, h.ctx.data);
      const into = fleetForOrder(h.state, payload.into, action.playerId, h.ctx.data);
      // Чужой флот — тот же отказ, что несуществующий: иначе разница E_NO_FLEET/E_FORBIDDEN
      // подтвердила бы перебором id флот, скрытый туманом (A06, как у `combat.retreat`).
      if (!from || !into || from.owner !== action.playerId || into.owner !== action.playerId) {
        return h.reject('E_NO_FLEET');
      }
      if (from.battleId || into.battleId) {
        return h.reject('E_IN_BATTLE');
      }
      // ВЫСАДКА ЗАМОРАЖИВАЕТ ТРЮМ (замечание Codex на #1409). Заявка высадки помнит, СКОЛЬКО
      // десанта сойдёт, а не каким он был: слияние усредняет заслугу стеков одной выслуги
      // (`mergeStacks`), и ветераны, влитые после начала высадки, сходили бы на землю
      // долей своей заслуги в заявленных бойцах. Флот на высадке не сливается ни в одну
      // сторону, пока десант не сошёл или высадку не сорвали.
      if (from.assaultLanding || into.assaultLanding) {
        return h.reject('E_FLEET_BUSY');
      }
      if (emplacedFleet(h, from) || emplacedFleet(h, into)) {
        return h.reject('E_EMPLACEMENT');
      }
      const flyingTo = from.movement
        ? (from.movement.destination ?? from.movement.to)
        : null;
      const chasing =
        !!flyingTo && !into.movement && !!into.location && into.location === flyingTo;
      if (!fusable(from, into) && !chasing) {
        return h.reject('E_NOT_COLOCATED');
      }
      // Каждый герой ведёт СВОЙ флот (резолюция владельца 2026-09-08, «как в HoMM»):
      // в одном флоте не больше одного героя. Забрать безгеройский флот герою можно —
      // это обычное усиление армии; слить ДВА геройских нельзя.
      //
      // Гейт стоит здесь не для красоты правила. Без него инвариант держался бы только
      // на развёртывании, а `fleet.merge` — рядовое действие, доступное любому игроку, —
      // сводил бы двух героев в один флот, и код ниже честно перенацеливал бы `fleetId`
      // обоим. После этого `heroByFleet` возвращает одного из двух, и смерть флота
      // приписывается не тому герою. С этим гейтом «один герой на флот» верно ПО
      // ПОСТРОЕНИЮ, а не по внимательности вызывающего.
      if (heroByFleet(h.state, payload.from) && heroByFleet(h.state, payload.into)) {
        return h.reject('E_TWO_HEROES');
      }
      if (chasing) {
        // Ещё в пути — приказ ЖДЁТ в мире. Гейты выше (свой, не в бою, не два героя)
        // спрошены уже сейчас: отказ обязан прийти на ЗАКАЗЕ, а не через часы полёта.
        from.mergeInto = into.id;
        h.emit('fleet.merge.pending', {
          from: payload.from,
          into: payload.into,
          owner: action.playerId,
          at: flyingTo,
        });
        return;
      }
      fuseFleets(h, payload.from, payload.into, action.playerId);
    });

    /**
     * Созревшее намерение слияния (MRG-1). Смотрим на ОБЕ стороны прилёта: сойтись
     * могут и потому, что долетел догоняющий, и потому, что вернулась цель.
     *
     * Не сошлось — намерение снимается, а не висит вечно: цель ушла дальше или её уже
     * нет, и «догонять» здесь было бы новым приказом на движение, которого игрок не
     * отдавал. Живой бой намерение НЕ снимает: `fusable` его просто не пропустит, а
     * после боя уцелевшие, скорее всего, всё ещё рядом.
     *
     * «Разминулись» решает ПРИБЫТИЕ (`conclusive`). Конец боя или высадки застаёт
     * догоняющего ещё в пути — цель отбилась раньше, чем он долетел, или его самого
     * перехватили на дороге, и после боя он летит дальше. Это ещё не промах: на таких
     * поводах сливается только то, что уже стоит вместе, а намерение летящего ждёт
     * прилёта (замечание Codex на #1417). Не летящего и не стоящего рядом — снимается:
     * его прилёта не будет (#1418).
     */
    const settleMerges = (fleetId: unknown, h: HandlerContext, conclusive: boolean): void => {
      if (typeof fleetId !== 'string') return;
      const arrived = h.state.fleets[fleetId];
      if (!arrived) return;
      // Пары «кто с кем» — прилетевший со своей целью и все, кто ждал ЭТОГО прилёта.
      const pairs: Array<[string, string]> = [];
      if (typeof arrived.mergeInto === 'string') pairs.push([arrived.id, arrived.mergeInto]);
      for (const id of Object.keys(h.state.fleets).sort()) {
        const f = h.state.fleets[id];
        if (f && f.id !== arrived.id && f.mergeInto === arrived.id) pairs.push([f.id, arrived.id]);
      }
      for (const [fromId, intoId] of pairs) {
        const from = h.state.fleets[fromId];
        const into = h.state.fleets[intoId];
        if (!from) continue;
        if (from.battleId) continue; // бой ПРИОСТАНАВЛИВАЕТ, а не отменяет
        if (!into || into.owner !== from.owner) {
          delete from.mergeInto; // цели больше нет — сливать не с чем
          continue;
        }
        if (into.battleId) continue;
        // Высадка приостанавливает намерение, как бой: трюм заморожен до её конца (см. приказ).
        if (from.assaultLanding || into.assaultLanding) continue;
        if (!fusable(from, into)) {
          // Разминулись. На прибытии это ясно сразу; на конце боя или высадки — только если
          // догоняющий больше никуда не летит (ничья на дороге сняла его марш, `settleMarch`):
          // прилёта, который решил бы иначе, уже не будет (замечание Codex на #1418).
          if (conclusive || !from.movement) delete from.mergeInto;
          continue;
        }
        if (heroByFleet(h.state, fromId) && heroByFleet(h.state, intoId)) {
          delete from.mergeInto; // «один герой на флот» — правило то же, что на заказе
          continue;
        }
        if (emplacedFleet(h, from) || emplacedFleet(h, into)) {
          delete from.mergeInto; // орудия с флотом не сливаются — то же правило, что на заказе
          continue;
        }
        delete from.mergeInto;
        fuseFleets(h, fromId, intoId, from.owner);
      }
    };
    const fleetOf = (event: { payload: unknown }): unknown => (event.payload as { fleetId?: unknown })?.fleetId;
    api.on('fleet.arrived', (event, h) => settleMerges(fleetOf(event), h, true));
    // Высадка кончилась (сошла, снялась по сроку, сорвана или отменена вылетом) — намерение, которое она
    // приостановила, созревает сейчас: нового прибытия у стоящих рядом флотов не будет
    // (замечание Codex на #1415). `combat` идёт в манифесте раньше, поэтому к этому
    // обработчику высадка по сроку уже снята.
    api.on('assault.landed', (event, h) => settleMerges(fleetOf(event), h, false));
    api.on('assault.interrupted', (event, h) => settleMerges(fleetOf(event), h, false));
    api.on('assault.cancelled', (event, h) => settleMerges(fleetOf(event), h, false));
    // Бой кончился — намерения, которые он приостановил, созревают сейчас. Прерванный
    // штурм вступает в бой раньше, чем `assault.interrupted` дойдёт сюда (`combat` идёт в
    // манифесте раньше), и без этого повтора `mergeInto` висел бы вечно (замечание Codex
    // на #1416).
    api.on('battle.resolved', (event, h) => {
      const p = event.payload as { fleets?: unknown };
      if (!Array.isArray(p?.fleets)) return;
      for (const fleetId of p.fleets) settleMerges(fleetId, h, false);
    });

    // Peel a chosen set of ships off a fleet that is not in battle into a fresh fleet
    // at the same place: the same sector (same orbit), the same point of a lane, or the
    // same leg of a journey. Must keep ≥1 ship behind and move ≥1 out.
    //
    // FSPLIT-1/2 (заказ владельца): раскол адресует СТЕК, а не тип, и делит трюм.
    //   · `take[i].modules` сужает отбор до одного лоадаута — без него «два крейсера»
    //     двусмысленно, как только один корпус летает и фиттованным, и голым, а
    //     `takeFromStacks` брала первый попавшийся стек. Поле необязательное: без него
    //     поведение прежнее (любой лоадаут), и старые вызовы — бот, `shuttleTake` —
    //     работают как работали.
    //   · `takeLanding` уводит часть десанта с новым флотом. Раньше он ВСЕГДА оставался
    //     у исходного, и разделить десант можно было только через планету (выгрузить и
    //     загрузить заново), чего в полёте нет вовсе.
    api.onAction('fleet.split', (action, h) => {
      const payload = action.payload as {
        fleetId?: string;
        take?: Array<{ unit?: string; count?: number; modules?: unknown }>;
        takeLanding?: Array<{ unit?: string; count?: number }>;
      };
      if (typeof payload?.fleetId !== 'string' || !Array.isArray(payload.take)) {
        return h.reject('E_BAD_PAYLOAD');
      }
      if (payload.takeLanding !== undefined && !Array.isArray(payload.takeLanding)) {
        return h.reject('E_BAD_PAYLOAD');
      }
      const fleet = fleetForOrder(h.state, payload.fleetId, action.playerId, h.ctx.data);
      // Чужой флот — как несуществующий (A06, см. `fleet.merge`).
      if (!fleet || fleet.owner !== action.playerId) {
        return h.reject('E_NO_FLEET');
      }
      if (fleet.battleId) {
        return h.reject('E_IN_BATTLE');
      }
      if (emplacedFleet(h, fleet)) {
        return h.reject('E_EMPLACEMENT');
      }
      // В пути и на линии делить МОЖНО (замечание владельца 2026-09-25: «флот делить можно
      // в любой момент»): отделённая часть продолжает тот же участок курса — ниже.
      // Ключ отбора — «юнит + лоадаут»: два стека одного корпуса с разной начинкой
      // адресуются по отдельности, а запись без `modules` берёт по-старому, любой.
      const want = new Map<string, { unit: string; modules?: string[]; count: number }>();
      for (const t of payload.take) {
        if (typeof t?.unit !== 'string' || typeof t?.count !== 'number' || t.count <= 0) {
          return h.reject('E_BAD_PAYLOAD');
        }
        let modules: string[] | undefined;
        if (t.modules !== undefined) {
          if (!Array.isArray(t.modules) || t.modules.some((m) => typeof m !== 'string')) {
            return h.reject('E_BAD_PAYLOAD');
          }
          modules = t.modules as string[];
        }
        // The hero flagship can't be peeled off by a split: the hero ENTITY is
        // bound to the source fleet by fleetId, and moving its UNIT without the
        // entity would orphan the binding.
        if (h.ctx.data.units[t.unit]?.traits.includes('hero')) {
          return h.reject('E_HERO_UNIT');
        }
        const key = `${t.unit}\u0000${modules === undefined ? '*' : loadoutKey(modules)}`;
        const prev = want.get(key);
        const count = (prev?.count ?? 0) + Math.floor(t.count);
        want.set(key, { unit: t.unit, ...(modules ? { modules } : {}), count });
      }
      const have = (unit: string, modules?: readonly string[]) =>
        fleet.units
          .filter(st => !st.heroId && splitMatches(st, unit, modules))
          .reduce((a, st) => a + st.count, 0);
      let takeTotal = 0;
      for (const w of want.values()) {
        if (w.count > have(w.unit, w.modules)) {
          const touchesHero = fleet.units.some(st => st.heroId && splitMatches(st, w.unit, w.modules));
          return h.reject(touchesHero ? 'E_HERO_UNIT' : 'E_NOT_ENOUGH');
        }
        takeTotal += w.count;
      }
      const shipsTotal = fleet.units.reduce((a, st) => a + st.count, 0);
      if (takeTotal <= 0) {
        return h.reject('E_SPLIT_EMPTY');
      }
      if (takeTotal >= shipsTotal) {
        return h.reject('E_SPLIT_ALL'); // must leave at least one ship behind
      }
      // Заказ трюма разбирается ДО того, как что-либо сдвинуто: раскол — одно
      // действие, и половинчатый исход (корабли ушли, десант нет) был бы хуже отказа.
      const wantLanding = new Map<string, number>();
      for (const t of payload.takeLanding ?? []) {
        if (typeof t?.unit !== 'string' || typeof t?.count !== 'number' || t.count <= 0) {
          return h.reject('E_BAD_PAYLOAD');
        }
        wantLanding.set(t.unit, (wantLanding.get(t.unit) ?? 0) + Math.floor(t.count));
      }
      const landing = fleet.landing ?? [];
      for (const [unit, n] of wantLanding) {
        const aboard = landing.filter((st) => st.unit === unit).reduce((a, st) => a + st.count, 0);
        if (n > aboard) return h.reject('E_NO_ARMY');
      }
      // Обе половины обязаны увезти свой десант: вместимость даёт КОРПУС, поэтому увод
      // транспортов без войск — такой же перегруз, как заказ войск без транспортов.
      // Считается до мутации, по будущим составам (`army.load` энфорсит ровно это же).
      const cargoOf = (stacks: readonly UnitStack[]) => sumUnitStat(stacks, h.ctx.data, 'cargoSize');
      const capacityOf = (stacks: readonly UnitStack[]) =>
        sumUnitStat(stacks, h.ctx.data, 'cargoCapacity');
      const takenShipsPreview: UnitStack[] = [];
      for (const w of want.values()) {
        takenShipsPreview.push({ unit: w.unit, count: w.count, ...(w.modules ? { modules: w.modules } : {}) });
      }
      const takenLandingPreview: UnitStack[] = [...wantLanding].map(([unit, count]) => ({
        unit,
        count,
      }));
      const keptShipsPreview: UnitStack[] = fleet.units.map((st) => ({ ...st }));
      for (const w of want.values()) {
        let left = w.count;
        for (const st of keptShipsPreview) {
          if (left <= 0) break;
          if (st.heroId || !splitMatches(st, w.unit, w.modules)) continue;
          const move = Math.min(st.count, left);
          st.count -= move;
          left -= move;
        }
        // Записи «любой лоадаут» и «этот лоадаут» могут указывать на одни корабли: каждая
        // по отдельности проходит проверку наличия выше, но вместе их не хватает. Без этого
        // отказа превью трюма считало бы один корпус дважды.
        if (left > 0) return h.reject('E_NOT_ENOUGH');
      }
      const keptLandingPreview: UnitStack[] = landing.map((st) => ({ ...st }));
      for (const [unit, n] of wantLanding) {
        let left = n;
        for (const st of keptLandingPreview) {
          if (left <= 0) break;
          if (st.unit !== unit) continue;
          const move = Math.min(st.count, left);
          st.count -= move;
          left -= move;
        }
      }
      if (cargoOf(takenLandingPreview) > capacityOf(takenShipsPreview)) {
        return h.reject('E_NO_CAPACITY');
      }
      // Шаттлы едут в том же трюме (SHU-5.1) и остаются с флотом, который сохраняет
      // имя, — вместе с местами эскадр, ушедших в вылет: садиться они будут сюда же.
      const keptShuttles =
        hangarSize(fleet, h.ctx.data) + strikesReserved(h.state, fleet.id, h.ctx.data) + aircraftLoadingPlaces(fleet);
      if (cargoOf(keptLandingPreview) + keptShuttles > capacityOf(keptShipsPreview)) {
        return h.reject('E_NO_CAPACITY');
      }

      let taken: UnitStack[] = [];
      for (const w of want.values()) {
        taken = taken.concat(takeFromStacks(fleet.units.filter(st => !st.heroId), w.unit, w.count, w.modules));
      }
      fleet.units = fleet.units.filter((st) => st.count > 0);
      let takenLanding: UnitStack[] = [];
      if (wantLanding.size > 0) {
        for (const [unit, n] of wantLanding) {
          takenLanding = takenLanding.concat(takeFromStacks(landing, unit, n));
        }
        fleet.landing = landing.filter((st) => st.count > 0);
      }
      const seq = nextFleetSeq(h.state);
      const id = `fleet:${action.playerId}:${h.ctx.now}:${seq}`;
      // ЗДЕСЬ БЫЛА ветка «крыло» (SQ-1.1): отделённым челнокам выставлялся `homeBase`,
      // и это включало им полёт мимо графа линий. Снята в SHU-2.2 вместе с полем: с
      // SHU-1.1 челнок живёт в ангаре и в `Fleet.units` не попадает ниоткуда (правило 5
      // в `shuttleHangar.test.ts`), поэтому отделять было нечего — ветка не срабатывала
      // ни разу. Отделение обычных кораблей она не касалась и не касается.
      // В пути отделённая часть получает копию ТЕКУЩЕГО участка и своё прибытие, а
      // модуль движения по событию `fleet.split` пересчитывает остаток участка у обеих
      // половин по их новой скорости (замечание владельца 2026-09-29): ушёл тихоход —
      // остальные больше его не ждут. Стоявший на линии флот делится на той же точке линии.
      const movement = fleet.movement
        ? {
            ...fleet.movement,
            ...(fleet.movement.path ? { path: [...fleet.movement.path] } : {}),
          }
        : null;
      h.state.fleets[id] = {
        id,
        owner: action.playerId,
        location: fleet.location,
        movement,
        units: taken,
        landing: takenLanding,
        traits: [],
        battleId: null,
        ...(fleet.edge ? { edge: { ...fleet.edge } } : {}),
        ...(fleet.orbit ? { orbit: fleet.orbit } : {}),
      };
      inheritFleetClocks(h, h.state.fleets[id]!, fleet);
      if (movement) {
        h.schedule(movement.arrivesAt, 'fleet.arrival', {
          fleetId: id,
          departedAt: movement.departedAt,
          arrivesAt: movement.arrivesAt,
        });
        // Тот же сигнал, что у начала участка: модули перехвата на линиях узнают о новом флоте.
        h.emit('fleet.leg', { fleetId: id });
      }
      h.emit('fleet.split', {
        from: payload.fleetId,
        to: id,
        owner: action.playerId,
        at: fleet.location,
      });
    });

    // Deliberately open fire on a co-located hostile fleet.
    api.onAction('fleet.engage', (action, h) => {
      const payload = action.payload as { fleetId?: string; targetId?: string };
      if (typeof payload?.fleetId !== 'string' || typeof payload?.targetId !== 'string') {
        return h.reject('E_BAD_PAYLOAD');
      }
      if (payload.fleetId === payload.targetId) {
        return h.reject('E_SAME_FLEET');
      }
      const f = fleetForOrder(h.state, payload.fleetId, action.playerId, h.ctx.data);
      const target = ownFleet(h.state, payload.targetId);
      // Ракету корабли не бьют (решение владельца 2026-10-06, SM-3.7b), а её id предсказуем:
      // цель-ракета — тот же отказ, что несуществующий флот, иначе код отказа выдал бы пуск,
      // скрытый туманом (замечание Codex на #1503).
      // Свой флот чужим не подменить: чужой — как несуществующий (A06, см. `fleet.merge`).
      if (!f || f.owner !== action.playerId || !target || isMissileFleet(target, h.ctx.data)) {
        return h.reject('E_NO_FLEET');
      }
      // Цель, которой атакующий не видит, — тот же отказ, что несуществующая: иначе
      // `E_NOT_HOSTILE`/`E_NOT_COLOCATED` подтверждали бы перебором id флот за туманом.
      // Цель на том же узле стоит прямо перед атакующим и видна всегда — для неё туман
      // не считается, и честную атаку правило не задевает.
      const besideUs = f.location !== null && f.location === target.location;
      if (!besideUs && !isVisibleTo(h.state, action.playerId, { fleetId: target.id }, h.ctx.data)) {
        return h.reject('E_NO_FLEET');
      }
      if (!isHostile(h, f.owner, target.owner)) {
        return h.reject('E_NOT_HOSTILE');
      }
      if (!f.units.some((s) => s.count > 0) || !target.units.some((s) => s.count > 0)) {
        return h.reject('E_NO_FLEET'); // ghosts can't fight — no empty-side battles
      }
      // ASSAULT-1: флот, чей десант дерётся на земле, для орбитального боя свободен —
      // то же правило, что у автосцепки на прибытии (`shipsEngaged`).
      if (shipsEngaged(h.state, f)) return engageDuringBattle(h, action, f, target);
      if (!f.location || f.movement || target.movement || f.location !== target.location) {
        return h.reject('E_NOT_COLOCATED');
      }
      // Мина не атакует; атаковать мину — значит сойтись с ней вплотную: подрыв по
      // атакующему, без боя (решение владельца 2026-09-30, SM-3.6). Разбирает `minefield`.
      if (isMineFleet(f, h.ctx.data)) return h.reject('E_MINE_PASSIVE');
      if (isMineFleet(target, h.ctx.data)) {
        h.emit('mine.contact', { fleetId: f.id, mines: [target.id], at: f.location, owner: f.owner });
        return;
      }
      // ATK-3: бой у мира втягивает ждавших рядом (S3, MSB-3) — и бой «Атаки» тоже, как бой
      // прибытия. Втягивает модуль боя; без него втягивать некому.
      const pullIn = h.capability<BattlePullIn>('battle.pullIn');
      // Цель уже дерётся у этого мира — «Атака» вступает в её бой, как вступил бы прибывший:
      // идущий бой важнее новой дуэли. Вступить некуда — прежний отказ.
      if (shipsEngaged(h.state, target)) {
        pullIn?.(f.location, h, f.id);
        if (!shipsEngaged(h.state, f)) return h.reject('E_IN_BATTLE');
        return;
      }
      const battleId = `battle:${h.state.battleSeq++}`;
      // Round cadence mirrors combatModule's own: one round per GAME hour
      // (÷timeScale on the wall clock), with nextRoundAt stamped for the HUD timer.
      const roundAt = h.ctx.now + hoursToMs(h.ctx, 1);
      const battle: Battle = {
        id: battleId,
        location: f.location,
        phase: 'orbital',
        sides: [
          { ref: { kind: 'fleet', fleetId: f.id }, owner: f.owner, role: 'attacker', stance: 'attack',
            attackStartedAt: h.ctx.now, nextAttackAt: roundAt },
          { ref: { kind: 'fleet', fleetId: target.id }, owner: target.owner, role: 'defender', stance: 'defense' },
        ],
        round: 0,
        nextRoundAt: roundAt,
      };
      h.state.battles[battleId] = battle;
      f.battleId = battleId;
      f.movement = null;
      target.battleId = battleId;
      target.movement = null;
      h.schedule(roundAt, 'combat.tick', { battleId });
      h.emit('battle.started', {
        battleId,
        location: f.location,
        phase: 'orbital',
        attacker: f.owner,
        defender: target.owner,
      });
      pullIn?.(f.location, h);
    });
  },
};
