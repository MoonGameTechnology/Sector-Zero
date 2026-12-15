import { describe, expect, it } from 'vitest';
import { shippedGameData } from '../data/bundle';
import { freshSectorZeroProgress, changeSectorZeroProgress } from './sectorZeroProgress';
import { heroRewards, matchHeroRewards } from './heroRewards';
import type { Hero } from '../packages/shared-core/src/index';

const data = shippedGameData();
describe('получение и развитие героев', () => {
  it('повторный снимок, перестановка модулей и расход валюты ничего не празднуют', () => {
    const p = freshSectorZeroProgress(data);
    const after = structuredClone(p);
    after.research = 1;
    after.heroes.commander!.ship = ['ion_engine'];
    after.heroes.commander!.equipped = [];
    expect(heroRewards(p, after, data)).toEqual([]);
    expect(heroRewards(p, p, data)).toEqual([]);
  });
  it('новый герой — одна награда, его врождённые умения не создают очередь дублей', () => {
    const p = freshSectorZeroProgress(data);
    const after = structuredClone(p);
    after.heroes.vanguard = { level: 0, equipped: ['rally'] };
    expect(heroRewards(p, after, data)).toEqual([
      { kind: 'hero', hero: 'vanguard', id: 'vanguard', from: 0, to: 0 },
    ]);
  });
  it('только успешное повышение звезды даёт награду', () => {
    const p = freshSectorZeroProgress(data);
    p.research = 10000;
    p.heroTokens.commander = 100;
    const starred = changeSectorZeroProgress(p, { kind: 'upgrade-hero', id: 'commander' }, data)!;
    expect(heroRewards(p, starred, data)).toEqual([
      {
        kind: 'star',
        hero: 'commander',
        id: 'commander',
        from: p.heroes.commander!.level,
        to: starred.heroes.commander!.level,
      },
    ]);
    expect(heroRewards(starred, starred, data)).toEqual([]);
  });
  it('босс, неизвестный каталог и понижение не считаются наградой', () => {
    const p = freshSectorZeroProgress(data);
    const after = structuredClone(p);
    after.heroes.commander!.level = 0;
    after.heroes.unknown = { level: 3, equipped: [] };
    const boss = Object.keys(data.heroes).find((id) => data.heroes[id]!.boss)!;
    after.heroes[boss] = { level: 3, equipped: [] };
    expect(heroRewards(p, after, data)).toEqual([]);
  });
  it('в партии учитываются экземпляры героев, не экипировка', () => {
    const hero: Hero = {
      id: 'one',
      owner: 'p1',
      location: 'home',
      cooldowns: {},
      archetype: 'commander',
    };
    expect(matchHeroRewards([hero], [{ ...hero, equipped: ['scan'] }], data)).toEqual([]);
    expect(matchHeroRewards([hero], [hero, { ...hero, id: 'two' }], data)).toEqual([
      { kind: 'hero', hero: 'commander', id: 'commander', from: 0, to: 0 },
    ]);
  });
});
