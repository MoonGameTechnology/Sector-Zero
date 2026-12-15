import type { GameData } from '../data/schemas';
import { scientistsOf, type Player } from '../state/gameState';

export function scientistResearchHours(
  player: Player | undefined,
  data: GameData,
  tech: { branch?: string; researchTimeHours: number },
): number {
  const hasSpecialist =
    player?.accountCollections &&
    tech.branch &&
    scientistsOf(player).some((chosen) => data.scientists[chosen.id]?.branch === tech.branch);
  return hasSpecialist ? tech.researchTimeHours * 0.9 : tech.researchTimeHours;
}
