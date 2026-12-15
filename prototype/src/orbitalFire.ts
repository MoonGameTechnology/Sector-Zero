import { blitGlow, TAU } from './mapPalette';

interface Point {
  x: number;
  y: number;
}
type Pen = CanvasRenderingContext2D;
const PERIOD = 1200;
const GOLD = '#ffc673';
const CORE = '#fff3ce';
const AMBER = '#ff9038';

// A double salvo. Coordinates on the surface are fractions of the visible hemisphere.
const SHOTS = [
  {
    delay: 0,
    flight: 390,
    along: 0.52,
    across: -0.34,
    port: -1.45,
    sparks: [-1.06, 1.09],
    size: 0.77,
  },
  {
    delay: 290,
    flight: 430,
    along: 0.28,
    across: 0.27,
    port: 1.45,
    sparks: [-1.44, -0.44, 0.74, 1.41],
    size: 1,
  },
] as const;
type Shot = (typeof SHOTS)[number];
const FRONT_ARCS = [
  [0.1, 2.1],
  [2.28, 4.12],
  [4.36, 6.09],
] as const;

function stroke(
  g: Pen,
  x: number,
  y: number,
  endX: number,
  endY: number,
  color: string,
  width: number,
) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(endX, endY);
  g.stroke();
}

/** Project an expanding circle on the globe. Trim the portions behind its horizon. */
function surfaceWave(g: Pen, shot: Shot, radius: number, age: number) {
  const progress = age / 560;
  const spread = 0.12 + 1.85 * (1 - (1 - progress) ** 1.3);
  const radial = Math.hypot(shot.along, shot.across);
  const depth = Math.sqrt(1 - radial * radial);
  const cos = Math.cos(spread),
    sin = Math.sin(spread);
  const hidden = Math.acos(Math.max(-1, Math.min(1, (depth * cos) / (radial * sin))));
  const reach = radius * sin;
  g.beginPath();
  for (const [start, end] of FRONT_ARCS) {
    const a = Math.max(start, hidden),
      b = Math.min(end, TAU - hidden);
    if (a >= b) continue;
    // Each arc starts its own subpath; joining across the gaps draws spokes through the surface.
    const angle = Math.atan2(shot.across, shot.along);
    const x = shot.along * radius * cos,
      y = shot.across * radius * cos;
    const u = reach * depth * Math.cos(a),
      v = reach * Math.sin(a);
    g.moveTo(
      x + (u * shot.along - v * shot.across) / radial,
      y + (u * shot.across + v * shot.along) / radial,
    );
    g.ellipse(x, y, reach * depth, reach, angle, a, b);
  }
  g.strokeStyle = GOLD;
  g.lineWidth = 0.72;
  g.globalAlpha = (1 - progress) * shot.size;
  g.stroke();
}

function drawImpact(g: Pen, shot: Shot, radius: number, age: number, detailed: boolean) {
  const x = radius * shot.along,
    y = radius * shot.across;
  const hot = Math.exp(-age / 120) * shot.size;
  const ember = (1 - age / (PERIOD - shot.flight)) ** 2;
  g.globalAlpha = 1;
  blitGlow(AMBER, x, y, 11 * shot.size, hot);
  g.globalAlpha = ember;
  g.fillStyle = AMBER;
  g.beginPath();
  g.ellipse(x, y, 2.8 * shot.size, 1.35 * shot.size, 0, 0, TAU);
  g.fill();
  g.globalAlpha = hot;
  stroke(g, x, y - 4.2 * shot.size, x, y + 4.2 * shot.size, CORE, 0.95);
  if (!detailed) return;
  if (age < 560) surfaceWave(g, shot, radius, age);
  for (let i = 0; i < shot.sparks.length; i++) {
    const t = age - 26 - i * 9,
      life = 405 + 34 * i;
    if (t <= 0 || t >= life) continue;
    const fade = 1 - t / life;
    const distance = (16 + ((i * 7) % 12)) * (1 - Math.exp(-t / 238));
    const tail = Math.max(0, distance - (2.5 + i * 0.44) * fade);
    const dx = Math.cos(shot.sparks[i]!),
      dy = Math.sin(shot.sparks[i]!);
    g.globalAlpha = fade;
    stroke(g, x + dx * tail, y + dy * tail, x + dx * distance, y + dy * distance, GOLD, 0.65);
  }
}

/** Purely visual time. A fleet may enter view halfway through a salvo; no timer, particles
 * or pending callback survives a cancelled order, a change of scene or a lost contact. */
export function drawOrbitalFire(
  g: Pen,
  from: Point,
  to: Point,
  timeMs: number,
  radius: number,
  detailed: boolean,
) {
  const dx = from.x - to.x,
    dy = from.y - to.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 1) return;
  g.save();
  g.translate(to.x, to.y);
  g.rotate(Math.atan2(dy, dx));
  g.lineCap = 'round';
  g.globalCompositeOperation = 'lighter';
  for (const shot of SHOTS) {
    const age = (timeMs + PERIOD - shot.delay) % PERIOD;
    if (age >= shot.flight) {
      drawImpact(g, shot, radius, age - shot.flight, detailed);
      continue;
    }
    const muzzle = distance - Math.min(3.1, distance * 0.15);
    const flightX = radius * shot.along - muzzle,
      flightY = radius * shot.across - shot.port;
    const p = age / shot.flight,
      trail = Math.max(0, (age - 88) / shot.flight);
    const headX = muzzle + p * flightX,
      headY = shot.port + p * flightY;
    if (age < 180) {
      g.globalAlpha = 1;
      const flash = (1 - Math.exp(-age / 12)) * Math.exp(-age / 48);
      blitGlow(AMBER, muzzle, shot.port, 7, flash);
      g.globalAlpha = flash;
      stroke(g, muzzle, shot.port - 2.5, muzzle, shot.port + 2.5, GOLD, 0.8);
    }
    g.globalAlpha = 0.85;
    stroke(g, muzzle + trail * flightX, shot.port + trail * flightY, headX, headY, AMBER, 1.85);
    const core = (p + trail) / 2;
    g.globalAlpha = 1;
    stroke(g, muzzle + core * flightX, shot.port + core * flightY, headX, headY, CORE, 0.85);
  }
  g.restore();
}
