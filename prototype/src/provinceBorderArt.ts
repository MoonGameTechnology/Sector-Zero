/** Cosmetic frontier strokes. The only input about ownership is the map's classified, fog-filtered geometry. */
import {
  segmentMeets, type BorderProjection, type BorderSegment, type ClassifiedBorders, type TerritoryPalette, type TerritoryView,
} from '../../packages/client/src/territory';
import type { ShapePlacement } from '../../packages/client/src/territoryGeometry';
import { borderStyle, glowOn } from './graphicsPrefs';
import type { BorderStyle } from './borderStyle';

type Edge = { segment: BorderSegment; paint: boolean };
type Style = Exclude<BorderStyle, 'classic'>;
const outlines = new WeakMap<ClassifiedBorders, Map<string, Edge[][]>>();

// Adjacent power cells calculate their shared corner independently. Join in unscaled
// shape space, once per ownership/LOD revision, never by rounded screen coordinates.
const corner = (x: number, y: number) => Math.round(x * 1e6) + ',' + Math.round(y * 1e6);

export function frontierLoops(borders: ClassifiedBorders, owner: string): Edge[][] {
  let cache = outlines.get(borders);
  if (!cache) {
    cache = new Map();
    outlines.set(borders, cache);
  }
  const cached = cache.get(owner);
  if (cached) return cached;
  const outgoing = new Map<string, Edge[]>();
  function add(segments: BorderSegment[] | undefined, paint: boolean): void {
    for (const segment of segments ?? []) {
      const [x, y, u, v] = segment;
      const key = corner(x, y);
      if (key === corner(u, v)) continue;
      const edge = { segment, paint };
      const list = outgoing.get(key);
      if (list) list.push(edge);
      else outgoing.set(key, [edge]);
    }
  }
  add(borders.ownedFront.get(owner), true);
  add(borders.ownedRim?.get(owner), false);
  const loops: Edge[][] = [];
  for (const start of outgoing.keys()) {
    let next = start;
    const loop: Edge[] = [];
    do {
      const edge = outgoing.get(next)?.pop();
      if (!edge) break;
      loop.push(edge);
      next = corner(edge.segment[2], edge.segment[3]);
    } while (next !== start);
    if (loop.length) loops.push(loop);
  }
  cache.set(owner, loops);
  return loops;
}

export function frontierKey(): string {
  const style = borderStyle();
  return style === 'classic' ? style : style + glowOn();
}

// One small seamless repeat per colour. Pin it to the map, including when a pan
// reuses old pixels and only paints the strip uncovered by the camera.
const tiles = new Map<string, CanvasPattern>();
function honeycomb(g: CanvasRenderingContext2D, color: string, place: ShapePlacement): CanvasPattern | string {
  let pattern = tiles.get(color);
  if (!pattern) {
    const tile = document.createElement('canvas');
    tile.width = 90;
    tile.height = 52;
    const p = tile.getContext('2d');
    if (!p) return color;
    p.scale(2, 2);
    p.strokeStyle = p.fillStyle = color;
    p.lineWidth = 0.75;
    for (let row = 0; row <= 2; row++) {
      for (let col = -1; col <= 3; col++) {
        const x = (col + (row % 2) / 2) * 15;
        const y = row * 13;
        p.beginPath();
        p.moveTo(x, y - 26 / 3);
        p.lineTo(x + 7.5, y - 13 / 3);
        p.lineTo(x + 7.5, y + 13 / 3);
        p.lineTo(x, y + 26 / 3);
        p.lineTo(x - 7.5, y + 13 / 3);
        p.lineTo(x - 7.5, y - 13 / 3);
        p.closePath();
        p.globalAlpha = 0.12 + ((col + 3 + row * 2) % 3) * 0.1;
        p.fill();
        p.globalAlpha = 0.62;
        p.stroke();
      }
    }
    const made = g.createPattern(tile, 'repeat');
    if (!made) return color;
    if (tiles.size >= 16) tiles.clear();
    pattern = made;
    tiles.set(color, pattern);
  }
  pattern.setTransform(new DOMMatrix().translate(place.x, place.y).scale(0.5));
  return pattern;
}

function trace(loops: Edge[][], project: BorderProjection, style: Style) {
  const mask = new Path2D();
  const line = new Path2D();
  const inset = new Path2D();
  const lights = new Path2D();
  for (const loop of loops) {
    const points = loop.map(({ segment: [x, y] }) => project(x, y));
    const first = points[0]!;
    mask.moveTo(first[0], first[1]);
    let distance = 28;
    let drawing = false;
    for (let i = 0; i < loop.length; i++) {
      const { paint, segment } = loop[i]!;
      const [x, y] = points[i]!;
      const [u, v] = points[i + 1] ?? project(segment[2], segment[3]);
      mask.lineTo(u, v);
      if (!paint) {
        drawing = false;
        continue;
      }
      if (!drawing) line.moveTo(x, y);
      line.lineTo(u, v);
      const length = Math.hypot(u - x, v - y);
      if (!length) continue;
      const dx = (u - x) / length;
      const dy = (v - y) / length;
      if (style === 'beacons') {
        // The clipped cells wind clockwise in screen space. Place both the second
        // rail and the diamonds on the owner's side, including around enclaves.
        if (!drawing) inset.moveTo(x - dy * 6, y + dx * 6);
        inset.lineTo(u - dy * 6, v + dx * 6);
        for (; distance < length; distance += 142) {
          const cx = x + distance * dx - dy * 4.8;
          const cy = y + distance * dy + dx * 4.8;
          lights.moveTo(cx - 4.2, cy);
          lights.lineTo(cx, cy - 4.2);
          lights.lineTo(cx + 4.2, cy);
          lights.lineTo(cx, cy + 4.2);
          lights.closePath();
        }
        distance -= length;
      }
      drawing = true;
    }
    mask.closePath();
  }
  return { mask, line, inset, lights };
}

function decorate(
  g: CanvasRenderingContext2D, paths: ReturnType<typeof trace>, color: string,
  place: ShapePlacement, style: Style, clock: number, detail: number,
): void {
  const { mask, line, inset, lights } = paths;
  const glow = glowOn();
  const phase = clock / 6000;
  g.save();
  g.clip(mask, 'evenodd');
  function stroke(width: number, alpha: number, ink: string | CanvasPattern = color, path = line): void {
    g.lineWidth = width;
    g.globalAlpha = alpha;
    g.strokeStyle = ink;
    g.stroke(path);
  }
  const bright = style === 'aurora';
  const size = 0.38 + 0.62 * detail;
  const scale = size * (bright ? 1 : style === 'honeycomb' ? 0.8 : 0.5);
  const strength = (bright ? 1 : 0.5) * (glow ? 1 : 0.65);
  for (const w of [56, 46, 37, 29, 22, 16, 11, 7, 4]) stroke(w * scale, strength * (0.096 - w * 0.00145));
  if (style === 'honeycomb') {
    const cells = honeycomb(g, color, place);
    for (const w of [60, 46, 34, 24, 13]) stroke(w * size, 0.22, cells);
  }
  stroke(3.4, 0.94);
  if (style === 'beacons') {
    stroke(1.15, 0.68, color, inset);
    g.setLineDash([9, 62]);
    g.lineDashOffset = -phase * 142;
    stroke(1.55, 0.8, '#edffff', inset);
    g.setLineDash([3, 139]);
    g.lineDashOffset -= 28;
    stroke(3.2, 0.96, '#edffff');
    g.setLineDash([]);
    g.fillStyle = '#041624';
    g.globalAlpha = 1;
    g.fill(lights);
    stroke(1.6, 1, color, lights);
    stroke(0.75, 0.65, '#edffff', lights);
    g.fillStyle = color;
    g.globalAlpha = 0.48 + 0.33 * Math.cos(phase * 4 * Math.PI);
    g.fill(lights);
  } else {
    stroke(1.9, bright ? 0.64 : 0.4, '#eeffff');
    // Stagger the short white glints over a wider moving band. No shadowBlur
    // or screen-sized compositing surfaces, even with multiple rival owners.
    if (glow) g.globalCompositeOperation = 'lighter';
    for (const width of [122, 82, 48, 23]) {
      g.setLineDash([width, 312 - width]);
      g.lineDashOffset = width / 2 - phase * 312;
      stroke(width * 0.29 * size, bright ? 0.095 : 0.055);
      stroke(2.4, 0.16, '#eeffff');
    }
  }
  g.restore();
}

/** The flat bake and the live layer supply their own projection. Neutral lines and
 *  same-owner divisions stay in strokeBorders. Classic keeps its original fast path. */
export function frontierPainter(
  g: CanvasRenderingContext2D, borders: ClassifiedBorders, palette: Pick<TerritoryPalette, 'ownerColor' | 'provinceDetail'>,
  place: ShapePlacement, view: TerritoryView, clock: number,
): ((project: BorderProjection) => void) | undefined {
  const style = borderStyle();
  if (style === 'classic') return undefined;
  return project => {
    for (const [owner, segments] of borders.ownedFront) {
      if (!segments.some(s => segmentMeets(s, view, 36, place))) continue;
      const paths = trace(frontierLoops(borders, owner), project, style);
      decorate(g, paths, palette.ownerColor(owner), place, style, clock, palette.provinceDetail ?? 1);
    }
  };
}
