/**
 * The text size set on the iPhone (Settings, Display & Brightness, Text Size). Safari leaves web
 * pages out of it; the only place it shows is the system body font. That is measured once, and the
 * root font follows it, which every size token is made of (tokens.css caps them at 1.25). At the
 * phone's own default nothing changes, and other browsers have their own setting, which already works.
 */

/** iOS's body font at the default setting, in px. */
const DEFAULT_BODY = 17;
const ROOT = 16;

/** The root font size for a measured body font, or null to leave it alone. Never smaller than usual. */
export function rootFor(body: number): number | null {
  if (!Number.isFinite(body) || body <= DEFAULT_BODY) return null;
  return Math.round(ROOT * Math.min(1.25, body / DEFAULT_BODY) * 100) / 100;
}

export function followTextSize(): void {
  // iPhone and iPad only: the same font name is a different size on a Mac.
  if (typeof CSS === 'undefined' || !CSS.supports?.('-webkit-touch-callout', 'none') || !CSS.supports('font', '-apple-system-body')) return;
  const measure = () => {
    const probe = document.createElement('span');
    probe.style.cssText = 'font:-apple-system-body;position:absolute;visibility:hidden';
    document.documentElement.appendChild(probe);
    const size = rootFor(parseFloat(getComputedStyle(probe).fontSize));
    probe.remove();
    document.documentElement.style.fontSize = size === null ? '' : `${size}px`;
  };
  measure();
  // Changed in Settings and back.
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && measure());
}
