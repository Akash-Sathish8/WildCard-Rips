/**
 * The Collection tab: your bottles, standing on shelves. Port of
 * apps/ios/Rip/Features/Collection/CollectionView.swift.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { modelOf, stillOf } from '../../art/items3d';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { PullView } from '../../api/types';
import { useApp } from '../../app/model';
import { ChipRow, GlassButton, SecondaryButton, Sheet } from '../../design/components';
import { ChevronRight } from '../../design/icons';
import { cents, formatMoney, type Cents } from '../../lib/money';
import { CollectorSearch } from '../collectors/CollectorSearch';
import { linkedSheet } from '../../lib/linkedSheet';
import { ErrorState } from '../packs/shared';
import { UsernameEditorInSheet } from '../collectors/UsernameEditor';
import { DepositSheet } from '../wallet/DepositSheet';
import { useStableCallback } from './chrome';
import { CollectionItemSheet } from './CollectionItemSheet';
import { SHELF_DARK, ShelfWall } from './ShelfArt';
import { CollectionShelves } from './ShelfScene';
import { perShelfFor, ShelfMetrics } from './shelfLayout';
import { ARIcon, SearchIcon, ShareIcon, WalletBifoldIcon } from './icons';
import { canQuickLook, viewShelfInAR } from '../../art/ar/quicklook';
import { loadImage } from '../../art/images';
import './collection.css';
import { countOf, useCategories, useNoun } from '../../lib/categories';
import { useRetryWhenOnline } from '../../lib/useRetryWhenOnline';
import { categoriesIn, filterPulls, isSort, remember, remembered, sortPulls, SORTS, type CollectionSort } from '../../lib/collectionSort';

interface Holdings {
  items: PullView[];
  total: Cents;
}

export default function CollectionView() {
  const noun = useNoun();
  const app = useApp();
  const palette = SHELF_DARK;
  const [params, setParams] = useSearchParams();
  const deepSheet = useRef(linkedSheet());
  const deepPull = useRef(params.get('pull'));
  // Read once: left there, it would open the next account's first bottle, ready to ship.
  useLayoutEffect(() => {
    const now = new URLSearchParams(window.location.search);
    if (!now.has('sheet')) return;
    now.delete('sheet');
    setParams(now, { replace: true });
    // Mount only: the link has been read.
  }, []);

  const [holdings, setHoldings] = useState<Holdings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<PullView | null>(null);
  const [findingCollector, setFindingCollector] = useState(deepSheet.current === 'collector' || params.has('collector'));
  const [choosingUsername, setChoosingUsername] = useState(false);
  const [addingFunds, setAddingFunds] = useState(false);
  // Sort and category, remembered on this device (as the app's).
  const [sort, setSortState] = useState<CollectionSort>(() => {
    const saved = remembered('collection.sort', 'recent');
    return isSort(saved) ? saved : 'recent';
  });
  const [category, setCategoryState] = useState(() => remembered('collection.category', 'all'));
  const setSort = (v: CollectionSort) => {
    setSortState(v);
    remember('collection.sort', v);
  };
  const setCategory = (v: string) => {
    setCategoryState(v);
    remember('collection.category', v);
  };
  const categories = useCategories();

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
      // ?pull=<id>: that bottle's sheet (the pack page's "Your bottle is waiting").
      // ?sheet=item / ?sheet=ship alone open the first one (iOS DEMO_SHEET).
      const deep = deepSheet.current;
      const wanted = deepPull.current ? items.find((i) => i.id === deepPull.current) : deep === 'item' || deep === 'ship' ? items[0] : undefined;
      if (wanted) setSelected((s) => s ?? wanted);
      // Not theirs, or gone: the link is spent, and never ships the bottle they pick instead.
      else deepSheet.current = null;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, app.holdingsVersion]);
  useRetryWhenOnline(error !== null, () => void load());

  /** Drops `?pull=` once its sheet closes, so a reload doesn't reopen it. */
  const clearDeepLink = useCallback(() => {
    if (!deepSheet.current && !deepPull.current) return;
    deepSheet.current = null;
    deepPull.current = null;
    setParams(
      (p) => {
        p.delete('sheet');
        p.delete('pull');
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
    if (params.has('collector')) {
      setParams(
        (p) => {
          p.delete('collector');
          return p;
        },
        { replace: true },
      );
    }
  });
  const closeDeposit = useStableCallback(() => setAddingFunds(false));
  const closeUsername = useStableCallback(() => setChoosingUsername(false));

  // The bottle the item sheet shows: kept while the sheet animates away after closing.
  const [itemShown, setItemShown] = useState<PullView | null>(null);
  if (selected && selected !== itemShown) setItemShown(selected);

  // What has left the shelves but hasn't arrived: said here, or an item just shipped looks lost.
  const shipments = useQuery({ queryKey: ['shipments', app.holdingsVersion], queryFn: () => api.shipments(), staleTime: 0, placeholderData: (before) => before });
  const onTheWay = shipments.data?.shipments.filter((s) => s.status === 'requested' || s.status === 'shipped').length ?? 0;
  const count = holdings?.items.length ?? 0;
  const shown = useMemo(() => sortPulls(filterPulls(holdings?.items ?? [], category), sort), [holdings, category, sort]);
  const owned = categoriesIn(holdings?.items ?? []);
  const categoryOptions =
    owned.length > 1
      ? [{ id: 'all', label: 'All' }, ...owned.map((id) => ({ id, label: categories.data?.find((c) => c.id === id)?.displayName ?? id }))]
      : [];
  const shownCategory = owned.includes(category) ? category : 'all';
  // The whole collection on oak shelves, life-size in AR (iPhone and iPad Safari).
  const [arBusy, setArBusy] = useState(false);
  const withModels = holdings?.items.filter((p) => modelOf(p.item)) ?? [];
  const canAR = withModels.length > 0 && canQuickLook();
  const shelfInAR = async () => {
    setArBusy(true);
    try {
      const bottles = (await Promise.all(withModels.slice(0, 24).map(async (p) => ({ image: await loadImage(stillOf(p.item)!), heightCm: p.item.display.heightCm }))))
        .filter((b): b is { image: HTMLImageElement; heightCm: number | null } => b.image !== null);
      if (!(await viewShelfInAR(bottles))) setError('Couldn’t open AR.');
    } catch {
      setError('Couldn’t open AR.');
    } finally {
      setArBusy(false);
    }
  };
  const total = holdings?.total ?? 0n;
  // One metrics object per size: every shelf canvas redraws when it changes, so not per render.
  const metrics = useMemo(() => (size.width > 0 ? new ShelfMetrics(size.width, perShelfFor(size.viewport)) : null), [size.width, size.viewport]);

  return (
    <>
      <ShelfWall />
      <main className="collection">
        <div className="collection-toolbar">
          <GlassButton icon aria-label="Find a collector" onClick={() => setFindingCollector(true)}>
            <SearchIcon />
          </GlassButton>
          {canAR && (
            <GlassButton icon aria-label="Your shelves in AR" aria-busy={arBusy || undefined} disabled={arBusy} onClick={() => void shelfInAR()}>
              <ARIcon />
            </GlassButton>
          )}
          <GlassButton className="cx-glass-balance" aria-label={`Balance ${formatMoney(app.balance)}. Add funds`} onClick={() => setAddingFunds(true)}>
            <WalletBifoldIcon />
            <span>{formatMoney(app.balance)}</span>
          </GlassButton>
        </div>
        <h1 className="page-title collection-title">Collection</h1>
        {/* Hidden from everyone until loaded: "$0.00, 0 bottles" would be read out while it loads or can't. */}
        <header className="collection-header" style={{ opacity: holdings ? 1 : 0 }} aria-hidden={holdings ? undefined : true}>
          <span className="eyebrow">Value</span>
          <span className="t-value collection-value">{formatMoney(total)}</span>
          <span className="t-footnote tertiary">{countOf(count, noun)}</span>
          {(categoryOptions.length > 0 || count > 1) && (
            <div className="collection-controls">
              {categoryOptions.length > 0 && <ChipRow options={categoryOptions} value={shownCategory} onChange={setCategory} label="Show category" />}
              {count > 1 && (
                <label className="collection-sort">
                  <span className="t-footnote tertiary">Sort</span>
                  <select value={sort} onChange={(e) => isSort(e.target.value) && setSort(e.target.value)}>
                    {SORTS.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
          {onTheWay > 0 && (
            <Link className="collection-shipping" to="/profile/shipments">
              {countOf(onTheWay, noun)} on the way
              <ChevronRight size={14} aria-hidden="true" />
            </Link>
          )}
          {/* The optional nudge: a username lets others find these shelves. */}
          {!app.user?.username && count > 0 && (
            <SecondaryButton compact type="button" className="collection-username-nudge" onClick={() => setChoosingUsername(true)}>
              <ShareIcon />
              Share your shelves
            </SecondaryButton>
          )}
        </header>
        <div ref={shelvesRef} className="collection-shelves">
          {error && !holdings ? (
            <ErrorState message={error} retry={() => void load()} />
          ) : metrics ? (
            <CollectionShelves
              pulls={shown}
              loaded={holdings !== null}
              metrics={metrics}
              palette={palette}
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
