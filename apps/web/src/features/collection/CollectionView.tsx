/**
 * The Collection tab: your bottles, standing on shelves. Port of
 * apps/ios/Rip/Features/Collection/CollectionView.swift.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '../../api/client';
import type { PullView } from '../../api/types';
import { useApp } from '../../app/model';
import { GlassButton, SecondaryButton, Sheet } from '../../design/components';
import { OfflineIcon } from '../../design/icons';
import { cents, formatMoney, type Cents } from '../../lib/money';
import { CollectorSearch } from '../collectors/CollectorSearch';
import { UsernameEditorInSheet } from '../collectors/UsernameEditor';
import { DepositSheet } from '../wallet/DepositSheet';
import { useDarkMode, useStableCallback } from './chrome';
import { CollectionItemSheet } from './CollectionItemSheet';
import { SHELF_DARK, SHELF_LIGHT, ShelfWall } from './ShelfArt';
import { CollectionShelves } from './ShelfScene';
import { perShelfFor, ShelfMetrics } from './shelfLayout';
import { PeopleIcon, WalletBifoldIcon } from './icons';
import './collection.css';

interface Holdings {
  items: PullView[];
  total: Cents;
}

export default function CollectionView() {
  const app = useApp();
  const dark = useDarkMode();
  const palette = dark ? SHELF_DARK : SHELF_LIGHT;
  const [params, setParams] = useSearchParams();
  const deepSheet = useRef(params.get('sheet'));

  const [holdings, setHoldings] = useState<Holdings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<PullView | null>(null);
  const [findingCollector, setFindingCollector] = useState(deepSheet.current === 'collector');
  const [choosingUsername, setChoosingUsername] = useState(false);
  const [addingFunds, setAddingFunds] = useState(false);

  // The page's width, measured: the shelves size everything from it.
  const shelvesRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, viewport: 0 });
  useLayoutEffect(() => {
    const el = shelvesRef.current;
    if (!el) return;
    const measure = () => setSize({ width: el.clientWidth, viewport: window.innerWidth });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const load = useCallback(async () => {
    try {
      const fresh = await api.vault();
      const items = fresh.items;
      setHoldings({ items, total: cents(fresh.totalValueCents) });
      setError(null);
      // ?sheet=item / ?sheet=ship open the first bottle (iOS DEMO_SHEET).
      const deep = deepSheet.current;
      if ((deep === 'item' || deep === 'ship') && items[0]) {
        setSelected((s) => s ?? items[0]!);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, app.holdingsVersion]);

  /** Drops `?sheet=` once its sheet closes, so a reload doesn't reopen it. */
  const clearDeepLink = useCallback(() => {
    if (!deepSheet.current) return;
    deepSheet.current = null;
    setParams(
      (p) => {
        p.delete('sheet');
        return p;
      },
      { replace: true },
    );
  }, [setParams]);

  const closeItem = useCallback(() => {
    setSelected(null);
    clearDeepLink();
    void load();
  }, [clearDeepLink, load]);

  const closeCollector = useStableCallback(() => {
    setFindingCollector(false);
    clearDeepLink();
  });
  const closeDeposit = useStableCallback(() => setAddingFunds(false));
  const closeUsername = useStableCallback(() => setChoosingUsername(false));

  // The bottle the item sheet shows: kept while the sheet animates away after closing.
  const [itemShown, setItemShown] = useState<PullView | null>(null);
  if (selected && selected !== itemShown) setItemShown(selected);

  const count = holdings?.items.length ?? 0;
  const total = holdings?.total ?? 0n;
  // One metrics object per size: every shelf canvas redraws when it changes, so not per render.
  const metrics = useMemo(() => (size.width > 0 ? new ShelfMetrics(size.width, perShelfFor(size.viewport)) : null), [size.width, size.viewport]);

  return (
    <>
      <ShelfWall />
      <div className="collection-toolbar">
        <GlassButton icon className="cx-glass-wide" aria-label="Find a collector" onClick={() => setFindingCollector(true)}>
          <PeopleIcon />
        </GlassButton>
        <GlassButton className="cx-glass-balance" aria-label={`Balance ${formatMoney(app.balance)}. Add funds`} onClick={() => setAddingFunds(true)}>
          <WalletBifoldIcon />
          <span>{formatMoney(app.balance)}</span>
        </GlassButton>
      </div>
      <main className="collection">
        <h1 className="page-title collection-title">Collection</h1>
        <header className="collection-header" style={{ opacity: holdings ? 1 : 0 }}>
          <span className="eyebrow">Value</span>
          <span className="t-value collection-value">{formatMoney(total)}</span>
          <span className="t-footnote tertiary">{count === 1 ? '1 bottle' : `${count} bottles`}</span>
          {/* The optional nudge: a username lets others find these shelves. */}
          {!app.user?.username && count > 0 && (
            <button type="button" className="collection-username-nudge" onClick={() => setChoosingUsername(true)}>
              Choose a username to share your shelves
            </button>
          )}
        </header>
        <div ref={shelvesRef} className="collection-shelves">
          {error && !holdings ? (
            <div className="cx-error-state">
              <OfflineIcon size={26} />
              <p className="t-subheadline secondary">{error}</p>
              <SecondaryButton compact onClick={() => void load()}>
                Try again
              </SecondaryButton>
            </div>
          ) : metrics ? (
            <CollectionShelves
              pulls={holdings?.items ?? []}
              loaded={holdings !== null}
              metrics={metrics}
              palette={palette}
              dark={dark}
              onSelect={setSelected}
            />
          ) : null}
        </div>
      </main>

      {itemShown && (
        <CollectionItemSheet
          key={itemShown.id}
          initial={itemShown}
          open={selected === itemShown}
          onExited={() => setItemShown((s) => (s === itemShown ? null : s))}
          onClose={closeItem}
          openShipAfter={deepSheet.current === 'ship' ? 500 : undefined}
        />
      )}
      <CollectorSearch open={findingCollector} onClose={closeCollector} />
      <DepositSheet open={addingFunds} onClose={closeDeposit} />
      <Sheet open={choosingUsername} onClose={closeUsername} label="Username" detent="large">
        <UsernameEditorInSheet onDone={closeUsername} />
      </Sheet>
    </>
  );
}
