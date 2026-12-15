import { comparisonHtml, resourceComparisonHtml } from './productionComparison';
/**
 * Object dossiers + the build/unit codex (REFM-4).
 *
 * Two neighbouring screens over the same corpus, so they move as one brick:
 *  - **dossiers** — the hover/tap blurbs behind every `data-desc` tag in the side
 *    panel (`"b:<id>:<lvl>"` buildings, `"u:<id>"` units, `"c:…"` construction
 *    orders, `stat:`/`tab:`/`res:` chrome). Lore + LIVE numbers, the numbers wrapped
 *    in `<em class="hl">`.
 *  - **codex** — the full-info card a tile opens (`codexHtml`), which reuses the
 *    dossier body as its description.
 *
 * When you add a new buildable or unit, add its case here too — the panel wires the
 * hover up from the `data-desc` tag alone.
 *
 * Shape (see the REFM method note in docs/backlog.md): `main.ts` has no export
 * surface, so a screen module takes its host dependencies EXPLICITLY. Everything
 * that only needs the catalogue is a plain exported function; the three renderers
 * that read live match state come out of `createDossiers(host)`.
 */
import {
  BASE_BUILDING_DEFENSE,
  DEVELOPMENT_COST_PER_POINT,
  INTEGRATION_HOURS,
  INTEGRATION_START_OUTPUT,
  MITIGATION_CAP,
  buildingLevel,
  buildingMaxLevel,
  matchCost,
  matchUnitCost,
  matchBuildingHours,
  matchUnitHours,
  thresholdRamp,
  signatureSize,
  UNCONTROLLED_OUTPUT,
  unitTier,
  type GameState,
} from '../../packages/shared-core/src/index';
// Straight from the source modules, not through the `game.ts` barrel — same as
// `game.ts` itself sources them, and it keeps this module off the façade.
import { data } from './gameData';
import { controlLimitOf } from './economy';
import { HOUR } from './time';
import { t, tData } from '../../localization/runtime';
import { GLOSSARY } from './codexIndex';
import { termBody, termPlain, termTextHtml } from './termTip';
import {
  esc,
  hl,
  round1,
  cost,
  displayUnit,
  flowPer,
  flowRate,
  flowWord,
  fmtEta,
  fmtHrs,
  resChip,
  resLine,
} from './format';
import { BUILD_ICON, unitIcon, unitIconHtml } from './icons';
import { catalogPortraitHtml } from './shipArt';
import { unitDamageHtml } from './unitDamageView';
import { unitDamageProfile } from '../../decisions/unitDamage';
import type { ActiveBuild, BuildKind, BuildLane, QueuedBuild } from './buildQueue';

/** A dossier card: the object's name plus an HTML body (live numbers highlighted). */
export interface Dossier {
  name: string;
  body: string;
}

function signatureLabel(strength: number): string {
  const size = signatureSize(strength);
  return size === 'L' ? t('codex.signature.high') : size === 'M' ? t('codex.signature.medium') : t('codex.signature.low');
}

function radarDetects(level: number): string {
  return level >= 3 ? t('codex.radar.all') : level >= 2 ? t('codex.radar.medium-plus') : t('codex.radar.high-only');
}

/** What the dossiers need from the live match screen. */
export interface DossierHost {
  /** The current match state (read fresh on every call — it is replaced, not mutated). */
  state(): GameState;
  /** Whose treasury prices are checked against — the player you are. The codex card
   *  marks each unaffordable resource with its exact deficit (cost(bag, have)). */
  me(): string;
  /** PC layout? The desktop tooltip shows the name alone; mobile keeps a filler line. */
  pcUi(): boolean;
  /** Your side's colour, for the unit silhouettes in codex cards. */
  youColor(): string;
  /** Ждущие заказы полосы, в порядке очереди (с BLD-1 очередь ядровая — хост
   *  переводит её в этот словарь). */
  queuedOrders(planetId: string, lane: BuildLane): QueuedBuild[];
  activeConstruction(planetId: string, lane: BuildLane): ActiveBuild | null;
  progressPct(active: ActiveBuild): number;
  /** Показывать ли очки победы: в забеге Sector Zero их нет (`victoryPointsShown`). */
  victoryPoints(): boolean;
}

/** Доля защиты мира без знака («45%»): текст сам говорит, что урон МЕНЬШЕ. */
const share = (n: number): string => `${Math.round(n * 100)}%`;
/** Доли крепости по уровням из данных — «15/30/45%». */
function fortShares(): string {
  const fort = data.buildings.fort;
  if (!fort) return '';
  const levels = Array.from({ length: buildingMaxLevel(fort) }, (_, i) => buildingLevel(fort, i + 1));
  return `${levels.map((lv) => Math.round(lv.defenseBonus * 100)).join('/')}%`;
}

export function buildingDossier(id: string, level: number): Dossier | null {
  const def = data.buildings[id];
  if (!def) return null;
  const lv = buildingLevel(def, Math.max(1, level));
  const pct = (n: number) => `+${Math.round(n * 100)}%`;
  // Выработка в прозе — в единице игрока («в час» / «в сутки»), как в баре и таблице.
  const out = (n: number | undefined) => hl(round1(flowRate(n ?? 0)));
  const per = flowWord();
  const metal = lv.produces.metal;
  const credits = lv.produces.credits;
  const name = tData(def.name);
  switch (id) {
    case 'mine':
      return {
        name,
        body: t('dossier.building.mine', { m: out(metal), per }),
      };
    case 'refinery':
      return {
        name,
        body: t('dossier.building.refinery', { c: out(credits), per }),
      };
    case 'barracks':
      return {
        name,
        body: t('dossier.building.barracks', { hp: hl(lv.hp) }),
      };
    case 'radar':
      return {
        name,
        body: t('dossier.building.radar', { r: hl(lv.radarRange ?? 0), lv: hl(lv.radarLevel), s: radarDetects(lv.radarLevel) }),
      };
    case 'fort':
      return {
        name,
        body: t('dossier.building.fort', {
          d: hl(share(lv.defenseBonus ?? 0)),
          hp: hl(lv.hp),
          b: hl(share(BASE_BUILDING_DEFENSE)),
          cap: hl(share(MITIGATION_CAP)),
        }),
      };
    case 'starfort':
      return {
        name,
        body: t('dossier.building.starfort', {
          hp: hl(lv.hp),
          aa: hl(lv.aaDamage ?? 0),
          pd: hl(lv.pointDefense ?? 0),
          d: hl(share(lv.defenseBonus ?? 0)),
        }),
      };
    case 'orbital_aa':
      return {
        name,
        body: t('dossier.building.orbital-aa', { dmg: hl(lv.aaDamage ?? 0) }),
      };
    case 'zonal_aa':
      return {
        name,
        body: t('dossier.building.zonal-aa', { dmg: hl(lv.pointDefense ?? 0) }),
      };
    case 'metal_station':
      return {
        name,
        body: t('dossier.building.metal-station', { m: out(metal), per }),
      };
    case 'capitol':
      return { name, body: t('dossier.building.capitol') };
    case 'tax_office':
      return {
        name,
        // RULES-2: цифра в досье берётся из ТОГО ЖЕ поля данных, которое исполняет
        // экономика — правило и его описание игроку больше не могут разойтись.
        body: t('dossier.building.tax-office', { b: hl(pct(lv.creditsBonus)) }),
      };
    case 'counterintel':
      return {
        name,
        // SPY-7: прибавка к шансу раскрыть шпиона — то же поле, что исполняет ядро.
        body:
          t('dossier.building.counterintel', { b: hl(pct(lv.spyDetectBonus)), k: hl(pct(lv.spyKillBonus)) }) +
          // SPY-18: the third level turns the spy it would kill.
          (lv.spyTurnChance > 0
            ? ` ${t('dossier.building.counterintel.turn', { c: hl(pct(lv.spyTurnChance)) })}`
            : ''),
      };
    case 'farm':
      return {
        name,
        body: t('dossier.building.farm', { f: out(lv.produces.food), per }),
      };
    case 'power_plant':
      return {
        name,
        body: t('dossier.building.power-plant', { e: out(lv.produces.energy), per }),
      };
    case 'fabricator':
      return {
        name,
        body: t('dossier.building.fabricator', { m: out(lv.produces.microelectronics), per }),
      };
    case 'star_forge':
      return {
        name,
        // TT-5.2: очки — тем же делителем, которым их считает ядро (`provinceBuildingScore`).
        body: t('dossier.building.star-forge', {
          m: out(lv.produces.microelectronics),
          per,
          s: hl(Math.floor(def.scoreValue / data.scoring.buildingDivisor)),
        }),
      };
    default:
      return { name, body: t('dossier.building.default') };
  }
}

/** `pcUi` decides the DEFAULT case only: the desktop tooltip skips an empty body, so
 *  an unnamed unit shows just its name there; mobile's tap-modal keeps a filler line. */
export function unitDossier(id: string, pcUi: boolean): Dossier | null {
  const def = data.units[id];
  if (!def) return null;
  const st = def.stats;
  if (def.warhead) {
    const { damage, blastRadius, structureMultiplier = 1 } = def.warhead;
    return { name: displayUnit(id), body: t('dossier.unit.missile.desc', {
      damage: hl(damage), structures: hl(damage * structureMultiplier),
      radius: hl(blastRadius), range: hl(st.strikeRange ?? 0),
    }) };
  }
  switch (id) {
    case 'pirate_skiff':
      return {
        name: displayUnit(id),
        body: t('dossier.unit.pirate-skiff.desc', { sp: hl(st.speed), r: hl(def.radarRange ?? 0), hp: hl(st.hp) }),
      };
    case 'pirate_frigate':
      return {
        name: displayUnit(id),
        body: t('dossier.unit.pirate-frigate.desc', { a: hl(st.attack), d: hl(st.defense), hp: hl(st.hp) }),
      };
    case 'pirate_cruiser':
      return {
        name: displayUnit(id),
        body: t('dossier.unit.pirate-cruiser.desc', { a: hl(st.attack), hp: hl(st.hp), bay: hl(st.cargoCapacity ?? 0) }),
      };
    case 'pirate_boarder':
      return {
        name: displayUnit(id),
        body: t('dossier.unit.pirate-boarder.desc', { hp: hl(st.hp), cs: hl(st.cargoSize ?? 1) }),
      };
    case 'pirate_marauder':
      return {
        name: displayUnit(id),
        body: t('dossier.unit.pirate-marauder.desc', { hp: hl(st.hp), d: hl(st.defenseVsInfantry ?? st.defense) }),
      };
    case 'pirate_tank':
      return {
        name: displayUnit(id),
        body: t('dossier.unit.pirate-tank.desc', {
          hp: hl(st.hp),
          a: hl(st.attackVsInfantry ?? st.attack),
          v: hl(st.attackVsVehicle ?? st.attack),
          cs: hl(st.cargoSize ?? 1),
        }),
      };
    case 'scout':
      return {
        name: t('dossier.unit.scout.name'),
        body: t('dossier.unit.scout.desc', {
          sp: hl(st.speed),
          sig: hl(def.signature ?? 1),
          m: hl(data.modules.compact_radar?.effects.stats.radarRange ?? 0),
        }),
      };
    case 'cruiser':
      return {
        name: t('dossier.unit.cruiser.name'),
        body: t('dossier.unit.cruiser.desc', {
          a: hl(st.attack),
          hp: hl(st.hp),
          c: hl(st.cargoCapacity ?? 0),
        }),
      };
    case 'heavy_cruiser':
      return {
        name: t('dossier.unit.heavy-cruiser.name'),
        body: t('dossier.unit.heavy-cruiser.desc', {
          a: hl(st.attack),
          d: hl(st.defense),
          hp: hl(st.hp),
          sp: hl(st.speed),
          c: hl(st.cargoCapacity ?? 0),
          n: hl(def.slots.universal ?? 0),
        }),
      };
    case 'frigate':
      return {
        name: t('dossier.unit.frigate.name'),
        body: t('dossier.unit.frigate.desc', {
          a: hl(st.attack),
          d: hl(st.defense),
          hp: hl(st.hp),
          n: hl((def.slots?.weapon ?? 0) + (def.slots?.defense ?? 0) + (def.slots?.utility ?? 0)),
          r: hl(def.radarRange ?? 0),
        }),
      };
    case 'picket_frigate':
      return {
        name: t('dossier.unit.picket-frigate.name'),
        body: t('dossier.unit.picket-frigate.desc', {
          r: hl(def.radarRange ?? 0),
          m: hl(data.modules.radar_module?.effects.stats.radarRange ?? 0),
          a: hl(st.attack),
          d: hl(st.defense),
          hp: hl(st.hp),
          n: hl((def.slots?.weapon ?? 0) + (def.slots?.defense ?? 0) + (def.slots?.utility ?? 0)),
        }),
      };
    case 'shuttle_carrier':
      return {
        name: t('dossier.unit.shuttle-carrier.name'),
        body: t('dossier.unit.shuttle-carrier.desc', {
          bay: hl(st.cargoCapacity ?? 0),
          d: hl(st.defense),
          hp: hl(st.hp),
          a: hl(st.attack),
        }),
      };
    case 'interceptor':
      return {
        name: t('dossier.unit.interceptor.name'),
        body: t('dossier.unit.interceptor.desc', {
          sp: hl(st.speed),
          s: hl(st.shuttleDamage ?? 0),
          a: hl(st.attack),
          hp: hl(st.hp),
          r: hl(st.strikeRange ?? 0),
          cs: hl(st.cargoSize ?? 1),
        }),
      };
    case 'bomber':
      return {
        name: t('dossier.unit.bomber.name'),
        body: t('dossier.unit.bomber.desc', {
          a: hl(st.attack),
          s: hl(st.siegeDamage ?? 0),
          hp: hl(st.hp),
          r: hl(st.strikeRange ?? 0),
          cs: hl(st.cargoSize ?? 1),
        }),
      };
    case 'heavy_striker':
      return {
        name: t('dossier.unit.heavy-striker.name'),
        body: t('dossier.unit.heavy-striker.desc', {
          a: hl(st.attack),
          s: hl(st.siegeDamage ?? 0),
          hp: hl(st.hp),
          r: hl(st.strikeRange ?? 0),
          cs: hl(st.cargoSize ?? 1),
        }),
      };
    case 'landing_shuttle':
      return {
        name: t('dossier.unit.landing-shuttle.name'),
        body: t('dossier.unit.landing-shuttle.desc', {
          hp: hl(st.hp),
          r: hl(st.strikeRange ?? 0),
          cs: hl(st.cargoSize ?? 1),
        }),
      };
    case 'hero':
      return {
        name: t('dossier.unit.hero.name'),
        body: t('dossier.unit.hero.desc', { a: hl(st.attack), hp: hl(st.hp), b: hl('+5%') }),
      };
    default:
      return { name: displayUnit(id), body: pcUi ? '' : t('dossier.unit.default') };
  }
}

/** The unit's display name as the UI shows it everywhere: its dossier title when the
 *  unit has one, else the plain data name. Layout-independent on purpose — `pcUi` only
 *  ever decided the dossier BODY, so a caller that wants just the name needs no host. */
export function unitTitle(id: string): string {
  return unitDossier(id, true)?.name ?? displayUnit(id);
}

/** Dossier for an in-flight/queued/paused construction/upgrade/unit order — "what is
 *  this, what does it yield NOW vs once finished". `progress` is 0 for a not-yet-
 *  started queued order, the live 0..1 fraction for an active one, or the frozen
 *  `PausedConstructionSite.progress` for a paused one; `remainingH` is null only for
 *  a queued order (it hasn't started, so there's no ETA yet). The same base+delta×ramp
 *  formula construction.ts/economy.ts use: for a fresh building `base` is 0 (nothing
 *  exists below the threshold), for an upgrade `base` is the CURRENT level's output
 *  (already running in full) and only the delta to the target level ramps in. */
export function taskDossier(
  state: GameState,
  planetId: string,
  kind: BuildKind,
  building: string | undefined,
  unit: string | undefined,
  count: number | undefined,
  level: number | undefined,
  progress: number,
  remainingH: number | null,
): Dossier {
  const eta =
    remainingH !== null
      ? t('dossier.task.eta', { r: hl(fmtEta(remainingH)) })
      : t('dossier.task.queued');
  if (kind === 'unit' && unit) {
    return {
      name: `${count ?? 1}× ${unitIcon(unit, data)} ${displayUnit(unit)}`,
      body: [eta, t('dossier.task.unit-ready')].join('<br>'),
    };
  }
  if (!building) return { name: t('dossier.task.title'), body: eta };
  const def = data.buildings[building];
  if (!def) return { name: building, body: eta };
  const name =
    kind === 'upgrade'
      ? `${BUILD_ICON[building] ?? '▣'} ${tData(def.name)} → L${level ?? '?'}`
      : `${BUILD_ICON[building] ?? '▣'} ${tData(def.name)}`;
  const ramp = thresholdRamp(progress);
  let base: Record<string, number> = {};
  let final: Record<string, number>;
  if (kind === 'upgrade' && typeof level === 'number') {
    const instance = state.planets[planetId]?.buildings.find((b) => b.type === building);
    base = instance ? buildingLevel(def, instance.level).produces : {};
    final = buildingLevel(def, level).produces;
  } else {
    final = buildingLevel(def, 1).produces;
  }
  const lines: string[] = [];
  for (const res of new Set([...Object.keys(base), ...Object.keys(final)])) {
    const b = base[res] ?? 0;
    const f = final[res] ?? 0;
    if (b === 0 && f === 0) continue;
    const now = b + (f - b) * ramp;
    lines.push(
      t('dossier.task.output', {
        // Ресурс — чипом (иконка+цвет), как везде: строка «что даёт сейчас → по
        // готовности» стоит рядом с ценником и обязана читаться так же.
        r: resChip(res, ''),
        now: hl(round1(flowRate(now))),
        final: hl(round1(flowRate(f))),
        per: flowPer(),
      }),
    );
  }
  return { name, body: [eta, ...lines].join('<br>') };
}

/** One stat row for the codex popup. */
export function cxRow(k: string, v: string): string {
  return `<div class="cx-row"><span class="cx-k">${k}</span><span class="cx-v">${v}</span></div>`;
}

/**
 * Навык героя (заказ владельца 2026-09-25: «долгое нажатие на навык в меню приказов —
 * описание навыка»). Имя и описание — из каталога, перезарядка и дальность — те же числа,
 * по которым навык применяет ядро. Незнакомый id — `null`.
 */
export function abilityDossier(id: string): Dossier | null {
  const def = data.heroAbilities[id];
  if (!def) return null;
  // Срок — тем же форматтером, что остаток перезарядки в меню: в забеге это реальные минуты.
  const rows = [cxRow(t('codex.row.cooldown'), fmtHrs(def.cooldownHours))];
  if ((def.range ?? 0) > 0) rows.push(cxRow(t('codex.row.range'), String(def.range)));
  const desc = def.description ? `<p>${esc(t(def.description))}</p>` : '';
  return { name: tData(def.name), body: `${desc}<div class="cx-stats">${rows.join('')}</div>` };
}

/** Досье фишки шапки мира по её виду (`decisions/worldFacts.ts`); пустое тело — у фишки
 *  нет своего правила сверх подписи. `controlLimit` — лимит управления смотрящего, с его
 *  технологиями. */
function factDossier(kind: string, controlLimit: number): Dossier | null {
  const FACT_DOSSIER: Record<string, [string, string]> = {
    capital: [t('side.world.capital'), t('side.world.capital.note')],
    vp: [t('side.world.vp'), ''],
    dev: [t('side.world.dev'), t('side.world.dev.desc', { n: DEVELOPMENT_COST_PER_POINT })],
    uncontrolled: [
      t('side.world.uncontrolled'),
      t('side.world.uncontrolled.note', {
        n: controlLimit,
        p: Math.round(UNCONTROLLED_OUTPUT * 100),
      }),
    ],
    integrating: [
      t('side.world.integrating.name'),
      t('side.world.integrating.note', {
        n: INTEGRATION_HOURS / 24,
        p: Math.round(INTEGRATION_START_OUTPUT * 100),
      }),
    ],
    reclaim: [t('side.world.reclaim'), t('side.world.reclaim.note')],
    output: [t('side.world.output'), ''],
  };
  const d = FACT_DOSSIER[kind];
  return d ? { name: d[0], body: d[1] } : null;
}

/** Wire the live-state renderers to the match screen. The pure exports above need no
 *  host and are imported directly. */
const buildingScorePerLevel = (value: number, divisor: number): number =>
  Math.round((value / divisor) * 100) / 100;

export function createDossiers(host: DossierHost): {
  constructionDossier: (key: string) => Dossier | null;
  objDossier: (key: string) => Dossier | null;
  codexHtml: (kind: string, id: string, level?: number) => string;
} {
  const unitDos = (id: string): Dossier | null => unitDossier(id, host.pcUi());
  /** Казна зрителя на момент отрисовки — `have` для ценников карточек. */
  const treasury = (): Record<string, number> => host.state().players[host.me()]?.resources ?? {};

  function constructionDossier(key: string): Dossier | null {
    const s = host.state();
    const [, planetId, lane, state, ref] = key.split(':');
    if (!planetId || !lane || !state || ref === undefined) return null;
    if (state === 'active') {
      const active = host.activeConstruction(planetId, lane as BuildLane);
      if (!active || String(active.seq) !== ref) return null;
      const p = active.payload;
      return taskDossier(
        s,
        planetId,
        (p.kind ?? 'building') as BuildKind,
        p.building,
        p.unit,
        p.count,
        p.level,
        host.progressPct(active) / 100,
        Math.max(0, (active.at - s.time) / HOUR),
      );
    }
    if (state === 'queued') {
      const q = host.queuedOrders(planetId, lane as BuildLane)[Number(ref)];
      if (!q) return null;
      const level =
        q.kind === 'upgrade'
          ? (s.planets[planetId]?.buildings.find((b) => b.type === q.id)?.level ?? 0) + 1
          : undefined;
      return taskDossier(
        s,
        planetId,
        q.kind,
        q.kind === 'unit' ? undefined : q.id,
        q.kind === 'unit' ? q.id : undefined,
        q.count,
        level,
        0,
        null,
      );
    }
    if (state === 'paused') {
      const site = (s.planets[planetId]?.pausedConstruction ?? []).find(
        (p) => String(p.id) === ref,
      );
      if (!site) return null;
      return taskDossier(
        s,
        planetId,
        site.kind,
        site.building,
        site.unit,
        site.count,
        site.level,
        site.progress,
        site.remainingHours,
      );
    }
    return null;
  }

  function objDossier(key: string): Dossier | null {
    if (key === 'fleet') {
      return {
        name: t('dossier.fleet.name'),
        body: t('dossier.fleet.desc'),
      };
    }
    if (key.startsWith('fact:')) {
      // Фишки шапки мира (UIX-14.1): на ПК досье приходит наведением, на телефоне — тапом.
      // Защита построек в шапке — иконка с числом (заказ владельца 2026-09-29: «оставить
      // только иконку, и когда топаешь на него, выводит более подробную информацию»), а её
      // правило — то же досье, что у характеристики `stat:mitigation`.
      if (key === 'fact:cover') return objDossier('stat:mitigation');
      return factDossier(key.slice(5), controlLimitOf(host.state(), host.me()));
    }
    if (key.startsWith('stat:')) {
      // TXT-3: тело есть только у характеристики, которая несёт СВОЁ правило (атака и
      // защита — залпы разных ролей, лимит залпа, бесплатная регенерация щита, починка
      // корпуса, скорость по самому медленному). Остальные пересказывали подпись, и их
      // тела сняты — как у `res:` выше, остаётся одно имя. Правило — статья словаря
      // (UIX-9.4): то же объяснение показывают подсказка у слова и всплывашка параметра,
      // здесь оно одними словами, потому что досье под курсором терминов не раскрывает.
      const STAT_DOSSIER: Record<string, [string, string]> = {
        atk: [t('dossier.stat.atk.name'), termPlain('attack')],
        def: [t('dossier.stat.def.name'), termPlain('defense')],
        hp: [t('dossier.stat.hp.name'), ''],
        cap: [t('dossier.stat.cap.name'), termPlain('fire-line')],
        hull: [t('dossier.stat.hull.name'), termPlain('hull')],
        shield: [t('dossier.stat.shield.name'), termPlain('shield')],
        spd: [t('dossier.stat.spd.name'), termPlain('speed')],
        // Защита построек мира: правило неочевидно (доли складываются, у крепости своя,
        // снесённая не прикрывает), поэтому тело есть. Числа — из данных, не из текста.
        mitigation: [
          t('dossier.stat.mitigation.name'),
          t('dossier.stat.mitigation.desc', {
            f: fortShares(),
            b: share(BASE_BUILDING_DEFENSE),
            cap: share(MITIGATION_CAP),
          }),
        ],
        datk: [t('dossier.stat.datk.name'), ''],
        ddef: [t('dossier.stat.ddef.name'), ''],
        dhp: [t('dossier.stat.dhp.name'), ''],
      };
      const d = STAT_DOSSIER[key.slice(5)];
      return d ? { name: d[0], body: d[1] } : null;
    }
    if (key.startsWith('res:')) {
      // Resource glyph → the resource's localized name (data name, e.g. metal/credits).
      const r = key.slice(4);
      return { name: tData(r), body: '' };
    }
    if (key.startsWith('c:')) return constructionDossier(key);
    const [kind, id, lvl] = key.split(':');
    if (id === undefined) return null; // bare "b"/"u" key with no id — nothing to show
    if (kind === 'ab') return abilityDossier(id);
    if (kind === 'b' || kind === 'u') {
      const dos = kind === 'b' ? buildingDossier(id, Number(lvl) || 1) : unitDos(id);
      return dos ? { ...dos, body: catalogPortraitHtml(kind, id, data) + dos.body } : null;
    }
    return null;
  }

  /** Full info card — cost + every stat + the lore blurb — for a building ('b') or unit
   *  ('u'). BUILD-1: карточка здания принимает УРОВЕНЬ — цифры и цена считаются для
   *  него, а листалка уровней (когда их больше одного) даёт посмотреть, что даст
   *  прокачка, ДО того как за неё заплачено. */
  function codexHtml(kind: string, id: string, level = 1, referenceLevel = level): string {
    if (kind === 'm') {
      // ONB-4 glossary article — a short mechanic/term explainer. Terms named in its
      // text are live words with their own tooltip (UIX-9.4).
      const g = GLOSSARY.find((x) => x.id === id);
      if (!g) return '';
      return (
        `<div class="cx-head"><span class="cx-ic">?</span><b>${esc(t(g.titleKey))}</b><span class="cx-tag">${t('codex.tag.mechanic')}</span></div>` +
        `<div class="cx-desc">${termTextHtml(termBody(g.id))}</div>`
      );
    }
    if (kind === 'b') {
      const def = data.buildings[id];
      if (!def) return '';
      const maxLvl = 1 + (def.upgrades?.length ?? 0);
      const shown = Math.min(Math.max(1, level), maxLvl);
      const lv = buildingLevel(def, shown);
      const ref = buildingLevel(def, Math.min(maxLvl, Math.max(1, referenceLevel)));
      // Цена и срок — ЭТОГО уровня: вход для L1, апгрейд для L2+ (то же поле, из
      // которого платит ядро, — buildingLevel сводит их одинаково).
      const rows = [
        cxRow(t('codex.row.cost'), resourceComparisonHtml(matchCost(host.state(), lv.cost, 'building'), matchCost(host.state(), ref.cost, 'building'), undefined, true)),
        cxRow(t('codex.row.build-time'), comparisonHtml(matchBuildingHours(host.state(), lv.buildTimeHours ?? 0), matchBuildingHours(host.state(), ref.buildTimeHours ?? 0), t('codex.value.hours', { n: matchBuildingHours(host.state(), lv.buildTimeHours ?? 0) }), true)),
        cxRow(t('codex.row.hp'), comparisonHtml(lv.hp ?? 0, ref.hp ?? 0)),
      ];
      // Ресурс — иконкой и цветом (UI-RES2): карточка читается так же, как ценник
      // над ней и капсулы бара, а не переводом слова обратно в ресурс.
      const prod = resourceComparisonHtml(lv.produces ?? {}, ref.produces ?? {}, 'h');
      if (prod) rows.push(cxRow(t('codex.row.produces'), prod));
      // Содержание здания лежит в данных за сутки, выработка — за час.
      const keep = resourceComparisonHtml(lv.upkeep ?? {}, ref.upkeep ?? {}, 'd', true);
      if (keep) rows.push(cxRow(t('codex.row.upkeep'), keep));
      if ((lv.defenseBonus ?? 0) > BASE_BUILDING_DEFENSE)
        rows.push(
          cxRow(t('codex.row.world-mitigation'), comparisonHtml(lv.defenseBonus ?? 0, ref.defenseBonus ?? 0, `−${Math.round((lv.defenseBonus ?? 0) * 100)}%`)),
        );
      if ((lv.aaDamage ?? 0) > 0) rows.push(cxRow(t('codex.row.aa'), comparisonHtml(lv.aaDamage!, ref.aaDamage ?? 0)));
      if ((lv.radarRange ?? 0) > 0) {
        rows.push(cxRow(t('codex.row.radar'), comparisonHtml(lv.radarRange!, ref.radarRange ?? 0)));
        rows.push(cxRow(t('codex.row.radar-level'), comparisonHtml(lv.radarLevel!, ref.radarLevel ?? 0)));
        rows.push(cxRow(t('codex.row.radar-detects'), radarDetects(lv.radarLevel)));
      }
      if ((def.scoreValue ?? 0) > 0 && host.victoryPoints())
        rows.push(
          cxRow(t('codex.row.score'), t('codex.value.per-level', { n: buildingScorePerLevel(def.scoreValue ?? 0, host.state().match.buildingScoreDivisor ?? 1) })),
        );

      const dos = buildingDossier(id, shown);
      // Листалка уровней: кнопка на каждый уровень, открытый подсвечен. Появляется
      // только у зданий с прокачкой — «I» в одиночестве ничего не листает.
      const pager =
        maxLvl > 1
          ? `<div class="cx-lvls">${Array.from({ length: maxLvl }, (_, i) => {
              const n = i + 1;
              return `<button class="cx-lv${n === shown ? ' on' : ''}" data-cx-blvl="${id}:${n}">${t('codex.lvl', { n })}</button>`;
            }).join('')}</div>`
          : '';
      return (
        `<div class="cx-head"><span class="cx-ic">${BUILD_ICON[id] ?? '▣'}</span><b>${esc(tData(def.name))}</b><span class="cx-tag">${t('codex.tag.building')}</span></div>` +
        catalogPortraitHtml('b', id, data) +
        pager +
        `<details class="pw-section" open><summary>${t('yard.stats')}</summary><div class="cx-stats">${rows.join('')}</div></details><details class="pw-section"><summary>${t('production.features')}</summary><div class="cx-desc">${dos?.body ?? ''}</div></details>`
      );
    }
    // ARS-5: module/hero-fitting cards deep-link here too — the arsenal witryna is the
    // first caller for kinds the codex never covered (only units/buildings had pages).
    if (kind === 'md') {
      const def = data.modules[id];
      if (!def) return '';
      const rows = [
        cxRow(t('codex.row.slot'), tData(def.slot)),
        cxRow(t('codex.row.cost'), cost(matchCost(host.state(), def.cost), treasury())),
      ];
      if (def.allowed?.units.length)
        rows.push(cxRow(t('arsenal.fits'), def.allowed.units.map((hull) => esc(displayUnit(hull))).join(', ')));
      for (const [k, v] of Object.entries(def.effects?.stats ?? {}))
        rows.push(cxRow(tData(k), String(v)));
      return (
        `<div class="cx-head"><span class="cx-ic">◆</span><b>${esc(tData(def.name))}</b><span class="cx-tag">${t('codex.tag.module')}</span></div>` +
        catalogPortraitHtml('md', id, data) +
        `<div class="cx-stats">${rows.join('')}</div>`
      );
    }
    const def = data.units[id];
    if (!def) return '';
    const st = def.stats;
    const rows = [
      cxRow(t('codex.row.cost'), cost(matchUnitCost(host.state(), def), treasury())),
      cxRow(t('codex.row.build-time'), t('codex.value.hours', { n: matchUnitHours(host.state(), def.buildTimeHours ?? 0) })),
      cxRow(t('codex.row.atk-def'), `${st.attack ?? 0} / ${st.defense ?? 0}`),
      cxRow(t('codex.row.hull'), String(st.hp ?? 0)),
    ];
    if (def.domain !== 'ground' && (st.speed ?? 0) > 0) rows.push(cxRow(t('codex.row.speed'), String(st.speed)));
    if ((st.range ?? 0) > 0) rows.push(cxRow(t('codex.row.range'), String(st.range)));
    if ((st.cargoCapacity ?? 0) > 0)
      rows.push(cxRow(t('codex.row.cargo'), String(st.cargoCapacity)));
    if ((st.aaDamage ?? 0) > 0) rows.push(cxRow(t('codex.row.aa'), String(st.aaDamage)));
    rows.push(cxRow(t('codex.row.signature'), `${signatureLabel(def.signature)} · ${def.signature}`));
    if ((def.radarRange ?? 0) > 0) {
      rows.push(cxRow(t('codex.row.radar'), String(def.radarRange)));
      rows.push(cxRow(t('codex.row.radar-level'), String(def.radarLevel)));
      rows.push(cxRow(t('codex.row.radar-detects'), radarDetects(def.radarLevel)));
    }
    const upkeep = resLine(def.upkeep ?? {}, { per: 'd' });
    if (upkeep) rows.push(cxRow(t('codex.row.upkeep'), upkeep));
    // Домен и трейты могут нести один и тот же ключ (у наземных юнитов domain:
    // 'ground' И трейт 'ground' — два разных механических флага, см. fleetLaunch
    // vs fleetOps), а игроку это одна и та же «земля» — схлопываем дубли.
    // Линию берём у ЯДРА (`unitTier`), а не из сырого `def.line`: у наземных линия
    // всегда передняя, а артиллерийский корпус стоит в своей линии по трейту — сырое
    // поле в обоих случаях соврало бы игроку.
    const tags = [
      ...new Set(
        [def.domain ?? 'space', unitTier(def), ...(def.traits ?? [])].filter(
          (x): x is string => !!x,
        ),
      ),
    ]
      .map((x) => tData(x))
      .join(', ');
    if (tags) rows.push(cxRow(t('codex.row.class'), tags));
    const dos = unitDos(id);
    return (
      `<div class="cx-head"><span class="cx-ic">${unitIconHtml(id, data, host.youColor(), 24)}</span><b>${esc(dos?.name ?? displayUnit(id))}</b><span class="cx-tag">${def.domain === 'ground' ? t('codex.tag.ground-unit') : t('codex.tag.ship')}</span></div>` +
      catalogPortraitHtml('u', id, data) +
      `<details class="pw-section" open><summary>${t('yard.stats')}</summary><div class="cx-stats">${rows.join('')}</div></details>` +
      unitDamageHtml(unitDamageProfile(def, st)) +
      `<details class="pw-section"><summary>${t('production.features')}</summary><div class="cx-desc">${dos?.body ?? ''}</div></details>`
    );
  }

  return { constructionDossier, objDossier, codexHtml };
}
