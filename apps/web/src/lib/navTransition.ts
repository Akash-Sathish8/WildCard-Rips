/**
 * A push and a pop between screens on a phone, as iOS's navigation stack moves them: the new
 * screen slides in from the right over the old one, which drifts left and dims; Back runs it in
 * reverse. A view transition of the whole page, so fixed bars and the tab bar move with their screen.
 *
 * Only for a navigation the app makes on a tap (a pack opened, a row, the Back button): Safari's
 * own edge swipe back already draws its slide, and a second one on top would fight it. Wide
 * screens, Reduce Motion and browsers without view transitions just change screens.
 */
export type NavKind = 'push' | 'pop';

/** Longest the transition waits for the new screen before animating anyway. */
const WAIT_MS = 450;

export function canNavTransition(): boolean {
  return (
    typeof document !== 'undefined' &&
    typeof document.startViewTransition === 'function' &&
    document.visibilityState === 'visible' &&
    matchMedia('(max-width: 767px)').matches &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** Runs `go` (a navigation) inside a push or pop transition, or just runs it. */
export function navTransition(kind: NavKind, go: () => void): void {
  if (!canNavTransition()) {
    go();
    return;
  }
  const root = document.documentElement;
  const from = location.pathname + location.search;
  root.dataset.nav = kind;
  const t = document.startViewTransition(
    () =>
      new Promise<void>((resolve) => {
        go();
        // Rendering is paused until this resolves (so no rAF): poll for the route to change, then
        // give React a moment to commit the new screen before it's captured.
        const started = performance.now();
        const check = () => {
          if (location.pathname + location.search !== from || performance.now() - started > WAIT_MS) setTimeout(resolve, 40);
          else setTimeout(check, 16);
        };
        check();
      }),
  );
  // Skipped (another transition started, or the tab hid): not an error.
  t.ready.catch(() => {});
  void t.finished.finally(() => {
    if (root.dataset.nav === kind) delete root.dataset.nav;
  });
}
