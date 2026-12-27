import { special,moduleReadout } from './moduleReadout';
import { detach } from './detach';
import { currencyHtml, currencyIcon } from './currencyIcons';
import { moduleCycleChips } from './moduleEffect';
import { t, tData } from '../../localization/runtime';
import {
  canEquip,loadoutCost,matchCost,matchUnitCost,moduleStarMultiplier,type GameState,
  effectiveStats,
  loadoutBays,
  rarityOf,
  starsOf,
  type GameData,
  type ShipSlots,
} from '../../packages/shared-core/src/index';
import {
  MODULE_UNLOCK_COST,extraBay,redundantBay,
  forgeLadderOf,
  sectorHullIds,
  sectorHullSlots,
  hullStarCost,
  SHIP_SLOTS,
  sectorModulesFor,
  sectorHeroShipSlots,
  sectorHeroShipUnit,
  HERO_SHIP_STAR_SLOTS,
  lastRunWarrants,
  type SectorProgressAction,
  type SectorZeroProgress,
  type ShipSlot,
} from '../../decisions/sectorZeroProgress';
import { contribution, workshopRows, type WorkshopRow } from '../../decisions/sectorZeroWorkshop';
import { starRow } from '../../decisions/itemRarity';
import { roundedModuleStat, isPercentStat, isPerHourShare } from '../../decisions/perHourShare';
import { moduleLadder, profileRarity, raiseCheck, rarityOffered, RARITY_COPIES } from '../../decisions/moduleRarity';
import { statDeltas, type StatDelta } from '../../decisions/itemCompare';
import { adRefusalKey, type AdOutcome, type AdPlacement } from '../../decisions/adPlacements';
import {
  adSovereigns,
  doubleReward,
  shopRefresh,
  shopRows,
  type PayKind,
  type ShopCapabilities,
} from '../../decisions/sectorZeroShop';
import { featuredOffer } from '../../decisions/shopFeatured';
import { heroTokenGoal } from '../../decisions/heroTokens';
import { esc, displayUnit } from './format';
import { catalogPortraitHtml, portraitArt } from './shipArt';
import { unitDamageHtml } from './unitDamageView';
import { unitDamageProfile } from '../../decisions/unitDamage';
import { splitSupport } from '../../decisions/supportShips';
import { moduleIcon, SLOT_ICON, SLOT_KEY } from './moduleIcons';
import { selectedBay, slotLayerHtml } from './shipyard';
import { slotCallouts } from '../../decisions/slotCallouts';
import type { LoadoutSlotView } from '../../packages/client/src/loadoutEditor';
import { moduleGroups } from '../../decisions/moduleGroups';
import { upgradeFx, type UpgradeFx } from '../../decisions/upgradeFx';
import { sectorHeroArsenalHtml, type HeroArsenalTab } from './sectorHeroArsenal';

import type { PlatformIAP, PlatformPurchase, StoreOffer } from './platform/types';

interface PreparationHost {
  iap?: PlatformIAP;
  deliverPurchase?(result: PlatformPurchase): Promise<boolean>;
  data: GameData;
  start():GameState;
  /** Что умеет ПЛОЩАДКА (`platform-adapters.md`): решения UI принимаются по capability,
   *  а не по имени площадки. Сегодня оба флага выключены — ни IAP, ни `PlatformAds` в
   *  продукте нет, и рисовать живые кнопки под несуществующую машинерию нельзя. */
  platform: ShopCapabilities;
  /** Показать rewarded-рекламу и дождаться ПОДТВЕРЖДЁННОГО результата. `true` = игрок
   *  досмотрел. Награду выдаёт игра и только после этого (`platform-adapters.md`), поэтому
   *  покупка за рекламу идёт двумя шагами, а не одним. */
  /** Показать rewarded-ролик и вернуть ИСХОД (`YAG-3.2`): «не досмотрел» и «рекламы
   *  нет» игрок видит по-разному. `props` — к аналитике, в id места не входят. */
  watchAd(placement: AdPlacement, props?: Record<string, string>): Promise<AdOutcome>;
  /** Свериться с календарём перед показом экрана: витрина магазина ротируется посуточно
   *  (`SZE-3.2`). Часы живут у хозяина — `decisions/` обязаны оставаться чистыми. */
  sync(): void;
  progress(): SectorZeroProgress;
  change(action: SectorProgressAction): boolean;
}
const stats: Record<string, string> = {
  shuttleDamage:'stat.air-damage',
  attack: 'loadout.stat.attack',
  defense: 'loadout.stat.defense',
  hp: 'loadout.stat.hp',
  shield: 'loadout.stat.shield',
  speed: 'loadout.stat.speed',
  cargoCapacity: 'loadout.stat.cargo',
  radarRange: 'loadout.stat.radar',
  sightRange: 'loadout.stat.sight',
  missileDefense: 'module-cycle.missile',
  radarPulseRange: 'module-cycle.range',
  pointDefense: 'data.area-defense-array',
  shieldRegen: 'loadout.stat.shield-regen',
  hullRepair: 'loadout.stat.hull-repair',
  siegeDamage: 'loadout.stat.siege',
  retreatPull: 'loadout.stat.retreat-pull',
  salvageBonus: 'loadout.stat.salvage',
  fleetHullRepair: 'loadout.stat.fleet-repair',
  mineCharge: 'loadout.stat.mine-charge',
  mineHit: 'loadout.stat.mine-hit',
  cloak: 'loadout.stat.cloak',
  heroRespawnCut: 'loadout.stat.respawn-cut',
};
/** Вклад звёздного модуля — дробный (6 × 1.1 в плавающей точке даёт 6.6000000000000005),
 *  поэтому показываем округлённым до сотых. Округление ТОЛЬКО для показа: считает
 *  матч по неокруглённому, иначе HUD и бой разошлись бы. */
const num = (value: number): string => String(roundedModuleStat(value));
/** Значение стата для показа; `signed` — со знаком «+», как у прибавки. */
const statValue = (key: string, value: number, signed = false): string => {
  const sign = signed && value > 0 ? '+' : '';
  // Статы-ДОЛИ за игровой час (`perHourShare.ts`): округление до десятых превращало +0.02
  // в «+0», поэтому они показываются процентом в час (PVR-6.4).
  if (isPerHourShare(key))
    return t('loadout.stat.share-per-hour', { n: `${sign}${num(value * 100)}` });
  // Доли без времени (фаза 3 модулей кораблей) — процентом: иначе +0.05 читалось бы «+0.1».
  if (isPercentStat(key)) return t('loadout.stat.percent', { n: `${sign}${num(value * 100)}` });
  return `${sign}${num(value)}`;
};
/** Порядок строк сравнения — тот же, что у полосы статов корабля. */
const STAT_ORDER = ['attack', 'defense', 'hp', 'shield', 'speed', 'shuttleDamage', 'shieldRegen', 'hullRepair', 'fleetHullRepair', 'cargoCapacity', 'radarRange', 'sightRange', 'pointDefense', 'missileDefense', 'radarPulseRange', 'siegeDamage', 'retreatPull', 'salvageBonus', 'mineCharge', 'mineHit', 'cloak', 'heroRespawnCut'];
/**
 * «Было → станет» списком (PVR-6.5): одна разметка на корабль и на улучшение модуля. Прибавка
 * зелёная, потеря красная — цвет несёт смысл, а число рядом дублирует его для тех, кто
 * цвет не различает. `signed` — для вклада самого модуля («+6 → +6.6», как строка «Трюм +6»
 * над ним), чтобы он не путался со статом корабля («5 → 11») в той же карточке.
 */
const deltaHtml = (rows: readonly StatDelta[], signed = false): string =>
  rows.length === 0
    ? ''
    : `<ul class="sz-delta">${rows
        .map(
          (r) =>
            `<li><span>${esc(t(stats[r.key] ?? r.key))}</span><b>${statValue(r.key, r.before, signed)} → ${statValue(r.key, r.after, signed)}</b><em class="${r.diff > 0 ? 'up' : 'down'}">${statValue(r.key, r.diff, true)}</em></li>`,
        )
        .join('')}</ul>`;

/** `n` звёзд подряд; `fresh` — последняя только что получена и вспыхивает (`upgradeFx.ts`). */
const litStars = (n: number, fresh: boolean): string =>
  fresh && n > 0 ? `${'★'.repeat(n - 1)}<em class="sz-new">★</em>` : '★'.repeat(n);

/** Шанс кузни полосой: доля читается глазом раньше, чем цифра (PVR-6.6). Цена стоит
 *  рядом всегда — `EC-2.3`: стоимость видна до того, как хватит Варрантов. */
const oddsHtml = (chance: number, warrants: number): string => {
  const pct = Math.round(chance * 100);
  return `<div class="sz-odds"><p class="sz-forge-odds">${t('sector-zero.forge.chance', { n: pct })} · ${currencyHtml(t('sector-zero.forge.cost', { n: warrants }))}</p><span class="sz-bar" style="--p:${pct}%"></span></div>`;
};

export function initSectorZeroPreparation(h: PreparationHost) {
  const panel = document.getElementById('sz-workshop')!;
  const scroller = document.getElementById('sector-zero')!;
  const home = document.getElementById('sz-home')!;
  let tab: 'ships' | 'heroes' | 'shop' = 'ships';
  let hull = sectorHullIds(h.data).includes('cruiser')
    ? 'cruiser'
    : (sectorHullIds(h.data)[0] ?? '');
  let production=false;
  let heroId = h.progress().selectedHero;
  /** Вкладка страницы героя (PVR-6.25). Переживает смену героя: сравнивая героев, игрок
   *  остаётся в том же разделе. */
  let heroTab: HeroArsenalTab = 'ship';
  /** Во вкладке «Корабли» открыт корабль ЭТОГО героя, а не корпус флота (PVR-6.24). У
   *  каждого героя свой корабль со своим набором — полка «Корабли героев». */
  let shipHero: string | null = null;
  // Просмотр героя не меняет цель в «Кораблях». Отрисовка и установка берут одного капитана.
  const currentCaptain = () => tab === 'heroes' ? heroId : shipHero;
  // Индекс отсека в loadoutBays относится к конкретному кораблю на своей вкладке.
  const selectedBays: Partial<Record<'ships' | 'heroes', number>> = {};
  let shelvesLeft = 0;
  /** Модуль и тип открытого отсека на момент перерисовки: «Заменить» ставит модуль вместо
   *  него, снятие освобождает отсек этого типа. */
  let bayModule: string | null = null;
  let bayType: string | null = null;
  /** Куда перевести отсек после правки, как в окне производства: модуль встал — следующий
   *  пустой отсек (пустых нет — отсек с ним), модуль снят — освободившийся отсек его типа. */
  let focus: { put: string } | { freed: string } | null = null;
  let message = '';
  let offer: StoreOffer | null = null;
  let buying = false;
  function storeButtons(): string {
    if (!h.iap?.offer || !h.deliverPurchase) return '';
    const caption = offer
      ? currencyHtml(t('sector-zero.iap.buy', { n: offer.amount, price: esc(offer.price) }))
      : t('sector-zero.iap.offer');
    return '<div class="sz-shopbar">' + button('store-buy', '', caption, buying) +
      button('store-restore', '', t('sector-zero.iap.restore'), buying) + '</div>';
  }

  async function transact(restore: boolean): Promise<void> {
    const store = h.iap;
    if (buying || watching || !store?.offer || !h.deliverPurchase) return;
    buying = true;
    message = t('sector-zero.iap.wait');
    render();
    try {
      if (!restore && !offer) {
        offer = await store.offer();
        message = offer ? '' : t('sector-zero.iap.failed');
        return;
      }
      const result = restore ? (await store.restore())[0] : await store.purchase(offer!.productId);
      offer = null;
      if (result?.status === 'cancelled') {
        message = t(restore ? 'sector-zero.iap.empty' : 'sector-zero.iap.cancel');
      } else {
        const saved = result?.status === 'ok' && await h.deliverPurchase(result);
        message = t(saved ? 'sector-zero.iap.done' : 'sector-zero.iap.failed');
      }
    } catch {
      message = t('sector-zero.iap.failed');
    } finally {
      buying = false;
      if (!panel.hidden) render();
    }
  }
  /** Отклик на улучшение (`upgradeFx.ts`): живёт ровно одну перерисовку — следующая
   *  (вкладка, другой корпус) не проигрывает вспышку заново. */
  let fx: UpgradeFx | null = null;
  const button = (
    action: string,
    id: string,
    label: string,
    disabled = false,
    selected = false,
  ): string =>
    `<button type="button" data-prep="${action}" data-id="${esc(id)}"${disabled ? ' disabled' : ''}${selected ? ' class="selected"' : ''}>${label}</button>`;

  function ships(p: SectorZeroProgress, embedded = false): string {
    const data = h.data;
    // Корабль героя (PVR-6.24, решение владельца 2026-09-25) — такой же корпус со своим
    // набором, только набор у каждого героя свой, а слотов прибавляют его звёзды. Полка
    // «Корабли героев» показывает корабли ВСЕХ героев отряда (решение владельца 2026-09-26),
    // в забег по-прежнему едет корабль выбранного.
    const context = embedded ? 'heroes' : 'ships';
    const requested = currentCaptain();
    const captainId = requested !== null && p.heroes[requested] ? requested : null;
    const captain = captainId !== null ? p.heroes[captainId] : undefined;
    const onHero = captainId !== null && captain !== undefined;
    const unit = onHero ? sectorHeroShipUnit(captainId, data) : hull;
    const base = data.units[unit];
    if (!base) return '';
    // Слоты корпуса флота — со звёздами корабля (решение владельца 2026-09-26).
    const def = {
      ...base,
      slots: onHero ? sectorHeroShipSlots(captainId, captain, data) : sectorHullSlots(hull, p, data),
    };
    const separate=!!p.production?.[hull];
    const editing=production&&separate&&!onHero;
    const selected = onHero ? (captain.ship ?? []) : editing?p.production![hull]!:(p.loadouts[hull] ?? []);
    // Сравнение — с теми же звёздами и редкостью, что поедут в забег (`prepareSectorZeroRun`):
    // без них карточка показывала бы голый модуль, а в бою он сильнее.
    const statsWith = (mods: string[]) =>
      effectiveStats(
        def,
        {
          modules: mods,
          moduleStars: starsOf(mods, p.stars),
          moduleRarity: rarityOf(mods, p.moduleRarity),
        },
        data,
      );
    const statsNow = statsWith(selected);
    // Корпус выбирают по картинке, а не по слову (PVR-6.6): тот же арт, что в
    // конструкторе основной игры. Нет арта у корпуса — остаётся имя, без пустой рамки.
    const hullTile = (id: string): string =>
      button('hull', id, `${catalogPortraitHtml('u', id, data, 'thumb')}<span>${esc(displayUnit(id))}</span>`, false, !onHero && hull === id);
    // Корабль героя подписан ИМЕНЕМ героя: чей это корабль, видно без тапа.
    const heroTile = (id: string): string =>
      button(
        'hero-ship',
        id,
        `${catalogPortraitHtml('u', sectorHeroShipUnit(id, data), data, 'thumb')}<span>${esc(tData(data.heroes[id]!.name))}</span>`,
        false,
        captainId === id,
      );
    const heroIds = Object.keys(p.heroes).filter((id) => data.heroes[id]);
    // Полки по две в ряд (решение владельца 2026-09-26): корабли и корабли героев, ниже
    // поддержка и шаттлы. Признаки групп — из данных (ROS-SUP-1).
    const groups = splitSupport(sectorHullIds(data), data);
    const shelf = (key: string, tiles: string): string =>
      `<section class="sz-shelf"><p class="sz-tier">${t(key)}</p><div class="sz-picker sz-hulls">${tiles}</div></section>`;
    const hulls =
      `<div class="sz-shelves">` +
      (
        [
          ['yard.tab.ships', groups.line.map(hullTile).join('')],
          ['sector-zero.prep.hero-ships', heroIds.map(heroTile).join('')],
          ['yard.tab.support', groups.support.map(hullTile).join('')],
          ['yard.tab.squads', groups.shuttles.map(hullTile).join('')],
        ] as const
      )
        .filter(([, tiles]) => tiles.length > 0)
        .map(([key, tiles]) => shelf(key, tiles))
        .join('') +
      `</div>`;
    // Отсеки корабля (переделка «Кораблей» по окну производства, заказ владельца 2026-10-11):
    // раскладка — та же, что считает гейт верфи (`loadoutBays`): модуль, которому не хватило
    // слота своего типа, стоит в универсальном. Открыт один отсек, рядом — его модули, как в
    // окне производства (`selectedBay`: выбранный, иначе первый пустой, иначе первый).
    const hullStarred = onHero ? [] : (p.hullStars[hull] ?? []);
    // Слот, только что открытый звездой корабля: плитки за звёзды стоят последними в своём
    // типе, значит новая — последняя плитка этого типа.
    const newSlot = fx?.kind === 'slot' && !onHero && fx.hull === hull ? fx.slot : null;
    const slots: ShipSlots = def.slots;
    const layout = loadoutBays(slots, selected, data).filter((b) => !b.extra);
    if (focus) {
      const to = focus;
      const empty = layout.findIndex((b) => !b.module && ('put' in to || b.type === to.freed));
      const at = 'put' in to && empty < 0 ? layout.findIndex((b) => b.module === to.put) : empty;
      if (at >= 0) selectedBays[context] = at;
      focus = null;
    }
    const sel = selectedBay(layout.map((b) => (b.module ? { moduleId: b.module } : {})), selectedBays[context]);
    const open = layout[sel];
    bayModule = open?.module ?? null;
    bayType = open?.type ?? null;
    // Слоты, открытые звёздами (корабля или героя), — последние в своём типе: отсек типа
    // с номером от числа слотов каталога и дальше куплен. Только что открытый звездой корабля
    // слот — последний отсек своего типа, он один раз вспыхивает.
    const nth: Partial<Record<string, number>> = {};
    const marks = layout.map(({ type }) => {
      const i = (nth[type] = (nth[type] ?? -1) + 1);
      const catalog = type === 'universal' ? Infinity : (base.slots[type] ?? 0);
      return { bonus: i >= catalog, fresh: type === newSlot && i === (slots[type] ?? 0) - 1 };
    });
    // Плитки отсеков — языком окна производства: модуль в цвете своей редкости и с «★N» в
    // углу, пустой отсек — серым типом слота.
    const tiles: (LoadoutSlotView & { fresh?: boolean })[] = layout.map((b, k) => ({
      type: b.type,
      ...(b.module
        ? {
            moduleId: b.module,
            moduleName: data.modules[b.module]!.name,
            rarity: profileRarity(p, b.module, data),
            star: p.stars[b.module] ?? 0,
          }
        : {}),
      ...(marks[k]!.bonus ? { bonus: true as const } : {}),
      ...(marks[k]!.fresh ? { fresh: true } : {}),
    }));
    const portrait = catalogPortraitHtml('u', unit, data);
    const callouts = portrait ? slotCallouts(portraitArt('u', unit, data)?.key, layout) : null;
    const bayAttr = (i: number, sl: { type: string }): string =>
      `data-prep="bay" data-id="${i}" data-slot="${esc(sl.type)}"`;
    const art = callouts
      ? `<div class="cn-art">${portrait}${slotLayerHtml(tiles, callouts, sel, bayAttr)}</div>`
      : portrait;
    // Нет у корпуса арта с точками — отсеки плитками под артом, купленные помечены звездой.
    // У корпусов игрока точек хватает на все слоты (сторож — `slotCallouts.test.ts`).
    const bays = callouts
      ? ''
      : layout
          .map(({ type, module: id }, k) => {
            const star = marks[k]!.bonus ? ' star' : '';
            const fresh = marks[k]!.fresh ? ' sz-fx-new' : '';
            const on = k === sel;
            const kind = t(SLOT_KEY[type] ?? type);
            const grade = id
              ? `<span class="sz-slot-grade r-${profileRarity(p, id, data)}">${t(`rarity.${profileRarity(p, id, data)}`)}${(p.stars[id] ?? 0) > 0 ? ` ${'★'.repeat(p.stars[id]!)}` : ''}</span>`
              : '';
            return `<button type="button" class="sz-slot${id ? ' full' : ''}${star}${fresh}${on ? ' selected' : ''}" ${bayAttr(k, { type })} aria-pressed="${on ? 'true' : 'false'}" title="${esc(kind)}"><i aria-hidden="true">${id ? moduleIcon(id) : (SLOT_ICON[type] ?? '＋')}</i><b>${id ? esc(tData(data.modules[id]!.name)) : t('hero.slot.empty')}</b><span>${kind}</span>${grade}</button>`;
          })
          .join('');
    // Звезда корабля: плитка «+ слот» с выбором типа и ценой (решение владельца 2026-09-26:
    // Варранты, без броска, тип выбирает игрок). Цена видна всегда — `EC-2.3`.
    const starCost = onHero ? null : hullStarCost(hull, p, data);
    const repair=!onHero&&redundantBay(hull,p,data)>=0;
    const addSlot =
      repair||starCost !== null
        ? `<div class="sz-slot sz-slot-add"><b>★ ${t('sector-zero.hull.star', { n: hullStarred.length + (repair?0:1) })}</b><span>${repair?t('kit.repair'):currencyHtml(t('sector-zero.forge.cost', { n: starCost! }))}</span><div class="sz-slot-pick">${SHIP_SLOTS.map((slot) => {
            const ids=extraBay(hull,p,slot,data);
            const name=esc(t(`yard.slot.${slot}`)+' · '+(ids.length?ids.map(id=>tData(data.modules[id]!.name)).join(', '):t('kit.unusable')));
            // Значок, а не слово: три кнопки в ряд умещаются в плитку слота. Имя типа —
            // подсказкой и для диктора.
            return `<button type="button" data-prep="${repair?'repair-bay':'hull-star'}:${slot}" data-id="${esc(hull)}" title="${name}" aria-label="${name}"${!ids.length||(!repair&&p.warrants < starCost!) ? ' disabled' : ''}>${SLOT_ICON[slot] ?? '＋'}</button>`;
          }).join('')}</div></div>`
        : !onHero && hullStarred.length > 0
          ? `<div class="sz-slot sz-slot-add done"><b>★ ${hullStarred.length}</b><span>${t('sector-zero.hull.max', { n: data.sectorZeroStars.hulls.maxSlots })}</span></div>`
          : '';
    // Улучшение живёт в карточке модуля (решение владельца 2026-09-25): надел и тут же
    // прокачал — отдельной вкладки «Мастерская» больше нет.
    const forge = new Map(workshopRows(p, data).map((row) => [row.id, row] as const));
    const fitAction = onHero ? 'fit-hero' : 'fit';
    const spare=p.modules.reduce((n,id)=>n+(profileRarity(p,id,data)==='legendary'?p.moduleCopies[id]??0:0),0);
    const card = (id: string): string => {
      const owned = p.modules.includes(id);
      const fitted = selected.includes(id);
      const fits = canEquip(unit, def, selected, id, data).ok;
      // Отсек занят другим модулем — этот встаёт ВМЕСТО него, как в окне производства.
      const swap = owned && !fitted && bayModule !== null;
      const label = !owned
        ? t('sector-zero.prep.unlock', { n: MODULE_UNLOCK_COST })
        : fitted
          ? t('sector-zero.prep.equipped')
          : swap
            ? t('sector-zero.prep.swap')
            : !fits
              ? t('sector-zero.prep.full')
              : t('sector-zero.prep.equip');
      const head = itemHead(id, p, fx?.kind === 'star' && fx.id === id);
      // Что станет с ЭТИМ корпусом: надетый — если снять, ненадетый — если надеть или
      // поставить вместо модуля отсека. Ставить некуда — сравнивать не с чем, строки нет.
      const after = fitted
        ? selected.filter((m) => m !== id)
        : swap
          ? [...selected.filter((m) => m !== bayModule), id]
          : [...selected, id];
      const compare = fitted || fits || swap ? deltaHtml(statDeltas(statsNow, statsWith(after), STAT_ORDER)) : '';
      const row = owned ? forge.get(id) : undefined;
      // Отклик на улучшение ЭТОГО модуля: звезда, промах кузни или новая редкость.
      const hit =
        (fx?.kind === 'star' || fx?.kind === 'miss' || fx?.kind === 'rarity') && fx.id === id
          ? ` sz-fx-${fx.kind}`
          : '';
      const act = !owned ? 'unlock-module' : swap ? `${fitAction}:swap` : fitAction;
      const off = owned ? !fits && !fitted && !swap : p.research < MODULE_UNLOCK_COST;
      const track=owned&&profileRarity(p,id,data)!=='legendary'?`<details><summary>${t(p.priorityModule===id?'kit.tracked':'kit.priority')} · ${p.moduleCopies[id]??0}/${RARITY_COPIES}</summary><p>${t('kit.priority-hint')}</p>${button('priority',id,t(p.priorityModule===id?'kit.tracked':'kit.priority'),false,p.priorityModule===id)}${spare?button('convert-copy',id,t('kit.exchange',{n:spare})):''}</details>`:'';
      return `<article class="sz-card${head.cls}${fitted ? ' selected' : ''}${hit}">${head.html}<p>${summary(id,p)}</p>${compare}${button(act, id, label, off, fitted)}${row ? upgradeHtml(row,p,base.stats.cargoCapacity??0) : ''}${track}</article>`;
    };
    // Модули ОТКРЫТОГО отсека: его типа (универсальному — всех типов, группами), только то,
    // что встаёт на этот корпус (решение владельца 2026-09-25), без надетых в других отсеках.
    // Модуль отсека — первым: его улучшение под рукой. Порядок групп и редкость —
    // `moduleGroups.ts` (заказ владельца 2026-09-26).
    const ofBay = (id: string): boolean =>
      open !== undefined && (open.type === 'universal' || data.modules[id]?.slot === open.type);
    const pool = sectorModulesFor(unit, selected, data).filter(
      (id) => ofBay(id) && (!selected.includes(id) || id === bayModule),
    );
    const bayGroups = moduleGroups(pool, data, { rarity: (id) => profileRarity(p, id, data) }).map(({ slot, ids }) => ({
      slot,
      ids: bayModule !== null && ids.includes(bayModule) ? [bayModule, ...ids.filter((id) => id !== bayModule)] : ids,
    }));
    const modules = bayGroups
      .map(
        ({ slot, ids }) =>
          (open?.type === 'universal'
            ? `<p class="sz-tier"><i aria-hidden="true">${SLOT_ICON[slot] ?? '＋'}</i>${t(`yard.slot.${slot}`)}</p>`
            : '') + `<div class="sz-cards sz-mods">${ids.map(card).join('')}</div>`,
      )
      .join('');
    // Правило кузни одно на все карточки — строкой над ними (PVR-6.6), чертежи — только когда
    // они есть: без чертежа путь к редкости закрыт, и счёт «0 · 0 · 0» был бы шумом.
    const blueprints = (['unique', 'mythic', 'legendary'] as const).filter((r) => (p.blueprints[r] ?? 0) > 0);
    const forgeNote =
      forge.size > 0
        ? `<p class="sz-sub sz-forge-rule">${t('sector-zero.forge.burn')}</p>${
            blueprints.length
              ? `<p class="sz-blueprints"><b>${t('sector-zero.rarity.blueprints')}</b>${blueprints.map((r) => `<span class="r-${r}">${t(`rarity.${r}`)} ${p.blueprints[r]}</span>`).join('')}</p><p class="sz-sub">${t('sector-zero.rarity.hint', { n: RARITY_COPIES })}</p>`
              : ''
          }`
        : '';
    // Что даст следующая звезда героя кораблю — прямо под заголовком, где видны слоты.
    const nextSlot = onHero ? HERO_SHIP_STAR_SLOTS[captain.level + 1] : undefined;
    const title = onHero
      ? `${t('sector-zero.prep.hero-ship')} · ${esc(tData(data.heroes[captainId]!.name))}`
      : `${esc(displayUnit(hull))}${hullStarred.length ? ` <span class="sz-hull-stars">${litStars(hullStarred.length, newSlot !== null)}</span>` : ''}`;
    // В забег едет корабль ВЫБРАННОГО героя: у чужого корабля об этом сказано прямо.
    const offRun = onHero && captainId !== p.selectedHero ? ` ${t('sector-zero.prep.hero-ship.off-run')}` : '';
    const hint = onHero
      ? `${t('sector-zero.prep.hero-ship.hint')}${nextSlot ? ` ${t('sector-zero.prep.hero-ship.next', { n: captain.level + 1, slot: t(`yard.slot.${nextSlot}`).toLocaleLowerCase() })}` : ''}${offRun}`
      : t('sector-zero.prep.ship-hint');
    let presets='';
    if(!onHero){
      const start=h.start();
      const count=Object.values(start.fleets).filter(f=>f.owner==='p1').flatMap(f=>f.units).filter(s=>s.unit===hull).reduce((a,s)=>a+s.count,0);
      const cost={...matchUnitCost(start,base)};
      const surcharge=matchCost(start,loadoutCost(p.production?.[hull]??selected,data));
      for(const [key,n] of Object.entries(surcharge))cost[key]=(cost[key]??0)+n;
      presets=`<div class="sz-kits">${button('kit','start',t('kit.start'),false,!editing)}${button('kit','yard',t('kit.yard'),false,editing)}${separate?button('link-kit',hull,t('kit.link')):''}</div><p class="sz-sub">${t('kit.start-count',{n:count})} · ${t('kit.cost')}<br>${costText(cost)}${costText(surcharge)?'<br><small>'+esc(t('kit.extra'))+' · '+costText(surcharge)+'</small>':''}</p>`;
      if(repair||starCost!==null){
        const preview=SHIP_SLOTS.map(slot=>{
          const ids=extraBay(hull,p,slot,data);
          return `<p><b>${esc(t('yard.slot.'+slot))}</b> · ${ids.length?ids.map(id=>esc(tData(data.modules[id]!.name))).join(', '):esc(t('kit.unusable'))}</p>`;
        });
        presets+=`<details class="sz-bay-preview"><summary>${esc(t('kit.bays'))}</summary>${preview.join('')}</details>`;
      }
    }
    const ship =
      `<div class="sz-ship">${art}<h2>${title}</h2>${presets}${onHero||!separate?`<p class="sz-sub">${hint}</p>`:''}` +
      `<div class="sz-stats">${['attack', 'defense', 'hp', 'shield', 'speed'].map((key) => `<span>${esc(t(stats[key]!))}<b>${num(statsNow[key] ?? 0)}</b></span>`).join('')}</div>` +
      `${unitDamageHtml(unitDamageProfile(base, statsNow))}${bays || addSlot ? `<div class="sz-slots">${bays}${addSlot}</div>` : ''}</div>`;
    // Колонка открытого отсека: что в нём, «Снять» и модули его типа.
    const bayHead = open
      ? `<div class="sz-bayhead"><p class="sz-tier"><i aria-hidden="true">${SLOT_ICON[open.type] ?? '＋'}</i>${t('yard.modules.for-slot', { s: t(SLOT_KEY[open.type] ?? open.type) })}</p>${bayModule !== null ? button(fitAction, bayModule, t('yard.module.take-off')) : ''}</div>`
      : '';
    const column = open
      ? `<div class="sz-baycol">${bayHead}${forgeNote}${modules || `<p class="sz-sub">${t('yard.modules.none')}</p>`}</div>`
      : '';
    // Раскладка как у окна производства: на ПК три колонки — корпуса, корабль, модули
    // отсека; на телефоне одна в том же порядке, корпуса — одной лентой.
    return `<div class="sz-yard"><div class="sz-grid${embedded ? ' ha-ship-grid' : ''}${column ? ' sz-g3' : ''}">${embedded ? '' : hulls}${ship}${column}</div></div>`;
  }

  /**
   * Шапка карточки ПРЕДМЕТА — одна на подготовку, Мастерскую и Магазин (PVR-6.4): слот,
   * ступень редкости и звёзды. Цвет рамки карточки задаёт класс `r-<редкость>`, звёзды —
   * символами, а не картинкой: самодостаточному HTML лишний ассет ни к чему. Число звёзд
   * дублируется для экранного диктора, иначе ряд значков он прочитал бы как мусор.
   * `fresh` — последняя звезда только что выкована и вспыхивает (`upgradeFx.ts`).
   */
  const costText=(cost:Record<string,number>)=>Object.entries(cost).filter(([,n])=>n>0).map(([k,n])=>esc(t('data.'+k))+' '+n).join(' · ');
  function summary(id:string,p:SectorZeroProgress){
    const info=moduleReadout(id,h.data,p.stars[id],profileRarity(p,id,h.data));
    return esc(info.effect)+(info.charge?'<br>'+costText(info.charge):'');
  }
  const itemHead = (id: string, p: SectorZeroProgress, fresh = false): { cls: string; html: string } => {
    const module = h.data.modules[id]!;
    // Ступень — из профиля (поднятая за чертёж и дубли, SZE-5.2), потолок звёзд — от неё.
    const rarity = profileRarity(p, id, h.data);
    const cap = moduleLadder(forgeLadderOf(h.data), rarity).cap;
    const { lit, empty } = starRow(p.stars[id] ?? 0, cap);
    const stars =
      cap > 0
        ? `<div class="sz-stars" role="img" aria-label="${esc(t('sector-zero.forge.stars', { n: lit, cap }))}"><span class="lit">${litStars(lit, fresh)}</span>${'★'.repeat(empty)}</div>`
        : '';
    return {
      cls: ` sz-item r-${rarity}`,
      html: `<div class="sz-card-type"><span>${t(`yard.slot.${module.slot}`)}</span><span class="sz-rarity">${t(`rarity.${rarity}`)}</span></div><h3><button type="button" class="sz-info" data-info="${esc(id)}">${esc(tData(module.name))} ⓘ</button></h3>${stars}`,
    };
  };

  /**
   * Блок «Улучшение ★» в карточке ОТКРЫТОГО модуля (решение владельца 2026-09-25: Мастерская
   * живёт в «Кораблях»). Шанс и цена стоят ВСЕГДА, даже когда нажать нельзя: `EC-2.3`
   * требует, чтобы игрок понимал стоимость до того, как сможет заплатить. Поток осколков —
   * только там, где у ступени ЕСТЬ потолок попыток: на гарантированной копить нечего.
   * Редкость — только с чертежом следующей ступени (`rarityOffered`).
   */
  const upgradeHtml = (row: WorkshopRow, p: SectorZeroProgress,baseCargo:number): string => {
    const label = row.can
      ? currencyHtml(t('sector-zero.forge.price', { n: row.warrants }))
      : row.reason === 'E_FORGE_NOT_ENOUGH'
        ? t('sector-zero.forge.poor')
        : t('sector-zero.forge.cap');
    const shards =
      row.next && row.pity > 0
        ? `<p class="sz-forge-shards">${t('sector-zero.forge.shards', { n: row.shards, cap: row.pity })}${row.shards >= row.pity - 1 ? ` · ${t('sector-zero.forge.sure')}` : ''}</p>`
        : '';
    const delta=()=>{
      if(!row.next)return '';
      const before={...row.now},after={...row.next};
      const rocket=h.data.modules[row.id]?.rocketMine;
      if(rocket){
        before.attack=rocket.damage*moduleStarMultiplier(row.star,h.data);
        after.attack=rocket.damage*moduleStarMultiplier(row.star+1,h.data);
      }
      let next='';
      if(before.cargoCapacity!==undefined){
        before.cargoCapacity=Math.round(baseCargo+before.cargoCapacity);
        after.cargoCapacity=Math.round(baseCargo+after.cargoCapacity!);
        if(before.cargoCapacity===after.cargoCapacity){
          let at=row.star+2;
          for(;at<=row.cap;at++){
            const c=contribution(row.id,at,h.data,profileRarity(p,row.id,h.data)).cargoCapacity!;
            if(Math.round(baseCargo+c)>before.cargoCapacity)break;
          }
          next=`<p>${t('loadout.stat.cargo')} ${before.cargoCapacity} → ${after.cargoCapacity}${at<=row.cap?' · '+t('kit.next',{n:at}):''}</p>`;
        }
      }
      return next+deltaHtml(statDeltas(before,after,STAT_ORDER),false);
    };
    const star = row.next
      ? `${oddsHtml(row.chance, row.warrants)}${delta()}${moduleCycleChips(h.data.modules[row.id]!, h.data, row.star, row.star + 1).map(line => `<small>${esc(line)}</small>`).join('')}${shards}${button('forge', row.id, label, !row.can)}`
      : `<p class="sz-forge-gain">${t('sector-zero.forge.cap')}</p>`;
    const rarity = rarityOffered(p, row.id, h.data) ? rarityHtml(row, p) : '';
    return `<div class="sz-upgrade"><p class="sz-upgrade-title">${t('sector-zero.forge.title')}</p>${star}${rarity}</div>`;
  };

  /**
   * Блок редкости в карточке модуля (SZE-5.4): до какой ступени поднять, какой
   * параметр она даст (числом, с учётом звёзд) и чего не хватает — «чертёж 1/1 · дубли
   * 2/3». Встаёт только с чертежом на руках (`rarityOffered`).
   */
  const rarityHtml = (row: { id: string; star: number; now: Record<string, number> }, p: SectorZeroProgress): string => {
    const check = raiseCheck(p, row.id, h.data);
    if (!check.to) return '';
    const gain = deltaHtml(statDeltas(row.now, contribution(row.id, row.star, h.data, check.to), STAT_ORDER), true)
      +(check.to==='legendary'&&special[row.id]?`<p>★ ${esc(t(special[row.id]!))}</p>`:'');
    const need = t('sector-zero.rarity.need', {
      b: Math.min(check.blueprints, 1),
      c: Math.min(check.copies, RARITY_COPIES),
      m: RARITY_COPIES,
    });
    return (
      `<div class="sz-rarity-up r-${check.to}"><p><b>${t('sector-zero.rarity.to', { r: t(`rarity.${check.to}`) })}</b></p>${gain}` +
      `<p class="sz-need">${need}</p>${button('raise-rarity', row.id, t('sector-zero.rarity.raise'), !check.can)}</div>`
    );
  };

  const PAY_LABEL: Record<PayKind, string> = {
    warrants: 'sector-zero.shop.pay.warrants',
    sovereigns: 'sector-zero.shop.pay.sovereigns',
    ad: 'sector-zero.shop.pay.ad',
  };

  function shop(p: SectorZeroProgress): string {
    const rows = shopRows(p, h.data, h.platform);
    // Витрины нет в каталоге вовсе — магазин выключен данными. Раскупленный прилавок — другое:
    // кнопки роликов остаются, а вместо карточек — «приходите завтра».
    if (Object.keys(h.data.sectorZeroShop.offers).length === 0)
      return `<p class="sz-sub">${t('sector-zero.shop.empty')}</p>`;
    const featured = featuredOffer(rows, h.data);
    const cards = rows
      .map((row) => {
        const title =
          row.kind === 'module'
            ? esc(tData(h.data.modules[row.grants]?.name ?? row.grants))
            : row.kind === 'blueprint'
              ? t('sector-zero.shop.blueprint', { r: t(`rarity.${row.grants}`) })
              : row.kind === 'hero-tokens'
                ? t('sector-zero.shop.tokens', { name: esc(tData(h.data.heroes[row.grants]?.name ?? row.grants)), n: row.amount })
                : t(`sector-zero.shop.grants.${row.grants}`, { n: row.amount });
        const what =
          row.kind === 'resource' ? '' : `<div class="sz-card-type">${t(`sector-zero.shop.grants.${row.kind}`)}</div>`;
        // Что товар ДАЁТ — одной строкой (PVR-6.7): у модуля — его статы. Ресурс говорит за
        // себя заголовком «+12 данных».
        const gives =
          row.kind === 'module'
            ? summary(row.grants,p) +
              // Открытый модуль приходит дублем — материалом для редкости (SZE-5.3).
              (row.owned ? ` · ${t('sector-zero.shop.duplicate')}` : '')
            : row.kind === 'blueprint'
              ? t('sector-zero.shop.blueprint.gives', { n: RARITY_COPIES })
            : row.kind === 'hero-tokens' && heroTokenGoal(p, row.grants, h.data) !== null
              ? t('sector-zero.academy.tokens', { n: p.heroTokens[row.grants] ?? 0, goal: heroTokenGoal(p, row.grants, h.data)! })
              : '';
        // Значок у товаров без арта: ресурс — фишкой своей валюты.
        const glyph =
          row.kind === 'module'
            ? ''
            : `<span class="sz-glyph sz-glyph-${row.kind === 'blueprint' ? `blueprint r-${esc(row.grants)}` : row.kind === 'hero-tokens' ? 'tokens' : esc(row.grants)}" aria-hidden="true">${row.kind === 'blueprint' ? '📐' : row.kind === 'hero-tokens' ? '★' : row.grants === 'warrants' ? currencyIcon('warrants') : '◇'}</span>`;
        // Способ, которого НЕТ У ПЛОЩАДКИ, не рисуется вовсе — это прямое требование
        // `platform-adapters.md` («если `rewardedAds === false`, кнопка не показывается»),
        // а не экономия места. Погашенная кнопка «за рекламу» там, где рекламы не бывает,
        // обещает игроку механику, которой у него не будет никогда.
        const offered = row.prices.filter((price) => price.available);
        // купить нечем ни одним способом — не показываем
        if (offered.length === 0) return { star: false, card: '' };
        // Цена остаётся видимой даже у погашенной кнопки (не хватает денег, узел закрыт):
        // `EC-2.3` требует понимать стоимость до того, как сможешь заплатить.
        const buttons = offered
          .map((price) =>
            button(`buy:${price.kind}`, row.id, currencyHtml(t(PAY_LABEL[price.kind], { n: price.amount })), !price.can),
          )
          .join('');
        // Подпись — только когда купить нельзя НИЧЕМ из показанного: иначе она висела бы
        // над живой кнопкой и объясняла не то, на что игрок смотрит.
        const blocked = offered.every((price) => !price.can) ? offered[0]!.reason : null;
        const tokensLot = row.kind === 'hero-tokens';
        const note =
          blocked === 'E_SHOP_OWNED' || blocked === 'E_SHOP_LOCKED'
            ? `<p class="sz-sub">${t(
                blocked === 'E_SHOP_OWNED'
                  ? tokensLot ? 'sector-zero.shop.tokens.max' : 'sector-zero.shop.owned'
                  : tokensLot ? 'sector-zero.shop.tokens.locked' : 'sector-zero.shop.locked',
              )}</p>`
            : '';
        // Модуль в витрине — та же карточка предмета, что в подготовке и Мастерской (PVR-6.4).
        const head =
          row.kind === 'module' && h.data.modules[row.grants] ? itemHead(row.grants, p) : null;
        const star = row.id === featured;
        const card = `<article class="sz-card sz-offer${head?.cls ?? ''}${row.owned ? ' selected' : ''}${star ? ' sz-featured' : ''}">${star ? `<span class="sz-ribbon">${t('sector-zero.shop.featured')}</span>` : ''}${glyph}${head ? head.html : `${what}<h3>${title}</h3>`}${gives ? `<p>${gives}</p>` : ''}${note}${buttons}</article>`;
        return { star, card };
      })
      // Главное предложение — первым и шире остальных (`featuredOffer`, PVR-6.7).
      .sort((a, b) => Number(b.star) - Number(a.star))
      .map((offer) => offer.card)
      .join('');
    // Обновление витрины за ролик (`SZE-3.4`): нет рекламы у площадки — кнопки нет вовсе;
    // сегодняшнее потрачено — погашена, но видна: возможность вернётся завтра.
    const refresh = shopRefresh(p, h.platform);
    const refreshButton =
      refresh === 'hidden'
        ? ''
        : button(
            'refresh-shop',
            '',
            t(refresh === 'ready' ? 'sector-zero.shop.refresh' : 'sector-zero.shop.refresh.used'),
            refresh !== 'ready',
          );
    // Суверены за ролик (`SZE-3.5`): те же правила — нет рекламы или кран выключен
    // данными — кнопки нет; попытки на сегодня кончились — погашена, но видна.
    const tap = adSovereigns(p, h.data, h.platform);
    const tapButton =
      tap.state === 'hidden'
        ? ''
        : button(
            'ad-sovereigns',
            '',
            tap.state === 'ready'
              ? currencyHtml(t('sector-zero.shop.ad-sovereigns', { n: tap.amount, left: tap.left }))
              : t('sector-zero.shop.ad-sovereigns.used'),
            tap.state !== 'ready',
          );
    return `${storeButtons()}<p class="sz-sub">${t('sector-zero.shop.hint')}</p>${refreshButton || tapButton ? `<div class="sz-shopbar">${refreshButton}${tapButton}</div>` : ''}${rows.length ? `<div class="sz-cards sz-shelf">${cards}</div>` : `<p class="sz-sub">${t('sector-zero.shop.sold-out')}</p>`}`;
  }

  /** Герб героя — первая буква имени в ромбе: запас для героя без портрета. */
  function render(): void {
    const p = h.progress();
    const active = document.activeElement as HTMLElement | null;
    const focusAction = active?.dataset.prep;
    const focusId = active?.dataset.id;
    // Лента корпусов на телефоне прокручивается вбок: перерисовка не возвращает её в начало,
    // иначе выбранный корабль справа уезжал бы за край после каждого нажатия.
    shelvesLeft = panel.querySelector('.sz-shelves')?.scrollLeft ?? shelvesLeft;
    // Двойная награда за забег (`YAG-3.2`) — рядом с самой наградой, и на кнопке видно,
    // СКОЛЬКО придёт (п. 4.5.1: и что будет реклама, и что игрок получит).
    const twice = doubleReward(p, h.platform);
    const doubleButton =
      twice.state === 'ready'
        ? button(
            'double-reward',
            '',
            currencyHtml(t('sector-zero.prep.double', { n: twice.research, m: twice.warrants })),
          )
        : '';
    const tabButton = (id: typeof tab, icon: string, key: string): string =>
      button('tab', id, `<i aria-hidden="true">${icon}</i><span>${t(key)}</span>`, false, tab === id);
    // Шапка: «назад», одна строка подсказки (PVR-6.6: меньше абзацев), вкладки с иконкой —
    // на телефоне в ряд, без переполнения (Мастерская — в «Кораблях»). Кошелёк прилипает к
    // верху ВМЕСТЕ с вкладками (замечание владельца 2026-09-25: «прокрутил вниз и не вижу,
    // сколько у меня ресурсов для прокачки»): цена стоит у кнопки внизу, а запас — всегда на виду.
    panel.innerHTML = `<div class="sz-workhead">${button('back', '', t('sector-zero.prep.back'))}</div><h1>${t('sector-zero.prep')}</h1><p class="sz-sub">${t('sector-zero.prep.hint')} <span class="sz-reward">${p.lastReward ? `${t('sector-zero.prep.reward', { n: p.lastReward })} · ${currencyHtml(t('sector-zero.prep.warrants', { n: lastRunWarrants(p) }))}` : t('sector-zero.prep.earn')}</span></p>${doubleButton}<div class="sz-stick"><div class="sz-purse"><b class="sz-cur sz-cur-data">${t('sector-zero.prep.research', { n: p.research })}</b><b class="sz-cur sz-cur-warrants">${currencyHtml(t('sector-zero.forge.warrants', { n: p.warrants }))}</b>${h.platform.sovereigns ? `<b class="sz-cur sz-cur-sovereigns">${currencyHtml(t('sector-zero.shop.sovereigns', { n: p.sovereigns }))}</b>` : ''}</div><div class="sz-tabs">${tabButton('ships', '⬡', 'sector-zero.prep.modules')}${tabButton('shop', '◈', 'sector-zero.prep.shop')}${tabButton('heroes', '✦', 'sector-zero.prep.heroes')}</div></div><div id="sz-prep-status" role="status" aria-live="polite">${currencyHtml(message)}</div>${tab === 'ships' ? ships(p) : tab === 'shop' ? shop(p) : sectorHeroArsenalHtml(p, h.data, { heroId, tab: heroTab, fx }, () => ships(p, true))}`;
    fx = null; // отклик отыгран — следующая перерисовка его не повторит
    const shelves = panel.querySelector('.sz-shelves');
    if (shelves) shelves.scrollLeft = shelvesLeft;
    // Preserve keyboard position after a purchase or fit without interpolating an id
    // from external storage into a selector.
    if (focusAction)
      for (const el of panel.querySelectorAll<HTMLButtonElement>('[data-prep]')) {
        if (el.dataset.prep === focusAction && el.dataset.id === focusId && !el.disabled) {
          el.focus({ preventScroll: true });
          break;
        }
      }
  }
  const close = (): void => {
    panel.hidden = true;
    home.hidden = false;
    document.getElementById('sz-prep')?.focus({ preventScroll: true });
  };
  /**
   * Ролик по нажатию, потом действие — единственный путь к рекламе на этом экране
   * (`YAG-3.2`). Порядок жёсткий: сперва подтверждённый показ, потом выдача; не досмотрел
   * или рекламы нет — действие не зовётся, попытка не тратится и ничего не списано.
   * Сломавшийся адаптер (отклонённый промис) читается как «рекламы нет» — fail-secure:
   * исключение в SDK площадки не должно превращаться в бесплатную награду.
   */
  /** Ролик уже идёт (AUD-25): второе нажатие до его исхода — не второй ролик. Кнопки
   *  кошелька и итогов держат то же правило своим флагом. */
  let watching = false;
  const viaAd = (
    placement: AdPlacement,
    onWatched: () => string,
    props?: Record<string, string>,
  ): void => {
    if (watching || buying) return;
    watching = true;
    const settle = (status: AdOutcome): void => {
      watching = false;
      message = status === 'ok' ? onWatched() : t(adRefusalKey(status));
      render();
    };
    void h.watchAd(placement, props).then(settle, () => settle('unavailable'));
  };

  panel.addEventListener('click', (event) => {
    const info=(event.target as Element).closest<HTMLButtonElement>('[data-info]')?.dataset.info;
    if(info&&h.data.modules[info]){
      const dialog=document.createElement('dialog');
      const p=h.progress(),m=h.data.modules[info]!;
      const details=moduleReadout(info,h.data,p.stars[info],profileRarity(p,info,h.data));
      const ability=details.ability?`<p class="sz-mechanic">${esc(details.ability)}</p>`:'';
      const text=details.description;
      dialog.className='sz-detail';
      dialog.innerHTML=`<h2>${esc(tData(m.name))}</h2><p>${summary(info,p)}</p>${text?'<p>'+esc(text)+'</p>':''}${details.cycles.map(x=>'<p>'+esc(x)+'</p>').join('')}${ability}<form method="dialog"><button>${t('codex.close')}</button></form>`;
      panel.append(dialog);
      dialog.onclose=()=>dialog.remove();
      dialog.showModal();
      return;
    }
    const target = (event.target as Element).closest<HTMLButtonElement>('[data-prep]');
    if (!target || target.disabled) return;
    const kind = target.dataset.prep;
    const id = target.dataset.id ?? '';
    message = '';
    if(kind==='kit'||kind==='link-kit'){
      if(kind==='link-kit'||(id==='yard'&&!h.progress().production?.[hull]))h.change({kind:'link-kit',hull});
      production=id==='yard';
      delete selectedBays.ships;
      render();
      return;
    }
    if(kind==='priority'||kind==='convert-copy'){
      h.change({kind,id});render();return;
    }
    if(kind?.startsWith('repair-bay:')){
      h.change({kind:'repair-bay',hull,slot:kind.split(':')[1] as ShipSlot});render();return;
    }
    if (kind === 'store-buy' || kind === 'store-restore') {
      detach('RuStore', transact(kind === 'store-restore'));
      return;
    }
    if (kind === 'back') {
      close();
      return;
    }
    if (kind === 'tab') {
      // Вкладки делят один скроллер. После длинного списка модулей покажем начало новой.
      if (id !== tab) scroller.scrollTop = 0;
      tab = id === 'heroes' ? 'heroes' : id === 'shop' ? 'shop' : 'ships';
    } else if (kind === 'hull') {
      hull = id;
      production=false;
      shipHero = null;
      delete selectedBays.ships;
    } else if (kind === 'hero-ship') {
      shipHero = id;
      delete selectedBays.ships;
    } else if (kind === 'bay' && tab !== 'shop') selectedBays[tab] = Number(id);
    else if (kind === 'hero') {
      heroId = id;
      delete selectedBays.heroes;
    } else if (kind === 'hero-tab') heroTab = id === 'ship' ? 'ship' : id === 'stars' ? 'stars' : 'battle';
    else {
      let action: SectorProgressAction | null = null;
      if (kind === 'double-reward') {
        viaAd('run.double', () => {
          const { research, warrants } = doubleReward(h.progress(), h.platform);
          return h.change({ kind: 'double-reward' })
            ? t('sector-zero.prep.doubled', { n: research, m: warrants })
            : t('sector-zero.prep.unavailable');
        });
        return;
      }
      if (kind === 'ad-sovereigns') {
        // Сутки сверяются перед начислением — лимит считается по сегодняшним, а не
        // вчерашним.
        viaAd('shop.sovereigns', () => {
          h.sync();
          const amount = h.data.sectorZeroShop.adSovereigns.amount;
          return h.change({ kind: 'ad-sovereigns' })
            ? t('sector-zero.shop.ad-sovereigns.got', { n: amount })
            : t('sector-zero.prep.unavailable');
        });
        return;
      }
      if (kind === 'refresh-shop') {
        // Сутки сверяются ПЕРЕД действием: иначе ролик, досмотренный после полуночи,
        // обновил бы уже вчерашнюю витрину.
        viaAd('shop.refresh', () => {
          h.sync();
          return t(
            h.change({ kind: 'refresh-shop' })
              ? 'sector-zero.shop.refreshed'
              : 'sector-zero.prep.unavailable',
          );
        });
        return;
      }
      if (kind?.startsWith('buy:')) {
        const pay = kind.slice(4) as PayKind;
        if (pay === 'ad') {
          viaAd(
            'shop.lot',
            () =>
              t(
                h.change({ kind: 'buy', id, pay })
                  ? 'sector-zero.shop.bought'
                  : 'sector-zero.prep.unavailable',
              ),
            { lot: id },
          );
          return;
        }
        message = t(h.change({ kind: 'buy', id, pay }) ? 'sector-zero.shop.bought' : 'sector-zero.prep.unavailable');
        render();
        return;
      }
      if (kind === 'forge') {
        // Исход читаем по ПРОФИЛЮ (`upgradeFx.ts`), а не по «удалось ли изменить профиль»:
        // неудачная попытка тоже меняет профиль (сгорели Варранты, вырос счётчик), и по
        // успеху вызова их было бы не отличить. Никакой «почти удачи» — ровно два сообщения.
        const before = h.progress();
        if (h.change({ kind, id })) {
          fx = upgradeFx({ kind, id }, before, h.progress(), h.data);
          message =
            fx?.kind === 'star'
              ? t('sector-zero.forge.won', { n: fx.star })
              : t('sector-zero.forge.lost');
        } else message = t('sector-zero.prep.unavailable');
        render();
        return;
      }
      if (kind === 'raise-rarity') {
        const before = h.progress();
        const ok = h.change({ kind, id });
        if (ok) fx = upgradeFx({ kind, id }, before, h.progress(), h.data);
        message = ok
          ? t('sector-zero.rarity.raised', { r: t(`rarity.${profileRarity(h.progress(), id, h.data)}`) })
          : t('sector-zero.prep.unavailable');
        render();
        return;
      }
      // «Заменить» (`fit:swap`) ставит модуль на место модуля открытого отсека.
      const replace = kind?.endsWith(':swap') && bayModule !== null ? { replace: bayModule } : {};
      if (kind === 'fit' || kind === 'fit:swap') action = { kind: 'fit', hull, id, production:production&&!!h.progress().production?.[hull],...replace };
      else if (kind === 'fit-hero' || kind === 'fit-hero:swap') {
        const hero = currentCaptain();
        if (hero !== null) action = { kind: 'fit-hero', hero, id, ...replace };
      } else if (kind?.startsWith('hull-star:'))
        action = { kind: 'hull-star', hull: id, slot: kind.slice('hull-star:'.length) as ShipSlot };
      else if (kind === 'ability') action = { kind, hero: heroId, id };
      else if (
        kind === 'unlock-module' ||
        kind === 'unlock-hero' ||
        kind === 'select-hero' ||
        kind === 'upgrade-hero'
      )
        action = { kind, id };
      if (action) {
        // Звезда корабля и звезда героя — тоже улучшения: отклик решает `upgradeFx`, для
        // «надеть» и «открыть» он пуст.
        const before = h.progress();
        const ok = h.change(action);
        if (ok) fx = upgradeFx(action, before, h.progress(), h.data);
        if (ok && (action.kind === 'fit' || action.kind === 'fit-hero')) {
          const now = h.progress();
          const fitted =
            action.kind === 'fit' ? ((action.production?now.production:now.loadouts)?.[action.hull]??[]) : (now.heroes[action.hero]?.ship ?? []);
          focus = fitted.includes(action.id) ? { put: action.id } : bayType !== null ? { freed: bayType } : null;
        }
        message = t(ok ? 'sector-zero.prep.saved' : 'sector-zero.prep.unavailable');
      }
    }
    render();
  });
  return {
    open: (selection?: { hero: string }): void => {
      h.sync();
      heroId = selection && h.data.heroes[selection.hero] && !h.data.heroes[selection.hero]!.boss ? selection.hero : h.progress().selectedHero;
      delete selectedBays.heroes;
      if (selection) { tab = 'heroes'; heroTab = 'ship'; }
      scroller.scrollTop = 0;
      message = '';
      home.hidden = true;
      panel.hidden = false;
      render();
      panel.querySelector<HTMLButtonElement>('[data-prep="back"]')?.focus({ preventScroll: true });
    },
    close,
    isOpen: (): boolean => !panel.hidden,
  };
}
