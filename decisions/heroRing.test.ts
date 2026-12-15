import { describe, expect, it } from 'vitest';
import { heroRing } from './heroRing';

const H = 3_600_000;

describe('кольцо героя — таймер вокруг портрета', () => {
  it('резерв — без дуги, на карте — полный круг', () => {
    expect(heroRing({ cooldowns: {} }, 0, false, 24 * H)).toEqual({ tone: 'reserve', frac: 0 });
    expect(heroRing({ alive: true, fleetId: 'F', cooldowns: {} }, 0, true, 24 * H)).toEqual({ tone: 'map', frac: 1 });
  });

  it('мобилизация растёт от начала к сроку', () => {
    const hero = { cooldowns: {}, mobilization: { startedAt: 0, readyAt: 10 * H } };
    expect(heroRing(hero, 5 * H, false, 24 * H)).toEqual({ tone: 'mobilizing', frac: 0.5, since: 0, at: 10 * H });
    expect(heroRing(hero, 20 * H, false, 24 * H).frac).toBe(1);
  });

  it('погибший — красная дуга по сроку возвращения, после срока — снова резерв', () => {
    const hero = { alive: false, cooldowns: { respawn: 18 * H } };
    expect(heroRing(hero, 9 * H, false, 18 * H)).toEqual({ tone: 'dead', frac: 0.5, since: 0, at: 18 * H });
    expect(heroRing(hero, 18 * H, false, 18 * H)).toEqual({ tone: 'reserve', frac: 0 });
  });

  it('переоснащение на карте — янтарная дуга', () => {
    const hero = { alive: true, fleetId: 'F', cooldowns: {} };
    expect(heroRing(hero, 1 * H, true, 24 * H, { startedAt: 0, doneAt: 2 * H })).toEqual({ tone: 'refit', frac: 0.5, since: 0, at: 2 * H });
  });
});
