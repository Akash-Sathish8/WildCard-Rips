/**
 * The tab bar's filled glyphs, drawn to match the SF Symbols iOS shows there (tab bars use the
 * `.fill` variants): square.stack.3d.up.fill, cabinet.fill, wallet.bifold.fill,
 * person.crop.circle.fill. SF Symbols themselves may not ship on the web.
 */
type P = { size?: number };

export const PacksTabIcon = ({ size = 28 }: P) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true" focusable="false">
    <g transform="translate(14 14) scale(1.15) translate(-14 -14)">
    <path fill="currentColor" d="M14 3.2 24.6 8.9 14 14.6 3.4 8.9Z" />
    <path fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" d="m4 13.6 10 5.4 10-5.4M4 18.4l10 5.4 10-5.4" />
    </g>
  </svg>
);

export const CollectionTabIcon = ({ size = 28 }: P) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true" focusable="false">
    <g transform="translate(14 14) scale(1.15) translate(-14 -14)">
    <path
      fill="currentColor"
      fillRule="evenodd"
      d="M7.6 2.6h5.6v21.2H8.9c-1.5 0-2.5-1-2.5-2.5V3.9c0-.8.5-1.3 1.2-1.3Zm7.2 0h5.6c.7 0 1.2.5 1.2 1.3v17.4c0 1.5-1 2.5-2.5 2.5h-4.3ZM10.6 12a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Zm6.8 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Z"
    />
    <path fill="currentColor" d="M8 23.6h2.4v2.2H8.6c-.4 0-.6-.3-.6-.6Zm9.6 0H20v1.6c0 .3-.2.6-.6.6h-1.8Z" />
    </g>
  </svg>
);

export const WalletTabIcon = ({ size = 28 }: P) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true" focusable="false">
    <g transform="translate(14 14) scale(1.15) translate(-14 -14)">
    <path fill="currentColor" d="M5.4 8.4 18.8 4.3c1.3-.4 2.5.4 2.6 1.7l.1 2.4Z" />
    <path
      fill="currentColor"
      fillRule="evenodd"
      d="M5.6 8.6h16.6c1.9 0 3.2 1.3 3.2 3.2v.9h-4.7a3.5 3.5 0 0 0 0 7h4.7v.9c0 1.9-1.3 3.2-3.2 3.2H5.6c-1.9 0-3.2-1.3-3.2-3.2v-8.8c0-1.9 1.3-3.2 3.2-3.2Zm15.1 6h4.9v3.2h-4.9a1.6 1.6 0 0 1 0-3.2Zm.2.6a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z"
    />
    </g>
  </svg>
);

export const ProfileTabIcon = ({ size = 28 }: P) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true" focusable="false">
    <path
      fill="currentColor"
      fillRule="evenodd"
      d="M14 2.4a11.6 11.6 0 1 1 0 23.2 11.6 11.6 0 0 1 0-23.2Zm0 4.5a4.2 4.2 0 1 0 0 8.4 4.2 4.2 0 0 0 0-8.4Zm0 10.2c-3.4 0-6.2 1.6-7.4 3.8a9.3 9.3 0 0 0 14.8 0c-1.2-2.2-4-3.8-7.4-3.8Z"
    />
  </svg>
);
