/**
 * Back closes what's on top. A sheet or the rip stage adds one history entry while it's open, so
 * the browser's Back, Android's back gesture and Safari's edge swipe close it instead of leaving
 * the page under it, as a sheet in an app goes away before the screen behind it does.
 *
 * The entry carries the router's own state (same `usr` and `key`) with `idx` one higher, so React
 * Router treats Back as staying on the same location, and our entry stays recognisable by its
 * index even after the router replaces it (a deep-link parameter being dropped keeps the index).
 *
 * Closed from inside (Done, a swipe, Escape, a choice) the entry comes off again with
 * `history.go(-1)`, unless the page has already moved on (a push leaves a higher index on top).
 */
import { useEffect, useId, useRef } from 'react';

interface Entry {
  idx?: number;
  wcLayer?: string;
}

const top = (): Entry => (window.history.state ?? {}) as Entry;

/** Entries closed from inside this commit, by index, taken off together once it's done. */
const closing = new Map<string, number>();
let flushing = false;
/** Being taken off: the browser does it a moment later, and says so with a popstate. */
let removing: Promise<void> | null = null;

/**
 * Runs a Back button once the layers closed just before it have left the history. Tapped sooner, it
 * read their entry as a page to go back to, and did nothing or left the site (2026-12-28).
 */
export function afterLayers(go: () => void): void {
  if (removing) void removing.then(go);
  else go();
}

function scheduleRemoval(id: string, idx: number) {
  closing.set(id, idx);
  if (flushing) return;
  flushing = true;
  // A microtask: after the rest of the commit (StrictMode's re-run, a layer opening in the same
  // commit), but before anything else can run, Back included, so the entry is never left behind.
  queueMicrotask(() => {
    flushing = false;
    const gone = new Set(closing.values());
    closing.clear();
    // Only from the top down: a push since (the page moved on) leaves a higher index on top.
    let at = top().idx ?? 0;
    let n = 0;
    while (gone.has(at)) {
      n += 1;
      at -= 1;
    }
    if (n === 0) return;
    const done = (removing = new Promise<void>((resolve) => {
      const end = () => {
        window.removeEventListener('popstate', end);
        clearTimeout(late);
        if (removing === done) removing = null;
        resolve();
      };
      // Never left waiting: a browser that says nothing.
      const late = setTimeout(end, 1_000);
      window.addEventListener('popstate', end);
    }));
    window.history.go(-n);
  });
}

export function useBackDismiss(open: boolean, onBack: () => void): void {
  const id = useId();
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!open) return;
    let mine: number | null = null;
    let gone = false;
    const onPop = () => {
      // Back past our entry: close. (Forward, or Back off a layer above us, leaves us in place.)
      if (mine !== null && (top().idx ?? 0) < mine) onBackRef.current();
    };
    const enter = () => {
      if (gone) return;
      // Re-run while still on top (StrictMode): the entry is already there.
      closing.delete(id);
      const now = top();
      const handedOver = [...closing].find(([, idx]) => idx === now.idx);
      if (now.wcLayer === id && typeof now.idx === 'number') {
        mine = now.idx;
      } else if (handedOver && typeof now.idx === 'number') {
        // A layer closed this turn as this one opened (one sheet giving way to the next): take
        // over its entry rather than stacking a second one that Back would have to step through.
        closing.delete(handedOver[0]);
        mine = now.idx;
        window.history.replaceState({ ...now, wcLayer: id }, '');
      } else {
        mine = (now.idx ?? 0) + 1;
        window.history.pushState({ ...now, idx: mine, wcLayer: id }, '');
      }
      window.addEventListener('popstate', onPop);
    };
    // Opened while the last layer's entry is still coming off: that step back would take ours
    // instead, and close this one as it opens. Wait for it.
    if (removing) void removing.then(enter);
    else enter();
    return () => {
      gone = true;
      window.removeEventListener('popstate', onPop);
      // A caller that navigates as it closes has already pushed (navigation is synchronous), so a
      // higher index is on top and the entry stays: the new page sits on it.
      if (mine !== null && (top().idx ?? 0) >= mine) scheduleRemoval(id, mine);
    };
  }, [open, id]);
}
