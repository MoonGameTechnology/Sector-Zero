import type { GameData } from '../../packages/shared-core/src/data/schemas';
import {
  moduleContribution,
  moduleStarMultiplier,
} from '../../packages/shared-core/src/util/loadout';
import { t } from '../../localization/runtime';
import { effectChip, moduleCycleChips } from './moduleEffect';
import { roundedModuleStat } from '../../decisions/perHourShare';
export const special: Record<string, string> = {
  radar_module: 'kit.scan',
  rocket_mine_layer: 'kit.carrier-hint',
  repair_tender: 'kit.repair-focus',
  revival_pod: 'kit.return',
  tractor_beam: 'kit.beam',
  siege_platform: 'kit.shell',
  cloak_field: 'kit.silent',
};

/** Mechanics only. Callers format the same strings as a card, a dialog or a shipyard row. */
export function moduleReadout(id: string, data: GameData, stars = 0, grade?: string) {
  const def = data.modules[id]!;
  const mine = def.rocketMine;
  const values = moduleContribution(id, stars, data, grade);
  if (values.cargoCapacity !== undefined) values.cargoCapacity = Math.round(values.cargoCapacity);
  const effect = mine
    ? t('kit.mine', {
        n: roundedModuleStat(mine.damage * moduleStarMultiplier(stars, data)),
        m: mine.armHours * 60,
        h: mine.cooldownHours,
        max: mine.maxActive,
      })
    : Object.entries(values)
        .map(([k, v]) => effectChip(k, v))
        .join(' · ');
  const text = def.description ? t(def.description) : '';
  return {
    effect,
    charge: mine?.cost,
    description: text === def.description ? '' : text,
    cycles: moduleCycleChips(def, data, stars),
    ability: special[id] ? '★ ' + t('rarity.legendary') + ' · ' + t(special[id]!) : '',
  };
}
