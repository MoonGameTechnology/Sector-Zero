/** M5.3 — the worker `layoutHost.ts` starts: draws one generated board and hands it back. */
import { parentPort, workerData } from 'node:worker_threads';
import { generateGalaxy, type GeneratedMap } from './galaxyGenerator';

const { id, seed } = workerData as { id: GeneratedMap; seed: string };
parentPort!.postMessage(generateGalaxy(id, seed));
