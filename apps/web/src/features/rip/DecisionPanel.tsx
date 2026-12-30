/**
 * Port of DecisionPanel.swift: what to do with the pull. Reads like the label on the bottle
 * (house, name, details); the value is the hero (it counts up once the panel lands, longer for a
 * better pull) and the difference sits beside it as a chip; a hit (rare or better) gets the kit's
 * stamp by its name as the value lands (BIG W, BIG W in holo, KING PULL). The Sell back button
 * carries its own deadline as a band of Ice draining over the full-value window. Then the outcome
 * with its status badge, and Done or Rip another.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { PullView } from '../../api/types';
import { HIT_STAMP, KitBadge, type KitBadgeName } from '../../design/badges';
import { PrimaryButton, RarityChip, SecondaryButton } from '../../design/components';
import { cents, formatMoney, formatMoneyCompact } from '../../lib/money';
import { isHit, rarityRank } from '../../lib/rarity';
import { offerWarning } from '../../lib/offerWarning';
import { FULL_VALUE_WINDOW_SECONDS, SHIPPING_FEE_CENTS, sellOfferCaption } from '../../lib/rules';
import { timing } from '../vault/curves';
import { FREEZE_AT, frozenEpochDate } from '../vault/demo';
import { Haptics } from '../vault/haptics';
import { rarityCore, rgba, type StageLight } from '../vault/metrics';
import { Sounds, type Sound } from '../vault/sounds';
import { brandOf, metaOf, nameOf } from '../vault/VaultOpening';
import { Cabinet, CheckShield, ExclamationCircle, ShippingBox } from './icons';
import type { Decision } from './useRipModel';
import { useOfferRefresh } from './useOfferRefresh';
import { SharePullButton } from '../collection/SharePull';

export interface DecisionPanelProps {
  pull: PullView;
  decision: Decision;
  onSell: () => void;
  onVault: () => void;
  onVerify: () => void;
  onShip: () => void;
  onAgain: () => void;
  /** Keep this one and rip the next, in one tap. Absent when the balance can't pay for it. */
  onKeepAndAgain?: () => void;
  /** A repeat: the value starts running as the panel lands. */
  quick?: boolean;
  /**
   * The balance is under the pack's price: "Rip another" becomes "Pay and rip" (the pack page's own), which adds
   * funds first instead of starting a rip that can only be refused (12 Dec 2026 user test,
   * new-player-01).
   */
  short?: boolean;
  onDone: () => void;
  onDismissError: () => void;
  /** The session ended (UNAUTHENTICATED): sign in again instead of OK (chaos-07). */
  onSignIn?: () => void;
  /** The sell offer's window ran out: the owner fetches the pull so the button shows the new offer. */
  onOfferExpired?: () => void;
  /** The pack's slug, for the link a shared pull carries. */
  packSlug?: string;
  /** The share sheet is up: S, K and P must not act on the pull under it. */
  onSharing?: (open: boolean) => void;
  /** Fires once per pull when the visible retail value count-up has finished (immediately under Reduce Motion). */
  onValueReady?: () => void;
  reduced: boolean;
  /** The stage's light: the kit's, or a For Her pack's (rose, then champagne). */
  light?: StageLight;
  /** Wide screens: the pack and the odds level, heading the docked panel. */
  context?: ReactNode;
}

/** The value lands: a win taps harder and sounds brighter. */
function land(win: boolean): void {
  if (win) {
    Haptics.success();
    Sounds.play('land-win', 0.8);
  } else {
    Haptics.tap();
    Sounds.play('land-even', 0.7);
  }
}

/** How long the panel's entrance may hold back what is said about it. */
const ENTRANCE_MS = 1000;

/** Runs `then` once the element's own animations are over, or after ENTRANCE_MS whatever they do. Returns how to call it off. */
function onceStill(el: Element | null | undefined, then: () => void): () => void {
  let over = false;
  const go = () => {
    if (over) return;
    over = true;
    clearTimeout(limit);
    then();
  };
  const limit = setTimeout(go, ENTRANCE_MS);
  const look = () => {
    // One that starts as another ends (Reduce Motion turned on mid-entrance) is waited for too.
    const moving = (el?.getAnimations?.() ?? []).filter((a) => a.playState === 'running' || a.pending);
    if (over) return;
    if (moving.length === 0) return go();
    void Promise.allSettled(moving.map((a) => a.finished)).then(look);
  };
  // From the next frame: the browser has started the entrance by then.
  const frame = requestAnimationFrame(look);
  return () => {
    over = true;
    clearTimeout(limit);
    cancelAnimationFrame(frame);
  };
}

/** The clock the sell timer reads: frozen with the vault in a parity frame. */
const clockNow = () => (FREEZE_AT === null ? Date.now() : frozenEpochDate().getTime() + FREEZE_AT * 1000);

export function DecisionPanel(p: DecisionPanelProps) {
  const { pull, decision, reduced } = p;
  const rarity = pull.rarity;
  const rank = rarityRank(rarity);
  const fmv = cents(pull.fmvAtRevealCents);
  const price = cents(pull.priceCents);
  const delta = fmv - price;
  // A win is worth more than the pack; even money is plain (12 Dec 2026 user test, iphone-06).
  const won = delta > 0n;
  const working = decision.kind === 'working';

  // The last beat of the opening: the value runs up from zero and the result lands with it. The
  // running figure is written straight into its span each frame (no render per frame while the
  // panel is still rising); the state takes the final value once it lands.
  const [shownCents, setShownCents] = useState(reduced ? fmv : 0n);
  const [landed, setLanded] = useState(reduced);
  const started = useRef(false);
  const runRef = useRef<HTMLSpanElement>(null);
  const onValueReadyRef = useRef(p.onValueReady);
  onValueReadyRef.current = p.onValueReady;
  /** The figure has reached the value (it never runs twice), and that has been told. */
  const finished = useRef(false);
  const told = useRef(false);
  const tellOnceShown = () => {
    if (told.current) return undefined;
    return onceStill(runRef.current?.closest('.rip-panel'), () => {
      told.current = true;
      onValueReadyRef.current?.();
    });
  };
  /** The landing's tap and sound: once, whatever Reduce Motion does meanwhile. */
  const felt = useRef(false);
  const feelLanding = () => {
    if (felt.current) return;
    felt.current = true;
    land(fmv > price);
  };
  /** The value is up without a count: feel it land, and tell. */
  const settle = () => {
    const stop = tellOnceShown();
    const id = setTimeout(feelLanding, 200);
    return () => {
      stop?.();
      clearTimeout(id);
    };
  };
  // Reduce Motion, from the start or turned on mid-count-up: no count, the value at once.
  useEffect(() => {
    if (!reduced) return;
    finished.current = true;
    setShownCents(fmv);
    setLanded(true);
    if (runRef.current) runRef.current.textContent = formatMoney(fmv);
    return settle();
  }, [reduced, pull.id]);
  useEffect(() => {
    if (started.current || reduced) return;
    // Reduce Motion went off again after the value was up: it stays up.
    if (finished.current) return settle();
    started.current = true;
    let raf = 0;
    let cancelled = false;
    let stopTelling: (() => void) | undefined;
    const run = 0.6 + 0.22 * rank;
    const curve = timing(0.2, 0.7, 0.2, 1, run);
    const timer = setTimeout(() => {
      Haptics.countUp(run);
      Sounds.play((['count0', 'count1', 'count2', 'count3', 'count4'] as Sound[])[rank]!, 0.6);
      let t0: number | null = null;
      let landedYet = false;
      const tick = (ts: number) => {
        if (cancelled) return;
        t0 ??= ts;
        const k = curve.at((ts - t0) / 1000);
        // The result lands with the figure, in the frame it nears the value (not on a timer that
        // can drift from the frames).
        if (!landedYet && k >= 0.9) {
          landedYet = true;
          setLanded(true);
          feelLanding();
        }
        if (k < 1) {
          if (runRef.current) runRef.current.textContent = formatMoney(BigInt(Math.round(Number(fmv) * k)));
          raf = requestAnimationFrame(tick);
        } else {
          setShownCents(fmv);
          if (runRef.current) runRef.current.textContent = formatMoney(fmv);
          finished.current = true;
          // Turned sideways, the panel may be coming in again.
          stopTelling = tellOnceShown();
        }
      };
      raf = requestAnimationFrame(tick);
    }, p.quick ? 140 : 360);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      stopTelling?.();
      started.current = false;
    };
  }, [fmv, price, rank, reduced]);

  const multiple = (() => {
    const tenths = (fmv * 10n) / (price > 0n ? price : 1n);
    if (tenths < 10n) return null;
    return `${tenths / 10n}.${tenths % 10n}×`;
  })();
  const deltaText = (won ? '+' : '') + formatMoney(delta) + (multiple ? ` · ${multiple}` : '');

  // The panel's glow and edge in the kit's glow (Mint, or Volt for epic and legendary), same
  // strengths as before; the rarity's own hue stays on the chip and the stamp.
  // Minimal (12/11): the panel's edge and wash are plain white light; the rarity keeps its colour on the chip.
  const glow: [number, number, number] = [1, 1, 1];
  const surface = {
    '--rc': rgba(rarityCore(rarity)),
    '--rc-glow': rgba(glow, isHit(rarity) ? 0.06 : 0.03),
    '--edge-mid': rgba(glow, isHit(rarity) ? 0.3 : 0.14),
    '--edge-end': rgba(glow, 0.05),
    '--hl': rgba(glow, 0.6),
    '--hl-solid': rgba(glow),
  } as CSSProperties;

  // No room for all of it (large text on a small phone): it opens at what they pulled, not at the row above it.
  const details = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = details.current;
    if (!el) return;
    const show = () => {
      // The brand over the name goes too, before the name does.
      const all = el.querySelector('.decision-name');
      const name = all && all.clientHeight > el.clientHeight ? el.querySelector('.decision-title') : all;
      if (name && el.scrollHeight > el.clientHeight + 1) el.scrollTop += name.getBoundingClientRect().top - el.getBoundingClientRect().top;
    };
    const watch = new ResizeObserver(show);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const brand = brandOf(pull.item);
  const hitStamp = won ? HIT_STAMP[rarity] : undefined;
  const ships = `${formatMoney(SHIPPING_FEE_CENTS)} shipping`;
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (decision.kind !== 'none') return;
    const active = document.activeElement;
    if (active && active !== document.body && !active.matches('[role="dialog"]')) return;
    titleRef.current?.focus({ preventScroll: true });
  }, [pull.id]);

  return (
    <div className="decision" style={surface}>
      <div ref={details} className="decision-scroll">
        <div className="decision-header">
          {p.context && <div className="decision-context">{p.context}</div>}
          <div className="decision-row">
            <RarityChip rarity={rarity} onStage stamp />
            <button type="button" className="decision-verify pressable" onClick={p.onVerify}>
              <CheckShield size={14} />
              <span>Provable Odds</span>
            </button>
            <SharePullButton pull={pull} slug={p.packSlug} onOpenChange={p.onSharing} iconOnly className="decision-share pressable" />
          </div>
          <div className="decision-name-row">
            <div className="decision-name">
              {brand && <div className="decision-brand">{brand.toUpperCase()}</div>}
              <h2 ref={titleRef} tabIndex={-1} className="decision-title">{nameOf(pull.item)}</h2>
              <div className="decision-meta">{metaOf(pull.item)}</div>
            </div>
            {hitStamp && <KitBadge name={hitStamp} size={72} className={`decision-stamp${landed ? ' landed' : ''}${reduced ? ' still' : ''}`} />}
          </div>
        </div>
      </div>
      {/* Pinned with the actions, as on iOS: on a short screen the details scroll, the value stays. */}
      <div className="decision-value">
        <div className="decision-value-main">
          <div className="decision-caption">Retail value</div>
          <div className="decision-amount">
            <span className="visually-hidden">{formatMoney(fmv)}</span>
            <span className="decision-amount-hold" aria-hidden="true">
              {formatMoney(fmv)}
            </span>
            <span ref={runRef} className="decision-amount-run" aria-hidden="true">
              {formatMoney(shownCents)}
            </span>
          </div>
        </div>
        <div className={`decision-verdict${landed ? ' landed' : ''}${reduced ? ' still' : ''}`}>
          <span className={`decision-delta${won ? ' won' : ''}`}>{deltaText}</span>
          <span className="decision-caption tabular">vs {formatMoney(price)} pack</span>
        </div>
      </div>
      <div className="decision-actions">
        {decision.kind === 'sold' ? (
          <Outcome pull={p.pull} badge="SoldBack_Ring" title={`Sold back for ${formatMoney(decision.amount)}`} detail="Added to your balance." onDone={p.onDone} onAgain={p.onAgain} price={price} short={p.short} />
        ) : decision.kind === 'vaulted' ? (
          <Outcome pull={p.pull} badge="Vaulted_Tile" title="In your collection" detail="Sell it back later, at a lower offer." onDone={p.onDone} onAgain={p.onAgain} price={price} short={p.short} />
        ) : decision.kind === 'shipped' ? (
          <Outcome pull={p.pull} badge="Shipped_Tile" title="On its way soon" detail="We'll add tracking when it ships." onDone={p.onDone} onAgain={p.onAgain} price={price} short={p.short} />
        ) : (
          <div className="decision-choices">
            {decision.kind === 'failed' && (
              <div className="decision-error" role="alert">
                <ExclamationCircle size={17} className="decision-error-icon" />
                <span>{decision.error.message}</span>
                {decision.error.code === 'UNAUTHENTICATED' && p.onSignIn ? (
                  <button type="button" onClick={p.onSignIn}>
                    Sign in
                  </button>
                ) : (
                  <button type="button" onClick={p.onDismissError}>
                    OK
                  </button>
                )}
              </div>
            )}
            <SellButton
              pull={pull}
              loading={decision.kind === 'working' && decision.what === 'sell'}
              disabled={!pull.buyback.available || working}
              onSell={p.onSell}
              onExpired={p.onOfferExpired}
            />
            <div className="decision-tiles">
              <ActionTile icon={<Cabinet size={23} />} title="Keep" detail="Sell back later" shortcut="K" loading={decision.kind === 'working' && decision.what === 'vault'} disabled={working} onClick={p.onVault} />
              <ActionTile icon={<ShippingBox size={21} />} title="Ship it" detail={ships} shortcut="P" disabled={working} onClick={p.onShip} />
            </div>
            {p.onKeepAndAgain && (
              <button type="button" className="decision-again pressable" onClick={p.onKeepAndAgain} disabled={working} aria-busy={(decision.kind === 'working' && decision.what === 'again') || undefined}>
                Rip another, keep this
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function SellButton(p: { pull: PullView; loading: boolean; disabled: boolean; onSell: () => void; onExpired?: () => void }) {
  const { pull, loading, disabled, onSell } = p;
  const offer = pull.buyback;
  const [now, setNow] = useState(clockNow);
  useEffect(() => {
    if (FREEZE_AT !== null) return;
    const id = setInterval(() => setNow(clockNow()), 1000);
    return () => clearInterval(id);
  }, []);
  useOfferRefresh(offer.nextChangeAt, p.onExpired);
  const remaining = offer.nextChangeAt ? Math.max(0, (new Date(offer.nextChangeAt).getTime() - now) / 1000) : null;
  const fraction = remaining === null ? 1 : offer.bps === 10_000 ? Math.min(1, remaining / FULL_VALUE_WINDOW_SECONDS) : 0;
  // The band drains in one continuous animation to the deadline (not a step a second). Reduce
  // Motion, or a frozen parity frame: it's set each second instead.
  const bandRef = useRef<HTMLSpanElement>(null);
  const drainEnd = FREEZE_AT === null && offer.nextChangeAt && offer.bps === 10_000 ? new Date(offer.nextChangeAt).getTime() : null;
  const draining = drainEnd !== null && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  useLayoutEffect(() => {
    const el = bandRef.current;
    if (!el || !draining || drainEnd === null) return;
    const left = Math.max(0, drainEnd - Date.now());
    const from = Math.min(1, left / 1000 / FULL_VALUE_WINDOW_SECONDS);
    const a = el.animate([{ transform: `scaleX(${from})` }, { transform: 'scaleX(0)' }], { duration: Math.max(1, left), easing: 'linear', fill: 'forwards' });
    return () => a.cancel();
  }, [draining, drainEnd]);
  const amount = formatMoney(cents(offer.offerCents));
  const warning = offerWarning(offer.bps, offer.nextBps, remaining);
  return (
    <>
    {/* The clock below ticks every second and isn't read out; this is said once, 30 s before. */}
    <span className="visually-hidden" aria-live="polite" data-testid="offer-warning">
      {warning}
    </span>
    <button type="button" className="sell pressable" onClick={onSell} disabled={disabled} aria-keyshortcuts="S" aria-busy={loading || undefined}>
      <span ref={bandRef} className="sell-band" style={draining ? undefined : { transform: `scaleX(${fraction})` }} aria-hidden="true" />
      <span className="sell-text" style={loading ? { opacity: 0 } : undefined}>
        <span className="sell-title">Sell back {amount}</span>
        <span className="sell-caption">{sellOfferCaption(offer.bps, offer.nextBps, remaining)}</span>
      </span>
      {loading && <span className="spinner sell-spinner" role="status" aria-label="Loading" />}
    </button>
    </>
  );
}

function ActionTile(p: { icon: React.ReactNode; title: string; detail: string; shortcut: string; loading?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="tile pressable" onClick={p.onClick} disabled={p.disabled} aria-keyshortcuts={p.shortcut} aria-busy={p.loading || undefined}>
      <span className="tile-body" style={p.loading ? { opacity: 0 } : undefined}>
        <span className="tile-icon">{p.icon}</span>
        <span className="tile-text">
          <span className="tile-title">{p.title}</span>
          <span className="tile-detail">{p.detail}</span>
        </span>
      </span>
      {p.loading && <span className="spinner tile-spinner" role="status" aria-label="Loading" />}
    </button>
  );
}

/** The decision made: its kit status badge (Vaulted, Shipped, Sold Back) by what it means. */
function Outcome(p: { pull: PullView; badge: KitBadgeName; title: string; detail: string; price: bigint; short?: boolean; onDone: () => void; onAgain: () => void }) {
  // One tap, one rip: a second tap while the next rip starts does nothing.
  const [again, setAgain] = useState(false);
  // The tapped button is gone: move focus (and VoiceOver/TalkBack) to what happened.
  const titleRef = useRef<HTMLSpanElement>(null);
  useEffect(() => titleRef.current?.focus({ preventScroll: true }), []);
  return (
    <div className="outcome">
      <div className="outcome-card">
        <KitBadge name={p.badge} size={64} className="outcome-badge" />
        <span className="outcome-text">
          <span ref={titleRef} className="outcome-title" tabIndex={-1}>
            {p.title}
          </span>
          <span className="outcome-detail">{p.detail}</span>
        </span>
      </div>
      <div className="outcome-buttons">
        <SecondaryButton className="outcome-done" onClick={p.onDone}>
          Done
        </SecondaryButton>
        <PrimaryButton
          disabled={again}
          onClick={() => {
            if (again) return;
            setAgain(true);
            p.onAgain();
          }}
        >
          {p.short ? 'Add funds and rip' : 'Rip another'} · {formatMoneyCompact(p.price)}
        </PrimaryButton>
      </div>
    </div>
  );
}
