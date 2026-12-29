/**
 * OWNER: art. One item, large, to turn and open by hand: the item's sheet in the collection and the
 * open item in a pack. Its still first, the live model in its place as soon as it is ready. Give it a
 * height; it is as wide as what holds it.
 */
import { useMemo, useState } from 'react';
import type { ItemCard } from '../api/types';
import { alpha, css, WHITE } from './color';
import { ItemVisual, type LiveRoom } from './ItemVisual';
import { cx, useSize } from './images';
import { stageTint } from './products/productSpec';
import './art.css';

/** The item's own box, in the middle; round it, room for a cap or a wallet's cover. */
const BOX = { x: 0.2, top: 0.14, bottom: 0.12 };
const ROOM: LiveRoom = { x: BOX.x / (1 - 2 * BOX.x), top: BOX.top / (1 - BOX.top - BOX.bottom), bottom: BOX.bottom / (1 - BOX.top - BOX.bottom) };

export function ItemStage({ item, badge, className }: { item: ItemCard; badge?: string | null; className?: string }) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const [hint, setHint] = useState('');
  const tint = useMemo(() => stageTint(item), [item]);
  return (
    <div
      ref={ref}
      className={cx('item-stage', className)}
      style={{
        background: [
          `radial-gradient(closest-side at 50% 60%, ${css(alpha(tint, 0.26))}, ${css(alpha(tint, 0))})`,
          // A neutral pool of light under the item, so a black bottle or bag never sinks into the stage.
          `radial-gradient(closest-side at 50% 58%, ${css(alpha(WHITE, 0.14))}, ${css(alpha(WHITE, 0))})`,
          'linear-gradient(#1C1C20, #0C0C0E)',
        ].join(', '),
      }}
    >
      {w > 0 ? <ItemVisual item={item} live={ROOM} onHint={setHint} style={{ position: 'absolute', left: w * BOX.x, right: w * BOX.x, top: h * BOX.top, bottom: h * BOX.bottom }} /> : null}
      {badge ? <span className="item-stage-badge">{badge}</span> : null}
      <span className="item-stage-hint" data-on={!!hint || undefined} aria-hidden="true">
        {hint}
      </span>
    </div>
  );
}
