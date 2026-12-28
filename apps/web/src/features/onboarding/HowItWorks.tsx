/**
 * Port of apps/ios/Rip/Features/Onboarding/HowItWorksView.swift: what Wildcard is, in five
 * swipeable pages (Pick a pack, Rip it open with the small looping vault, Keep/sell/ship,
 * Brand new, Provable Odds). The last onboarding step ends with "Start ripping"; from Profile
 * it's a sheet with Done. The art is the app's own pieces: pack faces, the rip stage, the proof row.
 */
import { ProofRow } from '../fairness/ProofRow';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { sha256Hex } from '@rip/fairness';
import { useApp } from '../../app/model';
import { PackBox } from '../../art/PackBox';
import { GlassButton, Hairline, PrimaryButton, SecondaryButton, SheetBar } from '../../design/components';
import { FairnessInfoSheet } from '../fairness/FairnessInfoSheet';
import { VaultLoop } from '../rip/VaultLoop';
import { CabinetFill, CheckShield, CheckShieldFill, ShippingBoxFill, UturnCircleFill } from './icons';
import { pickShowcase, useShowcase } from './showcase';
import './onboarding.css';
import { useCategories, useNoun, type Noun } from '../../lib/categories';

export interface HowItWorksProps {
  mode: 'onboarding' | 'sheet';
  /**
   * Onboarding: finished; the flow calls POST /me/onboarding/complete and enters the app (may
   * return a promise: the button shows progress until it settles). Sheet: closed.
   */
  onDone: () => void | Promise<void>;
}

type Art = 'packs' | 'rip' | 'choices' | 'verified' | 'fair';

/** The explainer's pages, worded for what the packs hold ("bottle", "watch", or "item" across several categories). */
const pagesFor = (noun: Noun, kinds: string): { title: string; body: string; art: Art }[] => [
  { title: 'Pick a pack', body: `${kinds}See every possible item and its odds before you buy.`, art: 'packs' },
  { title: 'Rip it open', body: `You get one ${noun.one} at random. Its value may be higher or lower than the pack price.`, art: 'rip' },
  { title: 'Keep, sell back, or ship', body: 'Sell-back offers decrease over time. You can check the current offer in your collection.', art: 'choices' },
  { title: 'Brand new', body: `Every ${noun.one} comes from a US retailer. Shipping is available within the US.`, art: 'verified' },
  { title: 'Provable Odds', body: 'After you reveal a seed, you can re-run each draw yourself and check the item you got and the odds you were shown.', art: 'fair' },
];
/** "Fragrances, Makeup, Wallets, Tech, Golf and LEGO. ": what can be ripped today, in the server's own names. */
function kindsLine(categories: ReturnType<typeof useCategories>['data']): string {
  const names = (categories ?? []).filter((c) => c.rippable !== false).map((c) => c.displayName);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}. ` : '';
}
const PAGE_COUNT = 5;

/** `?page=N` opens on that page, like iOS's DEMO_EXPLAINER_PAGE. */
function initialPage(): number {
  const n = Number(new URLSearchParams(location.search).get('page'));
  return Number.isInteger(n) ? Math.min(Math.max(n, 0), PAGE_COUNT - 1) : 0;
}

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function HowItWorks({ mode, onDone }: HowItWorksProps) {
  const { fairness } = useApp();
  const pager = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(initialPage);
  /**
   * The page the pager has come to rest on. The art that plays (the vault, a whole animation of
   * its own) starts and stops on this, not halfway through a swipe.
   */
  const [settled, setSettled] = useState(page);
  const settleTimer = useRef(0);
  const target = useRef(page);
  const [finishing, setFinishing] = useState(false);
  const [showFairness, setShowFairness] = useState(false);
  const PAGES = pagesFor(useNoun(), kindsLine(useCategories().data));
  const isLast = page === PAGE_COUNT - 1;

  // Open on the requested page without animating there (before the first paint).
  // Also whenever the pager changes size (the sheet still settling in, a rotation, a resized
  // window): scroll snapping keeps the old offset, which would leave it between two pages.
  useLayoutEffect(() => {
    const el = pager.current;
    if (!el) return;
    const snap = () => {
      if (el.clientWidth === 0) return;
      const left = target.current * el.clientWidth;
      if (Math.abs(el.scrollLeft - left) > 1) el.scrollTo({ left, behavior: 'instant' });
    };
    snap();
    const observer = new ResizeObserver(snap);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => () => clearTimeout(settleTimer.current), []);

  /** A Next/dot scroll in flight; a swipe or wheel takes over from it. */
  const programmatic = useRef(false);
  const release = () => {
    programmatic.current = false;
  };

  const onScroll = () => {
    const el = pager.current;
    if (!el || el.clientWidth === 0) return;
    const exact = el.scrollLeft / el.clientWidth;
    const p = Math.max(0, Math.min(PAGE_COUNT - 1, Math.round(exact)));
    setPage(p);
    if (!programmatic.current) target.current = p;
    else if (Math.abs(exact - target.current) < 0.01) programmatic.current = false;
    // At rest: scrolling has stopped on a page (scrollend where there is one; a quiet moment where not).
    clearTimeout(settleTimer.current);
    const rest = () => {
      const e = pager.current;
      if (!e || e.clientWidth === 0) return;
      const at = e.scrollLeft / e.clientWidth;
      if (Math.abs(at - Math.round(at)) < 0.02) setSettled(Math.round(at));
    };
    if (Math.abs(exact - p) < 0.002) rest();
    else settleTimer.current = window.setTimeout(rest, 140);
  };

  const goTo = (p: number) => {
    const el = pager.current;
    if (!el) return;
    const next = Math.min(Math.max(p, 0), PAGE_COUNT - 1);
    target.current = next;
    programmatic.current = true;
    el.scrollTo({ left: next * el.clientWidth, behavior: reducedMotion() ? 'auto' : 'smooth' });
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      goTo(target.current + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goTo(target.current - 1);
    }
  };

  const finish = async () => {
    if (finishing) return;
    setFinishing(true);
    try {
      await onDone();
    } finally {
      setFinishing(false);
    }
  };

  const primaryLabel = isLast ? (mode === 'onboarding' ? 'Start ripping' : 'Got it') : 'Next';

  return (
    <div className={`hiw hiw-${mode}`}>
      {mode === 'sheet' && (
        <SheetBar
          className="hiw-bar"
          title="How it works"
          trailing={
            <GlassButton prominent onClick={() => void onDone()}>
              Done
            </GlassButton>
          }
        />
      )}

      <div className="hiw-body">
        <div ref={pager} className="hiw-pager" tabIndex={0} aria-roledescription="carousel" aria-label="How it works" onScroll={onScroll} onKeyDown={onKey} onPointerDown={release} onTouchStart={release} onWheel={release}>
          {PAGES.map((p, i) => (
            <section key={p.art} className="hiw-page" aria-roledescription="slide" aria-label={`${i + 1} of ${PAGE_COUNT}`} aria-hidden={i !== page || undefined}>
              <div className="hiw-page-scroll" tabIndex={i === page ? 0 : -1}>
                {/* An illustration, hidden from screen readers; the page text carries the words. */}
                <div className="hiw-art" aria-hidden="true">
                  <PageArt art={p.art} current={i === settled} />
                </div>
                <h3 className="hiw-title">{p.title}</h3>
                <p className="hiw-text">{p.body}</p>
                {p.art === 'fair' && (
                  <SecondaryButton compact type="button" className="hiw-details" onClick={() => setShowFairness(true)} tabIndex={i === page ? 0 : -1}>
                    <span className="hiw-details-label">
                      <CheckShield size={17} />
                      Details
                    </span>
                  </SecondaryButton>
                )}
              </div>
            </section>
          ))}
        </div>
        <div className="hiw-dots" role="group" aria-label="Pages">
          {PAGES.map((p, i) => (
            <button
              key={p.art}
              type="button"
              className="hiw-dot"
              aria-label={`Page ${i + 1} of ${PAGE_COUNT}: ${p.title}`}
              aria-current={i === page ? 'true' : undefined}
              onClick={() => goTo(i)}
            />
          ))}
        </div>
      </div>

      <footer className="ob-footer hiw-footer">
        {/* On the last page Skip folds away and the primary button grows into its room (no jump). */}
        {mode === 'onboarding' && (
          <SecondaryButton
            type="button"
            className={`hiw-skip${isLast ? ' gone' : ''}`}
            disabled={finishing}
            onClick={() => void finish()}
            aria-hidden={isLast || undefined}
            tabIndex={isLast ? -1 : undefined}
          >
            Skip
          </SecondaryButton>
        )}
        <PrimaryButton type="button" loading={finishing} onClick={() => (isLast ? void finish() : goTo(target.current + 1))}>
          {primaryLabel}
        </PrimaryButton>
      </footer>

      {/*
        Opened from inside a sheet (Profile → How it works), the details go on the page itself:
        inside the outer sheet they'd be cut to its box and dimmed along with it when it's covered.
      */}
      {mode === 'sheet'
        ? createPortal(<FairnessInfoSheet open={showFairness} onClose={() => setShowFairness(false)} fairness={fairness} />, document.body)
        : <FairnessInfoSheet open={showFairness} onClose={() => setShowFairness(false)} fairness={fairness} />}
    </div>
  );
}

// MARK: - Art (existing pieces, arranged)

function PageArt({ art, current }: { art: Art; current: boolean }) {
  switch (art) {
    case 'packs':
      return <PacksArt />;
    case 'rip':
      return <RipArt playing={current} />;
    case 'choices':
      return <ChoicesArt />;
    case 'verified':
      return <ReceiptArt />;
    case 'fair':
      return <FairArt />;
  }
}

const PACK_FRONTS = ['dior-sauvage-edp-100', 'parfums-de-marly-layton-edp-125', 'creed-aventus-edp-100'] as const;

/** The side packs are a little smaller than the one in front. */
const SIDE: CSSProperties = { width: 'calc(var(--w) * 0.86)' };

/** Three packs standing together, the best one in front. */
function PacksArt() {
  const showcase = useShowcase();
  const [jack, king, ace] = pickShowcase(showcase.data, PACK_FRONTS) ?? [null, null, null];
  return (
    <div className="hiw-packs">
      <div className="hiw-packs-stack">
        <PackBox pack={{ name: 'Jack', tier: 'starter', palette: 'standard', slug: 'jack' }} front={jack} className="hiw-pack left" style={SIDE} />
        <PackBox pack={{ name: 'King', tier: 'core', palette: 'standard', slug: 'king' }} front={king} className="hiw-pack right" style={SIDE} />
        <PackBox pack={{ name: 'Ace', tier: 'elite', palette: 'standard', slug: 'ace' }} front={ace} className="hiw-pack front" sheen={{ idleDelay: 0 }} />
      </div>
    </div>
  );
}

/**
 * The real vault opening, small and on a loop: quicker than the real thing and silent. It only
 * plays while its page is on screen, and starts over each time the page comes into view.
 */
function RipArt({ playing }: { playing: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSide(Math.round(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="hiw-stage">
      {playing && side > 0 && (
        <div className="hiw-stage-play">
          <VaultLoop size={side} />
        </div>
      )}
    </div>
  );
}

/** Guilloche rosette (Guilloche.swift GuillocheRosette) as an SVG path in a 100×100 box. */
function rosettePath(loops: number, layers: number, inner: number, amplitude: number): string {
  const c = 50;
  const radius = 50;
  const steps = 540;
  let d = '';
  for (let layer = 0; layer < layers; layer++) {
    const phase = (layer / layers) * ((Math.PI * 2) / loops);
    const base = radius * (inner + ((1 - inner - amplitude) * layer) / Math.max(layers - 1, 1));
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * Math.PI * 2;
      const r = base + radius * amplitude * (0.5 + 0.5 * Math.sin(loops * t + phase));
      d += `${i === 0 ? 'M' : 'L'}${(c + r * Math.cos(t)).toFixed(2)} ${(c + r * Math.sin(t)).toFixed(2)}`;
    }
    d += 'Z';
  }
  return d;
}

/** What a pull is, on the guilloche used for certificates. No authenticity claim: we don't inspect items (Akash, 2026-12-11). */
function ReceiptArt() {
  const rosette = useMemo(() => rosettePath(11, 9, 0.3, 0.16), []);
  const rows: [string, string][] = [
    ['Condition', 'New'],
    ['Ships from', 'US retailer'],
  ];
  return (
    <div className="hiw-card-wrap">
      <div className="hiw-card hiw-receipt">
        <svg className="hiw-rosette" viewBox="0 0 100 100" preserveAspectRatio="none">
          <path d={rosette} fill="none" stroke="var(--hairline-strong)" strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="hiw-card-head">
          <ShippingBoxFill size={20} style={{ color: 'var(--text-primary)' }} />
          <span>Every pull</span>
        </div>
        <Hairline />
        {rows.map(([label, value]) => (
          <div key={label} className="hiw-labeled">
            <span>{label}</span>
            <span>{value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The three things you can do with a pull. */
function ChoicesArt() {
  const choices: { title: string; detail: string; Icon: typeof CabinetFill; tint: string }[] = [
    // Plain white icons (minimal pass): colour stays an accent elsewhere.
    { title: 'Keep', detail: 'Stored in your collection', Icon: CabinetFill, tint: 'var(--text-primary)' },
    { title: 'Sell back', detail: 'Instant credit', Icon: UturnCircleFill, tint: 'var(--text-primary)' },
    { title: 'Ship it', detail: 'Sent to your door', Icon: ShippingBoxFill, tint: 'var(--text-primary)' },
  ];
  return (
    <div className="hiw-card-wrap">
      <div className="hiw-card hiw-choices">
        {choices.map(({ title, detail, Icon, tint }, i) => (
          <div key={title} className="hiw-choice-group">
            {i > 0 && <Hairline />}
            <div className="hiw-choice">
              <Icon size={26} style={{ color: tint } as CSSProperties} />
              <div>
                <div className="hiw-choice-title">{title}</div>
                <div className="hiw-choice-detail">{detail}</div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The commitment you see before every pull, as the pack page shows it. Signed in, it is your real
 * one; otherwise a made-up value, labelled as an example (never passed off as someone's next pull).
 */
function FairArt() {
  const { fairness } = useApp();
  const [example, setExample] = useState('');
  useEffect(() => {
    if (fairness) return;
    let live = true;
    void sha256Hex('wildcard-how-it-works').then((h) => live && setExample(h));
    return () => {
      live = false;
    };
  }, [fairness]);
  return (
    <div className="hiw-card-wrap">
      <div className="hiw-card hiw-fair">
        <div className="hiw-card-head">
          <CheckShieldFill size={20} style={{ color: 'var(--positive)' }} />
          <span>Locked before you pay</span>
        </div>
        {fairness ? (
          <ProofRow className="bare" label="Your next pull hash" value={fairness.serverSeedHash} />
        ) : (
          <ProofRow className="bare" label="Example hash" value={example} />
        )}
      </div>
    </div>
  );
}
