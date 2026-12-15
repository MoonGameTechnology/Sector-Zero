/**
 * Имена игроков над их территорией на общем плане карты. Что, где и каким кеглем —
 * `decisions/empireName.ts`; здесь только холст. Владелец мира — как его знает зритель
 * (`knownOwner`, та же функция, что красит политическую заливку), имя — ник сетевого
 * кресла или имя дома, как в окнах рынка и дипломатии.
 */
import type { GameState } from '../../packages/shared-core/src/index';
import type { MapLod } from '../../packages/client/src/mapLod';
import {
  empireLabelAlpha,
  empireTerritories,
  layoutEmpireLabels,
  type EmpireLabelInput,
  type EmpireNode,
  type LabelBox,
} from '../../decisions/empireName';
import { viewWidth, visible, world } from './mapCamera';
import { knownOwner } from './mapLayer';
import { ownerColor } from './mapPalette';
import { seatNick } from './seatNicks';
import { houseDisplayName } from './setupSeats';

/** Разрядка букв в долях кегля: широкая, как у надписей на политической карте. */
const SPACING = 0.18;
/** Кегль, которым меряется строка; ширина при кегле 1 px — эта, делённая на него. */
const PROBE = 100;
const font = (px: number): string => `600 ${px.toFixed(1)}px ui-sans-serif, system-ui, sans-serif`;

// `measureText` оставляет объект, который освобождает только большая сборка мусора: имя
// меряется один раз, а не в каждом кадре.
const unitWidths = new Map<string, number>();

/** Нарисовать имена игроков на общем плане; вернуть занятые ими прямоугольники экрана. */
export function drawEmpireNames(
  cx: CanvasRenderingContext2D,
  nodes: readonly EmpireNode[],
  s: GameState,
  lod: MapLod,
): LabelBox[] {
  const taken: LabelBox[] = [];
  const alpha = empireLabelAlpha(lod.provinceDetail);
  if (alpha <= 0) return taken;
  const pad = lod.scale * 64; // одна дорога карты в px: имя одного мира шире его точки
  const inputs: EmpireLabelInput[] = [];
  for (const t of empireTerritories(nodes, knownOwner)) {
    const player = s.players[t.owner];
    if (!player) continue;
    const c = world(t);
    if (!visible(c, 200)) continue;
    const left = world({ x: t.minX, y: t.y }).x;
    const right = world({ x: t.maxX, y: t.y }).x;
    const text = (seatNick(t.owner) ?? houseDisplayName(player.name)).toUpperCase();
    inputs.push({ owner: t.owner, text, x: c.x, y: c.y, span: Math.abs(right - left) + pad });
  }
  if (inputs.length === 0) return taken;
  cx.save();
  const unit = (text: string): number => {
    let w = unitWidths.get(text);
    if (w === undefined) {
      cx.font = font(PROBE);
      if ('letterSpacing' in cx) cx.letterSpacing = `${PROBE * SPACING}px`;
      w = cx.measureText(text).width / PROBE;
      if (unitWidths.size >= 256) unitWidths.clear();
      unitWidths.set(text, w);
    }
    return w;
  };
  const placed = layoutEmpireLabels(inputs, unit, { width: viewWidth() }, taken);
  cx.globalAlpha *= alpha;
  cx.textAlign = 'center';
  cx.textBaseline = 'middle';
  cx.lineJoin = 'round';
  cx.strokeStyle = 'rgba(2,6,10,.6)';
  for (const label of placed) {
    cx.font = font(label.font);
    if ('letterSpacing' in cx) cx.letterSpacing = `${(label.font * SPACING).toFixed(1)}px`;
    cx.lineWidth = Math.max(2, label.font * 0.12);
    cx.fillStyle = ownerColor(label.owner);
    // Разрядка добавляется и после последней буквы: сдвиг на её половину держит имя по центру.
    const x = label.x + (label.font * SPACING) / 2;
    cx.strokeText(label.text, x, label.y);
    cx.globalAlpha *= 0.85;
    cx.fillText(label.text, x, label.y);
    cx.globalAlpha /= 0.85;
  }
  cx.restore();
  return taken;
}
