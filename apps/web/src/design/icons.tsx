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

/** square.stack.3d.up (Packs tab) */
export const PacksIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3.5 20 8l-8 4.5L4 8z" />
    <path d="m4 12 8 4.5 8-4.5" />
    <path d="m4 16 8 4.5 8-4.5" />
  </Svg>
);

/** cabinet (Collection tab) */
export const CollectionIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect x="4" y="3.5" width="16" height="17" rx="2.4" />
    <path d="M4 12h16" />
    <path d="M10.5 7.75h3M10.5 16.25h3" />
  </Svg>
);

/** person.crop.circle (Profile tab) */
export const ProfileIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.75" />
    <circle cx="12" cy="10" r="3.1" />
    <path d="M6.4 18.3c1.3-2.1 3.3-3.2 5.6-3.2s4.3 1.1 5.6 3.2" />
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

export const CloseIcon = (p: IconProps) => (
  <Svg {...p} strokeWidth={2.2}>
    <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
  </Svg>
);

/** clock */
export const ClockIcon = (p: IconProps) => (
  <Svg {...p} strokeWidth={1.9}>
    <circle cx="12" cy="12" r="8.25" />
    <path d="M12 7.5V12l3 1.75" />
  </Svg>
);

export const CheckIcon = (p: IconProps) => (
  <Svg {...p} strokeWidth={2.2}>
    <path d="m5.5 12.5 4.25 4.25L18.5 7.5" />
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
