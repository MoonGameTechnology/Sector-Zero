import { readNum, writeRaw, type PrefStore } from './prefs';

/** Stream an audible loop and keep its position while its screen or the page is hidden. */
export function bindAudioLoop(audio: HTMLAudioElement, volume: () => number) {
  const doc = audio.ownerDocument;
  let active = false;
  let pageHidden = false;
  let blocked = false;
  let pending: Promise<void> | undefined;

  function sync(): void {
    const level = volume();
    if (!active || pageHidden || doc.hidden || level <= 0) {
      if (pending || !audio.paused) audio.pause();
      pending = undefined;
      return;
    }
    audio.volume = level;
    if (blocked || pending || !audio.paused) return;
    const attempt = audio.play();
    pending = attempt;
    // Autoplay may be blocked until the next gesture. An older attempt can also be
    // interrupted by a pause and settle after a newer attempt started.
    const settled = () => { if (pending === attempt) pending = undefined; };
    void attempt.then(settled, () => {
      if (pending === attempt) blocked = true;
      settled();
    });
  }

  const retry = () => { blocked = false; sync(); };
  doc.addEventListener('pointerup', retry);
  doc.addEventListener('click', retry);
  doc.addEventListener('keydown', retry);
  doc.addEventListener('visibilitychange', sync);
  doc.defaultView?.addEventListener('pagehide', () => { pageHidden = true; sync(); });
  doc.defaultView?.addEventListener('pageshow', () => { pageHidden = false; sync(); });
  return {
    show(visible: boolean) { active = visible; sync(); },
    sync,
  };
}

/** A fresh hub visit picks a new opener. Visibility and volume changes only pause playback. */
export function bindHubPlaylist(audio: HTMLAudioElement, volume: () => number, store: PrefStore | null) {
  const playback = bindAudioLoop(audio, volume);
  const tracks = Array.from(audio.querySelectorAll('source'), source => source.src);
  if (!tracks.length) return playback;

  const startKey = 'void.hubMusic.start';
  const trackKey = 'void.hubMusic.track';
  let opener = readNum(startKey, -1, 0, tracks.length - 1, store);
  let current = readNum(trackKey, -1, 0, tracks.length - 1, store);
  let inHub = false;
  function select(index: number): void {
    current = index;
    audio.src = tracks[index]!;
    writeRaw(trackKey, String(index), store);
  }
  audio.addEventListener('ended', () => {
    if (!inHub || !audio.ended) return;
    select((current + 1) % tracks.length);
    playback.sync();
  });
  return {
    sync: playback.sync,
    show(visible: boolean) {
      if (visible && !inHub) {
        const choices = tracks.map((_, i) => i).filter(i => i !== opener && i !== current);
        opener = choices[Math.floor(Math.random() * choices.length)] ?? (current + 1) % tracks.length;
        writeRaw(startKey, String(opener), store);
        select(opener);
      }
      inHub = visible;
      playback.show(visible);
    },
  };
}
