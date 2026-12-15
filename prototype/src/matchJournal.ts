/** The journal contains the player's already-rendered lines. Restoring one does not
 * run domain events again (which would play effects or issue UI notifications). */
import type { LogEntry } from './eventLogView';
import type { RecapEvent } from './recap';
import { EVENT_LOG_MAX, LOG_LINES, pushBounded } from './noteLog';

export interface JournalStore {
  read(key: string): Promise<LogEntry[]>;
  append(key: string, rows: readonly LogEntry[]): Promise<void>;
}

function mergeRows(previous: readonly LogEntry[], incoming: readonly LogEntry[]): LogEntry[] {
  // A report may repeat while the game clock is paused. Match occurrences one for
  // one across snapshots so another tab can save the same reports without doubling them.
  const remaining = new Map<string, number>();
  const identity = (row: LogEntry) => JSON.stringify([row.time, row.msg, row.at]);
  const rows = [...previous];
  for (const row of previous) {
    const key = identity(row);
    remaining.set(key, (remaining.get(key) ?? 0) + 1);
  }
  for (const row of incoming) {
    const key = identity(row);
    const count = remaining.get(key) ?? 0;
    if (count > 0) remaining.set(key, count - 1);
    else rows.push(row);
  }
  return rows.sort((a, b) => a.time - b.time).slice(-EVENT_LOG_MAX);
}

export class MatchJournal {
  readonly lines: LogEntry[] = [];
  readonly recap: RecapEvent[] = [];
  version = 0;
  private active?: { key: string; store: JournalStore };
  private dirty = false;

  record(row: LogEntry): void {
    this.display(row);
    if (!this.active || this.dirty) return;
    this.dirty = true;
    queueMicrotask(() => this.flush());
  }

  close(): void {
    this.flush();
    this.active = undefined;
  }

  reset(): void {
    this.close();
    this.lines.length = 0;
    this.recap.length = 0;
    this.version++;
  }

  async open(key: string, store: JournalStore): Promise<void> {
    if (this.active?.key === key) return;
    this.reset();
    const scope = this.active = { key, store };
    const saved = await store.read(key).catch(() => []);
    if (this.active !== scope || !saved.length) return;
    // A live delta may have arrived while IndexedDB was opening or reading.
    const current = this.rows();
    this.lines.length = 0;
    this.recap.length = 0;
    for (const row of mergeRows(saved, current)) this.display(row);
  }

  private display(row: LogEntry): void {
    pushBounded(this.lines, row, LOG_LINES);
    pushBounded(this.recap, { at: row.time, text: row.msg, anchor: row.at }, EVENT_LOG_MAX);
    this.version++;
  }

  private rows(): LogEntry[] {
    return this.recap.map(({ at: time, text: msg, anchor }) =>
      anchor === undefined ? { time, msg } : { time, msg, at: anchor });
  }

  private flush(): void {
    if (!this.dirty || !this.active) return;
    this.dirty = false;
    void this.active.store.append(this.active.key, this.rows()).catch(() => {});
  }
}

export const matchJournal = new MatchJournal();

const STORE = 'history';
let opening: Promise<IDBDatabase | null> | undefined;
function database(): Promise<IDBDatabase | null> {
  if (!opening) {
    opening = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const req = indexedDB.open('averion-match-journal', 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => { db.close(); opening = undefined; };
          resolve(db);
        };
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
  }
  return opening;
}

function validRows(value: unknown): LogEntry[] {
  if (!Array.isArray(value)) return [];
  return value.slice(-EVENT_LOG_MAX).filter((row): row is LogEntry => row && Number.isFinite(row.time)
    && typeof row.msg === 'string' && (row.at === undefined || typeof row.at === 'string'));
}

export const journalStore: JournalStore = {
  async read(key) {
    const db = await database();
    if (!db) return [];
    return new Promise((resolve, reject) => {
      const req = db.transaction(STORE).objectStore(STORE).get(key);
      req.onsuccess = () => resolve(validRows(req.result));
      req.onerror = () => reject(req.error);
    });
  },
  async append(key, incoming) {
    const db = await database();
    if (!db) return;
    // IndexedDB serializes competing read-write transactions across tabs.
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const prior = store.get(key);
      prior.onsuccess = () => store.put(mergeRows(validRows(prior.result), incoming), key);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  },
};
