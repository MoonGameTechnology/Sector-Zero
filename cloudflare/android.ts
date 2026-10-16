const RELEASE = 'https://api.github.com/repos/MoonGameTechnology/Sector-Zero/releases/tags/android';
export interface AndroidEnv { ANDROID_RELEASE_TOKEN?: string }
const githubHeaders = (env: AndroidEnv, accept: string) => ({ Accept: accept, 'User-Agent': 'Sector-Zero-Updater', ...(env.ANDROID_RELEASE_TOKEN ? { Authorization: `Bearer ${env.ANDROID_RELEASE_TOKEN}` } : {}) });
const reply = (value: unknown, status: number) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export function parseAndroidRelease(value: unknown): { versionCode: number; versionName: string; sha256: string; assetId: number } | null {
  if (!value || typeof value !== 'object') return null;
  const release = value as { body?: unknown; assets?: Array<{ name?: unknown; id?: unknown }> };
  const asset = Array.isArray(release.assets) ? release.assets.find(a => a.name === 'sector-zero.apk') : null;
  if (typeof release.body !== 'string' || !Number.isSafeInteger(asset?.id) || Number(asset?.id) < 1) return null;
  const marker = /<!-- sector-zero-android (\{[^\n]+\}) -->/.exec(release.body)?.[1];
  if (!marker) return null;
  try {
    const version = JSON.parse(marker) as { versionCode: number; versionName: string; sha256: string };
    return Number.isSafeInteger(version.versionCode) && version.versionCode > 0 && version.versionCode <= 2_100_000_000 &&
      typeof version.versionName === 'string' && /^[a-zA-Z0-9.+-]{1,40}$/.test(version.versionName) && /^[a-f0-9]{64}$/.test(version.sha256) ? { ...version, assetId: Number(asset!.id) } : null;
  } catch { return null; }
}

/** Public updates are fetched through our own stable Cloudflare URLs. */
export async function androidDownload(request: Request, env: AndroidEnv): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return reply({ error: 'E_METHOD' }, 405);
  const url = new URL(request.url);
  const cache = typeof caches === 'undefined' ? null : await caches.open('sector-zero-android');
  const key = new Request(url.origin + '/android/version.json');
  let manifest = await cache?.match(key);
  if (!manifest) {
    const upstream = await fetch(RELEASE, { headers: githubHeaders(env, 'application/vnd.github+json'), signal: AbortSignal.timeout(8000) });
    if (!upstream.ok) return reply({ error: 'E_ANDROID_UNAVAILABLE' }, 503);
    const version = parseAndroidRelease(await upstream.json());
    if (!version) return reply({ error: 'E_ANDROID_UNAVAILABLE' }, 503);
    manifest = new Response(JSON.stringify({ ...version, apkUrl: `${url.origin}/downloads/sector-zero.apk?v=${version.versionCode}` }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' } });
    await cache?.put(key, manifest.clone());
  }
  if (url.pathname === '/android/version.json') return manifest;
  const version = await manifest.json() as { sha256: string; assetId: number };
  let upstream = await fetch(`https://api.github.com/repos/MoonGameTechnology/Sector-Zero/releases/assets/${version.assetId}`, { headers: githubHeaders(env, 'application/octet-stream'), redirect: 'manual', signal: AbortSignal.timeout(15000) });
  if (upstream.status === 302) {
    const location = new URL(upstream.headers.get('Location') ?? '');
    if (location.protocol !== 'https:' || location.hostname !== 'release-assets.githubusercontent.com' || location.username || location.password || location.port) return reply({ error: 'E_ANDROID_UNAVAILABLE' }, 503);
    // The private repository token is sent only to GitHub API, never to its CDN.
    upstream = await fetch(location, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  }
  if (!upstream.ok || Number(upstream.headers.get('Content-Length') ?? 0) > 25 * 1024 * 1024) return reply({ error: 'E_ANDROID_UNAVAILABLE' }, 503);
  const reader = upstream.body!.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  while (true) {
    const chunk = await reader.read(); if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > 25 * 1024 * 1024) { await reader.cancel(); return reply({ error: 'E_ANDROID_UNAVAILABLE' }, 503); }
    chunks.push(chunk.value);
  }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
  if (hash !== version.sha256) return reply({ error: 'E_ANDROID_UNAVAILABLE' }, 503);
  return new Response(request.method === 'HEAD' ? null : bytes, { headers: {
    'Content-Type': 'application/vnd.android.package-archive', 'Content-Disposition': 'attachment; filename="sector-zero.apk"',
    'Content-Length': String(size), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  } });
}
