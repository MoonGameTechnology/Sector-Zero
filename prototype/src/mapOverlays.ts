/**
 * Наложения карты (REFM-233, часть 1): то, что кадр рисует поверх карты и флотов и что
 * стоит на ней без взведённого прицела, — уголки захваченной цели, волны боя, сеть Роя,
 * маршруты своих флотов, трассы вылетов, круги патрулей, коридоры героев, радиусы оружия
 * и ПКО и круги способностей.
 *
 * Своего состояния у модуля нет: что рисовать, решают чистые модели (`combatRanges.ts`,
 * `patrolMarks.ts`, `corridorView.ts` и соседи), здесь только холст. Мир, своё место,
 * контекст кадра, часы карты, кольца ПКО из кэша кадра и эскадру взведённого прицела
 * модуль получает хуками {@link initMapOverlays}: они живут в `main.ts`, и импорт оттуда
 * был бы циклом. Зовут его кадр `renderMap()` и прицелы `mapAim.ts`: круги и уголки у них
 * те же.
 */
import { markUntil, pursuitEffect } from '../../packages/shared-core/src/state/pursuit';
import { clearOldLocks, drawInterceptionLock } from './heroPursuitArt';
import { attackPathColor, strokeAttackPath } from './attackPath';
import type { GameState, ShuttleStrike, Squadron } from '../../packages/shared-core/src/index';
import { getStance, journeyDestination, laneRoad, legT, pointAlong, polylineLength, rallyPointOf, roadAhead } from '../../packages/shared-core/src/index';
import { rememberDrawnWing, rememberSeenPatrol, resetDrawnWings, resetSeenPatrols } from './aircraftImpacts';
import { patrolPose } from './patrolPose';
import { decoyMarks } from './heroDecoy';
import { paintDecoy } from './heroDecoyArt';
import { abilityEta, queueDecoyLabel, queueFlightTag, queueScanLabel, flightEta } from './flightTag';
import { fleetRouteArrival } from './fleetRouteTime';
import { drawFlightFormation } from '../../packages/client/src/flightFormation';
import { drawShipShape } from '../../packages/client/src/shipShapes';
import { rgba } from '../../packages/client/src/holoDraw';
import { patrolMarks } from '../../decisions/patrolMarks';
import { seenSortieMarks } from '../../decisions/seenSortieMarks';
import { routeShown, routeStroke } from '../../decisions/fleetRoute';
import {legendary} from '../../packages/shared-core/src/util/moduleOrders';
import { swarmNetMarks } from '../../decisions/swarmNetMarks';
import { auraEffect, type AuraField } from './heroAura';
import { isOrdnanceFleet } from '../../packages/shared-core/src/state/ordnance';
import { prepareScans, scanSeconds } from './heroScan';
import { paintScanArc, scanProgress } from './heroScanTimer';
import { ctx } from './protoKernel';
import { smooth } from './roadClash';
import { paintScanRing } from './heroScanArt';
import { paintAuraRing } from './heroAuraArt';
import { abilityRings } from './abilityRings';
import { BATTLE_RINGS, phaseLook, ringPhase, ringRadiusAt } from './battleMark';
import { aimRing, combatRanges, ringLook, type RangeRing } from './combatRanges';
import { corridorFrames } from './heroCorridor';
import { paintCorridor } from './heroCorridorArt';
import { fleetAnchor, fleetOriginPx, fleetPos, selectedFleetIds, strikeBasePos, strikeWorldPos } from './fleetGeometry';
import { countdownHMS, fmtHrs } from './format';
import { HOUR, data } from './game';
import { fxBlur, fxBreath, glowOn, motionOn } from './graphicsPrefs';
import { rallyAim, selFleet, selFleets, selPlanet, selStrike, strikeAim } from './interaction';
import { cam, visible, world, worldDist } from './mapCamera';
import { fleetSeen, known, vision } from './mapFog';
import { ABILITY_RING, CORR_LIVE, HOSTILE, LOCK, R_AA, R_ARTY, RALLY, R_WING, TAU, ownerColor } from './mapPalette';
import { bracketStrokes } from './mapShapes';
import { squadronCallsignOf } from './squadronPanel';
import { strikeTrails } from './strikeTrail';
import { unitShape } from './unitGlyphs';

/** Эскадра взведённого прицела удара: из ангара или в воздухе. */
export interface AimedSquadron {
  sq: Squadron;
  base: { planetId: string } | { fleetId: string };
  aloft: ShuttleStrike | null;
}

/** Что наложениям нужно от игры. */
export interface MapOverlaysHost {
  /** Мир, который показывает кадр. */
  world(): GameState;
  /** Своё место. */
  me(): string;
  /** Контекст канваса карты. */
  ctx(): CanvasRenderingContext2D;
  /** Часы карты: в сети — показанное время сервера, в соло — время мира. */
  now(): number;
  /** Отметки ПКО этого мира — из кэша кадра, раз на мир. */
  aa(): RangeRing[];
  /** Эскадра взведённого прицела удара; не взведён — `null`. */
  aimSquadron(): AimedSquadron | null;
}

let game: MapOverlaysHost;

/** Подключить наложения к игре. Зовётся из `main.ts` один раз, до первого кадра. */
export function initMapOverlays(host: MapOverlaysHost): void {
  game = host;
}

/** Рамка выделения флотов протяжкой по карте; `null` — рамки нет. */
export function drawSelectionBox(selectionBox: { x1: number; y1: number; x2: number; y2: number } | null): void {
  if (!selectionBox) return;
  const cx = game.ctx();
  const x = Math.min(selectionBox.x1, selectionBox.x2);
  const y = Math.min(selectionBox.y1, selectionBox.y2);
  const w = Math.abs(selectionBox.x2 - selectionBox.x1);
  const h = Math.abs(selectionBox.y2 - selectionBox.y1);
  cx.save();
  cx.fillStyle = 'rgba(53,214,230,.08)';
  cx.strokeStyle = LOCK;
  cx.setLineDash([5, 4]);
  cx.lineWidth = 1.2;
  cx.fillRect(x, y, w, h);
  cx.strokeRect(x, y, w, h);
  cx.restore();
}

/** Stable corner brackets keep the picked object's position unambiguous. */
export function targetBrackets(x: number, y: number, r: number, t: number, color = LOCK) {
  const cx = game.ctx();
  cx.save();
  cx.translate(x, y);
  cx.globalAlpha = fxBreath(t, { period: 1800, base: 0.9, amp: 0.1, phase: 0 });
  cx.strokeStyle = color;
  cx.lineWidth = 1.6;
  cx.shadowColor = color;
  cx.shadowBlur = fxBlur(3);
  // Четыре уголка «захваченной цели» — их геометрию считает `mapShapes.ts`.
  for (const b of bracketStrokes(r, 6)) {
    cx.beginPath();
    cx.moveTo(b.from.x, b.from.y);
    cx.lineTo(b.corner.x, b.corner.y);
    cx.lineTo(b.to.x, b.to.y);
    cx.stroke();
  }
  cx.restore();
}

export function drawBattlePulse(
  x: number,
  y: number,
  pulse: number,
  phase: 'orbital' | 'ground' = 'orbital',
) {
  const cx = game.ctx();
  // Two DIFFERENT pictures for the two battle phases (the audit found them
  // indistinguishable): orbital = the familiar red expanding rings (a dogfight in
  // space); ground = an amber pulse hugging the surface + a flat "front line" bar.
  // Вид фазы и волна колец — `battleMark.ts` (REFM-118): фазы обязаны быть НЕПОХОЖИМИ,
  // а три кольца со сдвигом на треть читаются как расходящаяся волна, а не как мигание.
  const look = phaseLook(phase);
  const col = look.color;
  cx.save();
  cx.shadowColor = col;
  cx.shadowBlur = fxBlur(12);
  for (let i = 0; i < BATTLE_RINGS; i++) {
    const k = ringPhase(pulse, i);
    cx.strokeStyle = rgba(col, 0.55 * (1 - k));
    cx.lineWidth = 1.2 + i * 0.25;
    cx.beginPath();
    if (look.dash) cx.setLineDash([...look.dash]);
    cx.arc(x, y, ringRadiusAt(look, k), 0, TAU);
    cx.stroke();
  }
  if (look.frontLine) {
    cx.setLineDash([]);
    cx.strokeStyle = rgba(col, 0.85);
    cx.lineWidth = 2;
    cx.beginPath();
    cx.moveTo(x - 10, y + 16);
    cx.lineTo(x + 10, y + 16); // the front line under the world
    cx.stroke();
  }
  cx.restore();
}

/**
 * Сеть Роя на карте (`docs/swarm-behavior.md`): круги связи центров данных и
 * ретрансляторов, которые игрок видит, и линии между сошедшимися кругами. Что и как
 * показывать — `decisions/swarmNetMarks.ts`: только разведанное, без питания и знания.
 */
export function drawSwarmNet(): void {
  const cx = game.ctx();
  const s = game.world();
  const npc = s.pve?.npcPlayerId;
  if (!npc) return;
  const marks = swarmNetMarks(s, data, known);
  if (marks.nodes.length === 0) return;
  const pulse=Object.values(s.fleets).some(f=>f.owner===game.me()&&f.radarPulse&&s.time-f.radarPulse.at<900000&&legendary(f,'radar_module',data));
  const col = pulse?'#ffd272':ownerColor(npc);
  const at = marks.nodes.map((n) => world({ x: n.x, y: n.y }));
  cx.save();
  cx.setLineDash(pulse?[7,3]:[2,6]);
  cx.lineWidth = pulse?2.5:1;
  cx.strokeStyle = rgba(col,pulse?.95:.28);
  for (const [a, b] of marks.links) {
    cx.beginPath();
    cx.moveTo(at[a]!.x, at[a]!.y);
    cx.lineTo(at[b]!.x, at[b]!.y);
    cx.stroke();
  }
  cx.setLineDash([6, 8]);
  marks.nodes.forEach((n, i) => {
    cx.strokeStyle = rgba(col, n.kind === 'center' ? 0.5 : 0.35);
    cx.lineWidth = n.kind === 'center' ? 1.4 : 1;
    cx.beginPath();
    cx.arc(at[i]!.x, at[i]!.y, worldDist(n.r), 0, TAU);
    cx.stroke();
  });
  cx.restore();
}

/** The planned route of every moving fleet of mine — dashed, brighter if selected. */
export function drawFleetRoutes() {
  const cx = game.ctx();
  const s = game.world();
  const ME = game.me();
  const now = game.now();
  const clock = performance.now();
  clearOldLocks(clock);
  for (const f of Object.values(s.fleets)) {
    // Чей маршрут виден, где он кончается и как выглядит — `fleetRoute.ts` (REFM-95);
    // здесь остаётся проекция мировых точек на экран.
    if (f.owner !== ME) {
      const until = f.markedUntil ?? markUntil(f, ME, now);
      if (until > now && fleetSeen(f)) {
        const at = fleetAnchor(f);
        if (at && visible(at, 52)) drawInterceptionLock(cx, f.id, at, until, clock);
      }
      continue;
    }
    if (!routeShown(f.owner, ME, !!f.movement) || !f.movement) continue;
    const start = fleetOriginPx(f);
    if (!start) continue;
    const sel = selFleet === f.id || selFleets.has(f.id);
    if ((cam.scale >= 0.9 || sel) && visible(start, 0)) {
      const left = fleetRouteArrival(s, f, f.movement) - now;
      if (left > 0) queueFlightTag({ at: start, colour: ownerColor(f.owner), eta: flightEta(left) });
    }
    // Путь впереди — по ДОРОГАМ, тем же правилом развилок, что водит флот ядро
    // (`roadAhead`, ROADS-2): линия не обещает дорогу, по которой флот не полетит.
    const ahead = roadAhead(s, f.movement, legT(f.movement, now)).slice(1);
    const pts = [{ x: start.x, y: start.y }, ...ahead.map((p) => world(p))];
    if (pts.length < 2) continue;
    const stroke = routeStroke(sel);
    // The chain driver consumes the move as soon as the fleet departs.
    const steps = s.orders?.[f.id]?.steps;
    const head = steps?.[0];
    const assault = head?.kind === 'assault' ||
      (head?.kind === 'move' && head.to === journeyDestination(f.movement) && steps?.[1]?.kind === 'assault');
    const pursuit = (f.interceptUntil ?? pursuitEffect(s, f, now)?.until ?? 0) > now;
    const attack = f.movement.attackApproach || assault || pursuit;
    cx.save();
    cx.strokeStyle = attack ? attackPathColor(clock, pursuit) : rgba(LOCK, stroke.alpha);
    cx.lineWidth = attack && !sel ? 1.5 : stroke.width;
    cx.shadowColor = pursuit ? '#9947ff' : attack ? HOSTILE : LOCK;
    cx.shadowBlur = fxBlur(stroke.blur);
    if (attack) strokeAttackPath(cx, pts, clock, pursuit);
    else {
      cx.setLineDash([4, 6]);
      cx.beginPath();
      cx.moveTo(pts[0]!.x, pts[0]!.y);
      for (let i = 1; i < pts.length; i++) cx.lineTo(pts[i]!.x, pts[i]!.y);
      cx.stroke();
    }
    const d = pts[pts.length - 1]!;
    cx.setLineDash([]);
    cx.beginPath();
    cx.arc(d.x, d.y, 4, 0, TAU);
    cx.stroke();
    cx.restore();
  }
}

/** Флажок точки сбора стоит над целью, а не на ней: тап по самому миру выбирает мир,
 *  а по флажку — точку (RALLY-2). Смещение — в пикселях экрана, при любом зуме. */
export const RALLY_PIN_LIFT = 22;

/** Где флажок точки сбора ВЫБРАННОГО мира на экране (`null` — точки нет). Его берут и
 *  рисунок, и тап: палец ловит ровно то место, где флажок нарисован. */
export function rallyPin(): { from: string; x: number; y: number } | null {
  if (!selPlanet) return null;
  const s = game.world();
  const to = rallyPointOf(s, game.me(), selPlanet);
  const dest = to ? s.planets[to] : undefined;
  if (!dest) return null;
  const b = world(dest.position);
  return { from: selPlanet, x: b.x, y: b.y - RALLY_PIN_LIFT };
}

/**
 * Точка сбора ВЫБРАННОГО мира-верфи (RALLY-1): прямая от мира к цели и флажок над целью.
 * Только у выбранного мира, как точка сбора здания в RTS: на большой карте линии всех
 * верфей разом читались бы шумом. Прямая, а не путь по дорогам: это назначение, а не
 * маршрут, — путь каждого вылета рисует `drawFleetRoutes`, а путь при выборе точки —
 * `drawRallyAim`. Оранжевым (RALLY-2, заказ владельца 2026-11-12). Пока точку переносят,
 * старую прямую не рисуем: на экране один ответ «куда полетят».
 */
export function drawRallyPoint(): void {
  const pin = rallyPin();
  if (!pin || rallyAim === pin.from) return;
  const s = game.world();
  const from = s.planets[pin.from];
  if (!from) return;
  const a = world(from.position);
  const b = { x: pin.x, y: pin.y + RALLY_PIN_LIFT };
  const cx = game.ctx();
  cx.save();
  cx.strokeStyle = rgba(RALLY, 0.85);
  cx.fillStyle = rgba(RALLY, 0.9);
  cx.lineWidth = 1.6;
  cx.beginPath();
  cx.moveTo(a.x, a.y);
  cx.lineTo(b.x, b.y);
  cx.stroke();
  cx.beginPath();
  cx.arc(b.x, b.y, 10, 0, TAU);
  cx.stroke();
  cx.restore();
  drawRallyFlag(pin.x, pin.y);
}

/** Флажок точки сбора: древко вниз к цели и полотнище вправо. `x, y` — верх древка над
 *  целью (`rallyPin`); его же рисует перенос точки под пальцем (`drawRallyAim`). */
export function drawRallyFlag(x: number, y: number): void {
  const cx = game.ctx();
  cx.save();
  cx.strokeStyle = rgba(RALLY, 0.85);
  cx.fillStyle = rgba(RALLY, 0.9);
  cx.lineWidth = 2;
  cx.beginPath();
  cx.moveTo(x, y + RALLY_PIN_LIFT - 10);
  cx.lineTo(x, y - 8);
  cx.stroke();
  cx.beginPath();
  cx.moveTo(x, y - 8);
  cx.lineTo(x + 11, y - 4);
  cx.lineTo(x, y);
  cx.closePath();
  cx.fill();
  cx.restore();
}

function drawAirFormation(
  cx: CanvasRenderingContext2D, at: { x: number; y: number }, heading: number, colour: string,
  alpha: number, units: readonly { unit: string; count: number }[], machines: number, faction?: string,
): void {
  cx.save();
  cx.translate(at.x, at.y);
  cx.rotate(heading);
  cx.fillStyle = rgba(colour, 0.24);
  cx.strokeStyle = rgba(colour, alpha);
  let stack = 0;
  let end = units[0]?.count ?? 0;
  drawFlightFormation(cx, machines, (index) => {
    while (index >= end && stack + 1 < units.length) end += units[++stack]!.count;
    const id = units[stack]!.unit;
    const def = data.units[id];
    cx.save();
    cx.rotate(Math.PI / 2);
    cx.scale(0.68, 0.68);
    cx.translate(-12, -12);
    drawShipShape(cx, (def && unitShape(def, id, faction)) || 'fighter', cam.scale >= 0.9);
    cx.restore();
  });
  cx.restore();
}

/**
 * ЛЕТЯЩИЕ ВЫЛЕТЫ (остаток SHU-3.1) — трасса и значок эскадры на ней.
 *
 * Что рисовать и куда — `strikeTrail.ts` (чистое, под гейтом): свои вылеты и только
 * они, концы живые, ход по времени мира. Здесь остаётся канва.
 *
 * Вид намеренно НЕ такой, как у маршрута флота: маршрут — это план, который игрок ещё
 * волен отменить, а вылет уже в воздухе и отменить его нельзя. Отсюда сплошная линия
 * вместо пунктира плана и цвет крыла (`R_WING`), а не цвет захвата.
 */
export function drawStrikeTrails(now: number): void {
  const cx = game.ctx();
  const s = game.world();
  const ME = game.me();
  const flightNow = game.now();
  const trails = strikeTrails(s.strikes, {
    me: ME, now: flightNow, basePos: strikeBasePos,
    hostileLanding: (id) => {
      if (!known(id)) return false;
      const owner = s.planets[id]?.owner;
      return owner === null || (!!owner && owner !== ME && getStance(s, ME, owner) === 'war');
    },
  });
  resetDrawnWings();
  if (!trails.length) return;
  cx.save();
  for (const tr of trails) {
    const a = world(tr.from);
    const b = world(tr.to);
    const center = world(tr.at);
    const pose = tr.patrolRadius ? patrolPose(center, tr.at, tr.patrolRadius, now) : null;
    const m = pose ?? center;
    if (!visible(m, 160) && !visible(a, 160) && !visible(b, 160)) continue;
    // Обратная нога БЛЕДНЕЕ: удар уже случился, и путь домой не требует внимания так,
    // как путь к цели, — иначе возвращающееся звено кричало бы громче летящего в бой.
    // Выбранная эскадра (SHU-6.14) ярче любой ноги: игрок смотрит на её курс.
    const picked = tr.id === selStrike;
    const alpha = picked ? 0.85 : tr.leg === 'back' ? 0.3 : 0.55;
    cx.lineWidth = tr.attack ? 1.6 : 1.1;
    cx.shadowColor = tr.attack ? HOSTILE : R_WING;
    cx.shadowBlur = fxBlur(6);
    if (tr.attack) strokeAttackPath(cx, [m, b], now);
    else {
      cx.strokeStyle = rgba(R_WING, alpha);
      cx.beginPath();
      cx.moveTo(a.x, a.y);
      cx.lineTo(b.x, b.y);
      cx.stroke();
    }
    cx.setLineDash([]);
    cx.shadowColor = R_WING;
    // Тот же корпус, что в ангаре: перехватчик, бомбардировщик или десантный челнок.
    // Фильтр своих вылетов уже выполнен в strikeTrails; чужой состав сюда не попадает.
    const ang = pose?.heading ?? Math.atan2(b.y - a.y, b.x - a.x);
    rememberDrawnWing(tr, ang, s.players[ME]?.faction);
    drawAirFormation(cx, m, ang, R_WING, tr.leg === 'back' ? 0.55 : 0.95, tr.units, tr.machines, s.players[ME]?.faction);
    if (cam.scale >= 0.9 || picked) {
      const eta = tr.leg === 'patrol' ? undefined : flightEta(tr.arrivesAt - flightNow);
      queueFlightTag({ at: m, name: squadronCallsignOf(tr.squadronId), count: tr.machines, colour: R_WING, eta });
    }
    // Рамка выбора — та же, что у выбранного флота: эскадра в воздухе выделяется как он.
    if (picked) targetBrackets(m.x, m.y, 13, now);
  }
  cx.restore();
}

/**
 * КРУГИ ПАТРУЛЕЙ (SHU-6.3) — где свои эскадры держат небо и сколько ещё.
 *
 * Что считается патрулём и чей он — `patrolMarks.ts`; здесь только канва. Цвет крыла
 * (`R_WING`), как у трассы: это та же эскадра, только не в пути, а над точкой. Патруль на
 * пути к точке — пунктир: круг ещё не работает. Висящий — сплошной круг и отсчёт до
 * разворота под значком, на тёмной плашке (тот же приём, что у осады, `drawDevourSieges`):
 * значок стоит в центре круга, и отсчёт держится рядом с ним при любом зуме.
 */
export function drawPatrolRings(): void {
  const cx = game.ctx();
  const s = game.world();
  const ME = game.me();
  const marks = patrolMarks(s.strikes, { me: ME, now: game.now() });
  if (!marks.length) return;
  cx.save();
  cx.font = '700 11px ui-monospace, monospace';
  cx.textAlign = 'center';
  cx.textBaseline = 'top';
  for (const m of marks) {
    const c = world(m.at);
    const r = worldDist(m.radius);
    if (!visible(c, r + 40)) continue;
    drawPatrolCircle(c, r, m.active ? 'live' : 'route');
    if (m.leftMs === null) continue;
    const label = countdownHMS(m.leftMs);
    const w = Math.ceil(cx.measureText(label).width) + 10;
    const top = Math.round(c.y + 11);
    const left = Math.round(c.x - w / 2);
    cx.fillStyle = 'rgba(4,10,12,.85)';
    cx.fillRect(left, top, w, 15);
    cx.fillStyle = rgba(R_WING, 0.95);
    cx.fillText(label, c.x, top + 2);
  }
  cx.restore();
}

/** Как выглядит круг патруля: висящий (`live`) — сплошной, с заливкой; летящий к точке
 *  (`route`) — бледный пунктир, круг ещё не работает; под указателем (`aim`) — яркий
 *  пунктир прицела (`ringLook('aim')`): это режим, в котором игрок прямо сейчас. */
const PATROL_LOOK = {
  live: { dash: [] as number[], alpha: 0.6, width: 1.2, fill: 0.06 },
  route: { dash: [6, 6], alpha: 0.45, width: 1.2, fill: 0 },
  aim: { dash: [7, 5], alpha: 0.85, width: 1.6, fill: 0.08 },
};

/** Сам круг патруля: у прицела (`drawPatrolAim`) и у метки на карте радиус один и тот же
 *  (`patrol.radius` снят с того же `squadronPatrol`), иначе игрок целится по одной
 *  окружности, а висеть эскадра будет в другой. */
export function drawPatrolCircle(
  c: { x: number; y: number },
  rPx: number,
  look: keyof typeof PATROL_LOOK,
  tone = R_WING,
): void {
  const cx = game.ctx();
  if (rPx <= 0) return;
  const k = PATROL_LOOK[look];
  cx.save();
  cx.setLineDash(k.dash);
  cx.lineWidth = k.width;
  cx.strokeStyle = rgba(tone, k.alpha);
  cx.beginPath();
  cx.arc(c.x, c.y, rPx, 0, TAU);
  if (k.fill > 0) {
    cx.fillStyle = rgba(tone, k.fill);
    cx.fill();
  }
  cx.stroke();
  cx.restore();
}

/**
 * ЧУЖИЕ ПАТРУЛИ В ОБЗОРЕ (SHU-6.10) — кто держит небо рядом со мной и чем.
 *
 * Кого видно, решает ядро (`patrolsSeenBy`): в сети — проекция сервера, в соло — то же
 * правило по полному миру. Здесь только канва: сплошной круг цветом хозяина (враг,
 * союзник, нейтрал — та же палитра, что у его флотов), в центре корпус ведущей машины и
 * число бортов. Отсчёта нет: срок висения чужого патруля наблюдателю не виден.
 */
export function drawSeenPatrols(now = performance.now()): void {
  const cx = game.ctx();
  const s = game.world();
  resetSeenPatrols();
  const seen = vision?.seenPatrols ?? [];
  if (!seen.length) return;
  cx.save();
  for (const p of seen) {
    const c = world(p.at);
    const r = worldDist(p.radius);
    if (!visible(c, r + 40)) continue;
    const tone = ownerColor(p.owner);
    drawPatrolCircle(c, r, 'live', tone);
    const machines = p.units.reduce((n, u) => n + u.count, 0);
    const pose = patrolPose(c, p.at, p.radius, now);
    rememberSeenPatrol(p.owner, p.at, pose);
    drawAirFormation(cx, pose, pose.heading, tone, 0.95, p.units, machines, s.players[p.owner]?.faction);
    if (cam.scale >= 0.9) {
      cx.fillStyle = rgba(tone, 0.8);
      cx.font = '10px ui-monospace, monospace';
      cx.textAlign = 'center';
      cx.fillText(`·${machines}`, pose.x, pose.y - (machines > 1 ? 20 : 9));
      cx.textAlign = 'start';
    }
  }
  cx.restore();
}

/** Чужая авиация в моём обзоре: висящие патрули (круг и состав), затем эскадры в полёте. */
export function drawSeenAircraft(now = performance.now()): void {
  drawSeenPatrols(now);
  drawSeenSorties();
}

/**
 * ЧУЖИЕ ЭСКАДРЫ В ПОЛЁТЕ (резолюция владельца 2026-11-06) — кто летит через мой обзор.
 *
 * Кого видно и где он в этом кадре, решают ядро (`sortiesSeenBy`) и `seenSortieMarks.ts`;
 * здесь только канва. Корпус ведущей машины цветом хозяина, носом по курсу, и число бортов.
 * Трассы нет: база и цель чужой эскадры зрителю не видны, курс читается по носу.
 */
export function drawSeenSorties(): void {
  const cx = game.ctx();
  const s = game.world();
  const marks = seenSortieMarks(vision?.seenSorties, s.time, game.now());
  if (!marks.length) return;
  cx.save();
  for (const m of marks) {
    const c = world(m.at);
    if (!visible(c, 40)) continue;
    const tone = ownerColor(m.owner);
    drawAirFormation(cx, c, m.heading, tone, m.leg === 'back' ? 0.55 : 0.95, m.units, m.machines, s.players[m.owner]?.faction);
    if (cam.scale >= 0.9) {
      cx.fillStyle = rgba(tone, 0.8);
      cx.font = '10px ui-monospace, monospace';
      cx.textAlign = 'center';
      cx.fillText(`·${m.machines}`, c.x, c.y - (m.machines > 1 ? 20 : 9));
      cx.textAlign = 'start';
    }
  }
  cx.restore();
}

/** Врата на новом проходе, ускорители на изгибах существующей дороги. */
export function drawCorridors(now: number): void {
  const s = game.world();
  const cx = game.ctx();
  for (const frame of corridorFrames(s, game.me(), known, game.now(), now, motionOn())) {
    const { from, to, msLeft } = frame;
    const points = laneRoad(s, from, to)?.map(world);
    if (!points) continue;
    const length = polylineLength(points);
    const mid = pointAlong(points, 0.5);
    if (length < 1 || !visible(mid, length / 2 + 52)) continue;
    paintCorridor(cx, points, length, frame);
    if (msLeft !== null) {
      cx.save();
      cx.fillStyle = CORR_LIVE;
      cx.font = '600 11px ui-monospace,monospace';
      cx.textAlign = 'center';
      cx.fillText(fmtHrs(msLeft / HOUR), mid.x, mid.y - 12);
      cx.restore();
    }
  }
}

/**
 * RANGE-UX — круги досягаемости выделенных флотов и выбранного мира, отметки ПКО и круг
 * ВЗВЕДЁННОГО прицела (остаток SHU-3.1).
 *
 * Вся арифметика — в `combatRanges.ts` (чистая, покрыта гейтом); здесь только канва.
 * Радиусы приходят ИЗ ЯДРА — рисуется ровно тот круг, по которому ядро стреляет.
 * Базы обоих видов (SHU-6.1): мир с портом или ангаром крепости и корабль, у которого
 * эскадры едут в трюме.
 */
export function drawCombatRanges(): void {
  const cx = game.ctx();
  const s = game.world();
  const ME = game.me();
  const ids = selectedFleetIds();
  const { rings } = combatRanges(
    s,
    data,
    ids,
    ME,
    (id: string) => {
      const f = s.fleets[id];
      if (f) return fleetPos(f);
      const p = s.planets[id];
      return p ? { ...p.position } : null;
    },
    known,
    selPlanet,
    game.aa(),
  );
  // Круг ВЗВЕДЁННОГО прицела (остаток SHU-3.1) — рядом с пассивными радиусами, потому
  // что это тот же вопрос «докуда дотянется», только про конкретное звено и здесь и
  // сейчас. Дальность — `squadronReach` ядра, та самая, по которой оно отобьёт промах;
  // у перелёта (SHU-6.5) — `squadronFerryRange`, по которой ядро отбивает его.
  // Эскадра в воздухе (SHU-6.14) меряет удар и патруль от той же базы — ядро держит
  // радиус от неё, — а перелёт от себя: лететь ей оттуда, где она сейчас.
  const aiming = game.aimSquadron();
  const aimAt = aiming
    ? aiming.aloft && strikeAim?.relocate
      ? strikeWorldPos(aiming.aloft.id)
      : 'planetId' in aiming.base
        ? (s.planets[aiming.base.planetId]?.position ?? null)
        : ((f) => (f ? fleetPos(f) : null))(s.fleets[aiming.base.fleetId])
    : null;
  const aim =
    aiming && aimAt
      ? aimRing({ squadron: aiming.sq, at: aimAt, relocate: !!strikeAim?.relocate }, data)
      : null;
  if (aim) rings.push(aim);
  if (!rings.length) return;
  const tint: Record<string, string> = { shuttle: R_WING, aa: R_AA, aim: R_WING };
  cx.save();
  for (const ring of rings) {
    const c = world({ x: ring.x, y: ring.y } as never);
    // Заметность кольца — `combatRanges.ts` (REFM-123): ПКО заметнее радиуса вылета,
    // потому что это отметка на мире, а не область.
    const look = ringLook(ring.kind);
    cx.strokeStyle = rgba(tint[ring.kind] ?? R_ARTY, look.alpha);
    cx.lineWidth = look.width;
    cx.setLineDash([...look.dash]);
    cx.beginPath();
    if (ring.radius > 0) cx.arc(c.x, c.y, worldDist(ring.radius), 0, TAU);
    // ПКО: у него нет области — только «у этого мира есть зубы».
    else cx.arc(c.x, c.y, 13, 0, TAU);
    cx.stroke();
  }
  cx.setLineDash([]);
  cx.restore();
}

/**
 * ОДИН вид у радиуса способности: фиолетовый пунктир (заказ владельца). Он нарочно не
 * похож ни на дальность огня (`R_ARTY`/`R_WING`), ни на радар — иначе на карте, где
 * колец и так много, игрок не отличит «докуда бьёт пушка» от «докуда достаёт аура».
 * Рисуется и под прицелом, и у уже наложенных эффектов — потому и вынесено сюда, а не
 * скопировано дважды.
 */
export function drawAbilityCircle(x: number, y: number, rPx: number, fill = 0): void {
  const cx = game.ctx();
  if (rPx <= 0) return;
  cx.save();
  cx.setLineDash([7, 6]);
  cx.lineWidth = 1.5;
  cx.strokeStyle = rgba(ABILITY_RING, 0.85);
  cx.beginPath();
  cx.arc(x, y, rPx, 0, TAU);
  if (fill > 0) {
    cx.fillStyle = rgba(ABILITY_RING, fill);
    cx.fill();
  }
  cx.stroke();
  cx.setLineDash([]);
  cx.restore();
}

/** Уже РАБОТАЮЩИЕ способности: аура следует за героем, скан прибит к своему узлу.
 *  Модель — `abilityRings.ts`; здесь только холст. Просроченный круг гаснет в тот же
 *  кадр: срок проверяется по игровому времени, а не по таймеру интерфейса. */
export function drawAbilityRings(now = performance.now()): AuraField[] {
  const s = game.world();
  const ME = game.me();
  const clock = game.now();
  const rings = abilityRings(s, ME, clock, {
    hero: (heroId) => {
      const hero = (s.heroes ?? {})[heroId];
      const f = hero?.fleetId ? s.fleets[hero.fleetId] : undefined;
      return f?.owner === ME ? fleetPos(f) : null;
    },
    node: (planetId) => s.planets[planetId]?.position ?? null,
  });
  prepareScans(s, ME, rings, now, motionOn(), vision?.identify, (f) =>
    !isOrdnanceFleet(f, data) && fleetSeen(f) ? fleetPos(f) : null,
  );
  const fields: AuraField[] = [];
  for (const ring of rings) {
    const center = world(ring);
    const radius = worldDist(ring.radius);
    if (ring.scan) {
      if (!visible(center, radius + 44)) continue;
      const age = scanSeconds(ring, now);
      paintScanRing(game.ctx(), center, radius, age);
      const alpha = age === undefined ? 1 : smooth((age - 1.99) / 0.45);
      const hero = s.heroes?.[ring.scan.heroId];
      if (!hero || !alpha) continue;
      const clockFace = scanProgress(ring.scan.until, hero, ctx(clock, s));
      if (!clockFace) continue;
      const text = abilityEta(clockFace.remaining);
      const tag = { center, radius, text, colour: clockFace.colour, alpha };
      if (clockFace.fraction !== undefined) paintScanArc(game.ctx(), tag, clockFace.fraction);
      queueScanLabel(tag);
      continue;
    }
    if (!ring.aura) {
      drawAbilityCircle(center.x, center.y, radius);
      continue;
    }
    const effect = auraEffect(ring.aura, ME, clock, now, motionOn());
    fields.push({ ring, effect });
    if (visible(center, radius + 8)) paintAuraRing(game.ctx(), center, radius, effect, glowOn());
  }
  for (const mark of decoyMarks(s, ME, clock, now, motionOn())) {
    const at = world(mark.point);
    if (!visible(at, 112)) continue;
    paintDecoy(game.ctx(), at, mark);
    const alpha = mark.age === undefined ? 1 : smooth((mark.age - 1.1) / 0.32);
    if (alpha) queueDecoyLabel({ at, text: abilityEta(mark.remaining), alpha });
  }
  return fields;
}
