/**
 * The How it works tour in a sheet, for wherever a signed-out visitor can ask "what is this?"
 * (Packs, under the title; Profile). The tour is its own chunk (it carries the vault animation):
 * the screen draws without waiting for it, and the press that opens it starts the fetch
 * (12 Dec 2026 user test, speed-03).
 */
import { Suspense, useState } from 'react';
import { lazyRetry } from '../../app/recovery';
import { Sheet } from '../../design/components';
import './how-sheet.css';

const HowItWorks = lazyRetry(() => import('./HowItWorks').then((m) => ({ default: m.HowItWorks })));

/** Starts fetching the tour: call on press, before the tap lands. */
export const preloadHowItWorks = () => void HowItWorks.preload();

export function HowItWorksSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  // Mounted on first open and kept (the sheet animates out with it still inside).
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  return (
    <Sheet open={open} onClose={onClose} label="How it works" detent="large" className="how-sheet-panel">
      <div className="how-sheet">
        {opened && (
          <Suspense fallback={<span className="spinner tertiary" role="status" aria-label="Loading" />}>
            <HowItWorks mode="sheet" onDone={onClose} />
          </Suspense>
        )}
      </div>
    </Sheet>
  );
}
