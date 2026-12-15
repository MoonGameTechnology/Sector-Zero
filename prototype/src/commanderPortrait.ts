import type { ProfileAppearance } from '../../packages/protocol/src/playerProfile';
import { portraitSrc } from './profileStudio';

// Updated alongside the hub avatar. The map loop never reads storage or requests profiles.
let saved: ProfileAppearance | undefined;

export function setCommanderAppearance(appearance: ProfileAppearance | undefined): void {
  saved = appearance;
}

export const commanderAppearance = () => saved;
export const commanderFace = (archetype: string | undefined) =>
  saved && archetype === 'commander' ? portraitSrc(saved) : undefined;
