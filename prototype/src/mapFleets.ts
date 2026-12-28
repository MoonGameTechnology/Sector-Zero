/**
 * Флоты карты и их бои (REFM-235, часть 2): значок боя над схваткой с отсчётом до раунда,
 * кольцо орбиты у мира со стоящим флотом, трассы огня между строями боя, сами флоты — корпус
 * доминанта по курсу, засада на развилке, луч бомбардировки, след хода, кольцо плана, рамка
 * выбора и бейдж трюма со счётом — и портреты героев над их флотами.
 *
 * Что показать, решают чистые модели (`battleMark.ts`, `orbitRing.ts`, `unitGlyphs.ts`,
 * `fleetTally.ts`, `decisions/fleetHolds.ts`, `decisions/heroIdentity.ts` и соседи), где
 * стоит флот — `fleetGeometry.ts`; здесь только холст. Мир, своё место, контекст кадра, часы
 * и вид голограммы и тип сектора модуль получает хуками {@link initMapFleets}: они живут в
 * `main.ts`, и импорт оттуда был бы циклом. Слои зовёт кадр `renderMap()`.
 */
import { commanderFace } from './commanderPortrait';
import { strokeAttackPath } from './attackPath';
import { attacks, effectiveStats, fleetProvincePace, getStance, isActivelyBombarding, type Battle, type Fleet, type GameState } from '../../packages/shared-core/src/index';
import { isOrdnanceFleet } from '../../packages/shared-core/src/state/ordnance';
import { drawAmbushMark } from '../../packages/client/src/forkMark';
import { drawHeroPortrait } from '../../packages/client/src/heroPortraits';
import { rgba } from '../../packages/client/src/holoDraw';
import { fortressRepairLights, paintRepairLights } from './fortressRepairArt';
import { drawAssemblyHull, fortressReadiness } from './fortressAssemblyArt';
import { rememberScanFleet, scanAge } from './heroScan';
import { paintScanContact } from './heroScanArt';
import { mapHullCount } from './mapOutcomes';
import { battleHostility } from '../../decisions/battleForecast';
import { paintExchange, type CombatShip } from './fleetExchange';
import { beginHitFrame, fleetHitAge, noteHitPose, reserveHitSpace } from './fleetHits';
import { beginWakeFrame, paintFleetWake } from './fleetWake';
import { beginFleetFrame, rememberHull } from './fleetLosses';
import type { MapLod } from '../../packages/client/src/mapLod';
import { t } from '../../localization/runtime';
import { battleScreenPoint, clashBadgeSide, prepareRoadClashes, rememberApproach, roadClash, smooth, spaceApproaches } from './roadClash';
import { paintRoadClash } from './paintRoadClash';
import { paintPlanetClash } from './paintPlanetClash';
import { badgeSpread, planetClash, planetInCombat, preparePlanetClashes, rememberPlanetPose } from './planetClash';
import { isEmplacementFleet } from '../../decisions/emplacement';
import { ambushOf } from '../../decisions/forkAmbush';
import { mapHeroes, type PortraitHit } from '../../decisions/heroIdentity';
import { battleMark } from './battleMark';
import { chainStepsOf } from './chainComposer';
import { battleAnchor, fleetAnchor, fleetLanePoint, fleetOriginPx, fleetPos, orbitRingRadius } from './fleetGeometry';
import { prepareTransits, transitReveal } from './heroRelocation';
import { hullReveal, prepareUndocking } from './fleetDocking';
import { aurasAt, type AuraField } from './heroAura';
import { drawFleetBadges, type GaugeRequest } from './fleetBadges';
export { fleetBadgeBox } from './fleetBadges';
import { emblemTally } from './fleetTally';
import { ctx, data, type SECTOR_TYPES } from './game';
import { fxBlur, fxBreath, glowOn, motionOn } from './graphicsPrefs';
import { drawHolographicBattle } from './holographicEffects';
import { selFleet, selFleets } from './interaction';
import { mapArtSizes, mapShipZoom, visible, visibleOnMap, world, worldDist } from './mapCamera';
import { haloText } from './mapWorldLabels';
import { battleKnown, fleetSeen, known } from './mapFog';
import { drawBattlePulse, targetBrackets } from './mapOverlays';
import { ORBIT_COLOR, TAU, ownerColor } from './mapPalette';
import { ORBIT_R_MAX, ringShown } from './orbitRing';
import { isWingUnit } from './planetSummary';
import { phaseOfId } from './pulseFx';
import { drawOrbitalFire } from './orbitalFire';
import { chevronAlpha } from './semanticZoom';
import { dominantUnit, glyphHalo, glyphScale, unitArchetype, unitShape, unitSizeClass } from './unitGlyphs';
import { timeLeft } from './worldQueries';

/** Что флотам карты нужно от игры. */
export interface MapFleetsHost {
  /** Мир, который показывает кадр. */
  world(): GameState;
  /** Своё место. */
  me(): string;
  /** Контекст канваса карты. */
  ctx(): CanvasRenderingContext2D;
  /** Часы голограммы: стоят на паузе и при отключённой анимации. */
  clock(): number;
  /** Голографический вид карты. */
  holographic(): boolean;
  /** Тип сектора узла; `undefined` — узел не на карте. */
  sectorType(id: string): (typeof SECTOR_TYPES)[string] | undefined;
}

let game: MapFleetsHost;

/** Подключить флоты карты к игре. */
export function initMapFleets(host: MapFleetsHost): void {
  game = host;
}

const holographicMapOn = (): boolean => game.holographic();
const sectorTypeOf = (id: string): (typeof SECTOR_TYPES)[string] | undefined => game.sectorType(id);
// Крыло — сами машины, носитель — корабль линии (`planetSummary.ts`, ROS-3.2): в счёт корпусов
// флота крыло на борту не входит.
const isShuttle = (u: string) => isWingUnit(u, data);
// Экранные хитбоксы портретов героев: кадр их пересобирает, а портрет, который лёг бы на
// уже нарисованный, сдвигается (`heroPortraits.ts`).
let heroPortraitHits: PortraitHit[] = [];

/** Последняя секунда перед раундом: кольцо значка стягивается к центру (эффект
 *  `drawHolographicBattle`). Считается ИЗ состояния, без своей памяти о кадрах, —
 *  поэтому вспышка не может разъехаться с тем же отсчётом в подписи и в окне боя. */
const ROUND_FLASH_MS = 1200;
function roundFlash(b: Battle): number {
  const s = game.world();
  if (typeof b.nextRoundAt !== 'number') return 0;
  const left = b.nextRoundAt - s.time;
  return left > 0 && left < ROUND_FLASH_MS ? 1 - left / ROUND_FLASH_MS : 0;
}

/**
 * Бои — пульсирующее красное кольцо в точке схватки (у флота в бою, поэтому перехват
 * посреди дороги виден там, где он идёт) с живым отсчётом до часового раунда урона.
 */
export function drawBattles(now: number, detail: number): void {
  const s = game.world();
  const cx = game.ctx();
  const hologramTime = game.clock();
  beginHitFrame();
  const wave = (now / 900) % 1;
  prepareRoadClashes(s, game.me(), now, motionOn(), battleKnown, fleetSeen);
  preparePlanetClashes(s, now, motionOn(), battleKnown, fleetSeen);
  for (const b of Object.values(s.battles)) {
    const anchor = battleAnchor(b);
    // Показывать ли бой и его таймер — `battleMark.ts` (REFM-118): под туманом отметки
    // нет вовсе, а отсчёт живёт только по назначенному ядром раунду.
    const roundAt = typeof b.nextRoundAt === 'number' ? b.nextRoundAt : undefined;
    const mark = battleMark({
      identified: battleKnown(b),
      hasPoint: !!anchor,
      detail,
      nextRoundAt: roundAt,
    });
    if (mark.do !== 'draw' || !anchor) continue;
    // Значок висит НАД точкой схватки (`battleScreenPoint`) — одна точка на рисование и
    // на тап: кольцо поверх самих кораблей воровало бы у них тап, а разъехавшись с
    // целью тапа, оно отправляло бы палец мимо того, что видно.
    const center = world(anchor);
    const road = roadClash(b.id);
    const planet = planetClash(b.id);
    const clash = road ?? planet;
    if (road && visible(center, 120)) paintRoadClash(cx, center, road.axis, road.age);
    if (planet && visible(center, 120))
      paintPlanetClash(cx, center, orbitRingRadius(s.planets[b.location]!), planet.age, glowOn());
    const c = battleScreenPoint(b.id, center);
    if (!c || !visible(c, 120)) continue;
    if (b.phase === 'orbital') reserveHitSpace({ x: center.x - 28, y: center.y - 28, w: 56, h: 56 });
    reserveHitSpace({ x: c.x - 22, y: c.y - 22, w: 44, h: 44 });
    const rising = clash && clash.rise < 1;
    if (rising) {
      cx.save();
      cx.globalAlpha = planet ? planet.rise : smooth((clash.age - 710) / 650);
      const scale = planet ? 0.58 + 0.42 * planet.rise : 0.32 + 0.68 * clash.rise;
      cx.translate(c.x, c.y);
      cx.scale(scale, scale);
      cx.translate(-c.x, -c.y);
    }
    if (holographicMapOn())
      drawHolographicBattle(
        cx,
        c.x,
        c.y,
        hologramTime,
        b.phase ?? 'orbital',
        glowOn(),
        detail,
        roundFlash(b),
      );
    else drawBattlePulse(c.x, c.y, wave, b.phase);
    if (rising) cx.restore();
    if (mark.timer) {
      // `mark.timer` истинно только при назначенном раунде — отсюда и `!` ниже.
      cx.save();
      cx.globalAlpha = detail * (clash?.label ?? 1);
      cx.font = '700 10px ui-monospace,Menlo,monospace';
      cx.textAlign = 'center';
      cx.fillStyle = b.phase === 'ground' ? '#f5cf6b' : '#ff8a7d';
      const text = `${b.phase === 'ground' ? t('map.badge.landing') : t('map.badge.orbit')} · ${timeLeft(roundAt!)}`;
      const y = c.y - (holographicMapOn() ? 51 : 28);
      reserveHitSpace({ x: c.x - 75, y: y - 11, w: 150, h: 15 });
      if (!road && b.phase === 'orbital' && planetInCombat(b.location)) haloText(cx, text, c.x, y);
      else cx.fillText(text, c.x, y);
      cx.restore();
    }
  }
}

/** Кольцо орбиты у мира, где стоит флот (одна орбита). У развязки поля астероидов орбиты нет. */
export function drawOrbitRings(now: number, detail: number): void {
  const s = game.world();
  const cx = game.ctx();
  const stationed: Record<string, Fleet[]> = {};
  for (const f of Object.values(s.fleets))
    if (f.location && !f.movement) {
      if (!fleetSeen(f)) continue; // hidden enemy orbit (no identify, no intel window)
      (stationed[f.location] ??= []).push(f);
    }
  for (const pid of Object.keys(stationed)) {
    const pl = s.planets[pid];
    if (!pl) continue;
    // У кого кольцо ЕСТЬ — `orbitRing.ts` (REFM-114), там же и его геометрия: город имеет
    // орбиту по типу, а узел-развязка получает её только УКРЕПЛЁННЫМ (крепость или живой
    // гарнизон) — такой узел приходится штурмовать, а штурм идёт с орбиты.
    const shown = ringShown(
      {
        typeHasOrbit: !!sectorTypeOf(pid)?.orbit,
        starfort: pl.buildings.some((b) => b.type === 'starfort'),
        garrison: pl.garrison ?? [],
        parked: stationed[pid]?.length ?? 0,
      },
      detail,
    );
    if (!shown) continue;
    const pc = world(pl.position);
    if (!visible(pc, 80)) continue;
    // A single orbit ring (GDD §7.4) — one orbit, so no N/F labels cluttering the map.
    const rr = orbitRingRadius(pl);
    cx.save();
    cx.globalAlpha = detail;
    cx.setLineDash([2, 5]);
    cx.lineDashOffset = now / 200;
    cx.strokeStyle = rgba(ORBIT_COLOR, 0.4);
    cx.lineWidth = 1.3;
    cx.beginPath();
    cx.arc(pc.x, pc.y, rr, 0, TAU);
    cx.stroke();
    cx.restore();
  }
}

/** Short opposing bursts follow visible formations, including contacts along a road.
 * Only actual battle members can participate. Never infer hostility from colour. */
export function drawBattleTracers(now: number): void {
  const s = game.world();
  if (s.match.status === 'ended') return;
  const hostile = battleHostility(s);
  const moving = motionOn();
  for (const b of Object.values(s.battles)) {
    if (b.phase !== 'orbital' || !battleKnown(b)) continue;
    let alpha = roadClash(b.id)?.links ?? planetClash(b.id)?.links ?? 1;
    if (!alpha) continue;
    const ships: CombatShip[] = [];
    for (const side of b.sides) {
      if (side.ref.kind !== 'fleet') continue;
      const f = s.fleets[side.ref.fleetId];
      if (!f || f.battleId !== b.id || f.movement || f.owner !== side.owner || !fleetSeen(f)) continue;
      if (!f.units.some((stack) => stack.count > 0) || isOrdnanceFleet(f, data)) continue;
      const at = fleetAnchor(f);
      if (!at || !visible(at, 120)) continue;
      if (moving) {
        alpha = Math.min(alpha, smooth((fleetHitAge(f.id, now) - 1250) / 220));
        if (!alpha) break;
      }
      ships.push({ x: at.x, y: at.y, owner: f.owner, attacking: attacks(side), color: ownerColor(f.owner) });
    }
    paintExchange(game.ctx(), ships, hostile, b.id, game.clock(), moving, glowOn(), alpha);
  }
}

/** Флоты: светящиеся корпуса на кольце орбиты (стоящие) или вдоль дороги, и портреты героев. */
export function drawFleets(now: number, lod: MapLod, auras: readonly AuraField[] = []): void {
  beginFleetFrame();
  beginWakeFrame();
  const s = game.world();
  const cx = game.ctx();
  const ME = game.me();
  const detail = lod.detail;
  const hullZoom = mapShipZoom();
  const impactRadius = detail > 0 ? mapArtSizes(detail).nodeRadius * (11.6 / 13) : lod.markerRadius;
  prepareTransits(s, ME, now);
  prepareUndocking(s, ME, now, detail > 0 && lod.showFleetCounts);
  // Portraits are resolved only from our own roster, even in full-state solo games.
  const heroesByFleet = mapHeroes(s, ME);
  heroPortraitHits = [];
  const badges: GaugeRequest[] = [];
  // fleets — glowing chevrons on their orbit ring (stationed) or along the lane
  cx.textAlign = 'center';
  // One save for the fleet layer, none per fleet: every save leaves ~0.8 KB on the browser's
  // heap that only a major GC frees, and a fast pinch on a phone leaves no idle time for one —
  // with a save per fleet the garbage outgrew the phone and the WebView was killed. The
  // blocks below change plain properties instead, and put back by hand what the next fleet
  // draws with: the screen transform, the glow and the line joins.
  cx.save();
  const screen = cx.getTransform();
  const { lineJoin, shadowBlur, shadowColor } = cx;
  const unglow = (): void => {
    cx.shadowBlur = shadowBlur;
    cx.shadowColor = shadowColor;
  };
  const atScreen = (): void => {
    cx.setTransform(screen.a, screen.b, screen.c, screen.d, screen.e, screen.f);
    unglow();
    cx.lineJoin = lineJoin; // drawShipShape rounds the joins
  };
  // Флот за краем экрана не рисуется, и место на кольце ему не раскладывают: его точку на
  // карте сверяют с экраном раньше якоря. Якорь стоящего флота — не дальше кольца от центра
  // мира, у остальных это сама точка флота; лишний пиксель — на округление. На большой карте
  // вблизи на экране треть флотов, а якорь каждого — радиус кольца и место в строю.
  const pad = 120;
  const near = visibleOnMap(pad + ORBIT_R_MAX + 1);
  const wakes = detail > 0 && motionOn();
  // Resolve the session rules once, and only on frames with a visible own engine.
  let pace: ReturnType<typeof fleetProvincePace>;
  let scale: number | undefined;
  const fleets = Object.values(s.fleets);
  spaceApproaches(s, fleets, detail, (f) => !isOrdnanceFleet(f, data) && fleetSeen(f), fleetOriginPx, (f) => fleetLanePoint(f)!.t, hullZoom);
  for (const f of fleets) {
    // Мину рисует `drawMinefields` своим знаком (SM-3.6), ракету — `drawMissiles` (SM-3.7b).
    if (isOrdnanceFleet(f, data)) continue;
    if (!fleetSeen(f)) {
      // not identified and no intel window: a radar contact is shown only as a
      // swept signature (drawRadarContacts), painted by the arm — never live here.
      continue;
    }
    if (f.owner !== ME) rememberScanFleet(f.id);
    const at = fleetPos(f);
    if (!at || at.x < near.minX || at.x > near.maxX || at.y < near.minY || at.y > near.maxY)
      continue;
    const A = fleetAnchor(f);
    if (!A || !visible(A, pad)) continue;
    if (!f.battleId) {
      if (f.movement) rememberApproach(f.id, A.ang);
      rememberPlanetPose(f, A.ang, detail > 0);
    }
    const ping = f.owner !== ME && !f.battleId && selFleet !== f.id && !selFleets.has(f.id)
      ? scanAge('contacts', f.id, now) : undefined;
    const arrival = transitReveal(f.id, now) * (ping === undefined ? 1 : smooth(ping / 0.135));
    if (!arrival) continue;
    if (ping !== undefined) paintScanContact(cx, A, ping);
    const col = ownerColor(f.owner);
    // ROADS-4: флот на развилке — засада (`ambushOf` спрашивает у ядра, стоит ли он РОВНО на
    // ней): пунктирный ромб цвета владельца под корпусом.
    if (ambushOf(s, f)) drawAmbushMark(cx, A.x, A.y, rgba(col, 0.85));
    // Aircraft aboard never inflate the combat hull count.
    const mobile = !isEmplacementFleet(f, data);
    const showBadge = lod.showFleetCounts && mobile;
    const ships = showBadge ? mapHullCount(f.id, emblemTally(f.units, [], isShuttle).ships, now) : 0;
    // Фаза от ХЭША идентификатора, а не от его длины (`pulseFx.ts`, правило 2): у
    // «p1-1» и «p2-3» длина одна, и все флоты матча заводили двигатели в такт.
    const phase = phaseOfId(f.id);
    const engine = fxBreath(now, { period: 120, base: 0.55, amp: 0.45, phase });

    // The pinned catalogue and current diplomacy decide whether the order is still firing.
    if (f.bombarding && f.location && !f.movement && s.match.status === 'ongoing' && known(f.location)) {
      const target = s.planets[f.location];
      if (target && isActivelyBombarding(s, f, (a, b) => getStance(s, a, b) === 'war', data)) {
        const pc = world(target.position);
        cx.lineWidth = 1;
        strokeAttackPath(cx, [A, pc], now);
        if (motionOn()) {
          const clock = game.clock() + phaseOfId(f.id) * 1000;
          drawOrbitalFire(cx, A, pc, clock, impactRadius, detail > 0.45);
        }
      }
    }

    const dom = dominantUnit(f.units, data);
    const zoom = mobile ? hullZoom : 1;
    const reveal = hullReveal(f.id, now) * arrival;
    const domK = glyphScale(dom ? unitSizeClass(dom.def.stats.hp ?? 0) : 'S') * zoom * (0.55 + 0.45 * reveal);

    // Standing orders are private, including in solo where the full world is in memory.
    if (f.movement && wakes && f.owner === ME && mobile && !f.battleId) {
      if (scale === undefined) {
        scale = worldDist(1);
        pace = fleetProvincePace(s, ME, ctx(s.time, s).config);
      }
      paintFleetWake(cx, s, f.id, fleetLanePoint(f)!, A, scale, pace, col, game.clock(), phase, glowOn(), domK);
    } else if (f.movement) {
      for (let i = 1; i <= 4; i++) {
        const distance = i * (8 + engine * 2) + 9 * (zoom - 1);
        cx.fillStyle = rgba(col, 0.33 - 0.055 * i);
        cx.beginPath();
        cx.arc(
          A.x - Math.cos(A.ang) * distance,
          A.y - Math.sin(A.ang) * distance,
          2.8 - 0.35 * i,
          0,
          TAU,
        );
        cx.fill();
      }
    }

    const shape = (dom && unitShape(dom.def, dom.unit, s.players[f.owner]?.faction)) || 'cruiser';
    const readiness = fortressReadiness(s, f.id);
    const repair = fortressRepairLights(s, f, ME, data);
    const arch = dom ? unitArchetype(dom.def) : 'combat';
    noteHitPose(f.id, A, shape, domK * (detail < 0.5 ? 0.8 : 1), col);
    if (dom && mobile && motionOn())
      rememberHull(f, A, shape, col, domK * (detail < 0.5 ? 0.8 : 1), detail >= 0.5);
    // На удалении остаётся внешний контур ТОГО ЖЕ корпуса. Внутренняя детализация,
    // карго и счёт плавно исчезают, но фрегат не превращается в общий треугольник.
    if (detail < 1) {
      const alpha = cx.globalAlpha;
      cx.globalAlpha = chevronAlpha(detail) * reveal;
      cx.translate(A.x, A.y);
      cx.rotate(A.ang + Math.PI / 2);
      cx.shadowColor = col;
      cx.shadowBlur = fxBlur(5 + 4 * engine);
      cx.scale(domK * 0.8, domK * 0.8);
      cx.translate(-12, -12);
      cx.fillStyle = rgba(col, 0.28);
      cx.strokeStyle = rgba(col, 0.95);
      drawAssemblyHull(cx, shape, false, readiness);
      if (repair) paintRepairLights(cx, repair, now + phaseOfId(f.id) * 1000, motionOn());
      cx.globalAlpha = alpha;
      atScreen();
    }
    if (showBadge && arrival >= 0.5) {
      const dock = detail > 0 && !heroesByFleet.has(f.id) && !f.movement && f.location ? s.planets[f.location] : null;
      badges.push({
        auras: auras.length && detail > 0 && f.owner === ME ? aurasAt(auras, at) : undefined,
        fleet: f, anchor: A, planet: dock ? world(dock.position) : null, ships, color: col,
        selected: selFleet === f.id || selFleets.has(f.id), clash: clashBadgeSide(f), spread: badgeSpread(f),
      });
    }
    if (detail === 0) {
      // selection still reads on the schematic view; the rest of the kit is gone
      if (selFleet === f.id || selFleets.has(f.id)) targetBrackets(A.x, A.y, 12, now);
      continue;
    }
    cx.globalAlpha = detail * reveal; // full detail fades back in toward 1.45

    // Fleet emblem (постер «Типы кораблей»): ОДИН силуэт ДОМИНАНТА — сильнейшего
    // корабля флота — вместо пирамиды треугольников; количество несёт счётчик
    // «×N» в круговом бейдже («флот на карте = доминант + счёт», полный состав — в
    // панели выделения). Размер S/M/L по hp доминанта, гало-кольцо при щите
    // (у флагмана — всегда), нос по курсу — heading от fleetAnchor, как раньше;
    // плашки и линии к ним рисуем после всех корпусов.
    // Размер — из ЕДИНОЙ таблицы постера (`unitGlyphs.ts`, правило 1). Здесь стояла
    // своя (S 0.62 · M 0.8), и один и тот же разведчик был в панели заметно крупнее,
    // чем на карте: «размер = hp» переставал быть шкалой ровно там, где ею пользуются.
    const domStack = dom ? f.units.find((st) => st.unit === dom.unit && st.count > 0) : undefined;
    const domShield =
      dom && domStack ? (effectiveStats(dom.def, domStack, data).shield ?? 0) > 0 : false;
    cx.translate(A.x, A.y);
    cx.rotate(A.ang + Math.PI / 2);
    cx.shadowColor = col;
    cx.shadowBlur = fxBlur(6 + 6 * engine);
    if (glyphHalo(arch, domShield)) {
      // Модификатор «есть щит» (у флагмана — всегда): пунктирная орбита вокруг силуэта.
      // Само правило — в `unitGlyphs.ts` (правило 2); РАДИУС здесь свой и намеренно:
      // на карте бокса нет, кольцо обязано ехать за силуэтом (правило 3).
      cx.strokeStyle = rgba(col, 0.7);
      cx.lineWidth = 1.1;
      cx.setLineDash([2.6, 2.8]);
      cx.beginPath();
      cx.arc(0, 0, 12.5 * domK + 2, 0, TAU);
      cx.stroke();
      cx.setLineDash([]);
    }
    cx.scale(domK, domK);
    cx.translate(-12, -12);
    cx.fillStyle = rgba(col, 0.24);
    cx.strokeStyle = rgba(col, 0.95);
    drawAssemblyHull(cx, shape, true, readiness);
    if (repair) paintRepairLights(cx, repair, now + phaseOfId(f.id) * 1000, motionOn());
    atScreen();

    if (f.owner === ME && chainStepsOf(f.id)) {
      // TGT-1: an army carrying a standing plan breathes a dashed accent ring —
      // one glance tells which fleets are already "spoken for".
      const pu = fxBreath(now, { period: 300, base: 0.5, amp: 0.5, phase: phaseOfId(f.id) });
      cx.strokeStyle = rgba(ownerColor(ME), 0.3 + 0.4 * pu);
      cx.lineWidth = 1.3;
      cx.setLineDash([4, 4]);
      cx.beginPath();
      cx.arc(A.x, A.y, 12.5, 0, TAU);
      cx.stroke();
      cx.setLineDash([]);
    }
    // Радиус артиллерии и линию огня рисует слой RANGE-UX (`drawCombatRanges` поверх
    // `combatRanges.ts`) — ровно для тех же выбранных флотов. Здесь стояла ВТОРАЯ копия
    // того же кольца, другим цветом и пунктиром: два кольца одного радиуса каждый кадр
    // (REFM-123). Осталась только рамка выбора.
    if (selFleet === f.id || selFleets.has(f.id)) targetBrackets(A.x, A.y, 15 * zoom, now);

    cx.globalAlpha = 1; // end of the per-fleet LOD cross-fade
  }
  drawFleetBadges(cx, badges, s, ME, now, detail > 0);
  cx.restore();

  // Draw portraits after hulls, in screen pixels; they never rotate with the ships.
  for (const [fleetId, hero] of heroesByFleet) {
    if (transitReveal(fleetId, now) < 0.5) continue;
    const selected = selFleet === fleetId || selFleets.has(fleetId);
    if (detail < 0.45 && !selected) continue;
    const f = s.fleets[fleetId]!;
    const anchor = fleetAnchor(f);
    if (!anchor || !visible(anchor, 120)) continue;
    const hit = drawHeroPortrait(cx, hero, anchor, ownerColor(f.owner), heroPortraitHits, commanderFace(hero.archetype));
    if (hit) heroPortraitHits.push(hit);
  }
}
