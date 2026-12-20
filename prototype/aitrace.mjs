// ТРАССА ПРИКАЗОВ БОТА (SLIM-3) — сторож рефакторинга `src/ai.ts` и `src/aiTurn/`. Гоняет
// партии ботов на фиксированных сидах и снимает отпечаток каждого вызова `aiOrders`. Бот
// детерминирован, поэтому правка, которая не меняет его решений, даёт те же отпечатки.
//
//   node prototype/aitrace.mjs before.json              # снять трассу (~3 мин)
//   node prototype/aitrace.mjs after.json before.json   # снять и сравнить; расхождение — код 1
//
// Для каждой главы воспроизводим приказы тех же ИИ на фиксированном интервале.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const [OUT, BEFORE] = process.argv.slice(2);
if (!OUT) {
  console.error('usage: node prototype/aitrace.mjs <out.json> [before.json]');
  process.exit(2);
}

const res = await build({
  stdin: {
    contents:
      "export { freshSectorZeroProgress, prepareSectorZeroRun } from './decisions/sectorZeroProgress.ts';\n" +
      "export * from './prototype/src/game.ts';\n" +
      "export { pveState, pveModeId, PVE_MISSION_COUNT } from './packages/client/src/gameData.ts';\n",
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'es2020',
  write: false,
  logLevel: 'error',
});
const mod = { exports: {} };
new Function('module', 'exports', 'require', res.outputFiles[0].text)(mod, mod.exports, () => ({}));
const {
  kernel,
  data,
  aiOrders,
  HOUR,
  DAY,
  freshSectorZeroProgress, prepareSectorZeroRun, setMatchPveBoss,
  pveState,
  pveModeId,
  PVE_MISSION_COUNT,
  setMatchMode,
  setMatchTravelSpeed,
  setMatchVeteranPower,
  ctx: gameCtx,
} = mod.exports;

const STEP = 2 * HOUR; // каденция бота — та же, что у сервера, соло-драйвера и selfplay
const CASES = [];
// Главы: место игрока p1 молчит, играют места забега (то же правило, что `decisions/runAiSeats`).
for (let m = 0; m < PVE_MISSION_COUNT; m++)
  CASES.push({ name: `pve-${m + 1}`, pve: m, days: 10, seat: {} });

const short = (h) => h.digest('hex').slice(0, 16);

function run(c) {
  let state = prepareSectorZeroRun(pveState(data, c.pve, 'strong'),
    freshSectorZeroProgress(data, 'ai-trace'), data);
  setMatchPveBoss(true);
  setMatchMode(pveModeId(c.pve));
  setMatchTravelSpeed(5);
  setMatchVeteranPower(true);
  const ctx = (now) => gameCtx(now, state);
  const seats = Object.values(state.players)
    .filter((p) => p.id !== 'p1' && (!p.npc || p.ai === true))
    .map((p) => p.id);
  const all = createHash('sha256');
  const steps = [];
  const types = {};
  let orders = 0;
  let now = state.time ?? 0;
  const cap = now + (c.days + 1) * DAY;
  while (now < cap && state.match.status !== 'ended') {
    now += STEP;
    for (let k = 0; k < 10; k++) {
      const r = kernel.advanceTo(state, ctx(now));
      if (!r.ok) return { error: r.code };
      state = r.state;
      if (!r.partial) break;
    }
    if (state.match.status === 'ended') break;
    const step = createHash('sha256');
    for (const seat of seats) {
      const [posture, profile] = c.seat[seat] ?? ['expand', 'strong'];
      const out = aiOrders(state, seat, posture, profile);
      all.update(`${now}|${seat}|${JSON.stringify(out)}\n`);
      step.update(`${now}|${seat}|${JSON.stringify(out.map((a) => [a.type, a.payload]))}\n`);
      orders += out.length;
      for (const a of out) {
        types[a.type] = (types[a.type] ?? 0) + 1;
        const r = kernel.applyAction(state, a, ctx(now));
        if (r.ok) state = r.state;
      }
    }
    steps.push(short(step).slice(0, 12));
  }
  return {
    orders,
    types: Object.fromEntries(Object.entries(types).sort()),
    digest: short(all),
    finalState: short(createHash('sha256').update(JSON.stringify(state))),
    steps,
  };
}

const trace = {};
for (const c of CASES) {
  const t0 = performance.now();
  const r = (trace[c.name] = run(c));
  const secs = ((performance.now() - t0) / 1000).toFixed(1);
  console.log(
    `${c.name.padEnd(24)} orders=${String(r.orders).padStart(5)} kinds=${Object.keys(r.types ?? {}).length} digest=${r.digest} ${secs}s`,
  );
}
writeFileSync(OUT, JSON.stringify(trace, null, 1));

if (BEFORE) {
  const before = JSON.parse(readFileSync(BEFORE, 'utf8'));
  let diverged = 0;
  for (const [name, a] of Object.entries(trace)) {
    const b = before[name];
    if (!b) {
      console.log(`${name}: нет в ${BEFORE}`);
      diverged++;
      continue;
    }
    if (a.digest === b.digest && a.finalState === b.finalState) continue;
    diverged++;
    const at = a.steps.findIndex((s, i) => s !== b.steps[i]);
    console.log(`${name}: РАСХОЖДЕНИЕ${at < 0 ? ' (только id приказов)' : ` с шага ${at}`}`);
  }
  console.log(
    diverged === 0 ? `совпало: ${CASES.length} партий` : `расходится партий: ${diverged}`,
  );
  process.exit(diverged === 0 ? 0 : 1);
}
