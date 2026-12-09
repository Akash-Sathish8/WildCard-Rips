/**
 * Packs, desk: the showroom. Every rank of the shelf stands on one lit plinth, the shelf's name
 * huge and hollow behind them, a spotlight following the cursor. Point at a pack (or tab to it)
 * and it lifts, lit in its tier's colour, its details underneath; click it to open it. The best
 * bottles in the shelf run along the bottom.
 */
import { useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { PackSummary } from '../../api/types';
import { PackBox } from '../../art/PackBox';
import { SecondaryButton } from '../../design/components';
import { cents, formatMoney } from '../../lib/money';
import { SoonTag } from '../../features/packs/ComingSoon';
import { Segmented } from '../../features/packs/Segmented';
import { VaultView } from '../../features/packs/VaultView';
import { BottleThumb, ErrorState, NoPacks, loadMessage } from '../../features/packs/shared';
import { packColors, tierClass } from '../../features/packs/theme';
import type { PacksScreen } from '../../features/packs/usePacksScreen';
import { useReducedMotion } from '../surface';
import './desk-packs.css';

const lit = (p: PackSummary) => ({ '--lit': packColors(p.tier, p.palette).light }) as CSSProperties;
const heroesOf = (p: PackSummary) => p.topItems.filter((i) => i.imageUrl);

export function DeskPacks({ s }: { s: PacksScreen }) {
  const { shelf, current, inVault } = s;
  const word = inVault ? 'Vault' : (s.group?.label ?? '');
  return (
    <main className="page dp">
      <h1 className="visually-hidden">Packs</h1>
      <div className="dp-controls">
        {s.showShelfSwitch ? <Segmented className="dp-shelves" tabs={s.shelfTabs} value={s.shelfValue} onChange={s.pickGroup} label="Shelf" /> : null}
        {s.categoryTabs && s.tab ? <Segmented className="dp-categories" tabs={s.categoryTabs} value={s.tab.key} onChange={s.pickShelf} label="Category" /> : null}
      </div>

      {inVault ? (
        <VaultView packs={s.all} categories={s.packs.data?.categories ?? []} />
      ) : s.packs.error && s.all.length === 0 ? (
        <ErrorState message={loadMessage(s.packs.error)} retry={() => void s.packs.refetch()} />
      ) : current ? (
        <Showroom key={s.tab?.key} s={s} shelf={shelf} word={word} />
      ) : s.packs.isPending ? (
        <div className="pk-loading" aria-busy="true">
          <span className="spinner tertiary" role="status" aria-label="Loading" />
        </div>
      ) : s.packs.isSuccess && s.all.length === 0 ? (
        <NoPacks />
      ) : null}
    </main>
  );
}

function Showroom({ s, shelf, word }: { s: PacksScreen; shelf: PackSummary[]; word: string }) {
  const reduce = useReducedMotion();
  const room = useRef<HTMLDivElement>(null);
  // The pack pointed at; the focused one (the last one pointed at, or the first) otherwise.
  const [hot, setHot] = useState<string | null>(null);
  const focus = shelf.find((p) => p.id === hot) ?? s.current ?? shelf[0]!;
  const soon = s.soon(focus.categoryId);
  const move = (e: PointerEvent) => {
    if (reduce) return;
    const el = room.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - r.left}px`);
    el.style.setProperty('--my', `${e.clientY - r.top}px`);
  };
  const point = (p: PackSummary) => {
    setHot(p.id);
    s.setFocused(p.id);
  };
  const pulls = shelf
    .flatMap((p) => p.topItems.slice(0, 5).map((item) => ({ item, pack: p })))
    .filter((x) => x.item.imageUrl)
    .sort((a, b) => Number(BigInt(b.item.fmvCents) - BigInt(a.item.fmvCents)));

  return (
    <div className="dp-room" ref={room} onPointerMove={move} style={lit(focus)}>
      <span className="dp-word" aria-hidden="true" style={{ '--chars': Math.max(4, word.length) } as CSSProperties}>
        {word}
      </span>

      <div className="dp-plinth" style={{ '--n': shelf.length } as CSSProperties}>
        {shelf.map((p, i) => {
          const later = s.soon(p.categoryId);
          const on = p.id === focus.id;
          return (
            <button
              key={p.id}
              type="button"
              className="pk-box-btn dp-pack"
              data-on={on || undefined}
              data-soon={later || undefined}
              style={{ ...lit(p), '--i': i } as CSSProperties}
              onPointerEnter={() => point(p)}
              onFocus={() => point(p)}
              onClick={() => s.open(p)}
              aria-disabled={later || undefined}
              aria-label={`${p.name}, ${formatMoney(cents(p.priceCents))}${p.status === 'paused' ? ', restocking' : ''}${later ? ', coming soon' : ''}`}
              aria-description={later ? undefined : 'Opens the pack'}
            >
              <span className="dp-pack-box">
                <PackBox pack={p} front={heroesOf(p)[0] ?? p.topItems[0] ?? null} heroes={heroesOf(p)} rotatesHero={on} sheen={{ idleDelay: 0.5 + i * 0.7 }} />
              </span>
              <span className={`dp-pack-name ${tierClass(p.tier)}`}>{p.name}</span>
              <span className="dp-pack-price">{formatMoney(cents(p.priceCents))}</span>
            </button>
          );
        })}
      </div>

      <div className="dp-detail" aria-live="polite">
        <p className="dp-detail-line">
          {focus.status === 'paused' ? <span className="pk-restocking">Restocking</span> : null}
          {focus.description}
        </p>
        <p className="dp-detail-facts">
          {focus.poolSize} in the pool · best pull {formatMoney(cents(focus.topItems[0]?.fmvCents ?? '0'))}
        </p>
        {soon ? (
          <SoonTag />
        ) : (
          <SecondaryButton compact type="button" onClick={() => s.open(focus)} aria-label={`View pack, ${focus.name}`}>
            View pack
          </SecondaryButton>
        )}
      </div>

      {pulls.length > 0 ? (
        <section className="dp-pulls" aria-label="Top pulls">
          <div className="dp-pulls-track" data-still={reduce || undefined}>
            {[0, 1].map((copy) => (
              <ul key={copy} aria-hidden={copy === 1 || undefined}>
                {pulls.map(({ item, pack }) => (
                  <li key={item.id + pack.id}>
                    <BottleThumb item={item} size={36} />
                    <span className="dp-pull-name">{item.display.name}</span>
                    <span className="dp-pull-value">{formatMoney(cents(item.fmvCents))}</span>
                    <span className={`dp-pull-tier ${tierClass(pack.tier)}`}>{pack.name}</span>
                  </li>
                ))}
              </ul>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
