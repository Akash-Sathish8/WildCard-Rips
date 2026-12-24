import { startTransition, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router';
import type { OddsRow, PackDetail } from '../../api/types';
import { loadImage } from '../../art/images';
import { Hairline, SecondaryButton, SectionHeader } from '../../design/components';
import { itemLabel, keepUnits } from '../../lib/itemLabel';
import { cents, formatMoney, formatMoneyCompact, percentFromPpm } from '../../lib/money';
import { holdBackPrefetch } from '../../lib/network';
import { rarityColor } from '../../lib/rarity';
import { BottleThumb } from './shared';

type Filter = 'All' | 'Near price' | 'Saved';
const SAVED_KEY = 'wildcard.savedProducts.v1';

function readSaved(): Set<string> {
  try {
    const keys: unknown = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]');
    if (Array.isArray(keys)) return new Set(keys.filter((k): k is string => typeof k === 'string'));
  } catch {
    // Storage may be unavailable. Browsing still works.
  }
  return new Set();
}

// Independent of price and stock unit, so a reprice or a second pack can find the same item.
const productKey = ({ item }: OddsRow) => JSON.stringify([item.categoryId, item.title, item.subtitle, item.badges]);

export function PackExplorer({ detail }: { detail: PackDetail }) {
  const [filter, setFilter] = useState<Filter>('All');
  const [search, setSearch] = useState('');
  const [saved, setSaved] = useState(readSaved);
  const [temporary, setTemporary] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (key: string) => {
    const next = new Set(saved);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setSaved(next);
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify([...next]));
    } catch {
      setTemporary(true);
    }
  };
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
    const urls = (from: number, to: number) => groups.slice(from, to).flatMap((g) => g.row.item.imageUrl ?? []);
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
  const matching = groups.filter(({ row }) => {
    const value = cents(row.item.fmvCents);
    if (filter === 'Near price' && (value < low || value > high)) return false;
    if (filter === 'Saved' && !saved.has(productKey(row))) return false;
    return [row.item.title, row.item.subtitle, ...row.item.facts.map((f) => f.value)].join(' ').toLowerCase().includes(search.trim().toLowerCase());
  });
  const rows = showAll ? matching : matching.slice(0, POOL_PREVIEW);
  const total = Number(detail.totalWeight);
  const chance = (weight: number) => percentFromPpm(weight > 0 && total > 0 ? Math.max(1, Math.floor(weight * 1e6 / total)) : 0);
  return (
    <section className="pk-pool" aria-label="Every item">
      <SectionHeader title="Every item" trailing={`${detail.poolSize} in pool`} />
      <input type="search" className="pk-search" placeholder="Search products and brands" aria-label="Search products and brands"
        value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="pk-filters" role="group" aria-label="Browse products">
        {(['All', 'Near price', 'Saved'] as const).map((name) => (
          <button key={name} type="button" aria-pressed={filter === name} onClick={() => setFilter(name)}>{name}</button>
        ))}
      </div>
      <div className="pk-match t-footnote" role="status">
        {filter === 'Near price' && `${formatMoneyCompact(low)}–${formatMoneyCompact(high)} · `}
        {matching.length > 0
          ? `${matching.length} ${matching.length === 1 ? 'product' : 'products'} · ${chance(matching.reduce((sum, g) => sum + g.weight, 0))} of all pulls`
          : filter === 'Saved' && !search ? 'Open an item and save it here to revisit it.' : 'No matching products in this pack.'}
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
                  <OddsRowView row={row} count={count} chance={chance(weight)} />
                </button>
                {expanded && (
                  <div className="pk-product">
                    <BottleThumb item={row.item} size={158} corner={18} />
                    <dl>{row.item.facts.map(({ label, value }) => (
                      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
                    ))}</dl>
                    <span className="t-footnote">Exact odds · {weight.toLocaleString('en-US')} in {total.toLocaleString('en-US')}</span>
                    <SecondaryButton compact onClick={() => toggle(key)}>{saved.has(key) ? 'Remove from saved' : 'Save item'}</SecondaryButton>
                    <span className="t-footnote">{temporary ? 'Saved for this visit only.' : 'Saves stay in this browser and never affect the odds.'}</span>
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

/** Rows of the pool shown before "Show all", and how many more have their photos fetched ahead (its first screen). */
const POOL_PREVIEW = 6;
const POOL_AHEAD = 12;

function groupOdds(odds: OddsRow[]): { row: OddsRow; count: number; weight: number }[] {
  const out: { row: OddsRow; count: number; weight: number }[] = [];
  const at = new Map<string, number>();
  for (const row of odds) {
    const key = JSON.stringify([productKey(row), row.item.fmvCents]);
    const i = at.get(key);
    if (i === undefined) {
      at.set(key, out.length);
      out.push({ row, count: 1, weight: row.weight });
    } else {
      out[i]!.count += 1;
      out[i]!.weight += row.weight;
    }
  }
  return out;
}

/** OddsRowView: the bottle, its house and name, the details (and how many), and its value. */
function OddsRowView({ row, count, chance }: { row: OddsRow; count: number; chance: string }) {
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
            {sub}
          </span>
        </div>
        <span className="pk-row-value">{formatMoney(cents(row.item.fmvCents))}<small>{chance}</small></span>
      </div>
    </>
  );
}
