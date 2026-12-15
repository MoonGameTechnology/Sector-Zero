import { currencyIcon } from './currencyIcons';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../../localization/runtime';
import type { MetaEconomyView } from '../../packages/protocol/src/metaEconomyView';
import { initMetaEconomy, metaEconomyHtml, seasonCardHtml, type MetaEconomyHost } from './metaEconomyScreen';

function fixture(): MetaEconomyView {
  return {
    catalogVersion: 'meta-v0.1',
    materials: [
      { id: 'ferroalloys', nameKey: 'meta.material.ferroalloys', tradable: 5, soulbound: 20 },
    ],
    recipes: [
      {
        id: 'shield',
        defId: 'shield_booster',
        ingredients: [{ materialId: 'ferroalloys', required: 10, tradable: 5, soulbound: 20 }],
        canCraft: true,
        requiresSoulbound: true,
        salvage: [{ materialId: 'ferroalloys', quantity: 3 }],
      },
    ],
    supplyGoal: 'shield',
    items: [
      {
        itemId: 'owned',
        kind: 'module',
        form: 'blueprint',
        defId: 'shield_booster',
        grade: 0,
        soulbound: true,
        origin: 'craft',
        acquiredAt: 1,
      },
    ],
    salvageableItemIds: ['owned'],
    seasons: [
      {
        id: 'frontier',
        nameKey: 'meta.season.frontier_fleet',
        startsAt: 1,
        endsAt: 2,
        levels: 50,
        xpPerLevel: 100,
        xp: 1000,
        level: 10,
        premium: false,
        active: true,
        started: true,
        archived: true,
        contracts: [],
        milestones: [
          {
            level: 10,
            free: 'meta.reward.blueprint_choice',
            premium: 'meta.reward.ship_skin',
            freeClaimed: false,
            premiumClaimed: false,
            choices: ['shield_booster'],
          },
        ],
      },
    ],
    cosmetics: [],
  };
}

function fakeRoot() {
  let click: ((event: { target: unknown }) => void) | undefined;
  const root = {
    innerHTML: '',
    addEventListener: (_name: string, cb: typeof click) => {
      click = cb;
    },
    querySelector: () => ({ value: 'shield_booster' }),
    fire: (dataset: Record<string, string>) => {
      const button = {
        dataset,
        disabled: false,
        hasAttribute: (name: string) =>
          name === 'data-me-refresh' && dataset.meRefresh !== undefined,
      };
      click?.({ target: { closest: () => button } });
    },
  };
  return root;
}

function host(
  root: ReturnType<typeof fakeRoot>,
  overrides: Partial<MetaEconomyHost> = {},
): MetaEconomyHost {
  let id = 0;
  return {
    root: () => root as unknown as HTMLElement,
    authorizedBase: async () => ({ base: 'https://server', token: 'session' }),
    changed: async () => {},
    requestId: () => `intent-${++id}`,
    ...overrides,
  };
}
const response = (value: unknown) => ({ ok: true, json: async () => value });

beforeEach(() => setLocale('ru'));
afterEach(() => vi.unstubAllGlobals());

describe('main-game supply screen', () => {
  it('leaves cards to the arsenal: neither a block nor among the materials (TEC-5)', () => {
    const view = fixture();
    view.materials.push({
      id: 'card_speed_1h',
      nameKey: 'meta.card.speed_1h',
      tradable: 0,
      soulbound: 5,
      card: { kind: 'speedup', hours: 1 },
    });
    const html = metaEconomyHtml(view);
    expect(html).not.toContain('Карточки');
    expect(html).not.toContain('Ускорение 1 ч');
  });

  it('is the season screen: level, XP to the next, the track and where XP comes from', () => {
    const view = fixture();
    view.seasons[0]!.dailyXp = 100;
    const html = metaEconomyHtml(view, false, 1);
    expect(html).toContain('<b class="ss-badge">10</b>');
    expect(html).toContain('Уровень 10 / 50');
    expect(html).toContain('0 / 100 опыта до следующего');
    expect(html).toContain('<ol class="ss-track">');
    expect(html).toContain('День с приказами в партии</span><b>+100</b>');
    // Materials and cards live in the arsenal now; the workshop too.
    expect(html).not.toContain('Торгуемые');
    expect(html).not.toContain('data-me-craft');
  });

  it('draws each cell from its grant: claimed, ready, locked by the pass; the medal by degree', () => {
    const view = fixture();
    const season = view.seasons[0]!;
    season.archived = false;
    season.milestones = [
      { level: 9, free: 'meta.reward.warrants', premium: 'meta.reward.materials', freeClaimed: true, premiumClaimed: false, choices: [],
        freeReward: { labelKey: 'meta.reward.warrants', warrants: 50 }, premiumReward: { labelKey: 'meta.reward.materials', materials: { ferroalloys: 6 } } },
      { level: 25, free: 'meta.reward.medal', premium: 'meta.reward.warrants', freeClaimed: false, premiumClaimed: false, choices: [],
        freeReward: { labelKey: 'meta.reward.medal', medal: 3 }, premiumReward: { labelKey: 'meta.reward.warrants', warrants: 100 } },
    ];
    const html = metaEconomyHtml(view, false, 1);
    expect(html).toContain('class="ss-cell free claimed"');
    expect(html).toContain('class="ss-cell premium locked"');
    expect(html).toContain(`<b class="ss-war">${currencyIcon('warrants')}</b></span><span class="ss-amt">50</span>`);
    expect(html).toContain('title="Медаль сезона III"');
    expect(html).toContain('class="ss-cell free future big"');
    expect(html).toContain('art-material');
    // A mixed bundle must not show the total as if it were all one material.
    season.milestones[0]!.premiumReward!.materials = { ferroalloys: 6, energy_cells: 3 };
    const bundle = metaEconomyHtml(view, false, 1);
    expect(bundle).not.toContain('art-material');
    expect(bundle).toContain('×9');
  });

  it('the pass door: price and how many rewards it opens at once; gone once bought', () => {
    const view = fixture();
    view.store = [{ id: 'season_pass', category: 'premium', price: 690, premiumSeason: 'frontier', blocked: null } as never];
    const html = metaEconomyHtml(view, false, 1);
    expect(html).toContain('data-me-pass="season_pass"');
    expect(html).toContain(`690 ${currencyIcon('sovereigns')}`);
    expect(html).toContain('откроет 1 награду сразу');
    view.seasons[0]!.premium = true;
    const bought = metaEconomyHtml(view, false, 1);
    expect(bought).not.toContain('data-me-pass');
    expect(bought).toContain('Флотский пропуск открыт');
  });

  it('the home card shows the level and the next big reward; none for an archived season', () => {
    const view = fixture();
    expect(seasonCardHtml(view, 1)).toBe('');
    view.seasons[0]!.archived = false;
    view.seasons[0]!.milestones.push({ level: 20, free: 'meta.reward.materials', premium: 'meta.reward.banner', freeClaimed: false, premiumClaimed: false, choices: [] });
    const card = seasonCardHtml(view, 1);
    expect(card).toContain('data-hub-season');
    expect(card).toContain('Сезон: Пограничный флот');
  });

  it('sells nothing itself: purchases moved to the shop', () => {
    const html = metaEconomyHtml(fixture());
    expect(html).not.toContain('data-me-store');
    expect(html).not.toContain('Покупки временно недоступны.');
  });

  it('escapes server-controlled identifiers and names', () => {
    const view = fixture();
    view.seasons[0]!.id = 'x" onclick="alert(1)';
    view.seasons[0]!.milestones[0]!.choices = ['<script>bad</script>'];
    const html = metaEconomyHtml(view);
    expect(html).not.toContain('onclick="alert');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('a guest gets a sign-in state without fetching or storing any value', async () => {
    const root = fakeRoot();
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    await initMetaEconomy(host(root, { authorizedBase: async () => null })).refresh();
    expect(fetcher).not.toHaveBeenCalled();
    expect(root.innerHTML).toContain('после входа в аккаунт');
  });

  it('retries an ambiguous season command with the same request id and blocks double submits', async () => {
    const root = fakeRoot();
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: { body?: string }) => {
        if (url.endsWith('/select')) {
          bodies.push(JSON.parse(init.body!) as Record<string, unknown>);
          if (bodies.length === 1) throw new Error('disconnected after commit');
          return response({ ok: true, receipt: { id: 'receipt' } });
        }
        return response(url.endsWith('/offers') ? { offers: [] } : fixture());
      }),
    );
    await initMetaEconomy(host(root)).refresh();
    root.fire({ meSeason: 'frontier' });
    root.fire({ meSeason: 'frontier' });
    await vi.waitFor(() => expect(root.innerHTML).toContain('Действие не выполнено'));
    expect(bodies).toHaveLength(1);
    root.fire({ meSeason: 'frontier' });
    await vi.waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies).toEqual([
      { seasonId: 'frontier', requestId: 'intent-1' },
      { seasonId: 'frontier', requestId: 'intent-1' },
    ]);
  });

  it('does not execute a previous account’s command after switching sessions', async () => {
    const root = fakeRoot();
    let token = 'one';
    const fetcher = vi.fn(async (url: string) =>
      response(url.endsWith('/offers') ? { offers: [] } : fixture()),
    );
    vi.stubGlobal('fetch', fetcher);
    await initMetaEconomy(
      host(root, { authorizedBase: async () => ({ base: 'https://server', token }) }),
    ).refresh();
    token = 'two';
    root.fire({ meSeason: 'frontier' });
    await vi.waitFor(() => expect(root.innerHTML).toContain('после входа в аккаунт'));
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
