/**
 * For a screen that is still waiting: nothing at first, then after a few seconds that it's slow, and
 * a way on. Reads give up by themselves only after 15 to 45 seconds (api/client.ts), and grey shapes
 * with no words for that long read as broken.
 */
import { useEffect, useState } from 'react';
import { SecondaryButton } from './components';
import './slowNote.css';

export const SLOW_AFTER_MS = 6_000;

export function SlowNote() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => window.clearTimeout(id);
  }, []);
  return (
    <div className="slow-note" role="status">
      {slow && (
        <div className="slow-note-body">
          <span>{navigator.onLine ? 'Taking longer than usual.' : 'Waiting for a connection.'}</span>
          <SecondaryButton compact type="button" onClick={() => location.reload()}>
            Reload
          </SecondaryButton>
        </div>
      )}
    </div>
  );
}
