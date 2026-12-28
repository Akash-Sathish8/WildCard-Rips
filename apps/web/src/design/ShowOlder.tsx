/**
 * The end of a list that has more: one button that adds the next older rows under the ones shown.
 * `read` adds them; the cursor (keyboard, VoiceOver) then lands on the first new one in `list`, which
 * had `shown` rows. Kept mounted when nothing is left (`more` false), so the last page does that too.
 */
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { SecondaryButton } from './components';
import { announce } from '../lib/announce';
import './showOlder.css';

export function ShowOlder({ more, read, shown, list }: { more: boolean; read: () => Promise<void>; shown: number; list: RefObject<HTMLElement | null> }) {
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const from = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (from.current === null) return;
    if (shown <= from.current) {
      // Read, and nothing to add.
      if (!reading) from.current = null;
      return;
    }
    const first = list.current?.querySelectorAll<HTMLElement>(':scope > li')[from.current];
    const target = first?.querySelector<HTMLElement>('button') ?? first;
    announce(`${shown - from.current} more`);
    from.current = null;
    if (!target) return;
    if (target === first) target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }, [shown, reading, list]);

  const ask = async () => {
    if (reading) return;
    setReading(true);
    setError(null);
    from.current = shown;
    try {
      await read();
    } catch (e) {
      from.current = null;
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setReading(false);
    }
  };

  if (!more) return null;
  return (
    <div className="show-older">
      {error && (
        <p className="t-footnote secondary" role="alert">
          {error}
        </p>
      )}
      <SecondaryButton type="button" compact loading={reading} onClick={() => void ask()}>
        {error ? 'Try again' : 'Show older'}
      </SecondaryButton>
    </div>
  );
}
