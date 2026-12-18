// Screen size modes. Desktop is the wide layout with side panels. On a phone (compact) the panels
// open as full-screen sheets and the clock controls sit in a bottom bar. In portrait the floor runs
// top to bottom. CSS uses the same breakpoints (styles.css).

export const COMPACT_QUERY = '(max-width: 1023px)';
export const PORTRAIT_QUERY = '(max-width: 1023px) and (orientation: portrait)';

function matches(q: string): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(q).matches;
}

export function isCompact(): boolean {
  return matches(COMPACT_QUERY);
}

export function isPortrait(): boolean {
  return matches(PORTRAIT_QUERY);
}

/** Call back when the screen crosses a layout breakpoint (rotation, window resize). */
export function onLayoutChange(cb: () => void): void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  for (const q of [COMPACT_QUERY, PORTRAIT_QUERY]) window.matchMedia(q).addEventListener('change', cb);
}

/** Width in CSS pixels available for a chart inside an element, with a floor for tiny screens. */
export function widthOf(el: Element | null, fallback: number): number {
  const w = el?.getBoundingClientRect().width ?? 0;
  return w > 0 ? Math.floor(w) : fallback;
}
