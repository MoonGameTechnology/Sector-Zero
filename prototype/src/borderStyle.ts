/** Local display choices only. Never part of the match or the province geometry. */
export const BORDER_STYLES = ['classic', 'aurora', 'honeycomb', 'beacons'] as const;
export type BorderStyle = (typeof BORDER_STYLES)[number];
