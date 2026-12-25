import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gameCss } from '../gameSheets.mjs';
import {
  defaultGlowFx,
  fxBlur,
  glowOn,
  setGlowFx,
  starfieldOn,
  setStarfield,
  showFpsOn,
  setShowFps,
  motionOn,
  setMotion,
  fxBreath,
  setWindowOpacity,
  windowAlpha,
  windowOpacityPct,
  WINDOW_OPACITY_DEFAULT,
  setUiScale,
  uiScalePct,
  UI_SCALE_DEFAULT,
  mapSharpChosen,
  mapSharpOn,
  mapSlowSeen,
  markMapSlow,
  setMapSharp,
} from './graphicsPrefs';

// REFM-21. Модуль читает окружающее хранилище на импорте, поэтому тесты работают с ЖИВЫМ
// состоянием: каждый возвращает тумблер туда, где нашёл, — иначе порядок файлов начнёт
// влиять на результат.
function around<T>(read: () => boolean, write: (v: boolean) => void, body: () => T): T {
  const before = read();
  try {
    return body();
  } finally {
    write(before);
  }
}

describe('графика — свечение по умолчанию', () => {
  it('на сенсорном устройстве выключено, с мышью — включено', () => {
    expect(defaultGlowFx(true)).toBe(false);
    expect(defaultGlowFx(false)).toBe(true);
  });
});

describe('графика — кран размытия', () => {
  it('свечение включено — размытие проходит как есть', () => {
    around(glowOn, setGlowFx, () => {
      setGlowFx(true);
      expect(fxBlur(8)).toBe(8);
      expect(fxBlur(0)).toBe(0);
    });
  });

  it('свечение выключено — ЛЮБОЕ размытие обнуляется (не только диски свечения)', () => {
    around(glowOn, setGlowFx, () => {
      setGlowFx(false);
      expect(fxBlur(8)).toBe(0);
      expect(fxBlur(20)).toBe(0);
    });
  });

  it('кран переключается туда и обратно, не залипая', () => {
    around(glowOn, setGlowFx, () => {
      setGlowFx(false);
      expect(fxBlur(6)).toBe(0);
      setGlowFx(true);
      expect(fxBlur(6)).toBe(6);
    });
  });

  it('состояние крана и геттер не расходятся', () => {
    around(glowOn, setGlowFx, () => {
      setGlowFx(false);
      expect(glowOn()).toBe(false);
      expect(fxBlur(1)).toBe(0);
      setGlowFx(true);
      expect(glowOn()).toBe(true);
      expect(fxBlur(1)).toBe(1);
    });
  });
});

describe('графика — звёздное поле', () => {
  it('переключается и читается', () => {
    around(starfieldOn, setStarfield, () => {
      setStarfield(false);
      expect(starfieldOn()).toBe(false);
      setStarfield(true);
      expect(starfieldOn()).toBe(true);
    });
  });
});

describe('графика — счётчик кадров', () => {
  it('переключается и читается', () => {
    around(showFpsOn, setShowFps, () => {
      setShowFps(true);
      expect(showFpsOn()).toBe(true);
      setShowFps(false);
      expect(showFpsOn()).toBe(false);
    });
  });
});

// ПК-раскладка увеличивает интерфейс одним списком селекторов `zoom:var(--pcz)`. Окно,
// забытое в этом списке, едет 1× посреди 1.5× — игрок видит в нём чужой мелкий шрифт и
// никакой тест этого не замечает (`#buildwin` так и прожил). Окна-братья по оболочке
// `.twbox` объявлены в разметке одинаково, поэтому список сверяется с ней.
describe('CSS: ни одно окно не забыто в списке ПК-зума', () => {
  const css = gameCss();
  const markup = readFileSync(fileURLToPath(new URL('../build.mjs', import.meta.url)), 'utf8');
  // Комментарии вырезаются ПЕРЕД разбором: они называют те же id (в т.ч. «#buildwin
  // здесь забыли»), и сканер, читающий их наравне с селекторами, охранял бы сам себя.
  const zoomList = css.slice(0, css.indexOf('{zoom:var(--pcz')).replace(/\/\*[\s\S]*?\*\//g, '');
  const zoomed = new Set(zoomList.slice(zoomList.lastIndexOf('@media')).match(/#[\w-]+/g) ?? []);

  it('список вообще найден — иначе сканер охраняет пустоту', () => {
    expect(zoomed.size).toBeGreaterThan(20);
  });

  it('каждое окно с оболочкой .twbox зумится вместе с остальным интерфейсом', () => {
    const windows = [...markup.matchAll(/id="([\w-]+)"><div class="twbox"/g)].map((m) => m[1]);
    expect(windows.length).toBeGreaterThanOrEqual(4);
    for (const id of windows) expect(zoomed.has(`#${id}`), id).toBe(true);
  });
});

describe('графика — непрозрачность окон', () => {
  it('от самого прозрачного стекла до сплошного фона, края зажаты', () => {
    expect(windowAlpha(0)).toBe(0.1);
    expect(windowAlpha(100)).toBe(1);
    expect(windowAlpha(-20)).toBe(0.1);
    expect(windowAlpha(250)).toBe(1);
    expect(windowAlpha(Number.NaN)).toBe(windowAlpha(WINDOW_OPACITY_DEFAULT));
  });

  it('по умолчанию — прежнее стекло (.94) с точностью до шага ползунка', () => {
    expect(Math.abs(windowAlpha(WINDOW_OPACITY_DEFAULT) - 0.94)).toBeLessThanOrEqual(0.02);
  });

  it('значение сохраняется и читается, мусор становится значением по умолчанию', () => {
    const before = windowOpacityPct();
    try {
      setWindowOpacity(35);
      expect(windowOpacityPct()).toBe(35);
      setWindowOpacity(140);
      expect(windowOpacityPct()).toBe(100);
      setWindowOpacity(Number.NaN);
      expect(windowOpacityPct()).toBe(WINDOW_OPACITY_DEFAULT);
    } finally {
      setWindowOpacity(before);
    }
  });
});

describe('графика — размер интерфейса ПК (UIX-2.2)', () => {
  it('80–150 % с шагом 10, края зажаты, мусор — 100 %', () => {
    const before = uiScalePct();
    try {
      setUiScale(130);
      expect(uiScalePct()).toBe(130);
      setUiScale(124);
      expect(uiScalePct()).toBe(120);
      setUiScale(200);
      expect(uiScalePct()).toBe(150);
      setUiScale(50);
      expect(uiScalePct()).toBe(80);
      setUiScale(Number.NaN);
      expect(uiScalePct()).toBe(UI_SCALE_DEFAULT);
    } finally {
      setUiScale(before);
    }
  });
});

describe('графика — независимость тумблеров', () => {
  it('выключенное свечение не гасит звёздное поле', () => {
    around(glowOn, setGlowFx, () =>
      around(starfieldOn, setStarfield, () => {
        setStarfield(true);
        setGlowFx(false);
        expect(starfieldOn()).toBe(true); // разные настройки — разные ключи
        expect(fxBlur(4)).toBe(0);
      }),
    );
  });
});

// Движение: кран `fxBreath` — аналог `fxBlur`, но для колебания слоёв.
describe('движение слоёв', () => {
  const b = { period: 200, base: 0.5, amp: 0.5 };

  it('включённое движение колеблет значение вокруг середины', () => {
    around(motionOn, setMotion, () => {
      setMotion(true);
      // Четверть периода от нуля — синус в максимуме: середина + весь размах.
      expect(fxBreath((Math.PI / 2) * b.period, b)).toBeCloseTo(1, 6);
      expect(fxBreath(0, b)).toBeCloseTo(0.5, 6);
    });
  });

  it('выключенное движение ЗАМОРАЖИВАЕТ слой в середине, а не прячет его', () => {
    around(motionOn, setMotion, () => {
      setMotion(false);
      // Ключевое: значение не ноль. Слой остаётся видимым — уходит только качание,
      // иначе «поддержка reduced motion» отнимала бы у игрока сигнал вместе с движением.
      for (const now of [0, 137, (Math.PI / 2) * b.period, 99_999]) {
        expect(fxBreath(now, b)).toBe(b.base);
      }
    });
  });
});

it('названия областей включены по умолчанию, а выключение переживает загрузку', async () => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  try {
    vi.resetModules();
    const prefs = await import('./graphicsPrefs');
    expect(prefs.regionNamesOn()).toBe(true);
    prefs.setRegionNames(false);
    vi.resetModules();
    expect((await import('./graphicsPrefs')).regionNamesOn()).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});

// Чёткая карта (`decisions/mapSharpness.ts`). Вердикт «слабое» назад не отменяется, поэтому
// блок стоит последним в файле: после него устройство остаётся слабым.
describe('графика — чёткая карта', () => {
  it('без выбора и вердикта карта чёткая, слабое устройство её снимает', () => {
    expect(mapSharpChosen()).toBeNull();
    expect(mapSlowSeen()).toBe(false);
    expect(mapSharpOn()).toBe(true);
    markMapSlow();
    expect(mapSlowSeen()).toBe(true);
    expect(mapSharpOn()).toBe(false);
  });

  it('ВЫБОР ИГРОКА СИЛЬНЕЕ ВЕРДИКТА в обе стороны', () => {
    markMapSlow();
    setMapSharp(true);
    expect(mapSharpChosen()).toBe(true);
    expect(mapSharpOn()).toBe(true);
    setMapSharp(false);
    expect(mapSharpChosen()).toBe(false);
    expect(mapSharpOn()).toBe(false);
  });
});

// Движение на слабом устройстве (`decisions/mapSharpness.ts`, правило 5) — на свежей загрузке
// модуля: блоки выше уже выбрали движение тумблером.
describe('графика — слабое устройство останавливает слои', () => {
  it('без выбора игрока вердикт «слабое» выключает движение, а выбор сильнее вердикта', async () => {
    vi.resetModules();
    const prefs = await import('./graphicsPrefs');
    expect(prefs.motionChosen()).toBeNull();
    expect(prefs.reducedMotionAsked()).toBe(false);
    expect(prefs.motionOn()).toBe(true);
    prefs.markMapSlow();
    expect(prefs.motionOn()).toBe(false);
    // Слой стоит в середине размаха — виден, но не качается.
    expect(prefs.fxBreath(1234, { period: 200, base: 0.5, amp: 0.5 })).toBe(0.5);
    prefs.setMotion(true);
    expect(prefs.motionChosen()).toBe(true);
    expect(prefs.motionOn()).toBe(true);
  });
});

it('границы провинций сохраняются на устройстве, неизвестное значение даёт классический вид', async () => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  const reload = async () => {
    vi.resetModules();
    return import('./graphicsPrefs');
  };
  try {
    expect((await reload()).borderStyle()).toBe('classic');
    for (const style of ['aurora', 'honeycomb', 'beacons', 'classic'] as const) {
      (await reload()).setBorderStyle(style);
      expect((await reload()).borderStyle()).toBe(style);
    }
    values.set('void.borderStyle', 'broken');
    expect((await reload()).borderStyle()).toBe('classic');
  } finally {
    vi.unstubAllGlobals();
    vi.resetModules();
  }
});
