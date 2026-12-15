interface Loss {
  owner: string | null;
  lost?: number;
}
const reports = new Map<string, { round: number; sides: Loss[] }>();

export function rememberGroundRound(id: string, sides: Loss[], round: number): void {
  reports.delete(id);
  reports.set(id, { round, sides });
  if (reports.size > 64) reports.delete(reports.keys().next().value!);
}

export function groundRoundLoss(
  id: string,
  index: number,
  owner: string | null,
  round: number,
): number | undefined {
  const report = reports.get(id);
  if (!report || round !== report.round) return undefined;
  const side = report.sides[index];
  return side?.owner === owner ? side.lost : undefined;
}

export function clearGroundRounds(): void {
  reports.clear();
}
