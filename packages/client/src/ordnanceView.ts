import type { GameState } from '@void/shared-core';
import { drawFlightFormation } from './flightFormation';
import { drawMineShape } from './mineShape';

/** Input MUST be the server projection or visibleOrdnance, never unfiltered state. */
export function drawOrdnance(
  g: CanvasRenderingContext2D,
  ord: GameState['ordnance'],
  viewer: string,
  project: (p: { x: number; y: number }) => { x: number; y: number },
  scale: number,
): void {
  if (!ord) return;
  g.save();
  // Only a charge still being installed is drawn here: a standing mine (SM-3.7a) and a
  // flying missile (SM-3.7b) are fleets, drawn wherever the fleet fog lets the viewer see them.
  for (const mine of ord.installations) {
    const p = project(mine.position);
    const color = mine.owner === viewer ? '#60dbe8' : '#ffac62';
    g.save();
    g.translate(p.x, p.y);
    g.scale(0.8, 0.8);
    g.translate(-12, -12);
    g.strokeStyle = color;
    g.fillStyle = 'rgba(20,60,70,.12)';
    g.lineWidth = 1.2;
    g.setLineDash([2, 2]);
    g.shadowBlur = 0;
    drawMineShape(g, scale >= 0.9);
    g.restore();
  }
  g.restore();
}

// Hull profiles in screen pixels, nose to the right. The outline always carries the owner colour.
type MissileHull = { accent: string; points: ReadonlyArray<readonly [number, number]> };
const MISSILE_HULLS: Readonly<Record<string, MissileHull>> = {
  cruise_missile: {
    accent: '#63e2ed',
    points: [[11, 0], [2, -2], [-6, -5], [-5, -1], [-7, 0], [-5, 1], [-6, 5], [2, 2]],
  },
  shard_missile: {
    accent: '#ffbd59',
    points: [[10, 0], [-1, -2], [3, -6], [-7, -4], [-5, 0], [-7, 4], [3, 6], [-1, 2]],
  },
  nuclear_missile: {
    accent: '#e9a2ff',
    points: [[9, 0], [6, -4], [0, -5], [-7, -4], [-8, -2], [-8, 2], [-7, 4], [0, 5], [6, 4]],
  },
};
const MINE_ROCKET: MissileHull = { accent: '#f3e2be', points: [[9, 0], [-5, -3], [-3, 0], [-5, 3]] };

/**
 * Draw the missile’s profile along its course and a dashed line to its target.
 * Both positions use screen coordinates. The outline identifies its owner.
 */
export function drawMissile(
  g: CanvasRenderingContext2D,
  at: { x: number; y: number },
  to: { x: number; y: number },
  color: string,
  unit: string | undefined,
  label?: string,
  count = 1,
  drawPath?: () => void,
): void {
  g.save();
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = 1.4;
  if (drawPath) drawPath();
  else {
    g.setLineDash([3, 4]);
    g.beginPath();
    g.moveTo(at.x, at.y);
    g.lineTo(to.x, to.y);
    g.stroke();
  }
  g.setLineDash([]);
  g.translate(at.x, at.y);
  g.rotate(Math.atan2(to.y - at.y, to.x - at.x));
  const hull = (unit && MISSILE_HULLS[unit]) || MINE_ROCKET;
  drawFlightFormation(g, count, () => {
    g.beginPath();
    g.moveTo(-6, 0);
    g.lineTo(-14, 0);
    g.stroke();
    g.beginPath();
    g.moveTo(hull.points[0]![0], hull.points[0]![1]);
    for (let i = 1; i < hull.points.length; i++) {
      const [x, y] = hull.points[i]!;
      g.lineTo(x, y);
    }
    g.closePath();
    g.fillStyle = '#182633';
    g.fill();
    g.stroke();
    g.strokeStyle = hull.accent;
    g.lineWidth = 2;
    g.beginPath();
    if (unit === 'nuclear_missile') {
      g.moveTo(-2, -4);
      g.lineTo(-2, 4);
    } else {
      g.moveTo(-3, 0);
      g.lineTo(4, 0);
    }
    g.stroke();
  });
  g.restore();
  if (label) {
    g.save();
    g.fillStyle = color;
    g.font = '11px sans-serif';
    g.textAlign = 'center';
    g.fillText(label, at.x, at.y - 14);
    g.restore();
  }
}
