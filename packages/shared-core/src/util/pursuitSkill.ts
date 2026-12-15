/** Account-wide levels of the legendary pursuit skill. Durations use game hours. */
export const pursuitLevels = [
  { hours: 6, speedBonus: 0.10 },
  { hours: 10, speedBonus: 0.13 },
  { hours: 16, speedBonus: 0.16 },
  { hours: 24, speedBonus: 0.20 },
] as const;

export function pursuitLevel(rank: number | undefined) {
  return typeof rank === 'number' && Number.isInteger(rank) ? pursuitLevels[rank - 1] : undefined;
}
