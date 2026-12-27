import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

it('ships only Sector Zero entry points', () => {
  expect(readdirSync('prototype/dist').filter((f) => f.endsWith('.html')).sort()).toEqual([
    'sector-zero-dev.html', 'sector-zero-offline.html', 'sector-zero.html',
  ]);
  for (const file of ['sector-zero-dev.html', 'sector-zero-offline.html', 'sector-zero.html', 'yandex/index.html']) {
    const html = readFileSync(`prototype/dist/${file}`, 'utf8');
    expect(html).toContain('data-entry="sector-zero"');
    expect(html).toContain('Sector Zero');
    expect(html.includes('id="sz-data"')).toBe(file === 'sector-zero-offline.html');
    if (file === 'sector-zero-offline.html') expect(html).not.toContain('id="dev-notice"');
  }
});

it('builds without the multiplayer server or a sibling checkout', () => {
  expect(existsSync('packages/server')).toBe(false);
  for (const file of ['package.json', 'packages/client/package.json', 'packages/shared-core/package.json', 'packages/action-layer/package.json', 'packages/protocol/package.json']) {
    const manifest = JSON.parse(readFileSync(file, 'utf8')) as { dependencies?: Record<string, string> };
    expect(manifest.dependencies ?? {}).not.toHaveProperty('@void/server');
    for (const value of Object.values(manifest.dependencies ?? {})) {
      expect(value).not.toMatch(/MoonGame|file:|link:|git\+/);
    }
  }
});
