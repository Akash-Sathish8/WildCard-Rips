/**
 * The Vault tab (VaultView.swift): every pack of every category in one place, filtered For Him /
 * For Her (unisex categories show under both). All: open categories as rows (For Him, then For Her),
 * then Coming soon as compact tiles; one category: its packs in a grid. Dark brand look. Behind the `vault` feature flag (GET /packs -> features).
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { CategoryManifest, PackSummary } from '../../api/types';
import { PackBox, prewarmPackFace } from '../../art/PackBox';
import { cents, formatMoney } from '../../lib/money';
import { navTransition } from '../../lib/navTransition';
import './vault-view.css';

export type Audience = 'all' | 'him' | 'her';
const AUDIENCE_KEY = 'packs.vault.audience';

/**
 * The category picked in the Vault, kept while the player opens a pack and comes back. Opening the
 * Vault from its tab always starts on All (Akash, 2026-12-13): PacksView calls resetVaultCategory.
 */
let vaultCategory = 'all';
export function resetVaultCategory() {
  vaultCategory = 'all';
}

/** A pack is For Him or For Her by its shelf; anything else (the Vault shelf) is for everyone. */
export function inAudience(pack: Pick<PackSummary, 'shelf'>, audience: Audience): boolean {
  if (audience === 'all') return true;
  return pack.shelf === audience || (pack.shelf !== 'him' && pack.shelf !== 'her');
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
 * Categories with packs for this audience: open ones first, then the ones coming soon, each in
 * manifest order. Packs go For Him, then For Her, then everyone's, cheapest first in each.
 */
export function vaultSections(categories: readonly CategoryManifest[], packs: readonly PackSummary[], audience: Audience): VaultSection[] {
  const sections = categories
    .map((c) => ({
      category: c,
      soon: c.rippable === false,
      packs: packs.filter((p) => p.categoryId === c.id && inAudience(p, audience)).sort((a, b) => shelfRank(a) - shelfRank(b) || priced(a) - priced(b)),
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
      if (!i.imageUrl || seen.has(i.imageUrl)) continue;
      seen.add(i.imageUrl);
      out.push({ id: i.id, url: i.imageUrl, title: i.title });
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
  const audience = remembered<Audience>(AUDIENCE_KEY, ['all', 'him', 'her'], 'all');
  const cards = vaultSections(categories, packs, audience)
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

function remembered<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode: not remembered.
  }
}

export function VaultView({ packs, categories }: { packs: PackSummary[]; categories: CategoryManifest[] }) {
  const navigate = useNavigate();
  const [category, setCategory] = useState(() => vaultCategory);
  const [audience, setAudience] = useState<Audience>(() => remembered<Audience>(AUDIENCE_KEY, ['all', 'him', 'her'], 'all'));
  const sections = useMemo(() => vaultSections(categories, packs, audience), [categories, packs, audience]);
  const open = sections.filter((s) => !s.soon);
  const soon = sections.filter((s) => s.soon);
  // A remembered category that's gone (or has no packs for this audience) shows All.
  const picked = category === 'all' ? null : (sections.find((s) => s.category.id === category) ?? null);
  const go = (p: PackSummary) => navTransition('push', () => navigate(`/packs/${p.slug}`));

  const pickCategory = (id: string) => {
    vaultCategory = id;
    setCategory(id);
  };
  const chip = (id: string, label: string, isSoon = false) => (
    <button key={id} type="button" role="radio" aria-checked={(picked?.category.id ?? 'all') === id} className="vv-chip" data-soon={isSoon || undefined} onClick={() => pickCategory(id)}>
      {label}
    </button>
  );
  const card = (p: PackSummary, c: CategoryManifest, isSoon: boolean, showShelf: boolean) => {
    const shelf = showShelf && (p.shelf === 'him' || p.shelf === 'her') ? p.shelfLabel : null;
    return (
      <button
        key={p.id}
        type="button"
        className="vv-card"
        data-soon={isSoon || undefined}
        onClick={() => go(p)}
        aria-label={`${c.displayName} ${p.name}${shelf ? ` ${shelf}` : ''}, ${formatMoney(cents(p.priceCents))}${isSoon ? ', coming soon' : ''}`}
      >
        {/* One look in the Vault: every box in the brand's dark, For Her too, so the rows don't flip colour. */}
        <PackBox pack={{ ...p, palette: 'standard' }} front={p.topItems[0] ?? null} className="vv-box" deferFace />
        <span className="vv-name">{p.name}</span>
        <span className="vv-price">
          {formatMoney(cents(p.priceCents))}
          {shelf ? ` · ${shelf}` : ''}
        </span>
        {isSoon ? <span className="vv-soon-badge">Coming soon</span> : null}
      </button>
    );
  };

  return (
    <div className="vv">
      <div className="vv-bar">
        <div className="vv-chips" role="radiogroup" aria-label="Category">
          {chip('all', 'All')}
          {open.map((s) => chip(s.category.id, s.category.displayName))}
          {soon.length > 0 ? (
            <span className="vv-chip-divider" aria-hidden="true">
              Soon
            </span>
          ) : null}
          {soon.map((s) => chip(s.category.id, s.category.displayName, true))}
        </div>
        <label className="vv-filter">
          <span className="visually-hidden">Show packs for</span>
          <select
            value={audience}
            onChange={(e) => {
              const a = e.target.value as Audience;
              setAudience(a);
              remember(AUDIENCE_KEY, a);
            }}
          >
            <option value="all">Everyone</option>
            <option value="him">For Him</option>
            <option value="her">For Her</option>
          </select>
        </label>
      </div>

      {sections.length === 0 ? (
        <p className="vv-empty t-subheadline">Nothing here for this filter yet.</p>
      ) : picked ? (
        <section className="vv-section" aria-label={picked.category.displayName}>
          {picked.soon ? (
            <p className="vv-soon-note" role="note">
              <span className="vv-soon-badge">Coming soon</span>
              {picked.category.displayName} packs can’t be opened yet.
            </p>
          ) : null}
          <div className="vv-grid">{picked.packs.map((p) => card(p, picked.category, picked.soon, true))}</div>
        </section>
      ) : (
        <>
          {open.map(({ category: c, packs: all }) => (
            <section key={c.id} className="vv-section" aria-label={c.displayName}>
              <h2 className="vv-heading">{c.displayName}</h2>
              {shelfRows(all).map((row) => (
                <div key={row.label ?? 'all'} className="vv-shelf">
                  {row.label ? <h3 className="vv-subheading">{row.label}</h3> : null}
                  <div className="vv-row">{row.packs.map((p) => card(p, c, false, !row.label))}</div>
                </div>
              ))}
            </section>
          ))}
          {soon.length > 0 ? (
            <section className="vv-section vv-soon" aria-label="Coming soon">
              <h2 className="vv-heading">Coming soon</h2>
              <div className="vv-soon-grid">
                {soon.map(({ category: c, packs: all }) => (
                  <button key={c.id} type="button" className="vv-soon-tile" onClick={() => pickCategory(c.id)} aria-label={`${c.displayName}, coming soon`}>
                    <span className="vv-soon-thumbs" aria-hidden="true">
                      {previews(all).map((i) => (
                        <img key={i.id} src={i.url} alt="" loading="lazy" decoding="async" onError={(e) => (e.currentTarget.hidden = true)} />
                      ))}
                    </span>
                    <span className="vv-soon-name">{c.displayName}</span>
                    <span className="vv-soon-when">Coming soon</span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
