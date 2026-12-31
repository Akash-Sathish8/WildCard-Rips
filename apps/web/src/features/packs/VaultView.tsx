/**
 * The Vault tab (VaultView.swift): every pack of every category in one place. All: open categories
 * as rows (For Him, then For Her), then Coming soon as compact tiles; one category: that category's
 * section alone, the same rows at the same size, at the top. No For Him / For Her filter (Akash,
 * 13 Dec 2026). Dark brand look. Behind the `vault` feature flag (GET /packs -> features).
 */
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { frontOf, giftHere, stillOf } from '../../art/items3d';
import { useNavigate } from 'react-router';
import type { CategoryManifest, PackSummary } from '../../api/types';
import { ChipRow } from '../../design/components';
import { PackBox, prewarmPackFace } from '../../art/PackBox';
import { cents, formatMoney } from '../../lib/money';
import { navTransition } from '../../lib/navTransition';
import './vault-view.css';

/**
 * The category picked in the Vault, kept while the player opens a pack and comes back. Opening the
 * Vault from its tab always starts on All (Akash, 2026-12-13): PacksView resets the selection in place.
 */
let vaultCategory = 'all';
export function useVaultCategory() {
  const [category, setCategory] = useState(() => vaultCategory);
  const pick = (id: string) => {
    vaultCategory = id;
    setCategory(id);
  };
  return [category, pick] as const;
}

const SHELF_ORDER: Record<string, number> = { him: 0, her: 1 };
const shelfRank = (p: PackSummary) => SHELF_ORDER[p.shelf] ?? 2;
const priced = (p: PackSummary) => Number(BigInt(p.priceCents));

export interface VaultSection {
  category: CategoryManifest;
  packs: PackSummary[];
  /** Not open yet (rippable: false): listed under Coming soon. */
  soon: boolean;
}

/**
 * Categories with packs: open ones first, then the ones coming soon, each in manifest order. Packs
 * go For Him, then For Her, then everyone's, cheapest first in each.
 */
export function vaultSections(categories: readonly CategoryManifest[], packs: readonly PackSummary[]): VaultSection[] {
  const sections = categories
    .map((c) => ({
      category: c,
      soon: c.rippable === false,
      packs: packs.filter((p) => p.categoryId === c.id).sort((a, b) => shelfRank(a) - shelfRank(b) || priced(a) - priced(b)),
    }))
    .filter((s) => s.packs.length > 0);
  return [...sections.filter((s) => !s.soon), ...sections.filter((s) => s.soon)];
}

/** A section's packs as rows: one per shelf when it has both For Him and For Her, else one. */
export function shelfRows(packs: readonly PackSummary[]): { label: string | null; packs: PackSummary[] }[] {
  const him = packs.filter((p) => p.shelf === 'him');
  const her = packs.filter((p) => p.shelf === 'her');
  if (him.length === 0 || her.length === 0) return [{ label: null, packs: [...packs] }];
  const rest = packs.filter((p) => p.shelf !== 'him' && p.shelf !== 'her');
  return [
    { label: him[0]!.shelfLabel, packs: him },
    { label: her[0]!.shelfLabel, packs: her },
    ...(rest.length ? [{ label: 'Everyone', packs: rest }] : []),
  ];
}

/** Up to four item pictures from a category's packs, for its Coming soon tile. */
function previews(packs: readonly PackSummary[]) {
  const seen = new Set<string>();
  const out: { id: string; url: string; title: string }[] = [];
  for (const p of packs) {
    for (const i of p.topItems) {
      const url = stillOf(i);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      out.push({ id: i.id, url, title: i.title });
      break;
    }
    if (out.length === 4) break;
  }
  return out;
}

/** The Vault's box width (vault-view.css: .vv-row columns, 168px from 768px wide). */
const vaultBoxWidth = () => (matchMedia('(min-width: 768px)').matches ? 168 : 132);

/**
 * Draws the Vault's boxes (All, as it opens) ahead of time, a couple per idle moment, while the
 * shelf is on screen: tapping Vault then mounts boxes whose faces are already drawn, and photos
 * already decoded (LEGO, Golf and Tech were fetched only when the Vault opened). Returns a stop.
 */
export function prewarmVault(categories: readonly CategoryManifest[], packs: readonly PackSummary[]): () => void {
  const cards = vaultSections(categories, packs)
    .filter((s) => !s.soon)
    .flatMap((s) => shelfRows(s.packs).flatMap((r) => r.packs));
  const w = vaultBoxWidth();
  let stopped = false;
  let handle = 0;
  const idle = (fn: () => void) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 1500 }) : window.setTimeout(fn, 60));
  const next = (i: number) => {
    if (stopped || i >= cards.length) return;
    handle = idle(() => {
      if (stopped) return;
      const p = cards[i]!;
      void prewarmPackFace({ ...p, palette: 'standard' }, p.topItems[0] ?? null, w).finally(() => next(i + 1));
    });
  };
  next(0);
  return () => {
    stopped = true;
    if (typeof cancelIdleCallback === 'function') cancelIdleCallback(handle);
    else clearTimeout(handle);
  };
}

/** Remember shelves temporarily filtered out without keeping their canvases mounted. */
function VaultRow({ id, positions, children }: { id: string; positions: Map<string, number>; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = ref.current!;
    const left = positions.get(id);
    if (left) row.scrollLeft = left;
    return () => {
      positions.set(id, row.scrollLeft);
    };
  }, [id, positions]);
  return <div className="vv-row" ref={ref}>{children}</div>;
}

export function VaultView({ packs, categories, category, onCategoryChange }: {
  packs: PackSummary[];
  categories: CategoryManifest[];
  category: string;
  onCategoryChange: (id: string) => void;
}) {
  const navigate = useNavigate();
  const [positions] = useState(() => new Map<string, number>());
  const sections = useMemo(() => vaultSections(categories, packs), [categories, packs]);
  const open = sections.filter((s) => !s.soon);
  const soon = sections.filter((s) => s.soon);
  // A remembered category that's gone (or has no packs) shows All.
  const picked = category === 'all' ? null : (sections.find((s) => s.category.id === category) ?? null);
  const go = (p: PackSummary) => navTransition('push', () => navigate(`/packs/${p.slug}`));

  const options = [
    { id: 'all', label: 'All' },
    ...open.map(({ category: c }) => ({ id: c.id, label: c.displayName })),
    ...soon.map(({ category: c }, i) => ({ id: c.id, label: c.displayName, muted: true, divider: i === 0 ? 'Soon' : undefined })),
  ];
  const card = (p: PackSummary, c: CategoryManifest, isSoon: boolean, showShelf: boolean) => {
    const shelf = showShelf && (p.shelf === 'him' || p.shelf === 'her') ? p.shelfLabel : null;
    return (
      <button
        key={p.id}
        type="button"
        className="vv-card"
        data-soon={isSoon || undefined}
        onClick={() => go(p)}
        aria-label={`${c.displayName} ${p.name}, ${formatMoney(cents(p.priceCents))}${shelf ? ` · ${shelf}` : ''}${isSoon ? ', coming soon' : ''}`}
      >
        {/* One look in the Vault: every box in the brand's dark, For Her too, so the rows don't flip colour. */}
        <PackBox pack={{ ...p, palette: 'standard' }} front={frontOf(p.topItems)} className="vv-box" deferFace />
        <span className="vv-name">{p.name}</span>
        <span className="vv-price">
          {formatMoney(cents(p.priceCents))}
          {shelf ? ` · ${shelf}` : ''}
        </span>
        {isSoon ? <span className="vv-soon-badge">Coming soon</span> : null}
      </button>
    );
  };

  // A category's heading, then a row per shelf (For Him, For Her) when it has both.
  const section = ({ category: c, packs: all, soon: isSoon }: VaultSection) => (
    <section key={c.id} className="vv-section" aria-label={c.displayName}>
      <h2 className="vv-heading">{c.displayName}</h2>
      {isSoon ? (
        <p className="vv-soon-note" role="note">
          <span className="vv-soon-badge">Coming soon</span>
          {c.displayName} packs can’t be opened yet.
        </p>
      ) : null}
      {shelfRows(all).map((row) => (
        <div key={row.label ?? 'all'} className="vv-shelf">
          {row.label ? <h3 className="vv-subheading">{row.label}</h3> : null}
          <VaultRow id={`${c.id}:${row.label ?? 'all'}`} positions={positions}>
            {row.packs.map((p) => card(p, c, isSoon, !row.label))}
          </VaultRow>
        </div>
      ))}
    </section>
  );

  return (
    <div className="vv">
      <ChipRow className="vv-chips" label="Category" options={options} value={picked?.category.id ?? 'all'} onChange={onCategoryChange} />
      {sections.length === 0 && <p className="vv-empty t-subheadline">Nothing here yet.</p>}
      {/* Same keyed siblings on All and on a category: keep the row's scroll and drawn canvases. */}
      {(picked ? [picked] : open).map(section)}
      {!picked && soon.length > 0 && (
        <section className="vv-section vv-soon" aria-label="Coming soon">
          <h2 className="vv-heading">Coming soon</h2>
          <div className="vv-soon-grid">
            {soon.map(({ category: c, packs: all }) => (
              <button key={c.id} type="button" className="vv-soon-tile" onClick={() => onCategoryChange(c.id)}>
                <span className="vv-soon-thumbs" aria-hidden="true">
                  {previews(all).map((i) => (
                    <img key={i.id} src={i.url} alt="" loading="lazy" decoding="async" onError={(e) => void (e.currentTarget.src = giftHere)} />
                  ))}
                </span>
                <span className="vv-soon-name">{c.displayName}</span>
                <span className="vv-soon-when">Coming soon</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
