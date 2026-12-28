// A repeatable report, separate from pass/fail economy regressions in Vitest.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
const stepsPerHour = process.argv.includes('--ten-minutes') ? 6 : 1;
const clock = process.argv.includes('--campaign-clock') ? 'campaign' : 'historical';
const baseline = process.argv.indexOf('--maps-from');
const ref = baseline >= 0 ? process.argv[baseline + 1] : null;
if (baseline >= 0 && !ref) throw new Error('--maps-from requires a Git revision');
const plugins = ref
  ? [
      {
        name: 'baseline-chapter-maps',
        setup(builder) {
          builder.onLoad({ filter: /[/\\]data[/\\]maps[/\\]pve-[1-6]\.json$/ }, (args) => ({
            contents: execFileSync(
              'git',
              ['show', `${ref}:data/maps/${args.path.split(/[/\\]/).at(-1)}`],
              { encoding: 'utf8' },
            ),
            loader: 'json',
          }));
        },
      },
    ]
  : [];
const bundle = await build({
  entryPoints: ['prototype/runEconomy.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  plugins,
});
const { measureRunEconomy } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`
);
for (let mission = 0; mission < 6; mission++)
  for (const difficulty of ['weak', 'strong']) {
    for (const policy of ['idle', 'industry', 'defense', 'fleet'])
      console.log(JSON.stringify(measureRunEconomy(mission, difficulty, policy, true, undefined, stepsPerHour, clock)));
  }
