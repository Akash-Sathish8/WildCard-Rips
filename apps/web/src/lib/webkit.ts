/**
 * Safari and every iPhone browser (Chrome and Firefox on iOS are WebKit too). On iPhone the
 * bottle's WebGL glass under the vault's filters drew as a dark silhouette (12/10, Polo 67 on
 * Mobile Safari), and an SVG filter whose numbers change each frame isn't repainted reliably.
 */
export const IS_WEBKIT: boolean =
  typeof navigator !== 'undefined' && /AppleWebKit\//.test(navigator.userAgent) && !/(Chrome|Chromium|Edg|OPR)\//.test(navigator.userAgent);
