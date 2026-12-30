import { startTransition, Suspense, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router';
import type { OddsRow, PackDetail } from '../../api/types';
import { lazyRetry } from '../../app/recovery';
import { loadImage } from '../../art/images';
import { Hairline, SecondaryButton, SectionHeader } from '../../design/components';
import { itemLabel, keepUnits } from '../../lib/itemLabel';
import { cents, formatMoney, formatMoneyCompact, percentFromPpm } from '../../lib/money';
import { holdBackPrefetch } from '../../lib/network';
import { rarityColor } from '../../lib/rarity';
import { groupOdds, productKey } from './pool';
import { BottleThumb } from './shared';
import { stillOf } from '../../art/items3d';
import { BookmarkIcon } from '../../design/icons';
import { useWants } from './wants';

const ItemStage = lazyRetry(() => import('../../art/ItemStage').then((m) => ({ default: m.ItemStage })));

const FILTERS = ['All', 'Near price', 'Want list'] as const;
type Filter = (typeof FILTERS)[number];
export function PackExplorer({ detail }: { detail: PackDetail }) {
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
  const matching = filter === 'All' && !query
    ? groups
    : groups.filter(({ row }) => {
        if (filter === 'Near price') {
          const value = cents(row.item.fmvCents);
          if (value < low || value > high) return false;
        }
        if (filter === 'Want list' && !wants.has(productKey(row))) return false;
        return !query || [row.item.title, row.item.subtitle, ...row.item.facts.map((f) => f.value)].join(' ').toLowerCase().includes(query);
      });
  const wanted = new Set(groups.map(({ row }) => productKey(row)).filter(wants.has)).size;
  const rows = showAll ? matching : matching.slice(0, POOL_PREVIEW);
  const total = Number(detail.totalWeight);
  const chance = (weight: number) => percentFromPpm(weight > 0 && total > 0 ? Math.max(1, Math.floor(weight * 1e6 / total)) : 0);
  return (
    <section className="pk-pool" aria-label="Every item">
      <SectionHeader title="Every item" trailing={`${detail.poolSize} in pool`} />
      <input type="search" className="pk-search" placeholder="Search products and brands" aria-label="Search products and brands"
        value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="pk-filters" role="group" aria-label="Browse products">
        {FILTERS.map((name) => (
          <button key={name} type="button" aria-pressed={filter === name} onClick={() => setFilter(name)}>{name}{name === 'Want list' && wanted > 0 ? ` (${wanted})` : ''}</button>
        ))}
      </div>
      <div className="pk-match t-footnote" role="status">
        {filter === 'Near price' && `${formatMoneyCompact(low)}–${formatMoneyCompact(high)} · `}
        {matching.length > 0
          ? `${matching.length} ${matching.length === 1 ? 'product' : 'products'} · ${chance(matching.reduce((sum, g) => sum + g.weight, 0))} of all pulls`
          : filter === 'Want list' && !search ? 'Open an item to add it to your want list.' : 'No matching products in this pack.'}
      </div>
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
                    <Suspense fallback={<div className="pk-product-stage" />}>
                      <ItemStage item={row.item} className="pk-product-stage" />
                    </Suspense>
                    <dl>{row.item.facts.map(({ label, value }) => (
                      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
                    ))}</dl>
                    <span className="t-footnote">Exact odds · {weight.toLocaleString('en-US')} in {total.toLocaleString('en-US')}</span>
                    <SecondaryButton compact disabled={!wants.ready} onClick={() => wants.toggle(key)}>{wants.has(key) ? 'Remove from want list' : 'Add to want list'}</SecondaryButton>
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
  const sub = keepUnits([d.detail ?? row.item.subtitle, d.highlight, count > 1 ? `${count} in pool` : null].filter(Boolean).join(' · '));
  return (
    <>
      <BottleThumb item={row.item} />
      <div className="pk-row-main">
        <div className="pk-row-text">
          <span className="pk-row-title">{title}</span>
          <span className="pk-row-sub">
            <span className="pk-dot" style={{ background: rarityColor(row.rarity) }} aria-hidden="true" />
            {want && <><BookmarkIcon className="pk-want" size={12} /><span className="visually-hidden">On your want list. </span></>}
            {sub}
          </span>
        </div>
        <span className="pk-row-value">{formatMoney(cents(row.item.fmvCents))}<small>{chance}</small></span>
      </div>
    </>
  );
}
