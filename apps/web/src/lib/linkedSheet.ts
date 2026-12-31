/**
 * The sheet a link asks for (`?sheet=pay`), as a screen reads it when it opens.
 *
 * From the address itself, not the router's copy: the router changes its copy as a low-priority
 * update, so on a busy phone a screen started again for another account still found the link that
 * had just been used, and opened the payment for them (2026-12-30).
 */
export const linkedSheet = (): string | null => new URLSearchParams(window.location.search).get('sheet');
