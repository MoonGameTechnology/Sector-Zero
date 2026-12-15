import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { setLocale, t } from '../../localization/runtime';
import { newGame, data } from './game';
import { buildingLevel, type GameState } from '../../packages/shared-core/src/index';
import {
  buildingDossier,
  unitDossier,
  taskDossier,
  cxRow,
  createDossiers,
  abilityDossier,
  type DossierHost,
} from './dossiers';
import type { ActiveBuild } from './buildQueue';
import { setRunClock } from './format';
import { runClockText } from '../../decisions/runClock';
import { ru } from '../../localization/ru';
import { en } from '../../localization/en';

// REFM-4: first tests over the dossier/codex corpus. Locale pinned RU for the same
// reason as format.test.ts — under Node there is no browser language, so the runtime
// would fall back to EN and every name assertion would read the wrong string.
beforeAll(() => setLocale('ru'));

/** A live state with one owned world we can stage buildings on. */
function homeState(): { s: GameState; homeId: string } {
  const s = newGame();
  const home = Object.values(s.planets).find((p) => p.owner === 'p1')!;
  return { s, homeId: home.id };
}

/** A host whose live-state hooks are all explicit — the point of the REFM shape. */
function hostOf(over: Partial<DossierHost> = {}): DossierHost {
  return {
    state: () => newGame(),
    me: () => 'p1',
    pcUi: () => true,
    youColor: () => '#3ad17a',
    queuedOrders: () => [],
    activeConstruction: () => null,
    progressPct: () => 0,
    victoryPoints: () => true,
    ...over,
  };
}

describe('dossiers — здания', () => {
  it('radar upgrades explain the actual sensitivity as well as reach', () => {
    expect(buildingDossier('radar', 1)?.body).toContain('Высокие сигнатуры');
    expect(buildingDossier('radar', 2)?.body).toContain('Средние и высокие сигнатуры');
    expect(buildingDossier('radar', 3)?.body).toContain('Любые сигнатуры');
  });
  it('незнакомое здание не роняет панель, а отдаёт null', () => {
    expect(buildingDossier('ministry_of_silly_walks', 1)).toBeNull();
  });

  it('число в тексте — ЖИВОЕ: у второго уровня шахты добыча выше', () => {
    const l1 = buildingDossier('mine', 1)!;
    const l2 = buildingDossier('mine', 2)!;
    expect(l1.name).toBe('Металлодобыча');
    const num = (d: { body: string }): number => Number(/(\d+)/.exec(d.body)?.[1] ?? 0);
    expect(num(l2)).toBeGreaterThan(num(l1));
    expect(l2.body).toContain('<em class="hl">'); // живое число подсвечено
  });

  it('TXT-1: каждое досье здания печатает свою величину, а не одну прозу', () => {
    const ids = [
      'mine',
      'refinery',
      'barracks',
      'radar',
      'fort',
      'starfort',
      'orbital_aa',
      'zonal_aa',
      'metal_station',
      'tax_office',
      'farm',
      'power_plant',
      'fabricator',
    ];
    for (const id of ids) {
      expect(buildingDossier(id, 1)?.body, id).toMatch(/<em class="hl">[^<]*\d/);
    }
  });

  it('уровень ниже первого подтягивается к первому (нулевой не запрашивается)', () => {
    expect(buildingDossier('mine', 0)).toEqual(buildingDossier('mine', 1));
  });

  it('здание без своего абзаца получает общий — но со своим именем', () => {
    const d = buildingDossier('hospital', 1);
    if (d) expect(d.name).not.toBe('');
  });
});

describe('dossiers — юниты', () => {
  it('незнакомый юнит → null', () => {
    expect(unitDossier('space_whale', true)).toBeNull();
  });

  it('у юнита без своего абзаца тело зависит от раскладки', () => {
    // ПК: тултип пропускает пустое тело и показывает одно имя; мобайл держит заглушку.
    expect(unitDossier('militia', true)!.body).toBe('');
    expect(unitDossier('militia', false)!.body).not.toBe('');
    expect(unitDossier('militia', true)!.name).toBe(unitDossier('militia', false)!.name);
  });

  it('у прописанного юнита раскладка на текст не влияет', () => {
    expect(unitDossier('scout', true)).toEqual(unitDossier('scout', false));
  });

  it('пиратский танк: атака по технике берётся из своего поля, а не из общей атаки', () => {
    const st = data.units.pirate_tank!.stats;
    const body = unitDossier('pirate_tank', true)!.body;
    expect(body).toContain(`<em class="hl">${st.attackVsVehicle}</em> по технике`);
    expect(body).toContain(`<em class="hl">${st.attackVsInfantry}</em> атаки по пехоте`);
  });

  it('TXT-2: досье юнита — справка, а не проза (средняя ≤ 120 симв., без хвостов после тире)', () => {
    for (const [locale, messages] of [['ru', ru], ['en', en]] as const) {
      const descs = Object.entries(messages).filter(([k]) => /^dossier\.unit\.[a-z-]+\.desc$/.test(k));
      expect(descs.length, locale).toBeGreaterThan(10);
      const avg = descs.reduce((sum, [, v]) => sum + v.length, 0) / descs.length;
      expect(avg, locale).toBeLessThanOrEqual(120);
      expect(descs.filter(([, v]) => v.includes(' — ')).map(([k]) => k), locale).toEqual([]);
    }
  });
});

// Строка выработки переехала в общий `resLine` (format.ts) — она больше не
// текстовая, и её правило проверяется там же, где правило ценника.

describe('dossiers — карточка стройки (порог 50%)', () => {
  const { s, homeId } = homeState();

  it('новое здание до половины срока не даёт НИЧЕГО, после — растёт', () => {
    const at = (progress: number) =>
      taskDossier(s, homeId, 'building', 'mine', undefined, undefined, undefined, progress, 2).body;
    expect(at(0.4)).toContain('<em class="hl">0</em>/ч сейчас');
    expect(at(0.8)).not.toContain('<em class="hl">0</em>/ч сейчас');
  });

  it('АПГРЕЙД считает от текущего уровня, а не от нуля — старая добыча уже идёт', () => {
    const st = newGame();
    const p = st.planets[homeId]!;
    p.buildings.push({ type: 'mine', level: 1, hp: 20 });
    const now1 = buildingLevel(data.buildings.mine!, 1).produces.metal ?? 0;
    // progress 0: вклад дельты ещё нулевой, но БАЗА (уровень 1) уже работает целиком
    const d = taskDossier(st, homeId, 'upgrade', 'mine', undefined, undefined, 2, 0, 5);
    expect(d.name).toContain('→ L2');
    expect(d.body).toContain(`<em class="hl">${now1}</em>/ч сейчас`);
    expect(d.body).not.toContain('<em class="hl">0</em>/ч сейчас');
  });

  it('заказ в очереди не врёт про ETA', () => {
    const d = taskDossier(s, homeId, 'building', 'mine', undefined, undefined, undefined, 0, null);
    expect(d.body).toContain('В очереди');
    expect(d.body).not.toContain('Осталось');
  });

  it('заказ юнитов озаглавлен «сколько× кого»', () => {
    const d = taskDossier(s, homeId, 'unit', undefined, 'cruiser', 3, undefined, 0, 1);
    expect(d.name).toContain('3×');
    expect(d.name).toContain('Крейсер');
  });

  it('незнакомое здание и пустой заказ отдают заголовок, а не падают', () => {
    expect(
      taskDossier(s, homeId, 'building', 'nonesuch', undefined, undefined, undefined, 0, 1).name,
    ).toBe('nonesuch');
    expect(
      taskDossier(s, homeId, 'building', undefined, undefined, undefined, undefined, 0, 1).name,
    ).toBe('Стройка');
  });
});

describe('dossiers — разбор ключа стройки', () => {
  const { homeId } = homeState();
  const active: ActiveBuild = {
    at: 0,
    seq: 7,
    payload: { kind: 'building', planetId: homeId, building: 'mine' },
  };

  it('активный заказ находится по seq — чужой seq не показывается', () => {
    const { constructionDossier } = createDossiers(
      hostOf({ activeConstruction: () => active, progressPct: () => 80 }),
    );
    expect(constructionDossier(`c:${homeId}:buildings:active:7`)).not.toBeNull();
    // очередь уже уехала вперёд: тот же слот, другой заказ — показывать нечего
    expect(constructionDossier(`c:${homeId}:buildings:active:6`)).toBeNull();
  });

  it('заказ из очереди берётся по индексу; выход за край → null', () => {
    const { constructionDossier } = createDossiers(
      hostOf({
        queuedOrders: () => [{ kind: 'building', id: 'mine', count: 1 }],
      }),
    );
    expect(constructionDossier(`c:${homeId}:buildings:queued:0`)?.body).toContain('В очереди');
    expect(constructionDossier(`c:${homeId}:buildings:queued:1`)).toBeNull();
  });

  it('битый ключ не роняет панель', () => {
    const { constructionDossier } = createDossiers(hostOf());
    expect(constructionDossier('c:')).toBeNull();
    expect(constructionDossier(`c:${homeId}:buildings:levitating:0`)).toBeNull();
  });
});

describe('dossiers — маршрутизация objDossier', () => {
  const { objDossier } = createDossiers(hostOf());

  it('ключи-чипы отдают свои статьи', () => {
    expect(objDossier('fleet')?.name).toBeTruthy();
  });

  it('статьи снесённых дивизий не воскресают', () => {
    // H4-REVERT снёс механику дивизий; статьи «Дивизия» и «Конструктор дивизий»
    // пережили её и оставались достижимы по ключу — теперь их нет.
    expect(objDossier('division')).toBeNull();
    expect(objDossier('act:divdesign')).toBeNull();
  });

  it('stat: подставляет живую константу лимита стека', () => {
    expect(objDossier('stat:cap')?.body).toContain('10'); // COMBAT_UNIT_CAP
    expect(objDossier('stat:такого-нет')).toBeNull();
  });

  it('res: даёт только имя ресурса — тело пустое', () => {
    expect(objDossier('res:metal')).toEqual({ name: 'металл', body: '' });
  });

  // TXT-3. Досье характеристики, которое лишь пересказывало свою подпись («Атака» /
  // «Суммарная атака кораблей флота»), тела больше не имеет: подпись и число уже сказали
  // всё. Тело осталось только там, где оно несёт НЕОЧЕВИДНОЕ правило. У атаки и защиты
  // оно есть (UIX-9.4): это залпы разных ролей, и защита урон по флоту не снижает.
  it('характеристика без своего правила отдаёт только подпись', () => {
    for (const k of ['hp', 'datk', 'ddef', 'dhp']) {
      const d = objDossier(`stat:${k}`);
      expect(d?.name, k).toBeTruthy();
      expect(d?.body, k).toBe('');
    }
  });

  it('характеристика со своим правилом тело сохраняет', () => {
    for (const k of ['atk', 'def', 'cap', 'shield', 'hull', 'spd', 'mitigation']) {
      expect(objDossier(`stat:${k}`)?.body, k).toBeTruthy();
    }
  });

  // UIX-14.1: фишки шапки мира открывают досье тапом на телефоне и наведением на ПК.
  // Защита построек в шапке — иконка с числом, и правило обязано прийти из досье.
  it('фишки шапки мира открывают досье; защита построек — с правилом', () => {
    expect(objDossier('fact:cover')).toEqual(objDossier('stat:mitigation'));
    expect(objDossier('fact:cover')?.body).toBeTruthy();
    for (const k of ['capital', 'vp', 'output', 'uncontrolled', 'integrating', 'reclaim'])
      expect(objDossier(`fact:${k}`)?.name, k).toBeTruthy();
    expect(objDossier('fact:integrating')?.body).toContain('3 дня');
    expect(objDossier('fact:nope')).toBeNull();
  });

  // Защита построек (решение владельца 2026-09-26): числа правила — из данных, а не из
  // текста, иначе правка лестницы форта оставила бы досье врать.
  it('защита построек называет лестницу форта, долю постройки и потолок — из данных', () => {
    const d = objDossier('stat:mitigation');
    expect(d?.body).toContain('15/30/45%');
    expect(d?.body).toContain('5%');
    expect(d?.body).toContain('90%');
    const fort3 = buildingDossier('fort', 3)!.body;
    expect(fort3).toContain('45%');
    expect(fort3).toContain('90%');
    expect(fort3).not.toContain('+45%'); // «меньше на 45%», а не «+45% к обороне»
  });

  it('скорость объясняет правило самого медленного, а не пересказывает подпись', () => {
    const d = objDossier('stat:spd');
    expect(d?.body).toContain('медленного');
    expect(d?.body).not.toContain(d!.name); // «Скорость» в теле больше нет
  });

  // Заказ владельца 2026-09-25: долгое нажатие на навык в меню приказов — описание навыка.
  it('ab: — сводка навыка героя: имя, описание, перезарядка и дальность из каталога', () => {
    const def = data.heroAbilities.corridor!;
    const d = objDossier('ab:corridor');
    expect(d).toEqual(abilityDossier('corridor'));
    expect(d?.name).toBeTruthy();
    expect(d?.body).toContain('Перезарядка');
    expect(d?.body).toContain(`${def.cooldownHours}ч`); // fmtHrs вне забега
    expect(d?.body).toContain('Дальность');
    expect(d?.body).toContain(String(def.range));
    // Описание — настоящий текст локали, а не ключ.
    expect(d?.body).not.toContain('hero.ability.corridor.desc');
    expect(objDossier('ab:такого-нет')).toBeNull();
  });

  describe('в забеге', () => {
    afterEach(() => setRunClock(() => false));
    it('перезарядка — реальным временем, как остаток перезарядки в меню', () => {
      setRunClock(() => true);
      const def = data.heroAbilities.corridor!;
      const body = abilityDossier('corridor')!.body;
      expect(body).toContain(runClockText(def.cooldownHours * 3_600_000));
      expect(body).not.toContain(`${def.cooldownHours}ч`);
    });
  });

  it('навык без дальности строки «Дальность» не получает', () => {
    const selfCast = Object.entries(data.heroAbilities).find(([, a]) => !(a.range > 0))?.[0];
    expect(selfCast).toBeDefined();
    expect(abilityDossier(selfCast!)?.body).not.toContain('Дальность');
  });

  it('b:/u: уходят в свои досье, голый и незнакомый ключ → null', () => {
    expect(objDossier('b:mine:2')).toEqual(buildingDossier('mine', 2));
    const scout = objDossier('u:scout');
    expect(scout?.name).toBe(unitDossier('scout', true)?.name);
    expect(scout?.body).toContain(unitDossier('scout', true)!.body);
    expect(scout?.body).toContain('data-ship-art="scout"');
    expect(objDossier('b')).toBeNull();
    expect(objDossier('что-то')).toBeNull();
  });
});

describe('codex — карточка полной информации', () => {
  const { codexHtml } = createDossiers(hostOf());

  it('незнакомый id отдаёт пустую строку, а не сломанную карточку', () => {
    expect(codexHtml('b', 'nonesuch')).toBe('');
    expect(codexHtml('u', 'nonesuch')).toBe('');
    expect(codexHtml('m', 'nonesuch')).toBe('');
    expect(codexHtml('md', 'nonesuch')).toBe('');
    expect(codexHtml('hf', 'nonesuch')).toBe('');
  });

  it('карточка дальней оптики указывает оба совместимых корпуса', () => {
    expect(codexHtml('md', 'long_range_optics')).toContain(cxRow(t('arsenal.fits'), [t('data.scout'), t('data.picket-frigate')].join(', ')));
  });

  it('карточка здания: имя, цена, срок и уровни', () => {
    const html = codexHtml('b', 'mine');
    expect(html).toContain('Металлодобыча');
    expect(html).toContain('cx-stats');
    expect(html).toContain(cxRow('Уровни', '1').slice(0, 20)); // строка-ряд той же формы
    expect(html).toContain(buildingDossier('mine', 1)!.body); // описание = тело досье
  });

  it('очки победы постройки — строкой карточки, а в забеге Sector Zero их нет', () => {
    expect(codexHtml('b', 'mine')).toContain('Очки победы');
    const run = createDossiers(hostOf({ victoryPoints: () => false }));
    expect(run.codexHtml('b', 'mine')).not.toContain('Очки победы');
    expect(run.codexHtml('b', 'mine')).toContain('cx-stats'); // остальная карточка на месте
  });

  it('карточка здания листает уровни: цифры и цена — ДЛЯ уровня (BUILD-1)', () => {
    const l1 = codexHtml('b', 'mine', 1);
    const l2 = codexHtml('b', 'mine', 2);
    expect(l1).toContain('cx-lvls'); // у шахты есть прокачка — листалка на месте
    expect(l1).toContain('data-cx-blvl="mine:2"');
    expect(l2).toContain('cx-lv on'); // открытый уровень подсвечен
    expect(l2).not.toBe(l1); // цифры уровня действительно другие
    expect(l2).toContain('140'); // цена АПГРЕЙДА (L2), а не входа
    // у одноуровневого здания листалки нет — «I» в одиночестве ничего не листает
    expect(codexHtml('b', 'spaceport', 1)).not.toContain('cx-lvls');
  });

  it('уровень за пределами каталога клампится, а не ломает карточку', () => {
    expect(codexHtml('b', 'mine', 99)).toContain('cx-lv on');
    expect(codexHtml('b', 'mine', 0)).toContain('cx-stats');
  });

  it('карточка юнита несёт свой домен тегом и силуэт стороны', () => {
    const ship = codexHtml('u', 'cruiser');
    expect(ship).toContain('cx-tag');
    expect(ship).toContain('#3ad17a'); // цвет стороны пришёл из хоста, не из main.ts
    expect(ship).toContain('data-ship-art="cruiser"');
    const ground = codexHtml('u', 'militia');
    expect(ground).not.toBe('');
    expect(ground).not.toContain('#3ad17a'); // наземные показывают собственный портрет
    expect(ground).toContain('data-ship-art="militia"');
  });

  it('строка «Класс» не повторяет один тег дважды (domain и трейт делят ключ)', () => {
    // У наземных юнитов domain: 'ground' И трейт 'ground' — два разных механических
    // флага (fleetLaunch читает трейт, fleetOps — домен), но игроку это одна «земля».
    // До фикса танк показывал «земля, передняя линия, земля».
    const html = codexHtml('u', 'tank');
    const classRow = /Класс<\/span><span class="cx-v">([^<]*)</.exec(html)?.[1] ?? '';
    expect(classRow).not.toBe('');
    const parts = classRow.split(', ');
    expect(new Set(parts).size).toBe(parts.length); // ни один тег не встречается дважды
    expect(parts.filter((p) => p === 'земля')).toHaveLength(1);
  });

  it('статья глоссария экранируется и помечена как механика', () => {
    const html = codexHtml('m', 'fog');
    expect(html).toContain('cx-desc');
    expect(html).not.toContain('<script');
  });
});
