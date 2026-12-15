/** Some mobile browsers allow an orientation lock only in fullscreen or standalone mode. */
export function preferPhonePortrait(win: Window = window): void {
  const orientation = win.screen.orientation as (ScreenOrientation & {
    lock?: (type: 'portrait') => Promise<void>;
  }) | undefined;
  const lock = orientation?.lock?.bind(orientation);
  if (!lock) return;

  const doc = win.document;
  const apply = (): void => {
    if (doc.hidden || !win.matchMedia('(pointer: coarse)').matches ||
        Math.min(win.screen.width, win.screen.height) >= 600) return;
    lock('portrait').catch(() => {
      // A regular tab can reject the request; keep playing in the same viewport.
    });
  };

  apply();
  doc.addEventListener('visibilitychange', apply);
  doc.addEventListener('fullscreenchange', () => { if (doc.fullscreenElement) apply(); });
}
