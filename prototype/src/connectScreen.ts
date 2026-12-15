/**
 * Экран подключения `#connect` (REFM-247): его поля, строка статуса, показ и разбор адреса.
 *
 * Входной экран: выбрать фракцию, затем схватка на месте или вход на сервер
 * (`pnpm dev:proto-server` или адрес туннеля, которым поделился друг). Последний адрес
 * помнится, поэтому APK переподключается одним касанием. Страницы входа и переключатель
 * стадий экрана — `signInPages.ts` (REFM-218), список партий — `matchBrowser.ts` (REFM-217),
 * разбор набранного адреса — `decisions/serverAddress.ts`. Здесь — то, что раньше лежало в
 * `main.ts`: сами узлы экрана, его показ, адрес и позывной по умолчанию, вход в обозреватель
 * и такт активности игрока. Узлы видны наружу живой привязкой: их пишут загрузочный блок,
 * вход и хосты окон `main.ts`.
 */
import { startPlayerActivity } from '../../packages/client/src/playerActivity';
import { httpBase } from '../../decisions/matchQuery';
import { resolveAddress, resolveBase } from '../../decisions/serverAddress';
import { t } from '../../localization/runtime';
import { sessionToken } from './accountSession';
import { detach } from './detach';
import { refreshMatches } from './matchBrowser';
import { showStage, suggestCallsign } from './signInPages';
import { initialServerField } from './startupServer';
import { readLocal } from './localStore';

declare const __SECTOR_ZERO_ONLY__: boolean;

export interface ConnectScreenHost {
  /** Обозреватель — вкладка хаба; при входе в матч его оболочка закрывается. */
  showBrowserHub(show: boolean): void;
}

export let connectEl: HTMLElement;
export let srvInput: HTMLInputElement;
export let nickInput: HTMLInputElement;
export let statusEl: HTMLElement;
let activity: ReturnType<typeof startPlayerActivity> | undefined;
let game: ConnectScreenHost;
let connectHome: HTMLElement;

export function initConnectScreen(host: ConnectScreenHost): void {
  game = host;
  connectEl = document.getElementById('connect') as HTMLElement;
  connectHome = connectEl.parentElement!;
  srvInput = document.getElementById('csrv') as HTMLInputElement;
  nickInput = document.getElementById('cnick') as HTMLInputElement;
  statusEl = document.getElementById('cstatus') as HTMLElement;
  // Запомненный сервер, затем вшитый в APK, затем свой адрес страницы (`serverAddress.ts`,
  // правило 8).
  srvInput.value = initialServerField();
  // Remember the side you last commanded, so reopening the link drops you back onto
  // your own seat — the server maps nick→side, so a returning name resumes its own
  // faction (nick-login; full accounts in docs/persistence-accounts-roadmap.md).
  nickInput.value = readLocal('void.nick') ?? '';
}

export function showConnect(show: boolean): void {
  // Переносим живой узел: поля, статус и обработчики остаются теми же. Скрытый экран
  // возвращается к корню, чтобы следующая просьба войти не зависела от видимости хаба.
  const browser = show && connectEl.dataset.stage === 'browse';
  const parent = browser ? document.getElementById('hp-games')! : connectHome;
  if (connectEl.parentElement !== parent) parent.appendChild(connectEl);
  connectEl.style.display = show ? 'flex' : 'none';
  setBackdropInert(show && !browser);
  game.showBrowserHub(browser);
}

/** Карта, HUD матча и хаб, которые экран входа закрывает собой. Перечень явный: окна,
 *  тосты и диалоги, которые открываются ПОВЕРХ входа, должны остаться живыми. */
const BACKDROP = ['map', 'holo-back', 'top', 'holo-nav', 'hero-chip', 'devline', 'missionpanel', 'controlpanel', 'rail', 'side', 'speedbar', 'cmdbar', 'qdock', 'avia-fab', 'swarm-tab', 'pick-back', 'hub'];
const madeInert = new Set<HTMLElement>();

/** Без этого Tab после последней ссылки входа уходил на невидимые кнопки матча под ним,
 *  и диктор читал интерфейс, которого игрок не видит (аудит 2026-12-09, находка 11).
 *  Снимаем только свою пометку: `inert`, поставленный кем-то ещё, не трогаем. */
function setBackdropInert(on: boolean): void {
  if (!on) {
    for (const el of madeInert) el.inert = false;
    madeInert.clear();
    return;
  }
  for (const id of BACKDROP) {
    const el = document.getElementById(id);
    if (!el || el.inert) continue;
    el.inert = true;
    madeInert.add(el);
  }
}

/** Виден ли экран подключения. Нужен там, где решение зависит от того, ПРОЧИТАЕТ ли
 *  игрок написанное в его строку статуса. Пришёл ли он по ссылке — отдельный вопрос и
 *  отдельный признак (`cameFromLink`): оверлей держится до впуска в обоих случаях. */
export function connectShown(): boolean {
  return connectEl.style.display !== 'none';
}

/** Стадия обозревателя партий: без позывного он предложит свой, а список перечитается. */
export function enterBrowse(): void {
  if (!nickInput.value.trim()) nickInput.value = suggestCallsign();
  showStage('browse');
  detach('обозреватель: список партий', refreshMatches());
}

/** Normalize the pasted server box to a ws(s):// ORIGIN + read the nick. Returns
 *  null (and sets the status line) when either is missing/invalid. Shared by the
 *  match browser and `connect()`. */
export function resolveServer(): { base: string; nick: string } | null {
  // Разбор набранного — `serverAddress.ts` (REFM-162): схема правится (скопированный из
  // браузера `https://` → `wss://`, голый хост дополняется схемой страницы, а на
  // HTTPS-странице `ws://` поднимается до `wss://` — иначе браузер молча режет сокет),
  // путь отбрасывается, а пустой ПОЗЫВНОЙ не пускает дальше МОЛЧА: пробу режима
  // аккаунтов зовут из загрузочного блока, до того как игрок что-то напечатал.
  const step = resolveAddress({
    server: srvInput.value,
    nick: nickInput.value,
    pageHttps: location.protocol === 'https:',
  });
  if (step.kind === 'ok') return { base: step.base, nick: step.nick };
  if (step.kind !== 'need-nick') statusEl.textContent = t(step.key);
  return null;
}

/** Такт активности игрока: сервер из поля и сессия этого сервера. В архиве площадки
 *  сервера нет — такт не поднимается. */
export function startActivity(): void {
  if (__SECTOR_ZERO_ONLY__) return;
  activity = startPlayerActivity(() => {
    const step = resolveBase(srvInput.value, location.protocol === 'https:');
    const base = step.kind === 'ok' ? step.base : null;
    const token = base ? sessionToken(base) : null;
    return base && token ? { base: httpBase(base), token } : null;
  });
}

/** Сессия сменилась — такт активности перечитает сервер и токен. */
export function refreshActivity(): void {
  activity?.refresh();
}

/** Record an authenticated entry; analytics must never block the campaign. */
export function recordSectorZeroEntry(): void {
  activity?.enterSectorZero();
}
