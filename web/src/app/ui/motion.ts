/** Shared exit timings matching the CSS animations in styles.css. */
export const POPOVER_EXIT_MS = 140;
export const OVERLAY_EXIT_MS = 180;
export const SHEET_EXIT_MS = 200;

/** Respect `prefers-reduced-motion`: skip the JS unmount delay entirely. */
export function exitDelay(ms: number): number {
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return 0;
  }
  return ms;
}
