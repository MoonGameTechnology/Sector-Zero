import { shortageOffers } from './matchResourceCards';
import { CAPITAL_SEAT, capitalSiteBlocker } from '../../packages/shared-core/src/state/capitol';
import { ctx } from './protoKernel';
import { productionBuildingRow } from './productionBuildingRow';
/**
 * BUILD-1 — окно построек мира (макет владельца): полноэкранный список зданий,
 * сгруппированный категориями, каждая строка — имя (у построенного с уровнем
 * «Ур. 1 / 3»), состояние (кнопка «Строить» / у построенного кнопка «Улучшить»,
 * «улучшается» или «Макс. уровень» / ⏳ строится или в очереди / причина замка), эффект,
 * цена с пометкой нехватки и срок. Открывается кнопкой «Построить» из панели мира.
 *
 * Тот же раздел труда, что у techTree/rankScreen: разметка ЧИСТАЯ
 * (`buildScreenHtml`, `buildCategory`), хоста трогает только `initBuildScreen(host)`.
 *
 * Правила НЕ копируются: состояние каждой строки — ответ ядра на настоящий приказ
 * (`probe(buildBuilding(...))`, у стоящего здания — `probe(upgradeBuilding(...))`,
 * RULES-1). Одна проба покрывает все причины разом:
 * ростер сектора, лимит экземпляров, идущую стройку, казну — и любую будущую.
 * `E_FORBIDDEN` не приглушает строку, а УБИРАЕТ её (CMD-VIS: чего нельзя — того нет):
 * на мёртвом мире список честно состоит из одной сборочной вышки.
 *
 * Чего в макете было, а здесь НЕТ — потому что нет в данных (не выдумываем):
 * «Слоты 2/5» (у ядра нет бюджета слотов — лимит объявлен НА здании, `maxPerPlanet`;
 * вместо слотов честный счётчик «построено: N») и «Черта: заражено» (каталог
 * клиента не несёт черт зданий). Оба — остаток в бэклоге, не ложь на экране.
 */
import {
  BASE_BUILDING_DEFENSE,
  buildingLevel,
  buildingMaxLevel,
  matchCost,
  matchUnitCost,
  matchBuildingHours,
  matchUnitHours,
} from '../../packages/shared-core/src/index';
import type { Action, GameState } from '../../packages/shared-core/src/index';
import { t, tData } from '../../localization/runtime';
import { data } from './gameData';
import { buildingName, cost, esc, fmtDur, resLine, displayUnit } from './format';
import { BUILD_ICON, unitIcon } from './icons';
import { catalogPortraitHtml } from './shipArt';
import { buildBuilding, buildUnit, upgradeBuilding } from '../../decisions/actions';
import {
  isLander,
  landerCost,
  orderableTroop,
  orderHours,
} from '../../decisions/landerTroops';
import { canAfford } from '../../packages/shared-core/src/util/treasury';
import { canBuildHere } from '../../decisions/buildGate';
import { feedsOnBiomass } from '../../packages/shared-core/src/util/infestation';
import { worldName } from './planetName';
import { buildingRepairHtml } from './fortressView';
import { landerPayloads } from './landerPayloads';
import { techNeed, type TechNeed } from '../../decisions/techNeed';
import { techOfferLabel, techWhyHtml } from './techOffer';

import { productionInfoButton, productionRequirementsHtml } from './productionRequirementsView';

type BuildingDef = (typeof data.buildings)[string];

export type BuildCategory = 'economy' | 'defense' | 'infra';
export const BUILD_CATEGORIES: ReadonlyArray<{ key: BuildCategory; label: string }> = [
  { key: 'economy', label: 'build.cat.economy' },
  { key: 'defense', label: 'build.cat.defense' },
  { key: 'infra', label: 'build.cat.infra' },
];

/** Категория выводится из ДАННЫХ здания, а не из рукописного списка id: новое
 *  здание попадает в свою группу тем полем, которое и есть его назначение. */
export function buildCategory(def: BuildingDef): BuildCategory {
  const lv1 = buildingLevel(def, 1);
  // АНГАР решает раньше дохода. С YARD-1 космопорт торгует — и по одному лишь `produces`
  // уехал бы в «Экономику», где игрок его искать не станет: строят его ради челноков, а
  // кредиты идут довеском. Признак всё тот же — поле данных, а не имя здания.
  if ((lv1.shuttleBay ?? 0) > 0) return 'infra';
  if (Object.values(lv1.produces ?? {}).some((n) => (n ?? 0) > 0) || (def.creditsBonus ?? 0) > 0)
    return 'economy';
  // Порог — дефолт схемы, как у карточки кодекса: каждое здание прикрывает мир на 5%
  // (`BASE_BUILDING_DEFENSE`), и без порога вся инфраструктура съезжала бы в «оборону».
  if ((lv1.defenseBonus ?? 0) > BASE_BUILDING_DEFENSE || (lv1.aaDamage ?? 0) > 0) return 'defense';
  return 'infra';
}

/** «+12 металл/ч · +30% к обороне · −6 энергия/ч» — эффекты уровня одной строкой.
 *  Пустая строка = у здания нет числового эффекта (казарма) — строка ряда возьмёт
 *  текст досье. */
export function buildFx(def: BuildingDef, level: number): string {
  const lv = buildingLevel(def, Math.max(1, level));
  const fx: string[] = [];
  // Ресурс — иконкой и цветом, а не словом: та же чиповая форма, что у ценника.
  const prod = resLine(lv.produces ?? {}, { sign: true, per: 'h' });
  if (prod) fx.push(prod);
  // Прибавка — с ЭТОГО уровня, как выработка: у налоговой их три (+25/+35/+50%).
  if ((lv.creditsBonus ?? 0) > 0)
    fx.push(t('build.fx.credits', { n: Math.round((lv.creditsBonus ?? 0) * 100) }));
  // Тот же порог, что у категории: 5% есть у каждого здания, это не эффект, а шум.
  if ((lv.defenseBonus ?? 0) > BASE_BUILDING_DEFENSE)
    fx.push(t('build.fx.mitigation', { n: Math.round((lv.defenseBonus ?? 0) * 100) }));
  if ((lv.aaDamage ?? 0) > 0) fx.push(t('build.fx.aa', { n: lv.aaDamage ?? 0 }));
  if ((lv.radarRange ?? 0) > 0) fx.push(t('build.fx.radar', { n: lv.radarRange ?? 0 }));
  if (def.enablesShipConstruction) fx.push(t('build.fx.shipyard'));
  // Вместимость ангара — ЕДИНСТВЕННАЯ причина строить порт, и до YARD-1 её на экране не
  // было вовсе: строку «строит корабли» здание делило с верфью, а про челноки не
  // говорило ничего.
  if ((lv.shuttleBay ?? 0) > 0) fx.push(t('build.fx.hangar', { n: lv.shuttleBay ?? 0 }));
  // Содержание здания в данных — за СУТКИ (как у юнитов): `per: 'd'` пересчитывает его в
  // единицу игрока, а не подписывает суточное число часовым суффиксом.
  const keep = resLine(
    Object.fromEntries(Object.entries(lv.upkeep ?? {}).map(([r, n]) => [r, -(n ?? 0)])),
    { sign: true, per: 'd' },
  );
  if (keep) fx.push(keep);
  return fx.join(' · ');
}

/** Состояние строки. Ядро — единственный судья: `probe` гоняет НАСТОЯЩИЙ приказ.
 *  `localQueued` — заказ нового экземпляра, который хост уже поставил в очередь.
 *  `waiting` — заказ ждёт в очереди мира (полоса занята), а не строится. */
export type BuildRowSt =
  | { st: 'built'; level: number; count: number; up: BuildUpSt }
  | { st: 'queued'; waiting: boolean }
  | { st: 'avail'; affordable: boolean }
  | { st: 'hidden' }
  | { st: 'lock'; code: string };

/** Что можно сделать со СТОЯЩИМ зданием — ответ ядра на приказ «улучшить»: кнопка
 *  (с казной или без), идущее либо ждущее улучшение, предел уровней или причина отказа. */
export type BuildUpSt =
  | { up: 'ready'; affordable: boolean }
  | { up: 'queued'; waiting: boolean }
  | { up: 'max' }
  | { up: 'lock'; code: string };

function upgradeState(code: string | null, waiting: boolean, affordable: boolean): BuildUpSt {
  if (code === null) return { up: 'ready', affordable };
  if (code === 'E_INSUFFICIENT') return { up: 'ready', affordable: false };
  if (code === 'E_MAX_LEVEL') return { up: 'max' };
  if (code === 'E_ALREADY_QUEUED' || code === 'E_ALREADY_PAUSED') return { up: 'queued', waiting };
  return { up: 'lock', code };
}

export function buildRowState(
  state: GameState,
  me: string,
  planetId: string,
  id: string,
  probe: (a: Action) => string | null,
  localQueued: (planetId: string, id: string) => boolean,
): BuildRowSt {
  const node = state.planets[planetId];
  const mine = (node?.buildings ?? []).filter((b) => b.type === id);
  // Заказ ЖДЁТ в очереди мира (BLD-1), а не строится: строка говорит «в очереди», иначе
  // второй заказ подряд горел бы идущим, как первый.
  const waiting = (kind: 'building' | 'upgrade'): boolean =>
    [...(node?.buildQueue ?? []), ...(node?.pausedConstruction ?? [])].some((q) => q.kind === kind && q.building === id);
  // Идёт, ждёт или на паузе — по состоянию мира, а не по пробе: в сетевом матче проба
  // отвечает «можно» на любой приказ сервера, и заказанное здание снова предлагало «Строить».
  const underway = (kind: 'building' | 'upgrade'): boolean =>
    waiting(kind) ||
    state.scheduled.some((e) => {
      if (e.type !== 'construction.complete') return false;
      const q = e.payload as { kind?: string; planetId?: string; building?: string };
      return q.kind === kind && q.planetId === planetId && q.building === id;
    });
  // Очередь хоста знает и улучшения: у стоящего здания в ней лежит его следующий уровень,
  // и строка горела «строится» с первым уровнем. Его состояние — `underway('upgrade')` ниже.
  if (mine.length === 0 && (localQueued(planetId, id) || underway('building')))
    return { st: 'queued', waiting: waiting('building') };
  // Retired definitions still describe saved buildings and paid orders. Only a
  // fresh choice disappears; restoring an old match must not hide its work.
  if (mine.length === 0 && data.buildings[id]?.retired) return { st: 'hidden' };
  // Вид провинции этого здания не пускает — строки нет вовсе, а не замок с причиной
  // (решение владельца 2026-09-26: «если в провинции по её типу нельзя что-то строить,
  // этого просто нет в выборе»). Спрашиваем воротами вида, а не кодом отказа: ядро
  // проверяет технологию раньше вида, и запертое ЕЩЁ И технологией показалось бы замком.
  // Уже стоящее здание остаётся строкой всегда — его улучшают, а вид мира мог смениться
  // после постройки (`station.deploy`).
  if (node && mine.length === 0 && !canBuildHere(node, id, data, feedsOnBiomass(state, me, data)))
    return { st: 'hidden' };
  if (node && !mine.length && data.buildings[id]?.traits.includes(CAPITAL_SEAT) &&
      capitalSiteBlocker(ctx(state.time, state), state, me, node)) return { st: 'hidden' };
  const affordable = (level: number) => canAfford(
    state.players[me]?.resources ?? {}, matchCost(state, buildingLevel(data.buildings[id]!, level).cost, 'building'),
  );
  const built = (): BuildRowSt => ({
    st: 'built',
    level: Math.max(...mine.map((b) => b.level)),
    count: mine.length,
    up: underway('upgrade')
      ? { up: 'queued', waiting: waiting('upgrade') }
      : Math.max(...mine.map((b) => b.level)) >= buildingMaxLevel(data.buildings[id]!)
        ? { up: 'max' }
        : upgradeState(probe(upgradeBuilding(me, planetId, id)), waiting('upgrade'), affordable(mine[0]!.level + 1)),
  });
  const code = probe(buildBuilding(me, planetId, id));
  // Все экземпляры уже стоят, а проба говорит «можно»: так отвечает сетевой матч, где
  // клиент не судит приказы сервера. Строка предлагала «Строить» у готового здания, и
  // сервер отказывал «уже построено». Предел экземпляров берём из данных.
  const full = mine.length >= (data.buildings[id]?.maxPerPlanet ?? 1);
  if (full && (code === null || code === 'E_INSUFFICIENT')) return built();
  if (code === null) return { st: 'avail', affordable: affordable(1) };
  if (code === 'E_INSUFFICIENT') return { st: 'avail', affordable: false };
  if (code === 'E_ALREADY_QUEUED' || code === 'E_ALREADY_PAUSED')
    return { st: 'queued', waiting: waiting('building') };
  // Ростер сектора / не тот мир / орган Роя у не-Роя: приказа не существует — нет и
  // строки (CMD-VIS).
  if (code === 'E_FORBIDDEN' || code === 'E_NO_PLANET' || code === 'E_SWARM_ONLY')
    return { st: 'hidden' };
  // Стоящее здание — построенное, чем бы ни отказал приказ поставить ещё одно. Ядро
  // называет многое раньше, чем «уже стоит»: вид мира (ядра крепости, `starfort`, нет в
  // ростере ни одной крепости — его ставит `station.deploy`; сообщение владельца 2026-10-03
  // «нет возможности строить на крепости»), кончившиеся места, технологию. Строка с
  // такой причиной прятала главное — уровень и путь к следующему.
  if (mine.length > 0) return built();
  // Достроится — станет built.
  if (code === 'E_ALREADY_BUILT') return { st: 'queued', waiting: false };
  return { st: 'lock', code }; // незнакомый отказ показываем причиной, не прячем
}

/** Правое поле стоящего здания: кнопка «Улучшить» на месте «Строить», идущее улучшение,
 *  предел уровней или причина отказа. */
function builtRight(
  st: Extract<BuildRowSt, { st: 'built' }>,
  id: string,
  maxLvl: number,
  lockText: (code: string) => string,
): string {
  const up = st.up;
  if (up.up === 'ready') {
    const label = up.affordable ? t('build.action.upgrade') : t('build.action.queue');
    return `<button class="bw-take btn-main" data-bw-up="${id}">▲ ${label}</button>`;
  }
  if (up.up === 'queued') {
    const label = up.waiting ? t('build.state.waiting') : t('build.state.upgrading');
    return `<span class="bw-st run">⏳ ${label}</span>`;
  }
  if (up.up === 'lock') return `<span class="bw-st lock">🔒 ${esc(lockText(up.code))}</span>`;
  const done = maxLvl > 1 ? t('build.state.max') : t('build.state.done');
  return `<span class="bw-st done">✓ ${done}${st.count > 1 ? ` ×${st.count}` : ''}</span>`;
}

/**
 * Заперто ТЕХНОЛОГИЕЙ — строка называет её и ведёт в досье (как крепость, FORT-0.2): кнопка
 * на месте замка, причина с именем — строкой под заголовком. Решает отказ ядра на настоящий
 * приказ, а не своя проверка; `null` — причина другая или назвать нечего (технологии нет в
 * этом матче), и строка остаётся замком с причиной, как была.
 */
function techLock(code: string | null, need: () => TechNeed | null): { right: string; why: string } | null {
  if (code !== 'E_TECH_LOCKED') return null;
  const n = need();
  if (!n) return null;
  return {
    right: `<button class="bw-tech btn-second" data-bw-tech="${esc(n.offer)}">${techOfferLabel(n)}</button>`,
    why: techWhyHtml(n),
  };
}

/** Всё тело окна для одного мира. Чистая функция — `initBuildScreen` кормит её живым
 *  состоянием; `lockText` переводит незнакомый код отказа в слова (errText хоста).
 *  `activeCat` — какая вкладка открыта (рисуются только её строки); `null` = все. */
export function buildScreenHtml(
  state: GameState,
  me: string,
  planetId: string,
  probe: (a: Action) => string | null,
  localQueued: (planetId: string, id: string) => boolean,
  lockText: (code: string) => string,
  dossierBody?: (id: string, level: number) => string,
  activeCat: BuildCategory | null = null,
  compact = false,
): string {
  const p = state.planets[planetId];
  if (!p) return '';
  const seat = state.players[me];
  const res = (seat?.resources ?? {}) as Record<string, number>;
  const pt = p.planetType ? data.planetTypes[p.planetType] : undefined;
  // Подзаголовок мира: тип и его честные бонусы. Бонус печатается только ненулевой —
  // «+0%» это шум, а не информация.
  const sub: string[] = [];
  if (pt) {
    sub.push(esc(tData(pt.name ?? p.planetType ?? '')));
    if ((pt.defenseBonus ?? 0) !== 0)
      sub.push(t('build.fx.defense', { n: Math.round((pt.defenseBonus ?? 0) * 100) }));
    if ((pt.productionBonus ?? 0) !== 0)
      sub.push(t('build.fx.production', { n: Math.round((pt.productionBonus ?? 0) * 100) }));
  }
  // Честный счётчик вместо выдуманных «слотов»: сколько зданий уже стоит.
  const head =
    `<div class="bw-top"><div class="bw-world"><b>${esc(worldName(state, p.id))}</b>` +
    (sub.length ? `<span>${sub.join(' · ')}</span>` : '') +
    `</div><span class="bw-cnt">⛭ ${t('build.head.built', { n: p.buildings.filter((b) => !p.fortress || b.type !== 'starfort').length })}</span></div>`;

  const groups = new Map<BuildCategory, string[]>();
  for (const id of Object.keys(data.buildings)) {
    const def = data.buildings[id]!;
    const st = buildRowState(state, me, planetId, id, probe, localQueued);
    if (st.st === 'hidden') continue;
    const tech =
      st.st === 'lock' ? techLock(st.code, () => techNeed(state, me, data, 'building', id)) : null;
    const maxLvl = buildingMaxLevel(def);
    const shownLvl = st.st === 'built' ? st.level : 1;
    // Уровень — у СТОЯЩЕГО здания и словами, «Ур. 1 / 3»: римская цифра после имени
    // читалась частью имени, и владелец не увидел, что у построенного есть уровни
    // (сообщение 2026-10-03). У нестоящего уровня нет — строится первый.
    const name =
      esc(p.fortress && id === 'starfort' ? t('fortress.core') : buildingName(def.name, id)) +
      (st.st === 'built' && maxLvl > 1
        ? ` <i class="bw-lv">${t('build.level.now', { n: st.level, max: maxLvl })}</i>`
        : '');
    const right =
      st.st === 'built'
        ? builtRight(st, id, maxLvl, lockText)
        : st.st === 'queued'
          ? `<span class="bw-st run">⏳ ${st.waiting ? t('build.state.waiting') : t('build.state.queued')}</span>`
          : tech
            ? ''
            : st.st === 'lock'
            ? `<span class="bw-st lock">🔒 ${esc(lockText(st.code))}</span>`
            : `<button class="bw-take btn-main" data-bw-go="${id}">▷ ${
                st.affordable ? t('build.action.build') : t('build.action.queue')
              }</button>`;
    // Эффект СВОЕГО уровня: построенное показывает, что даёт СЕЙЧАС, остальное — L1.
    const currentFx = p.fortress && id === 'starfort' ? t('fortress.core-effect', { n: buildingLevel(def, shownLvl).buildSlots })
      : buildFx(def, shownLvl) || (dossierBody ? dossierBody(id, shownLvl) : '');
    // Цена и срок: для построенного — цена СЛЕДУЮЩЕГО уровня (то, что можно купить),
    // для остального — вход первого уровня. Достроенному до упора платить нечего.
    const nextLvl = st.st === 'built' ? st.level + 1 : 1;
    const lv = nextLvl <= maxLvl ? buildingLevel(def, nextLvl) : null;
    const fx = st.st === 'built' && lv && Object.keys(lv.produces ?? {}).length
      ? `${resLine(buildingLevel(def, st.level).produces, { per: 'h' })} → <span class="pw-better">${resLine(lv.produces, { per: 'h' })}</span>` : currentFx;
    const shortage = (lv && ((st.st === 'avail' && !st.affordable) || (st.st === 'built' && st.up.up === 'ready' && !st.up.affordable))
        ? shortageOffers(state, me, matchCost(state, lv.cost, 'building')) : '');
    const foot = lv
      ? `<div class="bw-foot"><span>${st.st === 'built' ? `<i class="bw-next">▲ ${t('build.level.next', { n: nextLvl })}</i> ` : ''}${cost(matchCost(state, lv.cost, 'building'), compact ? undefined : res)}</span>` +
        `<span class="bw-dur">${fmtDur(matchBuildingHours(state, lv.buildTimeHours))}</span></div>`
      : '';
    // Рамка строки — что с ней можно сделать: улучшаемое горит, как доступное к стройке.
    const look = tech
      ? 'tech'
      : st.st !== 'built'
        ? st.st
        : st.up.up === 'ready'
          ? 'up'
          : st.up.up === 'max'
            ? 'built'
            : st.up.up;
    const row = compact ? productionBuildingRow(state, planetId, id, st.st === 'built' ? st.level : 0, Math.min(nextLvl, maxLvl), name, right, foot, shortage + productionRequirementsHtml(state, me, planetId, 'building', id, true), p.buildings.filter(b => b.type === id).map(b => buildingRepairHtml(state, me, planetId, b, probe)).join('')) :
      `<div class="bw-item st-${look}"${p.fortress && id === 'starfort' ? '' : ` data-bw="${id}"`}>` +
      `<div class="bw-ih"><span class="bw-ic">${BUILD_ICON[id] ?? '▣'}</span><b>${name}</b>${right}${productionInfoButton('building', id)}</div>` +
      productionRequirementsHtml(state, me, planetId, 'building', id) +
      (fx ? `<div class="bw-fx">${fx}</div>` : '') +
      foot + shortage +
      p.buildings.filter((b) => b.type === id).map((b) => buildingRepairHtml(state, me, planetId, b, probe)).join('') +
      `</div>`;
    const cat = buildCategory(def);
    groups.set(cat, [...(groups.get(cat) ?? []), row]);
  }

  // Вкладки категорий: только непустые (пустая вкладка лжёт). Активная подсвечена,
  // её строки рисуются ниже; «все» (activeCat=null) показывает все категории сразу
  // с заголовками-секциями — как было до вкладок.
  const present = BUILD_CATEGORIES.filter((c) => groups.has(c.key));
  const tabs =
    `<div class="bw-tabs">` +
    `<button class="bw-tab${activeCat === null ? ' on' : ''}" data-bwtab="*">${t('build.cat.all')}</button>` +
    present
      .map(
        (c) =>
          `<button class="bw-tab${activeCat === c.key ? ' on' : ''}" data-bwtab="${c.key}">${t(c.label)}</button>`,
      )
      .join('') +
    `</div>`;

  let list = '';
  for (const c of BUILD_CATEGORIES) {
    const rows = groups.get(c.key);
    if (!rows?.length) continue; // пустую категорию не рисуем — заголовок без строк лжёт
    if (activeCat !== null && c.key !== activeCat) continue; // чужая вкладка скрыта
    if (activeCat === null && !compact) list += `<div class="bw-cath">${t(c.label)}</div>`; // «все» — с заголовками
    list += rows.join('');
  }
  const title = `<header class="pw-catalog-heading"><h2>${t('production.catalog.buildings')}</h2><span>${t('build.head.built', { n: p.buildings.filter(b => !p.fortress || b.type !== 'starfort').length })}</span></header>`;
  return (compact ? '' : head) + `<div class="bw-scroll"><div class="bw-list">${tabs}${compact ? title : ''}${list}</div></div>`;
}

export type UnitCatalogTab = 'ground' | 'ships' | 'shuttle';

/** Buildings and units share the same list, price, duration and action hierarchy. */
export function unitScreenHtml(
  state: GameState,
  me: string,
  planetId: string,
  ids: readonly string[],
  probe: (a: Action) => string | null,
  lockText: (code: string) => string,
): string {
  if (state.planets[planetId]?.owner !== me) return '';
  const res = state.players[me]?.resources ?? {};
  const rows = ids
    .map((id) => {
      const def = data.units[id];
      if (!def) return '';
      if (isLander(def))
        return landerRowHtml(state, me, planetId, id, res, probe, lockText, unitArt(state, me, id));
      const code = probe(buildUnit(me, planetId, id, 1));
      // Исследование не превращает выдаваемый корпус или флагман героя в заказ верфи.
      if (code === 'E_FORBIDDEN' || code === 'E_NO_PLANET' || code === 'E_NOT_BUILDABLE') return '';
      const locked = code !== null && code !== 'E_INSUFFICIENT';
      const tech = techLock(code, () => techNeed(state, me, data, 'unit', id));
      const right = tech
        ? ''
        : locked
        ? `<span class="bw-st lock">🔒 ${esc(lockText(code))}</span>`
        : `<button class="bw-take btn-main" data-unit-go="${esc(id)}"${code ? ' disabled' : ''}>▷ ${t(code ? 'build.action.no-res' : 'build.action.build')}</button>`;
      const art = unitArt(state, me, id);
      return (
        `<div class="bw-item st-${tech ? 'tech' : locked ? 'lock' : 'ready'}${art ? ' with-art' : ''}" data-unit-info="${esc(id)}">${art}<div class="bw-ih"><span class="bw-ic">${unitIcon(id, data)}</span><b>${esc(displayUnit(id))}</b>${right}${productionInfoButton('unit', id)}</div>` +
        productionRequirementsHtml(state, me, planetId, 'unit', id) +
        (!locked ? shortageOffers(state, me, matchUnitCost(state, def)) : '') +
        `<div class="bw-fx">⚔ ${def.stats.attack} · 🛡 ${def.stats.defense} · ♥ ${def.stats.hp}</div>` +
        `<div class="bw-foot"><span>${cost(matchUnitCost(state, def), res)}</span><span class="bw-dur">${fmtDur(matchUnitHours(state, def.buildTimeHours))}</span></div></div>`
      );
    })
    .join('');
  return (
    `<div class="bw-top"><div class="bw-world"><b>${esc(worldName(state, planetId))}</b><span>${t('production.units')}</span></div></div>` +
    `<div class="bw-scroll"><div class="bw-list">${rows}</div></div>`
  );
}

/**
 * Портрет юнита в строке каталога (как в верфи и карточке корабля): пропал, когда каталог
 * переехал из боковой панели в это окно (OBJP), и корабли остались одним значком. Семья —
 * по фракции игрока, как силуэт на карте. Нет арта — пусто, строка остаётся со значком.
 */
function unitArt(state: GameState, me: string, id: string): string {
  return catalogPortraitHtml('u', id, data, 'thumb', state.players[me]?.faction);
}

/**
 * Строка ДЕСАНТНОГО ЧЕЛНОКА (SHU-5.2): он строится сразу с бойцом внутри, поэтому
 * вместо одной кнопки «Строить» — по кнопке на каждого бойца, которого ядро примет на
 * этом мире, с ценой «челнок + боец». Закрытые варианты показывают причину отказа.
 */
function landerRowHtml(
  state: GameState,
  me: string,
  planetId: string,
  id: string,
  res: Record<string, number>,
  probe: (a: Action) => string | null,
  lockText: (code: string) => string,
  art: string,
): string {
  const def = data.units[id]!;
  const order = (g: string): Action => buildUnit(me, planetId, id, 1, g);
  const choices = landerPayloads(state, me, planetId, id, g => probe(order(g)));
  const first = choices[0]?.id;
  const code = choices.some(c => orderableTroop(c.code)) ? null : choices[0]?.code ?? 'E_NOT_BUILDABLE';
  if (!choices.length || code === 'E_NO_PLANET') return '';
  // Заперт сам челнок — ведём к его технологии; челнок открыт, а некого посадить — к
  // технологии первого бойца: того самого, чьим отказом заперта строка.
  const tech = techLock(
    code,
    () => techNeed(state, me, data, 'unit', id) ?? (first ? techNeed(state, me, data, 'unit', first) : null),
  );
  const head =
    `<div class="bw-ih"><span class="bw-ic">${unitIcon(id, data)}</span><b>${esc(displayUnit(id))}</b>` +
    (tech ? '' : code ? `<span class="bw-st lock">🔒 ${esc(lockText(code))}</span>` : '') +
    `</div>` +
    (tech?.why ?? '');
  const fx = `<div class="bw-fx">⚔ ${def.stats.attack} · 🛡 ${def.stats.defense} · ♥ ${def.stats.hp}</div>`;
  const pick = choices
    .map(({ id: g, code: blocker, research }) => {
      if (research) return `<div class="bw-foot"><span>${esc(displayUnit(g))}</span>${techWhyHtml(research)}</div>`;
      if (blocker && !orderableTroop(blocker)) {
        return `<div class="bw-foot"><span>${esc(displayUnit(g))}</span><span class="bw-st lock">🔒 ${esc(lockText(blocker))}</span></div>`;
      }
      const short = blocker !== null; // E_INSUFFICIENT: цена видна, кнопка серая
      const hours = matchUnitHours(state, orderHours(data, id, g));
      return (
        `<div class="bw-foot"><button class="bw-take btn-main" data-unit-go="${esc(id)}" data-unit-troop="${esc(g)}"${short ? ' disabled' : ''}>▷ ${unitIcon(g, data)} ${esc(displayUnit(g))}</button>` +
        `<span>${cost(landerCost(data, id, g, state), res)}</span><span class="bw-dur">${fmtDur(hours)}</span></div>` +
        shortageOffers(state, me, landerCost(data, id, g, state))
      );
    })
    .join('');
  return (
    `<div class="bw-item st-${tech ? 'tech' : code ? 'lock' : 'ready'}${art ? ' with-art' : ''}" data-unit-info="${esc(id)}">${art}${head}${fx}` +
    (tech?.right ?? '') + (pick ? `<div class="bw-fx">${t('build.lander.troop')}</div>${pick}` : '') +
    `</div>`
  );
}
