/**
 * Home, from the logo: the Packs screen at its start (the first shelf, its first pack, the top of
 * the page), wherever the visitor was. The Packs tab itself still returns to the remembered shelf.
 * A request is held until the Packs screen takes it: at once if it's open (the `wc:home` event),
 * or when it mounts after the navigation.
 */
const EVENT = 'wc:home';
let pending = false;

export function requestHome(): void {
  pending = true;
  try {
    localStorage.removeItem('packs.shelf');
    localStorage.removeItem('packs.audience');
    sessionStorage.removeItem('packs.focus');
  } catch {
    // Private mode: nothing stored to clear.
  }
  window.dispatchEvent(new Event(EVENT));
}

/** Whether home was asked for since the last take (and clears it). */
export function takeHome(): boolean {
  const was = pending;
  pending = false;
  return was;
}

/** Calls `onHome` for each request made while subscribed. */
export function onHome(onHome: () => void): () => void {
  const listener = () => {
    if (takeHome()) onHome();
  };
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
