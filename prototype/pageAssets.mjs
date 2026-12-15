// Small build helpers for the page markup, kept out of build.mjs (SLIM-1 size guard).
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';

// The hub's bottom tabs use the same Phosphor set as the match HUD (holographicIcons.ts), not
// Unicode glyphs that each system draws its own way (UI audit 2026-12-09, finding 10).
const phosphor = JSON.parse(
  readFileSync(new URL('./src/art/phosphor/icons.json', import.meta.url), 'utf8'),
);

/** Static controls share the wallet's artwork, including in the single-file build. */
export function currencyImage(asset) {
  const bytes = readFileSync(new URL(`./assets/${asset}.svg`, import.meta.url));
  return `<img class="currency-icon" width="18" height="18" alt="" src="data:image/svg+xml;base64,${bytes.toString('base64')}">`;
}

/** A vendored Phosphor icon as inline, decorative SVG. */
export const hubIcon = (name) =>
  phosphor[name].replace('<svg ', '<svg focusable="false" aria-hidden="true" ');

/**
 * Inline sheets are minified like the platform target's file: 860 developer comments
 * (192 KB, with notes and a link to a private mockup) went out to every player (UI audit
 * 2026-12-09, finding 17). The CSP hash is taken from the finished page, so minifying keeps it valid.
 */
let minified;
/** `make()` once per build: every page target inlines the same sheets. */
export const minifiedCss = (make) =>
  (minified ??= transformSync(make(), {
    loader: 'css',
    minifyWhitespace: true,
    charset: 'utf8',
    legalComments: 'inline',
  }).code);
