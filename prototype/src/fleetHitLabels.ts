import { drawFleetSign } from '../../packages/client/src/fleetCountBadge';

type Point = { x: number; y: number };
export interface HitBox extends Point {
  w: number;
  h: number;
}

// A short diagonal from the hull, then a horizontal run in the gap between counters.
const BEND = 15;
const offsets = [
  [22, 34],
  [28, 49],
  [64, 18],
  [82, 18],
  [84, 22], // Half the 44 px pitch of adjacent round gauges in a three-fleet line.
  [45, 62],
  [68, 34],
  [84, 50],
  [30, 84],
  [85, 83],
  [40, 110],
] as const;

function obstructed(pose: Point, side: number, dx: number, dy: number, b: HitBox): boolean {
  // Project the obstacle onto the two axes of the selected quadrant.
  const near = side > 0 ? b.x - pose.x : pose.x - b.x - b.w;
  const top = dy > 0 ? b.y - pose.y : pose.y - b.y - b.h;
  const far = near + b.w,
    bottom = top + b.h;
  if (far <= 0 || bottom <= 0 || near >= dx || top > Math.abs(dy)) return false;
  if (near <= 0 && top <= 0) return false; // the target's own hull
  if (far >= BEND && bottom >= Math.abs(dy)) return true;
  return (
    Math.max(0, near / BEND, top / Math.abs(dy)) < Math.min(1, far / BEND, bottom / Math.abs(dy))
  );
}

export function lossSlot(
  pose: Point,
  lost: number,
  blocked: HitBox[],
  width: number,
  height: number,
  outward = pose.x < width / 2 ? -1 : 1,
): HitBox | undefined {
  const w = 36 + String(lost).length * 9,
    h = 21;
  let fallback: HitBox | undefined;
  for (const side of [outward, -outward]) {
    for (const [dx, dy] of offsets) {
      const x = Math.round(pose.x + side * dx - (side < 0 ? w : 0));
      if (x < 3 || x + w > width - 3) continue;
      for (const up of [-1, 1]) {
        const y = Math.round(pose.y + up * dy - h / 2);
        if (y < 3 || y + h > height - 3) continue;
        if (
          blocked.some(
            (b) => x < b.x + b.w + 3 && x + w + 3 > b.x && y < b.y + b.h + 3 && y + h + 3 > b.y,
          )
        )
          continue;
        if (!blocked.some((b) => obstructed(pose, side, dx, y + h / 2 - pose.y, b)))
          return { x, y, w, h };
        fallback ??= { x, y, w, h };
      }
    }
  }
  return fallback;
}

export function paintLossTag(
  g: CanvasRenderingContext2D,
  pose: Point,
  box: HitBox,
  lost: number,
  ms: number,
  moving: boolean,
): void {
  const { x, y, w, h } = box;
  const end = x > pose.x ? x : x + w;
  const elbow = pose.x + (x > pose.x ? BEND : -BEND);
  const mid = y + h / 2;
  const angle = Math.atan2(mid - pose.y, elbow - pose.x);
  const sx = pose.x + Math.cos(angle) * 13,
    sy = pose.y + Math.sin(angle) * 13;
  const p = moving ? 1 - (1 - Math.min(1, ms / 120)) ** 3 : 1;
  g.save();
  if (moving) g.globalAlpha *= Math.max(0, Math.min(1, (1850 - ms) / 460, ms / 70));
  g.lineWidth = 1.15;
  g.strokeStyle = '#ff777a';
  g.beginPath();
  g.moveTo(sx, sy);
  g.lineTo(sx + (elbow - sx) * p, sy + (mid - sy) * p);
  const across = moving ? Math.max(0, Math.min(1, (ms - 120) / 80)) : 1;
  if (across > 0) g.lineTo(elbow + (end - elbow) * across, mid);
  g.stroke();
  g.fillStyle = '#fff1d9';
  g.beginPath();
  g.arc(sx, sy, 1.8, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  if (moving) g.globalAlpha *= Math.max(0, Math.min(1, (ms - 145) / 90));
  g.translate(x, y);
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(w - 5, 0);
  g.lineTo(w, 5);
  g.lineTo(w, h);
  g.lineTo(0, h);
  g.closePath();
  g.fillStyle = '#280f1b';
  g.fill();
  g.stroke();
  g.fillStyle = '#ff777a';
  g.fillRect(0, 0, 2.4, h);
  g.strokeStyle = '#ffb3af';
  g.lineWidth = 1.35;
  drawFleetSign(g, 7, h / 2);
  g.font = '700 14px ui-monospace,Menlo,monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ff918a';
  g.fillText('−' + lost, (w + 16) / 2, h / 2 + 0.5);
  g.restore();
}
