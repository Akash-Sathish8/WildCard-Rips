/**
 * The Vault tab (VaultView.swift): every pack of every category in one place, filtered For Him /
 * For Her (unisex categories show under both). Dark brand look.
 *
 * Phone: the packs are playing cards in a snap row per category, its name big over it. Desk: a
 * rail of categories on the left; each category a small showroom, its packs on a lit floor. On both, categories that aren't launched fold up at the end into closed fans marked
 * Coming soon (their packs are there, drained, and don't open).
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { CategoryManifest, PackSummary } from '../../api/types';
import type { CSSProperties } from 'react';
import { PackBox } from '../../art/PackBox';
import { useComingSoon } from '../../lib/categories';
import { cents, formatMoney } from '../../lib/money';
import { useSurface } from '../../surface/surface';
import { SoonTag } from './ComingSoon';
import { packColors, tierClass, tierNumeral } from './theme';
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
  const desk = useSurface() === 'desk';
  const ids = useMemo(() => ['all', ...categories.map((c) => c.id)], [categories]);
  const [category, setCategory] = useState(() => remembered(CATEGORY_KEY, ids, 'all'));
  const [audience, setAudience] = useState<Audience>(() => remembered<Audience>(AUDIENCE_KEY, ['all', 'him', 'her'], 'all'));
  const sections = useMemo(() => vaultSections(categories, packs, audience), [categories, packs, audience]);
  const soon = useComingSoon();
  const all = category === 'all';
  const shown = all ? sections : sections.filter((s) => s.category.id === category);
  // In All, the launched categories first; the rest fold up at the end.
  const open = shown.filter((s) => !soon(s.category.id));
  const later = all ? shown.filter((s) => soon(s.category.id)) : [];
  const single = all ? null : (shown[0] ?? null);
  const go = (p: PackSummary) => navigate(`/packs/${p.slug}`);

  const pickCategory = (id: string) => {
    setCategory(id);
    remember(CATEGORY_KEY, id);
  };
  const label = (c: CategoryManifest, p: PackSummary) =>
    `${c.displayName} ${p.name}${p.shelf === 'him' || p.shelf === 'her' ? ` ${p.shelfLabel}` : ''}, ${formatMoney(cents(p.priceCents))}${soon(c.id) ? ', coming soon' : ''}`;

  const card = (c: CategoryManifest, p: PackSummary, i: number) => {
    const off = soon(c.id);
    return (
      <button
        key={p.id}
        type="button"
        className="vv-card"
        data-soon={off || undefined}
        data-rank={tierNumeral(p.tier)}
        style={{ '--lit': packColors(p.tier, p.palette).light, '--i': i } as CSSProperties}
        aria-disabled={off || undefined}
        onClick={() => (off ? undefined : go(p))}
        aria-label={label(c, p)}
      >
        <span className="vv-box">
          <PackBox pack={p} front={p.topItems[0] ?? null} />
        </span>
        <span className={`vv-name ${tierClass(p.tier)}`}>{p.name}</span>
        <span className="vv-price">
          {formatMoney(cents(p.priceCents))}
          {p.shelf === 'him' || p.shelf === 'her' ? ` · ${p.shelfLabel}` : ''}
        </span>
      </button>
    );
  };

  const filter = (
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
  );
  const chips = (
    <div className="vv-chips" role="radiogroup" aria-label="Category">
      {[{ id: 'all', displayName: 'All' }, ...sections.map((s) => s.category)].map((c) => {
        const n = c.id === 'all' ? null : sections.find((s) => s.category.id === c.id)?.packs.length;
        return (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={category === c.id}
            className="vv-chip"
            data-soon={(c.id !== 'all' && soon(c.id)) || undefined}
            data-count={desk && n ? n : undefined}
            onClick={() => pickCategory(c.id)}
          >
            <span>{c.displayName}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className={desk ? 'vv vv-desk' : 'vv vv-phone'}>
      {desk ? (
        <aside className="vv-rail">
          <p className="vv-rail-title" aria-hidden="true">
            Vault
          </p>
          {chips}
          {filter}
        </aside>
      ) : (
        <div className="vv-bar">
          {chips}
          {filter}
        </div>
      )}

      <div className="vv-body">
        {shown.length === 0 ? (
          <p className="vv-empty t-subheadline">Nothing here for this filter yet.</p>
        ) : single ? (
          <section className="vv-section vv-one" aria-label={single.category.displayName} data-soon={soon(single.category.id) || undefined}>
            <h2 className="vv-heading">
              <span>{single.category.displayName}</span>
              {soon(single.category.id) ? <SoonTag className="vv-heading-soon" /> : null}
            </h2>
            <div className="vv-grid">{single.packs.map((p, i) => card(single.category, p, i))}</div>
          </section>
        ) : (
          <>
            {open.map(({ category: c, packs: row }) => (
              <section key={c.id} className="vv-section" aria-label={c.displayName}>
                <h2 className="vv-heading">
                  <span>{c.displayName}</span>
                  <span className="vv-count">{row.length} packs</span>
                </h2>
                <div className="vv-row">{row.map((p, i) => card(c, p, i))}</div>
              </section>
            ))}
            {later.length > 0 ? (
              <div className="vv-later">
                <h2 className="vv-later-title">
                  <SoonTag />
                </h2>
                <div className="vv-later-grid">
                  {later.map(({ category: c, packs: row }) => (
                    <section key={c.id} className="vv-section vv-fan" aria-label={c.displayName} data-soon>
                      <h3 className="vv-fan-name">{c.displayName}</h3>
                      <div className="vv-fan-cards" style={{ '--n': row.length } as CSSProperties}>
                        {row.map((p, i) => card(c, p, i))}
                      </div>
                    </section>
                  ))}
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
