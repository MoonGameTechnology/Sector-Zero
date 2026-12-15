/** Account switching checkpoints each identity before touching the game's fixed keys.
 * A first login can bring guest progress; a different account never inherits it. */
const OWNER = 'sector-zero.cloudflare.owner.v1';
const BACKUP = 'sector-zero.cloudflare.local.v1:';
const KEYS = ['sector-zero.progress.unverified.v1', 'sector-zero.progress.v1', 'sector-zero.progress.shadow.v1', 'sector-zero.cloud.v1', 'void.run.v1', 'void.run.portable.v1', 'void.pveMission', 'void.pveDifficulty'];
type Snapshot = Record<string, string | null>;

export function switchLocalAccount(storage: Storage, target: string): void {
  const owner = storage.getItem(OWNER) ?? 'guest';
  if (owner === target) return;
  const before: Snapshot = Object.fromEntries(KEYS.map(key => [key, storage.getItem(key)]));
  // Quota errors must not erase the only copy of someone's progress.
  const backup = JSON.stringify(before);
  storage.setItem(BACKUP + owner, backup);
  if (storage.getItem(BACKUP + owner) !== backup) throw new Error('E_LOCAL_BACKUP');
  let next: Snapshot = {};
  const saved = storage.getItem(BACKUP + target);
  if (saved) {
    const value: unknown = JSON.parse(saved);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('E_LOCAL_BACKUP');
    next = value as Snapshot;
    if (Object.values(next).some(v => v !== null && typeof v !== 'string')) throw new Error('E_LOCAL_BACKUP');
  } else if (owner === 'guest' && target !== 'guest') {
    next = before; // explicit first login: the cloud reconciler offers a choice if needed
  }
  try {
    for (const key of KEYS) {
      const value = next[key];
      if (typeof value === 'string') storage.setItem(key, value);
      else storage.removeItem(key);
    }
    storage.setItem(OWNER, target);
  } catch (error) {
    // The durable backup above remains even if restoring the active slots also fails.
    for (const key of KEYS) {
      try { const value = before[key]; if (value === null || value === undefined) storage.removeItem(key); else storage.setItem(key, value); } catch { /* checkpoint remains */ }
    }
    throw error;
  }
}
