/**
 * Packs, phone: the hand. A shelf's packs are its ranks (Deuce 2, Jack J, King K, Ace A), dealt
 * as playing cards: the one you pick lies face up, big, its rank huge behind it; the four are
 * fanned in the thumb zone. Tap a card in the hand to deal it; tap the dealt card (or View pack)
 * to open it; swipe the dealt card to deal the next rank.
 */
import { useRef, type CSSProperties, type PointerEvent } from 'react';
import type { PackSummary } from '../../api/types';
import { PackBox } from '../../art/PackBox';
import { useSize } from '../../art/images';
import { SecondaryButton } from '../../design/components';
import { cents, formatMoney } from '../../lib/money';
import { AccountPill } from '../../features/auth/AccountGate';
import { SoonTag } from '../../features/packs/ComingSoon';
import { Segmented } from '../../features/packs/Segmented';
import { VaultView } from '../../features/packs/VaultView';
import { ErrorState, NoPacks, loadMessage } from '../../features/packs/shared';
import { packColors, tierClass, tierName, tierNumeral } from '../../features/packs/theme';
import type { PacksScreen } from '../../features/packs/usePacksScreen';
import { useReducedMotion } from '../surface';
import './phone-packs.css';

const lit = (p: PackSummary) => ({ '--lit': packColors(p.tier, p.palette).light }) as CSSProperties;
const heroesOf = (p: PackSummary) => p.topItems.filter((i) => i.imageUrl);

export function PhonePacks({ s }: { s: PacksScreen }) {
  const { shelf, current, inVault } = s;
  return (
    <main className="page pp" style={current ? lit(current) : undefined}>
      <h1 className="visually-hidden">Packs</h1>
      <div className="pp-top">
        {s.showShelfSwitch ? <Segmented className="pp-shelves" tabs={s.shelfTabs} value={s.shelfValue} onChange={s.pickGroup} label="Shelf" /> : <span />}
        <AccountPill onAddFunds={() => s.setAddingFunds(true)} />
      </div>
      {s.categoryTabs && s.tab ? <Segmented className="pp-categories" tabs={s.categoryTabs} value={s.tab.key} onChange={s.pickShelf} label="Category" /> : null}

      {inVault ? (
        <VaultView packs={s.all} categories={s.packs.data?.categories ?? []} />
      ) : s.packs.error && s.all.length === 0 ? (
        <ErrorState message={loadMessage(s.packs.error)} retry={() => void s.packs.refetch()} />
      ) : current ? (
        <Table key={s.tab?.key} s={s} shelf={shelf} current={current} />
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

function Table({ s, shelf, current }: { s: PacksScreen; shelf: PackSummary[]; current: PackSummary }) {
  const reduce = useReducedMotion();
  const soon = s.soon(current.categoryId);
  const price = formatMoney(cents(current.priceCents));
  const at = shelf.indexOf(current);
  const deal = (i: number) => {
    const next = shelf[(i + shelf.length) % shelf.length];
    if (next) s.setFocused(next.id);
  };
  // A sideways swipe on the dealt card deals the next (or previous) rank.
  const start = useRef<{ x: number; y: number } | null>(null);
  const down = (e: PointerEvent) => {
    start.current = { x: e.clientX, y: e.clientY };
  };
  const up = (e: PointerEvent) => {
    const from = start.current;
    start.current = null;
    if (!from) return;
    const dx = e.clientX - from.x;
    if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(e.clientY - from.y) * 1.5) {
      swiped.current = true;
      deal(at + (dx < 0 ? 1 : -1));
    }
  };
  const swiped = useRef(false);
  const n = shelf.length;
  // The dealt card is as big as the stage allows: a 5:7 card, 64% of its width at most.
  const [stage, size] = useSize<HTMLDivElement>();
  const cardW = Math.max(0, Math.min(size.w * 0.64, size.h * 0.94 * (5 / 7)));

  return (
    <div className="pp-table">
      <div className="pp-stage" ref={stage} style={{ '--card-w': `${cardW}px`, '--stage-h': `${size.h}px` } as CSSProperties}>
        <span className="pp-rank" aria-hidden="true">
          {tierNumeral(current.tier)}
        </span>
        <button
          key={current.id}
          type="button"
          className={`pp-dealt${reduce ? '' : ' dealing'}`}
          data-soon={soon || undefined}
          data-rank={tierNumeral(current.tier)}
          onPointerDown={down}
          onPointerUp={up}
          onPointerCancel={() => (start.current = null)}
          onClick={() => {
            if (swiped.current) {
              swiped.current = false;
              return;
            }
            s.open(current);
          }}
          aria-disabled={soon || undefined}
          aria-label={`${current.name}, ${price}${soon ? ', coming soon' : ''}`}
          aria-description={soon ? undefined : 'Opens the pack'}
        >
          <span className="pp-dealt-box" aria-hidden="true">
            <PackBox pack={current} front={heroesOf(current)[0] ?? current.topItems[0] ?? null} heroes={heroesOf(current)} rotatesHero sheen={{ idleDelay: 0.4 }} />
          </span>
        </button>
      </div>

      <div className="pp-meta">
        <div className="pp-name-row">
          {current.status === 'paused' && <span className="pk-restocking">Restocking</span>}
          <span className={`pp-name ${tierClass(current.tier)}`}>{current.name}</span>
          <span className="pp-price">{price}</span>
        </div>
        {soon ? (
          <SoonTag className="pp-cta" />
        ) : (
          <SecondaryButton compact type="button" className="pp-cta" onClick={() => s.open(current)} aria-label={`View pack, ${current.name}`}>
            View pack
          </SecondaryButton>
        )}
      </div>

      <div className="pp-hand" role="group" aria-label="Packs">
        {shelf.map((p, i) => {
          const off = i - (n - 1) / 2;
          const on = p.id === current.id;
          const later = s.soon(p.categoryId);
          return (
            <button
              key={p.id}
              type="button"
              className="pk-box-btn pp-card"
              data-on={on || undefined}
              data-soon={later || undefined}
              data-rank={tierNumeral(p.tier)}
              style={{ ...lit(p), '--off': off, '--n': n } as CSSProperties}
              aria-pressed={on}
              aria-label={`${p.name}, ${formatMoney(cents(p.priceCents))}${p.status === 'paused' ? ', restocking' : ''}${later ? ', coming soon' : ''}`}
              aria-description={on ? (later ? undefined : 'Opens the pack') : 'Deals this pack'}
              onClick={() => (on ? s.open(p) : deal(i))}
            >
              <span className="pp-card-box">
                <PackBox pack={p} front={heroesOf(p)[0] ?? p.topItems[0] ?? null} />
              </span>
              <span className={`pp-card-name ${tierClass(p.tier)}`}>{tierName(p.tier)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
