/** The material is the chart's gas. Join its tapered pieces, then illuminate them
 * in place. All geometry and strokes below use world units, including the fog clip. */
import {
  polygonDistance,
  type TerrainEnvironment,
  type TerrainEnvironmentBox,
  type TerrainEnvironmentFeature,
  type TerrainPoint,
} from '../../decisions/terrainEnvironment';
import { blitGlow } from '../../packages/client/src/holoDraw';
import { clamp, line, noise, TAU, worldArtSeed, type Brush } from './regionalBrush';
import type { XY } from './regionalPlan';

const palettes = {
  plasma: { gas: '#ff9c40', spark: '#ffcf80' },
  magnetic: { gas: '#36dfcf', spark: '#77ffe8' },
  ion: { gas: '#9472ff', spark: '#b8caff' },
};
export type EnergyStyle = keyof typeof palettes;
type Node = { x: number; y: number; id: string };
type Strand = {
  points: XY[];
  strength: number;
  phase: number;
  twist: number;
  forks: XY[][];
};
const { sin, cos, atan2, hypot, floor, min, max } = Math;

function gasBands(feature: TerrainEnvironmentFeature) {
  const bands: { points: XY[]; strength: number }[] = [];
  for (const piece of feature.paths) {
    const start = piece.points[0];
    if (!start) continue;
    let band = bands.at(-1);
    const end = band?.points.at(-1);
    const join = end && start[0] === end[0] && start[1] === end[1];
    if (!band || !join) {
      band = { points: [], strength: 0 };
      bands.push(band);
    }
    band.strength = max(band.strength, piece.alpha);
    for (let i = join ? 1 : 0; i < piece.points.length; i++) {
      const [x, y] = piece.points[i]!;
      band.points.push([x, y]);
    }
  }
  return bands;
}

function position(path: XY[], t: number): XY {
  const u = clamp(t) * (path.length - 1);
  const i = min(floor(u), path.length - 2);
  const [x, y] = path[i]!,
    [x1, y1] = path[i + 1]!;
  return [x + (x1 - x) * (u - i), y + (y1 - y) * (u - i)];
}

function lightning(path: XY[], random: ReturnType<typeof noise>) {
  const strike: XY[] = [];
  for (let i = 0; i <= 72; i++) {
    const [x, y] = position(path, i / 72);
    strike.push([x + random(-3, 3), y + random(-5, 5)]);
  }
  const forks = [strike];
  for (let j = 0; j < 4; j++) {
    const i = floor(random(6, 52)),
      slope = random(-2.2, 2.2);
    forks.push(
      strike
        .slice(i, i + 14)
        .map(([x, y], k) => (k === 0 ? strike[i]! : [x, y + k * slope + random(-2, 2)])),
    );
  }
  return forks;
}

function meets(a: TerrainEnvironmentBox, b: TerrainEnvironmentBox) {
  return (
    a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height
  );
}

export function energyStrands(
  scene: TerrainEnvironment,
  node: Node,
  poly: XY[],
  box: TerrainEnvironmentBox,
  style: EnergyStyle,
) {
  const strands: Strand[] = [];
  for (const tile of scene.tiles) {
    if (!meets(box, tile.box)) continue;
    for (const feature of tile.features) {
      if (feature.family !== 'nebula') continue;
      const random = noise(worldArtSeed(feature.id, node));
      for (const band of gasBands(feature)) {
        const { points } = band;
        if (points.length < 2) continue;
        const [x, y] = position(points, 0.5);
        // Keep quiet stretches of real roads quiet. Feather both sides of the border.
        const { inside, distance } = polygonDistance(x, y, poly);
        const t = clamp(0.5 + (inside ? distance : -distance) / 280);
        const strength = clamp(band.strength * 5) * t * t * (3 - 2 * t);
        if (strength < 0.025) continue;
        const twist =
          atan2(y - node.y, x - node.x) +
          hypot(x - node.x, y - node.y) * 0.012 +
          random(-0.55, 0.55);
        strands.push({ points, strength, phase: random(), twist, forks: [] });
      }
    }
  }
  // Large clouds get more ambient gas, but a bounded number of moving charges.
  const hot = strands.sort((a, b) => b.strength - a.strength).slice(0, 120);
  if (style === 'plasma')
    for (const f of hot.slice(0, 56)) {
      f.forks = lightning(f.points, noise(f.phase * 4294967296));
    }
  return hot;
}

function arc(g: Brush, strand: Strand, t: number, alpha: number) {
  const age = t * 6;
  if (age >= 1 || !strand.forks.length) return;
  const pulse = sin(age * Math.PI) ** 1.4;
  const head = min(73, Math.ceil(age * 120));
  const path = strand.forks[0]!;
  if (head < 2) return;
  const lit = path.slice(0, head);
  g.globalAlpha = alpha * pulse * 0.12;
  line(g, lit, palettes.plasma.gas, 5);
  g.globalAlpha = alpha * pulse * 0.72;
  line(g, lit, palettes.plasma.spark, 1.5);
  g.globalAlpha = alpha * pulse * 0.37;
  for (let i = 1; i < strand.forks.length; i++) {
    const branch = strand.forks[i]!;
    if (lit.includes(branch[0]!)) line(g, branch, palettes.plasma.spark, 1.05);
  }
  blitGlow(g, 1, palettes.plasma.gas, ...lit.at(-1)!, 18, 0.75);
}

function ribbon(g: Brush, strand: Strand, t: number, alpha: number) {
  const mid = 1.5 * t - 0.25;
  const from = max(0, mid - 0.3),
    to = min(1, mid + 0.3);
  const pts = strand.points;
  const grad = g.createLinearGradient(...position(pts, from), ...position(pts, to));
  grad.addColorStop(0, '#1ccfac00');
  grad.addColorStop(0.56, palettes.magnetic.spark);
  grad.addColorStop(1, '#52d4f500');
  const pulse = alpha * sin(Math.PI * t);
  for (let j = -1; j <= 1; j++) {
    const curve: XY[] = [];
    for (let i = 0; i <= 12; i++) {
      const z = i / 12;
      const [x, y] = position(pts, from + (to - from) * z);
      const bend = cos(TAU * (t + strand.phase) + z * 4);
      curve.push([x, y + 3 * bend + j * (3 + 1.9 * bend)]);
    }
    g.globalAlpha = pulse * (j === 0 ? 0.58 : 0.33);
    line(g, curve, grad, j === 0 ? 2 : 1.35);
  }
}

function ionCloud(g: Brush, strand: Strand, turn: number, alpha: number) {
  const wave = (0.5 + 0.5 * cos(turn - strand.twist)) ** 2;
  const flare = (0.5 + 0.5 * cos(turn + strand.phase * TAU)) ** 16;
  const [x, y] = position(strand.points, 0.5);
  if (wave + flare < 0.025) return;
  g.globalAlpha = alpha * (wave * 0.096 + flare * 0.13);
  blitGlow(g, 1, palettes.ion.gas, x, y, strand.phase < 0.5 ? 58 : 78, 1);
  g.globalAlpha = alpha * wave * 0.15;
  line(g, strand.points, palettes.ion.spark, 2);
  if (flare < 0.014) return;
  g.globalAlpha = alpha * flare * 0.44;
  for (let i = 5; i < strand.points.length - 3; i += 3) {
    blitGlow(g, 1, palettes.ion.spark, ...strand.points[i]!, 8, 1);
  }
}

/** Cache the still gas, never a sequence of animation frames. At most 384² pixels per
 * visible nexus, retained only for this viewer's permitted terrain scene. */
function atmosphere(strands: Strand[], box: TerrainEnvironmentBox, style: EnergyStyle) {
  const canvas = document.createElement('canvas');
  const scale = min(0.7, 384 / max(box.width, box.height));
  canvas.width = Math.ceil(box.width * scale);
  canvas.height = Math.ceil(box.height * scale);
  const g = canvas.getContext('2d');
  if (!g) return;
  const paint = () => {
    g.scale(canvas.width / box.width, canvas.height / box.height);
    g.translate(-box.x, -box.y);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const color = palettes[style];
    for (const f of strands) {
      for (const w of [42, 22, 10, 3]) {
        g.globalAlpha = f.strength * (w === 3 ? 0.066 : w === 10 ? 0.035 : 0.016);
        line(g, f.points, color.gas, w);
      }
      if (style === 'ion') blitGlow(g, 1, color.gas, ...position(f.points, 0.5), 64, 0.48);
    }
  };
  paint();
  canvas.addEventListener('contextrestored', paint);
  return canvas;
}

// One nonzero clip for all known neighbours. Only the fog perimeter cuts light.
function fogClip(polys: readonly (readonly TerrainPoint[])[], box: TerrainEnvironmentBox) {
  const mask = new Path2D();
  for (const poly of polys) {
    if (
      poly.length < 3 ||
      poly.every((p) => p[0] < box.x) ||
      poly.every((p) => p[0] > box.x + box.width) ||
      poly.every((p) => p[1] < box.y) ||
      poly.every((p) => p[1] > box.y + box.height)
    )
      continue;
    mask.moveTo(...poly[0]!);
    for (let i = 1; i < poly.length; i++) mask.lineTo(...poly[i]!);
    mask.closePath();
  }
  return mask;
}

export function makeEnergyArt(
  scene: TerrainEnvironment,
  node: Node,
  poly: XY[],
  box: TerrainEnvironmentBox,
  style: EnergyStyle,
) {
  const strands = energyStrands(scene, node, poly, box, style);
  const gas = atmosphere(strands, box, style);
  const mask = fogClip(scene.clipPolygons, box);
  const color = palettes[style];
  const phase = worldArtSeed(style, node) / 4294967296;
  return (g: Brush, ms: number, detail: number, halos: boolean) => {
    const time = (ms / 12000 + phase) % 1;
    const alpha = g.globalAlpha;
    g.clip(mask);
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';
    g.lineJoin = 'round';
    if (gas) g.drawImage(gas, box.x, box.y, box.width, box.height);
    if (detail <= 0) return;
    const light = alpha * detail;
    if (halos) blitGlow(g, 1, color.gas, node.x, node.y, 44, 0.33 * detail);
    blitGlow(g, 1, color.spark, node.x, node.y, 14, (0.77 + 0.13 * cos(TAU * time * 3)) * detail);
    for (let i = 0; i < min(strands.length, 56); i++) {
      const strand = strands[i]!;
      const a = light * strand.strength;
      const t = (time + strand.phase) % 1;
      if (style === 'plasma') arc(g, strand, t, a * 0.83);
      if (style === 'magnetic' && i < 34) ribbon(g, strand, (2 * time + strand.phase) % 1, a);
      if (style === 'ion') ionCloud(g, strand, time * TAU, a);
      if (i >= 30) continue;
      const charge = (2 * time + strand.phase) % 1;
      const [x, y] = position(strand.points, charge);
      g.globalAlpha = a * sin(Math.PI * charge) ** 2;
      if (halos) blitGlow(g, 1, color.gas, x, y, 25, 0.13);
      blitGlow(g, 1, '#e1fbff', x, y, 6, 0.54);
    }
  };
}
