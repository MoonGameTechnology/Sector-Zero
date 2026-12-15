import { landerTroopCandidates, orderableTroop } from '../../decisions/landerTroops';
import { techNeed, type TechNeed } from '../../decisions/techNeed';
import { t } from '../../localization/runtime';
import { technologiesUnlocking, unitBuildSiteBlocker, type GameState } from '../../packages/shared-core/src/index';
import { data } from './gameData';
import { displayUnit, esc } from './format';
import { techWhyText } from './techOffer';

export interface LanderPayload {
  id: string;
  code: string | null;
  research: TechNeed | null;
}

/** A world can exclude every research that unlocks a troop. In that case the
 * server still rejects new orders, but there is no available research to offer. */
function excludedFromMatch(state: GameState, me: string, id: string): boolean {
  const excluded = state.techRules?.exclude;
  if (!excluded?.length) return false;
  const locks = technologiesUnlocking(data, 'unit', id, state);
  const completed = state.players[me]?.technologies?.completed ?? [];
  return locks.length > 0 && locks.every(tech => excluded.includes(tech) && !completed.includes(tech));
}

/** Network action probes can confirm the action type without checking its payload.
 * Use the match's research and production facilities even with such a probe. */
export function landerPayloads(
  state: GameState, me: string, planetId: string, hull: string,
  probe: (troop: string) => string | null,
): LanderPayload[] {
  const planet = state.planets[planetId];
  return landerTroopCandidates(data, data.units[hull]!).flatMap(id => {
    const orderCode = probe(id);
    if (orderCode === 'E_FORBIDDEN') return [];
    const research = techNeed(state, me, data, 'unit', id);
    const siteCode = planet ? unitBuildSiteBlocker(planet, data.units[id]!, data) : 'E_NO_PLANET';
    let code = siteCode ?? orderCode;
    if (research) code = 'E_TECH_LOCKED';
    else if (excludedFromMatch(state, me, id)) code = 'E_NOT_IN_MATCH';
    return [{ id, code, research }];
  });
}

export function payloadSelect(
  choices: readonly LanderPayload[], selected: string | undefined,
  count: number, reason: (code: string) => string,
): string {
  const label = t('yard.cost.troop', { n: String(count) });
  const empty = choices.some(c => orderableTroop(c.code)) ? ''
    : `<option value="" disabled selected hidden>${esc(t('yard.troop.none'))}</option>`;
  const rows = choices.map(({ id, code, research }) => {
    const blocked = !orderableTroop(code);
    const detail = research ? techWhyText(research) : blocked && code ? reason(code) : '';
    const name = displayUnit(id) + (detail ? ' — 🔒 ' + detail : '');
    return `<option value="${esc(id)}"${blocked ? ' disabled' : id === selected ? ' selected' : ''}>${esc(name)}</option>`;
  });
  return `<div class="cn-trow"><label class="cn-cl" for="cn-troop">${esc(label)}</label>` +
    `<select class="cn-plan" id="cn-troop">${empty}${rows.join('')}</select></div>`;
}
