/**
 * The pack page (PackDetailView.swift): the box on its tinted panel (it leans with the phone, or
 * the pointer), what's in it, the odds a tap away, and the buy bar: Rip pack, or Pay $X and rip
 * when the balance is short.
 *
 * Deep links: `?sheet=fairness` how pulls are
 * verified, `?sheet=pay` the payment. `?resume=open` (where Whop's checkout comes back to)
 * opens the pack once the balance covers it, but only for a "Pay and rip" this tab paid for
 * (see pendingDeposit.ts); otherwise it is dropped and Rip pack takes a tap.
 */
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { frontOf } from '../../art/items3d';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { FairnessState, PackDetail, PackSummary } from '../../api/types';
import { EarlyPage } from '../../app/EarlyPage';
import { useApp } from '../../app/model';
import { purchaseAttempt, readAttempt, settleAttempt } from '../../lib/attempts';
import { lazyRetry } from '../../app/recovery';
import { PackBox, tiltBandTransform } from '../../art/PackBox';
import { PrimaryButton, SecondaryButton, usePresence } from '../../design/components';
import { IN_APP } from '../auth/inApp';
import { AccountPill, useAccountReady, useGateReturn, useRequireAccount } from '../auth/AccountGate';
import { cents, formatMoney, MIN_DEPOSIT, type Cents } from '../../lib/money';
import { useCategories, useCategoryNoun, usePacks, useRippable } from '../../lib/categories';
import { usePackLook } from '../../lib/look';
import { packKind } from './choices';
import { InsideLoading, InsidePack, PackSteps } from './FirstLook';
import type { PayBreakdown } from '../wallet/DepositSheet';
import { clearResumeToken, resumeAllowed } from '../wallet/pendingDeposit';
import { BackChevron, ErrorState, loadMessage, NoPacks, NotFound, rememberPackFocus } from './shared';
import { ClockIcon } from '../../design/icons';
import { alpha, packColors, tierClass } from './theme';
import { useTilt } from './useTilt';
import { navTransition } from '../../lib/navTransition';
import { afterLayers } from '../../design/backDismiss';
import { itemLabel } from '../../lib/itemLabel';
import { usePageTitle } from '../../lib/title';
import './packs.css';

type SheetName = 'fairness' | 'pay';

// Not needed to draw the page: on a slow phone they were a third of the script it waited for.
const DepositSheet = lazyRetry(() => import('../wallet/DepositSheet').then((m) => ({ default: m.DepositSheet })));
const FairnessInfoSheet = lazyRetry(() => import('../fairness/FairnessInfoSheet').then((m) => ({ default: m.FairnessInfoSheet })));
const OpenInBrowser = lazyRetry(() => import('../auth/OpenInBrowser').then((m) => ({ default: m.OpenInBrowser })));
const PackBelowFold = lazyRetry(() => import('./PackBelowFold').then((m) => ({ default: m.PackBelowFold })));
const RipStage = lazyRetry(() => import('../rip/RipStage').then((m) => ({ default: m.RipStage })));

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
  const categories = useCategories().data;
  usePageTitle(summary ? `${summary.name} · ${packKind(summary, categories)}` : null);
  // Back to the shelf lands on this pack, however the page was reached.
  const summaryId = summary?.id;
  useEffect(() => {
    if (summaryId) rememberPackFocus(summaryId);
  }, [summaryId]);
  const missing = packs.isSuccess && !summary;
  // A category that isn't open yet (rippable: false) says "Not available yet".
  const rippable = useRippable(detail?.categoryId ?? summary?.categoryId);
  // A For Her pack is in the vanity look, like its shelf.
  usePackLook(detail?.palette ?? summary?.palette);
  const error = packs.error ?? detailQuery.error;

  const linked = params.get('sheet') as SheetName | null;
  const [showFairness, setShowFairness] = useState(linked === 'fairness');
  const [paying, setPaying] = useState(linked === 'pay');
  const [depositing, setDepositing] = useState(false);
  const [ripping, setRipping] = useState(false);
  // The opening's code comes right after the first screen is tappable, well before a human tap.
  const loaded = detail != null;
  useEffect(() => {
    if (!loaded) return;
    const t = window.setTimeout(() => void RipStage.preload(), 150);
    return () => clearTimeout(t);
  }, [loaded]);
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
  const affordable = app.balance >= (detail ? price : cents(summary?.priceCents ?? '0'));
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
  const rip = (next: () => void) => (ready ? next() : requireAccount(() => setAfterGate(true), 'rip', detail ?? undefined));
  // The same, when signing in took this page away and brought it back.
  useGateReturn('rip', detail ? () => requireAccount(() => setAfterGate(true), 'rip', detail) : undefined);
  useGateReturn('verify', () => requireAccount(() => void navigate('/profile/fairness'), 'verify'));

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

  const back = () =>
    afterLayers(() => {
      const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
      navTransition('pop', () => (idx > 0 ? navigate(-1) : navigate('/packs')));
    });

  // The app's copy first: opening the fairness sheet reloads it, while `detail` is cached for 15s.
  const fairness: FairnessState | null = app.fairness ?? detail?.fairness ?? null;
  const payOpen = paying && ready && rippable;
  const [fairnessMounted, setFairnessMounted] = useState(showFairness);
  if (showFairness && !fairnessMounted) setFairnessMounted(true);
  const [depositMounted, setDepositMounted] = useState(depositing || payOpen);
  if ((depositing || payOpen) && !depositMounted) setDepositMounted(true);

  return (
    <main className="pk-detail-page">
      <header className="pk-navbar">
        <button type="button" className="pk-glass pk-back pressable" onClick={back} aria-label="Back to packs">
          <BackChevron />
        </button>
        {(detail ?? summary) ? (
          <h1 className={`pk-navbar-title ${tierClass(detail?.tier ?? summary?.tier ?? '')}${headOnScreen ? ' away' : ''}`}>{detail?.name ?? summary?.name}</h1>
        ) : (
          // Nothing to name yet (or no such pack, which says so itself): no empty heading.
          <span className="pk-navbar-title" />
        )}
        <div className="pk-toolbar">
          <AccountPill onAddFunds={() => setDepositing(true)} />
        </div>
      </header>

      {(detail ?? summary) && !error ? (
        <PackContent
          // The shelf's copy has the box, its name and price: the top of the page is up while the
          // pool and odds are still on their way.
          pack={(detail ?? summary)!}
          detail={detail}
          paused={ripping}
          newcomer={app.phase === 'signedOut'}
          onFairness={() => setShowFairness(true)}
          onHeadOnScreen={setHeadOnScreen}
          buyBar={
            <>
            {app.phase === 'signedIn' && !ripping && <WaitingPull />}
            <BuyBar
              pack={(detail ?? summary)!}
              // A purchase says which odds and price were on screen: not before they are.
              loaded={detail != null}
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
        // Nothing on sale where they are (a state we don't serve): say that, not "not found".
        packs.data?.packs.length === 0 ? <NoPacks retry={() => void packs.refetch()} /> : <NotFound title="Pack not found" />
      ) : error ? (
        <ErrorState message={loadMessage(error)} retry={() => void (summary ? detailQuery.refetch() : packs.refetch())} />
      ) : (
        <EarlyPage kind="pack" />
      )}

      {fairnessMounted && (
        <Suspense fallback={null}>
          <FairnessInfoSheet
            open={showFairness}
            onClose={() => {
              setShowFairness(false);
              if (params.get('sheet') === 'fairness') clearParam('sheet');
            }}
            fairness={fairness}
          />
        </Suspense>
      )}

      {depositMounted && (
        <Suspense fallback={null}>
          {/* After a hosted checkout, back to this pack rather than the wallet. */}
          <DepositSheet open={depositing} onClose={() => setDepositing(false)} forPack={detail ?? undefined} resumeTo={detail ? `/packs/${detail.slug}` : undefined} />
          {detail && (
            <DepositSheet
              // Only with an account (a ?sheet=pay link from a signed-out visitor waits for the gate).
              open={payOpen}
              onClose={closePay}
              fixedAmount={payAmount}
              breakdown={payBreakdown}
              onPaid={onPaid}
              onExited={payExited}
              resumeTo={`/packs/${detail.slug}?resume=open`}
              title={detail.name}
            />
          )}
        </Suspense>
      )}

      {ripStage.present && detail && (
        <Suspense fallback={<div className="pk-stage-wait" role="status" aria-label="Loading" />}>
        <RipStage
          key={ripKey.current}
          pack={detail}
          leaving={ripStage.leaving}
          onAnimationEnd={ripStage.onAnimationEnd}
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
        </Suspense>
      )}
    </main>
  );
}

function PackContent({
  pack,
  detail,
  onFairness,
  buyBar,
  paused,
  newcomer,
  onHeadOnScreen,
}: {
  pack: PackSummary | PackDetail;
  /** null while its pool and odds are on their way. */
  detail: PackDetail | null;
  onFairness: () => void;
  buyBar: ReactNode;
  /** The rip covers the page: the box stops following the tilt. */
  paused: boolean;
  /** Signed out: most likely here from a link, and has never opened one. */
  newcomer: boolean;
  /** Whether the big pack-name heading is on screen (under the top bar counts as off). */
  onHeadOnScreen: (on: boolean) => void;
}) {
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
  const [belowFold, setBelowFold] = useState(false);
  useEffect(() => {
    if (!detail || belowFold) return;
    const show = () => setBelowFold(true);
    const t = window.setTimeout(show, 120);
    window.addEventListener('scroll', show, { passive: true, once: true });
    return () => {
      clearTimeout(t);
      window.removeEventListener('scroll', show);
    };
  }, [detail, belowFold]);
  const kind = packKind(pack, useCategories().data);
  return (
    <div className="pk-detail">
      <div className="pk-col pk-col-lead">
        <PackHero detail={pack} paused={paused} />
        <div className="pk-detail-head">
          <p className="eyebrow pk-kind">{kind}</p>
          <h2 ref={headRef} className={`t-pack-name ${tierClass(pack.tier)}`}>{pack.name}</h2>
          {IN_APP && (
            <Suspense fallback={null}>
              <OpenInBrowser />
            </Suspense>
          )}
        </div>
        {buyBar}
      </div>

      <div className="pk-col pk-col-pool">
        {detail ? <InsidePack detail={detail} /> : <InsideLoading />}
        {newcomer && <PackSteps detail={pack} />}
        {belowFold && (
          <Suspense fallback={null}>
            <PackBelowFold detail={detail} newcomer={newcomer} onFairness={onFairness} />
          </Suspense>
        )}
      </div>
    </div>
  );
}

/** The pack, large, on its panel, leaning with the tilt (CSS variables: nothing re-renders). */
function PackHero({ detail, paused }: { detail: PackSummary; paused: boolean }) {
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
        <PackBox pack={detail} front={frontOf(detail.topItems)} tilt="css" style={{ width: '100%' }} />
      </div>
    </div>
  );
}

const wavePaths = new Map<string, string>();
function wavePath(lines: number, waves: number): string {
  const key = `${lines}:${waves}`;
  let out = wavePaths.get(key);
  if (out !== undefined) return out;
  // Drawn in a 1000×1000 box and stretched to the panel, as the Shape is drawn in its rect.
  const W = 1000;
  const H = 1000;
  const steps = 48;
  out = '';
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
  wavePaths.set(key, out);
  return out;
}

/** GuillocheWaves(lines: 22, waves: 2): fine engraved wave bands across the panel. */
function GuillocheWaves({ lines = 22, waves = 2 }: { lines?: number; waves?: number }) {
  const d = useMemo(() => wavePath(lines, waves), [lines, waves]);
  return (
    <svg className="pk-waves" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d={d} fill="none" stroke="var(--waves)" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** How recent an undecided bottle must be for the pack page to point to it. */
const WAITING_WINDOW_MS = 60 * 60 * 1000;

/**
 * The player's newest bottle, opened in the last hour and not yet kept, sold or shipped: a rip
 * left by Back or a refresh mid-opening. It was charged and sat silently in Collection; the
 * pack page now says where it is (12 Dec 2026 user test, chaos-03).
 */
function WaitingPull() {
  const navigate = useNavigate();
  // Asked again when what they own changes: a rip left while it was still buying lands after this is up.
  const { holdingsVersion, user } = useApp();
  const latest = useQuery({ queryKey: ['pulls', 'latest', holdingsVersion], queryFn: () => api.pulls(1), staleTime: 0, placeholderData: (was) => was });
  const pull = latest.data?.pulls[0];
  // They can see it now: Rip pack is a new pack again, not that one's answer (useRipModel.ts).
  useEffect(() => {
    if (pull?.status !== 'revealed') return;
    const what = purchaseAttempt(pull.packId);
    const tried = readAttempt(what, user?.id);
    // That very try, not an older pull still undecided (a minute's grace for the phone's clock).
    if (tried && new Date(pull.createdAt).getTime() > tried.since - 60_000) settleAttempt(what);
  }, [pull, user?.id]);
  const noun = useCategoryNoun(pull?.item.categoryId);
  if (!pull || pull.status !== 'revealed' || Date.now() - new Date(pull.createdAt).getTime() > WAITING_WINDOW_MS) return null;
  return (
    <div className="pk-waiting" role="status">
      <span className="pk-waiting-text">
        <span className="pk-waiting-title t-subheadline">Your {noun.one} is waiting</span>
        <span className="pk-waiting-name t-footnote">{itemLabel(pull.item)}</span>
      </span>
      <SecondaryButton compact onClick={() => navigate(`/collection?pull=${encodeURIComponent(pull.id)}`)}>
        Open
      </SecondaryButton>
    </div>
  );
}

/** Price readout: large whole dollars with subdued cents, keeping exact "$X.XX" text. */
function PriceDisplay({ value }: { value: Cents }) {
  const formatted = formatMoney(value);
  const dot = formatted.lastIndexOf('.');
  if (dot < 0) return <span className="pk-buybar-amount">{formatted}</span>;
  return (
    <span className="pk-buybar-amount">
      {formatted.slice(0, dot)}
      <span className="pk-buybar-cents">{formatted.slice(dot)}</span>
    </span>
  );
}

/** The dock under the page (or under the title on wide screens): tier-lit price + Rip pack action. */
function BuyBar({
  pack: detail,
  loaded,
  rippable,
  affordable,
  signedIn,
  onOpen,
  onPay,
}: {
  pack: PackSummary;
  /** The pack's own page is in, with the price and odds a purchase carries. */
  loaded: boolean;
  /** False: this category's packs can't be opened yet. */
  rippable: boolean;
  affordable: boolean;
  /** Signed out: no balance to compare, just Rip pack (which asks for an account). */
  signedIn: boolean;
  onOpen: () => void;
  onPay: () => void;
}) {
  const c = packColors(detail.tier, detail.palette);
  return (
    <div className="pk-buybar">
      <div
        className="pk-buybar-row"
        style={
          {
            '--buy-spot': alpha(c.light, 0.14),
            '--buy-ring': alpha(c.foil, 0.28),
          } as CSSProperties
        }
      >
        <div className="pk-buybar-price">
          <PriceDisplay value={cents(detail.priceCents)} />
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
          // Signed out, it only opens the way in: that needs nothing more.
          <PrimaryButton disabled={!loaded && signedIn} onClick={onOpen}>Rip pack</PrimaryButton>
        ) : (
          <PrimaryButton disabled={!loaded} onClick={onPay}>Add funds and rip</PrimaryButton>
        )}
      </div>
    </div>
  );
}
