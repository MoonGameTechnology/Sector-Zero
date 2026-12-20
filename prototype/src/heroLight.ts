import { glowOn } from './graphicsPrefs';
import { smooth } from './roadClash';

export const sat = (x: number) => Math.min(1, Math.max(0, x));
export function envelope(x: number, a: number, b: number, c: number, d: number): number {
  return smooth((x - a) / (b - a)) * (1 - smooth((x - c) / (d - c)));
}

/** Short-lived map effects share the same light falloff and low-FX setting. */
export function heroLight(g: CanvasRenderingContext2D) {
  const rich = glowOn();
  const glow = (x: number, y: number, w: number, h: number, col: string, k: number) => {
    if (!rich || k <= 0 || w <= 0 || h <= 0) return;
    g.save();
    g.translate(x, y);
    g.scale(w, h);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    gr.addColorStop(0, col);
    gr.addColorStop(0.24, col + '9c');
    gr.addColorStop(0.6, col + '2a');
    gr.addColorStop(1, col + '00');
    g.globalAlpha *= sat(k);
    g.fillStyle = gr;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  };
  const path = (col: string, k: number, w: number) => {
    const alpha = g.globalAlpha;
    g.globalAlpha *= sat(k);
    g.lineWidth = w;
    g.strokeStyle = col;
    g.stroke();
    g.globalAlpha = alpha;
  };
  const line = (x: number, y: number, X: number, Y: number, col: string, k: number, w = 1) => {
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(X, Y);
    path(col, k, w);
  };
  const arc = (r: number, ang: number, len: number, col: string, k: number, w = 1) => {
    g.beginPath();
    g.arc(0, 0, r, ang, ang + len);
    path(col, k, w);
  };
  const spoke = (an: number, r: number, R: number, col: string, k: number, w = 1) =>
    line(r * Math.cos(an), r * Math.sin(an), R * Math.cos(an), R * Math.sin(an), col, k, w);
  return { glow, line, path, arc, spoke };
}
