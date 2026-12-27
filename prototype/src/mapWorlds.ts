/**
 * Миры карты (REFM-235): всё, что кадр рисует на самих узлах, — засветка под лучом развёртки,
 * имена своих миров на схеме, имена игроков над территорией (`mapEmpireNames.ts`), имена областей, искусство узла по типу сектора (сфера мира,
 * поле астероидов, туманность, буря, кладбище, мёртвый мир, станции и крепости), его бейдж
 * типа, кольцо радара, ряд построек и подпись, метки тумана и крепости на развилках дорог.
 *
 * Что показать, решают чистые модели (`fogView.ts`, `sweepFx.ts`, `kindBadge.ts`,
 * `buildChips.ts`, `nodeCallout.ts`, `semanticZoom.ts`, `radarSources.ts`,
 * `decisions/regionName.ts`); здесь только холст. Мир, своё место, узлы карты, контекст
 * кадра, часы и вид голограммы и тип сектора модуль получает хуками {@link initMapWorlds}:
 * они живут в `main.ts`, и импорт оттуда был бы циклом. Слои зовёт кадр `renderMap()`.
 */
import type { BuildingInstance, GameState } from '../../packages/shared-core/src/index';
import { isForkSite, fortressFleetId, effectiveStats } from '../../packages/shared-core/src/index';
import { rgba } from '../../packages/client/src/holoDraw';
import { mapRegions } from '../../packages/client/src/gameData';
import { drawSchematicNode, type MapLod } from '../../packages/client/src/mapLod';
import { drawAssemblyHull, fortressReadiness } from './fortressAssemblyArt';
import { t, tData } from '../../localization/runtime';
import { isEmplacementFleet } from '../../decisions/emplacement';
import { isCelestialRing } from '../../decisions/celestialRing';
import { layoutRegionLabels, regionLabelAlpha, regionLabels } from '../../decisions/regionName';
import { planetNameFade, type LabelBox } from '../../decisions/empireName';
import { drawEmpireNames } from './mapEmpireNames';
import { STALE_ALPHA, worldLook } from '../../decisions/worldLook';
import { chipFontPx, chipGlyph, chipMetrics, chipXs, chipY, chipsShown } from './buildChips';
import { fleetAnchor, orbitRingRadius } from './fleetGeometry';
import { planetInCombat } from './planetClash';
import { lossAtPlanet } from './fleetLosses';
import { clearWorldLabels, drawWorldLabel, haloText } from './mapWorldLabels';
import { nodeView } from './fogView';
import { data, hpOfLevel, SECTOR_TYPES, type MapNode } from './game';
import { paintDeadWorld } from './deadWorldArt';
import { paintConvergence } from './heroBeam';
import { drawCastBeams, fractureAt, pruneFractures } from './heroAnnihilation';
import { paintFracture } from './heroAnnihilationArt';
import { fxBlur, fxBreath, motionOn, regionNamesOn } from './graphicsPrefs';
import { campaignSurface } from './campaignArt';
import { drawInfection } from './infectedSkin';
import { drawPlanetSurface, surfaceFor, preparePlanetSurfaces } from './planetSurface';
import { hasTerrainMaterial } from './holographicSurface';
import { BUILD_ICON, KIND_ICON } from './icons';
import { isCurrentMap, mapPreset } from './mapCatalog';
import { scanAge } from './heroScan';
import { selFork, selPlanet } from './interaction';
import { BADGE_R, badgeBob, badgeCenterY, badgeLook, badgeShown, badgeTether } from './kindBadge';
import { mapArtSizes, viewWidth, visible, world } from './mapCamera';
import { fleetSeen, known, memory, seesDetails, surveyed } from './mapFog';
import { mapView, provincePolygon, roadDrawingOf } from './mapLayer';
import { targetBrackets } from './mapOverlays';
import { CARDINAL, TAU, blitGlow, blitSphere, ownerColor, prepareSphere } from './mapPalette';
import { planetRadar, sweepGlow, sweepOn } from './mapRadar';
import { asteroidsFor, polyPoints } from './mapShapes';
import { calloutInk, calloutLine, calloutTier } from './nodeCallout';
import { worldName } from './planetName';
import { phaseAt } from './pulseFx';
import { radarShown } from './radarSources';
import { calloutAlpha, sphereBloom } from './semanticZoom';
import { VOID_COLOR } from './sideColors';
import { sweepPaint, sweepShows } from './sweepFx';
import { drawBlackHole } from './blackHoleArt';
import { drawStar } from './starArt';
import { starClassOf } from '../../decisions/starClass';

/** Что мирам карты нужно от игры. */
export interface MapWorldsHost {
  /** Мир, который показывает кадр. */
  world(): GameState;
  /** Своё место. */
  me(): string;
  /** Узлы карты этого матча. */
  nodes(): readonly MapNode[];
  /** Контекст канваса карты. */
  ctx(): CanvasRenderingContext2D;
  /** Часы голограммы: стоят на паузе и при отключённой анимации. */
  clock(): number;
  /** Голографический вид карты. */
  holographic(): boolean;
  /** Тип сектора узла; `undefined` — узел не на карте. */
  sectorType(id: string): (typeof SECTOR_TYPES)[string] | undefined;
}

let game: MapWorldsHost;

/** Подключить миры карты к игре. */
export function initMapWorlds(host: MapWorldsHost): void {
  game = host;
}

const holographicMapOn = (): boolean => game.holographic();
const sectorTypeOf = (id: string): (typeof SECTOR_TYPES)[string] | undefined => game.sectorType(id);
/** Имя места — то же, что у журнала и окон (`planetName.ts`, UIX-5.2). */
const placeName = (id: string): string => worldName(game.world(), id);

// Region names in the label font, measured once: `measureText` leaves an object on the
// browser's heap that only a major GC frees, and the labels were measured in every frame.
const regionTextWidths = new Map<string, number>();

/**
 * ИМЕНА ОБЛАСТЕЙ (M2.15, `decisions/regionName.ts`): проступают при отдалении, когда
 * внутренние границы растворяются, и гаснут, когда снова читаются провинции. Анимации нет —
 * прозрачность следует за масштабом, который задаёт игрок. У карты без областей не рисуется
 * ничего.
 */
function drawRegionLabels(lod: MapLod, occupied: readonly LabelBox[]): void {
  if (!regionNamesOn()) return;
  const s = game.world();
  const cx = game.ctx();
  const alpha = regionLabelAlpha(lod.provinceDetail);
  if (alpha <= 0) return;
  // Карты матча (2 на 2) несут области в своём пресете; полигон — в данных клиента.
  const regions = s.mapGeography?.regions ?? (isCurrentMap(s.mapId) ? (mapPreset(s.mapId).map?.regions ?? []) : mapRegions(s.mapId));
  const labels = regionLabels(s.mapId, regions, (id) => s.planets[id]?.position);
  if (labels.length === 0) return;
  cx.save();
  cx.globalAlpha *= alpha;
  cx.textAlign = 'center';
  cx.textBaseline = 'middle';
  // Подпись — тихая надпись на карте, а не плашка: тонкое начертание, разрядка, мягкий ореол.
  cx.font = '300 12px ui-sans-serif, system-ui, sans-serif';
  if ('letterSpacing' in cx) cx.letterSpacing = '2px';
  cx.lineJoin = 'round';
  cx.lineWidth = 2;
  cx.strokeStyle = 'rgba(4,10,12,.35)';
  cx.fillStyle = 'rgba(200,226,236,.5)';
  // Подписи не ложатся одна на другую и не уходят за край экрана (правило 5).
  const onScreen = labels.flatMap((label) => {
    const c = world(label);
    return visible(c, 240) ? [{ id: label.id, text: label.text.toUpperCase(), x: c.x, y: c.y }] : [];
  });
  const lineHeight = 16;
  const width = (text: string): number => {
    let w = regionTextWidths.get(text);
    if (w === undefined) {
      w = cx.measureText(text).width;
      if (regionTextWidths.size >= 256) regionTextWidths.clear();
      regionTextWidths.set(text, w);
    }
    return w;
  };
  for (const label of layoutRegionLabels(onScreen, width, { width: viewWidth() }, lineHeight, 6, occupied)) {
    label.lines.forEach((line, i) => {
      const y = label.y + (i - (label.lines.length - 1) / 2) * lineHeight;
      cx.strokeText(line, label.x, y);
      cx.fillText(line, label.x, y);
    });
  }
  cx.restore();
}

/** Draw a never-identified system: an unexplored marker, and the province type under it
 *  once a ship has crossed its border (`surveyed`). A fogged map draws one per node per
 *  frame, so there is no save() here: each leaves ~0.8 KB on the browser's heap that only
 *  a major GC frees. The marker puts back its alpha and text alignment; the stroke, fill,
 *  line width and font stay changed, and whatever is drawn next sets its own. */
function drawFogMarker(id: string, c: { x: number; y: number }, lod: MapLod, kind: string | undefined): void {
  const cx = game.ctx();
  if (lod.detail === 0) {
    drawSchematicNode(cx, c, lod.markerRadius);
    return;
  }
  const { globalAlpha, textAlign } = cx;
  cx.strokeStyle = 'rgba(125,161,176,0.5)';
  cx.lineWidth = 1;
  cx.beginPath();
  cx.arc(c.x, c.y, lod.markerRadius + (6 - lod.markerRadius) * lod.detail, 0, TAU);
  cx.stroke();
  cx.globalAlpha *= lod.detail;
  cx.fillStyle = 'rgba(125,161,176,0.65)';
  cx.font = '9px ui-monospace,Menlo,monospace';
  cx.textAlign = 'center';
  cx.fillText('?', c.x, c.y + 3);
  const type = kind === undefined ? undefined : SECTOR_TYPES[kind];
  if (type) {
    cx.textAlign = 'left';
    cx.fillStyle = 'rgba(150,210,205,0.45)';
    drawWorldLabel(cx, id, tData(type.name), c.x + 10, c.y + 3);
  }
  cx.globalAlpha = globalAlpha;
  cx.textAlign = textAlign;
}

/** A regular polygon path centred at (x,y) — fort/station containment marker.
 *  Точки считает `mapShapes.ts` (REFM-34); здесь только обводка. */
function poly(x: number, y: number, r: number, sides: number, rot = 0) {
  const cx = game.ctx();
  cx.beginPath();
  polyPoints(x, y, r, sides, rot).forEach((p, i) => {
    if (i) cx.lineTo(p.x, p.y);
    else cx.moveTo(p.x, p.y);
  });
  cx.closePath();
}

/**
 * Засветка развёртки: луч, проходя контакт, вспыхивает на нём, и отпечаток гаснет до
 * следующего прохода. Рисуется под метками узлов, чтобы читаться свечением самого контакта,
 * а не наложением. Пустоты и никогда не виденные узлы не светятся.
 */
export function drawSweepAfterglow(lod: MapLod): void {
  const s = game.world();
  const cx = game.ctx();
  const MAP = game.nodes();
  if (sweepOn && lod.art > 0) {
    cx.save();
    cx.globalCompositeOperation = 'lighter';
    for (const n of MAP) {
      const p = s.planets[n.id];
      if (!p) continue;
      const c = world(n);
      if (!visible(c, 60)) continue;
      // Кого подсвечивать и каким цветом — `sweepFx.ts` (REFM-113) поверх вида узла из
      // `fogView.ts`: помнимый горит НЕЙТРАЛЬНО, потому что владелец в памяти может быть
      // устаревшим, а никогда не виденный не выдаёт себя засветкой вовсе.
      const paint = sweepPaint(
        nodeView({ sector: n.sector, identified: known(n.id), remembered: memory.has(n.id) }),
      );
      if (paint.do !== 'paint') continue;
      const g = sweepGlow(c);
      if (!sweepShows(g)) continue;
      const col = paint.ownerColored ? ownerColor(p.owner) : '#6f8a93';
      blitGlow(col, c.x, c.y, 24, 0.42 * g); // cached glow disc (no per-node gradient)
    }
    cx.restore();
  }
}

/**
 * Сферы миров — за заставкой входа, а не в кадре первого приближения: атлас сферы на цвет
 * стороны медленный телефон рисует дольше кадра, и первое приближение, где проступают миры,
 * делало их все разом (`holoDraw.ts`, `prepareSphere`). Цвет сферы — цвет стороны владельца,
 * поэтому атласы — по цвету каждой стороны на карте, ничьей и своей.
 */
function drawOwnWorldNames(lod: MapLod): void {
  const s = game.world(), cx = game.ctx(), ME = game.me(), MAP = game.nodes();
  if (lod.art < 1 && planetNameFade(lod.provinceDetail) > 0) {
    // The rings themselves are in the map layer (`paintMapLayer`); my worlds' names stay live.
    cx.save();
    cx.globalAlpha *= (1 - lod.art) * planetNameFade(lod.provinceDetail);
    for (const n of MAP) {
      const p = s.planets[n.id];
      if (!p || p.owner !== ME || !known(n.id) || n.sector !== 'planet') continue;
      const c = world(n);
      if (!visible(c, 10)) continue;
      cx.fillStyle = ownerColor(ME);
      cx.font = '700 12px ui-monospace,Menlo,monospace';
      drawWorldLabel(cx, n.id, placeName(n.id), c.x + lod.markerRadius + 6, c.y - 1);
    }
    cx.restore();
  }
}

function drawCapitalObjectives(): void {
  const s = game.world(), cx = game.ctx();
  cx.save();
  cx.font = '700 16px ui-sans-serif, system-ui, sans-serif';
  cx.textAlign = 'center';
  for (const objective of Object.values(s.match.capitalObjectives ?? {})) {
    const position = s.planets[objective.planetId]?.position;
    if (!position) continue;
    const c = world(position);
    if (!visible(c, 40)) continue;
    cx.fillStyle = ownerColor(objective.owner);
    cx.fillText('♜', c.x, c.y - 28);
  }
  cx.restore();
}

export function prepareWorldArt(): void {
  const colors = new Set([ownerColor(null), ownerColor(game.me())]);
  for (const p of Object.values(game.world().planets)) colors.add(ownerColor(p.owner));
  for (const color of colors) prepareSphere(color);
  preparePlanetSurfaces();
}

/**
 * Миры карты — проволочные метки узлов с кольцами радара и моноширинными подписями.
 * LOD: метка и всё экранное вокруг неё (аура, кольцо радара, бейджи, сфера, засечки)
 * рисуются в масштабе R×ns — 45% на схеме, чтобы дальние провинции не тонули в своих же
 * значках (жалоба владельца на APK: на минимальном зуме искусство узла, бейджи и эффекты
 * ложились друг на друга).
 */
/** A terrain province's selectable survey point. */
function drawSurveyPoint(cx: CanvasRenderingContext2D, c: { x: number; y: number }, col: string): void {
  cx.fillStyle = rgba(col, 0.7);
  cx.beginPath();
  cx.arc(c.x, c.y, 2.4, 0, TAU);
  cx.fill();
}

/** A black hole or a star: drawn through the fog, never a world. `true` when it drew. */
function drawCelestial(
  cx: CanvasRenderingContext2D,
  n: MapNode,
  p: { size?: number; terrain?: string },
  c: { x: number; y: number },
  sizes: ReturnType<typeof mapArtSizes>,
  hologramTime: number,
): boolean {
  if (n.sector === 'black_hole') {
    cx.save();
    // the Abyss of ffa-50 is a size-2 hole, drawn twice as big
    drawBlackHole(cx, c.x, c.y, sizes.celestialRadius * (p.size ?? 1), hologramTime);
    cx.restore();
    return true;
  }
  if (n.sector !== 'star') return false;
  const kind = starClassOf(p.terrain);
  const radius = kind === 'white_dwarf' ? sizes.whiteDwarfRadius : sizes.celestialRadius;
  drawStar(cx, c.x, c.y, radius, kind, hologramTime && hologramTime + phaseAt(n.x, n.y) * 400);
  return true;
}

function setLabelStyle(cx: CanvasRenderingContext2D, isWorld: boolean, owned: boolean, col: string): void {
  cx.shadowColor = 'rgba(0,0,0,0.85)';
  cx.shadowBlur = fxBlur(3);
  const ink = calloutInk(owned);
  if (isWorld) {
    cx.fillStyle = ink === 'owner' ? col : '#9fc9c4';
    cx.font = '700 12px ui-monospace,Menlo,monospace';
  } else {
    cx.fillStyle = ink === 'owner' ? rgba(col, 0.72) : 'rgba(150,190,196,0.62)';
    cx.font = '600 11px ui-monospace,Menlo,monospace';
  }
}

export function drawWorlds(now: number, lod: MapLod): void {
  clearWorldLabels();
  const s = game.world();
  const cx = game.ctx();
  const ME = game.me();
  const MAP = game.nodes();
  const hologramTime = game.clock();
  const detail = lod.detail;
  cx.textAlign = 'left';
  const sizes = mapArtSizes(detail);
  const { ns, nodeRadius: R, celestialRadius, deadScale } = sizes;
  const selected = selPlanet && s.planets[selPlanet];
  const focus = selected ? world(selected.position) : undefined;
  pruneFractures(s, ME, now, known, motionOn());
  drawCastBeams(s, ME, now, fleetSeen, fleetAnchor, known, world,
    (from, to, age) => paintConvergence(cx, from, to, age));
  drawOwnWorldNames(lod);
  drawRegionLabels(lod, drawEmpireNames(cx, MAP, s, lod));
  /**
   * Силуэт КРЕПОСТИ: прозрачный орбитальный каркас и — у крепости с ядром — корпус и
   * полоса прочности ядра (FORT-5.2). Один рисунок на крепость на узле, пиратскую и
   * нейтральную базы и крепость на развилке (FORT-6.1): крепость одна и та же, другое у
   * неё только место, и вторая копия рисунка разошлась бы с первой на первой правке.
   * Пиратская и нейтральная базы ядра не несут — полосы у них просто нет.
   */
  // Где корпус крепости уже нарисует её ЮНИТ (`emplacement.ts`): там силуэт ниже
  // рисует только каркас и полосу ядра, иначе корпус лёг бы дважды.
  const fortressUnits = Object.values(s.fleets)
    .filter((f) => isEmplacementFleet(f, data) && fleetSeen(f))
    .map((f) => fleetAnchor(f))
    .filter((a): a is { x: number; y: number; ang: number } => !!a);
  const drawStationArt = (
    c: { x: number; y: number },
    col: string,
    buildings: readonly Pick<BuildingInstance, 'type' | 'level'>[],
    R: number,
    readiness = 1, hull?: { hp: number; max: number },
  ): void => {
    cx.save();
    cx.strokeStyle = rgba(col, 0.7);
    cx.lineWidth = 0.85;
    for (const offset of [-3 * ns, 3 * ns]) {
      cx.beginPath();
      cx.ellipse(c.x, c.y + offset, R, R * 0.45, 0, 0, TAU);
      cx.stroke();
    }
    cx.beginPath();
    for (const [dx, dy] of CARDINAL) {
      const x = c.x + dx * R;
      const y = c.y + dy * R * 0.45;
      cx.moveTo(x, y - 3 * ns);
      cx.lineTo(x, y + 3 * ns);
      cx.moveTo(c.x, c.y);
      cx.lineTo(c.x + dx * R * 1.2, c.y + dy * R * 0.6);
    }
    cx.moveTo(c.x, c.y - R);
    cx.lineTo(c.x, c.y + R * 0.7);
    cx.stroke();
    poly(c.x, c.y, R * 0.33, 6, Math.PI / 6);
    cx.stroke();
    cx.restore();
    const core = buildings.find((b) => b.type === 'starfort');
    if (core) {
      // Корпус — у юнита, если тот стоит здесь; каркас и полоса ядра остаются силуэту.
      if (!fortressUnits.some((a) => Math.hypot(a.x - c.x, a.y - c.y) < 4)) {
        cx.save();
        cx.strokeStyle = col;
        cx.lineWidth = 1.6;
        cx.shadowColor = col;
        cx.shadowBlur = fxBlur(8);
        cx.fillStyle = rgba(col, 0.24);
        cx.translate(c.x - 12, c.y - 12);
        drawAssemblyHull(cx, 'station', detail > 0.5, readiness);
        cx.restore();
      }
      // A remembered core has no strength: the scan saw the fortress, not its damage.
      if (hull || ('hp' in core && typeof core.hp === 'number')) {
        const frac = Math.max(0, Math.min(1, hull ? hull.hp / hull.max : (core as BuildingInstance).hp / hpOfLevel('starfort', core.level)));
        cx.fillStyle = 'rgba(2,9,13,.7)';
        cx.fillRect(c.x - 12, c.y - 22, 24, 3);
        cx.fillStyle = rgba(frac > 0.35 ? col : '#ff5a4d', 0.9);
        cx.fillRect(c.x - 12, c.y - 22, 24 * frac, 3);
      }
    }
  };
  cx.save();
  cx.globalAlpha *= lod.art;
  // The busiest per-world blocks below (the callout, the radar ring, the building chips) put
  // back by hand what the next world draws with, instead of a save() per world: each save
  // leaves ~0.8 KB on the browser's heap that only a major GC frees, and a fast pinch on a
  // phone leaves no idle time for one.
  const { textAlign, textBaseline, shadowBlur, shadowColor, lineDashOffset, globalAlpha: lit } = cx;
  const lineDash = cx.getLineDash();
  if (lod.art > 0)
  for (const n of MAP) {
    const p = s.planets[n.id];
    if (!p) continue;
    const c = world(n);
    const pad = n.sector === 'black_hole' ? Math.max(110, celestialRadius * (p.size ?? 1) * 3.2 + 1)
      : n.sector === 'dead_world' ? Math.max(110, 101 * deadScale) : 110; // outermost shard, including its width
    if (!visible(c, pad)) continue;
    cx.globalAlpha = lit; // a remembered world before this one drew dimmed
    // Variant B: fog hides capturable systems (void cells stay as pure geometry).
    // Какой вид у узла — `fogView.ts` (REFM-62): пустой всегда виден, неопознанный
    // показывается ПАМЯТЬЮ, никогда не виденный — знаком вопроса только вблизи.
    if (drawCelestial(cx, n, p, c, sizes, hologramTime)) continue;
    const kn = known(n.id);
    const mem = memory.get(n.id);
    const view = nodeView({ sector: n.sector, identified: kn, remembered: !!mem });
    const pending = kn && selPlanet !== n.id && (scanAge('worlds', n.id, now) ?? 0) < 0;
    if (view === 'unexplored' || (pending && n.sector !== 'empty')) {
      drawFogMarker(n.id, c, lod, surveyed(n.id)?.kind);
      continue;
    }
    // A world scouted and then out of sight keeps the look it was scouted with: drawn from
    // the scan memory, dimmed and still (`decisions/worldLook.ts`, owner 2026-10-23).
    const look = worldLook(p, n.sector, view === 'remembered' ? mem : undefined);
    const { stale, sector } = look;
    const fracture = !stale && sector === 'dead_world' ? fractureAt(n.id, now) : undefined;
    const dim = stale ? STALE_ALPHA : 1;
    cx.globalAlpha = lit * dim;
    const showOwner = look.owner;
    const col = ownerColor(look.owner);
    const breath = { period: 620, base: 0.64, amp: 0.36, phase: phaseAt(n.x, n.y) };
    const ownerPulse = stale ? breath.base : fxBreath(now, breath);

    // empty-space sector: just a faint survey marker at its centre (no city, no
    // capture) — it is only a node you travel through.
    if (sector === 'empty') {
      cx.save();
      cx.strokeStyle = rgba(VOID_COLOR, 0.5);
      cx.lineWidth = 1;
      cx.beginPath();
      for (const [dx, dy] of CARDINAL) {
        cx.moveTo(c.x + dx * 1.5, c.y + dy * 1.5);
        cx.lineTo(c.x + dx * 3.5, c.y + dy * 3.5);
      }
      cx.stroke();
      cx.fillStyle = rgba(VOID_COLOR, 0.6);
      cx.beginPath();
      cx.arc(c.x, c.y, 1, 0, TAU);
      cx.fill();
      cx.restore();
      continue;
    }

    // province-type badge — a holographic type icon that HOVERS above the province:
    // a projected hologram (soft glow halo + holo capsule ring + a faint projector
    // tether down to the node), gently bobbing in the sector-type colour so the type
    // reads at a glance regardless of the bespoke art below (planet / asteroid / …).
    // Висит ли бейдж, где именно и как выглядит — `kindBadge.ts` (REFM-121): он оторван
    // от узла, чтобы не слиться с искусством сектора, и потому обязан тянуть к нему луч
    // проектора; покачивание фазируется координатами узла, иначе вся карта дрожит в такт.
    if (!holographicMapOn() && badgeShown(!!KIND_ICON[sector], detail)) {
      const kc = sectorTypeOf(n.id)?.color ?? '#9fb6bd';
      const look = badgeLook();
      const nodeTop = c.y - R;
      const bx = c.x;
      const by = badgeCenterY(nodeTop, badgeBob(now, n.x, n.y));
      const tether = badgeTether(nodeTop, by);
      cx.save();
      cx.globalAlpha = detail * dim; // LOD: the hologram dissolves on the schematic view
      blitGlow(kc, bx, by, look.glowRadius, look.glowAlpha); // holographic bloom (cached disc)
      // projector tether — a faint dashed beam from the node up to the badge
      cx.strokeStyle = rgba(kc, look.tetherAlpha);
      cx.setLineDash([...look.tetherDash]);
      cx.lineWidth = 1;
      cx.beginPath();
      cx.moveTo(bx, tether.from);
      cx.lineTo(bx, tether.to);
      cx.stroke();
      cx.setLineDash([]);
      // holo capsule: translucent disc + bright rim + inner scanline ring
      cx.fillStyle = rgba(kc, look.fillAlpha);
      cx.beginPath();
      cx.arc(bx, by, BADGE_R, 0, TAU);
      cx.fill();
      cx.strokeStyle = rgba(kc, look.rimAlpha);
      cx.lineWidth = look.rimWidth;
      cx.beginPath();
      cx.arc(bx, by, BADGE_R, 0, TAU);
      cx.stroke();
      cx.strokeStyle = rgba(kc, look.scanAlpha);
      cx.beginPath();
      cx.arc(bx, by, BADGE_R - look.scanInset, 0, TAU);
      cx.stroke();
      // the type glyph, glowing in the sector colour
      cx.font = '700 15px ui-monospace,Menlo,monospace';
      cx.textAlign = 'center';
      cx.textBaseline = 'middle';
      cx.shadowColor = kc;
      cx.shadowBlur = fxBlur(look.glyphBlur);
      cx.fillStyle = rgba(kc, look.glyphAlpha);
      cx.fillText(KIND_ICON[sector]!, bx, by + 0.5);
      cx.restore();
    }

    // asteroid-field sector: a lane junction, not a city — scattered rocks + a
    // fat hub where the lanes meet, no orbits. Captured by simply arriving. Raising a
    // fortress here stops making it an asteroid field at all: `station.deploy` turns the
    // node into `void_station`, which draws (with its hull bar) in its own branch below.
    if ((sector === 'asteroid' || sector === 'asteroid_cluster') && !holographicMapOn()) {
      blitGlow(col, c.x, c.y, 30, look.owner ? 0.16 : 0.06); // cached glow disc
      cx.save();
      cx.strokeStyle = 'rgba(186,170,140,0.7)';
      cx.fillStyle = 'rgba(42,40,33,0.72)';
      cx.lineWidth = 1;
      for (const rk of asteroidsFor(n.id, n.x, n.y)) {
        cx.save();
        cx.translate(c.x + rk.dx, c.y + rk.dy);
        cx.rotate(rk.rot + (stale ? 0 : now / 9000));
        cx.beginPath();
        for (let k = 0; k < rk.sides; k++) {
          const a = (k / rk.sides) * TAU;
          const rr = rk.r * (0.72 + 0.28 * Math.sin(a * 2 + rk.rot));
          const px = Math.cos(a) * rr;
          const py = Math.sin(a) * rr;
          if (k) cx.lineTo(px, py);
          else cx.moveTo(px, py);
        }
        cx.closePath();
        cx.fill();
        cx.stroke();
        cx.restore();
      }
      cx.restore();
      // fat junction hub (the lanes converge here), owner-coloured
      blitGlow(col, c.x, c.y, 13, look.owner ? 0.5 : 0.3); // cached bloom, not shadowBlur
      cx.fillStyle = rgba(col, 0.92);
      cx.beginPath();
      cx.arc(c.x, c.y, 4.2, 0, TAU);
      cx.fill();
      cx.strokeStyle = rgba(col, 0.75);
      cx.lineWidth = 1.3;
      cx.beginPath();
      cx.arc(c.x, c.y, 7.5 + 0.6 * ownerPulse, 0, TAU);
      cx.stroke();
      if (selPlanet === n.id) targetBrackets(c.x, c.y, 15, now);
      cx.save();
      cx.shadowColor = 'rgba(0,0,0,0.85)';
      cx.shadowBlur = fxBlur(3);
      // An asteroid field is a minor sector — de-emphasised (dim, smaller).
      cx.fillStyle = look.owner ? rgba(col, 0.72) : 'rgba(150,190,196,0.5)';
      cx.font = '600 10px ui-monospace,Menlo,monospace';
      drawWorldLabel(cx, n.id, placeName(n.id), c.x + 16, c.y - 1);
      cx.fillStyle = 'rgba(150,210,205,0.38)';
      cx.font = '9px ui-monospace,Menlo,monospace';
      cx.fillText(tData(sectorTypeOf(n.id)?.name ?? 'Asteroid Field'), c.x + 16, c.y + 11);
      cx.restore();
      continue;
    }

    // territory aura — cached glow disc (no per-node gradient)
    blitGlow(col, c.x, c.y, R + 20 * ns, showOwner ? 0.13 : 0.045);

    // sensor-range ring (dashed, faint) — only where a radar actually stands (PVR-6.19):
    // drawn on every world it read as a radar the world doesn't have. Same gate as the
    // range finder (`radarShown`, rule 11), so it can't leak a hidden radar through fog.
    if (!stale && radarShown({ detailed: seesDetails(p), reach: planetRadar(p) })) {
      cx.setLineDash([3, 5]);
      cx.lineDashOffset = -hologramTime / 240;
      cx.strokeStyle = rgba(col, 0.12 + 0.05 * ownerPulse);
      cx.lineWidth = 0.75;
      cx.beginPath();
      cx.arc(c.x, c.y, R + (14 + 2 * ownerPulse) * ns, 0, TAU);
      cx.stroke();
      cx.setLineDash(lineDash);
      cx.lineDashOffset = lineDashOffset;
    }

    // fort = hex containment ring
    if (look.buildings.some((b) => b.type === 'fort')) {
      cx.strokeStyle = rgba(col, 0.5);
      cx.lineWidth = 1;
      poly(c.x, c.y, R + 6 * ns, 6, Math.PI / 6);
      cx.stroke();
    }

    // building badges are detail-only: on the schematic view the province colour
    // and score already tell the story — a row of 10px chips just piles onto the
    // shrunken blip (the APK min-zoom overlap).
    // Раскладку ряда считает `buildChips.ts` (REFM-122): ряд ЦЕНТРИРОВАН под узлом (иначе
    // мир будто съезжает вбок при каждой достройке), сжимается вместе с маркером, а у
    // кегля есть пол — буква мельче семи пикселей читается как сор, а не как значок.
    if (chipsShown(kn || stale, look.buildings.length, detail)) {
      const alpha = cx.globalAlpha;
      cx.globalAlpha = detail * dim;
      cx.font = `${chipFontPx(ns)}px ui-monospace,Menlo,monospace`;
      cx.textAlign = 'center';
      cx.textBaseline = 'middle';
      const { half } = chipMetrics(ns);
      const xs = chipXs(look.buildings.length, c.x, ns);
      const by = chipY(c.y, R, ns);
      for (let i = 0; i < look.buildings.length; i++) {
        const b = look.buildings[i];
        if (!b) continue;
        const bx = xs[i]!;
        cx.fillStyle = 'rgba(2,9,13,.78)';
        cx.strokeStyle = rgba(col, 0.55);
        cx.lineWidth = 1;
        cx.beginPath();
        cx.rect(bx - half, by - half, half * 2, half * 2);
        cx.fill();
        cx.stroke();
        cx.fillStyle = rgba(col, 0.9);
        cx.fillText(chipGlyph(BUILD_ICON[b.type]), bx, by + 0.5);
      }
      cx.globalAlpha = alpha;
      cx.textAlign = textAlign;
      cx.textBaseline = textBaseline;
    }

    if (holographicMapOn() && hasTerrainMaterial(sector) &&
      sector !== 'dead_world' && sector !== 'planet' && sector !== 'void_station') {
      // Terrain is the province's material; retain a precise selectable survey point.
      drawSurveyPoint(cx, c, col);
    } else if (sector === 'planet') {
      // The visual clock is independent of game speed and freezes on pause/reduced motion.
      const spin=detail > 0 && !stale && motionOn() ? hologramTime + phaseAt(n.x,n.y)*400 : 0;
      const type=campaignSurface(s.mapId,n.id,stale?mem?.environment?.planetType:p.planetType);
      const opacity=Math.max(.65,sphereBloom(lod.scale));
      const surface=surfaceFor(type,s.mapId,n);
      if(!surface || !drawPlanetSurface(cx,col,c.x,c.y,R,spin,opacity,surface))
        blitSphere(col,c.x,c.y,R,opacity,spin);
      if(type==='infected_system')drawInfection(cx,c,R,spin,stale||!motionOn()?0:hologramTime);
      blitGlow(col, c.x, c.y, R + 7, showOwner ? 0.08 : 0.035);

      // N/E/S/W crosshair ticks
      cx.strokeStyle = rgba(col, 0.45);
      cx.lineWidth = 0.75;
      cx.beginPath();
      for (const [dx, dy] of CARDINAL) {
        cx.moveTo(c.x + dx * (R - 3), c.y + dy * (R - 3));
        cx.lineTo(c.x + dx * (R + 5), c.y + dy * (R + 5));
      }
      cx.stroke();
    } else if (sector === 'rift') {
      // Classic mode retains a compact split-seam marker for the new obstacle.
      cx.save();
      cx.strokeStyle = '#c7a0ed';
      cx.lineWidth = 1.3;
      for (const side of [-1, 1]) {
        cx.beginPath();
        cx.moveTo(c.x - R * .3 + side * 2, c.y - R);
        cx.lineTo(c.x + R * .18 + side * 4, c.y - R * .25);
        cx.lineTo(c.x - R * .18 + side * 4, c.y + R * .25);
        cx.lineTo(c.x + R * .3 + side * 2, c.y + R);
        cx.stroke();
      }
      cx.restore();
    } else if (isCelestialRing(sector)) {
      // Classic mode: a flattened swirl in the ring's light — the disk's plasma, a star's ring.
      cx.save();
      cx.strokeStyle = sector === 'accretion_disk' ? '#ffb26b' : (sectorTypeOf(n.id)?.color ?? col);
      cx.lineWidth = 1.2;
      for (const k of [0.45, 0.75, 1]) {
        cx.globalAlpha = lit * dim * (1.1 - k * 0.6);
        cx.beginPath();
        cx.ellipse(c.x, c.y, R * k, R * k * 0.38, -0.3, 0.2, TAU - 0.6);
        cx.stroke();
      }
      cx.restore();
    } else if (sector === 'nebula' || sector === 'dense_nebula') {
      // Nebula: soft diamond (rotated square) with diffuse glow
      const kc = sectorTypeOf(n.id)?.color ?? col;
      const dr = R * 0.85;
      blitGlow(kc, c.x, c.y, R + 7, showOwner ? 0.2 : 0.1);
      cx.save();
      cx.strokeStyle = rgba(kc, 0.7);
      cx.fillStyle = rgba(kc, 0.12 + 0.08 * ownerPulse);
      cx.lineWidth = 1.6;
      cx.beginPath();
      cx.moveTo(c.x, c.y - dr);
      cx.lineTo(c.x + dr, c.y);
      cx.lineTo(c.x, c.y + dr);
      cx.lineTo(c.x - dr, c.y);
      cx.closePath();
      cx.fill();
      cx.stroke();
      // inner diamond (scanline effect)
      cx.strokeStyle = rgba(kc, 0.3);
      cx.lineWidth = 1;
      const ir = dr * 0.55;
      cx.beginPath();
      cx.moveTo(c.x, c.y - ir);
      cx.lineTo(c.x + ir, c.y);
      cx.lineTo(c.x, c.y + ir);
      cx.lineTo(c.x - ir, c.y);
      cx.closePath();
      cx.stroke();
      // core dot
      cx.fillStyle = rgba(kc, 0.7 + 0.3 * ownerPulse);
      cx.beginPath();
      cx.arc(c.x, c.y, 2, 0, TAU);
      cx.fill();
      cx.restore();
    } else if (sector === 'ion_storm' || sector === 'solar_flare') {
      // Storm: spiky burst (6-pointed star)
      const kc = sectorTypeOf(n.id)?.color ?? col;
      const outerR = R * 0.9;
      const innerR = R * 0.4;
      const spikes = sector === 'ion_storm' ? 5 : 8;
      blitGlow(kc, c.x, c.y, R + 7, showOwner ? 0.22 : 0.1);
      cx.save();
      cx.strokeStyle = rgba(kc, 0.75);
      cx.fillStyle = rgba(kc, 0.1 + 0.06 * ownerPulse);
      cx.lineWidth = 1.4;
      cx.beginPath();
      for (let i = 0; i < spikes * 2; i++) {
        const a = (i / (spikes * 2)) * TAU - Math.PI / 2;
        const rr = i % 2 === 0 ? outerR : innerR;
        if (i === 0) cx.moveTo(c.x + Math.cos(a) * rr, c.y + Math.sin(a) * rr);
        else cx.lineTo(c.x + Math.cos(a) * rr, c.y + Math.sin(a) * rr);
      }
      cx.closePath();
      cx.fill();
      cx.stroke();
      // core dot
      cx.fillStyle = rgba(kc, 0.7 + 0.3 * ownerPulse);
      cx.beginPath();
      cx.arc(c.x, c.y, 2, 0, TAU);
      cx.fill();
      cx.restore();
    } else if (sector === 'graveyard') {
      // Derelict Graveyard: scattered debris fragments around a dim hub
      const kc = sectorTypeOf(n.id)?.color ?? col;
      blitGlow(kc, c.x, c.y, R + 5, showOwner ? 0.16 : 0.06);
      cx.save();
      cx.strokeStyle = rgba(kc, 0.5);
      cx.lineWidth = 1.2;
      // scattered wreck fragments — short dashes at fixed angles
      const frags = [0, 0.7, 1.5, 2.3, 3.1, 4.0, 4.9, 5.6];
      for (const a of frags) {
        const r0 = 5 + 2 * Math.sin(a * 3.7);
        const r1 = 9 + 3 * Math.sin(a * 2.1 + 1);
        cx.beginPath();
        cx.moveTo(c.x + Math.cos(a) * r0, c.y + Math.sin(a) * r0);
        cx.lineTo(c.x + Math.cos(a) * r1, c.y + Math.sin(a) * r1);
        cx.stroke();
      }
      // dim centre hub
      cx.fillStyle = rgba(kc, 0.5 + 0.2 * ownerPulse);
      cx.beginPath();
      cx.arc(c.x, c.y, 3, 0, TAU);
      cx.fill();
      cx.strokeStyle = rgba(kc, 0.4);
      cx.beginPath();
      cx.arc(c.x, c.y, 7, 0, TAU);
      cx.stroke();
      cx.restore();
    } else if (sector === 'dead_world') {
      const destroyed = stale ? mem?.environment?.annihilated : p.annihilated;
      paintDeadWorld(cx, c, deadScale, !!destroyed || !!fracture, fracture?.age,
        stale || !motionOn() ? 0 : hologramTime / 1000, provincePolygon(n.id), mapView, phaseAt(n.x, n.y));
      if (fracture) paintFracture(cx, c, R, fracture.age);
    } else if (['void_station', 'pirate_base', 'neutral_base'].includes(sector)) {
      drawStationArt(c, col, look.buildings, R, stale ? 1 : fortressReadiness(s, fortressFleetId(p.id)));
    } else {
      // Fallback for any other non-planet type: small hexagon marker
      const kc = sectorTypeOf(n.id)?.color ?? col;
      blitGlow(kc, c.x, c.y, R + 5, showOwner ? 0.14 : 0.06);
      cx.save();
      cx.strokeStyle = rgba(kc, 0.55);
      cx.fillStyle = rgba(kc, 0.08);
      cx.lineWidth = 1.4;
      poly(c.x, c.y, R * 0.7, 6, Math.PI / 6);
      cx.fill();
      cx.stroke();
      cx.fillStyle = rgba(kc, 0.5 + 0.2 * ownerPulse);
      cx.beginPath();
      cx.arc(c.x, c.y, 2, 0, TAU);
      cx.fill();
      cx.restore();
    }

    if (selPlanet === n.id) targetBrackets(c.x, c.y, R + 10, now);

    // callout: id + garrison/buildings, monospace. Worlds (planets — the capturable
    // prize) get a BRIGHT designation; every other sector is de-emphasised to a dim,
    // smaller coordinate so the map reads "worlds first".
    // LOD: callout text dissolves on the schematic view — except YOUR OWN worlds,
    // which stay labelled like city names on a globe (your anchor at any zoom).
    // Тир подписи, её чернила и судьба второй строки — `nodeCallout.ts` (REFM-117):
    // мир подписан ярче транзитного сектора, цвет владельца несёт РАЗВЕДДАННЫЕ, а
    // пустой тихий сектор молчит, чтобы не сорить «гарнизон 0» вдоль всего маршрута.
    // Сюда доходит только ОПОЗНАННЫЙ узел — неопознанный забрал `drawFogMarker` выше
    // по циклу (REFM-117.1), поэтому ветки «нет телеметрии» здесь больше нет.
    const tier = calloutTier(sector);
    const isWorld = tier === 'world';
    const mineWorld = isWorld && look.owner === ME;
    const callout = calloutAlpha(detail, mineWorld, lod.provinceDetail);
    if (callout === 0) continue;
    const g = look.garrison;
    const line = calloutLine({ detail, tier, garrison: g, buildings: look.buildings.length });
    const alpha = cx.globalAlpha;
    cx.globalAlpha = callout * dim * (fracture?.label ?? 1);
    setLabelStyle(cx, isWorld, !!look.owner, col);
    // Keep both the combat slot and the selected world's brackets clear.
    // Only measure nearby names. The same placement drives drawing and missile taps.
    const title = placeName(n.id);
    const right = c.x + (sector === 'dead_world' ? 45 * deadScale + 6 : R + 12);
    const coversFocus = focus !== undefined && n.id !== selPlanet &&
      Math.abs(c.y - focus.y) < R + 20 && right < focus.x + R + 10 &&
      right + cx.measureText(title).width > focus.x - R - 10;
    const below = coversFocus || (isWorld && !stale && (planetInCombat(n.id) || lossAtPlanet(n.id)));
    const x = below ? c.x : right;
    const y = below ? c.y + orbitRingRadius(p) + 25 : c.y - 1;
    drawWorldLabel(cx, n.id, title, x, y, below);
    // A remembered quiet sector still says its data is old: the dimming alone is easy to miss.
    if (line.do === 'stats' || (stale && detail > 0)) {
      const icons = look.buildings.map((b) => BUILD_ICON[b.type] ?? '▪').join('');
      // Ярче и крупнее, чем было: «гарнизон 1» тёмно-серым по чёрному не читался (находка 16).
      cx.fillStyle = rgba('#96d2cd', isWorld ? 0.82 : 0.6);
      cx.font = isWorld ? '11px ui-monospace,Menlo,monospace' : '10px ui-monospace,Menlo,monospace';
      const report = line.do === 'stats' ? [t('map.callout.garrison', { n: g }), icons] : [];
      const stats = [...report, stale ? t('map.fog.old') : ''].filter(Boolean).join('  ');
      haloText(cx, stats, below ? c.x - cx.measureText(stats).width / 2 : x, y + (isWorld ? 13 : 12));
    }
    cx.globalAlpha = alpha;
    cx.shadowBlur = shadowBlur;
    cx.shadowColor = shadowColor;
  }
  cx.globalAlpha = lit;

  // FORT-6.1: крепости на РАЗВИЛКАХ. Их площадок нет в `MAP` — это не узлы карты, а
  // сооружения на дороге, — поэтому они рисуются отдельным проходом по состоянию, тем же
  // силуэтом, что крепость на узле, только меньше: она стоит на тропе, а не в центре мира.
  // Чужая — только видимая: память о ней тумана не обходит (площадку зритель получает,
  // лишь увидев её). Выбранная развилка без крепости — рамкой вокруг ромба.
  if (lod.art > 0) {
    for (const p of Object.values(s.planets)) {
      if (!isForkSite(p) || p.owner === null || !(p.owner === ME || known(p.id))) continue;
      const c = world(p.position);
      if (!visible(c, 40)) continue;
      const body = p.fortress ? s.fleets[fortressFleetId(p.id)]?.units[0] : undefined;
      const def = body ? data.units[body.unit] : undefined;
      const max = body && def ? effectiveStats(def, body, data).hp ?? 0 : 0;
      drawStationArt(c, ownerColor(p.owner), p.buildings, R * 0.7, fortressReadiness(s, fortressFleetId(p.id)), body && max > 0 ? { hp: body.hp ?? max, max } : undefined);
      if (selPlanet === p.id) targetBrackets(c.x, c.y, R, now);
    }
    if (selFork) {
      const mark = roadDrawingOf(s).marks.find(
        (m) => m.province === selFork!.province && m.trail === selFork!.trail,
      );
      if (mark) {
        const c = world(mark.at);
        targetBrackets(c.x, c.y, 10, now);
      }
    }
  }

  cx.restore();
  drawCapitalObjectives();
}
