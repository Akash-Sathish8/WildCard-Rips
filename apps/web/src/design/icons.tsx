/**
 * Line icons drawn to match the SF Symbols the iOS app uses (same metaphors, weights and
 * optical sizes). SF Symbols themselves are licensed for Apple platforms only, so they can't
 * ship on the web.
 */
import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 20, children, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

/** wallet.bifold */
export const WalletIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H17a2 2 0 0 1 2 2v1" />
    <rect x="3.5" y="7.5" width="17" height="11.5" rx="2.6" />
    <path d="M20.5 11h-4a1.75 1.75 0 0 0 0 3.5h4" />
  </Svg>
);

export const ChevronRight = (p: IconProps) => (
  <Svg {...p} strokeWidth={2.2}>
    <path d="m9.5 6 6 6-6 6" />
  </Svg>
);

export const ChevronLeft = (p: IconProps) => (
  <Svg {...p} strokeWidth={2.2}>
    <path d="m14.5 6-6 6 6 6" />
  </Svg>
);

/** clock */
export const ClockIcon = (p: IconProps) => (
  <Svg {...p} strokeWidth={1.9}>
    <circle cx="12" cy="12" r="8.25" />
    <path d="M12 7.5V12l3 1.75" />
  </Svg>
);

/** bookmark.fill: on the want list */
export const BookmarkIcon = (p: IconProps) => (
  <Svg {...p} fill="currentColor">
    <path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4.5L6 20V5a1 1 0 0 1 1-1Z" />
  </Svg>
);

/** wifi.exclamationmark */
export const OfflineIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 9.5a13.5 13.5 0 0 1 18 0" />
    <path d="M6.2 13a9 9 0 0 1 11.6 0" />
    <path d="M12 17.25v.01" strokeWidth={2.6} />
  </Svg>
);
