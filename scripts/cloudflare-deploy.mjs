// Resolve the owner's EXISTING D1 by name; never provision an accidental second DB.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
const root = resolve(import.meta.dirname, '..');
const run = (args, capture = false) => execFileSync(process.execPath, [resolve(root, 'node_modules/wrangler/bin/wrangler.js'), ...args], {
  cwd: root, encoding: 'utf8', stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
});
const config = JSON.parse(readFileSync(resolve(root, 'wrangler.jsonc'), 'utf8'));
const databases = JSON.parse(run(['d1', 'list', '--json'], true));
const database = databases.find(db => db.name === 'sector-zero');
if (!database?.uuid) throw new Error('D1 database sector-zero was not found in this Cloudflare account. Create it or select the correct account.');
config.main = resolve(root, config.main);
config.assets.directory = resolve(root, config.assets.directory);
config.d1_databases[0].database_id = database.uuid;
config.d1_databases[0].migrations_dir = resolve(root, config.d1_databases[0].migrations_dir);
const dir = resolve(root, '.wrangler'); mkdirSync(dir, { recursive: true });
const path = resolve(dir, 'deploy.json'); writeFileSync(path, JSON.stringify(config, null, 2));
run(['d1', 'migrations', 'apply', 'sector-zero', '--remote', '--config', path]);
run(['deploy', '--config', path]);
