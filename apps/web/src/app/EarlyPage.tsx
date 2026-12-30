/**
 * The packs page or a pack's page while it loads. What shows is index.html's own first screen
 * (#early), up before any script is in and with the pack's name and price as soon as they are known
 * (public/early.js): this keeps it there until the real page takes its place, so nothing blinks or
 * moves in between.
 */
import { useLayoutEffect } from 'react';
import { SlowNote } from '../design/SlowNote';

export type EarlyKind = 'shelf' | 'pack';

export function EarlyPage({ kind, titled = false }: { kind: EarlyKind; /** The page has drawn its own title already. */ titled?: boolean }) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.early = kind;
    delete root.dataset.earlyOver;
    delete root.dataset.earlyDone;
    if (titled) root.dataset.earlyTitled = '';
    return () => {
      // The intro (public/early.js) is still landing: it stays, over the page, for the moment it has
      // left. Said before the first screen goes: hidden even for an instant, it would start again.
      if (kind === 'shelf' && root.dataset.intro !== undefined) root.dataset.earlyOver = '';
      else if (kind === 'shelf' && document.querySelector('#early [data-fill="first-price"]')?.textContent) {
        root.dataset.earlyDone = '';
        setTimeout(() => delete root.dataset.earlyDone, 400);
      }
      delete root.dataset.early;
      delete root.dataset.earlyTitled;
      // Taken over by another of these (the session check done, the screen's code still coming): it
      // has put the page back by now. Otherwise it is done with: a later one starts empty.
      queueMicrotask(() => {
        if (root.dataset.early) return;
        if (root.dataset.earlyOver === undefined) delete root.dataset.boxes;
        document.querySelectorAll('#early [data-fill]').forEach((el) => (el.textContent = ''));
        document.querySelectorAll<HTMLElement>('#early [data-drawn]').forEach((el) => {
          delete el.dataset.drawn;
          el.style.background = '';
          const canvas = el.querySelector('canvas');
          if (canvas) canvas.width = 0;
        });
      });
    };
  }, [kind, titled]);
  return (
    <>
      <span role="status" aria-label="Loading" className="early-status visually-hidden" />
      <SlowNote />
    </>
  );
}

/** Which first screen this address has, if any. */
export const earlyKind = (path: string): EarlyKind | null => (/^\/(packs\/?)?$/.test(path) ? 'shelf' : /^\/packs\/[^/]+\/?$/.test(path) ? 'pack' : null);
