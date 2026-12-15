import { drawShipShape, type ShipShapeId } from '../../packages/client/src/shipShapes';
import type { GameState } from '../../packages/shared-core/src/index';
import { fortressSiteOf } from '../../packages/shared-core/src/state/fortress';

export function fortressReadiness(state: GameState, fleetId: string): number {
  const site = fortressSiteOf(state, fleetId);
  const body = site && state.fleets[fleetId]?.units[0];
  return body && site?.fortress ? Math.min(1, (body.stationScale ?? 1) / site.fortress.level) : 1;
}

/** Same 24px local space as the completed hull. No hull HP participates in assembly. */
export function drawAssemblyHull(
  g: CanvasRenderingContext2D,
  shape: ShipShapeId,
  detail: boolean,
  ready: number,
): void {
  if (ready >= 1) {
    drawShipShape(g, shape, detail);
    return;
  }
  g.save();
  g.translate(12, 12);
  g.lineWidth = 1;
  g.setLineDash([2.4, 1.8]);
  g.strokeRect(-9, -9, 18, 18);
  g.setLineDash([]);
  g.beginPath();
  g.moveTo(-9, -9);
  g.lineTo(9, 9);
  g.moveTo(9, -9);
  g.lineTo(-9, 9);
  g.stroke();
  // From bare braces to fitted hull quadrants. The battery silhouettes appear last.
  for (let quadrant = 0; quadrant < 4; quadrant++) {
    if (ready >= (quadrant + 1) * 0.16) {
      g.beginPath();
      g.moveTo(2, -2);
      g.lineTo(3, -9);
      g.lineTo(8, -8);
      g.lineTo(9, -3);
      g.closePath();
      g.fill();
      g.stroke();
    }
    if (detail && ready >= 0.8) g.strokeRect(5, -12, 2, 5);
    g.rotate(Math.PI / 2);
  }
  g.fillRect(-2, -2, 4, 4);
  g.restore();
}
