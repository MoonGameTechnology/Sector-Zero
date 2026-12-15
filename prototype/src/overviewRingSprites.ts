import { drawSchematicNode } from '../../packages/client/src/mapLod';

/** Rings painted on whole device pixels over the stretched overview of a large board. */
export class OverviewRingSprites {
  private readonly entries = new Map<string, CanvasRenderingContext2D | null>();

  constructor(private readonly options: CanvasRenderingContext2DSettings | undefined,
    private readonly invalidateComposite: () => void) {}

  clear(): void {
    this.entries.clear();
  }

  get(radius: number, dpr: number): HTMLCanvasElement | null {
    const key = `${radius}:${dpr}`;
    const cached = this.entries.get(key);
    if (cached !== undefined) return cached && !cached.isContextLost?.() ? cached.canvas : null;

    const sprite = document.createElement('canvas');
    sprite.width = sprite.height = Math.ceil((2 * radius + 2) * dpr);
    const ctx = sprite.getContext('2d', this.options);
    this.entries.set(key, ctx);
    if (!ctx) return null;

    const forget = (): void => {
      if (this.entries.get(key) !== ctx) return;
      this.entries.delete(key);
      this.invalidateComposite();
    };
    sprite.addEventListener('contextlost', forget);
    sprite.addEventListener('contextrestored', forget);
    if (ctx.isContextLost?.()) return null;

    const center = sprite.width / dpr / 2;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawSchematicNode(ctx, { x: center, y: center }, radius);
    return sprite;
  }
}
