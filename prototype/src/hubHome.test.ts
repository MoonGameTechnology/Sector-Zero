/**
 * Главный экран хаба (UIX-10.1) — статический сторож разметки и проводки. Хаб рисуют
 * `build.mjs` и `main.ts`, а смоуки ходят по нему кнопками, не глядя ни на порядок, ни на
 * подписи. Держит то, что UIX-10.1 обещал игроку: одна дверь над режимами, режимы списком
 * со строкой отличия, пять вкладок, рейтинг и друзья в «Ещё». Какая дверь видна — решение
 * `decisions/hubDoor.ts` со своим тестом.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { en } from '../../localization/en';
import { ru } from '../../localization/ru';

const MAIN = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
// Хаб и его вкладки — у владельца, `hubScreen.ts` (REFM-220).
const HUB = readFileSync(new URL('./hubScreen.ts', import.meta.url), 'utf8');
// Дверь «Продолжить» рисует владелец слота схватки (REFM-213), подпись карты — `main.ts`.
const SOLO = readFileSync(new URL('./soloCheckpoint.ts', import.meta.url), 'utf8');
// «Мои партии» рисует владелец обозревателя (REFM-217), вкладку хаба ему даёт `main.ts`.
const BROWSER = readFileSync(new URL('./matchBrowser.ts', import.meta.url), 'utf8');
const BUILD = readFileSync(new URL('../build.mjs', import.meta.url), 'utf8');
const between = (from: string, to: string): string => {
  const start = BUILD.indexOf(from);
  return BUILD.slice(start, BUILD.indexOf(to, start));
};
const HOME = between('<div class="hub-panel" id="hp-home">', '<div class="hub-panel" id="hp-arsenal"');
const MORE = between('<div class="hub-panel" id="hp-more"', '<div class="hub-note"');
const NAV = between('<nav class="hub-nav">', '</nav>');

it('keeps the season on Home and account deletion under Settings', () => {
  expect(MORE).not.toMatch(/id="hub-(supply|delete-account)"/);
  expect(HOME).toContain('id="hub-season"');
});

describe('главный экран хаба (UIX-10.1)', () => {
  it('дверь стоит над режимами: «Продолжить», за ней обучение, потом список', () => {
    const cont = HOME.indexOf('<button id="hub-solo-continue" class="hub-door"');
    const tutor = HOME.indexOf('<button id="ob-start" class="hub-door"');
    const season = HOME.indexOf('id="hub-season"');
    expect(cont).toBeGreaterThan(-1);
    expect(tutor).toBeGreaterThan(cont);
    expect(season).toBeGreaterThan(tutor);
    expect(HOME).not.toMatch(/hub-play|data-i18n="hub.modes"/);
  });

  it('режимы списком: название и строка, чем режим отличается', () => {
    const modes = [
      ...HOME.matchAll(
        /<button id="([\w-]+)" class="hub-mode" type="button"><b data-i18n="([\w.-]+)"><\/b><span data-i18n="([\w.-]+)"><\/span><\/button>/g,
      ),
    ];
    expect(modes.map((m) => m[1])).toEqual(['hub-solo', 'hub-sector-zero']);
    expect(HOME).toContain('id="hub-proving-ground" hidden style="display:none"');
    for (const [, , name, desc] of modes) {
      for (const loc of [ru, en]) {
        expect(loc[desc!], desc).toBeTruthy();
        expect(loc[desc!]).not.toBe(loc[name!]);
      }
    }
  });

  it('пять вкладок: Домой, Игры, Арсенал, Корпорация, Ещё', () => {
    expect([...NAV.matchAll(/data-hub="(\w+)"/g)].map((m) => m[1])).toEqual([
      'home',
      'games',
      'arsenal',
      'corp',
      'more',
    ]);
  });

  it('рейтинг и друзья — плитки «Ещё»; пока открыты они, подсвечена «Ещё»', () => {
    expect(MORE).toContain('id="hub-rank"');
    expect(MORE).toContain('id="hub-friends"');
    expect(HUB).toContain(
      "document.getElementById('hub-rank')?.addEventListener('click', () => hubTab('rank'));",
    );
    expect(HUB).toContain(
      "document.getElementById('hub-friends')?.addEventListener('click', () => hubTab('friends'));",
    );
    expect(MORE).not.toContain('id="hub-meta"');
    expect(BUILD).not.toContain('id="hp-meta"');
    expect(HUB).toContain("new Set(['auction', 'rank', 'friends', 'supply', 'shop', 'community'])");
    expect(HUB).toContain("const navTab = HUB_UNDER_MORE.has(tab) ? 'more' : tab;");
  });

  it('«Продолжить» называет партию: режим, карта и день', () => {
    expect(SOLO).toContain(
      "t('solo.save.continue.sub', { map: game.mapLabel(door.mapId), day: gameDay(door.time) })",
    );
    // Хук подписи — та же `mapLabel`, что у списков партий.
    expect(MAIN).toMatch(/initSoloCheckpoint\(\{[\s\S]*?\n {2}mapLabel,\n[\s\S]*?\n\}\);/);
    expect(ru['solo.save.continue.sub']).toBe('Одиночная игра · {map} · день {day}');
    expect(en['solo.save.continue.sub']).toBe('Solo game · {map} · day {day}');
    // «Нексус» — именем, а не id карты, как и Фронтир.
    expect(MAIN).toContain("mapId === 'nexus' ? t('map.nexus')");
  });

  it('пустые «Мои партии» — строка и «Начать партию» в обозреватель', () => {
    expect(BROWSER).toContain('<button type="button" class="hm-go">${t(\'hub.mine.start\')}</button>');
    expect(BROWSER).toContain(
      "el.querySelector('.hm-go')?.addEventListener('click', () => game.hubTab('games'));",
    );
    expect(MAIN).toMatch(/initMatchBrowser\(\{[\s\S]*?\n {2}hubTab,\n[\s\S]*?\n\}\);/);
  });

  it('шапка с профилем и валютами — только на «Домой» (заказ владельца 2026-11-05)', () => {
    // Вкладку хаб пишет в data-panel при каждом переходе; разметка начинает с «Домой»,
    // поэтому шапка не мигает до первого перехода. Поведение в браузере держит
    // `hubnavigationtest.mjs`.
    const css = readFileSync(new URL('../styles/06-hub.css', import.meta.url), 'utf8');
    expect(BUILD).toContain('<div id="hub" data-panel="home">');
    expect(HUB).toContain('hubEl.dataset.panel = tab;');
    expect(css).toContain('#hub:not([data-panel=home]) .hub-id{display:none;}');
  });

  it('новости открываются кнопкой в шапке, главный экран остаётся для игр', () => {
    expect(HOME).not.toContain('id="news-teaser"');
    expect(HOME).not.toContain('id="news-col"');
    expect(HOME).toContain('id="hub-mine"');
    expect(HUB).toContain("button: () => $('hub-news')");
    expect(HUB).toContain("if (tab === 'home' && news) detach('хаб: лента новостей', news.refresh());");
  });
});
