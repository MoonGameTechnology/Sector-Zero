import { describe, it, expect } from 'vitest';
import { newGame, capitalOf, data, order } from './game';
import { DEFAULT_SETUP } from './matchSetup';
import { unequipHeroAbility } from '../../decisions/actions';
import { DEFAULT_HEROES, heroSlots } from './heroes';

describe('hero state seed — the roster rides in as core hero instances (HERO-9 model)', () => {
  it('seeds the full roster per seat: main deployed on the home fleet, the rest undeployed', () => {
    const s = newGame();
    for (const pid of Object.keys(s.players)) {
      const mine = Object.values(s.heroes ?? {}).filter((h) => h.owner === pid);
      expect(mine.length).toBe(DEFAULT_HEROES.length); // all four roster heroes exist
      const deployed = mine.filter((h) => h.fleetId !== undefined);
      expect(deployed.length).toBe(1); // only the MAIN one starts shipped
      const main = deployed[0]!;
      expect(main.grade).toBe('main');
      expect(main.archetype).toBe('commander');
      expect(main.alive).toBe(true);
      expect(main.name && main.name.length).toBeTruthy(); // имя МЕСТА: позывной / дом
      expect(main.fleetId).toBe(`${pid}-1`); // rides the home fleet
      expect(s.fleets[main.fleetId!]?.units.some((u) => u.unit === 'hero')).toBe(true);
      for (const h of mine) {
        expect(h.id).toBe(`hero:${pid}:${mine.indexOf(h) + 1}`); // instance-keyed like buildFromMap
        expect(h.home).toBe(capitalOf(s, pid)); // respawn anchor = capital (homeworld at start)
        expect(h.archetype && data.heroes[h.archetype]).toBeTruthy(); // catalog-known archetype
        expect(h.passives).toEqual(data.heroes[h.archetype!]!.startPassives); // archetype passives
        // `abilities` — (string | null)[]: null = пустой слот, каталог сверяем по занятым
        for (const a of h.abilities ?? []) if (a) expect(data.heroAbilities[a]).toBeTruthy(); // known ids
      }
    }
  });

  it('текста для игрока в состоянии героев НЕТ: имя носит только место (AUD-13)', () => {
    const s = newGame();
    const mine = Object.values(s.heroes ?? {}).filter((h) => h.owner === 'p1');
    for (const h of mine) {
      if (h.grade === 'main') {
        // Имя МЕСТА: позывной живого игрока или дом сиденья. Из архетипа его не
        // собрать — поэтому оно и остаётся единственным `name` в состоянии.
        expect(h.name).toBe(s.players.p1!.name);
      } else {
        // Ростерный герой безымянен: рендер называет его по архетипу
        // (`heroDisplayName`), а ключ роты в состояние больше не уезжает.
        expect(h.name).toBeUndefined();
      }
      // Ни ключа локали, ни прозы каталога — что бы ни лежало в имени, это не текст.
      expect(h.name ?? '').not.toContain('hero.arch.');
      expect(h.name ?? '').not.toBe(data.heroes[h.archetype!]!.name);
    }
  });

  it('ability loadout = menu picks (≤ grade slots) + the archetype spawn markers', () => {
    const s = newGame();
    const mine = Object.values(s.heroes ?? {}).filter((h) => h.owner === 'p1');
    for (const h of mine) {
      // `abilities` — (string | null)[]: null = пустой слот, бюджет и маркеры — по занятым
      const abilities = (h.abilities ?? []).filter((a): a is string => a !== null);
      const markers = abilities.filter((a) => data.heroAbilities[a]!.type.startsWith('spawn_'));
      const picks = abilities.filter((a) => !data.heroAbilities[a]!.type.startsWith('spawn_'));
      expect(picks.length).toBeLessThanOrEqual(heroSlots(h.grade! as never)); // menu slot budget
      // the marker perks ride with the archetype identity, not the menu picks
      const expected = data.heroes[h.archetype!]!.startAbilities.filter((a) =>
        data.heroAbilities[a]!.type.startsWith('spawn_'),
      );
      expect(markers.sort()).toEqual([...expected].sort());
    }
  });
});

it('snapshots only equipped picks on creation', () => {
  const preset = { commander: ['scan', null] };
  const game = newGame({ ...DEFAULT_SETUP, heroSkillPresets: preset });
  const commander = Object.values(game.heroes!).find(h => h.owner === 'p1' && h.grade === 'main')!;
  expect(commander.equipped).toEqual(['rally_beacon', 'scan']);
  expect(commander.abilities).toContain('rally');
  preset.commander[0] = 'bulwark';
  expect(commander.equipped).toEqual(['rally_beacon', 'scan']);

});

it('locks exactly the signature in the existing grade budget for every starter', () => {
  const state = newGame();
  for (const hero of Object.values(state.heroes!).filter(h => h.owner === 'p1')) {
    const [fixed, ordinary] = hero.equipped!;
    expect(fixed).toBe(({ commander: 'rally_beacon', ravager: 'annihilate', vanguard: 'vanguard_impulse', warden: 'bulwark' } as Record<string,string>)[hero.archetype!]);
    expect(hero.equipped!.length).toBeLessThanOrEqual(data.heroGrades[hero.grade!]!.skillSlots);
    expect(order(state, unequipHeroAbility('p1', hero.id, fixed!), state.time).error).toBe('E_NO_ABILITY');
    if (ordinary) expect(order(state, unequipHeroAbility('p1', hero.id, ordinary), state.time).error).toBeUndefined();
  }
});
