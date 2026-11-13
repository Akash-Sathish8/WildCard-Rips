/**
 * The shelves: every bottle you own, four to a shelf on phones (six to eight on wide screens). The
 * wall gains a shelf as the collection grows, and scrolls with the page. Port of ShelfScene.swift.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import type { PullView } from '../../api/types';
import { ItemVisual } from '../../art/ItemVisual';
import { cents, formatMoney } from '../../lib/money';
import { RARITY_LABEL } from '../../lib/rarity';
import { ShelfBoard, type ShelfPalette } from './ShelfArt';
import { bottleScale, shelfCount, shelves, sizeMl, type ShelfMetrics } from './shelfLayout';

const FILL: CSSProperties = { width: '100%', height: '100%' };

export function CollectionShelves({
  pulls,
  loaded,
  metrics,
  palette,
  dark,
  onSelect,
}: {
  pulls: PullView[];
  /** False until the first load lands; the shelves stand empty meanwhile. */
  loaded: boolean;
  metrics: ShelfMetrics;
  palette: ShelfPalette;
  dark: boolean;
  onSelect: (pull: PullView) => void;
}) {
  // Bottles on the first shelves rise into place once, the first time they show.
  const [appeared, setAppeared] = useState(false);
  useEffect(() => {
    if (pulls.length > 0) setAppeared(true);
  }, [pulls.length]);

  const per = metrics.perShelf;
  const rows = shelves(pulls, per);
  const count = shelfCount(pulls.length, per);
  return (
    <div className="shelves" style={{ width: metrics.width }}>
      {Array.from({ length: count }, (_, index) => (
        <ShelfRow
          key={index}
          pulls={rows[index] ?? []}
          index={index}
          metrics={metrics}
          palette={palette}
          dark={dark}
          visible={index > 1 || appeared}
          onSelect={onSelect}
        >
          {index === 0 && (
            <div className="shelves-status" style={{ height: metrics.bay }}>
              {!loaded ? (
                <span className="spinner shelves-spinner" aria-label="Loading" />
              ) : pulls.length === 0 ? (
                <p className="t-subheadline">Bottles you keep stand here.</p>
              ) : null}
            </div>
          )}
        </ShelfRow>
      ))}
    </div>
  );
}

/** One shelf, the wall above it, and the bottles standing on it. */
function ShelfRow({
  pulls,
  index,
  metrics: m,
  palette,
  dark,
  visible,
  onSelect,
  children,
}: {
  pulls: PullView[];
  index: number;
  metrics: ShelfMetrics;
  palette: ShelfPalette;
  dark: boolean;
  visible: boolean;
  onSelect: (pull: PullView) => void;
  children?: ReactNode;
}) {
  return (
    <div className="shelf-row" style={{ width: m.width, height: m.rowHeight }}>
      {dark && (
        // Display light: the wall behind the bottles glows, warmest at the board.
        <div
          className="shelf-glow"
          style={{ left: m.inset, width: m.shelfWidth, height: m.bay, '--glow-r': `${m.shelfWidth * 0.62}px` } as CSSProperties}
          aria-hidden="true"
        />
      )}
      <ShelfBoard metrics={m} palette={palette} seed={index * 7} top={m.bay} />
      {/* Reflections stop at the board's front edge. */}
      <div className="shelf-bottles" style={{ height: m.bay + m.topDepth }}>
        {pulls.map((pull, place) => {
          const scale = bottleScale(sizeMl(pull.item.facts));
          const w = m.bottleWidth(scale);
          const h = m.height(scale);
          const c = m.center(place, scale);
          return (
            <ShelfBottle
              key={pull.id}
              pull={pull}
              palette={palette}
              visible={visible}
              order={index * m.perShelf + place}
              style={{ left: c.x - w / 2, top: c.y - h / 2, width: w, height: h }}
              onSelect={onSelect}
            />
          );
        })}
      </div>
      {children}
    </div>
  );
}

/** A bottle standing on a shelf. Tap it for its page. */
function ShelfBottle({
  pull,
  palette,
  visible,
  order,
  style,
  onSelect,
}: {
  pull: PullView;
  palette: ShelfPalette;
  visible: boolean;
  order: number;
  style: CSSProperties;
  onSelect: (pull: PullView) => void;
}) {
  return (
    <button
      type="button"
      className={`shelf-bottle ${visible ? 'is-visible' : ''}`}
      style={{ ...style, '--contact': palette.contact, '--enter-delay': `${order * 50}ms` } as CSSProperties}
      onClick={() => onSelect(pull)}
      aria-label={`${pull.item.title}, ${formatMoney(cents(pull.item.fmvCents))}, ${RARITY_LABEL[pull.rarity]}`}
    >
      {/* Where the glass meets the wood. */}
      <span className="shelf-contact" aria-hidden="true" />
      <span className="shelf-visual">
        <ItemVisual item={pull.item} reflection={palette.reflection} drawnWhileLoading={false} style={FILL} />
      </span>
    </button>
  );
}
