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
import { startTransition, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { FairnessState, OddsRow, PackDetail, Volatility } from '../../api/types';
import { useApp } from '../../app/model';
import { PackBox, tiltBandTransform } from '../../art/PackBox';
import { Hairline, PrimaryButton, SecondaryButton, SectionHeader, usePresence } from '../../design/components';
import { AccountPill, useAccountReady, useRequireAccount } from '../auth/AccountGate';
import { cents, formatMoney, MIN_DEPOSIT, type Cents } from '../../lib/money';
import { usePacks, useRippable } from '../../lib/categories';
import { effectiveLevel, useVolatility } from '../../lib/volatility';
import { usePackLook } from '../../lib/look';
import { VolatilityPanel, VolatilitySheet } from './VolatilityBoard';
import { rarityColor } from '../../lib/rarity';
import { FairnessInfoSheet } from '../fairness/FairnessInfoSheet';
import { RipStage } from '../rip/RipStage';
import { DepositSheet, type PayBreakdown } from '../wallet/DepositSheet';
import { clearResumeToken, resumeAllowed } from '../wallet/pendingDeposit';
import { BackChevron, BottleThumb, ErrorState, loadMessage, NotFound, rememberPackFocus } from './shared';
import { ChevronRight, ClockIcon } from '../../design/icons';
import { alpha, packColors, tierClass } from './theme';
import { useTilt } from './useTilt';
import { navTransition } from '../../lib/navTransition';
import { itemLabel, keepUnits } from '../../lib/itemLabel';
import { loadImage } from '../../art/images';
import { usePageTitle } from '../../lib/title';
import './packs.css';

type SheetName = 'odds' | 'fairness' | 'pay';

export default function PackDetailView() {
  const { slug = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const app = useApp();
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
  usePageTitle(summary ? `${summary.name} · ${summary.shelfLabel}` : null);
  // Back to the shelf lands on this pack, however the page was reached.
  const summaryId = summary?.id;
  useEffect(() => {
    if (summaryId) rememberPackFocus(summaryId);
  }, [summaryId]);
  const [chosen, setChosen] = useVolatility();
  const level: Volatility = detail ? effectiveLevel(detail, chosen) : 'classic';
  const missing = packs.isSuccess && !summary;
  // Only fragrance packs open so far: the others say "Not available yet".
  const rippable = useRippable(detail?.categoryId ?? summary?.categoryId);
  // A For Her pack is in the vanity look, like its shelf.
  usePackLook(detail?.palette ?? summary?.palette);
  const error = packs.error ?? detailQuery.error;

  const linked = params.get('sheet') as SheetName | null;
  const [showOdds, setShowOdds] = useState(linked === 'odds');
  const [showFairness, setShowFairness] = useState(linked === 'fairness');
  const [paying, setPaying] = useState(linked === 'pay');
  const [depositing, setDepositing] = useState(false);
  const [ripping, setRipping] = useState(false);
  /** The stage stays for its fade out after it's closed. */
  const ripStage = usePresence(ripping);
  // Reopened while the last one is still fading: a fresh stage, not the old pull.
  const ripKey = useRef(0);
  const wasRipping = useRef(false);
  if (ripping && !wasRipping.current) ripKey.current++;
  wasRipping.current = ripping;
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
    navTransition('pop', () => (idx > 0 ? navigate(-1) : navigate('/packs')));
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
        <div className="pk-toolbar">
          <AccountPill onAddFunds={() => setDepositing(true)} />
        </div>
      </header>

      {detail ? (
        <PackContent
          detail={detail}
          level={level}
          onLevel={setChosen}
          paused={ripping}
          onVolatility={() => setShowOdds(true)}
          onFairness={() => setShowFairness(true)}
          onHeadOnScreen={setHeadOnScreen}
          buyBar={
            <>
            {app.phase !== 'signedOut' && !ripping && <WaitingPull />}
            <BuyBar
              detail={detail}
              rippable={rippable}
              affordable={affordable}
              signedIn={app.phase !== 'signedOut'}
              onOpen={() => rip(openRip)}
              onPay={() => rip(() => setPaying(true))}
            />
            </>
          }
        />
      ) : missing ? (
        <NotFound title="Pack not found" />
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

      {ripStage.present && detail && (
        <RipStage
          key={ripKey.current}
          pack={detail}
          leaving={ripStage.leaving}
          onAnimationEnd={ripStage.onAnimationEnd}
          volatility={level}
          onClose={() => {
            setRipping(false);
            void detailQuery.refetch();
            void qc.invalidateQueries({ queryKey: ['packs'] });
            // The rip just decided is not "waiting": ask afresh, don't show the old answer.
            qc.removeQueries({ queryKey: ['pulls', 'latest'] });
          }}
          onNeedFunds={(e) => {
            // The client balance was stale (that's why the buy was refused): size the payment from the server's.
            const available = e?.details.availableCents;
            if (typeof available === 'string' && /^\d+$/.test(available)) app.setBalance(cents(available));
            else if (e) void app.refresh();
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
  /** Whether the big pack-name heading is on screen (under the top bar counts as off). */
  onHeadOnScreen: (on: boolean) => void;
}) {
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
  const groups = useMemo(() => groupOdds(detail.odds), [detail.odds]);
  const rows = showAll ? groups : groups.slice(0, POOL_PREVIEW);
  // "Show all" opens on photos, not empty tiles: its first two screens of rows are fetched
  // ahead, once the rows on screen have theirs (12 Dec 2026 user test, speed-14).
  useEffect(() => {
    let live = true;
    const urls = (from: number, to: number) => groups.slice(from, to).flatMap((g) => g.row.item.imageUrl ?? []);
    void Promise.all(urls(0, POOL_PREVIEW).map(loadImage)).then(() => {
      if (live) for (const url of urls(POOL_PREVIEW, POOL_PREVIEW + POOL_AHEAD)) void loadImage(url);
    });
    return () => {
      live = false;
    };
  }, [groups]);
  return (
    <div className="pk-detail">
      <div className="pk-col pk-col-lead">
        <PackHero detail={detail} paused={paused} />
        <div className="pk-detail-head">
          <h2 ref={headRef} className={`t-pack-name ${tierClass(detail.tier)}`}>{detail.name}</h2>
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
          {groups.length > POOL_PREVIEW && (
            <SecondaryButton compact className="pk-show-all" onClick={() => startTransition(() => setShowAll(!showAll))}>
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
function PackHero({ detail, paused }: { detail: PackDetail; paused: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  // Each frame moves only the box and its highlight (their own transforms), never a variable the
  // whole hero (waves, canvas) would restyle for.
  useTilt(ref, paused, (t) => {
    const hero = ref.current;
    const box = hero?.querySelector<HTMLElement>('.pk-hero-box');
    if (box) box.style.transform = `perspective(360px) rotateY(${(t.x * 8).toFixed(3)}deg)`;
    const band = hero?.querySelector<HTMLElement>('[data-tilt-band]');
    const [w, h] = (band?.dataset.tiltBand ?? '').split(' ').map(Number);
    if (band && w && h) band.style.transform = tiltBandTransform(w, h, t);
  });
  const c = packColors(detail.tier, detail.palette);
  return (
    <div
      ref={ref}
      className="pk-hero"
      style={
        {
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
/** How recent an undecided bottle must be for the pack page to point to it. */
const WAITING_WINDOW_MS = 60 * 60 * 1000;

/**
 * The player's newest bottle, opened in the last hour and not yet kept, sold or shipped: a rip
 * left by Back or a refresh mid-opening. It was charged and sat silently in Collection; the
 * pack page now says where it is (12 Dec 2026 user test, chaos-03).
 */
function WaitingPull() {
  const navigate = useNavigate();
  const latest = useQuery({ queryKey: ['pulls', 'latest'], queryFn: () => api.pulls(1), staleTime: 0 });
  const pull = latest.data?.pulls[0];
  if (!pull || pull.status !== 'revealed' || Date.now() - new Date(pull.createdAt).getTime() > WAITING_WINDOW_MS) return null;
  return (
    <div className="pk-waiting" role="status">
      <span className="pk-waiting-text">
        <span className="pk-waiting-title t-subheadline">Your bottle is waiting</span>
        <span className="pk-waiting-name t-footnote">{itemLabel(pull.item)}</span>
      </span>
      <SecondaryButton compact onClick={() => navigate(`/collection?pull=${encodeURIComponent(pull.id)}`)}>
        Open
      </SecondaryButton>
    </div>
  );
}

/** Rows of the pool shown before "Show all", and how many more have their photos fetched ahead. */
const POOL_PREVIEW = 6;
const POOL_AHEAD = 24;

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
  const title = itemLabel(row.item);
  const sub = keepUnits([d.detail ?? row.item.subtitle, d.highlight, count > 1 ? `${count} in pool` : null].filter(Boolean).join(' · '));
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
  affordable,
  signedIn,
  onOpen,
  onPay,
}: {
  detail: PackDetail;
  /** False: this category's packs can't be opened yet. */
  rippable: boolean;
  affordable: boolean;
  /** Signed out: no balance to compare, just Rip pack (which asks for an account). */
  signedIn: boolean;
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
            Not available yet
          </div>
        ) : detail.status === 'paused' ? (
          <PrimaryButton disabled>Restocking</PrimaryButton>
        ) : affordable || !signedIn ? (
          <PrimaryButton onClick={onOpen}>Rip pack</PrimaryButton>
        ) : (
          <PrimaryButton onClick={onPay}>Add funds and rip</PrimaryButton>
        )}
      </div>
    </div>
  );
}
