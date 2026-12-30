/**
 * The packs' intro on the first screen (index.html, public/early.js): whether it is still playing. The app
 * gets everything it needs meanwhile, and builds the page when it is over. Done in the middle of it, that
 * was one block of 50 to 90 ms on a slow phone, while the pack was falling.
 */
import { useEffect, useState } from 'react';

const EVENT = 'wc:intro';
/** All of it, and a little: one that never ran (a tab put away, a first screen hidden by its shape) holds nothing up. */
export const INTRO_MOST_MS = 900;

const playing = (): boolean => typeof document !== 'undefined' && document.documentElement.dataset.intro !== undefined;

export function endIntro(): void {
  if (!playing()) return;
  delete document.documentElement.dataset.intro;
  window.dispatchEvent(new Event(EVENT));
}

export function useIntro(): boolean {
  const [on, setOn] = useState(playing);
  useEffect(() => {
    if (!on) return;
    const over = () => setOn(false);
    // It ended between the first draw and here, or there is nothing of it to see.
    if (!playing()) return over();
    if (!document.querySelector('.early-box')?.getClientRects().length) endIntro();
    window.addEventListener(EVENT, over);
    if (!playing()) over();
    const late = setTimeout(endIntro, INTRO_MOST_MS);
    return () => {
      window.removeEventListener(EVENT, over);
      clearTimeout(late);
    };
  }, [on]);
  return on;
}
