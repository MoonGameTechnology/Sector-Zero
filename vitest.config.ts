import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { setupFiles: ['./localization/vitest.setup.ts'], include: ['packages/**/src/**/*.test.ts', 'prototype/src/**/*.test.ts', 'localization/**/*.test.ts', 'data/**/*.test.ts', 'decisions/**/*.test.ts', 'scripts/**/*.test.ts', 'desktop/*.test.mjs'], maxWorkers: 4 } });
