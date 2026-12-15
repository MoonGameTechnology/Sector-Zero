/**
 * КАПСУЛА ВОЗРОЖДЕНИЯ (HPR-1.8.1, выбор владельца 2026-12-09): мифический модуль, только
 * корабли героя. По шипнутым данным: встаёт лишь на корабль героя, режет возвращение после
 * гибели на 25% и растёт звёздами по общей лестнице до 40% на ★6.
 */
import { describe, expect, it } from 'vitest';
import { canEquip, heroRespawnCut, heroRespawnHours, type Hero } from '../packages/shared-core/src/index';
import { shippedGameData } from './bundle';

const data = shippedGameData();
const hero = (stars?: number, modules = ['revival_pod']): Hero => ({
  id: 'h', owner: 'p1', name: 'H', location: 'A', home: 'A', cooldowns: {}, alive: false,
  modules,
  ...(stars !== undefined ? { moduleSnapshot: { stars: { revival_pod: stars }, rarity: {} } } : {}),
});

describe('капсула возрождения', () => {
  it('встаёт только на корабль героя с системным отсеком', () => {
    const fits = Object.keys(data.units).filter(
      (u) => canEquip(u, data.units[u]!, [], 'revival_pod', data).ok,
    );
    // Системный отсек есть у родного корпуса и рейдера — как у маскировочного поля.
    expect(fits.sort()).toEqual(['hero', 'hero_raider']);
    expect(data.modules.revival_pod!.slot).toBe('utility');
    expect(data.modules.revival_pod!.rarity).toBe('mythic');
  });

  it('без звёзд режет 24 ч на четверть, на ★6 — на 40%', () => {
    expect(heroRespawnHours(hero(), data)).toBe(18);
    expect(heroRespawnCut(hero(6), data)).toBeCloseTo(0.4, 9);
    expect(heroRespawnHours(hero(6), data)).toBeCloseTo(14.4, 9);
  });

  it('без модуля — прежние 24 ч', () => {
    expect(heroRespawnHours(hero(undefined, []), data)).toBe(24);
  });
});
