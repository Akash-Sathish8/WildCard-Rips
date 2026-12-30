/**
 * What opened a sheet or dialog, so closing it gives focus back there.
 *
 * Safari doesn't focus a button when it's clicked: focus goes to the nearest focusable thing
 * around it (the sheet it's in), or to nothing. So the last control clicked is kept, and used when
 * focus is on something around it. A key press clicks its button too, with focus already on it. A click
 * on anything else doesn't replace it: a sheet can take a moment to open.
 */
const CONTROL = 'button, a[href], input, select, textarea, summary, [role="button"]';
let clicked: HTMLElement | null = null;

if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => (clicked = (e.target instanceof Element && e.target.closest<HTMLElement>(CONTROL)) || clicked), true);
}

export function currentOpener(): HTMLElement | null {
  const active = document.activeElement as HTMLElement | null;
  return clicked?.isConnected && (!active || active.contains(clicked)) ? clicked : active;
}
