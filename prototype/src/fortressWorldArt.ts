import { clamp, TAU } from './regionalBrush';
import { WIDTH, HEIGHT, type PlanetNoise } from './planetTexture';

const { abs, max, min, round, sqrt, cos, sin, atan2 } = Math;
const halfRoot = sqrt(3) / 2;
// Ten staggered columns close exactly around the planet, including the panel at longitude zero.
const columns = 10;
const radius = 1024 / (columns * 1.5);
const pitch = radius * 2 * halfRoot;
const face = (x: number, y: number) => max(abs(y), abs(x) * halfRoot + abs(y) * 0.5);
const sectors = Array.from({ length: 6 }, (_, i) => ({
  c: cos((i * TAU) / 6),
  s: sin((i * TAU) / 6),
}));

function plate(x: number, y: number) {
  let col = round(x / (1.5 * radius));
  let row = round(y / pitch - (col & 1) * 0.5);
  let dx = x - 1.5 * radius * col,
    dy = y - pitch * (row + (col & 1) * 0.5);
  // A corner of the rectangular cell belongs to the neighbouring hexagon.
  if (face(dx, dy) > pitch * 0.5) {
    col += Math.sign(dx);
    row = round(y / pitch - (col & 1) * 0.5);
    dx = x - 1.5 * radius * col;
    dy = y - pitch * (row + (col & 1) * 0.5);
  }
  const panel = (col + columns) % columns;
  const shade = 70 + 37 * ((0.71 * panel + 0.42 * row + 4) % 1);
  // Fold into a single sixty-degree sector. The bevel nearest the light catches it.
  const sector = (round((atan2(dy, dx) * 6) / TAU) + 6) % 6;
  const { c, s } = sectors[sector]!;
  const along = dx * c + dy * s,
    across = dy * c - dx * s;
  const edge = face(dx, dy);
  const bevel = across > 0 ? (sector + 5) % 6 : (sector + 4) % 6;
  const lighting = -(c + s) * 56;
  let steel = shade + 6;
  let lamp = 0;
  if (edge > 57.7) steel = 14;
  else if (edge > 54.6) steel = shade + lighting;
  else if (edge > 51.8) steel = shade;
  else if (edge > 49.4) steel = 19;
  else if (edge > 48) steel = shade + lighting;
  else if (edge < 7.8) {
    steel = 34;
    if ((panel + row) % 3 === 0 && abs(dx) < 4 && abs(dy) < 3) lamp = 1;
  } else if (edge < 14) steel = shade * 1.17 + lighting * 0.36;
  else if (face(dy, dx) < 21.65) steel = shade * 0.55;
  else if (along >= 24 && along < 54) {
    // Six inset vents surround the central hatch.
    const inset = min(8 + (along - 24) * 0.69, 7 + (54 - along) * 0.86) - abs(across);
    if (inset >= 0 && inset < 2) steel = 25;
    if (along > 37 && along < 47 && abs(across) < 5.5 && abs(across - round(across / 4) * 4) < 1.1)
      steel = 44;
    if ((panel + row + sector + 5) % 3 === 0 && abs(along - 52) < 1.6 && abs(across) < 5)
      lamp = 0.85;
  }
  const tangent = abs(across) * halfRoot - along * 0.5;
  if ((panel * 3 + row + bevel) % 4 === 0 && abs(tangent) < 16)
    lamp = max(lamp, clamp((60.5 - edge) * 0.87) * clamp((edge - 55.4) * 0.87));
  return { steel, lamp };
}

// Bake the vents and narrow amber seams once, using four samples per texel.
export function fortressArmour({ field }: PlanetNoise) {
  const steel = new Uint8ClampedArray(WIDTH * HEIGHT),
    lamps = new Uint8ClampedArray(steel.length);
  const offsets = [-0.25, 0.25];
  for (let j = 0; j < HEIGHT; j++) {
    for (let i = 0; i < WIDTH; i++) {
      const k = j * WIDTH + i,
        x = i / WIDTH,
        y = j / HEIGHT;
      let metal = 0,
        light = 0;
      for (const oy of offsets)
        for (const ox of offsets) {
          const p = plate(((i + ox) * 1024) / WIDTH, ((j + oy) / HEIGHT - 0.51) * 512);
          metal += p.steel;
          light += p.lamp;
        }
      steel[k] = metal * 0.25 * (1 + 0.11 * field(x, y, 128, 35) + 0.06 * field(x, y, 256, 7));
      lamps[k] = light * 0.25 * 255;
    }
  }
  return { steel, lamps };
}
