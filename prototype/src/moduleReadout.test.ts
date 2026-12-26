import { describe, it, expect, afterEach } from 'vitest';
import { LOCALE_IDS, LOCALE, setLocale } from '../../localization/runtime';
import { sectorModuleIds } from '../../decisions/sectorZeroProgress';
import { data } from './gameData';
import { moduleReadout } from './moduleReadout';
import { STAT_KEY } from './moduleEffect';

const locale = LOCALE;
afterEach(() => setLocale(locale));
describe('module cards, shop and shipyard', () => {
  it.each(LOCALE_IDS)('renders every campaign module in %s', (lang) => {
    setLocale(lang);
    const ids = sectorModuleIds(data);
    expect(ids.length).toBeGreaterThanOrEqual(19);
    for (const id of ids) {
      const r = moduleReadout(id, data, 2, 'legendary');
      expect(r.effect, id).toMatch(/\d/);
      expect([r.effect, ...r.cycles, r.ability].join(' '), id).not.toMatch(
        /(?:module-cycle|stat|kit|loadout)\.|shuttleDamage|undefined|NaN/,
      );
      for (const key of Object.keys(data.modules[id]!.effects.stats))
        expect(STAT_KEY[key], id).toBeTruthy();
    }
    expect(moduleReadout('rocket_mine_layer', data).effect).toContain('80');
    expect(moduleReadout('cargo_bay', data, 1).effect).toContain('+6');
  });
});
