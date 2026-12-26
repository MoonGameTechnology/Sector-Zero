import { noise } from './regionalBrush';

export const WIDTH = 256;
export const HEIGHT = WIDTH / 2;
const { floor } = Math;

// Periodic value noise. Both the terrain and the impact rims wrap at the date line.
export function planetNoise() {
  const rand = noise(70219);
  const samples = Float32Array.from({ length: 256 * 256 }, () => rand(-1, 1));
  const smooth = (t: number) => t * t * (3 - 2 * t);
  function field(x: number, y: number, period: number, row: number) {
    const u = x * period,
      v = y * period * 0.5 + row;
    const a = floor(u) & (period - 1),
      b = (a + 1) & (period - 1);
    const c = (floor(v) & 255) * 256,
      d = ((floor(v) + 1) & 255) * 256;
    const dx = smooth(u - floor(u)),
      dy = smooth(v - floor(v));
    return (
      ((1 - dx) * samples[c + a]! + dx * samples[c + b]!) * (1 - dy) +
      ((1 - dx) * samples[d + a]! + dx * samples[d + b]!) * dy
    );
  }
  return { field, rand };
}
export type PlanetNoise = ReturnType<typeof planetNoise>;
