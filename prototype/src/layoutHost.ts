/**
 * M5.3 — a generated board drawn off the main thread (owner 2026-12-03). A layout takes
 * 0.3–2 s to draw (FFA-50 the least, 3 на 3 the most); drawn on the host's own thread it
 * would stall every other room for that long. So the host draws it in a worker
 * (`layoutWorker.ts`, bundled next to the server as `layout-worker.mjs`) and keeps the last
 * few: a new room and its players' previews ask for the same layout.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { generateGalaxy, isGeneratedMap, type FfaLayout, type GeneratedMap } from './galaxyGenerator';
import { primeLayout } from './mapCatalog';

const WORKER = new URL('./layout-worker.mjs', import.meta.url);
/** Layouts kept, least recently asked first. */
const KEEP = 8;
const drawn = new Map<string, Promise<FfaLayout>>();

export function drawLayout(id: GeneratedMap, seed: string): Promise<FfaLayout> {
  const key = id + '/' + seed;
  const kept = drawn.get(key);
  drawn.delete(key);
  const layout = kept ?? inWorker(id, seed);
  drawn.set(key, layout);
  while (drawn.size > KEEP) drawn.delete(drawn.keys().next().value!);
  return layout;
}

function inWorker(id: GeneratedMap, seed: string): Promise<FfaLayout> {
  // Run from the TypeScript sources (tests) there is no worker bundle: draw on this thread.
  // A worker that fails draws here too — the same layout, only slower.
  const here = () => generateGalaxy(id, seed);
  if (!existsSync(fileURLToPath(WORKER))) return Promise.resolve().then(here);
  return new Promise<FfaLayout>((resolve, reject) => {
    const worker = new Worker(WORKER, { workerData: { id, seed } });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) => reject(new Error('E_LAYOUT_WORKER_EXIT:' + code)));
  }).catch(here);
}

/** The drawn layout of a generated board; `null` for an authored one. */
export async function generatedLayout(mapId: string, seed: string): Promise<FfaLayout | null> {
  return isGeneratedMap(mapId) ? drawLayout(mapId, seed) : null;
}

/** Before `newGame` lays out a new match: a generated board is drawn in a worker and becomes
 *  the one `mapPreset(mapId, seed)` returns (`primeLayout`), so `newGame` does not draw it on
 *  the host's thread. Nothing to do for an authored board. */
export async function prepareBoard(mapId: string, seed: string): Promise<void> {
  if (isGeneratedMap(mapId)) primeLayout(mapId, seed, await drawLayout(mapId, seed));
}
