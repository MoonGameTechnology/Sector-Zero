import { clamp, noise, TAU } from './regionalBrush';
import { WIDTH, HEIGHT, type PlanetNoise } from './planetTexture';

const { cos, sin, exp, floor, ceil, max, min, abs } = Math;

// Longitude, colatitude, scale and tilt of the outcrops in the surface atlas.
const clusters = [
  [0.388, 0.56, 1.12, -0.25],
  [0.407, 0.622, 0.59, 0.63],
  [0.54, 0.455, 0.78, -1.34],
  [0.337, 0.307, 0.7, 0.21],
  [0.543, 0.724, 0.97, 0.74],
  [0.264, 0.54, 0.73, 0.11],
  [0.16, 0.33, 0.79, 0.55],
  [0.13, 0.683, 1.13, 0.34],
  [0.128, 0.63, 0.4, -0.78],
  [0.697, 0.365, 1.12, 0.83],
  [0.807, 0.65, 1.27, -0.63],
  [0.768, 0.62, 0.64, 0.65],
  [0.889, 0.373, 0.84, 0.42],
  [0.947, 0.513, 0.89, -0.42],
  [0.895, 0.772, 0.52, 0.52],
  [0.7, 0.751, 0.7, -0.31],
  [0.6, 0.25, 0.58, 1.2],
] as const;

// Supersample the thin crystal faces once so their tips survive at map scale.
function druses() {
  const rand = noise(3314672329);
  const stride = WIDTH * 2;
  const light = new Float32Array(stride * HEIGHT * 2);
  const violet = new Float32Array(light.length);
  for (const [u, v, size, tilt] of clusters) {
    const hue = rand();
    const scale = (size * stride) / 1024;
    function shard(
      x: number,
      y: number,
      angle: number,
      length: number,
      width: number,
      tone: number,
    ) {
      const cx = u * stride + (x * cos(tilt) - y * sin(tilt)) * scale;
      const cy = v * HEIGHT * 2 + (x * sin(tilt) + y * cos(tilt)) * scale;
      const c = cos(tilt + angle),
        s = sin(tilt + angle);
      const h = length * scale,
        w = width * scale;
      const tipX = cx + s * h,
        tipY = cy - c * h;
      const bright = rand(0.48, 0.66),
        dark = rand(0.11, 0.29),
        cap = rand(0.9, 1),
        side = rand(0.58, 0.8);
      for (
        let j = max(0, floor(min(cy, tipY) - w));
        j <= min(2 * HEIGHT - 1, ceil(max(cy, tipY) + w));
        j++
      ) {
        for (let i = floor(min(cx, tipX) - w); i <= ceil(max(cx, tipX) + w); i++) {
          // Inverse projection onto a tapered prism with a pointed cap.
          const dx = i - cx,
            dy = j - cy,
            along = (dx * s - dy * c) / h;
          if (along < 0 || along > 1) continue;
          const across = (dx * c + dy * s) / w;
          const span = min(0.64 + 0.55 * along, (1 - along) * 2.95);
          if (abs(across) > span) continue;
          const k = j * stride + (i & (stride - 1));
          const ridge = across - 0.21;
          const head = along > 0.59 + 0.08 * abs(ridge);
          const facet = ridge < 0 ? bright : dark;
          const tip = ridge < 0 ? cap : side;
          const edge = abs(ridge) < 0.08 || across < -0.86 * span;
          light[k] = edge ? 0.98 : head ? tip : facet;
          violet[k] = light[k]! * clamp(tone);
        }
      }
    }
    // Scatter small fragments around each fan, with the brightest spear on top.
    for (let i = 0; i < 30; i++) {
      const a = rand() * TAU,
        d = 12 + rand() ** 2 * 46;
      shard(
        d * cos(a),
        d * sin(a) * 0.7,
        a + rand(),
        rand(3, 14),
        rand(1.1, 2.8),
        hue + rand(-0.21, 0.18),
      );
    }
    for (let i = 0; i < 11; i++) {
      const angle = rand(-2.3, 2.3);
      shard(rand(-8, 11), rand(-4, 4), angle, rand(20, 42), rand(3.8, 6.7), hue + rand(0, 0.23));
    }
    shard(-3, 6, 0.22, 50, 9, hue - 0.18);
    for (let i = 0; i < 9; i++)
      shard(rand(-7, 6), rand(4, 11), rand() * TAU, rand(5, 18), rand(1, 4), hue + rand(0, 0.21));
  }
  return { light, violet, stride };
}

export function crystallineRelief({ field }: PlanetNoise) {
  const { light, violet, stride } = druses();
  const layer = () => new Uint8ClampedArray(WIDTH * HEIGHT);
  const red = layer(),
    green = layer(),
    blue = layer(),
    sparkle = layer();
  const mean = (map: Float32Array, k: number) =>
    (map[k]! + map[k + 1]! + map[k + stride]! + map[k + stride + 1]!) * 0.25;
  for (let j = 0; j < HEIGHT; j++) {
    for (let i = 0; i < WIDTH; i++) {
      const x = i / WIDTH,
        y = j / HEIGHT;
      const rough =
        field(x, y, 8, 7) * 0.48 + field(x, y, 16, 54) * 0.23 + field(x, y, 32, 23) * 0.38;
      const grain =
        field(x, y, 64, 3) * 0.14 + field(x, y, 128, 12) * 0.17 + field(x, y, 256, 123) * 0.31;
      const rock = clamp(0.39 + 0.83 * rough + grain);
      let glow = 0;
      for (const [u, v, size] of clusters) {
        const dx = abs(x - u),
          dy = y - v;
        const distance = (4 * min(dx, 1 - dx) ** 2 + dy * dy) / (size * size);
        if (distance < 0.08) glow += exp(-70 * distance);
      }
      const k = j * WIDTH + i,
        sub = 2 * (j * stride + i);
      const face = mean(light, sub),
        purple = mean(violet, sub);
      const edge = clamp((face - 0.59) * 2.6);
      red[k] = 26 * rock + 40 * glow + face * 58 + purple * 82 + edge * 115;
      green[k] = 59 * rock + 49 * glow + face * 174 - purple * 110 + edge * 104;
      blue[k] = 91 * rock + 115 * glow + face * 260;
      sparkle[k] = face * 330;
    }
  }
  return { red, green, blue, sparkle };
}
