/**
 * The vanity look's pack art (For Her; VanityShelf / VanityMirror on iOS). The shelf shows each
 * pack as its best bottle standing on a mirrored glass shelf, the pack page as that bottle in an
 * oval vanity mirror. No box: the bottle is the pack.
 */
import type { CSSProperties } from 'react';
import type { ItemCard, PackDetail, PackSummary } from '../../api/types';
import { ItemVisual } from '../../art/ItemVisual';
import { cents, formatMoney } from '../../lib/money';
import { tierName, tierNumeral } from './theme';
import './vanity.css';

/** How much of the bottle the glass gives back under it. */
const REFLECTION = 0.3;

/** The pack's face on its own: its most valuable bottle. */
function packFront(pack: Pick<PackSummary, 'topItems'>): ItemCard | null {
  return pack.topItems[0] ?? null;
}

/** One bottle, whatever its size: the 8 ml and the 100 ml of a perfume are the same product. */
const productKey = (item: ItemCard) => `${item.display.brand ?? ''}|${item.display.name}`.toLowerCase();

/**
 * Each pack's featured bottle on a shelf (Vanity.featured on iOS), so no two packs lead with the
 * same one: cheapest first, each pack takes its most valuable bottle a cheaper pack hasn't taken;
 * if every one is taken, its most valuable. Keyed by pack id.
 */
export function featuredBottles(packs: readonly Pick<PackSummary, 'id' | 'priceCents' | 'topItems'>[]): Map<string, ItemCard | null> {
  const byPrice = [...packs].sort((a, b) => {
    const d = BigInt(a.priceCents) - BigInt(b.priceCents);
    return d < 0n ? -1 : d > 0n ? 1 : 0;
  });
  const used = new Set<string>();
  const out = new Map<string, ItemCard | null>();
  for (const p of byPrice) {
    const pick = p.topItems.find((i) => !used.has(productKey(i))) ?? p.topItems[0] ?? null;
    if (pick) used.add(productKey(pick));
    out.set(p.id, pick);
  }
  return out;
}

/**
 * The shelf's geometry for a carousel `width` wide: the bottle's height, where it stands (the
 * shelf's top edge, `plank`, from the top), and the whole stage's height with the glass under it.
 */
export function vanityGeometry(width: number, wide: boolean): { bottle: number; top: number; plank: number; height: number } {
  // Wide screens: a quarter of the row, but short windows (a phone on its side) keep the shelf in view.
  const short = Math.max(150, window.innerHeight * 0.32);
  const bottle = Math.round(wide ? Math.min(280, width * 0.24, short) : Math.min(210, width * 0.5));
  const top = wide ? 32 : 22;
  const plank = top + bottle;
  return { bottle, top, plank, height: plank + Math.round(bottle * 0.33) };
}

/** Behind the bottles: the light on the middle one and the glass shelf they stand on. */
export function VanityShelfBack() {
  return (
    <>
      <div className="vn-spot" aria-hidden="true" />
      <div className="vn-plank" aria-hidden="true" />
    </>
  );
}

/**
 * One pack on the shelf: its bottle standing on the glass (and given back by it), with the tap
 * target over the bottle. `width` is the room the bottle has; it stands at the slot's middle.
 */
export function VanitySlot({
  pack,
  front,
  width,
  bottle,
  top,
  middle,
  onClick,
}: {
  pack: PackSummary;
  /** Its featured bottle (featuredBottles). */
  front: ItemCard | null;
  width: number;
  bottle: number;
  top: number;
  middle: boolean;
  onClick: () => void;
}) {
  const place: CSSProperties = { top, height: bottle, width, left: `calc(50% - ${width / 2}px)` };
  return (
    <>
      <div className="vn-bottle" style={place} data-paused={pack.status === 'paused' || undefined} aria-hidden="true">
        {front ? <ItemVisual item={front} reflection={REFLECTION} style={{ position: 'absolute', inset: 0 }} /> : null}
      </div>
      <button
        type="button"
        className="pk-box-btn vn-bottle-btn"
        style={place}
        tabIndex={middle ? 0 : -1}
        aria-label={`${pack.name}, ${formatMoney(cents(pack.priceCents))}${pack.status === 'paused' ? ', restocking' : ''}`}
        aria-description={middle ? 'Opens the pack' : 'Shows this pack'}
        onClick={onClick}
      />
    </>
  );
}

/** The pack page's hero: the best bottle standing in an oval vanity mirror, the tier on a badge. */
export function VanityMirror({ detail, front: shown }: { detail: PackDetail; front?: ItemCard | null }) {
  const front = shown ?? packFront(detail);
  return (
    <div className="pk-hero vn-hero">
      <div className="vn-mirror" role="img" aria-label={`${detail.name} pack`}>
        <div className="vn-glass">
          <span className="vn-streak" aria-hidden="true" />
          {front ? (
            <div className="vn-mirror-bottle">
              <ItemVisual item={front} style={{ position: 'absolute', inset: 0 }} />
            </div>
          ) : null}
        </div>
        <span className="vn-badge" aria-hidden="true">
          {tierName(detail.tier)} · {tierNumeral(detail.tier)}
        </span>
      </div>
    </div>
  );
}
