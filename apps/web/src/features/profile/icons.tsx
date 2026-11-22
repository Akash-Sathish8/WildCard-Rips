/**
 * Line icons for Profile and Provable Odds, drawn to match the SF Symbols the iOS code names
 * (SF Symbols are licensed for Apple platforms only). Each is sized to the symbol's measured
 * bounds at the size iOS draws it in a List row, so rows line up the same way.
 */
import type { ReactNode, SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function make(w: number, h: number, children: ReactNode, strokeWidth = 1.5) {
  return function Icon({ size, ...rest }: IconProps) {
    const scale = size ? size / Math.max(w, h) : 1;
    return (
      <svg
        width={w * scale}
        height={h * scale}
        viewBox={`0 0 ${w} ${h}`}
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
  };
}

/** at */
export const AtIcon = make(
  23,
  23,
  <>
    <circle cx="11.5" cy="11.5" r="4.6" />
    <path d="M16.1 7.6v5.3c0 1.9 1.3 3.1 2.8 3.1 2.1 0 3.1-2.1 3.1-4.6C22 5.6 17.4 1 11.5 1S1 5.6 1 11.5 5.6 22 11.5 22c2 0 3.6-.4 5-1.2" />
  </>,
);

/** person.2 */
export const PeopleIcon = make(
  30,
  20,
  <>
    <circle cx="8.4" cy="5.6" r="3.9" />
    <path d="M10.9 18.9H2.2c-.8 0-1.3-.4-1.3-1.1 0-2.9 3.1-5.6 7.5-5.6 1.4 0 2.6.3 3.6.7" />
    <circle cx="19.6" cy="5.1" r="4.3" />
    <path d="M12.6 18.9c-.9 0-1.4-.4-1.4-1.2 0-3 3.4-6.2 8.4-6.2s8.4 3.2 8.4 6.2c0 .8-.5 1.2-1.4 1.2z" />
  </>,
);

/** speaker.wave.2 */
export const SpeakerIcon = make(
  24,
  19,
  <>
    <path d="M1.2 6.6h3.6L10.9 1.4c.4-.3.9 0 .9.4v15.4c0 .5-.5.7-.9.4L4.8 12.4H1.2z" />
    <path d="M15.6 6.4c.8.9 1.2 1.9 1.2 3.1s-.4 2.2-1.2 3.1" />
    <path d="M19.4 3.4c1.7 1.7 2.6 3.8 2.6 6.1s-.9 4.4-2.6 6.1" />
  </>,
);

/** iphone.radiowaves.left.and.right */
export const HapticsIcon = make(
  34,
  23,
  <>
    <rect x="12.2" y="1" width="9.6" height="21" rx="2.2" fill="currentColor" fillOpacity="0.3" />
    <path d="M15.3 3.4h3.4" />
    <path d="M15 19.8h4" />
    <path d="M8.6 6.4c-.9 1.4-1.4 3.2-1.4 5.1s.5 3.7 1.4 5.1" opacity="0.5" />
    <path d="M4.6 4c-1.5 2.2-2.4 4.8-2.4 7.5S3.1 16.8 4.6 19" opacity="0.5" />
    <path d="M25.4 6.4c.9 1.4 1.4 3.2 1.4 5.1s-.5 3.7-1.4 5.1" opacity="0.5" />
    <path d="M29.4 4c1.5 2.2 2.4 4.8 2.4 7.5s-.9 5.3-2.4 7.5" opacity="0.5" />
  </>,
);

/** sparkles.rectangle.stack */
export const SparklesStackIcon = make(
  23,
  24,
  <>
    <path d="M4.8 1h13.4" />
    <path d="M3.4 3.9h16.2" />
    <rect x="1" y="7" width="21" height="16" rx="2.4" />
    <path d="M13.2 10.2c.3 2.4 1.3 3.4 3.7 3.7-2.4.3-3.4 1.3-3.7 3.7-.3-2.4-1.3-3.4-3.7-3.7 2.4-.3 3.4-1.3 3.7-3.7z" fill="currentColor" strokeWidth="0.8" />
    <path d="M7.4 16.4c.2 1.2.6 1.6 1.8 1.8-1.2.2-1.6.6-1.8 1.8-.2-1.2-.6-1.6-1.8-1.8 1.2-.2 1.6-.6 1.8-1.8z" fill="currentColor" strokeWidth="0.6" />
  </>,
);

/** checkmark.shield */
export const ShieldCheckIcon = make(
  18,
  22,
  <>
    <path d="M9 1 1.4 4.1v6.2c0 5.4 3.3 9 7.6 10.7 4.3-1.7 7.6-5.3 7.6-10.7V4.1z" />
    <path d="m5.4 11.2 2.6 3 4.7-6.3" />
  </>,
);

/** mappin.and.ellipse */
export const MapPinIcon = make(
  20,
  23,
  <>
    <circle cx="10" cy="4.2" r="3.2" fill="currentColor" />
    <path d="M10 7.4v9.4" />
    <path d="M6.6 15.4C3.2 16 1 17.2 1 18.6 1 20.5 5 22 10 22s9-1.5 9-3.4c0-1.4-2.2-2.6-5.6-3.2" />
  </>,
);

/** shippingbox */
export const BoxIcon = make(
  22,
  24,
  <>
    <path d="M11 1.2 1.4 6.3v11.4l9.6 5.1 9.6-5.1V6.3z" />
    <path d="M1.4 6.3 11 11.5l9.6-5.2" />
    <path d="M11 11.5v11.3" />
    <path d="m6.2 3.8 9.6 5.1" />
  </>,
);

/** questionmark.circle */
export const HelpIcon = make(
  22,
  22,
  <>
    <circle cx="11" cy="11" r="10" />
    <path d="M8.2 8.4c0-1.6 1.2-2.8 2.9-2.8s2.9 1.1 2.9 2.6c0 1.2-.7 1.8-1.6 2.4-.9.6-1.3 1.1-1.3 2.1v.4" />
    <circle cx="11" cy="16.2" r="0.6" fill="currentColor" />
  </>,
);

/** hand.raised */
export const HandIcon = make(
  20,
  23,
  <>
    <path d="M6.4 11V3.6c0-.9.6-1.5 1.4-1.5s1.4.6 1.4 1.5V10" />
    <path d="M9.2 10V2.5c0-.9.6-1.5 1.4-1.5S12 1.6 12 2.5V10" />
    <path d="M12 10V3.8c0-.9.6-1.5 1.4-1.5s1.4.6 1.4 1.5V12" />
    <path d="M14.8 12V6.6c0-.9.6-1.5 1.4-1.5s1.4.6 1.4 1.5v7.6c0 4.8-3 7.8-7.2 7.8-3 0-5-1.4-6.6-4.3L1.6 13.6c-.4-.8-.2-1.6.5-2 .7-.4 1.5-.2 2 .5l2.3 3.3V5.6" />
  </>,
);

/** doc.text */
export const DocTextIcon = make(
  18,
  23,
  <>
    <path d="M3.4 1h7.4L17 7.2v12.4c0 1.4-1 2.4-2.4 2.4H3.4C2 22 1 21 1 19.6V3.4C1 2 2 1 3.4 1z" />
    <path d="M10.6 1.2v4.6c0 .9.6 1.5 1.5 1.5h4.7" />
    <path d="M5 12h8M5 15.4h8M5 18.6h5" />
  </>,
);

/** doc.on.doc (copy) */
export const CopyIcon = make(
  13,
  15,
  <>
    <path d="M4.2 3.4V2.3c0-.8.5-1.3 1.3-1.3h3.4l3.1 3.2v5.6c0 .8-.5 1.3-1.3 1.3h-1" />
    <path d="M8.6 1.2v2.4c0 .4.3.7.7.7h2.5" />
    <path d="M1.9 4.4h3.4l3.1 3.2v5.1c0 .8-.5 1.3-1.3 1.3H1.9c-.8 0-1.3-.5-1.3-1.3V5.7c0-.8.5-1.3 1.3-1.3z" />
  </>,
  1.15,
);

/** checkmark */
export const CheckmarkIcon = make(14, 14, <path d="m1.5 7.6 3.6 4.1 7.4-9.4" />, 1.9);

/** checkmark.circle.fill */
export const CheckCircleFillIcon = ({ size = 18, ...rest }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" focusable="false" {...rest}>
    <circle cx="10" cy="10" r="9.6" fill="currentColor" />
    <path d="m5.9 10.3 2.8 3.1 5.4-6.7" fill="none" stroke="var(--icon-knockout, #fff)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** xmark.octagon.fill */
export const XOctagonFillIcon = ({ size = 18, ...rest }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" focusable="false" {...rest}>
    <path d="M6.3.6h7.4c.5 0 1 .2 1.3.6l4.4 4.4c.4.4.6.8.6 1.3v7.4c0 .5-.2 1-.6 1.3L15 19.9c-.4.4-.8.6-1.3.6H6.3c-.5 0-1-.2-1.3-.6L.6 15.5c-.4-.4-.6-.8-.6-1.3V6.8c0-.5.2-1 .6-1.3L5 1.1c.4-.4.8-.6 1.3-.6z" fill="currentColor" />
    <path d="m7 7 6 6M13 7l-6 6" stroke="var(--icon-knockout, #fff)" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

/** minus.circle.fill: a check that couldn't run (not a failure). */
export const MinusCircleFillIcon = ({ size = 18, ...rest }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" focusable="false" {...rest}>
    <circle cx="10" cy="10" r="9.6" fill="currentColor" />
    <path d="M5.8 10h8.4" stroke="var(--icon-knockout, #fff)" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

/** lock */
export const LockIcon = make(
  16,
  22,
  <>
    <rect x="1" y="9.6" width="14" height="11.4" rx="2.2" />
    <path d="M3.6 9.6V6a4.4 4.4 0 0 1 8.8 0v3.6" />
  </>,
);

/** chevron.forward, the list's disclosure arrow (body semibold, small). */
export const DisclosureIcon = make(8, 13, <path d="m1.5 1.6 5.1 4.9-5.1 4.9" />, 2);

/** chevron.backward in the navigation bar's back button. */
export const BackIcon = make(12, 21, <path d="M10.4 1.4 1.6 10.5l8.8 9.1" />, 2.4);

/** arrow.triangle.2.circlepath: reveal the seed and start a new one. */
export const RotateSeedIcon = make(
  22,
  20,
  <>
    <path d="M3.2 8.4A8 8 0 0 1 17.4 5.2" />
    <path d="m17.9 1.6-.4 3.8-3.8-.4" />
    <path d="M18.8 11.6A8 8 0 0 1 4.6 14.8" />
    <path d="m4.1 18.4.4-3.8 3.8.4" />
  </>,
  1.7,
);
