import { spendVolley } from '../util/overflow';
import { fleetLineShare } from '../util/battleLine';
import type { UnitStack } from './gameState';
import type { GameData } from '../data/schemas';
import { damageByClass, damageUnits, MAX_COMBAT_ROUNDS, stackHull } from '../util/combat';
import { splitDealt, targetedVolley } from '../util/groundTargets';
import { combatSequence } from '../util/combatSequence';
import { effectiveStats } from '../util/loadout';
import { deepClone } from '../util/clone';
import { MS_PER_HOUR } from '../util/time';
import { divertFortressDamage } from '../util/fortressDamage';
import type { Planet } from './gameState';
import { refreshFortressBody } from './fortress';

/**
 * Combat preview — «если атакую — что будет?» (ONB-6 / G4, onboarding-roadmap §ONB-6).
 *
 * A PURE what-if over the combat module's own round engine: the same sequential
 * exchange — aggressor fires `attack`, the standing side answers with `defense` — the
 * same echelon damage model (`damageUnits`: 50/30/20, equal shares inside each line,
 * ablative shields first, whole units lost as pools drop), the same stalemate
 * valve. Inputs are never mutated (the sim runs on deep clones); no bus, no
 * schedule, no RNG — combat resolution is fully deterministic.
 *
 * It is a FORECAST, not an oracle (the spec's bar is sign-agreement, not
 * equality): the live battle additionally pipes each round through the
 * `combat.damage` hook — terrain, planet type, standing fortifications, faction
 * and technology passives, hero auras. Those are deliberately NOT folded in:
 * a module-faithful preview would need the match kernel, and — worse — would
 * leak the ENEMY's hidden bonuses (their researched techs, faction passives,
 * hero fittings) through the predicted numbers. The base model reads only unit
 * compositions, which is exactly what the viewer legitimately sees; when hidden
 * bonuses flip a close fight, that is the fog of war doing its job.
 *
 * Fog discipline is the CALLER's: feed it sides the viewer legitimately knows
 * (own units vs an identified world's garrison / an identified fleet; a client
 * naturally holds only the fog-projected state, so this is structural there).
 */

/** One side's forecast: what's left and what it cost. */
export interface BattlePreviewSide {
  /** Surviving stacks (count > 0) at the forecast's end. */
  survivors: UnitStack[];
  /** Units lost, aggregated per unit id. */
  losses: UnitStack[];
  /** Share of this side's HULL the forecast says it loses, in [0,1] — the
   *  «ответный урон» number a commit-or-retreat rule thresholds on (ST-3.1).
   *  Measured on hull pools ({@link hullPool}): a wing ground down to 1% hp
   *  reads as ~1, where a whole-units count would read ~0. An empty side is 0
   *  (nothing to lose) — callers gate on emptiness separately. */
  damageFraction: number;
}

/** Current HULL pool of a stack list: Σ per-stack residual `hp` (a battle-worn
 *  stack keeps its partial pool), or full `count × effective hp` when healthy.
 *  The per-stack arithmetic IS `damageUnits`' own (`stackHull`, one shared
 *  copy), so a fraction of this pool is a fraction of what the damage model
 *  actually chews through. Shields are deliberately EXCLUDED: they regenerate
 *  between engagements, so only lasting hull damage counts. */
export function hullPool(units: readonly UnitStack[], data: GameData): number {
  let total = 0;
  for (const s of units) {
    const def = data.units[s.unit];
    if (!def || s.count <= 0) continue;
    total += stackHull(s, effectiveStats(def, s, data).hp).pool;
  }
  return total;
}

/** The forecast: winner (by the combat module's rule — the side left standing;
 *  both dead or the 240-round valve → `stalemate`), rounds fought, both sides. */
export interface BattlePreview {
  outcome: 'attacker' | 'defender' | 'stalemate';
  roundsEst: number;
  attacker: BattlePreviewSide;
  defender: BattlePreviewSide;
}

const alive = (units: UnitStack[]): boolean => units.some((s) => s.count > 0);

/** Losses = per-unit difference between the input and the surviving counts.
 *  Insertion order of the input pins the output order (deterministic). */
function lossesOf(before: readonly UnitStack[], after: UnitStack[]): UnitStack[] {
  const beforeN = new Map<string, number>();
  for (const s of before) beforeN.set(s.unit, (beforeN.get(s.unit) ?? 0) + s.count);
  const afterN = new Map<string, number>();
  for (const s of after) afterN.set(s.unit, (afterN.get(s.unit) ?? 0) + s.count);
  const out: UnitStack[] = [];
  for (const [unit, n] of beforeN) {
    const lost = n - (afterN.get(unit) ?? 0);
    if (lost > 0) out.push({ unit, count: lost });
  }
  return out;
}

/** Одна сторона в многостороннем прогнозе: чем она бьёт и кому враждебна. */
export interface PreviewSideInput {
  units: readonly UnitStack[];
  /** Known internal systems of this fortress body, if the side is a fortress. */
  fortress?: Planet;
  /** Текущий режим огня; обычные роли следующего звена назначаются заново. */
  role: 'attacker' | 'defender';
  /** Explicit fire order (false means return fire only) that survives relinking; a captured garrison is new. */
  attackOrdered?: boolean;
  /** Known personal deadline, in the same milliseconds as PreviewClock.now. */
  nextAttackAt?: number;
  /** Владелец — нужен только чтобы спросить вражду; для безымянной дуэли не нужен. */
  owner?: string | null;
  /** Порядок пересцепки после гибели: живой бой обходит выживших флоты по id. Ключи — у
   *  всех сторон или ни у одной; без них порядок — порядок входа. */
  key?: string;
  /** Сторона держит мир — гарнизон наземного боя. Есть такая сторона — бой наземный: она
   *  обороняется в каждом звене, а выжившие между звеньями отдыхают (см. {@link previewSides}). */
  holds?: boolean;
}

export interface MultiBattlePreview {
  /** `decided` — в конце цепочки осталась ровно одна сторона (как `winner` живого боя,
   *  MSB-3). `stalemate` — всё остальное: предохранитель, никто никому не враг, погибли
   *  все или устояли несколько невраждующих. */
  outcome: 'decided' | 'stalemate';
  /** Раундов во всех звеньях цепочки вместе. */
  roundsEst: number;
  /** Remaining game hours, when the caller supplied the current match clock. */
  hoursEst?: number;
  /** В ТОМ ЖЕ порядке, что и вход. */
  sides: BattlePreviewSide[];
}

export interface PreviewClock { now: number; intervalMs: number }

type Role = PreviewSideInput['role'];

/**
 * ПРОГНОЗ НА N СТОРОН (MSB-6, UIX-6.3) — зеркало живого боя, правило в правило.
 *
 * РАУНД — последовательные обмены: атака, потери, ответ выжившей обороны.
 * Каждый атакующий фиксирует залп по всем целям до ответов. При одинаковых часах
 * раньше действует раньше вступившая сторона. Перезарядка сохраняется между звеньями;
 * новый атакующий начинает сразу, а продолжающий атаковать ждёт личного срока.
 *
 * ЦЕПОЧКА (§0.0 №5). Гибель любой стороны закрывает бой, но выжившие тут же сцепляются
 * заново, поэтому прогноз досчитывает все звенья до конца:
 *  · на орбите — как `finishBattle`→`engageFleets`: первый по ключу выживший, у которого
 *    есть враг, начинает звено со своим первым по ключу врагом; остальные втягиваются
 *    по вражде. Корабли уносят урон и явно отданные приказы атаки в новое звено;
 *  · на земле (есть сторона `holds`) — как штурм после гибели: мир держит обороняющийся,
 *    враждебные ему берега продолжают бой. Пал гарнизон — мир берёт
 *    первый уцелевший берег этого звена и уже сам обороняется. Между звеньями наземные
 *    стороны сохраняют повреждения корпуса; щит сбрасывается.
 * Цепочку обрывает предохранитель `MAX_COMBAT_ROUNDS` в любом звене (после ничьей никто
 * не сцепляется, CMB-6) или бой, где стрелять некому.
 *
 * Чего прогноз не знает: что в звено вступят флоты, которых нет во входе, и что выжившие
 * разобьются на два независимых боя (он ведёт один бой за раз). Союзные берега после
 * захвата садятся на флоты или вливаются в гарнизон — это уже не бой, и этого он тоже не
 * считает.
 *
 * `hostile` спрашивается у вызывающего, потому что вражда живёт в состоянии, а прогноз
 * чистый: у него нет ни шины, ни дипломатии. Не передали — все против всех (так считает
 * и ядро без модуля дипломатии, `isHostile` вырождается в «разные владельцы враждебны»).
 */
export function previewSides(
  input: readonly PreviewSideInput[],
  data: GameData,
  hostile?: (a: string | null | undefined, b: string | null | undefined) => boolean,
  clock?: PreviewClock,
): MultiBattlePreview {
  // damageUnits мутирует то, что ему дали, — симуляция идёт по приватным копиям.
  const live = input.map((s) => deepClone(s.units as UnitStack[]).filter((x) => x.count > 0));
  const structures = input.map((s) => s.fortress ? deepClone(s.fortress) : undefined);
  const up = (i: number): boolean => alive(live[i]!);
  const foes = (i: number, j: number): boolean =>
    i !== j && (hostile ? hostile(input[i]!.owner, input[j]!.owner) : true);
  // Порядок пересцепки: по ключу, если он есть у всех, иначе порядок входа.
  const order = input.map((_, i) => i);
  if (input.length > 0 && input.every((s) => s.key !== undefined)) {
    order.sort((a, b) => {
      const ka = input[a]!.key!;
      const kb = input[b]!.key!;
      return ka < kb ? -1 : ka > kb ? 1 : a - b;
    });
  }
  const ground = input.some((s) => s.holds);
  let holder = input.findIndex((s) => s.holds);
  const ordered = input.map(side => side.attackOrdered);
  const start = clock?.now ?? 0;
  const interval = clock?.intervalMs ?? MS_PER_HOUR;
  let now = start;
  const deadlines = input.map(side => Math.max(now, side.nextAttackAt ?? now));
  const counts = input.map(() => 0);

  /** Один раунд звена `link`. Ложь — стрелять некому (никто из атакующих не враг никому). */
  const round = (link: readonly number[], roles: readonly Role[], due: readonly number[]): boolean => {
    return combatSequence(link, due, up, foes,
      i => roles[i] === 'defender', (from, targets, role) => {
        // Тот же залп, что в живом бою (`util/battleExchanges.ts`): снимок долей до первого
        // урона и перенос остатка с погибших на живых врагов стрелка (`util/overflow.ts`).
        // Линия флотов державы (MSB-13): доля по числу живых сторон владельца стрелка в
        // этом звене; у стороны без хозяина — своя, как в бою (`util/battleLine.ts`).
        const owner = input[from]!.owner;
        const line = owner == null ? 1
          : fleetLineShare(link.filter(j => up(j) && input[j]!.owner === owner).length);
        const shots = new Map(targets.map(i => [i, targetedVolley(live[from]!, live[i]!, data, role, line)]));
        const shotAt = (i: number) => {
          let shot = shots.get(i);
          if (!shot) shots.set(i, (shot = targetedVolley(live[from]!, live[i]!, data, role, line)));
          return shot;
        };
        spendVolley(targets, () => link.filter(j => up(j) && foes(from, j)), legs => legs.map(({ target: i, budget }) => {
          const shot = shotAt(i);
          const damage = shot.total * budget;
          if (!(damage > 0)) return 0;
          const structure = structures[i];
          const hullInput = divertFortressDamage(structure, live[i]!, damage, data).hullInput;
          const laid = structure?.fortress
            ? damageUnits(live[i]!, hullInput, data)
            : damageByClass(live[i]!, splitDealt(shot.pools, shot.total, damage), data);
          live[i] = laid.survivors;
          if (structure?.fortress) for (const body of live[i]!) refreshFortressBody(structure, body, data);
          return budget * Math.min(1, laid.unspent / damage);
        }));
      });
  };

  /** Следующее звено цепочки: участники в порядке сторон нового боя и их роли, либо
   *  null — враждебной пары среди выживших больше нет. */
  const relink = (last: readonly number[]): [number[], Role[]] | null => {
    const standing = order.filter(up);
    const rolesFor = (defender: number): Role[] =>
      input.map((_, i) => (ordered[i] ?? (i !== defender)) ? 'attacker' : 'defender');
    if (ground) {
      // Мир взят — его держит первый уцелевший берег этого звена (MSB-4, §0.0 №4).
      if (!up(holder)) {
        const captor = standing.find((i) => last.includes(i));
        if (captor === undefined) return null;
        holder = captor;
        // The captor becomes a new garrison, not the previous attacking beachhead.
        ordered[holder] = undefined;
      }
      const attackers = standing.filter((i) => foes(i, holder));
      if (attackers.length === 0) return null;
      return [[attackers[0]!, holder, ...attackers.slice(1)], rolesFor(holder)];
    }
    const first = standing.find((i) => standing.some((j) => foes(i, j)));
    if (first === undefined) return null;
    const defender = standing.find((j) => foes(first, j))!;
    const link = [first, defender];
    // Втягиваются все, кому в новом бою есть с кем драться; проходы — пока кто-то вступает
    // (вступивший мог стать врагом тому, кто прошлым проходом врагов не имел).
    for (let joined = true; joined;) {
      joined = false;
      for (const i of standing) {
        if (link.includes(i) || !link.some((j) => foes(i, j))) continue;
        link.push(i);
        joined = true;
      }
    }
    return [link, rolesFor(defender)];
  };

  // Звено первое — бой как он есть: все стороны, роли со входа.
  let link = input.map((_, i) => i);
  let roles: Role[] = input.map((s, i) => (ordered[i] ?? (s.role === 'attacker')) ? 'attacker' : 'defender');
  let rounds = 0;
  let stalemate = false;
  for (;;) {
    while (link.every(up)) {
      rounds += 1;
      const sources = link.filter(i => roles[i] === 'attacker');
      if (!sources.some(i => link.some(j => foes(i, j)))) { stalemate = true; break; }
      now = Math.max(now, Math.min(...sources.map(i => deadlines[i]!)));
      const due = sources.filter(i => deadlines[i]! <= now)
        .sort((a, b) => deadlines[a]! - deadlines[b]!);
      for (const i of due) { counts[i]! += 1; deadlines[i] = now + interval; }
      // Как и у живого предохранителя: счётчик ПРЕВЫШАЕТ кап, сам раунд не считается.
      // Никто никому не враг — бой не идёт вовсе, и крутить его до предохранителя значило
      // бы обещать игроку 240 раундов там, где не будет ни одного (живой такт закрывает
      // такой бой перемирием, CMB-7).
      if (due.some(i => counts[i]! > MAX_COMBAT_ROUNDS)) {
        stalemate = true;
        break;
      }
      // A peaceful source may be due before hostile ones: its empty tick still
      // advances its clock, without ending the other participants' battle.
      round(link, roles, due);
    }
    if (stalemate) break;
    // Наземный бой отпускает выживших С РАНАМИ (`finishBattle`, combat 3.10.0): щит стеков
    // сбрасывается, а корпус — нет. Следующее звено заводится в тот же миг, лечиться
    // некогда, поэтому новое звено выжившие начинают такими, какими вышли из прошлого.
    if (ground) {
      for (const i of link) {
        for (const st of live[i]!) delete st.shieldHp;
      }
    }
    const next = relink(link);
    if (!next) break;
    const priorRoles = roles;
    [link, roles] = next;
    for (const i of link) {
      counts[i] = 0; // a casualty is progress: reset the new link's stalemate window
      if (roles[i] === 'attacker' && priorRoles[i] !== 'attacker') deadlines[i] = now;
    }
  }
  const survivorCount = live.filter((u) => alive(u)).length;
  const sideOf = (before: readonly UnitStack[], after: UnitStack[]): BattlePreviewSide => {
    const total = hullPool(before, data);
    const fraction = total > 0 ? 1 - hullPool(after, data) / total : 0;
    return { survivors: after, losses: lossesOf(before, after), damageFraction: fraction };
  };
  return {
    outcome: !stalemate && survivorCount === 1 ? 'decided' : 'stalemate',
    roundsEst: rounds,
    ...(clock ? { hoursEst: (now - start) / interval } : {}),
    sides: input.map((s, i) => sideOf(s.units, live[i]!)),
  };
}

/**
 * Forecast a battle between `attacker` (the aggressor: strikes with `attack`)
 * and `defender` (returns fire with `defense`) — fleet vs fleet, or a landing
 * force vs a garrison (the engine is the same for every combatant kind).
 * Pure and deterministic; the inputs are never mutated.
 */
export function previewBattle(
  attacker: readonly UnitStack[],
  defender: readonly UnitStack[],
  data: GameData,
): BattlePreview {
  // Дуэль — ЧАСТНЫЙ СЛУЧАЙ многостороннего расклада, а не отдельный алгоритм (MSB-6).
  // Двусторонняя петля, стоявшая здесь, повторяла правила боя своими словами; теперь
  // они произносятся один раз в `previewSides`, и разойтись двум прогнозам негде.
  const sim = previewSides(
    [
      { units: attacker, role: 'attacker' },
      { units: defender, role: 'defender' },
    ],
    data,
  );
  const a = sim.sides[0]!.survivors;
  const d = sim.sides[1]!.survivors;
  const rounds = sim.roundsEst;
  const stalemate = sim.outcome === 'stalemate';
  const aAlive = alive(a);
  const dAlive = alive(d);
  const outcome: BattlePreview['outcome'] =
    !stalemate && aAlive && !dAlive
      ? 'attacker'
      : !stalemate && dAlive && !aAlive
        ? 'defender'
        : 'stalemate';
  // No clamp needed: survivors are a subset of `before` whose pools only ever
  // shrink (damageUnits subtracts, never adds), so the ratio is in [0,1] by
  // construction — same insertion order, term-wise smaller, monotone float sum.
  const side = (before: readonly UnitStack[], after: UnitStack[]): BattlePreviewSide => {
    const total = hullPool(before, data);
    const fraction = total > 0 ? 1 - hullPool(after, data) / total : 0;
    return { survivors: after, losses: lossesOf(before, after), damageFraction: fraction };
  };
  return {
    outcome,
    roundsEst: rounds,
    attacker: side(attacker, a),
    defender: side(defender, d),
  };
}

/** Total units lost by a forecast side — the one-glance number for a HUD readout. */
export function previewLossCount(side: BattlePreviewSide): number {
  return side.losses.reduce((n, s) => n + s.count, 0);
}
