/**
 * Line icons of the result panel (owner's mock 2026-12-02): drawn in the manner of the
 * Phosphor set the command bar already uses (`holographicIcons.ts`) — 256 grid, 16 stroke,
 * round joins — instead of font glyphs (⬣ ⛴ ⚔), which some systems draw as emoji (a sea
 * ship for «fleets»). Colour comes from CSS (`currentColor`): the outcome and the
 * currencies carry their theme colour, everything else the panel's cyan.
 */
const PATHS = {
  win: '<path d="M56 56v56a72 72 0 0 0 144 0V56z"/><path d="M96 224h64M128 184v40"/><path d="M200 128h8a32 32 0 0 0 32-32V80a8 8 0 0 0-8-8h-32M56 128h-8a32 32 0 0 1-32-32V80a8 8 0 0 1 8-8h32"/>',
  lose: '<path d="M40 56h176v56c0 84-88 112-88 112s-88-28-88-112z"/><path d="M136 64l-28 56 36 16-28 56"/>',
  draw: '<circle cx="128" cy="128" r="96"/><path d="M80 108h96M80 148h96"/>',
  province: '<path d="M128 24l88 48v112l-88 48-88-48V72z"/><circle cx="128" cy="128" r="20"/>',
  fleet: '<path d="M32 72l192 56-192 56 40-56z"/><path d="M72 128h56"/>',
  troops:
    '<path d="M68 132a60 60 0 0 1 120 0"/><path d="M52 132h152"/><path d="M88 132v32a16 16 0 0 0 16 16h48a16 16 0 0 0 16-16v-32"/><path d="M104 152h48"/><path d="M36 232c0-28 40-48 92-48s92 20 92 48"/>',
  clock: '<circle cx="128" cy="140" r="84"/><path d="M128 92v48l32 24M104 24h48"/>',
  lost: '<path d="M128 32l96 176H32z"/><path d="M128 104v48M128 184v4"/>',
  destroyed: '<circle cx="128" cy="128" r="84"/><circle cx="128" cy="128" r="32"/><path d="M128 24v48M128 184v48M24 128h48M184 128h48"/>',
  xp: '<path d="M128 28l30 62 68 9-50 47 13 67-61-33-61 33 13-67-50-47 68-9z"/>',
  like: '<path d="M32 104h48v104H32a8 8 0 0 1-8-8v-88a8 8 0 0 1 8-8z"/><path d="M80 104l40-80a32 32 0 0 1 32 32v24h64a16 16 0 0 1 15.9 18l-12 96a16 16 0 0 1-15.9 14H80"/>',
  wait: '<path d="M64 32h128M64 224h128M72 32c0 56 56 64 56 96s-56 40-56 96M184 32c0 56-56 64-56 96s56 40 56 96"/>',
} as const;

export type EndIcon = keyof typeof PATHS;

export function endIcon(name: EndIcon): string {
  return `<svg class="es-ic" viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${PATHS[name]}</svg>`;
}
