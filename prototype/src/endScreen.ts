/**
 * Экран итогов матча — исход, цифры и «что дальше» (REFM-20).
 *
 * Числа берутся из АВТОРИТЕТНОГО `state.match`, поэтому одна и та же панель обслуживает
 * и соло, и сетевой матч: клиент ничего не досчитывает за сервер.
 *
 * Две тонкости, ради которых панель не так проста, как выглядит:
 *  — её НЕ показывают поверх хаба. Игрок вышел в меню, мир (в сети) продолжает идти, матч
 *    может закончиться — и «Победа!» над меню была бы ложным срабатыванием (BF-29). Панель
 *    возвращается, когда игрок возвращается в матч.
 *  — «Ещё раз» честно разное по режимам: соло перезапускает схватку, а сетевой матч
 *    пересобрать за тем же столом клиент не может (нужна серверная опора), поэтому там
 *    открывается браузер матчей.
 *
 * Форма REFM: разметка и подсчёт места чистые (`endScreenHtml`, `placementOf`), уход из
 * матча — дело хоста (сеть, туры, хаб), модуль только сообщает, что выбрал игрок.
 */
import { sortieSummary } from './sortieView';
import { defeatReportHtml, fieldReport } from './fieldReport';
import type { LogEntry } from './eventLogView';
import { currencyHtml, currencyIcon } from './currencyIcons';
import { createMatchRewardsPanel, type MatchRewardsReader } from './metaMatchRewards';
import { createMatchLikesPanel, httpMatchLikes, type MatchLikesClient } from './matchLikesPanel';
import { missionLabelN } from '../../decisions/missionView';
import { chapterChain, linkedAlly, type ChapterStepId } from '../../decisions/chapterChain';
import type { GameState } from '../../packages/shared-core/src/index';
import { t, tData } from '../../localization/runtime';
import { data } from './gameData';
import { esc, nfmt } from './format';
import { RUN_WIN_BONUS, type RunSummary } from '../../decisions/sectorZeroProgress';
import { adRefusalKey, type AdOutcome, type AdPlacement } from '../../decisions/adPlacements';
import { PLAYER_BUILD } from './playerBuild';
import { endIcon, type EndIcon } from './endScreenIcons';
import { rankSeats, standingRows } from '../../decisions/matchStandings';

/** Что игрок выбрал на панели: сыграть ещё или уйти в меню. */
/** `replay` — новая попытка той же главы Sector Zero, мимо меню (итоги забега). */
export type EndAction = 'again' | 'menu' | 'replay';

/** Итог матча глазами клиента — его ставит `checkEnd`. */
export interface MatchEnd {
  won: boolean;
  draw: boolean;
  /** Человеческая причина конца («набран порог очков», «соперники уничтожены»). */
  why: string;
  xp: number;
  levelUp: number | null;
  /** Persistent expedition data, separate from commander XP. */
  runReward?: number;
  /** Разбивка засчитанного забега Sector Zero (PVR-5.4). Нет — показывается одна сумма. */
  runSummary?: RunSummary;
  /** Только текущая партия. Снимок видимого игроку журнала не входит в профиль. */
  runEvents?: readonly LogEntry[];
  /** Итог учебного полигона (§14): без опыта, счёта и места; «ещё раз» — повтор полигона. */
  training?: boolean;
  /** Стартовый пакет полигона, выданный ЭТОЙ победой (§14.7). Нет — не победа или пакет
   *  уже получен раньше. */
  trainingReward?: { research: number; warrants: number };
  /** Игрок закрыл панель, чтобы посмотреть на замерший стол. */
  dismissed?: boolean;
}

/** Место среди всех, у кого есть счёт: 1-е из N, плюс собственный итог. Пустая таблица —
 *  место 0 из 0, а не «первый из ниоткуда». */
export function placementOf(
  scores: Record<string, { total?: number } | undefined>,
  me: string,
): { place: number; of: number; total: number } {
  const ranked = rankSeats(scores);
  return {
    place: ranked.indexOf(me) + 1,
    of: ranked.length,
    total: Math.round(scores[me]?.total ?? 0),
  };
}

/** Заголовок исхода. Победа коалицией названа отдельно — это другой сюжет, чем победа
 *  в одиночку, и игрок должен видеть, что титул общий. */
export function outcomeTitle(end: MatchEnd, winners: readonly string[] | undefined): string {
  if (end.won) return winners && winners.length > 1 ? t('end.win.coalition') : t('end.win');
  return end.draw ? t('end.draw') : t('end.loss');
}

/** Отметки (лайки) в таблице партии: строка подсказки, ячейка каждой строки, отказ. */
export interface EndLikes {
  hint: string;
  cell(seat: string, name: string): string;
  note: string;
}

/** Панель целиком (макет владельца 2026-12-02): шапка с исходом и сводкой, слева «ваша
 *  империя» и награды, справа таблица партии с отметками. Чистая: всё приходит аргументами. */
export function endScreenHtml(
  state: GameState,
  me: string,
  end: MatchEnd,
  view: {
    net: boolean;
    /** Провинции, если счёт их не несёт (старый матч без снимка). */
    worldsFallback: number;
    fmtStamp: (at: number, opts?: { day?: boolean; time?: boolean }) => string;
    /** ×2 к награде забега за ролик: сколько придёт сверху (`EndScreenDouble.offer`). */
    double?: { research: number; warrants: number } | null;
    /** Итог нажатия ×2 — удвоено или почему нет. */
    note?: string;
    /** Already committed main-game grants; never a claim action. */
    rewardsHtml?: string;
    /** Цвет стороны в таблице (как на карте); нет — линия панели. */
    color?: (seat: string) => string;
    commanderName?: (seat: string) => string | undefined;
    /** Отметки после сетевого матча (`matchLikesPanel.ts`); нет — колонки нет. */
    likes?: EndLikes;
  },
): string {
  const sc = state.match?.scores ?? {};
  const mine = sc[me];
  const { place, of, total } = placementOf(sc, me);
  const provinces = mine?.controlledPlanets ?? view.worldsFallback;
  const elapsed = Math.max(0, (state.match?.endedAt ?? state.time) - (state.startedAt ?? 0));
  const dur = esc(view.fmtStamp(elapsed, { day: true, time: false }));
  const cls = end.won ? 'win' : end.draw ? 'draw' : 'lose';
  // Боевой счёт PvE-матча (PVR-6.20): сколько своих погибло и сколько чужих уничтожено.
  // Считает ядро (`state.pve.tally`), панель только показывает; нет записи — нули.
  const tally = state.pve ? (state.pve.tally?.[me] ?? { lost: 0, destroyed: 0 }) : null;
  // Счёт, место и таблица — не про забег Sector Zero (решение владельца 2026-09-24): победа
  // в нём — выстоять волны, а место среди ИИ-соседей ничего не значит. И не про полигон.
  const scored = end.runReward === undefined && !end.training;
  const stat = (icon: EndIcon, label: string, value: number): string =>
    `<li class="es-stat">${endIcon(icon)}<span class="es-k">${label}</span><b class="es-v">${value}</b></li>`;
  const sum = (label: string, value: string, icon?: EndIcon): string =>
    `<div class="es-sum-i"><dt class="es-kick">${icon ? endIcon(icon) : ''}${label}</dt><dd>${value}</dd></div>`;
  // ×2 (`run.double`) — сразу под наградой, которую удваивает, и только под разбивкой
  // ЭТОГО забега: без неё удвоилась бы награда прошлого. Кнопка называет и ролик, и сколько
  // придёт (п. 4.5.1).
  const double =
    end.runSummary && view.double
      ? `<button class="es-btn ad" data-es="double">${currencyHtml(t('sector-zero.prep.double', { n: view.double.research, m: view.double.warrants }))}</button>`
      : '';
  const note = view.note ? `<p class="es-note" role="status">${currencyHtml(view.note)}</p>` : '';
  // Формулировка «ещё раз» честна по режиму: соло перезапускает схватку, сеть — открывает
  // браузер матчей (пересадить тот же стол клиент не может). В боевой сборке одиночной
  // схватки нет (заказ 2026-11-25) — «ещё» после обучения тоже браузер матчей.
  const againLabel = end.training
    ? t('training.end.again')
    : end.runReward !== undefined ? t('sector-zero.end.prepare') : view.net || PLAYER_BUILD ? t('end.new-match') : t('end.play-again');
  const standings = scored ? standingsHtml(state, me, view) : '';
  return (
    `<div class="es-box${standings ? ' wide' : ''}">` +
    `<header class="es-top">` +
    `<span class="es-emblem ${cls}">${endIcon(cls)}</span>` +
    `<div class="es-title"><span class="es-kick">${t('end.kicker')}</span>` +
    `<div class="es-head ${cls}">${outcomeTitle(end, state.match?.winners)}</div>` +
    `<div class="es-why">${esc(end.why)}</div></div>` +
    `<dl class="es-sum">` +
    (scored
      ? sum(t('end.rank'), `${place}<small> / ${of}</small>`) + sum(t('end.points'), nfmt(total))
      : '') +
    sum(t('end.time'), dur, 'clock') +
    `</dl></header>` +
    `<div class="es-body"><div class="es-side">` +
    `<section class="es-sec"><h3 class="es-kick">${t('end.empire')}</h3>` +
    `<ul class="es-stats">` +
    stat('province', t('end.provinces'), provinces) +
    stat('fleet', t('end.fleets'), mine?.fleets ?? 0) +
    stat('troops', t('end.units'), mine?.units ?? 0) +
    (tally ? stat('lost', t('end.lost'), tally.lost) + stat('destroyed', t('end.destroyed'), tally.destroyed) : '') +
    `</ul></section>` +
    (!view.net && end.runSummary && !end.won && !end.draw
      ? defeatReportHtml(state, end.runEvents)
      : '') +
    operationResultHtml(state, me) +
    rewardLine(end,state) +
    (view.rewardsHtml ?? '') +
    double +
    note +
    `</div>${standings}</div>` +
    `<div class="es-acts">` +
    // Повтор главы — только у засчитанного забега Sector Zero: у dev-забега разбивки нет.
    (end.runSummary ? `<button class="es-btn wide btn-main btn-cut" data-es="replay">${t('sector-zero.end.replay')}</button>` : '') +
    `<button class="es-btn btn-second btn-cut" data-es="menu">${t('end.to-menu')}</button>` +
    // Главная кнопка одна: при повторе главы «подготовка» становится второстепенной.
    `<button class="es-btn ${end.runSummary ? 'btn-second' : 'btn-main'} btn-cut" data-es="again">${againLabel}</button>` +
    `<button class="es-btn wide btn-quiet" data-es="board">${t('end.board')}</button>` +
    `</div></div>`
  );
}

/** Награда под сводкой: разбивка забега, итог полигона, данные экспедиций или опыт. */
function rewardLine(end: MatchEnd,state:GameState): string {
  if (end.runSummary) return runSummaryHtml(end.runSummary,state);
  if (end.training)
    return `<div class="es-xp">${
      end.trainingReward
        ? currencyHtml(t('training.end.reward', { n: end.trainingReward.research, m: end.trainingReward.warrants }))
        : t(end.won ? 'training.end.reward-taken' : 'training.end.none')
    }</div>`;
  if (end.runReward !== undefined)
    return `<div class="es-xp">${t('sector-zero.end.reward', { n: end.runReward })}</div>`;
  if (end.xp <= 0) return '';
  return (
    `<div class="es-xp es-stat es-reward-tile">${endIcon('xp')}<span class="es-k">${t('end.xp.label')}</span><b class="es-v">+${end.xp}</b>` +
    (end.levelUp !== null ? `<span class="lvl">${t('end.level-up', { lvl: end.levelUp })}</span>` : '') +
    `</div>`
  );
}

/** Таблица партии: места по очкам, своя строка отмечена, в колонке отметок — что решил
 *  сервер. Одна сторона — таблицы нет: сравнивать не с кем. */
function standingsHtml(
  state: GameState,
  me: string,
  view: Pick<EndScreenHost, 'color' | 'commanderName'> & { likes?: EndLikes },
): string {
  const { rows, of, trimmed } = standingRows(state.match?.scores ?? {}, me);
  if (of < 2) return '';
  const likes = view.likes;
  const body = rows
    .map((r) => {
      const p = state.players[r.seat];
      const name = view.commanderName?.(r.seat) ?? p?.name ?? r.seat;
      const faction = p?.faction ? tData(data.factions[p.faction]?.name ?? p.faction) : '';
      const sub = r.me ? (faction ? `${t('end.you')} · ${faction}` : t('end.you')) : faction;
      const color = view.color ? ` style="--side:${esc(view.color(r.seat))}"` : '';
      return (
        `<li class="es-tr${r.me ? ' me' : ''}"><span class="es-place">${r.place}</span>` +
        `<span class="es-who"><i class="es-stripe"${color}></i><span class="es-nm"><b>${esc(name)}</b>` +
        `<small class="es-fac">${esc(sub)}</small><small class="es-pts-m">${t('end.points.n', { n: r.total })} · ${t('end.provinces')}: ${r.provinces}</small></span></span>` +
        `<span class="es-pts">${nfmt(r.total)}</span><span class="es-prov">${r.provinces}</span>` +
        (likes ? `<span class="es-lk">${likes.cell(r.seat, name)}</span>` : '') +
        `</li>`
      );
    })
    .join('');
  return (
    `<section class="es-main${likes ? '' : ' nolikes'}"><div class="es-main-head"><h3 class="es-kick">${t('end.standings')}</h3>${likes?.hint ?? ''}</div>` +
    `<div class="es-tr es-th" aria-hidden="true"><span>#</span><span>${t('end.col.commander')}</span><span>${t('end.points')}</span><span>${t('end.provinces')}</span>${likes ? `<span>${t('end.likes.title')}</span>` : ''}</div>` +
    `<ol class="es-table">${body}</ol>` +
    (trimmed ? `<p class="es-trim">${t('end.standings.trimmed', { n: of })}</p>` : '') +
    (likes?.note ? `<p class="es-note" role="status">${esc(likes.note)}</p>` : '') +
    `</section>`
  );
}

/** Результаты операции в порядке отчёта §8.9 — подписи литералами, их видит гейт локали. */
const OPERATION_RESULTS: ReadonlyArray<readonly [ChapterStepId, string]> = [
  ['production', 'end.op.production'],
  ['forces', 'end.op.forces'],
  ['evacuate', 'end.op.evacuate'],
];

/**
 * Итог операции главы VI (§8.9, PVR-8.5): три результата контракта такими, какими их застал
 * конец забега, — тем же счётом, по которому судит ядро. Победа требует всех трёх, поэтому
 * победный отчёт честен сам; при поражении видно, что сделано, а что нет, — ложного «всё
 * выполнено» нет. Реплика союзного офицера «Задача выполнена, командир» — только после
 * победы и при назначенном союзнике на связи. Мир без контракта операции — пусто.
 */
export function operationResultHtml(state: GameState, me: string): string {
  const chain = state.operation ? chapterChain(state, me, 0, data) : null;
  const rows = OPERATION_RESULTS.flatMap(([id, key]) => {
    const st = chain?.find((c) => c.id === id);
    if (!st?.count) return [];
    return [
      `<li class="${st.done ? 'task done' : 'task'}"><span>${st.done ? '✓' : '✗'} ${esc(t(key))}</span>` +
        `<b>${st.count.done}/${st.count.total}</b></li>`,
    ];
  }).join('');
  if (!rows) return '';
  const say =
    state.operation?.completedAt !== undefined && linkedAlly(state, me)
      ? `<p class="es-op-say">${esc(t('end.op.ally-done'))}</p>`
      : '';
  return `<div class="es-run es-op"><ul>${rows}</ul>${say}</div>`;
}

/**
 * Итог забега по частям (PVR-5.4): сам забег (волны, победа) — отдельной строкой от
 * надбавки за задачи; каждая задача — выполнена или нет и сколько заплатила; медали
 * сохранённых ветеранов (VET-7); внизу — сумма и что откроется к следующему заходу. Одной
 * суммой рост числа задач был бы не виден.
 */
export function runSummaryHtml(r: RunSummary,state?:GameState): string {
  const row = (cls: string, label: string, value: string): string =>
    `<li class="${cls}"><span>${label}</span><b>${value}</b></li>`;
  const runPart = r.base - (r.won ? RUN_WIN_BONUS : 0);
  const rows = [
    row('run', t('sector-zero.end.waves', { n: r.waves, m: r.totalWaves }), `+${runPart}`),
    ...(r.won ? [row('run', t('sector-zero.end.victory'), `+${RUN_WIN_BONUS}`)] : []),
    ...r.objectives.map((o) =>
      row(
        o.complete ? 'task done' : 'task',
        `${o.complete ? '✓' : '✗'} ${esc(t(o.id, { n: missionLabelN(o) }))}`,
        o.complete ? `+${o.paid}` : '—',
      ),
    ),
    // VET-7: медали сохранённых ветеранов. Строки нет, когда платить не за что, — как у
    // победы: «+0» за пустое место игроку ничего не сообщает.
    ...(r.veterans ? [row('run', t('sector-zero.end.veterans'), `+${r.veterans}`)] : []),
    // Уничтоженные враги платят Варрантами и при поражении (решение владельца 2026-09-25).
    // До первой волны бой не платит (PVR-6.38) — строки нет, а число уничтоженных и так
    // стоит в сетке итогов (✹).
    ...(r.killWarrants ? [row('run kills', t('sector-zero.end.kills', { n: r.kills ?? 0 }), `+${r.killWarrants} ${currencyIcon('warrants')}`)] : []),
    // PVR-4.7: убитый босс — своей строкой, его именем (ключ по архетипу: у имени свой падеж).
    ...(r.boss ? [row('run', t(`boss.${r.boss.hero}.slain`), `+${r.boss.reward}`)] : []),
  ].join('');
  const next =
    r.unlocked > 0
      ? `<p class="es-next">${t('sector-zero.end.unlocked', { n: r.unlocked })}</p>`
      : '';
  // Добыча для редкости модулей (SZE-5.3): дубли поимённо и чертежи по ступеням.
  const copies = Object.entries(r.loot?.copies ?? {})
    .map(([id, n]) => `${esc(tData(data.modules[id]?.name ?? id))} ×${n}`)
    .join(', ');
  // Жетоны героя (`heroTokens.ts`): одному герою за забег — одной строкой.
  const tokens = Object.entries(r.loot?.heroTokens ?? {})
    .map(
      ([id, n]) =>
        `<p class="es-loot es-tokens">★ ${t('sector-zero.end.tokens', { name: esc(tData(data.heroes[id]?.name ?? id)), n })}</p>`,
    )
    .join('');
  const loot =
    tokens +
    (copies ? `<p class="es-loot">${t('sector-zero.end.copies', { list: copies })}</p>` : '') +
    Object.entries(r.loot?.blueprints ?? {})
      .map(
        ([tier, n]) =>
          `<p class="es-loot es-blueprint r-${esc(tier)}">📐 ${t('sector-zero.end.blueprint', { r: t(`rarity.${tier}`) })}${n > 1 ? ` ×${n}` : ''}</p>`,
      )
      .join('');
  return (
    `<div class="es-run"><ul>${rows}</ul>` +
    `<div class="es-total"><span>${t('sector-zero.end.total')}</span><b>${t('sector-zero.end.reward', { n: r.total })} · +${r.warrants} ${currencyIcon('warrants')}</b></div>` +
    `${loot}${next}${sortieSummary(state)}${fieldReport(r.report,true,state)}</div>`
  );
}

/**
 * ×2 к награде забега за ролик (`YAG-3.2`, место `run.double`) — то же предложение, что на
 * экране подготовки: удвоение одно на забег, поэтому две кнопки не дают двух выплат.
 */
export interface EndScreenDouble {
  /** Сколько придёт сверху; `null` — предложения нет (площадка без рекламы, уже удвоено). */
  offer(): { research: number; warrants: number } | null;
  /** Ролик площадки — дверь хоста, та же, что у экрана подготовки. */
  watchAd(placement: AdPlacement): Promise<AdOutcome>;
  /** Начислить удвоение; `false` — удваивать уже нечего. */
  apply(): boolean;
}

/** Что панель берёт у экрана матча. */
export interface EndScreenHost {
  /** Оверлей (`#endscreen`). */
  root(): HTMLElement;
  /** Состояние матча — числа читаются из него, а не досчитываются. */
  state(): GameState;
  me(): string;
  /** Итог матча, или `null` пока матч идёт. */
  end(): MatchEnd | null;
  /** Игрок нажал «посмотреть стол» — панель прячется, итог остаётся. */
  dismiss(): void;
  /** Игрок уходит — итог сбрасывается, чтобы не всплыть над хабом. */
  clearEnd(): void;
  /** Открыт ли хаб: поверх него панель не показывают (BF-29). */
  hubVisible(): boolean;
  net(): boolean;
  /** Провинции, если в счёте их нет. */
  worldsFallback(): number;
  fmtStamp(at: number, opts?: { day?: boolean; time?: boolean }): string;
  /** Уход из матча — сеть, туры и хаб принадлежат хосту. */
  onLeave(which: EndAction, wasNet: boolean): void;
  /** ×2 к награде забега; нет — кнопки нет. */
  double?: EndScreenDouble;
  rewards?: MatchRewardsReader;
  /** Likes after a network match; the HTTP client when omitted. */
  likes?: MatchLikesClient;
  /** Цвет стороны в таблице — тот же, что на карте (`ownerColor`). */
  color?: (seat: string) => string;
  commanderName?: (seat: string) => string | undefined;
}

/** Собрать панель. `render()` зовётся каждым кадром — она сама решает, показываться ли. */
export function initEndScreen(host: EndScreenHost): { render: () => void } {
  const rewards = host.rewards ? createMatchRewardsPanel(host.rewards, render) : null;
  // Likes ride on the rewards reader's match id: both exist only for a network match.
  const likes = host.rewards ? createMatchLikesPanel(host.rewards.matchId, host.likes ?? httpMatchLikes, render) : null;
  let lastHtml = ''; // кадр за кадром одна и та же разметка — не трогаем DOM зря
  /** Итог нажатия ×2 — живёт, пока панель на экране. */
  let note = '';
  /** Ролик ×2 идёт — второй тап второго ролика не зовёт. */
  let watching = false;

  const hide = (): void => {
    rewards?.show(false);
    likes?.show(false);
    const root = host.root();
    if (root.style.display !== 'none') {
      root.style.display = 'none';
      lastHtml = '';
      note = '';
    }
  };

  function render(): void {
    // Поверх хаба не показываем: игрок ушёл в меню, а мир (в сети) идёт дальше — «Победа!»
    // над меню была бы ложным срабатыванием.
    if (host.hubVisible()) return hide();
    const end = host.end();
    if (!end || end.dismissed) return hide();
    const network = host.net() && !end.training && end.runReward === undefined && !end.runSummary;
    rewards?.show(network);
    likes?.show(network);
    const state = host.state();
    const me = host.me();
    const now = Date.now();
    const html = endScreenHtml(state, me, end, {
      net: host.net(),
      worldsFallback: host.worldsFallback(),
      fmtStamp: host.fmtStamp,
      double: host.double?.offer() ?? null,
      note,
      rewardsHtml: rewards?.html(),
      color: host.color,
      commanderName: host.commanderName,
      likes:
        likes && network
          ? {
              hint: likes.hint(),
              note: likes.note(),
              cell: (seat, name) => likes.cell(seat, me, name, now),
            }
          : undefined,
    });
    const root = host.root();
    if (html !== lastHtml) {
      root.innerHTML = html;
      lastHtml = html;
    }
    root.style.display = 'flex';
  }

  host.root().addEventListener('click', (ev) => {
    const act = (ev.target as Element).closest('[data-es]') as HTMLElement | null;
    if (!act) return;
    const which = act.dataset.es;
    if (which === 'rewards-refresh') { rewards?.refresh(); render(); return; }
    if (which === 'like') { likes?.like(act.dataset.seat ?? ''); return; }
    if (which === 'board') {
      host.dismiss(); // спрятать панель, оставить замерший стол
      return;
    }
    // ×2 — не уход: итог остаётся на экране. Ролик зовётся ТОЛЬКО отсюда, по нажатию.
    if (which === 'double') {
      const double = host.double;
      const offer = double?.offer();
      if (!double || !offer || watching) return;
      watching = true;
      note = '';
      const settle = (status: AdOutcome): void => {
        watching = false;
        note =
          status !== 'ok'
            ? t(adRefusalKey(status))
            : double.apply()
              ? t('sector-zero.prep.doubled', { n: offer.research, m: offer.warrants })
              : t('sector-zero.prep.unavailable');
      };
      void double.watchAd('run.double').then(settle, () => settle('unavailable'));
      return;
    }
    const wasNet = host.net();
    rewards?.show(false);
    likes?.show(false);
    host.clearEnd(); // уходим из законченного матча — итог не должен всплыть над хабом
    lastHtml = '';
    host.onLeave(which === 'again' || which === 'replay' ? which : 'menu', wasNet);
  });

  return { render };
}
