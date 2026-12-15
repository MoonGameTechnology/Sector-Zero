import { validHeroPreset, type HeroSkillPresets, type GalacticHeroProgress } from '../../packages/shared-core/src/util/heroSkillPreset';
import { data } from './gameData';
import { readLocal, writeLocal } from './localStore';
import type { MetaSession } from './metaEconomyClient';

export function heroPresetKey(base: string | undefined, nick: string): string {
  return 'vd.hero-skills.' + JSON.stringify([base ?? 'local', nick.trim().toLowerCase()]);
}

function parse(value: unknown): HeroSkillPresets {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([id, slots]) => validHeroPreset(id, slots, data)));
}

export function readHeroPresets(key: string): HeroSkillPresets {
  try { return parse(JSON.parse(readLocal(key) ?? '{}')); } catch { return {}; }
}

export function createHeroPresetClient(key: () => string, session: () => Promise<MetaSession | null>, paint: () => void) {
  let generation = 0;
  let busy = false;
  let saving = false;
  let failed = false;
  let values: HeroSkillPresets = {};
  let progress: GalacticHeroProgress | undefined;
  const update = async (change?: { hero: string; slots: (string | null)[] } | { hero: string; from: number }) => {
    if (saving || (change && busy)) return;
    saving = !!change;
    const revision = ++generation;
    const owner = key();
    const current = () => revision === generation && owner === key();
    busy = true;
    failed = false;
    paint();
    try {
      const auth = await session();
      if (!current()) return;
      let next = readHeroPresets(owner);
      let nextProgress = change ? progress : undefined;
      if (auth) {
        const headers = { authorization: 'Bearer ' + auth.token };
        const path = auth.base + '/arsenal/';
        if (change) {
          const upgrade = 'from' in change;
          const response = await fetch(path + (upgrade ? 'hero-stars/' : 'hero-skills/') + encodeURIComponent(change.hero), {
            method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
            body: JSON.stringify(upgrade ? { from: change.from } : change.slots),
          });
          if (!response.ok) throw new Error('E_NETWORK');
          if (upgrade) nextProgress = await response.json() as GalacticHeroProgress;
        } else {
          const [skills, stars] = await Promise.all([
            fetch(path + 'hero-skills', { headers }), fetch(path + 'hero-stars', { headers }),
          ]);
          if (!skills.ok || (!stars.ok && stars.status !== 404)) throw new Error('E_NETWORK');
          next = parse(await skills.json());
          if (stars.ok) nextProgress = await stars.json() as GalacticHeroProgress;
        }
      }
      if (!current()) return;
      progress = nextProgress;
      if (change && 'slots' in change) next[change.hero] = [...change.slots];
      values = next;
      writeLocal(owner, JSON.stringify(values));
    } catch {
      if (current()) failed = true;
    } finally {
      if (current()) { busy = false; saving = false; paint(); }
    }
  };
  return {
    update,
    state: () => ({ ...(progress ? { heroProgress: progress } : {}), presets: values, presetBusy: busy, presetFailed: failed }),
    forget: () => { generation++; saving = false; busy = false; failed = false; values = {}; progress = undefined; },
  };
}
