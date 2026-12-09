/**
 * The pack page (PackDetailView.swift): the box on its tinted panel (it leans with the phone, or
 * the pointer), what's in it, the odds a tap away, and the buy bar: Rip pack, or Pay $X and rip
 * when the balance is short.
 *
 * Deep links: `?sheet=odds` opens Choose your volatility, `?sheet=fairness` how pulls are
 * verified, `?sheet=pay` the payment. `?resume=open` (where Whop's checkout comes back to)
 * opens the pack once the balance covers it, but only for a "Pay and rip" this tab paid for
 * (see pendingDeposit.ts); otherwise it is dropped and Rip pack takes a tap.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { FairnessState, OddsRow, PackDetail, Volatility } from '../../api/types';
import { useApp } from '../../app/model';
import { PackBox } from '../../art/PackBox';
import { Hairline, PrimaryButton, SecondaryButton, SectionHeader } from '../../design/components';
import { AccountPill, useAccountReady, useRequireAccount } from '../auth/AccountGate';
import { useSurface } from '../../surface/surface';
import { cents, formatMoney, MIN_DEPOSIT, type Cents } from '../../lib/money';
import { useComingSoon, usePacks, useRippable } from '../../lib/categories';
import { effectiveLevel, useVolatility } from '../../lib/volatility';
import { usePackLook } from '../../lib/look';
import { VolatilityPanel, VolatilitySheet } from './VolatilityBoard';
import { rarityColor } from '../../lib/rarity';
import { FairnessInfoSheet } from '../fairness/FairnessInfoSheet';
import { RipStage } from '../rip/RipStage';
import { DepositSheet, type PayBreakdown } from '../wallet/DepositSheet';
import { clearResumeToken, resumeAllowed } from '../wallet/pendingDeposit';
import { BackChevron, BottleThumb, ErrorState, loadMessage } from './shared';
import { ChevronRight, ClockIcon } from '../../design/icons';
import { alpha, packColors, tierClass, tierNumeral } from './theme';
import { useTilt } from './useTilt';
import './packs.css';
import '../../surface/phone/phone-pack.css';
import '../../surface/desk/desk-pack.css';

type SheetName = 'odds' | 'fairness' | 'pay';

export default function PackDetailView() {
  const { slug = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const app = useApp();
  const surface = useSurface();
  const qc = useQueryClient();

  // The route names the pack by slug; the API by id. The shelf's list (usually cached) maps one to the other.
  const packs = usePacks();
  const summary = packs.data?.packs.find((p) => p.slug === slug) ?? null;
  const detailQuery = useQuery({
    queryKey: ['pack', summary?.id],
    queryFn: () => api.pack(summary!.id),
    enabled: summary != null,
  });
  const detail = detailQuery.data ?? null;
  const [chosen, setChosen] = useVolatility();
  const level: Volatility = detail ? effectiveLevel(detail, chosen) : 'classic';
  const missing = packs.isSuccess && !summary;
  // Only fragrance packs open so far: the others say "Not available yet".
  const categoryId = detail?.categoryId ?? summary?.categoryId;
  const comingSoon = useComingSoon()(categoryId);
  const rippable = useRippable(categoryId) && !comingSoon;
  // A For Her pack is in the vanity look, like its shelf.
  usePackLook(detail?.palette ?? summary?.palette);
  const error = packs.error ?? detailQuery.error;

  const linked = params.get('sheet') as SheetName | null;
  const [showOdds, setShowOdds] = useState(linked === 'odds');
  const [showFairness, setShowFairness] = useState(linked === 'fairness');
  const [paying, setPaying] = useState(linked === 'pay');
  const [depositing, setDepositing] = useState(false);
  const [ripping, setRipping] = useState(false);
  // The bar's title stays hidden while the big pack-name heading is on screen.
  const [headOnScreen, setHeadOnScreen] = useState(true);
  // Only a "Pay and rip" this tab started, and /wallet/return saw credited, opens the box by itself.
  const [resume, setResume] = useState(() => params.get('resume') === 'open' && resumeAllowed(`/packs/${slug}`));

  /** Drop a one-shot query parameter once it has done its job. */
  const clearParam = useCallback(
    (...keys: string[]) => {
      if (!keys.some((k) => params.has(k))) return;
      setParams(
        (p) => {
          keys.forEach((k) => p.delete(k));
          return p;
        },
        { replace: true },
      );
    },
    [params, setParams],
  );

  const price = detail ? cents(detail.priceCents) : 0n;
  const affordable = app.balance >= price;
  const ready = useAccountReady();
  const requireAccount = useRequireAccount();
  // Rip tapped before there was an account: once the gate is done (balance loaded), carry on to
  // the step the tap meant. Pay-and-rip opens its sheet; with enough balance, Rip pack is a tap
  // away (nothing is bought without one).
  const [afterGate, setAfterGate] = useState(false);
  useEffect(() => {
    if (!afterGate || !ready || !detail) return;
    setAfterGate(false);
    if (detail.status !== 'paused' && rippable && app.balance < price) setPaying(true);
  }, [afterGate, ready, detail, rippable, app.balance, price]);
  const rip = (next: () => void) => (ready ? next() : requireAccount(() => setAfterGate(true), 'rip'));

  // Back from Whop's checkout: open the box as soon as the money is in (WalletReturn / the deposit watch credit it).
  useEffect(() => {
    // A bare ?resume=open (a shared link, or a payment that wasn't credited here): drop it; Rip pack is a tap.
    if (!resume) {
      if (params.has('resume')) clearParam('resume', 'volatility');
      return;
    }
    // One use: captured in state, so the token goes now.
    clearResumeToken();
    if (!detail || detail.status === 'paused' || !rippable) return;
    if (app.balance >= price) {
      setResume(false);
      clearParam('resume');
      setRipping(true);
    }
  }, [resume, detail, rippable, app.balance, price, params, clearParam]);

  const openRip = () => {
    setResume(false);
    setRipping(true);
  };

  const closeOdds = () => {
    setShowOdds(false);
    clearParam('sheet');
  };

  /** What's missing for this box, at least the $10 minimum payment. */
  const payAmount: Cents = (() => {
    const short = price - app.balance;
    return short > MIN_DEPOSIT ? short : MIN_DEPOSIT;
  })();
  /** How "Pay $X and rip" splits: the pack, what the balance puts in, the card; and what's left over. */
  const payBreakdown: PayBreakdown | undefined = detail
    ? (() => {
        const fromBalance = price > payAmount ? price - payAmount : 0n;
        const left = app.balance + payAmount - price;
        return {
          rows: [
            { label: `${detail.name} pack`, value: formatMoney(price) },
            ...(fromBalance > 0n ? [{ label: 'From balance', value: `−${formatMoney(fromBalance)}` }] : []),
            { label: 'Card', value: formatMoney(payAmount) },
          ],
          // Only when the $10 card minimum is more than the shortfall.
          footnote: left > 0n ? `Card minimum is ${formatMoney(MIN_DEPOSIT)}. ${formatMoney(left)} stays in your balance.` : undefined,
        };
      })()
    : undefined;

  const paidRef = useRef(false);
  const onPaid = (balance: Cents) => {
    // DepositSheet(onPaid:) then dismiss: when it's gone, open the box.
    app.setBalance(balance);
    paidRef.current = true;
    setPaying(false);
    clearParam('sheet');
  };
  /** The pay sheet has animated away: open the box if it was paid for. */
  const payExited = () => {
    if (!paidRef.current) return;
    paidRef.current = false;
    openRip();
  };
  const closePay = () => {
    setPaying(false);
    clearParam('sheet');
  };

  const back = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate('/packs');
  };

  // The app's copy first: opening the fairness sheet reloads it, while `detail` is cached for 15s.
  const fairness: FairnessState | null = app.fairness ?? detail?.fairness ?? null;

  return (
    <main className="pk-detail-page">
      <header className="pk-navbar">
        <button type="button" className="pk-glass pk-back pressable" onClick={back} aria-label="Back to packs">
          <BackChevron />
        </button>
        <h1 className={`pk-navbar-title ${tierClass(detail?.tier ?? summary?.tier ?? '')}${detail && headOnScreen ? ' away' : ''}`}>{detail?.name ?? summary?.name ?? ''}</h1>
        {/* On desk the balance lives in the top bar (surface/desk/DeskAccount). */}
        {surface === 'phone' ? (
          <div className="pk-toolbar">
            <AccountPill onAddFunds={() => setDepositing(true)} />
          </div>
        ) : null}
      </header>

      {detail ? (
        <PackContent
          detail={detail}
          level={level}
          onLevel={setChosen}
          paused={ripping}
          soon={comingSoon}
          onVolatility={() => setShowOdds(true)}
          onFairness={() => setShowFairness(true)}
          onHeadOnScreen={setHeadOnScreen}
          buyBar={
            <BuyBar
              detail={detail}
              rippable={rippable}
              comingSoon={comingSoon}
              affordable={affordable}
              signedIn={app.phase !== 'signedOut'}
              payAmount={payAmount}
              onOpen={() => rip(openRip)}
              onPay={() => rip(() => setPaying(true))}
            />
          }
        />
      ) : missing ? (
        <ErrorState message="This pack isn’t on the shelf any more." retry={() => navigate('/packs')} />
      ) : error ? (
        <ErrorState message={loadMessage(error)} retry={() => void (summary ? detailQuery.refetch() : packs.refetch())} />
      ) : (
        <div className="pk-loading pk-detail-loading" aria-busy="true">
          <span className="spinner tertiary" role="status" aria-label="Loading" />
        </div>
      )}

      {detail && <VolatilitySheet open={showOdds} onClose={closeOdds} detail={detail} current={level} onApply={setChosen} />}
      <FairnessInfoSheet
        open={showFairness}
        onClose={() => {
          setShowFairness(false);
          if (params.get('sheet') === 'fairness') clearParam('sheet');
        }}
        fairness={fairness}
      />

      <DepositSheet open={depositing} onClose={() => setDepositing(false)} />
      {detail && (
        <DepositSheet
          // Only with an account (a ?sheet=pay link from a signed-out visitor waits for the gate).
          open={paying && ready && rippable}
          onClose={closePay}
          fixedAmount={payAmount}
          breakdown={payBreakdown}
          onPaid={onPaid}
          onExited={payExited}
          resumeTo={`/packs/${detail.slug}?resume=open`}
          title={detail.name}
        />
      )}

      {ripping && detail && (
        <RipStage
          pack={detail}
          volatility={level}
          onClose={() => {
            setRipping(false);
            void detailQuery.refetch();
            void qc.invalidateQueries({ queryKey: ['packs'] });
          }}
          onNeedFunds={(e) => {
            // The client balance was stale (that's why the buy was refused): size the payment from the server's.
            const available = e.details.availableCents;
            if (typeof available === 'string' && /^\d+$/.test(available)) app.setBalance(cents(available));
            else void app.refresh();
            setRipping(false);
            window.setTimeout(() => setPaying(true), 450);
          }}
        />
      )}
    </main>
  );
}

function PackContent({
  detail,
  level,
  onLevel,
  onVolatility,
  onFairness,
  buyBar,
  paused,
  soon,
  onHeadOnScreen,
}: {
  detail: PackDetail;
  level: Volatility;
  onLevel: (v: Volatility) => void;
  onVolatility: () => void;
  onFairness: () => void;
  buyBar: ReactNode;
  /** The rip covers the page: the box stops following the tilt. */
  paused: boolean;
  /** Coming soon: the box is drained, as on the shelf. */
  soon: boolean;
  /** Whether the big pack-name heading is on screen (under the top bar counts as off). */
  onHeadOnScreen: (on: boolean) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const headRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const el = headRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    // The top bar's 44px plus the status bar: a heading behind it has scrolled away.
    const top = 44 + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-top')) || 0);
    const io = new IntersectionObserver(([e]) => onHeadOnScreen(e!.isIntersecting), { rootMargin: `-${top}px 0px 0px 0px` });
    io.observe(el);
    return () => io.disconnect();
  }, [onHeadOnScreen]);
  const groups = groupOdds(detail.odds);
  const rows = showAll ? groups : groups.slice(0, 6);
  return (
    <div className="pk-detail">
      <div className="pk-col pk-col-lead">
        <PackHero detail={detail} paused={paused} soon={soon} />
        <div className="pk-detail-head">
          <h2 ref={headRef} className={`t-pack-name ${tierClass(detail.tier)}`}>{detail.name}</h2>
          {detail.description && <p>{detail.description}</p>}
        </div>
        {buyBar}
      </div>

      <div className="pk-col pk-col-pool">
        <VolatilityPanel detail={detail} level={level} onChange={onLevel} onOpen={onVolatility} />

        {/* Every bottle in the pack */}
        <section className="pk-pool" aria-label="Every item">
          <SectionHeader title="Every item" trailing={`${detail.poolSize} in pool`} />
          <ul className="card pk-pool-list">
            {rows.map(({ row, count }, i) => (
              <li key={row.item.id}>
                <OddsRowView row={row} count={count} />
                {i < rows.length - 1 && (
                  <div className="pk-pool-rule">
                    <Hairline />
                  </div>
                )}
              </li>
            ))}
          </ul>
          {groups.length > 6 && (
            <SecondaryButton compact className="pk-show-all" onClick={() => setShowAll((s) => !s)}>
              {showAll ? 'Show less' : 'Show all'}
            </SecondaryButton>
          )}
        </section>

        {/* How the odds on the board are locked and checked. */}
        <button type="button" className="pk-odds-link" onClick={onFairness} aria-description="How pulls are verified">
          <span>Provable Odds</span>
          <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

/** The pack, large, on its panel, leaning with the tilt (CSS variables: nothing re-renders). */
/**
 * The pack's art. Phone: the card dealt on the shelf, turned up (its rank in the corners, its
 * edge lit in the tier's colour). Desk: the box on a lit stage, its name hollow and huge behind it.
 */
function PackHero({ detail, paused, soon }: { detail: PackDetail; paused: boolean; soon: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useTilt(ref, paused);
  const c = packColors(detail.tier, detail.palette);
  const rank = tierNumeral(detail.tier);
  return (
    <div
      ref={ref}
      className="pk-hero"
      data-soon={soon || undefined}
      style={
        {
          '--lit': c.light,
          '--panel-top': c.panelTop,
          '--panel-bottom': c.panelBottom,
          '--spot-1': alpha(c.light, 0.3),
          '--spot-2': alpha(c.base, 0.1),
          '--spot-0': alpha(c.base, 0),
          '--waves': alpha(c.foil, 0.05),
        } as CSSProperties
      }
    >
      <GuillocheWaves />
      <span className="pk-hero-word" aria-hidden="true" style={{ '--chars': Math.max(3, detail.name.length) } as CSSProperties}>
        {detail.name}
      </span>
      <span className="pk-hero-pip tl" aria-hidden="true">
        {rank}
      </span>
      <span className="pk-hero-pip br" aria-hidden="true">
        {rank}
      </span>
      <div className="pk-hero-box">
        <PackBox pack={detail} front={detail.topItems[0] ?? null} tilt="css" style={{ width: '100%' }} />
      </div>
    </div>
  );
}

/** GuillocheWaves(lines: 22, waves: 2): fine engraved wave bands across the panel. */
function GuillocheWaves({ lines = 22, waves = 2 }: { lines?: number; waves?: number }) {
  const d = useMemo(() => {
    // Drawn in a 1000×1000 box and stretched to the panel, as the Shape is drawn in its rect.
    const W = 1000;
    const H = 1000;
    const steps = 160;
    let out = '';
    for (let l = 0; l < lines; l++) {
      const y0 = (H * (l + 0.5)) / lines;
      const amp = (H / lines) * 1.6;
      const phase = l * 0.55;
      for (let i = 0; i <= steps; i++) {
        const x = (W * i) / steps;
        const t = (i / steps) * Math.PI * 2 * waves;
        const y = y0 + amp * Math.sin(t + phase) * Math.sin(t * 0.5 + phase * 0.3);
        out += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
      }
    }
    return out;
  }, [lines, waves]);
  return (
    <svg className="pk-waves" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d={d} fill="none" stroke="var(--waves)" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/**
 * A pool holds several of the same bottle (same item, condition and value): one row each, with
 * the count, instead of the same row four times. Order is kept (most valuable first).
 */
function groupOdds(odds: OddsRow[]): { row: OddsRow; count: number }[] {
  const out: { row: OddsRow; count: number }[] = [];
  const at = new Map<string, number>();
  for (const row of odds) {
    const key = [row.item.title, row.item.subtitle, row.item.fmvCents, row.item.badges.join(',')].join('|');
    const i = at.get(key);
    if (i === undefined) {
      at.set(key, out.length);
      out.push({ row, count: 1 });
    } else {
      out[i]!.count += 1;
    }
  }
  return out;
}

/** OddsRowView: the bottle, its house and name, the details (and how many), and its value. */
function OddsRowView({ row, count }: { row: OddsRow; count: number }) {
  const d = row.item.display;
  const title = d.brand ? `${d.brand} ${d.name}` : d.name || row.item.title;
  const sub = [d.detail ?? row.item.subtitle, d.highlight, count > 1 ? `${count} in pool` : null].filter(Boolean).join(' · ');
  return (
    <div className="pk-row">
      <BottleThumb item={row.item} />
      <div className="pk-row-main">
        <div className="pk-row-text">
          <span className="pk-row-title">{title}</span>
          <span className="pk-row-sub">
            <span className="pk-dot" style={{ background: rarityColor(row.rarity) }} aria-hidden="true" />
            {sub}
          </span>
        </div>
        <span className="pk-row-value">{formatMoney(cents(row.item.fmvCents))}</span>
      </div>
    </div>
  );
}

/** The bar under the page: price and balance, and the one action. */
function BuyBar({
  detail,
  rippable,
  comingSoon,
  affordable,
  signedIn,
  payAmount,
  onOpen,
  onPay,
}: {
  detail: PackDetail;
  /** False: this category's packs can't be opened yet. */
  rippable: boolean;
  /** Not launched: "Coming soon" in place of the rip button. */
  comingSoon: boolean;
  affordable: boolean;
  /** Signed out: no balance to compare, just Rip pack (which asks for an account). */
  signedIn: boolean;
  payAmount: Cents;
  onOpen: () => void;
  onPay: () => void;
}) {
  return (
    <div className="pk-buybar">
      <div className="pk-buybar-rule">
        <Hairline />
      </div>
      <div className="pk-buybar-row">
        <div className="pk-buybar-price">
          <span className="pk-buybar-amount">{formatMoney(cents(detail.priceCents))}</span>
          {signedIn && rippable && !affordable && <span className="pk-buybar-balance short">Balance too low</span>}
        </div>
        {!rippable ? (
          // Not a dimmed Rip button: a calm status, so the page reads "coming", not "broken".
          <div className="pk-soon" role="status">
            <ClockIcon size={18} aria-hidden="true" />
            {comingSoon ? 'Coming soon' : 'Not available yet'}
          </div>
        ) : detail.status === 'paused' ? (
          <PrimaryButton disabled>Restocking</PrimaryButton>
        ) : affordable || !signedIn ? (
          <PrimaryButton onClick={onOpen}>Rip pack</PrimaryButton>
        ) : (
          <PrimaryButton onClick={onPay}>Pay {formatMoney(payAmount)} and rip</PrimaryButton>
        )}
      </div>
    </div>
  );
}
