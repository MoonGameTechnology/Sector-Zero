/** A reversible software-preferred Canvas2D request, fixed for one page lifetime.
 * This does not detect or guarantee a browser's actual raster backend.
 *
 * Android requests this mode from the first context unless the player opts out.
 */
import { canvasCompatible } from '../../decisions/mapSharpness';
import { readChoice, writeBool } from './prefs';

const KEY = 'void.canvasCompatibility';

/** The switch is in «Графика» on Android only: the mode was made for its WebView. */
const supported = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent ?? '');

/** What a start asks for with the storage as it is: the player's choice, else the platform default. */
const wanted = (): boolean => canvasCompatible(readChoice(KEY), supported);

const active = wanted();

export const canvasCompatibilitySupported = (): boolean => supported;
export const canvasCompatibilityActive = (): boolean => active;
export const canvasCompatibilityRequested = (): boolean => wanted();
/** The player's choice; `null` — never chosen, the platform default applies. */
export const canvasCompatibilityChosen = (): boolean | null => readChoice(KEY);
export function setCanvasCompatibility(enabled: boolean): void {
  writeBool(KEY, enabled);
}

/** Leave the ordinary path unspecified so browser heuristics remain unchanged. */
export function canvasCompatibilityOptions(): CanvasRenderingContext2DSettings | undefined {
  return active ? { willReadFrequently: true } : undefined;
}
