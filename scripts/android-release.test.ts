import { afterEach, expect, it, vi } from 'vitest';
import { androidDownload, parseAndroidRelease } from '../cloudflare/android';
const bytes = new TextEncoder().encode('fake-signed-apk-for-transport-test');
const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
const version = { versionCode: 4, versionName: '1.0.4', sha256: hash };
const release = (data: object = version) => ({ body: `Android\n<!-- sector-zero-android ${JSON.stringify(data)} -->`, assets: [{ id: 42, name: 'sector-zero.apk' }] });
afterEach(() => vi.restoreAllMocks());
it('accepts only a bounded version with an APK asset and SHA-256', () => {
  expect(parseAndroidRelease(release())).toEqual({ ...version, assetId: 42 });
  expect(parseAndroidRelease(release({ ...version, versionCode: -1 }))).toBeNull();
  expect(parseAndroidRelease(release({ ...version, sha256: 'bad' }))).toBeNull();
  expect(parseAndroidRelease({ ...release(), assets: [] })).toBeNull();
  expect(parseAndroidRelease({ body: 'not metadata', assets: [] })).toBeNull();
});
it('serves own-origin update URLs and verifies downloaded bytes before serving an APK', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async input => String(input).includes('/releases/tags/') ? Response.json(release()) : new Response(bytes));
  const manifest = await androidDownload(new Request('https://sector-zero.test/android/version.json'), { ANDROID_RELEASE_TOKEN: 'fake-private-repository-token' });
  expect((await manifest.json() as { apkUrl: string }).apkUrl).toBe('https://sector-zero.test/downloads/sector-zero.apk?v=4');
  const apk = await androidDownload(new Request('https://sector-zero.test/downloads/sector-zero.apk'), {});
  expect(apk.status).toBe(200); expect(await apk.text()).toBe(new TextDecoder().decode(bytes));
  fetch.mockImplementation(async input => String(input).includes('/releases/tags/') ? Response.json(release()) : new Response('corrupt'));
  expect((await androidDownload(new Request('https://sector-zero.test/downloads/sector-zero.apk'), {})).status).toBe(503);
});
it('does not forward a private repository token to a download redirect', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.includes('/releases/tags/')) return Response.json(release());
    if (url.includes('/releases/assets/')) {
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer fake-token');
      return new Response(null, { status: 302, headers: { Location: 'https://release-assets.githubusercontent.com/test.apk' } });
    }
    expect(init?.headers).toBeUndefined(); return new Response(bytes);
  });
  expect((await androidDownload(new Request('https://sector-zero.test/downloads/sector-zero.apk'), { ANDROID_RELEASE_TOKEN: 'fake-token' })).status).toBe(200);
  expect(fetch).toHaveBeenCalledTimes(3);
});
it('refuses redirects to unrelated origins', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async input => String(input).includes('/releases/tags/') ? Response.json(release()) : new Response(null, { status: 302, headers: { Location: 'https://evil.test/file' } }));
  expect((await androidDownload(new Request('https://sector-zero.test/downloads/sector-zero.apk'), { ANDROID_RELEASE_TOKEN: 'fake-token' })).status).toBe(503);
});
