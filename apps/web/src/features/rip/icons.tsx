/**
 * Icons for the rip, drawn to match the SF Symbols RipView and DecisionPanel name (SF Symbols
 * can't ship on the web). 24×24 grid, like src/design/icons.tsx.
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

/** xmark, semibold */
export const XMark = (p: IconProps) => (
  <Svg {...p} strokeWidth={2.1}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Svg>
);

/** checkmark.shield */
export const CheckShield = (p: IconProps) => (
  <Svg {...p} strokeWidth={1.9}>
    <path d="M12 3.2 5 5.8v5.6c0 4.3 2.9 7.6 7 9.4 4.1-1.8 7-5.1 7-9.4V5.8L12 3.2Z" />
    <path d="m8.9 12.1 2.2 2.2 4-4.3" />
  </Svg>
);

/** cabinet: two doors, two knobs, little feet */
export const Cabinet = (p: IconProps) => (
  <Svg {...p} strokeWidth={1.7}>
    <rect x="5" y="2.6" width="14" height="17.2" rx="1.8" />
    <path d="M12 2.6v17.2M10.1 11.2v.01M13.9 11.2v.01M7.4 19.8v1.6M16.6 19.8v1.6" />
  </Svg>
);

/** shippingbox */
export const ShippingBox = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3 4 7v10l8 4 8-4V7l-8-4Z" />
    <path d="m4 7 8 4 8-4M12 11v10M8 5l8 4" />
  </Svg>
);

/** exclamationmark.circle.fill */
export const ExclamationCircle = (p: IconProps) => (
  <Svg {...p} stroke="none" fill="currentColor">
    <path d="M12 2.5a9.5 9.5 0 1 1 0 19 9.5 9.5 0 0 1 0-19Zm0 4.6a1.1 1.1 0 0 0-1.1 1.15l.2 5.3a.9.9 0 0 0 1.8 0l.2-5.3A1.1 1.1 0 0 0 12 7.1Zm0 8.4a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Z" />
  </Svg>
);

/** wallet.bifold (the balance pill on the stage) */
export const Wallet = (p: IconProps) => (
  <Svg {...p} strokeWidth={1.5}>
    <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H17a2 2 0 0 1 2 2v1" />
    <rect x="3.5" y="7.5" width="17" height="11.5" rx="2.6" />
    <path d="M20.5 11h-4a1.75 1.75 0 0 0 0 3.5h4" />
  </Svg>
);
