/**
 * The Vault tab (VaultView.swift): every pack of every category in one place, filtered For Him /
 * For Her (unisex categories show under both). All: a row of packs per category; one category:
 * its packs in a grid. Dark brand look. Behind the `vault` feature flag (GET /packs -> features).
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { CategoryManifest, PackSummary } from '../../api/types';
import { PackBox } from '../../art/PackBox';
import { useComingSoon } from '../../lib/categories';
import { cents, formatMoney } from '../../lib/money';
import { SoonTag } from './ComingSoon';
import './vault-view.css';

export type Audience = 'all' | 'him' | 'her';
const CATEGORY_KEY = 'packs.vault.category';
const AUDIENCE_KEY = 'packs.vault.audience';

/** A pack is For Him or For Her by its shelf; anything else (the Vault shelf) is for everyone. */
export function inAudience(pack: Pick<PackSummary, 'shelf'>, audience: Audience): boolean {
  if (audience === 'all') return true;
  return pack.shelf === audience || (pack.shelf !== 'him' && pack.shelf !== 'her');
}

/** Categories with packs for this audience, in manifest order, each with its packs cheapest first. */
export function vaultSections(categories: readonly CategoryManifest[], packs: readonly PackSummary[], audience: Audience) {
  const priced = (p: PackSummary) => Number(BigInt(p.priceCents));
  return categories
    .map((c) => ({ category: c, packs: packs.filter((p) => p.categoryId === c.id && inAudience(p, audience)).sort((a, b) => priced(a) - priced(b)) }))
    .filter((s) => s.packs.length > 0);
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
  const ids = useMemo(() => ['all', ...categories.map((c) => c.id)], [categories]);
  const [category, setCategory] = useState(() => remembered(CATEGORY_KEY, ids, 'all'));
  const [audience, setAudience] = useState<Audience>(() => remembered<Audience>(AUDIENCE_KEY, ['all', 'him', 'her'], 'all'));
  const sections = useMemo(() => vaultSections(categories, packs, audience), [categories, packs, audience]);
  const shown = category === 'all' ? sections : sections.filter((s) => s.category.id === category);
  const soon = useComingSoon();
  const open = (p: PackSummary) => navigate(`/packs/${p.slug}`);

  const pickCategory = (id: string) => {
    setCategory(id);
    remember(CATEGORY_KEY, id);
  };

  return (
    <div className="vv">
      <div className="vv-bar">
        <div className="vv-chips" role="radiogroup" aria-label="Category">
          {[{ id: 'all', displayName: 'All' }, ...sections.map((s) => s.category)].map((c) => (
            <button key={c.id} type="button" role="radio" aria-checked={category === c.id} className="vv-chip" onClick={() => pickCategory(c.id)}>
              {c.displayName}
            </button>
          ))}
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

      {shown.length === 0 ? (
        <p className="vv-empty t-subheadline">Nothing here for this filter yet.</p>
      ) : (
        shown.map(({ category: c, packs: row }) => (
          <section key={c.id} className="vv-section" aria-label={c.displayName}>
            {category === 'all' ? (
              <h2 className="vv-heading">
                {c.displayName}
                {soon(c.id) ? <SoonTag className="vv-heading-soon" /> : null}
              </h2>
            ) : soon(c.id) ? (
              <SoonTag className="vv-soon-banner" />
            ) : null}
            <div className={category === 'all' ? 'vv-row' : 'vv-grid'}>
              {row.map((p) => {
                const later = soon(c.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    className="vv-card"
                    data-soon={later || undefined}
                    aria-disabled={later || undefined}
                    onClick={() => (later ? undefined : open(p))}
                    aria-label={`${c.displayName} ${p.name}${p.shelf === 'him' || p.shelf === 'her' ? ` ${p.shelfLabel}` : ''}, ${formatMoney(cents(p.priceCents))}${later ? ', coming soon' : ''}`}
                  >
                    <PackBox pack={p} front={p.topItems[0] ?? null} className="vv-box" />
                    <span className="vv-name">{p.name}</span>
                    <span className="vv-price">
                      {formatMoney(cents(p.priceCents))}
                      {p.shelf === 'him' || p.shelf === 'her' ? ` · ${p.shelfLabel}` : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
