/**
 * Кольцо вокруг портрета героя (HPR-1.8.3, макет владельца 2026-12-09): кольцо — это таймер.
 * Полное голубое — герой на карте; голубая дуга — идёт мобилизация; янтарная — переоснащение;
 * красная — герой погиб и ждёт возвращения; без дуги — резерв. Одно решение на окно героев и
 * на кнопку входа с карты, чтобы оба места говорили одно и то же.
 */
export type HeroRingTone = 'map' | 'mobilizing' | 'refit' | 'dead' | 'reserve';

export interface HeroRing {
  tone: HeroRingTone;
  /** Доля пройденного пути 0…1: дуга растёт к полному кругу. */
  frac: number;
  /** Идущий отсчёт: дуга растёт от `since` к `at` сама, без пересборки разметки. */
  since?: number;
  at?: number;
}

/** Только то, что кольцу нужно знать о герое. */
export interface HeroRingInput {
  alive?: boolean;
  fleetId?: string;
  mobilization?: { startedAt: number; readyAt: number; queued?: boolean };
  cooldowns: { respawn?: number };
}

const clamp = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * `onMap` — корабль героя жив и стоит в партии; `refit` — срок переоснащения его корабля;
 * `respawnMs` — полный срок возвращения этого героя после гибели (с учётом модуля).
 */
export function heroRing(
  hero: HeroRingInput,
  now: number,
  onMap: boolean,
  respawnMs: number,
  refit?: { startedAt: number; doneAt: number },
): HeroRing {
  const m = hero.mobilization;
  if (m && !m.queued && m.readyAt > m.startedAt)
    return { tone: 'mobilizing', frac: clamp((now - m.startedAt) / (m.readyAt - m.startedAt)), since: m.startedAt, at: m.readyAt };
  if (m) return { tone: 'mobilizing', frac: 0 };
  if (hero.alive === false) {
    const back = hero.cooldowns.respawn ?? 0;
    if (back <= now || respawnMs <= 0) return { tone: 'reserve', frac: 0 };
    return { tone: 'dead', frac: clamp(1 - (back - now) / respawnMs), since: back - respawnMs, at: back };
  }
  if (onMap && refit && refit.doneAt > refit.startedAt)
    return {
      tone: 'refit',
      frac: clamp((now - refit.startedAt) / (refit.doneAt - refit.startedAt)),
      since: refit.startedAt,
      at: refit.doneAt,
    };
  return onMap ? { tone: 'map', frac: 1 } : { tone: 'reserve', frac: 0 };
}
