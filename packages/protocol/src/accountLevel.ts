/** Same progression as commander XP, with logarithmic work even for large totals. */
export function accountLevel(xp: number): { level: number; earned: number; needed: number } {
  const total = Number.isSafeInteger(xp) && xp >= 0 ? xp : 0;
  const spent = (n: number): number => 25 * n * (n + 3);
  let low = 0,
    high = 20_000_000;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (spent(mid) <= total) low = mid;
    else high = mid - 1;
  }
  return { level: low + 1, earned: total - spent(low), needed: 100 + low * 50 };
}
