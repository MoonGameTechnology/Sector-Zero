/** Slot and hull scale in course-relative screen pixels. Shared with the loss animation,
 * so a destroyed tail aircraft breaks up in the same slot it occupied in flight. */
export function flightSlot(count: number, index: number) {
  if (count <= 1) return { x: 0, y: 0, scale: 1 };
  if (count <= 5) {
    const offset = count % 2 ? Math.ceil(index / 2) : Math.floor(index / 2) + 0.5;
    return {
      x: (Math.floor(count / 2) / 2 - offset) * 9,
      y: (index % 2 ? -1 : 1) * offset * (count === 2 ? 11 : 7),
      scale: count === 2 ? 0.8 : 0.62,
    };
  }
  const columns = Math.ceil(Math.sqrt(count));
  const row = Math.floor(index / columns);
  return {
    x: (index % columns - (Math.min(columns, count - row * columns) - 1) / 2) * 11,
    y: (row - (Math.ceil(count / columns) - 1) / 2) * 8,
    scale: 0.52,
  };
}

export function drawFlightFormation(
  ctx: CanvasRenderingContext2D, count: number, drawHull: (index: number) => void,
): void {
  if (count === 1) { drawHull(0); return; }
  for (let i = 0; i < count; i++) {
    const slot = flightSlot(count, i);
    ctx.save();
    ctx.translate(slot.x, slot.y);
    ctx.scale(slot.scale, slot.scale);
    drawHull(i);
    ctx.restore();
  }
}
