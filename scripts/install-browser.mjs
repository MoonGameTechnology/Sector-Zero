import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const playwright = createRequire(require.resolve('@playwright/mcp/package.json'));
const result = spawnSync(process.execPath, [join(dirname(playwright.resolve('playwright-core/package.json')), 'cli.js'), 'install', 'chromium'], { stdio: 'inherit' });
process.exit(result.status ?? 1);
