import type { SectorZeroProgress } from './sectorZeroProgress';

/** Persist the invoice and currency in the same sealed profile. A failed acknowledgement
 * may return this invoice again, including after restarting the application. */
export function applyStoreGrant(p: SectorZeroProgress, receipt: string, amount: number): SectorZeroProgress | null {
  if (!/^[1-9][0-9]{0,18}$/.test(receipt) || !Number.isSafeInteger(amount) || amount <= 0) return null;
  if (p.storeInvoices?.includes(receipt)) return p;
  if (!Number.isSafeInteger(p.sovereigns + amount)) return null;
  return { ...p, sovereigns: p.sovereigns + amount, storeInvoices: [...(p.storeInvoices ?? []), receipt] };
}
