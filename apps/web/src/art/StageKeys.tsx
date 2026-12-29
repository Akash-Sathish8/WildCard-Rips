/** OWNER: art. The keyboard's way to a 3D item (art/three/stage.ts): arrows and zoom on the item, a button for each part. */
import type { KeyboardEvent } from 'react';
import type { Action, Stage } from './three/stage';

declare global {
  interface Window {
    /** The live 3D item, for the e2e tests and scripts/three-check.mjs only. */
    __three?: Stage;
  }
}

export function stageKey(e: KeyboardEvent, s: Stage | null): void {
  if (!s || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'ArrowLeft') s.push(-1, 0);
  else if (e.key === 'ArrowRight') s.push(1, 0);
  else if (e.key === 'ArrowUp') s.push(0, 1);
  else if (e.key === 'ArrowDown') s.push(0, -1);
  else if (e.key === '+' || e.key === '=') s.zoomBy(1.15);
  else if (e.key === '-') s.zoomBy(1 / 1.15);
  else return;
  e.preventDefault();
}

/** Seen only while focused. Fingers use the item itself. */
export function StageKeys({ label, actions, press }: { label: string; actions: Action[]; press: (a: Action, down: boolean) => void }) {
  return (
    <div className="stage-keys" role="group" aria-label={label}>
      {actions.map((a) => (
        <button
          key={a.id}
          type="button"
          className="btn btn-primary btn-compact"
          onKeyDown={(e) => {
            if (a.hold && (e.key === ' ' || e.key === 'Enter') && !e.repeat) press(a, true);
          }}
          onKeyUp={() => a.hold && press(a, false)}
          onBlur={() => a.hold && press(a, false)}
          onClick={(e) => {
            // The key already sprayed; a screen reader's click has no key before it.
            if (a.hold && e.currentTarget.matches(':focus-visible')) return;
            press(a, true);
            if (a.hold) press(a, false);
          }}
        >
          {a.label}
        </button>
      ))}
    </div>
  );
}
