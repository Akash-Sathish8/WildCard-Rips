/**
 * OWNER: rip. Port of apps/ios/Rip/Features/Rip/RipView.swift + RipModel.swift + the vault
 * (Features/Vault): full-screen, always-dark stage. Buys the pack on open (idempotency key reused
 * across retries until a definite refusal), plays the vault opening, then the decision panel
 * (Sell / Keep / Ship), then Done or "Rip another". Selling sends the bottle up to the balance;
 * keeping (or shipping) drops it away.
 *
 * Phones: the vault fills the screen and the panel rises from the bottom. From 768px, or on its side: the stage
 * fills the viewport keeping the vault's aspect, the panel docked on the right. Keyboard: Space
 * holds the door and lets it go, Enter skips; S, K, P sell, keep, ship; Esc closes.
 */
import { useRequireAccountIfAny } from '../auth/AccountGate';
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from 'react';
import type { ApiError } from '../../api/client';
import type { PackSummary, Volatility } from '../../api/types';
import { VOLATILITY_LABEL } from '../../lib/volatility';
import { useApp } from '../../app/model';
import { OverlayLayer, PrimaryButton, lockScroll, trapTab } from '../../design/components';
import { useBackDismiss } from '../../design/backDismiss';
import { cents, formatMoney, type Cents } from '../../lib/money';
import { PullFairnessSheet } from '../fairness/PullFairnessSheet';
import { ShipSheet } from '../shipping/ShipSheet';
import { keyframes, Motion, SPRING_BOUNCY } from '../vault/curves';
import { curveTiming, EXIT, FADE } from '../../design/motion';
import { Haptics } from '../vault/haptics';
import { Sounds } from '../vault/sounds';
import { VaultOpening, type VaultExit, type VaultHandle } from '../vault/VaultOpening';
import { VaultFlags } from '../vault/flags';
import { vaultFinishFor } from '../vault/metrics';
import { isVanity } from '../../lib/look';
import { tierClass } from '../packs/theme';
import { DecisionPanel } from './DecisionPanel';
import { Wallet, XMark } from './icons';
import { useRipModel } from './useRipModel';
import { liveNow } from '../../art/liveNow';
import { packKind } from '../packs/choices';
import { useCategories } from '../../lib/categories';
import { SLOW_AFTER_MS } from '../../design/SlowNote';
import './rip.css';

export interface RipStageProps {
  /** As it was at the tap, however long this screen's code took to come: what is bought. */
  pack: PackSummary;
  /** Who tapped. */
  userId: string | null;
  /** On its way out (closed): it fades, then `onAnimationEnd` lets the page unmount it. */
  leaving?: boolean;
  onAnimationEnd?: (e: { target: EventTarget; currentTarget: EventTarget }) => void;
  /** The odds the player picked on the pack page (default Classic). */
  volatility?: Volatility;
  /** Closed (Done, Close, or after an error). The pack page refreshes the balance. */
  onClose: () => void;
  /**
   * Not enough balance: the pack page opens Add funds, then rips. `error` is the refused
   * purchase (INSUFFICIENT_FUNDS); null when "Rip another" knew before asking.
   */
  onNeedFunds?: (error: ApiError | null) => void;
}

/** Height of the top bar, kept clear above the vault. */
const TOP_BAR = 52;
// The panel on a phone takes the height its content needs, up to --min-stage (rip.css) under the
// top bar (the vault steps back to fit): a short screen (Safari with its bars) never cuts the
// pull's name off under the value.
/** Width of the panel docked on the right on wide screens (rip.css). */
const DOCK = 420;
/**
 * The panel beside the stage: wide screens, and any phone on its side (under it, there is no height for the
 * name or the choices). 560px: an upright phone with its keyboard up also counts as landscape.
 */
const BESIDE = '(min-width: 768px), (orientation: landscape) and (max-height: 520px) and (min-width: 560px)';
/** rip.css: the panel's width, half and a bit on a small phone. */
const dockWidth = () => Math.min(DOCK, window.innerWidth * 0.54);

/** Development only: DEMO_RIP_STAGE's sold / vaulted (pick that action once the panel is up). */
const DEMO_STAGE = import.meta.env.DEV ? new URLSearchParams(location.search).get('stage') : null;

/** Stages opened since the page loaded. */
let opens = 0;

function useMedia(query: string): boolean {
  const [on, set] = useState(() => typeof matchMedia === 'function' && matchMedia(query).matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const q = matchMedia(query);
    const fn = () => set(q.matches);
    fn();
    q.addEventListener('change', fn);
    return () => q.removeEventListener('change', fn);
  }, [query]);
  return on;
}

export function RipStage({ pack: packProp, userId: userIdProp, volatility: volatilityProp = 'classic', leaving = false, onAnimationEnd, onClose, onNeedFunds }: RipStageProps) {
  const requireAccount = useRequireAccountIfAny();
  const app = useApp();
  // Frozen as the stage opens: a background refetch of the pack (new price, odds or level) must
  // never change what this rip buys. A changed price or odds is refused, then Back to pack.
  const [pack] = useState(() => packProp);
  const [volatility] = useState(() => volatilityProp);
  // Whose rip: signed in as someone else since (another tab), Try again and Rip another never buy for them.
  const [userId] = useState(() => userIdProp);
  const reduced = useMedia('(prefers-reduced-motion: reduce)');
  const wide = useMedia(BESIDE);
  /** The pack's vault (finish ids steel, bronze, gold, obsidian): Deuce, Jack, King, Ace. */
  const finish = vaultFinishFor(pack);
  // A For Her pack: the same dark stage, lit in the vanity's colours.
  const vanity = isVanity(pack.palette);
  /** The share sheet is over the stage: the panel's keys (S sells) wait. */
  const sharing = useRef(false);
  const kind = packKind(pack, useCategories().data);
  // The answer can come after someone else signed in: it is not their balance.
  const applyBalance = (b: Cents) => {
    if (userId === null || app.user?.id === userId) app.applyBalance(b);
  };
  const model = useRipModel(pack, applyBalance, app.holdingsChanged, volatility, userId);
  /** Bumped by "Rip another" and by retrying a failed purchase: a fresh, locked vault. */
  const [run, setRun] = useState(0);
  // Someone on their third pack of the visit knows how it goes, whichever pack page they came from.
  // Only read here, counted once it's bought: a busy phone can draw a new screen several times before
  // showing it, and their very first pack went by as if it were the third (2026-12-28).
  const [practised] = useState(() => opens >= 2);
  const quick = run > 0 || (VaultFlags.firstLight && practised);
  const [showPanel, setShowPanel] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [valueReady, setValueReady] = useState(false);
  /** The value is up on the panel, said or not (not said while the panel is on its way out). */
  const valueUp = useRef(false);
  const [panelHeight, setPanelHeight] = useState(0);
  const [exit, setExit] = useState<VaultExit | null>(null);
  const [pillCatch, setPillCatch] = useState<number | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [shipping, setShipping] = useState(false);
  const vault = useRef<VaultHandle>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const pull = model.pull;
  const error = model.purchaseError;

  // Buy as the stage opens, exactly once: a failed purchase waits for Try again (retry).
  const { buy } = model;
  const bought = useRef(false);
  useEffect(() => {
    Sounds.unlockIfNeeded();
    void Sounds.prepare();
    if (bought.current) return;
    bought.current = true;
    opens += 1;
    void buy();
    // Mount only: `buy` is stable for the frozen pack, and must not re-run when it isn't.
  }, []);

  useEffect(() => {
    if (error) Haptics.error();
  }, [error]);

  // The page under the stage stays put; focus comes to the stage for the keyboard.
  useEffect(() => {
    const unlock = lockScroll();
    const prev = document.activeElement as HTMLElement | null;
    rootRef.current?.focus({ preventScroll: true });
    return () => {
      unlock();
      prev?.focus?.();
    };
  }, []);

  // The panel's measured height: the vault steps back to fit above it (phones).
  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el || !showPanel) {
      setPanelHeight(0);
      return;
    }
    let last = el.offsetHeight;
    const measure = () => {
      const safe = parseFloat(getComputedStyle(el).getPropertyValue('--panel-safe')) || 0;
      setPanelHeight(Math.max(0, el.getBoundingClientRect().height - safe));
      // Its content changed height (the choices giving way to the outcome): on a phone its top
      // edge slides there on the sheet spring, the same spring the vault above moves on, instead
      // of jumping a frame ahead of it. Not while it's still rising.
      const h = el.offsetHeight;
      const delta = h - last;
      last = h;
      if (Math.abs(delta) < 2 || reduced || matchMedia(BESIDE).matches) return;
      if (el.getAnimations().some((a) => a.playState === 'running')) return;
      el.animate([{ transform: `translateY(${delta}px)` }, { transform: 'none' }], curveTiming(Motion.sheet()));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [showPanel, pull?.id]);

  /**
   * Sold: the bottle flies to the balance pill, and the pill keeps the old balance until it
   * arrives, then swells and shows the new one (the vault calls `caught` near the end of the
   * flight; the timer is only a backstop).
   */
  const pillRef = useRef<HTMLSpanElement>(null);
  const [holdBalance, setHoldBalance] = useState(false);
  const [pillAt, setPillAt] = useState<{ x: number; y: number } | null>(null);
  const caughtRef = useRef(false);
  const caught = useCallback(() => {
    if (caughtRef.current) return;
    caughtRef.current = true;
    setHoldBalance(false);
    setPillCatch(performance.now());
  }, []);
  const sell = useCallback(async () => {
    setHoldBalance(true);
    caughtRef.current = false;
    const d = await model.sell();
    if (d.kind === 'sold') {
      Haptics.success();
      Sounds.play('land-win', 0.7);
      const r = pillRef.current?.getBoundingClientRect();
      setPillAt(r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null);
      // Sold: it neither turns nor sprays on its way.
      liveNow.rest?.();
      setExit('toBalance');
      setTimeout(caught, 1500);
    } else {
      setHoldBalance(false);
      if (d.kind === 'failed') Haptics.error();
    }
  }, [model, caught]);

  const keep = useCallback(async () => {
    const d = await model.keep();
    if (d.kind === 'vaulted') {
      const landed = () => {
        Haptics.keep();
        Sounds.play('land-even', 0.8);
      };
      // First Light: heard and felt as it touches the shelf (VaultOpening `settled`), not as it's picked up.
      if (VaultFlags.firstLight && !reduced) setTimeout(landed, 320);
      else landed();
      // The bottle stays on the stage: it used to drop out of sight, which read as the bottle
      // vanishing (12 Dec 2026 user test, iphone-02). Only a sale sends it somewhere you can see.
    }
  }, [model, reduced]);

  const opened = useCallback(() => setShowPanel(true), []);

  // Development: DEMO_RIP_STAGE=sold / vaulted picks the action once the value has counted up.
  useEffect(() => {
    if (!showPanel || !DEMO_STAGE || (DEMO_STAGE !== 'sold' && DEMO_STAGE !== 'vaulted')) return;
    const id = setTimeout(() => void (DEMO_STAGE === 'sold' ? sell() : keep()), 3000);
    return () => clearTimeout(id);
    // Once per panel: `sell` and `keep` change with every decision.
  }, [showPanel]);

  /**
   * Rip another of the same pack: a fresh, locked vault and a new purchase. The panel leaves the
   * way it came first (down on a phone, right when docked), so the new vault isn't swapped in
   * under a panel that vanishes in the same frame.
   */
  const leavingPanel = useRef(false);
  // The balance after this rip (and its sale) can't pay for another: the button says so.
  const short = !!onNeedFunds && app.balance < cents(pack.priceCents);
  const again = useCallback(() => {
    const reset = () => {
      leavingPanel.current = false;
      valueUp.current = false;
      model.reset();
      setShowPanel(false);
      setRevealed(false);
      setValueReady(false);
      setExit(null);
      setChaining(false);
      setPanelHeight(0);
      setRun((r) => r + 1);
    };
    const el = panelRef.current;
    // A second tap while the panel leaves: the first is already on its way (it used to buy a second pack).
    if (leavingPanel.current) return;
    if (!el) return reset();
    leavingPanel.current = true;
    liveNow.rest?.();
    const away = reduced ? { opacity: 0 } : { transform: wide ? 'translateX(100%)' : 'translateY(100%)' };
    const out = el.animate([reduced ? { opacity: 1 } : { transform: 'none' }, away], { ...(reduced ? FADE : EXIT), fill: 'forwards' });
    out.onfinish = reset;
    out.oncancel = reset;
  }, [model, reduced, wide]);
  /** One tap for someone opening several: this one is kept, and the next is on its way. */
  const [chaining, setChaining] = useState(false);
  const keepAndAgain = useCallback(async () => {
    setChaining(true);
    const d = await model.keep();
    if (d.kind === 'vaulted') {
      Haptics.keep();
      again();
    } else {
      // Still on this one: what was held back is said now.
      setChaining(false);
      if (valueUp.current && !rootRef.current?.inert) setValueReady(true);
    }
  }, [model, again]);
  // After a reset the model is idle again: buy once it is.
  useEffect(() => {
    if (run > 0 && model.purchase.kind === 'idle') void buy();
  }, [run, model.purchase.kind, buy]);

  /** The purchase failed and they try again: re-arm a fresh vault. */
  const { retry: retryPurchase } = model;
  const retry = useCallback(() => {
    valueUp.current = false;
    setRevealed(false);
    setValueReady(false);
    setRun((r) => r + 1);
    void retryPurchase();
  }, [retryPurchase]);

  const shipped = useCallback(
    (res: Parameters<typeof model.markShipped>[0]) => {
      model.markShipped(res);
      Sounds.play('land-even', 0.8);
    },
    [model],
  );

  // Back closes the stage, as its close button does.
  // Off as it starts to leave, not once it has faded: the page's own Back is already in reach.
  useBackDismiss(!leaving, onClose);

  /** The space bar is holding the door. */
  const spaceDown = useRef(false);
  const choicesOpen = showPanel && pull !== null && (model.decision.kind === 'none' || model.decision.kind === 'failed');

  // Keyboard: Space is the finger on the door (held, let go, tapped to go on), Enter skips; S, K, P
  // act on the panel.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A sheet over the stage took it (Escape closes only that sheet).
      if (e.defaultPrevented || verifying || shipping || sharing.current || e.metaKey || e.ctrlKey || e.altKey) return;
      trapTab(e, rootRef.current);
      if (e.key === 'Tab') return;
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if ((e.key === ' ' || e.key === 'Enter') && !showPanel) {
        // A focused button gets its own Enter / Space.
        if (target && target.tagName === 'BUTTON') return;
        e.preventDefault();
        if (e.key === 'Enter') vault.current?.skip();
        else if (!e.repeat) {
          spaceDown.current = true;
          vault.current?.press();
        }
        return;
      }
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (!choicesOpen) return;
      const k = e.key.toLowerCase();
      if (k === 's' && pull?.buyback.available) {
        e.preventDefault();
        void sell();
      } else if (k === 'k') {
        e.preventDefault();
        void keep();
      } else if (k === 'p') {
        e.preventDefault();
        setShipping(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== ' ' || !spaceDown.current) return;
      spaceDown.current = false;
      vault.current?.release();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [choicesOpen, keep, onClose, pull, sell, shipping, showPanel, verifying]);

  return (
    // Its sheets and alerts open over it, not under it (they're drawn at the end of <body>).
    <OverlayLayer.Provider value="stage">
    <div
      ref={rootRef}
      className={`rip${vanity ? ' rip-vanity' : ''}${wide ? ' rip-wide' : ''}${wide && showPanel ? ' rip-docked' : ''}${leaving ? ' leaving' : ''}`}
      role="dialog"
      aria-modal={leaving ? undefined : true}
      aria-label={`Opening ${pack.name}`}
      tabIndex={-1}
      inert={leaving || undefined}
      onAnimationEnd={onAnimationEnd}
    >
      <div className="rip-stage">
        <VaultOpening
          key={run}
          handle={vault}
          item={pull?.item ?? null}
          rarity={pull?.rarity ?? null}
          retailValue={pull ? formatMoney(cents(pull.fmvAtRevealCents)) : undefined}
          sellOffer={pull?.buyback.available ? formatMoney(cents(pull.buyback.offerCents)) : null}
          valueReady={valueReady}
          finish={finish}
          light={vanity ? 'vanity' : 'kit'}
          failed={error !== null}
          reserved={{ top: TOP_BAR, bottom: showPanel && !wide ? panelHeight : 0, right: showPanel && wide ? dockWidth() : 0 }}
          exit={exit}
          exitTo={pillAt}
          onArrive={caught}
          settled={!VaultFlags.firstLight || chaining ? null : model.decision.kind === 'vaulted' ? 'kept' : model.decision.kind === 'shipped' ? 'boxed' : null}
          onRevealed={() => setRevealed(true)}
          onOpened={opened}
          panelUp={showPanel}
          quick={quick}
          hands={VaultFlags.firstLight}
        />
      </div>

      <div className="rip-top">
        <button type="button" className="rip-close pressable" onClick={onClose} aria-label="Close">
          <XMark size={22} />
        </button>
        <div className="rip-title">
          <div className={`rip-pack ${tierClass(pack.tier)}`}>{pack.name}</div>
          <div className="rip-sub">
            {kind} · {formatMoney(cents(pack.priceCents))}
            {volatility !== 'classic' ? ` · ${VOLATILITY_LABEL[volatility]}` : ''}
          </div>
        </div>
        <StagePill ref={pillRef} balance={app.balance} hold={holdBalance} catchAt={pillCatch} reduced={reduced} />
      </div>

      {/* Once the pull is in there is something to skip to. A tap anywhere skips; the button is for the keyboard and
          screen readers, seen only with the keyboard on it. (By hand a tap is the door's: there it is always seen.) */}
      {pull && !revealed && !showPanel && !error && (
        <div className="rip-skip-wrap">
          <button
            type="button"
            className={`rip-skip pressable${VaultFlags.firstLight ? '' : ' unseen'}`}
            onClick={() => {
              vault.current?.skip();
              // The button goes with the opening: the keyboard stays on the stage.
              rootRef.current?.focus({ preventScroll: true });
            }}
          >
            Skip
          </button>
        </div>
      )}

      {model.purchase.kind === 'buying' && <SlowPurchase key={run} />}

      {error && (
        <div className="rip-error-wrap">
          <div className="rip-error" role="alert">
            <p>{error.message}</p>
            {/* The one way on; closing is the close button at the top left. */}
            {error.code === 'INSUFFICIENT_FUNDS' && onNeedFunds ? (
              <PrimaryButton className="btn-calm" onClick={() => onNeedFunds(error)}>Add funds</PrimaryButton>
            ) : error.code === 'BUSY' || error.code === 'NETWORK' || error.code === 'DECODING' || error.status >= 500 || error.status === 0 ? (
              // Not a refusal: Try again sends the same key, so a rip that did go through comes
              // back as itself, never as a second charge. A server error used to have no button
              // at all (12 Dec 2026 user test, chaos-01).
              <PrimaryButton onClick={retry}>Try again</PrimaryButton>
            ) : error.code === 'UNAUTHENTICATED' ? (
              // The session ended mid-rip: close the stage, then sign in over the pack.
              <PrimaryButton
                onClick={() => {
                  onClose();
                  requireAccount(undefined, 'rip');
                }}
              >
                Sign in
              </PrimaryButton>
            ) : error.code === 'PRICE_CHANGED' || error.code === 'ODDS_CHANGED' ? (
              // Never a blind retry at the old price or odds: back to the pack, which reloads them.
              <PrimaryButton onClick={onClose}>Back to pack</PrimaryButton>
            ) : (
              // Any other refusal (the pack paused, gone, or a rule): a way back, never a dead end.
              <PrimaryButton onClick={onClose}>Back to pack</PrimaryButton>
            )}
          </div>
        </div>
      )}

      {showPanel && pull && (
        <div ref={panelRef} className={`rip-panel${reduced ? ' still' : ''}`} style={{ '--panel-max': wide ? 'none' : `calc(100% - ${TOP_BAR}px - var(--min-stage) - var(--safe-top))` } as CSSProperties}>
          <DecisionPanel
            pull={pull}
            decision={chaining ? { kind: 'working', what: 'again' } : model.decision}
            quick={VaultFlags.firstLight && quick}
            onKeepAndAgain={short ? undefined : () => void keepAndAgain()}
            onSell={() => void sell()}
            onVault={() => void keep()}
            onVerify={() => setVerifying(true)}
            onShip={() => setShipping(true)}
            onAgain={short ? () => onNeedFunds!(null) : again}
            short={short}
            onDone={onClose}
            onDismissError={model.clearDecisionError}
            onSignIn={() => {
              // The bottle stays theirs: after signing in, the pack page says it is waiting.
              onClose();
              requireAccount(undefined, 'rip');
            }}
            onOfferExpired={() => void model.refreshOffer()}
            packSlug={pack.slug}
            onSharing={(on) => (sharing.current = on)}
            onValueReady={() => {
              valueUp.current = true;
              if (!chaining && !leavingPanel.current && !leaving) setValueReady(true);
            }}
            reduced={reduced}
            light={vanity ? 'vanity' : 'kit'}
            context={
              wide ? (
                <>
                  <div className={`decision-context-pack ${tierClass(pack.tier)}`}>{pack.name}</div>
                  <div className="decision-context-sub">
                    {kind} · {formatMoney(cents(pack.priceCents))}
                  </div>
                </>
              ) : undefined
            }
          />
        </div>
      )}

      {pull && (
        <>
          <PullFairnessSheet pull={pull} open={verifying} onClose={() => setVerifying(false)} onStage />
          <ShipSheet pull={pull} open={shipping} onClose={() => setShipping(false)} onShipped={shipped} />
        </>
      )}
    </div>
    </OverlayLayer.Provider>
  );
}

/** Still no answer after a few seconds: that it's slow, and that waiting or leaving can't charge twice. */
function SlowPurchase() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(id);
  }, []);
  return (
    <p className="rip-slow" role="status">
      {slow && 'Taking longer than usual. You’re only charged once.'}
    </p>
  );
}

/** The balance on the stage. It catches the bottle when it's sold (a quick swell and settle). */
/** The pill's swell as it catches a sold bottle: up to 1.12, then a bouncy spring home (0.6s). */
const SWELL: Keyframe[] = Array.from({ length: 37 }, (_, i) => ({
  transform: `scale(${keyframes(
    1,
    [
      { kind: 'cubic', to: 1.12, duration: 0.12 },
      { kind: 'spring', to: 1, duration: 0.45, ...SPRING_BOUNCY },
    ],
    (i / 36) * 0.6,
  ).toFixed(4)})`,
}));

function StagePill({ balance, hold, catchAt, reduced, ref }: { balance: Cents; hold: boolean; catchAt: number | null; reduced: boolean; ref: Ref<HTMLSpanElement> }) {
  const own = useRef<HTMLSpanElement>(null);
  useImperativeHandle(ref, () => own.current!, []);
  // While a sold bottle is in flight, the old balance stays.
  const [shown, setShown] = useState(balance);
  const shownRef = useRef(balance);
  // More money runs up to its new figure, as the value did; less (a purchase) is simply said.
  useEffect(() => {
    if (hold) return;
    const from = shownRef.current;
    shownRef.current = balance;
    if (reduced || balance <= from || catchAt === null) {
      setShown(balance);
      return;
    }
    let raf = 0;
    let t0: number | null = null;
    const tick = (ts: number) => {
      t0 ??= ts;
      const k = Math.min(1, (ts - t0) / 650);
      setShown(k >= 1 ? balance : from + BigInt(Math.round(Number(balance - from) * (1 - (1 - k) ** 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      setShown(balance);
    };
  }, [balance, hold, reduced, catchAt]);
  useEffect(() => {
    if (catchAt === null || reduced) return;
    const a = own.current?.animate(SWELL, { duration: 600, easing: 'linear' });
    return () => a?.cancel();
  }, [catchAt, reduced]);
  return (
    <span ref={own} className="rip-pill">
      <span className="visually-hidden">Balance </span>
      <Wallet size={22} />
      <span>{formatMoney(shown)}</span>
    </span>
  );
}
