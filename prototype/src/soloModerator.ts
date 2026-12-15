/** Capability returned by the authenticated commander endpoint for this hub visit. */
export let soloModerator = false;
export let revealSoloMap = false;

export function setSoloModerator(enabled: boolean): void {
  soloModerator = enabled;
  revealSoloMap = false;
}

export function setSoloReveal(reveal: boolean): void {
  revealSoloMap = soloModerator && reveal;
}
