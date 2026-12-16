/**
 * The Terms of Service version users accept. Bump it (YYYY-MM-DD) whenever the Terms change in a
 * way users must agree to: everyone who accepted an older version is asked again (both apps show
 * the update screen when `user.termsCurrent` is false) and can't buy packs or add funds until
 * they do (TERMS_REQUIRED). Selling, shipping and withdrawing stay open.
 */
export const TERMS_VERSION = '2026-12-13';
