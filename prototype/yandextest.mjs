#!/usr/bin/env node
/* global window, document, localStorage, Event -- эти имена живут внутри page.evaluate */
/**
 * YAG-1.1c — робот играет в СОБРАННЫЙ архив площадки (`prototype/dist/yandex/`).
 *
 * Остальные проверки архива смотрят на него снаружи: `buildTarget.test.ts` — раскладку,
 * имена и тег SDK, `productCut.test.ts` — опись сборщика. Запускать его до этого файла
 * не запускал никто: браузерный смоук CI открывает `void-dominion.html`. А архив собран с
 * `__SECTOR_ZERO_ONLY__`, и его код отличается от любой другой сборки — ошибку, которая
 * живёт только в нём, первым увидел бы модератор площадки.
 *
 * Сервер отдаёт файлы архива как есть и ПОДДЕЛЬНЫЙ `/sdk.js` по тому же адресу, что и
 * настоящий: тег-лоадер из разметки срабатывает честно, а игра видит SDK площадки.
 * Что проверяется:
 *
 * 1. запуск без единой ошибки страницы и консоли; сразу Sector Zero, без хаба и входа;
 * 2. забег стартует, площадке сообщается начало геймплея;
 * 3. выход в меню (вторым «назад» площадки, `YAG-6.4`; первое — подсказка) и перезагрузка —
 *    «Продолжить» возвращает тот же забег; выход площадки ставит мир на паузу;
 * 4. ролик за Суверены: досмотренный кладёт порцию в кошелёк;
 * 5. двери по ссылке закрыты: `?join=…` и `?reset=…` открывают тот же Sector Zero;
 * 6. игра не просит ничего, кроме файлов архива и SDK, — ни нашего сервера, ни чужого;
 * 7. пауза забега (`YAG-6.2`, «‖» полосы скорости): кнопка и уход со страницы
 *    замораживают мир, на возврате он ждёт кнопки, а площадка слышит «геймплей встал /
 *    пошёл» — в том числе в меню;
 * 8. облако вошедшего игрока (`YAG-2.2`): пустое получает профиль, а облачный прогресс на
 *    пустом устройстве берётся молча; гость входит кнопкой «Войти», и если прогресс есть
 *    и здесь, и в облаке, профиль выбирает игрок — любой из двух (`YAG-1.4`).
 *    Забег на другом устройстве продолжается ТЕМ ЖЕ миром из облака, а не пересобранным
 *    с карты главы (`AUD-24`): иначе вход со второго устройства стирал поражение.
 * 9. язык (`YAG-1.1d`): новый игрок получает английский даже при русском браузере и SDK;
 *    ранее сохранённый выбор русского загружает только русский файл;
 * 10. темп забега (`matchExits.ts`, правило 6): полоса скорости несёт ‖ ▶ ▶▶ — и на ПК, и
 *    на телефоне (там её ряд раскрывает кнопка скорости, UIX-3.2), — а множителей ×1…×100
 *    в забеге нет.
 * 11. две вкладки (`AUD-29`): открывшая Sector Zero последней становится хозяйкой, прежняя
 *    встаёт под заставкой и больше не пишет, — правки обеих доживают до хранилища;
 * 12. неподписанный битый журнал забега игнорируется без наград и не запирает меню, а
 *    герой `constructor` в профиле (`AUD-30`) не ломает «Новый забег»;
 * 13–14. молчащий SDK (`AUD-33`): `getPlayer` без ответа не держит меню, `init()` без ответа
 *    не держит запуск — игра стартует веб-адаптером.
 * 15. печать профиля (`YAG-4.4`): неподписанная запись сохраняется отдельно и не даёт
 *    валюту; правка Суверенов руками — в хранилище и в облачной копии — после перезагрузки
 *    исчезает. Доверенные локальные и облачные профили робот печатает той же функцией,
 *    что и игра: другое устройство пишет облако уже запечатанным.
 *
 *   node prototype/yandextest.mjs            # или pnpm run smoke:yandex (собирает сам)
 *   node prototype/yandextest.mjs --no-build # проверить уже собранный архив
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

import { launchBrowser, profileSeal, waitForApp, withDiagnostics } from './harnessKit.mjs';

/** «☰ Ещё» есть только на телефоне: на ПК и планшете инструменты — постоянная колонка
 *  иконок слева (заказ владельца 2026-09-25), открывать нечего. */
/** Выход из партии путём игрока: на телефоне — «Выход» в «☰», на ПК и планшете — «‹» в углу
 *  (дубль «Выхода» из колонки инструментов убран, заказ владельца 2026-09-25). «‹» сначала
 *  закрывает открытое окно, поэтому жмём, пока партия не закроется. */
async function exitMatch() {
  const exit = page.locator('#rail-exit');
  if (await exit.isVisible()) return exit.click();
  const back = page.locator('#holo-back');
  // «‹» есть и вне партии — жмём, пока не открылся хаб или меню Sector Zero.
  const out = async () =>
    (await page.locator('#hub').isVisible()) || (await page.locator('#sector-zero').isVisible());
  for (let i = 0; i < 6 && !(await out()); i++) {
    // Из идущей экспедиции «‹» спрашивает, выйти ли (карточка «В меню / Завершить»): игрок
    // выбирает «В меню» — забег сохраняется, как раньше.
    const menu = page.locator('#abandon-menu');
    if (await menu.isVisible()) await menu.click();
    else await back.click();
    await page.waitForTimeout(150);
  }
}

async function toggleTools() {
  const toggle = page.locator('#railtoggle');
  if (await toggle.isVisible()) await toggle.click();
}

const ROOT = fileURLToPath(new URL('./dist/yandex/', import.meta.url));

if (!process.argv.includes('--no-build')) {
  // Всегда свежая сборка: робот, проверивший вчерашний архив, хуже никакого.
  const built = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('./build.mjs', import.meta.url))],
    {
      stdio: 'inherit',
    },
  );
  if (built.status !== 0) process.exit(built.status ?? 1);
}
if (!existsSync(join(ROOT, 'index.html'))) {
  console.error('нет prototype/dist/yandex/index.html — сначала pnpm run build:game');
  process.exit(1);
}

/** Поддельный SDK: ровно то, что зовёт адаптер, и журнал вызовов для проверок. */
const FAKE_SDK = `window.__ya = { log: [], writes: [] };
// Молчащий SDK (AUD-33): \`__initHang\` — \`init()\` без ответа, \`__playerHang\` — \`getPlayer\`.
const never = () => new Promise(() => {});
// «Назад» и выход площадки (YAG-6.4): тест шлёт их сам — \`__yaFire('HISTORY_BACK')\`.
const events = {};
window.__yaFire = (name) => (events[name] || []).forEach((listener) => listener());
// Облако вошедшего игрока (YAG-2.2): стартовое содержимое задаёт тест (\`__cloudInit\`).
const cloud = Object.assign({}, window.__cloudInit || {});
window.YaGames = {
  init: () => window.__initHang ? never() : Promise.resolve({
    getPlayer: async () => window.__playerHang ? never() : ({
      getUniqueID: () => 'u-1',
      isAuthorized: () => !window.__guest,
      setData: async (data, flush) => {
        window.__ya.writes.push({ data, flush });
        Object.assign(cloud, data);
      },
      getData: async () => cloud,
    }),
    environment: { i18n: { lang: window.__yaLang || 'ru' } },
    features: {
      LoadingAPI: { ready: () => window.__ya.log.push('ready') },
      GameplayAPI: {
        start: () => window.__ya.log.push('start'),
        stop: () => window.__ya.log.push('stop'),
      },
    },
    adv: {
      showRewardedVideo({ callbacks }) {
        window.__ya.log.push('rewarded');
        for (const [i, name] of ['onOpen', 'onRewarded', 'onClose'].entries())
          setTimeout(() => callbacks[name] && callbacks[name](), 30 * (i + 1));
      },
    },
    onEvent: (name, listener) => {
      (events[name] = events[name] || []).push(listener);
      return () => {
        events[name] = (events[name] || []).filter((l) => l !== listener);
      };
    },
    // Вход (YAG-1.4): гость (\`__guest\`) после окна становится вошедшим.
    auth: {
      openAuthDialog: async () => {
        window.__ya.log.push('auth');
        window.__guest = false;
      },
    },
  }),
};`;

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};
/** Всё, что игра попросила у сервера, кроме файлов архива и SDK, — находка. */
const stray = [];
/** Какие файлы языков скачаны (`YAG-1.1d`): игроку положен ровно один — свой. */
const localeRequests = [];
const server = createServer((req, res) => {
  const path = decodeURIComponent(req.url.split('?')[0]);
  if (path === '/sdk.js') {
    res.setHeader('content-type', 'text/javascript');
    return res.end(FAKE_SDK);
  }
  if (/^\/assets\/locale-[a-z]+\.json$/.test(path)) localeRequests.push(path);
  const file = normalize(join(ROOT, path === '/' ? 'index.html' : path));
  if (!file.startsWith(ROOT) || !existsSync(file) || !statSync(file).isFile()) {
    stray.push(req.url);
    res.statusCode = 404;
    return res.end();
  }
  res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
  res.end(readFileSync(file));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await launchBrowser();
const context = await browser.newContext({
  locale: 'ru-RU',
  viewport: { width: 1280, height: 800 },
});
const page = await context.newPage();
page.setDefaultTimeout(20000);
const errors = [];
page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
// Чужие адреса — отдельно от 404 своего сервера: в архиве площадки их быть не должно.
page.on('request', (req) => {
  if (!req.url().startsWith(origin) && !req.url().startsWith('data:')) stray.push(req.url());
});

/** Меню Sector Zero открыто, а хаба и карточки входа не видно. */
async function onSectorZeroMenu(label) {
  await waitForApp(page);
  await page.locator('#sz-new').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#hub').isVisible(), false, `${label}: хаб спрятан`);
  assert.equal(await page.locator('#connect').isVisible(), false, `${label}: входа нет`);
}
/** Текст ключа в собранном файле языка — им и должна быть подписана кнопка. */
const builtText = (id, key) =>
  JSON.parse(readFileSync(join(ROOT, `assets/locale-${id}.json`), 'utf8'))[key];
/** Полоса скорости в забеге: пауза и его темп — ‖ ▶ ▶▶, без множителей; ▶▶▶ — только в
 *  дев-забеге, а архив — игроцкая сборка, где её нет вовсе. */
async function runTempoOnly(p, label) {
  await p.locator('#spd-fast').waitFor({ state: 'visible' });
  assert.ok(await p.locator('#spd-play').isVisible(), `${label}: ▶ на месте`);
  assert.equal(
    await p.locator('#speedbar [data-mult]:visible').count(),
    0,
    `${label}: множителей нет`,
  );
  assert.ok(await p.locator('#spd-pause').isVisible(), `${label}: пауза — в полосе скорости`);
  assert.equal(await p.locator('#spd-dev').count(), 0, `${label}: ▶▶▶ в архиве нет`);
  assert.equal(await p.locator('#runpause').count(), 0, `${label}: второй паузы нет`);
}
const wave = () => page.locator('.dl-wave').first();
/** Первый забег главы I открывает её комикс (PR #1342): страница висит 5 секунд, потом
 *  «В бой». Игрок видит то же самое; смоук проходит его, как игрок, и заодно проверяет,
 *  что картинка комикса доехала в архиве. */
async function passChapterComic(p) {
  await p.locator('#comic').waitFor({ state: 'visible' });
  // Картинка из `assets/` архива действительно пришла, а не упала в подписи без арта.
  await p.waitForFunction(() => document.getElementById('comic-img').naturalWidth > 0);
  await p.locator('#comic-next').click({ timeout: 15000 });
  await p.locator('#comic').waitFor({ state: 'hidden' });
}
const log = () => page.evaluate(() => window.__ya.log);
const progress = () =>
  page.evaluate(() => JSON.parse(localStorage.getItem('sector-zero.progress.v1') ?? 'null'));

try {
  await withDiagnostics(page, 'yandextest', async () => {
    // 1. Первый запуск.
    await page.goto(origin + '/');
    await onSectorZeroMenu('запуск');
    assert.ok((await log()).includes('ready'), 'площадке сообщено «игра загружена»');
    // The standalone edition follows the platform on first launch.
    assert.deepEqual(localeRequests, ['/assets/locale-ru.json']);
    assert.equal((await page.locator('#sz-new').textContent())?.trim(), builtText('ru', 'sector-zero.new'));
    // YAG-2.2: облако пустое — профиль вошедшего игрока уходит туда сразу.
    await page.waitForFunction(() => window.__ya.writes.length > 0);

    // 2. Новый забег.
    await page.waitForFunction(() => !document.getElementById('sz-new').disabled);
    await page.locator('#sz-new').click();
    await passChapterComic(page);
    await wave().waitFor({ state: 'visible' });
    await page.locator('#maploading').waitFor({ state: 'hidden' });
    assert.ok((await log()).includes('start'), 'площадке сообщено начало геймплея');
    await runTempoOnly(page, 'ПК');
    await page.locator('#spd-fast').click();
    assert.ok(await page.locator('#spd-fast.on').isVisible(), 'ПК: ▶▶ включает ускорение');
    await page.locator('#spd-play').click();
    // п. 1.10.1: стартовые сообщения забега лежат там же, где открывается меню «Ещё», и
    // раньше закрывали его пункты и ловили нажатия. Открытое меню — поверх них.
    assert.ok((await page.locator('#toasts .toast').count()) > 0, 'ПК: на старте есть сообщения');
    await toggleTools();
    const covered = await page.evaluate(() =>
      [...document.querySelectorAll('#railtools button')]
        .filter((b) => b.getClientRects().length > 0)
        .filter((b) => {
          const r = b.getBoundingClientRect();
          return !b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        })
        .map((b) => b.id),
    );
    assert.deepEqual(covered, [], 'ПК: пункты открытого меню ничем не перекрыты');
    await toggleTools();

    // 2а. Пауза забега (YAG-6.2; «‖» полосы скорости с 2026-09-24): кнопка замораживает
    // отсчёт волны, уход со страницы — тоже, и на возврате мир ждёт кнопки; площадка
    // слышит «геймплей встал / пошёл».
    const countdown = async () => (await wave().textContent()) ?? '';
    const frozenFor = async (ms) => {
      const before = await countdown();
      await page.waitForTimeout(ms);
      return before === (await countdown());
    };
    const lastMark = async () => (await log()).filter((c) => c === 'start' || c === 'stop').at(-1);
    assert.equal(await frozenFor(1200), false, 'мир идёт');
    await page.locator('#spd-pause').click();
    assert.equal(await frozenFor(1200), true, 'пауза кнопкой замораживает мир');
    assert.equal(await lastMark(), 'stop', 'на паузе площадке сообщено «геймплей встал»');
    await page.locator('#spd-pause').click();
    assert.equal(await frozenFor(1200), false, 'кнопка продолжает мир');
    assert.equal(await lastMark(), 'start', 'после паузы — «геймплей пошёл»');
    const setVisibility = (state) =>
      page.evaluate((value) => {
        Object.defineProperty(document, 'visibilityState', { value, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      }, state);
    await setVisibility('hidden');
    await setVisibility('visible');
    assert.equal(await frozenFor(1200), true, 'после ухода со страницы мир ждёт игрока');
    await page.locator('#spd-pause').click();
    assert.equal(await frozenFor(1200), false, 'и продолжает по кнопке');
    // Шапка забега: ни эмблемы с названием и местом, ни очков победы, ни дня (решение
    // владельца 2026-09-24) — в забеге они ничего не значат.
    for (const id of ['tbcrest', 'tbscore', 'daycard'])
      assert.equal(await page.locator('#' + id).isVisible(), false, `шапка забега: #${id}`);
    assert.equal(await page.locator('#tbwallet .tw-sovereigns, #tbwallet [data-wallet="watch"], #devline .dl-donate').count(), 0);

    // 2б. Выход площадки (YAG-6.4) ставит мир на паузу — сохранение идёт тем же путём, что
    // уход со страницы. «Назад» площадки: первое — подсказка, второе — выход в меню.
    await page.evaluate(() => window.__yaFire('EXIT'));
    assert.equal(await frozenFor(1200), true, 'выход площадки ставит мир на паузу');
    await page.evaluate(() => window.__yaFire('HISTORY_BACK'));
    assert.equal(await page.locator('#sz-new').isVisible(), false, 'первое «назад» — подсказка');
    await page.evaluate(() => window.__yaFire('HISTORY_BACK'));

    // 3. Выход в меню (вторым «назад» площадки), перезагрузка, «Продолжить».
    await onSectorZeroMenu('выход из забега');
    // В меню геймплея нет — индикатор площадки не должен остаться зелёным (YAG-6.2).
    await page.waitForFunction(
      () => window.__ya.log.filter((c) => c === 'start' || c === 'stop').at(-1) === 'stop',
    );
    await page.reload();
    await onSectorZeroMenu('перезагрузка');
    await page.waitForFunction(() => !document.getElementById('sz-continue').disabled);
    await page.locator('#sz-continue').click();
    await wave().waitFor({ state: 'visible' });
    await toggleTools();
    await exitMatch();
    await onSectorZeroMenu('второй выход');

    // 4. Ролик за Суверены из магазина.
    await page.waitForFunction(() => !document.getElementById('sz-prep').disabled);
    await page.locator('#sz-prep').click();
    await page.locator('[data-prep="tab"][data-id="shop"]').click();
    const before = (await progress())?.sovereigns ?? 0;
    const shown = async () => (await log()).filter((c) => c === 'rewarded').length;
    const shownBefore = await shown();
    await page.locator('[data-prep="ad-sovereigns"]:not([disabled])').waitFor();
    // Двойной тап в одном такте (AUD-25): пока ролик идёт, второе нажатие не зовёт второй.
    await page.evaluate(() => {
      const button = document.querySelector('[data-prep="ad-sovereigns"]:not([disabled])');
      button.click();
      button.click();
    });
    await page.waitForFunction(
      (n) => (JSON.parse(localStorage.getItem('sector-zero.progress.v1')).sovereigns ?? 0) > n,
      before,
    );
    await page.waitForTimeout(300);
    assert.equal((await shown()) - shownBefore, 1, 'двойной тап — один ролик');

    // 5. Двери по ссылке ведут в тот же Sector Zero.
    for (const tail of ['/?join=abc123', '/?reset=token123']) {
      await page.goto(origin + tail);
      await onSectorZeroMenu(tail);
    }
  });
  // Облако пишет другое устройство, и копия в нём запечатана для игрока (`YAG-4.4`). Робот
  // печатает её той же функцией, что и игра: без печати облако копию не примет (шаг 15).
  const seal = await profileSeal();
  const accountCloud = JSON.stringify(seal.sealCloudProfile({
    v: 1,
    seed: 'account',
    rev: 12,
    progress: seal.sealProgress(
      { v: 1, seed: 'account', research: 50, nextAttempt: 41 },
      seal.cloudSeal('u-1'),
    ),
  }, 'u-1'));
  // 8а. Развилка (YAG-1.4): гость с прогрессом входит, а в облаке — другой профиль.
  // Игрок видит числа обоих и выбирает; выбранный становится единственным.
  for (const pick of ['take-cloud', 'keep-here']) {
    const fork = await browser.newContext({ locale: 'ru-RU' });
    const forkPage = await fork.newPage();
    forkPage.on('pageerror', (error) => errors.push(`pageerror (${pick}): ${error.message}`));
    await forkPage.addInitScript(({ meta, local }) => {
      window.__guest = true;
      window.__cloudInit = { meta };
      if (!localStorage.getItem('sector-zero.progress.v1'))
        localStorage.setItem(
          'sector-zero.progress.v1',
          local,
        );
    }, {
      meta: accountCloud,
      local: seal.sealProgress(
        { v: 1, seed: 'device', research: 9, nextAttempt: 13 },
        seal.LOCAL_SEAL,
      ),
    });
    await forkPage.goto(origin + '/');
    await waitForApp(forkPage);
    // Гость: облака нет, пока он не войдёт, — и вход только по кнопке.
    await forkPage.locator('#sz-signin').waitFor({ state: 'visible' });
    assert.equal(
      await forkPage.evaluate(() => window.__ya.writes.length),
      0,
      `${pick}: гость в облако не пишет`,
    );
    await forkPage.locator('#sz-signin').click();
    await forkPage.locator('#sz-cloud-choice').waitFor({ state: 'visible' });
    assert.equal(
      await forkPage.locator('#sz-new').isVisible(),
      false,
      `${pick}: до выбора не играют`,
    );
    assert.match(
      await forkPage.locator('#sz-cloud-here').textContent(),
      /12/,
      'числа этого профиля',
    );
    assert.match(await forkPage.locator('#sz-cloud-cloud').textContent(), /40/, 'числа облачного');
    await forkPage.locator(`#sz-${pick}`).click();
    await forkPage.locator('#sz-new').waitFor({ state: 'visible' });
    assert.equal(await forkPage.locator('#sz-cloud-choice').isVisible(), false);
    assert.equal(await forkPage.locator('#sz-signin').isVisible(), false, 'вошедшему «Войти» нет');
    const kept = pick === 'keep-here' ? 'device' : 'account';
    assert.equal(
      await forkPage.evaluate(
        () => JSON.parse(localStorage.getItem('sector-zero.progress.v1')).seed,
      ),
      kept,
      `${pick}: на устройстве выбранный профиль`,
    );
    if (pick === 'keep-here') {
      // Облако заменено этим профилем, и номер правки ушёл ВПЕРЁД облачного.
      const meta = await forkPage.waitForFunction(() => {
        const last = window.__ya.writes.at(-1)?.data;
        return last && JSON.parse(Object.values(last)[0]);
      });
      const written = await meta.jsonValue();
      assert.equal(written.seed, 'device', 'в облаке — выбранный профиль');
      assert.ok(written.rev > 12, 'номер правки впереди облачного');
    }
    await fork.close();
  }
  // 8. Облако (YAG-2.2): здесь пусто, в облаке прогресс — он берётся молча и сразу.
  const other = await browser.newContext({ locale: 'ru-RU' });
  const otherPage = await other.newPage();
  otherPage.on('pageerror', (error) => errors.push(`pageerror (cloud): ${error.message}`));
  const cloudProfile = {
    v: 1,
    seed: 'account',
    research: 50,
    warrants: 30,
    sovereigns: 7,
    nextAttempt: 4,
    settledThrough: 3,
  };
  await otherPage.addInitScript(
    (meta) => {
      window.__cloudInit = { meta };
    },
    JSON.stringify(seal.sealCloudProfile({
      v: 1,
      seed: 'account',
      rev: 12,
      progress: seal.sealProgress(cloudProfile, seal.cloudSeal('u-1')),
    }, 'u-1')),
  );
  await otherPage.goto(origin + '/');
  await waitForApp(otherPage);
  await otherPage.waitForFunction(
    () => JSON.parse(localStorage.getItem('sector-zero.progress.v1') ?? '{}').seed === 'account',
  );
  const adopted = await otherPage.evaluate(() =>
    JSON.parse(localStorage.getItem('sector-zero.progress.v1')),
  );
  assert.equal(adopted.sovereigns, 7, 'облачный прогресс взят');
  assert.equal(adopted.nextAttempt, 4, 'и счёт попыток с ним');
  await other.close();

  // 8б. Забег на другом устройстве (AUD-24): облако везёт ТОЧНЫЙ мир, а не только номер
  // волны. Раньше в облако уезжал один дескриптор, второе устройство пересобирало мир с
  // карты главы — и «Продолжить» там было перемоткой поражения: дом цел, наступление Роя
  // стёрто. Признак пересборки — часы мира: новый мир начинается с начала карты.
  const envelope = await page
    .waitForFunction(() => {
      const metas = window.__ya.writes.map((w) => w.data.meta).filter(Boolean);
      const last = metas.at(-1);
      return last && JSON.parse(last).state ? last : null;
    })
    .then((handle) => handle.jsonValue());
  const cloudRun = JSON.parse(JSON.parse(envelope).state);
  assert.ok(
    seal.wholeCloud(JSON.parse(envelope), 'u-1')?.state,
    'весь исходящий конверт запечатан для игрока',
  );
  assert.ok(cloudRun.state.time > 0, 'в облаке — мир забега, который уже шёл');
  const second = await browser.newContext({ locale: 'ru-RU' });
  const secondPage = await second.newPage();
  secondPage.setDefaultTimeout(20000);
  secondPage.on('pageerror', (error) =>
    errors.push(`pageerror (2-е устройство): ${error.message}`),
  );
  await secondPage.addInitScript((meta) => {
    window.__cloudInit = { meta };
  }, envelope);
  await secondPage.goto(origin + '/');
  await waitForApp(secondPage);
  await secondPage.waitForFunction(() => !document.getElementById('sz-continue').disabled);
  await secondPage.locator('#sz-continue').click();
  await secondPage.locator('.dl-wave').first().waitFor({ state: 'visible' });
  const resumed = await secondPage.evaluate(() => JSON.parse(localStorage.getItem('void.run.v1')));
  assert.ok(
    resumed.state.time >= cloudRun.state.time,
    `2-е устройство продолжает тот же мир (${resumed.state.time} ≥ ${cloudRun.state.time}), а не новый`,
  );
  assert.equal(resumed.sectorZeroAttempt, cloudRun.sectorZeroAttempt, 'та же попытка');
  await second.close();

  // Старый облачный конверт с печатью только профиля сохраняет метапрогресс, но не
  // восстанавливает неподтверждённый мир или дескриптор забега.
  const { seal: _envelopeSeal, ...legacyEnvelope } = JSON.parse(envelope);
  const legacyProfile = JSON.parse(legacyEnvelope.progress);
  const oldCloud = await browser.newContext({ locale: 'ru-RU' });
  const oldCloudPage = await oldCloud.newPage();
  oldCloudPage.on('pageerror', (error) => errors.push(`pageerror (старое облако): ${error.message}`));
  await oldCloudPage.addInitScript((meta) => {
    window.__cloudInit = { meta };
  }, JSON.stringify(legacyEnvelope));
  await oldCloudPage.goto(origin + '/');
  await waitForApp(oldCloudPage);
  await oldCloudPage.waitForFunction(() => !document.getElementById('sz-new').disabled);
  const oldAdopted = await oldCloudPage.evaluate(() =>
    JSON.parse(localStorage.getItem('sector-zero.progress.v1')),
  );
  for (const key of ['seed', 'nextAttempt', 'settledThrough', 'research', 'warrants', 'sovereigns'])
    assert.equal(oldAdopted[key], legacyProfile[key], `старое облако: профиль сохранён — ${key}`);
  assert.equal(await oldCloudPage.locator('#sz-continue').isVisible(), false, 'старое облако: неподписанный забег не продолжается');
  assert.deepEqual(
    await oldCloudPage.evaluate(() => ['void.run.v1', 'void.run.portable.v1'].map((key) => localStorage.getItem(key))),
    [null, null],
    'старое облако: мир и дескриптор не приняты',
  );
  await oldCloud.close();

  // 9. Сохранённый выбор игрока сильнее подсказки площадки: русская локаль загружается,
  // хотя браузер русский, а SDK сообщает английский.
  const savedRussian = await browser.newContext({ locale: 'ru-RU' });
  const ruPage = await savedRussian.newPage();
  ruPage.on('pageerror', (error) => errors.push(`pageerror (saved ru): ${error.message}`));
  ruPage.on('console', (m) => m.type() === 'error' && errors.push(`console (saved ru): ${m.text()}`));
  await ruPage.addInitScript(() => {
    localStorage.setItem('vd.locale', 'ru');
    window.__yaLang = 'en';
  });
  localeRequests.length = 0;
  await ruPage.goto(origin + '/');
  await waitForApp(ruPage);
  await ruPage.locator('#sz-new').waitFor({ state: 'visible' });
  assert.deepEqual(localeRequests, ['/assets/locale-ru.json'], 'сохранённый выбор русского языка');
  assert.equal(
    (await ruPage.locator('#sz-new').textContent())?.trim(),
    builtText('ru', 'sector-zero.new'),
    'сохранённый выбор подписывает кнопку по-русски',
  );
  await savedRussian.close();

  // 10. Телефон: в забеге скорость — одна кнопка (UIX-3.2), её ряд несёт тот же темп без
  // множителей. Выхода ⌂ в ряду нет: он в листе «Ещё» нижней панели (UIX-3.1).
  const phone = await browser.newContext({
    locale: 'ru-RU',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const phonePage = await phone.newPage();
  phonePage.on('pageerror', (error) => errors.push(`pageerror (телефон): ${error.message}`));
  await phonePage.goto(origin + '/');
  await waitForApp(phonePage);
  await phonePage.waitForFunction(() => !document.getElementById('sz-new').disabled);
  await phonePage.locator('#sz-new').tap();
  await passChapterComic(phonePage);
  await phonePage.locator('.dl-wave').first().waitFor({ state: 'visible' });
  await phonePage.locator('#phone-speed').tap();
  await runTempoOnly(phonePage, 'телефон');
  assert.equal(await phonePage.locator('#tomenu').isVisible(), false, 'телефон: ⌂ в ряду нет');
  await phonePage.locator('#phone-nav [data-phone-tab="more"]').tap();
  assert.ok(
    await phonePage.locator('#phone-more [data-phone-more="exit"]').isVisible(),
    'телефон: выход — в «Ещё»',
  );
  // п. 1.6.1.8: долгий тап не открывает системное меню — ни на карте, ни на картинке.
  const menuBlocked = await phonePage.evaluate(() =>
    ['map', 'comic-img'].map((id) => {
      const ev = new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      document.getElementById(id).dispatchEvent(ev);
      return ev.defaultPrevented;
    }),
  );
  assert.deepEqual(menuBlocked, [true, true], 'телефон: долгий тап без системного меню');
  await phone.close();

  // 11. Две вкладки (AUD-29). Раньше каждая писала свою копию профиля целиком, и правка
  // одной пропадала после любой записи другой. Теперь пишет хозяйка — открывшая последней.
  const tabs = await browser.newContext({ locale: 'ru-RU' });
  const tabA = await tabs.newPage();
  const tabB = await tabs.newPage();
  for (const [label, p] of [
    ['вкладка A', tabA],
    ['вкладка B', tabB],
  ])
    p.on('pageerror', (error) => errors.push(`pageerror (${label}): ${error.message}`));
  const loadouts = (p) =>
    p.evaluate(() => JSON.parse(localStorage.getItem('sector-zero.progress.v1')).loadouts);
  const ready = (p) => p.waitForFunction(() => !document.getElementById('sz-new').disabled);
  await tabA.goto(origin + '/');
  await waitForApp(tabA);
  await ready(tabA);
  await tabA.locator('#sz-prep').click();
  // Модули показывает открытый отсек (PVR-6.39): сначала плитка системного отсека.
  await tabA.locator('[data-prep="bay"][data-slot="utility"]').first().click();
  await tabA.locator('#sz-workshop .sz-cards [data-prep="fit"][data-id="ion_engine"]').click();
  await tabB.goto(origin + '/');
  await waitForApp(tabB);
  await ready(tabB);
  await tabA.locator('#tab-taken').waitFor({ state: 'visible' });
  assert.equal(
    (await tabA.locator('#tab-taken button').textContent())?.trim(),
    builtText('ru', 'sector-zero.tab-taken.here'),
    'вытесненная вкладка: заставка подписана текстом',
  );
  await tabB.locator('#sz-prep').click();
  // Другой корпус, чем у вкладки A (там ионный двигатель занял слот системы крейсера). По
  // id, а не по месту в ряду: ряды меняются вместе с данными (фрегат переехал в «Корабли»).
  await tabB.locator('[data-prep="hull"][data-id="shuttle_carrier"]').click();
  await tabB.locator('[data-prep="bay"][data-slot="utility"]').first().click();
  await tabB.locator('#sz-workshop .sz-cards [data-prep="fit"][data-id="cargo_bay"]').click();
  // Вытесненная вкладка уходит со страницы — раньше здесь она писала свою копию поверх.
  await tabA.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  const both = Object.values(await loadouts(tabB)).flat();
  assert.ok(both.includes('ion_engine'), 'правка вкладки A дожила: B прочла её при перехвате');
  assert.ok(both.includes('cargo_bay'), 'правка вкладки B не затёрта уходом A');
  // «Играть здесь»: A перезагружается и перехватывает Sector Zero обратно.
  await tabA.locator('#tab-taken button').click();
  await waitForApp(tabA);
  await ready(tabA);
  await tabB.locator('#tab-taken').waitFor({ state: 'visible' });
  assert.equal(await tabA.locator('#tab-taken').count(), 0, 'A снова хозяйка');
  await tabs.close();

  // 12. Неподписанный битый журнал не засчитывается и не запирает меню. Герой
  // `constructor` в профиле (AUD-30) тоже не должен ломать «Новый забег».
  const broken = await browser.newContext({ locale: 'ru-RU' });
  const brokenPage = await broken.newPage();
  brokenPage.on('pageerror', (error) => errors.push(`pageerror (битый журнал): ${error.message}`));
  await brokenPage.addInitScript((profile) => {
    if (localStorage.getItem('robot.planted')) return;
    localStorage.setItem('robot.planted', '1');
    localStorage.setItem(
      'sector-zero.progress.v1',
      profile,
    );
    localStorage.setItem(
      'void.run.v1',
      JSON.stringify({
        v: 1,
        mode: 'pve_waves',
        difficulty: 'normal',
        state: {
          match: { status: 'ended', winner: 'p1' },
          pve: { waveNumber: 2, totalWaves: 10 },
          planets: null,
        },
        sectorZeroAttempt: 2,
        sectorZeroMission: 0,
      }),
    );
  }, seal.sealProgress(
    { v: 1, seed: 'broken-journal', nextAttempt: 3, settledThrough: 1, selectedHero: 'constructor' },
    seal.LOCAL_SEAL,
  ));
  await brokenPage.goto(origin + '/');
  await waitForApp(brokenPage);
  await ready(brokenPage);
  assert.equal(await brokenPage.locator('#sz-continue').isVisible(), false, 'неподписанный журнал не продолжается');
  assert.deepEqual(
    await brokenPage.evaluate(() => {
      const p = JSON.parse(localStorage.getItem('sector-zero.progress.v1'));
      return [p.settledThrough, p.research, p.warrants, p.lastReward, p.chaptersWon];
    }),
    [1, 0, 0, 0, []],
    'неподписанный журнал не даёт победу и награды',
  );
  await brokenPage.locator('#sz-new').click();
  await passChapterComic(brokenPage);
  await brokenPage.locator('.dl-wave').first().waitFor({ state: 'visible' });
  await broken.close();

  // 13. `getPlayer` не отвечает (AUD-33): сверка облака — под общим сроком, меню живое.
  // 14. `init()` не отвечает: запуск по сроку идёт веб-адаптером, а не стоит на загрузке.
  for (const [flag, label] of [
    ['__playerHang', 'getPlayer молчит'],
    ['__initHang', 'init() молчит'],
  ]) {
    const silent = await browser.newContext({ locale: 'ru-RU' });
    const silentPage = await silent.newPage();
    silentPage.on('pageerror', (error) => errors.push(`pageerror (${label}): ${error.message}`));
    await silentPage.addInitScript((name) => {
      window[name] = true;
    }, flag);
    await withDiagnostics(silentPage, `yandextest-${flag}`, async () => {
      await silentPage.goto(origin + '/');
      await waitForApp(silentPage, { timeout: 20000 });
      await silentPage.waitForFunction(() => !document.getElementById('sz-new').disabled, undefined, {
        timeout: 15000,
      });
    });
    await silent.close();
  }

  // 15. Неподписанный профиль не подтверждает валюту: исходник остаётся отдельно,
  // а игра начинает свежий профиль. Правка Суверенов в запечатанном профиле после
  // перезагрузки исчезает: с печатью, без неё и со снятой отметкой миграции.
  const sealed = await browser.newContext({ locale: 'ru-RU' });
  const sealPage = await sealed.newPage();
  sealPage.setDefaultTimeout(20000);
  sealPage.on('pageerror', (error) => errors.push(`pageerror (печать): ${error.message}`));
  const legacy = {
    v: 1,
    seed: 'old',
    research: 50,
    warrants: 30,
    sovereigns: 7,
    nextAttempt: 4,
    settledThrough: 3,
  };
  const legacyRaw = JSON.stringify(legacy);
  await sealPage.addInitScript((raw) => {
    if (localStorage.getItem('robot.planted')) return;
    localStorage.setItem('robot.planted', '1');
    localStorage.setItem('sector-zero.progress.v1', raw);
  }, legacyRaw);
  const stored = () =>
    sealPage.evaluate(() => ({
      main: localStorage.getItem('sector-zero.progress.v1'),
      shadow: localStorage.getItem('sector-zero.progress.shadow.v1'),
      unverified: localStorage.getItem('sector-zero.progress.unverified.v1'),
      mark: JSON.parse(localStorage.getItem('sector-zero.cloud.v1') ?? '{}'),
    }));
  const reopen = async () => {
    await sealPage.reload();
    await waitForApp(sealPage);
    await ready(sealPage);
  };
  await sealPage.goto(origin + '/');
  await waitForApp(sealPage);
  await ready(sealPage);
  await sealPage.locator('#sz-prep').click();
  for (const currency of ['data', 'warrants', 'sovereigns'])
    assert.equal(
      (await sealPage.locator(`#sz-workshop .sz-cur-${currency}`).textContent())?.replace(/\D/g, ''),
      '0',
      `неподписанный профиль: в кошельке нет валюты — ${currency}`,
    );
  // Свежий профиль пишется первым действием игрока: установка уже открытого модуля
  // не меняет баланс, но позволяет проверить его сохранение и отдельный исходник.
  await sealPage.locator('[data-prep="bay"][data-slot="utility"]').first().click();
  await sealPage.locator('#sz-workshop .sz-cards [data-prep="fit"][data-id="ion_engine"]').click();
  await sealPage.locator('[data-prep="back"]').click();
  await sealPage.waitForFunction(() =>
    Boolean(JSON.parse(localStorage.getItem('sector-zero.progress.v1')).seal),
  );
  const first = await stored();
  assert.equal(seal.checkSeal(first.main, seal.LOCAL_SEAL), 'sealed', 'новый профиль запечатан');
  assert.equal(first.shadow, first.main, 'рядом — теневая копия');
  assert.equal(first.mark.sealed, true, 'устройство помнит, что уже запечатывало');
  assert.equal(first.unverified, legacyRaw, 'исходник неподписанного профиля сохранён отдельно');
  const honest = JSON.parse(first.main);
  assert.notEqual(honest.seed, legacy.seed, 'неподписанная родословная не принята');
  assert.deepEqual(
    [honest.research, honest.warrants, honest.sovereigns, honest.nextAttempt, honest.settledThrough],
    [0, 0, 0, 1, 0],
    'неподписанный профиль не даёт валюту и прогресс',
  );
  // Правка руками — с печатью на месте и со снятой печатью: обе после перезагрузки исчезают.
  const { seal: _stripped, ...bare } = honest;
  for (const [label, forged, stripMark] of [
    ['правка', { ...honest, sovereigns: 99999 }],
    ['снятая печать', { ...bare, sovereigns: 99999 }],
    ['снятая печать и отметка', { ...bare, sovereigns: 99999 }, true],
  ]) {
    await sealPage.evaluate(
      ({ raw, stripMark }) => {
        localStorage.setItem('sector-zero.progress.v1', raw);
        if (stripMark) {
          const mark = JSON.parse(localStorage.getItem('sector-zero.cloud.v1') ?? '{}');
          delete mark.sealed;
          localStorage.setItem('sector-zero.cloud.v1', JSON.stringify(mark));
        }
      },
      { raw: JSON.stringify(forged), stripMark },
    );
    await reopen();
    await sealPage.waitForFunction(
      () => JSON.parse(localStorage.getItem('sector-zero.progress.v1')).sovereigns !== 99999,
    );
    const after = await stored();
    assert.equal(
      JSON.parse(after.main).sovereigns,
      honest.sovereigns,
      `${label}: Суверены прежние`,
    );
    assert.equal(after.main, first.main, `${label}: в хранилище — целая копия`);
  }
  await sealed.close();
  // Облачная копия, правленая через консоль SDK: печать для игрока цела, число — нет.
  const forgedCloud = JSON.parse(
    seal.sealProgress({ ...legacy, seed: 'account' }, seal.cloudSeal('u-1')),
  );
  forgedCloud.sovereigns = 99999;
  const cloudForge = await browser.newContext({ locale: 'ru-RU' });
  const forgePage = await cloudForge.newPage();
  forgePage.setDefaultTimeout(20000);
  forgePage.on('pageerror', (error) => errors.push(`pageerror (облако): ${error.message}`));
  await forgePage.addInitScript(
    (meta) => {
      window.__cloudInit = { meta };
    },
    JSON.stringify({ v: 1, seed: 'account', rev: 12, progress: JSON.stringify(forgedCloud) }),
  );
  await forgePage.goto(origin + '/');
  await waitForApp(forgePage);
  await ready(forgePage);
  const rewritten = await forgePage
    .waitForFunction(() => {
      const last = window.__ya.writes
        .map((w) => w.data.meta)
        .filter(Boolean)
        .at(-1);
      return last && JSON.parse(last);
    })
    .then((handle) => handle.jsonValue());
  assert.equal(
    seal.checkSeal(rewritten.progress, seal.cloudSeal('u-1')),
    'sealed',
    'облако: подделку заменила целая копия',
  );
  assert.notEqual(
    JSON.parse(rewritten.progress).sovereigns,
    99999,
    'облако: подделка не вернулась',
  );
  const local = await forgePage.evaluate(() =>
    JSON.parse(localStorage.getItem('sector-zero.progress.v1') ?? '{}'),
  );
  assert.notEqual(local.sovereigns, 99999, 'облако: подделка не взята на устройство');
  assert.notEqual(local.seed, 'account', 'облако: правленая копия не принята вовсе');
  await cloudForge.close();

  // 6. Ни ошибок, ни запросов мимо архива.
  assert.deepEqual(errors, [], 'ошибки страницы и консоли');
  assert.deepEqual(stray, [], 'запросы мимо файлов архива и SDK');
  console.log(
    '\n✓ архив площадки: запуск, забег, пауза, «Продолжить», ролик, закрытые двери, облако, тот же забег на другом устройстве, вход и выбор профиля, один язык, темп забега, меню поверх сообщений, долгий тап без системного меню, две вкладки, битый журнал, молчащий SDK, печать профиля — без ошибок\n',
  );
} finally {
  await browser.close();
  server.close();
}
