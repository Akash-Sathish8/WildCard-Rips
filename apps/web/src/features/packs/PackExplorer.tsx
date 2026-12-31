import { startTransition, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router';
import { api } from '../../api/client';
import type { OddsRow, PackDetail } from '../../api/types';
import { ItemStage } from '../../art/ItemStage';
import { loadImage } from '../../art/images';
import { Hairline, SecondaryButton, SectionHeader } from '../../design/components';
import { fullItemLabel, itemLabel, keepUnits } from '../../lib/itemLabel';
import { cents, formatMoney, formatMoneyCompact, percentFromPpm } from '../../lib/money';
import { holdBackPrefetch } from '../../lib/network';
import { rarityColor } from '../../lib/rarity';
import { offerKey } from '../../lib/volatility';
import { groupOdds, productKey } from './pool';
import { BottleThumb } from './shared';
import { stillOf } from '../../art/items3d';
import { BookmarkIcon } from '../../design/icons';
import { useWants } from './wants';

const FILTERS = ['All', 'Near price', 'Favorites'] as const;
type Filter = (typeof FILTERS)[number];
export function PackExplorer({ detail: first }: { detail: PackDetail }) {
  // The page opens on part of the list; the rest is asked for once the list is near the screen.
  const section = useRef<HTMLElement>(null);
  const [near, setNear] = useState(false);
  const cut = first.oddsPartial === true;
  useEffect(() => {
    if (!cut || near) return;
    if (typeof IntersectionObserver === 'undefined') return setNear(true);
    const seen = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: '1200px' });
    seen.observe(section.current!);
    return () => seen.disconnect();
  }, [cut, near]);
  // Only a list of the offer on the page is shown: a rip buys at the page's price and odds, so the
  // chances and values listed must be those. If the pack has moved on, the whole page moves with it.
  const qc = useQueryClient();
  const offer = offerKey(first);
  const rest = useQuery({
    queryKey: ['pack', first.id, 'all', offer],
    queryFn: async () => {
      const all = await api.packWithAllOdds(first.id, offer);
      if (offerKey(all) === offer) return all;
      const now = await api.packWithAllOdds(first.id, offer, true);
      if (offerKey(now) !== offer) qc.setQueryData<PackDetail>(['pack', first.id], (page) => (page && offerKey(page) === offer ? now : page));
      return now;
    },
    enabled: cut && near,
    // An answer that was another offer's is asked for again if the page ever comes back to this one.
    staleTime: (q) => (q.state.data && offerKey(q.state.data) !== offer ? 0 : Infinity),
  });
  const detail = cut && rest.data && offerKey(rest.data) === offer ? rest.data : first;
  const partial = detail.oddsPartial === true;
  const [filter, setFilter] = useState<Filter>('All');
  const [search, setSearch] = useState('');
  const wants = useWants();
  const [open, setOpen] = useState<string | null>(null);
  // Kept with this history entry, so Back to the page finds the list as it was left (desktop-13).
  const { key: entry } = useLocation();
  const [showAll, setShowAllState] = useState(() => {
    try {
      return sessionStorage.getItem(`pack.showAll.${entry}`) === '1';
    } catch {
      return false;
    }
  });
  const setShowAll = (on: boolean) => {
    setShowAllState(on);
    try {
      if (on) sessionStorage.setItem(`pack.showAll.${entry}`, '1');
      else sessionStorage.removeItem(`pack.showAll.${entry}`);
    } catch {
      // Private mode: not kept.
    }
  };
  const groups = useMemo(() => groupOdds(detail.odds), [detail.odds]);

  // "Show all" opens on photos, not empty tiles: its first two screens of rows are fetched
  // ahead, once the rows on screen have theirs (12 Dec 2026 user test, speed-14).
  useEffect(() => {
    let live = true;
    const urls = (from: number, to: number) => groups.slice(from, to).flatMap((g) => stillOf(g.row.item, 'small') ?? []);
    void Promise.all(urls(0, POOL_PREVIEW).map(loadImage)).then(() => {
      // On Data Saver or a slow connection, only the rows on screen: the rest when asked for.
      if (live && !holdBackPrefetch()) for (const url of urls(POOL_PREVIEW, POOL_PREVIEW + POOL_AHEAD)) void loadImage(url);
    });
    return () => {
      live = false;
    };
  }, [groups]);
  const price = cents(detail.priceCents);
  const low = price * 4n / 5n;
  const high = price * 6n / 5n;
  const query = search.trim().toLowerCase();
  const browsing = filter === 'All' && !query;
  const matching = browsing
    ? groups
    : partial
    ? [] // a search of part of the list would say an item isn't there
    : groups.filter(({ row }) => {
        if (filter === 'Near price') {
          const value = cents(row.item.fmvCents);
          if (value < low || value > high) return false;
        }
        if (filter === 'Favorites' && !wants.has(productKey(row))) return false;
        return !query || [fullItemLabel(row.item), ...row.item.facts.map((f) => f.value)].join(' ').toLowerCase().includes(query);
      });
  // Not counted until every item is in: it would come up short.
  const wanted = partial ? 0 : new Set(groups.map(({ row }) => productKey(row)).filter(wants.has)).size;
  // Past its first rows, a list cut short has gaps.
  const rows = matching.slice(0, !showAll ? POOL_PREVIEW : partial ? POOL_PREVIEW + POOL_AHEAD : undefined);
  const waiting = partial && (!browsing || showAll);
  const found = partial ? (detail.products ?? matching.length) : matching.length;
  const total = Number(detail.totalWeight);
  const chance = (weight: number) => percentFromPpm(weight > 0 && total > 0 ? Math.max(1, Math.floor(weight * 1e6 / total)) : 0);
  return (
    <section ref={section} className="pk-pool" aria-label="Every item">
      <SectionHeader title="Every item" trailing={`${detail.poolSize} in pool`} />
      <input type="search" className="pk-search" placeholder="Search products and brands" aria-label="Search products and brands"
        value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="pk-filters" role="group" aria-label="Browse products">
        {FILTERS.map((name) => (
          <button key={name} type="button" aria-pressed={filter === name} onClick={() => setFilter(name)}>{name}{name === 'Favorites' && wanted > 0 ? ` (${wanted})` : ''}</button>
        ))}
      </div>
      <div className="pk-match t-footnote" role="status">
        {waiting ? (rest.isError ? 'Couldn’t load every item.' : 'Loading…') : <>{filter === 'Near price' && `${formatMoneyCompact(low)}–${formatMoneyCompact(high)} · `}
        {matching.length > 0
          ? `${found} ${found === 1 ? 'product' : 'products'} · ${chance(partial ? total : matching.reduce((sum, g) => sum + g.weight, 0))} of all pulls`
          : filter === 'Favorites' && !search ? 'Open an item to add it to your favorites.' : 'No matching products in this pack.'}</>}
      </div>
      {waiting && rest.isError && <SecondaryButton compact onClick={() => void rest.refetch()}>Try again</SecondaryButton>}
      {rows.length > 0 && (
        <ul className="card pk-pool-list">
          {rows.map(({ row, count, weight }, i) => {
            const id = row.item.id;
            const key = productKey(row);
            const expanded = open === id;
            return (
              <li key={id}>
                <button type="button" className="pk-row" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : id)}>
                  <OddsRowView row={row} count={count} chance={chance(weight)} want={wants.has(key)} />
                </button>
                {expanded && (
                  <div className="pk-product">
                    <ItemStage item={row.item} className="pk-product-stage" />
                    <dl>{row.item.facts.map(({ label, value }) => (
                      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
                    ))}</dl>
                    <span className="t-footnote">Exact odds · {weight.toLocaleString('en-US')} in {total.toLocaleString('en-US')}</span>
                    <SecondaryButton compact disabled={!wants.ready} onClick={() => wants.toggle(key)}>{wants.has(key) ? 'Remove from favorites' : 'Add to favorites'}</SecondaryButton>
                    <span className="t-footnote" role={wants.problem(key) ? 'alert' : undefined}>{wants.problem(key) ?? WANT_NOTE[wants.kept]}</span>
                  </div>
                )}
                {i < rows.length - 1 && <div className="pk-pool-rule"><Hairline /></div>}
              </li>
            );
          })}
        </ul>
      )}
      {matching.length > POOL_PREVIEW && (
        <SecondaryButton compact className="pk-show-all" onClick={() => startTransition(() => setShowAll(!showAll))}>
          {showAll ? 'Show less' : 'Show all'}
        </SecondaryButton>
      )}
    </section>
  );
}

const WANT_NOTE = {
  account: 'Never affects the odds.',
  browser: 'Kept in this browser. Never affects the odds.',
  visit: 'Kept for this visit only.',
};

/** Rows of the pool shown before "Show all", and how many more have their photos fetched ahead (its first screen). */
const POOL_PREVIEW = 6;
const POOL_AHEAD = 12;

/** OddsRowView: the bottle, its house and name, the details (and how many), and its value. */
function OddsRowView({ row, count, chance, want }: { row: OddsRow; count: number; chance: string; want: boolean }) {
  const d = row.item.display;
  const title = itemLabel(row.item);
  const sub = keepUnits([d.detail, d.highlight, count > 1 ? `${count} in pool` : null].filter(Boolean).join(' · '));
  return (
    <>
      <BottleThumb item={row.item} />
      <div className="pk-row-main">
        <div className="pk-row-text">
          <span className="pk-row-title">{title}</span>
          <span className="pk-row-sub">
            <span className="pk-dot" style={{ background: rarityColor(row.rarity) }} aria-hidden="true" />
            {want && <><BookmarkIcon className="pk-want" size={12} /><span className="visually-hidden">In your favorites. </span></>}
            {sub}
          </span>
        </div>
        <span className="pk-row-value">{formatMoney(cents(row.item.fmvCents))}<small>{chance}</small></span>
      </div>
    </>
  );
}
