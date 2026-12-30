/**
 * The shelves: every bottle you own, four to a shelf on phones (six to eight on wide screens). The
 * wall gains a shelf as the collection grows, and scrolls with the page. Port of ShelfScene.swift.
 */
import { startTransition, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { PullView } from '../../api/types';
import { SecondaryButton } from '../../design/components';
import { SlowNote } from '../../design/SlowNote';
import { ItemVisual } from '../../art/ItemVisual';
import { cents, formatMoney } from '../../lib/money';
import { fullItemLabel } from '../../lib/itemLabel';
import { RARITY_LABEL } from '../../lib/rarity';
import { ShelfBoard, type ShelfPalette } from './ShelfArt';
import { useNoun } from '../../lib/categories';
import { itemScale, placesOf, shelfCount, shelves, spanOf, type ShelfMetrics } from './shelfLayout';

const FILL: CSSProperties = { width: '100%', height: '100%' };

/** What a shelf needs of a bottle: yours (a pull) or someone else's (a public collection's entry). */
export type ShelfEntry = Pick<PullView, 'id' | 'item' | 'rarity'>;

/**
 * The shelves. With `onSelect` each bottle is a button that opens it; without (someone else's
 * public collection) they're read-only, `describe` adding to what a screen reader hears of each.
 */
/** Shelves drawn at once (more than any screen holds), then how many each step adds. */
const FIRST_SHELVES = 8;
const MORE_SHELVES = 3;

/** The shelves' entrance has played on this page: later visits to the tab show them at rest. */
let shelvesEntered = false;

export function CollectionShelves<T extends ShelfEntry>({
  pulls,
  loaded,
  metrics,
  palette,
  onSelect,
  describe,
  empty,
}: {
  pulls: T[];
  /** False until the first load lands; the shelves stand empty meanwhile. */
  loaded: boolean;
  metrics: ShelfMetrics;
  palette: ShelfPalette;
  onSelect?: (pull: T) => void;
  describe?: (pull: T) => string;
  /** What an empty first shelf says (default: your own collection's line and Rip a pack). */
  empty?: ReactNode;
}) {
  const navigate = useNavigate();
  const noun = useNoun();
  // Bottles on the first shelves rise into place once, the first time they show: once per visit
  // to the site, not on every return to the tab (12 Dec 2026 user test, speed-11).
  const [appeared, setAppeared] = useState(false);
  const [still] = useState(() => shelvesEntered);
  useEffect(() => {
    if (pulls.length > 0) {
      setAppeared(true);
      shelvesEntered = true;
    }
  }, [pulls.length]);

  const per = metrics.perShelf;
  const rows = shelves(pulls, per, spanFor);
  const count = shelfCount(pulls.length, per, rows.length);
  // A large collection: the first screens at once, the rest a few shelves at a time while nothing else
  // is going on. Each item is two canvases, and all of 300 at once held a
  // slow phone still for 0.9 s. The empty ones keep their height, so nothing moves.
  const [drawn, setDrawn] = useState(FIRST_SHELVES);
  useEffect(() => {
    if (!loaded || drawn >= count) return;
    const id = window.setTimeout(() => startTransition(() => setDrawn((n) => n + MORE_SHELVES)), 32);
    return () => window.clearTimeout(id);
  }, [loaded, drawn, count]);
  return (
    <div className={`shelves${still ? ' still' : ''}`} style={{ width: metrics.width }}>
      {Array.from({ length: count }, (_, index) => index >= drawn ? <div key={index} style={{ height: metrics.rowHeight }} /> : (
        <ShelfRow
          key={index}
          pulls={rows[index] ?? []}
          index={index}
          metrics={metrics}
          palette={palette}
          visible={index > 1 || appeared}
          onSelect={onSelect}
          describe={describe}
        >
          {index === 0 && (
            <div className="shelves-status" style={{ height: metrics.bay }}>
              {!loaded ? (
                <>
                  <span className="spinner shelves-spinner" role="status" aria-label="Loading" />
                  <SlowNote />
                </>
              ) : pulls.length === 0 ? (
                empty ?? <div className="shelves-empty">
                  <div>
                    <p className="t-subheadline">Your {noun.many} live here.</p>
                    <p className="t-footnote tertiary">Keep one from a rip and it lands on this shelf.</p>
                  </div>
                  {/* The next step, not a dead end. */}
                  <SecondaryButton compact onClick={() => navigate('/packs')}>
                    Rip a pack
                  </SecondaryButton>
                </div>
              ) : null}
            </div>
          )}
        </ShelfRow>
      ))}
    </div>
  );
}

/** Places an item takes on the shelf: two for a wide one (a tote, a palette). */
const spanFor = (pull: ShelfEntry) => spanOf(pull.item.display.aspect);

/** One shelf, the wall above it, and the bottles standing on it. */
function ShelfRow<T extends ShelfEntry>({
  pulls,
  index,
  metrics: m,
  palette,
  visible,
  onSelect,
  describe,
  children,
}: {
  pulls: T[];
  index: number;
  metrics: ShelfMetrics;
  palette: ShelfPalette;
  visible: boolean;
  onSelect?: (pull: T) => void;
  describe?: (pull: T) => string;
  children?: ReactNode;
}) {
  const places = placesOf(pulls, spanFor);
  return (
    <div className="shelf-row" style={{ width: m.width, height: m.rowHeight }}>
      {/* Display light: the wall behind the bottles glows, warmest at the board. */}
      <div
        className="shelf-glow"
        style={{ left: m.inset, width: m.shelfWidth, height: m.bay, '--glow-r': `${m.shelfWidth * 0.62}px` } as CSSProperties}
        aria-hidden="true"
      />
      <ShelfBoard metrics={m} palette={palette} seed={index * 7} top={m.bay} />
      {/* Reflections stop at the board's front edge. */}
      <div className="shelf-bottles" style={{ height: m.bay + m.topDepth }}>
        {pulls.map((pull, i) => {
          const place = places[i]!;
          const span = spanFor(pull);
          const scale = itemScale(pull.item.display.scale);
          const w = m.bottleWidth(scale, pull.item.display.aspect, span);
          const h = m.height(scale);
          const c = m.center(place, scale, span);
          return (
            <ShelfBottle
              key={pull.id}
              pull={pull}
              palette={palette}
              visible={visible}
              order={index * m.perShelf + place}
              style={{ left: c.x - w / 2, top: c.y - h / 2, width: w, height: h }}
              onSelect={onSelect && (() => onSelect(pull))}
              extra={describe?.(pull)}
            />
          );
        })}
      </div>
      {children}
    </div>
  );
}

/** A bottle standing on a shelf. Tap it for its page (read-only without `onSelect`). */
function ShelfBottle({
  pull,
  palette,
  visible,
  order,
  style,
  onSelect,
  extra,
}: {
  pull: ShelfEntry;
  palette: ShelfPalette;
  visible: boolean;
  order: number;
  style: CSSProperties;
  onSelect?: () => void;
  extra?: string;
}) {
  const label = [fullItemLabel(pull.item), formatMoney(cents(pull.item.fmvCents)), RARITY_LABEL[pull.rarity], extra].filter(Boolean).join(', ');
  const body = (
    <>
      {/* Where the glass meets the wood. */}
      <span className="shelf-contact" aria-hidden="true" />
      <span className="shelf-visual">
        <ItemVisual item={pull.item} reflection={palette.reflection} style={FILL} />
      </span>
    </>
  );
  const cls = `shelf-bottle ${visible ? 'is-visible' : ''}${onSelect ? '' : ' read-only'}`;
  const st = { ...style, '--contact': palette.contact, '--enter-delay': `${Math.min(order, 8) * 50}ms` } as CSSProperties;
  return onSelect ? (
    <button type="button" className={cls} style={st} onClick={onSelect} aria-label={label}>
      {body}
    </button>
  ) : (
    <span className={cls} style={st} role="img" aria-label={label}>
      {body}
    </span>
  );
}
