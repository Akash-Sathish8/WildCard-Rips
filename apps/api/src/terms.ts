/**
 * The Terms of Service version users accept. Bump it (YYYY-MM-DD) whenever the Terms
 * change: everyone who accepted an older version is asked again (both apps show
 * the update screen when `user.termsCurrent` is false) and can't buy packs or add funds until
 * they do (TERMS_REQUIRED). Selling, shipping and withdrawing stay open.
 * Every change to the Terms' words needs it (Robby, 2026-12-31): test/terms.test.ts fails without.
 * A second change on one day: add "-2".
 */
export const TERMS_VERSION = '2026-12-31';
