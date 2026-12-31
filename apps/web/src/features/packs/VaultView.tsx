/**
 * The Vault tab (VaultView.swift): every pack in one place, a row for each of the other tabs
 * (Colognes, Perfumes, Makeup, …), then the ones coming soon as compact tiles that open their tab.
 * Dark brand look. Behind the `vault` feature flag (GET /packs -> features).
 */
import { useMemo } from 'react';
import { frontOf, giftHere, stillOf } from '../../art/items3d';
import { useNavigate } from 'react-router';
import type { CategoryManifest, PackSummary } from '../../api/types';
import { PackBox, prewarmPackFace } from '../../art/PackBox';
import { cents, formatMoney } from '../../lib/money';
import { shelfKey, shelvesFor, type Shelf } from '../../lib/shelves';
import { navTransition } from '../../lib/navTransition';
import './vault-view.css';

const priced = (p: PackSummary) => Number(BigInt(p.priceCents));

export interface VaultSection {
  tab: Shelf;
  packs: PackSummary[];
}

/** Every tab with its packs, cheapest first. */
export function vaultSections(categories: readonly CategoryManifest[], packs: readonly PackSummary[]): VaultSection[] {
  return shelvesFor(categories, packs).map((tab) => ({
    tab,
    packs: packs.filter((p) => shelfKey(p) === tab.key).sort((a, b) => priced(a) - priced(b)),
  }));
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
 * Draws the Vault's boxes ahead of time, a couple per idle moment, while the
 * shelf is on screen: tapping Vault then mounts boxes whose faces are already drawn, and photos
 * already decoded (LEGO, Golf and Tech were fetched only when the Vault opened). Returns a stop.
 */
export function prewarmVault(categories: readonly CategoryManifest[], packs: readonly PackSummary[]): () => void {
  const cards = vaultSections(categories, packs)
    .filter((s) => !s.tab.soon)
    .flatMap((s) => s.packs);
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

export function VaultView({ packs, categories, onPick }: {
  packs: PackSummary[];
  categories: CategoryManifest[];
  /** Opens a tab, by its key. */
  onPick: (key: string) => void;
}) {
  const navigate = useNavigate();
  const sections = useMemo(() => vaultSections(categories, packs), [categories, packs]);
  const soon = sections.filter((s) => s.tab.soon);
  const go = (p: PackSummary) => navTransition('push', () => navigate(`/packs/${p.slug}`));

  return (
    <div className="vv">
      {sections.length === 0 && <p className="vv-empty t-subheadline">Nothing here yet.</p>}
      {sections.filter((s) => !s.tab.soon).map(({ tab, packs: row }) => (
        <section key={tab.key} className="vv-section" aria-label={tab.label}>
          <h2 className="vv-heading">{tab.label}</h2>
          <div className="vv-row">
            {row.map((p) => (
              <button key={p.id} type="button" className="vv-card" onClick={() => go(p)} aria-label={`${tab.label} ${p.name}, ${formatMoney(cents(p.priceCents))}`}>
                {/* One look in the Vault: every box in the brand's dark, so the rows don't flip colour. */}
                <PackBox pack={{ ...p, palette: 'standard' }} front={frontOf(p.topItems)} className="vv-box" deferFace />
                <span className="vv-name">{p.name}</span>
                <span className="vv-price">{formatMoney(cents(p.priceCents))}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
      {soon.length > 0 && (
        <section className="vv-section vv-soon" aria-label="Coming soon">
          <h2 className="vv-heading">Coming soon</h2>
          <div className="vv-soon-grid">
            {soon.map(({ tab, packs: all }) => (
              <button key={tab.key} type="button" className="vv-soon-tile" onClick={() => onPick(tab.key)}>
                <span className="vv-soon-thumbs" aria-hidden="true">
                  {previews(all).map((i) => (
                    <img key={i.id} src={i.url} alt="" loading="lazy" decoding="async" onError={(e) => void (e.currentTarget.src = giftHere)} />
                  ))}
                </span>
                <span className="vv-soon-name">{tab.label}</span>
                <span className="vv-soon-when">Coming soon</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
