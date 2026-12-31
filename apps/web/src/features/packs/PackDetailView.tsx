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
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { frontOf } from '../../art/items3d';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { FairnessState, PackDetail, PackSummary } from '../../api/types';
import { EarlyPage } from '../../app/EarlyPage';
import { useApp } from '../../app/model';
import { linkedSheet } from '../../lib/linkedSheet';
import { purchaseAttempt, readAttempt, settleAttempt } from '../../lib/attempts';
import { lazyRetry } from '../../app/recovery';
import { PackBox, tiltBandTransform } from '../../art/PackBox';
import { PrimaryButton, SecondaryButton, usePresence } from '../../design/components';
import { OpenInBrowser } from '../auth/OpenInBrowser';
import { AccountPill, useAccountReady, useGateReturn, useRequireAccount } from '../auth/AccountGate';
import { cents, formatMoney, MIN_DEPOSIT, type Cents } from '../../lib/money';
import { FRAGRANCE_SHIPPING } from '../../lib/rules';
import { useCategories, useCategoryNoun, usePacks, useRippable } from '../../lib/categories';
import { usePackLook } from '../../lib/look';
import { offerOf } from '../../lib/volatility';
import { PackExplorer } from './PackExplorer';
import { BeforeYouPay } from '../trust/BeforeYouPay';
import { packKind } from './choices';
import { InsideLoading, InsidePack, PackSteps } from './FirstLook';
import { OddsPanel } from './VolatilityBoard';
import { FairnessInfoSheet } from '../fairness/FairnessInfoSheet';
import type { PayBreakdown } from '../wallet/DepositSheet';
import { clearResumeToken, resumeAllowed } from '../wallet/pendingDeposit';
import { Alert } from '../wallet/ui';
import { BackChevron, ErrorState, loadMessage, NoPacks, NotFound, rememberPackFocus } from './shared';
import { ChevronRight, ClockIcon } from '../../design/icons';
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
  const [showFairness, setShowFairness] = useState(() => linkedSheet() === 'fairness');
  const [paying, setPaying] = useState(() => linkedSheet() === 'pay');
  const [depositing, setDepositing] = useState(false);
  /**
   * The rip on the stage: the pack as it was shown and who tapped, both taken at the tap. The stage's
   * code can come later, and by then the offer or the account may have changed.
   */
  const [opening, setOpening] = useState<{ pack: PackDetail; userId: string | null; n: number } | null>(null);
  const ripping = opening !== null;
  // The opening's code comes as soon as the page is up, well before a tap.
  const loaded = detail != null;
  useEffect(() => {
    if (loaded) void RipStage.preload();
  }, [loaded]);
  /** The stage stays for its fade out after it's closed. */
  const ripStage = usePresence(ripping);
  const onStage = useRef(opening);
  if (opening) onStage.current = opening;
  // Reopened while the last one is still fading: a fresh stage (its key), not the old pull.
  const rips = useRef(0);
  // The bar's title stays hidden while the big pack-name heading is on screen.
  const [headOnScreen, setHeadOnScreen] = useState(true);
  // Only a "Pay and rip" this tab started, and /wallet/return saw credited, opens the box by itself.
  const [resume, setResume] = useState(() => (params.get('resume') === 'open' ? resumeAllowed(`/packs/${slug}`, app.user?.id) : null));
  const [changed, setChanged] = useState<string | null>(null);

  /** Drop a one-shot query parameter once it has done its job: from the address as it is now (linkedSheet.ts). */
  const clearParam = useCallback(
    (...keys: string[]) => {
      const now = new URLSearchParams(window.location.search);
      if (!keys.some((k) => now.has(k))) return;
      keys.forEach((k) => now.delete(k));
      setParams(now, { replace: true });
    },
    [setParams],
  );

  const price = detail ? cents(detail.priceCents) : 0n;
  const affordable = app.balance >= (detail ? price : cents(summary?.priceCents ?? '0'));
  const ready = useAccountReady();
  const requireAccount = useRequireAccount();
  // The link has been read: left there, it would open again for the next account on this page.
  // Before the sheet adds its history entry (a passive effect), so Back lands on a clean URL.
  useLayoutEffect(() => {
    if (ready && linked === 'pay') clearParam('sheet');
  }, [ready, linked, clearParam]);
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

  const openRip = useCallback((pack: PackDetail, userId: string | null) => {
    setResume(null);
    setOpening({ pack, userId, n: ++rips.current });
  }, []);

  // Back from Whop's checkout: open the box as soon as the money is in (WalletReturn / the deposit watch credit it).
  useEffect(() => {
    // A bare ?resume=open (a shared link, or a payment that wasn't credited here): drop it; Rip pack is a tap.
    if (!resume) {
      if (params.has('resume')) clearParam('resume', 'volatility');
      return;
    }
    // One use: captured in state, so the token goes now.
    clearResumeToken();
    if (!detail || detail.status === 'paused' || !rippable || app.user?.id !== resume.userId) return;
    if (offerOf(detail) !== resume.offer) {
      setResume(null);
      setChanged('It changed while you paid, so it wasn’t opened. Your money is in your balance.');
      return;
    }
    if (app.balance >= price) {
      clearParam('resume');
      openRip(detail, resume.userId);
    }
  }, [resume, detail, rippable, app.balance, app.user?.id, price, params, clearParam, openRip]);

  const payOpen = paying && ready && rippable && detail !== null;
  // What Pay and rip pays for and then opens: as it was when the sheet opened, like a rip's tap.
  const payFor = useRef<{ pack: PackDetail; userId: string } | null>(null);
  const wasPaying = useRef(false);
  if (payOpen && !wasPaying.current) payFor.current = { pack: detail, userId: app.user!.id };
  wasPaying.current = payOpen;
  const payPack = payFor.current?.pack ?? detail;
  const payPrice = payPack ? cents(payPack.priceCents) : 0n;

  /** What's missing for this box, at least the $10 minimum payment. */
  const payAmount: Cents = (() => {
    const short = payPrice - app.balance;
    return short > MIN_DEPOSIT ? short : MIN_DEPOSIT;
  })();
  /** How "Pay $X and rip" splits: the pack, what the balance puts in, the card; and what's left over. */
  const payBreakdown: PayBreakdown | undefined = payPack
    ? (() => {
        const fromBalance = payPrice > payAmount ? payPrice - payAmount : 0n;
        const left = app.balance + payAmount - payPrice;
        return {
          rows: [
            { label: `${payPack.name} pack`, value: formatMoney(payPrice) },
            ...(fromBalance > 0n ? [{ label: 'From balance', value: `−${formatMoney(fromBalance)}` }] : []),
            { label: 'Card', value: formatMoney(payAmount) },
          ],
          footnote: [
            left > 0n ? `Card minimum is ${formatMoney(MIN_DEPOSIT)}. ${formatMoney(left)} stays in your balance.` : '',
            payPack.categoryId === 'fragrances' ? FRAGRANCE_SHIPPING : '',
          ].filter(Boolean).join(' '),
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
    openRip(payFor.current!.pack, payFor.current!.userId);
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
            {app.phase !== 'signedOut' && !ripping && <WaitingPull />}
            <BuyBar
              pack={(detail ?? summary)!}
              // A purchase says which odds and price were on screen: not before they are.
              loaded={detail != null}
              rippable={rippable}
              affordable={affordable}
              signedIn={app.phase !== 'signedOut'}
              onOpen={() => rip(() => openRip(detail!, app.user!.id))}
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

      <FairnessInfoSheet
        open={showFairness}
        onClose={() => {
          setShowFairness(false);
          if (params.get('sheet') === 'fairness') clearParam('sheet');
        }}
        fairness={fairness}
      />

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
          offer={offerOf(payPack!)}
          title={detail.name}
        />
      )}
      </Suspense>

      <Alert title={detail?.name ?? 'Pack changed'} message={changed} onDismiss={() => setChanged(null)} />

      {ripStage.present && onStage.current && (
        <Suspense fallback={<div className="pk-stage-wait" role="status" aria-label="Loading" />}>
        <RipStage
          key={onStage.current.n}
          pack={onStage.current.pack}
          userId={onStage.current.userId}
          leaving={ripStage.leaving}
          onAnimationEnd={ripStage.onAnimationEnd}
          onClose={() => {
            setOpening(null);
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
            setOpening(null);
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
  const kind = packKind(pack, useCategories().data);
  return (
    <div className="pk-detail">
      <div className="pk-col pk-col-lead">
        <PackHero detail={pack} paused={paused} />
        <div className="pk-detail-head">
          <p className="eyebrow pk-kind">{kind}</p>
          <h2 ref={headRef} className={`t-pack-name ${tierClass(pack.tier)}`}>{pack.name}</h2>
          <OpenInBrowser />
        </div>
        {buyBar}
        {/* Under the button: above it, a phone on its side lost Rip pack off the screen. */}
        {pack.categoryId === 'fragrances' && <p className="t-footnote secondary pk-ships">{FRAGRANCE_SHIPPING}</p>}
      </div>

      <div className="pk-col pk-col-pool">
        {detail ? <InsidePack detail={detail} /> : <InsideLoading />}
        {newcomer && <PackSteps detail={pack} />}
        {newcomer && <BeforeYouPay />}
        {detail && (
          <>
            <OddsPanel detail={detail} />

            <PackExplorer key={detail.id} detail={detail} />

            {/* How the odds on the board are locked and checked. */}
            <button type="button" className="pk-odds-link" onClick={onFairness} aria-description="How pulls are verified">
              <span>Provable Odds</span>
              <ChevronRight size={14} />
            </button>
          </>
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
  // Theirs: an answer from around a switch of accounts may be the other one's.
  const mine = user && (latest.data?.userId ?? user.id) === user.id;
  const pull = mine ? latest.data?.pulls[0] : undefined;
  // They can see it now: Rip pack is a new pack again, not that one's answer (useRipModel.ts).
  useEffect(() => {
    if (pull?.status !== 'revealed' || !user) return;
    const what = purchaseAttempt(pull.packId, user.id);
    const tried = readAttempt(what, user.id);
    // That very try, not an older pull still undecided (a minute's grace for the phone's clock).
    if (tried && new Date(pull.createdAt).getTime() > tried.since - 60_000) settleAttempt(what, user.id);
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
