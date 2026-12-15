import { drawShipShape, type ShipShapeId } from '../../packages/client/src/shipShapes';

export const LAUNCH_ARRIVAL = 0.68;

type Point = { x: number; y: number };
export type MapOutcome =
  | { kind: 'bombard'; glyphs: string }
  | { kind: 'orbital'; shield: boolean; hull: boolean }
  | { kind: 'ground' }
  | { kind: 'launch'; shape: ShipShapeId; count: number };

function line(g: CanvasRenderingContext2D, x: number, y: number, endX: number, endY: number) {
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(endX, endY);
  g.stroke();
}

function arc(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  start: number,
  end: number,
) {
  g.beginPath();
  g.arc(x, y, r, start, end);
  g.stroke();
}

function caption(g: CanvasRenderingContext2D, text: string, x: number, y: number) {
  g.font = 'bold 12px system-ui';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 3;
  g.strokeStyle = '#061019';
  g.strokeText(text, x, y);
  g.fillText(text, x, y);
}

/** All geometry is local to the contact. The clock measures real display time at every match speed. */
export function paintMapOutcome(
  g: CanvasRenderingContext2D,
  fx: MapOutcome,
  from: Point,
  to: Point,
  elapsed: number,
  moving: boolean,
): void {
  const t = moving ? elapsed : 0.78;
  g.save();
  g.translate(to.x, to.y);
  g.globalAlpha *= Math.min(1, (1 - elapsed) * 4);
  g.lineCap = 'round';
  const dx = from.x - to.x,
    dy = from.y - to.y;
  if (fx.kind === 'bombard') {
    // Continuous fire is drawn with the fleet. Only a confirmed hit marks a building.
    g.fillStyle = '#ffe2a4';
    if (fx.glyphs) caption(g, fx.glyphs, 0, -24);
  } else if (fx.kind === 'orbital') {
    if (fx.shield) {
      g.strokeStyle = '#8eedff';
      g.lineWidth = 2.7;
      arc(g, 0, 0, 13 + t * 7, -2.9, -0.32);
      g.lineWidth = 1;
      arc(g, 0, 0, 17 + t * 7, -2.68, -0.56);
    }
    if (fx.hull) {
      g.strokeStyle = '#ffac70';
      g.lineWidth = 2.2;
      for (const angle of [0.2, 0.65, 1.2, 2.35]) {
        const x = Math.cos(angle),
          y = Math.sin(angle),
          r = 3 + t * 17;
        line(g, x * r, y * r, x * (r + 5), y * (r + 5));
      }
    }
  } else if (fx.kind === 'ground') {
    // Tracers stay low across the surface, visually separate from orbital fire.
    for (let i = 0; i < 3; i++) {
      const p = Math.min(1, Math.max(0, (t - i * 0.15) * 2));
      if (p === 0 || (moving && p === 1 && i !== 2)) continue;
      const sign = i % 2 === 0 ? 1 : -1,
        x = (-14 + p * 23) * sign,
        y = i * 4 - 3;
      g.lineWidth = 2;
      g.strokeStyle = i === 1 ? '#ffb387' : '#eee1b1';
      line(g, x - sign * 6, y + 2, x, y);
      if (p > 0.65) line(g, x - 1, y - 3, x + 2, y + 2);
    }
  } else {
    const p = Math.min(1, t / LAUNCH_ARRIVAL),
      lift = Math.sin(p * Math.PI) * 17;
    const x = dx * (1 - p) - lift,
      y = dy * (1 - p) - lift;
    if (p < 1) {
      g.translate(x, y);
      g.rotate(
        Math.atan2(
          -dy - 17 * Math.PI * Math.cos(p * Math.PI),
          -dx - 17 * Math.PI * Math.cos(p * Math.PI),
        ) +
          Math.PI / 2,
      );
      g.strokeStyle = '#99e6e8';
      g.fillStyle = '#173842';
      line(g, 0, 6, 0, 12);
      g.scale(0.62, 0.62);
      g.translate(-12, -12);
      drawShipShape(g, fx.shape, true);
    } else {
      g.strokeStyle = '#7adacb';
      g.lineWidth = 1.3;
      arc(g, 0, 0, 14, -2.8, -0.5);
      g.fillStyle = '#a4f3d5';
      caption(g, '+' + fx.count, 17, -15);
    }
  }
  g.restore();
}
