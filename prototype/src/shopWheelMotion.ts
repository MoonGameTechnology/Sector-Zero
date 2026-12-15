/** Keep the spin clock independent of shop repaints and of the payment's round trip. */
const revolution = 800;
const launch = 400;
const minimumSpin = 850;
const braking = 2400;

export interface WheelMotion {
  phase: 'idle' | 'spinning' | 'landing' | 'won';
  from: number;
  to: number;
  since: number;
  animated: boolean;
}

export function wheelMotion(repaint: () => void) {
  let state: WheelMotion = { phase: 'idle', from: 0, to: 0, since: 0, animated: true };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reset = () => {
    clearTimeout(timer);
    timer = undefined;
    state = { ...state, phase: 'idle', from: 0, to: 0, since: 0 };
  };
  return {
    read: () => state,
    reset,
    start(animated: boolean) {
      clearTimeout(timer);
      timer = undefined;
      state = { phase: 'spinning', from: state.to % 360, to: 0, since: performance.now(), animated };
    },
    land(index: number, sectors: number) {
      if (state.phase !== 'spinning' || index < 0) return;
      const now = performance.now();
      const elapsed = now - state.since;
      if (state.animated && elapsed < minimumSpin) {
        timer ??= setTimeout(() => { timer = undefined; repaint(); }, minimumSpin - elapsed);
        return;
      }
      const from = (state.from + Math.max(0, elapsed - launch / 2) * 360 / revolution) % 360;
      const stop = index * 360 / sectors;
      const to = from + 720 + (stop - from + 360) % 360;
      state = { ...state, from, to, phase: state.animated ? 'landing' : 'won', since: now };
      if (state.animated) timer = setTimeout(() => {
        state = { ...state, phase: 'won', since: performance.now() };
        repaint();
      }, braking);
    },
  };
}

export function wheelMotionStyle(m: WheelMotion): string {
  const age = Math.max(0, performance.now() - m.since);
  const stop = m.phase === 'won' ? m.to % 360 : m.to;
  return `--from:${m.from / 360};--stop:${stop / 360};--age:-${age}ms;--cruise-delay:${launch - age}ms;--launch:${launch}ms;--lap:${revolution}ms;--brake:${braking}ms`;
}
