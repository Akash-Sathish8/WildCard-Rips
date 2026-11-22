/** Icons for the collection screens, drawn to match the SF Symbols the iOS code names. */
import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement>;

/** person.2, as the Collection toolbar shows it (30 × 20 pt). */
export const PeopleIcon = (p: P) => (
  <svg width={30} height={20} viewBox="0 0 30 20" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...p}>
    <ellipse cx="20.1" cy="4.85" rx="3.95" ry="3.85" />
    <path d="M12.9 18.6h15.1a.8.8 0 0 0 .8-.8c0-3.3-3.6-5.6-8.35-5.6s-8.35 2.3-8.35 5.6a.8.8 0 0 0 .8.8z" />
    <ellipse cx="8.2" cy="5.6" rx="2.85" ry="3.4" />
    <path d="M9.3 18.6H1.7a.8.8 0 0 1-.8-.8c0-2.9 2.6-5 5.8-5 1.7 0 3.2.5 4.3 1.3" />
  </svg>
);

/** chevron.left, a navigation bar's back button. */
export const BackIcon = (p: P) => (
  <svg width={13} height={22} viewBox="0 0 13 22" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...p}>
    <path d="M10.5 2 1.7 11l8.8 9" />
  </svg>
);

/** ellipsis, a toolbar's More menu. */
export const MoreIcon = (p: P) => (
  <svg width={22} height={6} viewBox="0 0 22 6" fill="currentColor" aria-hidden="true" focusable="false" {...p}>
    <circle cx="3" cy="3" r="2.1" />
    <circle cx="11" cy="3" r="2.1" />
    <circle cx="19" cy="3" r="2.1" />
  </svg>
);

/** flag */
export const FlagIcon = (p: P) => (
  <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...p}>
    <path d="M5 21V4m0 0c4-2.5 7 2.5 14 0v10c-7 2.5-10-2.5-14 0" />
  </svg>
);

/** checkmark.circle.fill */
export const CheckCircleIcon = (p: P) => (
  <svg width={15} height={15} viewBox="0 0 20 20" aria-hidden="true" focusable="false" {...p}>
    <circle cx="10" cy="10" r="9.5" fill="currentColor" />
    <path d="m6 10.3 2.7 2.7L14.2 7.4" fill="none" stroke="var(--background)" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** exclamationmark.circle.fill */
export const AlertCircleIcon = (p: P) => (
  <svg width={15} height={15} viewBox="0 0 20 20" aria-hidden="true" focusable="false" {...p}>
    <circle cx="10" cy="10" r="9.5" fill="currentColor" />
    <path d="M10 5.2v6" stroke="var(--background)" strokeWidth={2} strokeLinecap="round" />
    <circle cx="10" cy="14.4" r="1.2" fill="var(--background)" />
  </svg>
);

/** person.crop.circle.badge.questionmark (filled, as ContentUnavailableView shows it), 57 × 48 pt. */
export const UnknownPersonIcon = (p: P) => (
  <svg width={57} height={48} viewBox="0 0 57 48" aria-hidden="true" focusable="false" {...p}>
    <defs>
      <clipPath id="unknown-person-disc">
        <circle cx="33" cy="24" r="21.5" />
      </clipPath>
    </defs>
    <circle cx="33" cy="24" r="22.2" fill="none" stroke="currentColor" strokeWidth="3.4" />
    <g clipPath="url(#unknown-person-disc)" fill="currentColor">
      <circle cx="34" cy="18.5" r="7.6" />
      <path d="M15 48c1.5-9.5 9.4-16 19-16s17.5 6.5 19 16z" />
    </g>
    <circle cx="13" cy="36" r="13" fill="var(--background)" />
    <circle cx="13" cy="36" r="10.6" fill="currentColor" />
    <path d="M9.6 32.8a3.5 3.5 0 1 1 4.9 3.2c-.9.4-1.5 1.1-1.5 2.1v.6" fill="none" stroke="var(--background)" strokeWidth="2.4" strokeLinecap="round" />
    <circle cx="13" cy="42.3" r="1.5" fill="var(--background)" />
  </svg>
);

/** wallet.bifold at the toolbar's size (21 × 18 pt). */
export const WalletBifoldIcon = (p: P) => (
  <svg width={21} height={18} viewBox="0 0 21 18" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...p}>
    <path d="M2.4 5.2 13 1.5a1.3 1.3 0 0 1 1.7 1.2v1.9" />
    <rect x="1.1" y="4.7" width="16.6" height="12.2" rx="2.6" />
    <rect x="13.2" y="8.2" width="6.9" height="5.2" rx="2.6" fill="var(--glass-fill, var(--surface))" />
    <circle cx="16.3" cy="10.8" r="0.9" fill="currentColor" stroke="none" />
  </svg>
);

/** arkit: a cube in brackets, the AR button (Collection toolbar). */
export const ARIcon = (p: P) => (
  <svg width={22} height={22} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...p}>
    <path d="M1.5 6V3.2a1.7 1.7 0 0 1 1.7-1.7H6M16 1.5h2.8a1.7 1.7 0 0 1 1.7 1.7V6M20.5 16v2.8a1.7 1.7 0 0 1-1.7 1.7H16M6 20.5H3.2a1.7 1.7 0 0 1-1.7-1.7V16" />
    <path d="m11 5.6 4.7 2.7v5.4L11 16.4l-4.7-2.7V8.3z" />
    <path d="M6.3 8.3 11 11l4.7-2.7M11 11v5.4" />
  </svg>
);

/** magnifyingglass: Find a collector. */
export const SearchIcon = (p: P) => (
  <svg width={21} height={21} viewBox="0 0 21 21" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...p}>
    <circle cx="8.8" cy="8.8" r="6.9" />
    <path d="m13.9 13.9 5.4 5.4" />
  </svg>
);

/** square.and.arrow.up: Share your shelves. */
export const ShareIcon = (p: P) => (
  <svg width={15} height={19} viewBox="0 0 15 19" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...p}>
    <path d="M7.5 11.6V1.3M4.2 4.4l3.3-3.2 3.3 3.2" />
    <path d="M5 7.2H3a1.9 1.9 0 0 0-1.9 1.9v6.8A1.9 1.9 0 0 0 3 17.8h9a1.9 1.9 0 0 0 1.9-1.9V9.1A1.9 1.9 0 0 0 12 7.2h-2" />
  </svg>
);
