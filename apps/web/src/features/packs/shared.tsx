/** Small pieces shared by the shelf and the pack page. */
import type { CSSProperties, SVGProps } from 'react';
import type { ItemCard } from '../../api/types';
import { ItemVisual } from '../../art/ItemVisual';
import { stageTint } from '../../art/products/productSpec';
import { alpha as fade, css } from '../../art/color';
import { SecondaryButton } from '../../design/components';
import { OfflineIcon } from '../../design/icons';
import { ShippingBoxIcon } from '../wallet/icons';

/** BottleArt.swift BottleThumb: the bottle on a small dark tile. */
export function BottleThumb({ item, corner = 8, size = 40 }: { item: ItemCard; corner?: number; size?: number }) {
  return (
    <div
      className="pk-thumb"
      style={
        {
          width: size,
          height: size,
          borderRadius: corner,
          '--juice': css(fade(stageTint(item), 0.22)),
        } as CSSProperties
      }
      aria-hidden="true"
    >
      <ItemVisual item={item} className="pk-thumb-visual" />
    </div>
  );
}

/** PacksView.swift's ContentUnavailableView: the load worked but nothing is on sale here (a region with no packs). */
export function NoPacks() {
  return (
    <div className="pk-error pk-empty" role="status">
      <ShippingBoxIcon size={48} strokeWidth={1.3} />
      <h2>No packs in your area yet</h2>
      <p>Check back soon.</p>
    </div>
  );
}

/** PacksView.swift ErrorState: what went wrong, and Try again. */
export function ErrorState({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="pk-error" role="alert">
      <OfflineIcon size={26} />
      <p>{message}</p>
      <SecondaryButton compact onClick={retry}>
        Try again
      </SecondaryButton>
    </div>
  );
}

/** info.circle */
export function InfoIcon({ size = 14, ...rest }: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" {...rest}>
      <circle cx="10" cy="10" r="8.6" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="10" cy="6.1" r="1.15" fill="currentColor" />
      <path d="M8.3 8.9h2.1v5.4M8.2 14.4h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}


/** A plain-language message for a failed load (error.localizedDescription on iOS). */
export function loadMessage(err: unknown): string {
  return err instanceof Error && err.message ? err.message : 'Something went wrong.';
}

/** chevron.backward as the iOS 26 navigation bar draws it (17pt, semibold). */
export function BackChevron() {
  return (
    <svg width="12" height="20" viewBox="0 0 12 20" fill="none" aria-hidden="true" focusable="false">
      <path d="M10.2 1.6 1.9 10l8.3 8.4" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
