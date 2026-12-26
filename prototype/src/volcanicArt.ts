import { clamp, noise, TAU } from './regionalBrush';
import { WIDTH, HEIGHT, type PlanetNoise } from './planetTexture';

const { sin, cos, sqrt, exp, PI } = Math;
const bell = (n: number) => exp(-n * n);
const pulse = Float32Array.from({ length: WIDTH }, (_, i) => 0.88 + 0.16 * sin((TAU * i) / WIDTH));

// Irregularly spaced points on a sphere. Use a separate stream so a change to
// the number of impact craters on Barren never moves a plate on Volcanic.
function plateCenters() {
  const rand = noise(252842571);
  const count = 42;
  return Array.from({ length: count }, (_, i) => {
    const angle = Math.acos(1 - (2 * (i + 0.5)) / count) + PI * 0.094 * (rand() - 0.5);
    const lon = TAU * (i * 0.618034 + rand() * 0.122);
    return {
      x: cos(lon) * sin(angle),
      y: sin(lon) * sin(angle),
      z: -cos(angle),
      shade: 0.059 * sin(i * 111),
    };
  });
}

// The difference between the two shortest chord lengths approaches zero on
// plate boundaries. Bake broad reflected light and the thin molten core separately.
export function volcanicRelief({ field }: PlanetNoise) {
  const centers = plateCenters();
  const rock = new Float32Array(WIDTH * HEIGHT);
  const heat = new Float32Array(rock.length);
  const halo = new Float32Array(rock.length);
  const phase = new Uint8Array(rock.length);
  for (let j = 0; j < HEIGHT; j++) {
    for (let i = 0; i < WIDTH; i++) {
      const k = j * WIDTH + i,
        x = i / WIDTH,
        y = j / HEIGHT;
      const region = field(x, y, 8, 51),
        warp = field(x, y, 16, 28),
        fold = field(x, y, 32, 19);
      const ridge = field(x, y, 64, 71),
        grit = field(x, y, 128, 12),
        dust = field(x, y, 256, 123);
      const grain = 0.3 * ridge + 0.33 * grit + 0.29 * dust;
      const lon =
        TAU *
        (x +
          0.012 * warp +
          0.0046 * fold +
          0.0021 * ridge +
          0.0013 * grit +
          0.0009 * dust +
          0.011 * field(x, y, 16, 7));
      const lat =
        PI *
        (y +
          0.024 * field(x, y, 16, 32) +
          0.01 * field(x, y, 32, 4) +
          0.0065 * ridge +
          0.003 * grit +
          0.002 * dust +
          0.019 * warp);
      const sx = cos(lon) * sin(lat),
        sy = sin(lon) * sin(lat),
        sz = -cos(lat);
      let nearest = 4,
        second = 4,
        shade = 0;
      for (const center of centers) {
        const d = (sx - center.x) ** 2 + (sy - center.y) ** 2 + (sz - center.z) ** 2;
        if (d < nearest) {
          second = nearest;
          nearest = d;
          shade = center.shade;
        } else if (d < second) second = d;
      }
      const width = 0.017 + 0.06 * clamp(0.46 + 0.54 * region + 0.56 * warp + 0.29 * fold);
      const gap = (sqrt(second) - sqrt(nearest)) / width;
      const vein =
        bell((warp + 0.36 * fold + 0.17 * ridge + 0.085 * grit + 0.033 * dust) * 19) *
        clamp(region * 2 + 0.46);
      const magma =
        bell(gap * 0.87) * clamp(0.73 + 0.24 * grain - 0.14 * warp + 0.14 * fold + 0.25 * region);
      const crust = clamp(0.34 + 0.23 * region + 0.19 * warp + 0.14 * fold + 0.33 * grain);
      rock[k] = clamp(0.62 * crust + 0.25 * grain + shade + 0.19 * bell(gap - 1.6) + 0.12 * vein);
      heat[k] = clamp(magma + 0.25 * bell(gap * 3.1) + 0.42 * vein);
      halo[k] = clamp(
        0.84 * bell(gap * 0.35) * clamp(0.83 + 0.43 * region + 0.2 * fold) + 0.23 * vein,
      );
      phase[k] = Math.round(4 * i + ((y * 4 + fold * 0.78) * WIDTH) / TAU) & (WIDTH - 1);
    }
  }
  return { rock, heat, halo, phase };
}

export function lavaPulse(phase: number, frame: number): number {
  return pulse[(phase - 2 * frame) & (WIDTH - 1)]!;
}
