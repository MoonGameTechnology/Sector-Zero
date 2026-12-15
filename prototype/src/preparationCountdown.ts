import { t } from '../../localization/core';

/** A duration from the server avoids device clock skew. Recompute from the deadline
 * on each paint so throttled callbacks and missed seconds do not accumulate drift. */
export function preparationCountdown(remainingMs: number, paint: (label: string | null) => void): () => void {
  const deadline = performance.now() + remainingMs;
  let timer: ReturnType<typeof setTimeout>;
  function update(): void {
    const left = Math.max(0, deadline - performance.now());
    if (!left) return paint(null);
    const seconds = Math.ceil(left / 1000);
    const minutes = Math.floor(seconds / 60);
    const two = (n: number) => String(n).padStart(2, '0');
    const time = (minutes >= 60 ? Math.floor(minutes / 60) + ':' : '') +
      two(minutes % 60) + ':' + two(seconds % 60);
    paint(t('net.preparation', { time }));
    timer = setTimeout(update, left - (seconds - 1) * 1000);
  }
  update();
  return () => clearTimeout(timer);
}
