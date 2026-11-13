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

/** cabinet.fill */
export const CabinetFill = (p: IconProps) => (
  <Svg {...p} stroke="none" fill="currentColor">
    <path d="M6.7 3h10.6A2.7 2.7 0 0 1 20 5.7v5.55H4V5.7A2.7 2.7 0 0 1 6.7 3Zm3.5 4a.8.8 0 0 0 0 1.6h3.6a.8.8 0 0 0 0-1.6h-3.6ZM4 12.75h16v5.55A2.7 2.7 0 0 1 17.3 21H6.7A2.7 2.7 0 0 1 4 18.3v-5.55Zm6.2 2.65a.8.8 0 0 0 0 1.6h3.6a.8.8 0 0 0 0-1.6h-3.6Z" />
  </Svg>
);

/** shippingbox */
export const ShippingBox = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3 4 7v10l8 4 8-4V7l-8-4Z" />
    <path d="m4 7 8 4 8-4M12 11v10M8 5l8 4" />
  </Svg>
);

/** shippingbox.fill */
export const ShippingBoxFill = (p: IconProps) => (
  <Svg {...p} stroke="none" fill="currentColor">
    <path d="M11.3 2.2a1.6 1.6 0 0 1 1.4 0l2.2 1.1-8.1 4.1L4.4 6.3l6.9-4.1ZM16.6 4.1l3 1.5c.2.1.3.2.4.3l-8 4.1-2.8-1.4 7.4-4.5ZM3.6 7.6l7.6 3.8v10.4l-6.7-3.4A1.6 1.6 0 0 1 3.6 17V7.6Zm16.8 0V17c0 .6-.3 1.1-.9 1.4l-6.7 3.4V11.4l7.6-3.8Z" />
  </Svg>
);

/** checkmark, bold */
export const Checkmark = (p: IconProps) => (
  <Svg {...p} strokeWidth={2.8}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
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
