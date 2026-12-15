/**
 * Light running through the rings round the stars and the black hole (owner 2026-11-21:
 * «анимацию эффектов звёзд и дыры небольшую»). The ring's own texture lines, the very strokes
 * the bake draws (`holographicTerrainArt.ts`), are lit again live by a pattern that moves on
 * the map's hologram clock, one motion per ring:
 *
 *  · the accretion disk turns, inner orbits faster (Kepler), so its hot arcs shear;
 *  · a binary's disk turns two arms with the pair;
 *  · a blue giant's wind and a white dwarf's nebula leave the star in bands;
 *  · a corona flickers in patches; a red giant's dust drifts out and its specks twinkle;
 *  · a pulsar's two beams sweep its wind, in step with the beams drawn on the star;
 *  · in the hole's own province light falls inward along the spirals.
 *
 * No new geometry: only the strokes already on screen get brighter, so the motion keeps the
 * map's line hand. The pattern is a pure function of radius, bearing and time; a ring is
 * measured from its body out to its border (`ringSpill.ts`), so the light runs on across
 * the borders of its provinces. On pause and with animation off the hologram clock stands,
 * and the light stands with it: lit, still.
 */
import { rgba } from '../../packages/client/src/holoDraw';
import type { TerrainField } from './holographicSurface';
import { terrainLines } from './holographicTerrainArt';
import { phaseAt } from './pulseFx';
import { RING_ART_COLORS } from './ringTerrainArt';
import { ringBorderOf, type SpillGeometry } from './ringSpill';

/** Brightness 0…1 at `r` (0 the body, 1 the ring's border), bearing `a`, `t` seconds. */
type Light = (r: number, a: number, t: number, seed: number) => number;

const TAU = Math.PI * 2;
const up = (v: number): number => (v > 0 ? v : 0);
/** A crest `n` times narrower than the cosine it comes from. */
const crest = (v: number, n: number): number => Math.pow(up(v), n);

/** A pulsar's beam bearing on screen: its beams turn at 1.4 rad/s, drawn 2.6 : 1.3 wide
 *  (`starArt.ts`), so the light rides the beam the player sees. */
const beamAt = (t: number): number => Math.atan2(Math.sin(1.4 * t) * 1.3, Math.cos(1.4 * t) * 2.6);

const LIGHTS: Readonly<Record<string, Light>> = {
  accretion_disk: (r, a, t) => crest(Math.cos(3 * (a - 0.5 * Math.pow(Math.max(r, 0.3), -1.5) * t)), 6),
  // The pair's orbit turns at 0.45 rad/s (`starArt.ts`); the arms wind out as a spiral.
  circumbinary_disk: (r, a, t) => crest(Math.cos(2 * (a - 0.45 * t) + 4 * Math.log(Math.max(r, 0.2))), 4),
  stellar_wind: (r, _a, t) => crest(Math.cos(TAU * (2.2 * r - 0.5 * t)), 4),
  planetary_nebula: (r, a, t) => crest(Math.cos(TAU * (1.3 * r - 0.12 * t) + 0.5 * Math.sin(3 * a)), 5),
  corona: (r, a, t) =>
    crest(Math.sin(7 * a + 1.1 * t + 2.5 * Math.sin(3 * a - 0.4 * t)) * (0.55 + 0.45 * Math.cos(TAU * (1.4 * r - 0.3 * t))), 3),
  dust_shell: (r, _a, t, seed) =>
    crest(0.5 + 0.5 * Math.cos(TAU * (1.6 * r - 0.07 * t)), 2) * (0.5 + 0.5 * Math.sin(0.9 * t + seed * TAU)),
  pulsar_wind: (r, a, t) => {
    const beam = beamAt(t);
    // The star sends a pulse ring every 1.1 s (`starArt.ts`); its wind carries them on.
    return Math.min(1, crest(Math.cos(a - beam), 30) + crest(Math.cos(a - beam - Math.PI), 30) +
      0.35 * crest(Math.cos(TAU * (2.5 * r - 0.9 * t)), 6));
  },
  black_hole: (r, _a, t) => crest(Math.cos(TAU * (2 * r + 0.35 * t)), 4),
};

/** Brightness of the light in a ring of `kind` at that point, or null: the kind has none. */
export function ringLight(kind: string, r: number, a: number, t: number, seed = 0): number | null {
  const light = LIGHTS[kind];
  return light ? light(r, a, t, seed) : null;
}

const COLOR: Readonly<Record<string, string>> = {
  accretion_disk: '#ffb26b',
  black_hole: '#a98bff',
  ...RING_ART_COLORS,
};

/** Brightness steps: one stroke per step, not one per segment. */
const LEVELS = 4;
/** How bright the crest of the light burns over the bake's own stroke. */
const GAIN = 1;
/** Below this ring radius on screen (CSS px) the light is not drawn: the texture is too fine. */
const FROM_PX = 30;

/** The hole's province has no ring border: it is measured to its own farthest corner. */
const reaches = new WeakMap<TerrainField, number>();
function reachOfHole(field: TerrainField): number {
  let reach = reaches.get(field);
  if (reach === undefined) {
    const { x, y } = field.marker!;
    reach = 0;
    for (const [px, py] of field.poly) reach = Math.max(reach, Math.hypot(px - x, py - y));
    reaches.set(field, reach);
  }
  return reach;
}

/** The light of every ring field and of the hole's province on screen, in the bake's space. */
export function drawRingLights(
  cx: CanvasRenderingContext2D,
  fields: readonly TerrainField[],
  geo: SpillGeometry | null,
  sight: { x: number; y: number; width: number; height: number },
  k: number,
  clockMs: number,
): void {
  if (!geo) return;
  const beamed = new Set<string>();
  for (const field of fields) {
    const light = LIGHTS[field.kind];
    const b = field.box;
    if (!light || !field.marker || b.x > sight.x + sight.width || b.y > sight.y + sight.height ||
      b.x + b.width < sight.x || b.y + b.height < sight.y) continue;
    let reach: number;
    let clock = clockMs;
    if (field.kind === 'black_hole') reach = reachOfHole(field);
    else {
      const ring = ringBorderOf(geo, field);
      if (!ring) continue;
      reach = ring.border * geo.at.a;
      // A star keeps its own phase on the hologram clock (`mapWorlds.ts`); its ring keeps it too.
      if (ring.body.sector === 'star' && clock) clock += phaseAt(ring.body.x, ring.body.y) * 400;
    }
    if (reach * k < FROM_PX) continue;
    drawLight(cx, field, light, reach, clock / 1000, COLOR[field.kind]!);
    // The pulsar's wind has few strokes to light: its beams cross it themselves, once a star.
    if (field.kind === 'pulsar_wind' && !beamed.has(`${field.marker.x},${field.marker.y}`)) {
      beamed.add(`${field.marker.x},${field.marker.y}`);
      drawBeams(cx, field.marker, reach, clock / 1000, COLOR.pulsar_wind!);
    }
  }
}

/** The pulsar's two beams carried on through its wind, fading out to the ring's border. */
function drawBeams(cx: CanvasRenderingContext2D, at: { x: number; y: number }, reach: number, t: number, color: string): void {
  const beam = beamAt(t);
  const lit = cx.globalAlpha;
  const blend = cx.globalCompositeOperation;
  cx.globalCompositeOperation = 'screen';
  cx.lineWidth = 0.9;
  cx.lineCap = 'round';
  for (const side of [0, Math.PI]) {
    for (const spread of [-0.025, 0.025]) {
      const a = beam + side + spread;
      const x0 = at.x + Math.cos(a) * reach * 0.3;
      const y0 = at.y + Math.sin(a) * reach * 0.3;
      const x1 = at.x + Math.cos(a) * reach;
      const y1 = at.y + Math.sin(a) * reach;
      const fade = cx.createLinearGradient(x0, y0, x1, y1);
      fade.addColorStop(0, rgba(color, 0.6));
      fade.addColorStop(1, rgba(color, 0));
      cx.strokeStyle = fade;
      cx.globalAlpha = lit;
      cx.beginPath();
      cx.moveTo(x0, y0);
      cx.lineTo(x1, y1);
      cx.stroke();
    }
  }
  cx.globalCompositeOperation = blend;
}

function drawLight(cx: CanvasRenderingContext2D, field: TerrainField, light: Light, reach: number, t: number, color: string): void {
  const lines = terrainLines(field);
  const b = field.box;
  const { x: mx, y: my } = field.marker!;
  const steps: number[][] = Array.from({ length: LEVELS }, () => []);
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i]!;
    const ax = b.x + s.a[0] * b.width;
    const ay = b.y + s.a[1] * b.height;
    const bx = b.x + s.b[0] * b.width;
    const by = b.y + s.b[1] * b.height;
    const dx = (ax + bx) / 2 - mx;
    const dy = (ay + by) / 2 - my;
    // The golden-ratio step gives every segment its own repeatable seed.
    const v = Math.min(1, s.alpha) * light(Math.hypot(dx, dy) / reach, Math.atan2(dy, dx), t, (i * 0.618034) % 1);
    if (v < 0.06) continue;
    steps[Math.min(LEVELS - 1, Math.floor(v * LEVELS))]!.push(ax, ay, bx, by);
  }
  const lit = cx.globalAlpha;
  const blend = cx.globalCompositeOperation;
  cx.globalCompositeOperation = 'screen';
  cx.strokeStyle = color;
  cx.lineWidth = 0.9;
  cx.lineCap = 'round';
  steps.forEach((seg, level) => {
    if (!seg.length) return;
    cx.globalAlpha = (lit * GAIN * (level + 1)) / LEVELS;
    cx.beginPath();
    for (let i = 0; i < seg.length; i += 4) {
      cx.moveTo(seg[i]!, seg[i + 1]!);
      cx.lineTo(seg[i + 2]!, seg[i + 3]!);
    }
    cx.stroke();
  });
  cx.globalAlpha = lit;
  cx.globalCompositeOperation = blend;
}
