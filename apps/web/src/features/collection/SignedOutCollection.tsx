/** Collection while signed out: the empty shelves, lit, with both ways in where the first item will stand. */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AccountButtons } from '../auth/AccountGate';
import { SHELF_DARK, ShelfWall } from './ShelfArt';
import { CollectionShelves } from './ShelfScene';
import { perShelfFor, ShelfMetrics } from './shelfLayout';
import './collection.css';

export default function SignedOutCollection() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, viewport: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ width: el.clientWidth, viewport: window.innerWidth });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const metrics = useMemo(() => (size.width > 0 ? new ShelfMetrics(size.width, perShelfFor(size.viewport)) : null), [size.width, size.viewport]);

  return (
    <>
      <ShelfWall />
      <main className="collection signed-out">
        <h1 className="page-title collection-title">Collection</h1>
        <div ref={ref} className="collection-shelves">
          {metrics && (
            <CollectionShelves
              pulls={[]}
              loaded
              metrics={metrics}
              palette={SHELF_DARK}
              empty={
                <div className="shelves-empty">
                  <p className="t-subheadline">Everything you pull lands here.</p>
                  <AccountButtons place="panel" />
                </div>
              }
            />
          )}
        </div>
      </main>
    </>
  );
}
