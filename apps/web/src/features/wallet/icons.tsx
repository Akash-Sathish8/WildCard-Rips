/**
 * Icons for the wallet and shipping screens, drawn to match the SF Symbols the iOS code names
 * (SF Symbols can't ship on the web). Same 24-unit grid and stroke as src/design/icons.tsx.
 */
import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 20, children, strokeWidth = 1.8, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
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

/** Venmo's mark (a V), white on its blue tile (.wd-option-icon--venmo). */
export const VenmoIcon = ({ size = 20, ...rest }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" {...rest}>
    <path fill="currentColor" d="M18.6 4.2c.6 1 .9 2 .9 3.3 0 4.1-3.5 9.4-6.3 13.1H6.7L4.1 5.1l5.6-.5 1.4 10.9c1.3-2.1 2.8-5.4 2.8-7.7 0-1.2-.2-2.1-.6-2.8z" />
  </svg>
);

/** arrow.down */
export const ArrowDownIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 4v16M5.5 13.5 12 20l6.5-6.5" />
  </Svg>
);

/** arrow.up */
export const ArrowUpIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 20V4M5.5 10.5 12 4l6.5 6.5" />
  </Svg>
);

/** arrow.up.forward */
export const ArrowUpForwardIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6.5 17.5 17.5 6.5M8.5 6.5h9v9" />
  </Svg>
);

/** arrow.uturn.left */
export const ArrowUturnLeftIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M9 14.5 4 9.5l5-5" />
    <path d="M4 9.5h10.5a5.5 5.5 0 0 1 0 11H11" />
  </Svg>
);

/** arrow.uturn.down */
export const ArrowUturnDownIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="m14.5 15-5 5-5-5" />
    <path d="M9.5 20V9.5a5.5 5.5 0 0 1 11 0V13" />
  </Svg>
);

/** square.stack.3d.up (footnote weight, as in the activity rows) */
export const StackIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3.9 19.9 7.6 12 11.3 4.4 7.6z" />
    <path d="m4.4 11.6 7.6 4.2 7.9-4.2" />
    <path d="m4.4 16.5 7.6 4.2 7.9-4.2" />
  </Svg>
);

/** circle */
export const CircleIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8" />
  </Svg>
);

/** shippingbox */
export const ShippingBoxIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 2.75 20.25 7v10L12 21.25 3.75 17V7z" />
    <path d="M3.75 7 12 11.25 20.25 7M12 11.25v10M7.9 4.9l8.25 4.25" />
  </Svg>
);

/** shippingbox.fill */
export const ShippingBoxFillIcon = (p: IconProps) => (
  <Svg {...p} stroke="none" fill="currentColor">
    <path d="M11.3 2.2a1.5 1.5 0 0 1 1.4 0l2.4 1.24L7.2 7.6 4.5 6.2zM8.8 8.43l7.9-4.17 2.8 1.45L11.62 9.9z" />
    <path d="M3.5 7.5 11 11.38V21.6l-6.7-3.47A1.5 1.5 0 0 1 3.5 16.8zM13 21.6V11.38l7.5-3.88v9.3a1.5 1.5 0 0 1-.8 1.33z" />
  </Svg>
);

/** building.columns */
export const BankIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.5 9 12 4l8.5 5zM5 19.5h14M3.5 21h17" />
    <path d="M6.5 11v6.5M10 11v6.5M14 11v6.5M17.5 11v6.5" />
  </Svg>
);

/** exclamationmark.circle.fill */
export const ExclamationCircleIcon = (p: IconProps) => (
  <Svg {...p} stroke="none" fill="currentColor">
    <path
      fillRule="evenodd"
      d="M12 2.5a9.5 9.5 0 1 1 0 19 9.5 9.5 0 0 1 0-19zm0 4.5a1.1 1.1 0 0 0-1.1 1.15l.25 5.6a.85.85 0 0 0 1.7 0l.25-5.6A1.1 1.1 0 0 0 12 7zm0 8.4a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4z"
    />
  </Svg>
);

/** chevron.left (nav back) */
export const BackIcon = (p: IconProps) => (
  <Svg {...p} strokeWidth={2.2}>
    <path d="m14.5 5.5-6.5 6.5 6.5 6.5" />
  </Svg>
);
