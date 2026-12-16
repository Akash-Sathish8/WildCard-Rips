/**
 * Say something to screen readers (VoiceOver, TalkBack) that has no place on screen to live: a sale
 * that closed its sheet, a deposit that landed. One polite live region for the whole app, made at
 * startup so it exists before anything is said into it (a region born with text is often skipped).
 */
let region: HTMLElement | null = null;

function ensureRegion(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  if (region && region.isConnected) return region;
  region = document.createElement('div');
  region.className = 'visually-hidden';
  region.setAttribute('role', 'status');
  region.setAttribute('aria-live', 'polite');
  region.dataset.testid = 'announcer';
  document.body.appendChild(region);
  return region;
}

ensureRegion();

export function announce(text: string): void {
  const el = ensureRegion();
  if (!el) return;
  // Cleared, then set a moment later: the same words twice in a row are still read.
  el.textContent = '';
  setTimeout(() => {
    el.textContent = text;
  }, 100);
}
