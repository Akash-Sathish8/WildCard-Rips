/**
 * Icons for onboarding and How it works, drawn to match the SF Symbols the iOS code names
 * (SF Symbols are licensed for Apple platforms only).
 */
import { useId, type SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 20, children, viewBox = '0 0 24 24', ...rest }: IconProps) {
  return (
    <svg width={size} height={size} viewBox={viewBox} fill="none" aria-hidden="true" focusable="false" {...rest}>
      {children}
    </svg>
  );
}

/** ellipsis */
export const Ellipsis = (p: IconProps) => (
  <Svg viewBox="0 0 22 6" {...p}>
    <circle cx="3.2" cy="3" r="2.15" fill="currentColor" />
    <circle cx="11" cy="3" r="2.15" fill="currentColor" />
    <circle cx="18.8" cy="3" r="2.15" fill="currentColor" />
  </Svg>
);

/** chevron.left, the navigation bar's back button. */
export const BackChevron = (p: IconProps) => (
  <Svg viewBox="0 0 12 22" {...p}>
    <path d="M10 2 1.8 11 10 20" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

/** chevron.up.chevron.down, the menu picker's trailing mark. */
export const UpDownChevron = (p: IconProps) => (
  <Svg viewBox="0 0 12 20" {...p}>
    <path d="M2 7.2 6 3.2l4 4M2 12.8l4 4 4-4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

/** rectangle.portrait.and.arrow.right */
export const SignOutIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M13.5 5V4.6A1.6 1.6 0 0 0 11.9 3H5.6A1.6 1.6 0 0 0 4 4.6v14.8A1.6 1.6 0 0 0 5.6 21h6.3a1.6 1.6 0 0 0 1.6-1.6V19" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    <path d="M9.5 12h11m-3.5-3.5L20.5 12 17 15.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

/** trash */
export const TrashIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 6.5h16M9.5 6.5V4.8c0-.7.6-1.3 1.3-1.3h2.4c.7 0 1.3.6 1.3 1.3v1.7M6 6.5l.9 12.6c.1 1 .9 1.9 2 1.9h6.2c1 0 1.9-.8 2-1.9L18 6.5M10 10.5v6.5M14 10.5v6.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

/** checkmark.seal.fill */
export function CheckSealFill(p: IconProps) {
  const id = useId();
  const points = Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2;
    const r = i % 2 === 0 ? 10.6 : 9.1;
    return `${(12 + Math.cos(a) * r).toFixed(2)},${(12 + Math.sin(a) * r).toFixed(2)}`;
  }).join(' ');
  return (
    <Svg {...p}>
      <mask id={id}>
        <rect width="24" height="24" fill="#fff" />
        <path d="m7.8 12.3 2.8 2.8 5.6-6" stroke="#000" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </mask>
      <polygon points={points} fill="currentColor" strokeLinejoin="round" stroke="currentColor" strokeWidth="1.4" mask={`url(#${id})`} />
    </Svg>
  );
}

const SHIELD = 'M12 2.6 4.6 5.4v5.8c0 4.7 3.1 8.6 7.4 10.2 4.3-1.6 7.4-5.5 7.4-10.2V5.4Z';

/** checkmark.shield.fill */
export function CheckShieldFill(p: IconProps) {
  const id = useId();
  return (
    <Svg {...p}>
      <mask id={id}>
        <rect width="24" height="24" fill="#fff" />
        <path d="m8.4 12.1 2.5 2.5 4.8-5.2" stroke="#000" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </mask>
      <path d={SHIELD} fill="currentColor" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" mask={`url(#${id})`} />
    </Svg>
  );
}

/** checkmark.shield */
export const CheckShield = (p: IconProps) => (
  <Svg {...p}>
    <path d={SHIELD} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    <path d="m8.6 12.1 2.4 2.4 4.6-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

/** cabinet.fill */
export function CabinetFill(p: IconProps) {
  const id = useId();
  return (
    <Svg {...p}>
      <mask id={id}>
        <rect width="24" height="24" fill="#fff" />
        <path d="M4 12h16" stroke="#000" strokeWidth="1.6" />
        <rect x="9.5" y="7" width="5" height="1.8" rx=".9" fill="#000" />
        <rect x="9.5" y="15.2" width="5" height="1.8" rx=".9" fill="#000" />
      </mask>
      <rect x="4" y="2.5" width="16" height="19" rx="2.6" fill="currentColor" mask={`url(#${id})`} />
    </Svg>
  );
}

/** arrow.uturn.backward.circle.fill */
export function UturnCircleFill(p: IconProps) {
  const id = useId();
  return (
    <Svg {...p}>
      <mask id={id}>
        <rect width="24" height="24" fill="#fff" />
        <path d="M10.3 8.2 7.4 11l2.9 2.8M7.6 11h5.6a3.4 3.4 0 0 1 0 6.8h-1.4" stroke="#000" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </mask>
      <circle cx="12" cy="12" r="10" fill="currentColor" mask={`url(#${id})`} />
    </Svg>
  );
}

/** shippingbox.fill */
export function ShippingBoxFill(p: IconProps) {
  const id = useId();
  return (
    <Svg {...p}>
      <mask id={id}>
        <rect width="24" height="24" fill="#fff" />
        <path d="M3.4 7.6 12 11.8l8.6-4.2M12 11.8v9.4M7.6 5.3l8.7 4.3" stroke="#000" strokeWidth="1.5" strokeLinejoin="round" fill="none" />
      </mask>
      <path d="M12 2.2 20.8 6.6v10.8L12 21.8 3.2 17.4V6.6Z" fill="currentColor" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" mask={`url(#${id})`} />
    </Svg>
  );
}

/** doc.on.doc */
export const CopyIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect x="8" y="7.5" width="11.5" height="14" rx="2.2" stroke="currentColor" strokeWidth="1.7" />
    <path d="M15.5 5V4.7a2.2 2.2 0 0 0-2.2-2.2H6.7a2.2 2.2 0 0 0-2.2 2.2v10.1a2.2 2.2 0 0 0 2.2 2.2H8" stroke="currentColor" strokeWidth="1.7" />
  </Svg>
);

/** checkmark */
export const Checkmark = (p: IconProps) => (
  <Svg {...p}>
    <path d="m5 12.5 4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);
