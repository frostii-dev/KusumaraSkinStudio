/**
 * Shared responsive breakpoints. Layout decisions use available viewport space plus pointer type,
 * not device names. Keep these strings in one place so every component agrees.
 *
 * - PHONE: one pane at a time (tabs). Matches portrait phones and touch phones in landscape
 *   (short viewport with a coarse pointer), which are too short for a side-by-side split.
 * - STACKED: tablets and narrow laptops stack the 3D and 2D panes vertically.
 * - DESKTOP_DOCKED: the Layers panel is docked and open by default.
 */
export const PHONE_QUERY = '(max-width: 767.98px), (max-height: 500px) and (pointer: coarse)';
export const STACKED_QUERY = '(max-width: 1023.98px)';
export const DOCKED_LAYERS_QUERY = '(min-width: 768px) and not ((max-height: 500px) and (pointer: coarse))';

export function matchesQuery(query: string): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(query).matches;
}
