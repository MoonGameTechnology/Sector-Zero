import { describe, it, expect, beforeAll, vi } from 'vitest';
import { setLocale, t } from '../../localization/runtime';
import { DEFAULT_PHONE_BAR, PHONE_PINNABLE } from '../../decisions/phoneNav';
import {
  settingsBoxHtml,
  initSettings,
  PALETTES,
  SETTINGS_TABS,
  type SettingsView,
  type SettingsHost,
} from './settingsOverlay';

// REFM-22: locale pinned RU (see format.test.ts — Node has no browser language, so the
// runtime would fall back to EN and the label assertions would drift).
beforeAll(() => setLocale('ru'));

const viewOf = (over: Partial<SettingsView> = {}): SettingsView => ({
  sweepOpacity: 1,
  ownPings: true,
  glow: true,
  borderStyle: 'classic',
  starfield: true,
  regionNames: true,
  motion: true,
  fps: false,
  frameRate: '60',
  musicOn: true,
  effectsOn: true,
  soundOn: true,
  volume: 0.5,
  musicVolume: 0.7,
  youColor: '#00ffcc',
  neutralColor: '#446677',
  palette: 'classic',
  ...over,
});

/** Окно без DOM: разметка строкой, элементы ищутся по id внутри неё. */
function fakeWin() {
  let handler: ((ev: unknown) => void) | null = null;
  let html = '';
  let renderCount = 0;
  const classes = new Set<string>();
  const nodes = new Map<
    string,
    {
      checked: boolean;
      value: string;
      textContent: string;
      hidden: boolean;
      attributes: Record<string, string>;
      on: Record<string, () => void>;
      dataset: Record<string, string>;
    }
  >();
  const make = () => ({
    checked: false,
    value: '',
    textContent: '',
    hidden: false,
    attributes: {} as Record<string, string>,
    on: {} as Record<string, () => void>,
    dataset: {} as Record<string, string>,
    addEventListener(type: string, h: () => void) {
      this.on[type] = h;
    },
    setAttribute(name: string, value: string) {
      this.attributes[name] = value;
    },
  });
  const el = {
    get innerHTML() {
      return html;
    },
    set innerHTML(value: string) {
      html = value;
      renderCount++;
      nodes.clear();
    },
    classList: {
      add: (c: string) => classes.add(c),
      remove: (c: string) => classes.delete(c),
      contains: (c: string) => classes.has(c),
    },
    addEventListener: (_t: string, h: (ev: unknown) => void) => {
      handler = h;
    },
    querySelector: (sel: string) => {
      const id = sel.replace(/^#/, '');
      if (!el.innerHTML.includes(`id="${id}"`)) return null;
      if (!nodes.has(id)) {
        const node = make();
        const position = el.innerHTML.indexOf(`id="${id}"`);
        const tag = el.innerHTML.slice(position, el.innerHTML.indexOf('>', position));
        node.hidden = /\shidden(?:\s|$)/.test(tag);
        nodes.set(id, node);
      }
      return nodes.get(id) as never;
    },
    querySelectorAll: (sel: string) => {
      // Кнопки вкладок — из разметки, как в живом окне: вкладки, которой нет, нет и тут.
      if (sel.includes('data-settab')) {
        return [...el.innerHTML.matchAll(/data-settab="([a-z]+)"/g)].map(([, id]) => {
          const key = `tab:${id}`;
          if (!nodes.has(key)) {
            const n = make() as never as { dataset: Record<string, string> };
            n.dataset.settab = id!;
            nodes.set(key, n as never);
          }
          return nodes.get(key) as never;
        });
      }
      // Места и окна нижней панели (UIX-3.3) и единица дохода — тоже из разметки.
      const bar = /data-(barslot|baritem|rate)/.exec(sel)?.[1];
      if (bar) {
        return [...el.innerHTML.matchAll(new RegExp(`data-${bar}="([a-z0-9]+)"`, 'g'))].map(([, id]) => {
          const key = `${bar}:${id}`;
          if (!nodes.has(key)) {
            const n = make() as never as { dataset: Record<string, string> };
            n.dataset[bar] = id!;
            nodes.set(key, n as never);
          }
          return nodes.get(key) as never;
        });
      }
      if (!sel.includes('data-pal')) return [];
      return PALETTES.map((p) => {
        const key = `pal:${p.id}`;
        if (!nodes.has(key)) {
          const n = make() as never as { dataset: Record<string, string> };
          n.dataset.pal = p.id;
          nodes.set(key, n as never);
        }
        return nodes.get(key) as never;
      });
    },
  };
  return {
    el: el as unknown as HTMLElement,
    html: () => el.innerHTML,
    renderCount: () => renderCount,
    shown: () => classes.has('show'),
    node: (id: string) => nodes.get(id),
    fire: (id: string, type = 'change') => nodes.get(id)?.on[type]?.(),
    firePalette: (pal: string) => nodes.get(`pal:${pal}`)?.on.click?.(),
    /** Нажать место нижней панели или окно для него. */
    barSlot: (i: number) => nodes.get(`barslot:${i}`)?.on.click?.(),
    barItem: (id: string) => nodes.get(`baritem:${id}`)?.on.click?.(),
    /** Нажать кнопку единицы дохода. */
    rate: (id: string) => nodes.get(`rate:${id}`)?.on.click?.(),
    /** Нажать вкладку. Узлы строятся при отрисовке — тут их только находим. */
    tab: (id: string) => nodes.get(`tab:${id}`)?.on.click?.(),
    /** Клавиша на кнопке вкладки. */
    tabKey: (id: string, key: string) => {
      let prevented = false;
      const handler = nodes.get(`tab:${id}`)?.on.keydown as unknown as
        | ((e: { key: string; preventDefault(): void }) => void)
        | undefined;
      handler?.({ key, preventDefault: () => (prevented = true) });
      return prevented;
    },
    /** Какая вкладка выбрана по разметке. */
    selected: () => /data-settab="([a-z]+)" aria-controls="set-panel" aria-selected="true"/.exec(el.innerHTML)?.[1],
    backdrop: () => handler?.({ target: el }),
  };
}

function wired(over: Partial<SettingsHost> = {}, view: SettingsView = viewOf()) {
  const win = fakeWin();
  const calls: Array<[string, unknown]> = [];
  let previews = 0;
  const api = initSettings({
    root: () => win.el,
    view: () => view,
    setSweepOpacity: (v) => calls.push(['sweep', v]),
    setOwnPings: (v) => calls.push(['ownpings', v]),
    setBorderStyle: (v) => calls.push(['border', v]),
    setGlow: (v) => calls.push(['glow', v]),
    setStarfield: (v) => calls.push(['starfield', v]),
    setRegionNames: (v) => calls.push(['regionNames', v]),
    setMotion: (v) => calls.push(['motion', v]),
    setFps: (v) => calls.push(['fps', v]),
    setFrameRate: (v) => calls.push(['frameRate', v]),
    setMusicEnabled: (v) => calls.push(['music-on', v]),
    setEffectsEnabled: (v) => calls.push(['effects-on', v]),
    setSound: (v) => calls.push(['snd', v]),
    setVolume: (v) => calls.push(['vol', v]),
    setMusicVolume: (v) => calls.push(['music', v]),
    previewSound: () => previews++,
    setColors: (y, n, p) => calls.push(['colors', [y, n, p]]),
    resetColors: () => calls.push(['reset', true]),
    ...over,
  });
  return { api, win, calls, previews: () => previews };
}

describe('настройки — разметка', () => {
  it('режимы FPS доступны из «Графики»; выбор отдаётся владельцу без перезагрузки окна', () => {
    const { api, win, calls } = wired({}, viewOf({ frameRate: '90' }));
    api.open();
    win.tab('graphics');
    expect(win.html()).toContain('value="90" selected');
    expect(win.html()).toContain('value="auto"');
    const select = win.node('set-frame-rate')!;
    select.value = '120';
    win.fire('set-frame-rate');
    expect(calls).toContainEqual(['frameRate', '120']);
    select.value = '999';
    win.fire('set-frame-rate');
    expect(calls.filter(([name]) => name === 'frameRate')).toHaveLength(1);
  });
  it('«Управление»: на ПК — клавиши и жесты, на телефоне — только жесты (UX-KEYS-1)', () => {
    const pc = settingsBoxHtml(viewOf(), false, 'controls');
    const phone = settingsBoxHtml(viewOf({ touchOnly: true }), false, 'controls');
    // Отдельная вкладка: на первой таблицы нет, настроек на «Управлении» — тоже.
    expect(settingsBoxHtml(viewOf())).not.toContain('class="set-keys"');
    expect(pc).not.toContain('id="set-sweep"');
    expect(pc).toContain('data-settab="controls" aria-controls="set-panel" aria-selected="true"');
    expect(pc).toContain('class="set-keys"');
    expect(pc).toContain(t('controls.box.keys'));
    expect(phone).not.toContain(t('controls.box.keys'));
    expect(phone).toContain(t('controls.long-press.keys'));
  });

  it('нижняя панель (UIX-3.3): редактор есть только у телефонной раскладки, сверху «Управления»', () => {
    expect(settingsBoxHtml(viewOf({ touchOnly: true }), false, 'controls')).not.toContain('set-bar');
    const html = settingsBoxHtml(
      viewOf({ touchOnly: true, phoneBar: DEFAULT_PHONE_BAR }),
      false,
      'controls',
    );
    expect(html.indexOf('class="set-bar"')).toBeLessThan(html.indexOf('class="set-keys"'));
    expect(html).toContain(`>${t('settings.controls.gestures')}</div>`);
    // Карта и «Ещё» — края: нажать можно только три места, у каждого свой номер.
    expect(html.match(/data-barslot="/g)).toHaveLength(3);
    expect(html).toMatch(/data-barslot="2"[^>]*>.*?<b class="set-bar-at">3<\/b><\/button>/);
    expect(html).toContain(t('settings.bar.hint'));
    expect(html.match(/data-baritem="/g)).toHaveLength(PHONE_PINNABLE.length);
    expect(html).not.toContain('data-baritem="exit"');
  });

  it('нажатое место и окно на нём подсвечены, окна с других мест несут номер места', () => {
    const html = settingsBoxHtml(
      viewOf({ touchOnly: true, phoneBar: ['mail', 'science', 'events'] }),
      false,
      'controls',
      1,
    );
    expect(html).toContain('data-barslot="1" aria-pressed="true"');
    expect(html).toContain('class="set-bar-pick on" data-baritem="science" aria-pressed="true"');
    expect(html).toMatch(/data-baritem="mail"[^>]*>.*?<b class="set-bar-at">1<\/b>/);
    expect(html).toMatch(/data-baritem="events"[^>]*>.*?<b class="set-bar-at">3<\/b>/);
    expect(html).toContain(t('settings.bar.slot', { n: 1, name: t('rail.msgs.title') }));
  });

  it('«Вернуть как было» неактивна, пока раскладка по умолчанию', () => {
    const at = (bar: readonly ('production' | 'science' | 'events' | 'mail')[]) =>
      settingsBoxHtml(viewOf({ touchOnly: true, phoneBar: bar }), false, 'controls');
    expect(at(DEFAULT_PHONE_BAR as never)).toContain('id="set-bar-reset" disabled');
    expect(at(['mail', 'science', 'events'])).not.toContain('id="set-bar-reset" disabled');
  });

  // UX-SET-1 (заказ владельца 2026-09-23): звук, графика, карта и управление — вкладками,
  // и первой открывается «Звук».
  it('shows account actions only in the signed-in account tab', () => {
    expect(settingsBoxHtml(viewOf())).not.toContain('set-tab-account');
    const view = { ...viewOf(), account: true };
    expect(settingsBoxHtml(view)).toContain('set-tab-account');
    expect(settingsBoxHtml(view)).not.toContain('set-change-password');
    const account = settingsBoxHtml(view, false, 'account');
    expect(account).toContain('id="set-change-password"');
    expect(account).toContain('id="set-delete-account" hidden');
    expect(account).not.toContain('id="set-web-ads"');
    const officialAccount = { ...view, webAds: true };
    expect(settingsBoxHtml(officialAccount, false, 'account')).toContain('id="set-web-ads"');
    expect(settingsBoxHtml(officialAccount, false, 'sound')).not.toContain('id="set-web-ads"');
  });

  it('вкладки: Звук · Графика · Карта · Управление, первой — «Звук»', () => {
    expect(SETTINGS_TABS.map((x) => x.id)).toEqual(['sound', 'graphics', 'map', 'controls']);
    const html = settingsBoxHtml(viewOf());
    expect(html).toContain('data-settab="sound" aria-controls="set-panel" aria-selected="true"');
    for (const { key } of SETTINGS_TABS) expect(html).toContain(`>${t(key)}</button>`);
  });

  const HOME: Record<string, readonly string[]> = {
    sound: ['set-snd', 'set-snd-vol', 'set-music-vol'],
    graphics: ['set-ui-scale', 'set-window-opacity', 'set-map-sharp', 'set-glow', 'set-starfield', 'set-motion', 'set-frame-rate', 'set-fps'],
    map: ['set-sweep', 'set-ownpings', 'set-region-names', 'set-colyou', 'set-colneutral', 'set-colreset'],
    controls: [],
  };

  it('каждая настройка живёт ровно в одной вкладке, «Готово» — во всех', () => {
    const view = viewOf({ renderCompatibilitySupported: true, windowOpacity: 0.9, uiScale: 1, mapSharp: true });
    const all = Object.values(HOME).flat();
    for (const { id: tab } of SETTINGS_TABS) {
      const html = settingsBoxHtml(view, false, tab);
      expect(html).toContain('id="set-close"');
      for (const id of all) expect(html.includes(`id="${id}"`)).toBe(HOME[tab]!.includes(id));
    }
    // Совместимость отрисовки — графика, палитры — карта.
    expect(settingsBoxHtml(view, false, 'graphics')).toContain('id="set-render-compat"');
    expect(settingsBoxHtml(view, false, 'map')).toContain('data-pal="classic"');
    expect(settingsBoxHtml(view, false, 'sound')).not.toContain('data-pal=');
  });

  it('панель подписана выбранной вкладкой, в Tab-обходе — только она', () => {
    const html = settingsBoxHtml(viewOf(), false, 'map');
    expect(html).toContain('role="tabpanel" aria-labelledby="set-tab-map"');
    expect(html).toContain('id="set-tab-map" data-settab="map" aria-controls="set-panel" aria-selected="true" tabindex="0"');
    expect(html).toContain('id="set-tab-sound" data-settab="sound" aria-controls="set-panel" aria-selected="false" tabindex="-1"');
  });

  it('состояние тумблера отражено и в галочке, и в подписи', () => {
    const on = settingsBoxHtml(viewOf({ glow: true }), false, 'graphics');
    const off = settingsBoxHtml(viewOf({ glow: false }), false, 'graphics');
    expect(on).toMatch(/id="set-glow" type="checkbox" checked/);
    expect(off).not.toMatch(/id="set-glow" type="checkbox" checked/);
    expect(on).not.toBe(off);
  });

  it('проценты показываются целыми — и в значении ползунка, и в подписи', () => {
    const html = settingsBoxHtml(viewOf({ sweepOpacity: 0.37 }), false, 'map');
    expect(html).toContain('value="37"');
    expect(html).toContain('37%');
  });

  // Тумблера компактного режима тут больше нет: плотная подача стала единственной,
  // поэтому окно настроек не должно снова обзавестись строкой-призраком.
  it('строки компактного режима в окне нет вовсе', () => {
    for (const { id } of SETTINGS_TABS) expect(settingsBoxHtml(viewOf(), true, id)).not.toContain('set-compact');
  });

  it('устаревший интерфейс нельзя вернуть через настройки', () => {
    for (const { id } of SETTINGS_TABS) expect(settingsBoxHtml(viewOf(), true, id)).not.toContain('set-holography');
  });

  it('совместимость отрисовки предлагается только при поддержке', () => {
    expect(settingsBoxHtml(viewOf(), false, 'graphics')).not.toContain('id="set-render-compat"');
    expect(
      settingsBoxHtml(viewOf({ renderCompatibilitySupported: false, renderCompatibility: true }), false, 'graphics'),
    ).not.toContain('id="set-render-compat"');
    const html = settingsBoxHtml(viewOf({ renderCompatibilitySupported: true }), false, 'graphics');
    expect(html).toContain('id="set-render-compat" type="checkbox"');
    expect(html).toContain(t('settings.gfx.render-compat'));
    expect(html).toContain(t('settings.gfx.render-compat.hint'));
  });

  it.each([
    [false, false, false],
    [true, true, false],
    [true, false, true],
    [false, true, true],
  ])('запрошено %s, активно %s: ожидание перезапуска %s', (requested, active, pending) => {
    const html = settingsBoxHtml(
      viewOf({
        renderCompatibilitySupported: true,
        renderCompatibility: requested,
        renderCompatibilityActive: active,
      }),
      false,
      'graphics',
    );
    expect(html.includes('id="set-render-compat" type="checkbox" checked')).toBe(requested);
    expect(html.includes(t('settings.gfx.render-compat.pending'))).toBe(pending);
  });

  it('технический отчёт необязателен и свёрнут до нажатия кнопки', () => {
    expect(settingsBoxHtml(viewOf(), false, 'graphics')).not.toContain('id="set-render-report"');
    const html = settingsBoxHtml(viewOf(), true, 'graphics');
    expect(html).toContain('id="set-render-report"');
    expect(html).toContain('aria-expanded="false" aria-controls="set-render-report-panel"');
    expect(html).toContain('id="set-render-report-panel" hidden');
    expect(html).toMatch(/<textarea[^>]*id="set-render-report-text"[^>]*readonly[^>]*><\/textarea>/);
  });

  it('выбранная палитра подсвечена, остальные — нет', () => {
    const html = settingsBoxHtml(viewOf({ palette: 'warm' }), false, 'map');
    expect(html).toContain('class="set-pal on" data-pal="warm"');
    expect(html).toContain('class="set-pal" data-pal="classic"');
  });

  it('цвета сторон приходят в поля выбора цвета', () => {
    const html = settingsBoxHtml(viewOf({ youColor: '#123456', neutralColor: '#abcdef' }), false, 'map');
    expect(html).toContain('value="#123456"');
    expect(html).toContain('value="#abcdef"');
  });

  it('чёткая карта — только там, где экрану есть что понижать, и с её состоянием', () => {
    expect(settingsBoxHtml(viewOf(), false, 'graphics')).not.toContain('id="set-map-sharp"');
    const on = settingsBoxHtml(viewOf({ mapSharp: true }), false, 'graphics');
    const off = settingsBoxHtml(viewOf({ mapSharp: false }), false, 'graphics');
    expect(on).toMatch(/id="set-map-sharp" type="checkbox" checked/);
    expect(off).toContain('id="set-map-sharp" type="checkbox"');
    expect(off).not.toMatch(/id="set-map-sharp" type="checkbox" checked/);
    expect(on).toContain(t('settings.gfx.map-sharp.hint'));
  });

  it('ползунок непрозрачности окон — только там, где есть стеклянные окна', () => {
    expect(settingsBoxHtml(viewOf(), false, 'graphics')).not.toContain('id="set-window-opacity"');
    const html = settingsBoxHtml(viewOf({ windowOpacity: 0.9 }), false, 'graphics');
    expect(html).toContain('id="set-window-opacity" type="range" min="0" max="100" step="5" value="90"');
    expect(html).toContain(t('settings.gfx.window-opacity'));
    expect(html).toContain(t('settings.gfx.window-opacity.hint'));
  });

  it('ползунок размера интерфейса — только на ПК, 80–150 % с шагом 10', () => {
    expect(settingsBoxHtml(viewOf(), false, 'graphics')).not.toContain('id="set-ui-scale"');
    const html = settingsBoxHtml(viewOf({ uiScale: 1.2 }), false, 'graphics');
    expect(html).toContain('id="set-ui-scale" type="range" min="80" max="150" step="10" value="120"');
    expect(html).toContain('id="set-ui-scale-val" class="set-val">120%</span>');
    expect(html).toContain(t('settings.gfx.ui-scale.hint'));
  });

  it('громкость показана в процентах, а не долей', () => {
    expect(settingsBoxHtml(viewOf({ volume: 0.8 }))).toContain('80%');
  });
});

describe('настройки — окно и обработчики', () => {
  it('open() красит окно и показывает его', () => {
    const w = wired();
    expect(w.win.shown()).toBe(false);
    w.api.open();
    expect(w.win.shown()).toBe(true);
    expect(w.win.html()).toContain('setbox');
  });

  it('тумблер пишет настройку и тут же обновляет свою подпись', () => {
    const w = wired();
    w.api.open();
    w.win.tab('graphics');
    const node = w.win.node('set-glow')!;
    node.checked = false;
    w.win.fire('set-glow');
    expect(w.calls).toContainEqual(['glow', false]);
    expect(w.win.node('set-glow-val')?.textContent).toBeTruthy(); // подпись не осталась пустой
  });

  it('каждый тумблер зовёт СВОЙ сеттер', () => {
    const w = wired();
    w.api.open();
    for (const [tab, id] of [['map', 'ownpings'], ['map', 'region-names'], ['graphics', 'glow'], ['graphics', 'starfield'], ['graphics', 'fps']]) {
      w.win.tab(tab!);
      const n = w.win.node(`set-${id}`)!;
      n.checked = true;
      w.win.fire(`set-${id}`);
    }
    expect(w.calls.map(([k]) => k)).toEqual(['ownpings', 'regionNames', 'glow', 'starfield', 'fps']);
  });

  it('тумблер чёткой карты зовёт свой сеттер', () => {
    const sharp: boolean[] = [];
    const w = wired({ setMapSharp: (v) => sharp.push(v) }, viewOf({ mapSharp: false }));
    w.api.open();
    w.win.tab('graphics');
    w.win.node('set-map-sharp')!.checked = true;
    w.win.fire('set-map-sharp');
    expect(sharp).toEqual([true]);
    expect(w.calls).toEqual([]);
    expect(w.win.node('set-map-sharp-val')?.textContent).toBe(t('settings.on'));
  });

  it('движение можно отключить без переключения на старый интерфейс', () => {
    const w = wired();
    w.api.open();
    w.win.tab('graphics');
    expect(w.win.node('set-holography')).toBeUndefined();
    w.win.node('set-motion')!.checked = false;
    w.win.fire('set-motion');
    expect(w.calls).toEqual([['motion', false]]);
  });

  it('совместимость обновляет сохранённое значение и ожидание без сброса остальных полей', () => {
    const view = viewOf({
      renderCompatibilitySupported: true,
      renderCompatibility: false,
      renderCompatibilityActive: false,
    });
    const changes: boolean[] = [];
    const w = wired(
      {
        setRenderCompatibility: (on) => {
          changes.push(on);
          view.renderCompatibility = on;
        },
      },
      view,
    );
    w.api.open();
    w.win.tab('graphics');
    const renders = w.win.renderCount();
    const fps = w.win.node('set-fps')!;
    fps.checked = true;
    const toggle = w.win.node('set-render-compat')!;
    toggle.checked = true;
    w.win.fire('set-render-compat');
    expect(changes).toEqual([true]);
    expect(toggle.checked).toBe(true);
    expect(w.win.node('set-render-compat-val')?.textContent).toBe(t('settings.on'));
    expect(w.win.node('set-render-compat-pending')?.textContent).toBe(
      t('settings.gfx.render-compat.pending'),
    );
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    vi.stubGlobal('window', { confirm });
    try {
      toggle.checked = false;
      w.win.fire('set-render-compat');
      expect(confirm).toHaveBeenCalledWith(t('settings.gfx.render-compat.disable-confirm'));
      expect(toggle.checked).toBe(true);
      expect(changes).toEqual([true]);
      toggle.checked = false;
      w.win.fire('set-render-compat');
    } finally {
      vi.unstubAllGlobals();
    }
    expect(changes).toEqual([true, false]);
    expect(w.win.node('set-render-compat-val')?.textContent).toBe(t('settings.off'));
    expect(w.win.node('set-render-compat-pending')?.textContent).toBe('');
    expect(w.win.renderCount()).toBe(renders);
    expect(w.win.node('set-fps')).toBe(fps);
    expect(fps.checked).toBe(true);
  });

  it('не обещает изменение совместимости, если хозяин не смог сохранить настройку', () => {
    const w = wired(
      { setRenderCompatibility: () => undefined },
      viewOf({ renderCompatibilitySupported: true, renderCompatibility: false }),
    );
    w.api.open();
    w.win.tab('graphics');
    w.win.node('set-render-compat')!.checked = true;
    w.win.fire('set-render-compat');
    expect(w.win.node('set-render-compat')?.checked).toBe(false);
    expect(w.win.node('set-render-compat-val')?.textContent).toBe(t('settings.off'));
    expect(w.win.node('set-render-compat-pending')?.textContent).toBe('');
  });

  it('отчёт читается по запросу и остаётся текстом даже при HTML в содержимом', () => {
    const report = '</textarea><img src=x onerror=alert(1)><script>alert(2)</script>';
    let reads = 0;
    const w = wired({
      renderingReport: () => {
        reads++;
        return report;
      },
    });
    w.api.open();
    w.win.tab('graphics');
    const renders = w.win.renderCount();
    expect(reads).toBe(0);
    expect(w.win.node('set-render-report-panel')?.hidden).toBe(true);
    expect(w.win.node('set-render-report-text')?.value).toBe('');
    w.win.fire('set-render-report', 'click');
    expect(reads).toBe(1);
    expect(w.win.node('set-render-report-panel')?.hidden).toBe(false);
    expect(w.win.node('set-render-report')?.attributes['aria-expanded']).toBe('true');
    expect(w.win.node('set-render-report-text')?.value).toBe(report);
    expect(w.win.html()).not.toContain(report);
    w.win.fire('set-render-report', 'click');
    expect(reads).toBe(1);
    expect(w.win.node('set-render-report-panel')?.hidden).toBe(true);
    expect(w.win.node('set-render-report')?.attributes['aria-expanded']).toBe('false');
    expect(w.win.renderCount()).toBe(renders);
  });

  it('включение звука даёт короткий отклик, выключение — нет', () => {
    const w = wired();
    w.api.open();
    const n = w.win.node('set-snd')!;
    n.checked = true;
    w.win.fire('set-snd');
    expect(w.previews()).toBe(1);
    n.checked = false;
    w.win.fire('set-snd');
    expect(w.previews()).toBe(1); // выключил — играть нечего
  });

  it('ползунок развёртки отдаёт долю, а не проценты', () => {
    const w = wired();
    w.api.open();
    w.win.tab('map');
    const n = w.win.node('set-sweep')!;
    n.value = '40';
    w.win.fire('set-sweep', 'input');
    expect(w.calls).toContainEqual(['sweep', 0.4]);
  });

  it('непрозрачность окон отдаётся долей и тут же подписывается', () => {
    const w = wired(
      { setWindowOpacity: (v) => w.calls.push(['window-opacity', v]) },
      viewOf({ windowOpacity: 0.9 }),
    );
    w.api.open();
    w.win.tab('graphics');
    const n = w.win.node('set-window-opacity')!;
    n.value = '25';
    w.win.fire('set-window-opacity', 'input');
    expect(w.calls).toContainEqual(['window-opacity', 0.25]);
    expect(w.win.node('set-window-opacity-val')?.textContent).toBe('25%');
  });

  it('размер интерфейса подписывается на ходу, а меняется, когда ползунок отпустили', () => {
    const w = wired({ setUiScale: (v) => w.calls.push(['ui-scale', v]) }, viewOf({ uiScale: 1 }));
    w.api.open();
    w.win.tab('graphics');
    const n = w.win.node('set-ui-scale')!;
    n.value = '130';
    w.win.fire('set-ui-scale', 'input');
    expect(w.win.node('set-ui-scale-val')?.textContent).toBe('130%');
    expect(w.calls.some(([k]) => k === 'ui-scale')).toBe(false);
    w.win.fire('set-ui-scale', 'change');
    expect(w.calls).toContainEqual(['ui-scale', 1.3]);
  });

  it('громкость отдаётся долей и звучит предпросмотром', () => {
    const w = wired();
    w.api.open();
    w.win.node('set-music-vol')!.value = '30';
    w.win.fire('set-music-vol', 'input');
    expect(w.calls).toContainEqual(['music', 0.3]);
    expect(w.previews()).toBe(0);
    const n = w.win.node('set-snd-vol')!;
    n.value = '60';
    w.win.fire('set-snd-vol', 'input');
    expect(w.calls).toContainEqual(['vol', 0.6]);
    expect(w.previews()).toBe(1);
  });

  it('выбор палитры сохраняет уже выбранные цвета', () => {
    const w = wired({}, viewOf({ youColor: '#111111', neutralColor: '#222222' }));
    w.api.open();
    w.win.tab('map');
    w.win.firePalette('warm');
    expect(w.calls).toContainEqual(['colors', ['#111111', '#222222', 'warm']]);
  });

  it('сброс цветов — отдельное намерение', () => {
    const w = wired();
    w.api.open();
    w.win.tab('map');
    w.win.node('set-colreset');
    w.win.fire('set-colreset', 'click');
    expect(w.calls).toContainEqual(['reset', true]);
  });

  it('нажатая вкладка открывается, окно снова открывается на «Звуке»', () => {
    const w = wired();
    w.api.open();
    expect(w.win.selected()).toBe('sound');
    w.win.tab('controls');
    expect(w.win.selected()).toBe('controls');
    expect(w.win.html()).toContain('class="set-keys"');
    w.win.fire('set-close', 'click');
    w.api.open();
    expect(w.win.selected()).toBe('sound');
  });

  it('стрелки ходят по вкладкам по кругу, Home/End — к краям, прочие клавиши не трогают', () => {
    const w = wired();
    w.api.open();
    expect(w.win.tabKey('sound', 'ArrowRight')).toBe(true);
    expect(w.win.selected()).toBe('graphics');
    w.win.tabKey('graphics', 'End');
    expect(w.win.selected()).toBe('controls');
    w.win.tabKey('controls', 'ArrowRight');
    expect(w.win.selected()).toBe('sound');
    w.win.tabKey('sound', 'ArrowLeft');
    expect(w.win.selected()).toBe('controls');
    w.win.tabKey('controls', 'Home');
    expect(w.win.selected()).toBe('sound');
    const renders = w.win.renderCount();
    expect(w.win.tabKey('sound', 'Enter')).toBe(false);
    expect(w.win.renderCount()).toBe(renders);
  });

  it('нижняя панель: место, затем окно; окно с панели меняется местами (UIX-3.3)', () => {
    const bars: unknown[] = [];
    const w = wired(
      { setPhoneBar: (bar) => bars.push(bar) },
      viewOf({ touchOnly: true, phoneBar: DEFAULT_PHONE_BAR }),
    );
    w.api.open();
    w.win.tab('controls');
    w.win.barSlot(2);
    expect(w.win.html()).toContain('data-barslot="2" aria-pressed="true"');
    w.win.barItem('diplomacy');
    expect(bars.at(-1)).toEqual(['production', 'science', 'diplomacy']);
    w.win.barSlot(0);
    w.win.barItem('events');
    expect(bars.at(-1)).toEqual(['events', 'science', 'production']);
  });

  it('«Вернуть как было» отдаёт раскладку по умолчанию, место сбрасывается при новом открытии', () => {
    const bars: unknown[] = [];
    const w = wired(
      { setPhoneBar: (bar) => bars.push(bar) },
      viewOf({ touchOnly: true, phoneBar: ['mail', 'codex', 'trader'] }),
    );
    w.api.open();
    w.win.tab('controls');
    w.win.barSlot(1);
    w.win.fire('set-bar-reset', 'click');
    expect(bars.at(-1)).toEqual(DEFAULT_PHONE_BAR);
    w.win.fire('set-close', 'click');
    w.api.open();
    w.win.tab('controls');
    expect(w.win.html()).toContain('data-barslot="0" aria-pressed="true"');
  });

  it('тап по фону закрывает окно', () => {
    const w = wired();
    w.api.open();
    w.win.backdrop();
    expect(w.win.shown()).toBe(false);
  });

  it('кнопка «готово» закрывает окно', () => {
    const w = wired();
    w.api.open();
    w.win.fire('set-close', 'click');
    expect(w.win.shown()).toBe(false);
  });
});

describe('настройки — номер партии (FRIENDS-2)', () => {
  it('в сетевой партии во «Игре» есть номер и «Скопировать номер»', () => {
    const html = settingsBoxHtml(viewOf({ matchId: '48219370' }), false, 'game');
    expect(html).toContain('data-settab="game"');
    expect(html).toContain('№ 48219370');
    expect(html).toContain('id="set-copy-match"');
  });

  it('вне сетевой партии строки нет', () => {
    expect(settingsBoxHtml(viewOf({ rateUnit: 'hour' }), false, 'game')).not.toContain(
      'set-copy-match',
    );
  });
});

describe('настройки — доход в час или в сутки', () => {
  it('вкладка «Игра» есть там, где есть единица дохода, и стоит перед «Уведомлениями»', () => {
    expect(settingsBoxHtml(viewOf())).not.toContain('data-settab="game"');
    const html = settingsBoxHtml(
      viewOf({ rateUnit: 'hour', push: { state: 'off', kinds: [], failed: false } }),
    );
    expect(html).toContain(`>${t('settings.tab.game')}</button>`);
    expect(html.indexOf('data-settab="controls"')).toBeLessThan(html.indexOf('data-settab="game"'));
    expect(html.indexOf('data-settab="game"')).toBeLessThan(html.indexOf('data-settab="push"'));
  });

  it('две кнопки — «в час» и «в сутки», выбранная подсвечена и нажата', () => {
    const html = settingsBoxHtml(viewOf({ rateUnit: 'day' }), false, 'game');
    expect(html).toContain(t('settings.rate'));
    expect(html).toContain('data-rate="hour" aria-pressed="false">в час</button>');
    expect(html).toContain('class="set-pal on" data-rate="day" aria-pressed="true">в сутки</button>');
    // Единица живёт только во «Игре».
    for (const { id } of SETTINGS_TABS)
      expect(settingsBoxHtml(viewOf({ rateUnit: 'day' }), false, id)).not.toContain('data-rate=');
  });

  it('нажатая единица уходит в сеттер, окно перерисовывается и остаётся на «Игре»', () => {
    const view = viewOf({ rateUnit: 'hour' });
    const set: string[] = [];
    const w = wired(
      {
        setRateUnit: (u) => {
          set.push(u);
          view.rateUnit = u;
        },
      },
      view,
    );
    w.api.open();
    w.win.tab('game');
    expect(w.win.selected()).toBe('game');
    const renders = w.win.renderCount();
    w.win.rate('day');
    expect(set).toEqual(['day']);
    expect(w.win.renderCount()).toBe(renders + 1);
    expect(w.win.selected()).toBe('game');
    expect(w.win.html()).toContain('class="set-pal on" data-rate="day"');
  });
});

describe('настройки — уведомления (UIX-4.4)', () => {
  const push = (over: Partial<NonNullable<SettingsView['push']>> = {}) => ({
    state: 'on' as const,
    kinds: ['attacked', 'built'] as const,
    failed: false,
    ...over,
  });

  it('вкладка есть в сетевой игре и отсутствует в сборке без push', () => {
    expect(settingsBoxHtml(viewOf())).not.toContain('data-settab="push"');
    const html = settingsBoxHtml(viewOf({ push: push() }));
    expect(html).toContain(`>${t('settings.tab.push')}</button>`);
    expect(html.indexOf('data-settab="controls"')).toBeLessThan(html.indexOf('data-settab="push"'));
  });

  it('без входа и при запрете в браузере — только что сделать, без выключателей', () => {
    const guest = settingsBoxHtml(viewOf({ push: push({ state: 'guest' }) }), false, 'push');
    expect(guest).toContain(t('settings.push.guest'));
    expect(guest).not.toContain('id="set-push"');
    const blocked = settingsBoxHtml(viewOf({ push: push({ state: 'blocked' }) }), false, 'push');
    expect(blocked).toContain(t('settings.push.blocked'));
    expect(blocked).not.toContain('id="set-push"');
  });

  it('выключено — один общий выключатель; включено — ещё четыре вида с их состоянием', () => {
    const off = settingsBoxHtml(viewOf({ push: push({ state: 'off' }) }), false, 'push');
    expect(off).toContain('id="set-push" type="checkbox" aria-label');
    expect(off).not.toContain('id="set-push-attacked"');
    const on = settingsBoxHtml(viewOf({ push: push() }), false, 'push');
    expect(on).toContain('id="set-push" type="checkbox" checked');
    expect(on).toContain('id="set-push-attacked" type="checkbox" checked');
    expect(on).toContain('id="set-push-battle" type="checkbox" aria-label');
    expect(on).toContain('id="set-push-built" type="checkbox" checked');
    expect(on).toContain('id="set-push-researched" type="checkbox" aria-label');
    expect(settingsBoxHtml(viewOf({ push: push({ failed: true }) }), false, 'push')).toContain(
      t('settings.push.failed'),
    );
  });

  it('выключатель вида зовёт свой сеттер, общий — включение и перерисовку по ответу', async () => {
    const calls: unknown[] = [];
    const w = wired(
      {
        setPush: async (on) => void calls.push(['push', on]),
        setPushKind: async (kind, on) => void calls.push([kind, on]),
      },
      viewOf({ push: push() }),
    );
    w.api.open();
    w.win.tab('push');
    const battle = w.win.node('set-push-battle')!;
    battle.checked = true;
    w.win.fire('set-push-battle');
    expect(calls).toEqual([['battle', true]]);
    const master = w.win.node('set-push')!;
    master.checked = false;
    w.win.fire('set-push');
    await Promise.resolve();
    expect(calls).toContainEqual(['push', false]);
  });
});

it('стиль границ переключается в графике без закрытия и пересборки окна', () => {
  const w = wired({}, viewOf({ borderStyle: 'aurora' }));
  w.api.open();
  w.win.tab('graphics');
  expect(w.win.html()).toMatch(/id="set-border-aurora" aria-pressed="true"/);
  const before = w.win.renderCount();
  for (const style of ['classic', 'aurora', 'honeycomb', 'beacons']) {
    w.win.fire('set-border-' + style, 'click');
    expect(w.calls.at(-1)).toEqual(['border', style]);
    expect(w.win.node('set-border-' + style)?.attributes['aria-pressed']).toBe('true');
  }
  expect(w.win.node('set-border-aurora')?.attributes['aria-pressed']).toBe('false');
  expect(w.win.renderCount()).toBe(before);
  expect(w.win.shown()).toBe(true);
});
