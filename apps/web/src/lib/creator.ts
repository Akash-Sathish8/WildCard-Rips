/**
 * A creator's link: ripwildcard.com/?c=name, or the same on any page (/packs/daily-wear?c=name).
 * The first one this visitor arrives by is kept in this browser and sent with the calls that can
 * create an account (api/client.ts); the API stores it only when they do (docs/creator-links.md).
 * Before that it goes only with our own count of visits (app/visits.ts), which knows nobody.
 * No cookie, nothing outside our own site.
 */
export const CREATOR_PARAM = 'c';
const KEY = 'rip.creator';

/** For a browser with storage off: this page's visit still counts. */
let here: string | undefined;

/** The name as the API keeps it (apps/api/src/auth.ts creatorTag), or null. A pasted @ is fine. */
export function creatorName(raw: string | null | undefined): string | null {
  const name = (raw ?? '').trim().toLowerCase().replace(/^@/, '');
  return /^[a-z0-9][a-z0-9._-]{0,63}$/.test(name) ? name : null;
}

/** The creator whose link this visitor first came by. */
export function creator(): string | undefined {
  try {
    return creatorName(localStorage.getItem(KEY)) ?? here;
  } catch {
    return here;
  }
}

/** Read the page's address as it opens. A link that isn't one, or a second creator's, changes nothing. */
export function rememberCreator(search: string): void {
  const name = creatorName(new URLSearchParams(search).get(CREATOR_PARAM));
  if (!name || creator()) return;
  here = name;
  try {
    localStorage.setItem(KEY, name);
  } catch {
    // Storage off: kept for this visit.
  }
}

export function forgetCreator(): void {
  here = undefined;
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Storage off.
  }
}

/** This address with the visitor's creator in it: another browser shares nothing else with this one. */
export function withCreator(href: string): string {
  const name = creator();
  if (!name) return href;
  const url = new URL(href);
  if (url.searchParams.get(CREATOR_PARAM) !== name) url.searchParams.set(CREATOR_PARAM, name);
  return url.href;
}
