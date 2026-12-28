// Run only against fresh debug packages. Never replace or clear an existing installation.
// Build with gradle -p mobile/rustore -PofflineStore=true assembleDebug assembleDebugAndroidTest
// Then node mobile/rustore/soak.mjs [seconds]. ANDROID_SERIAL selects one device.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const seconds = Number(process.argv[2] ?? 90);
assert(Number.isInteger(seconds) && seconds >= 90 && seconds <= 480, 'Expected 90 to 480 seconds');
const namespace = 'com.moongametechnology.sectorzero';
const app = namespace + '.rustore.preview';
const test = app + '.test';
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', timeout: 90000 }).trim();
const apk = (folder, packageName) => {
  const dir = new URL('./build/outputs/apk/' + folder + '/', import.meta.url);
  const meta = JSON.parse(readFileSync(new URL('output-metadata.json', dir), 'utf8'));
  assert.equal(meta.applicationId, packageName);
  assert.equal(meta.elements.length, 1);
  return fileURLToPath(new URL(meta.elements[0].outputFile, dir));
};
const packages = [[app, apk('debug', app)], [test, apk('androidTest/debug', test)]];
assert.equal(adb('get-state'), 'device');
assert.equal(adb('shell', 'pm', 'list', 'packages', app), '', 'Use a clean device without the debug preview');

async function phase(name) {
  const runner = spawn('adb', [
    'shell', 'am', 'instrument', '-w', '-r',
    '-e', 'class', namespace + '.PlayerTest#offlineLoadAndRestore',
    '-e', 'soakPhase', name, '-e', 'seconds', String(seconds),
    test + '/androidx.test.runner.AndroidJUnitRunner',
  ], { timeout: (seconds + 210) * 1000, stdio: ['ignore', 'pipe', 'inherit'] });
  const result = new Promise((resolve) => runner.on('close', resolve));
  let killed = false, restored = false, passed = false;
  try {
    for await (const line of createInterface({ input: runner.stdout })) {
      if (line.startsWith('INSTRUMENTATION_STATUS: stack=') || line.trim().startsWith('at ' + namespace)) console.error(line);
      if (line === 'INSTRUMENTATION_STATUS_CODE: 0') passed = true;
      const probe = line.match(/^INSTRUMENTATION_STATUS: szProbe=(.*)$/)?.[1];
      if (!probe) continue;
      console.log('Sector Zero Android', probe);
      if (probe.startsWith('ready ') && name === 'play') {
        // Intentionally terminate the foreground process, including its test runner.
        // Never interpret a spontaneous crash, reload or absent marker as a success.
        assert.match(adb('shell', 'pidof', app), /^\d+$/);
        const gfx = adb('shell', 'dumpsys', 'gfxinfo', app);
        for (const row of gfx.split('\n').map(s => s.trim()).filter(s => /^(Total frames rendered|Janky frames|9[05]th percentile):/.test(s))) {
          console.log('Android window', row);
        }
        adb('shell', 'am', 'force-stop', app);
        for (let poll = 0; adb('shell', 'pidof ' + app + ' || true'); poll++) {
          assert(poll < 20, 'Preview did not stop');
          await sleep(200);
        }
        killed = true;
      }
      if (probe.startsWith('restored ')) restored = true;
    }
    const code = await result;
    if (name === 'play') assert(killed, 'Missing live checkpoint before force-stop');
    else assert(code === 0 && passed && restored, 'Cold resume failed');
  } finally {
    if (runner.exitCode === null) runner.kill();
  }
}

const installed = [];
try {
  for (const [id, file] of packages) {
    assert.match(adb('install', '-R', '-t', file), /Success/);
    installed.unshift(id);
  }
  await phase('play');
  await phase('restore');
} finally {
  for (const id of installed) adb('uninstall', id);
}
