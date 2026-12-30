/**
 * Small client rules ported from the iOS app, shared by several screens.
 * Sources: Core/Username.swift, Onboarding/OnboardingModel.swift (USState, PostalCode),
 * Rip/DecisionPanel.swift (sell-offer caption), Shipping (fee), SwiftUI's relative date format.
 */
import { percentFromBps } from './money';

// ---------------------------------------------------------------------------
// Usernames (same rules as apps/api/src/community.ts; the server has the final say)
// ---------------------------------------------------------------------------

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;

/** Lower-cased, without a leading "@" or surrounding spaces. */
export function normalizeUsername(raw: string): string {
  const s = raw.trim().toLowerCase();
  return s.startsWith('@') ? s.slice(1) : s;
}

/** A short hint when the format is wrong, null when it's fine. */
export function usernameProblem(raw: string): string | null {
  const s = normalizeUsername(raw);
  if (s.length < USERNAME_MIN || s.length > USERNAME_MAX) return '3 to 20 characters.';
  if (!/^[a-z0-9_.]+$/.test(s)) return 'Letters, numbers, _ and . only.';
  if (s.startsWith('.') || s.endsWith('.') || s.includes('..')) return 'No dot at the start or end, or two in a row.';
  return null;
}

// ---------------------------------------------------------------------------
// US states and ZIP codes
// ---------------------------------------------------------------------------

export const US_STATES: readonly { code: string; name: string }[] = [
  ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'], ['CA', 'California'],
  ['CO', 'Colorado'], ['CT', 'Connecticut'], ['DE', 'Delaware'], ['DC', 'District of Columbia'],
  ['FL', 'Florida'], ['GA', 'Georgia'], ['HI', 'Hawaii'], ['ID', 'Idaho'], ['IL', 'Illinois'],
  ['IN', 'Indiana'], ['IA', 'Iowa'], ['KS', 'Kansas'], ['KY', 'Kentucky'], ['LA', 'Louisiana'],
  ['ME', 'Maine'], ['MD', 'Maryland'], ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'],
  ['MS', 'Mississippi'], ['MO', 'Missouri'], ['MT', 'Montana'], ['NE', 'Nebraska'], ['NV', 'Nevada'],
  ['NH', 'New Hampshire'], ['NJ', 'New Jersey'], ['NM', 'New Mexico'], ['NY', 'New York'],
  ['NC', 'North Carolina'], ['ND', 'North Dakota'], ['OH', 'Ohio'], ['OK', 'Oklahoma'], ['OR', 'Oregon'],
  ['PA', 'Pennsylvania'], ['RI', 'Rhode Island'], ['SC', 'South Carolina'], ['SD', 'South Dakota'],
  ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'], ['VT', 'Vermont'], ['VA', 'Virginia'],
  ['WA', 'Washington'], ['WV', 'West Virginia'], ['WI', 'Wisconsin'], ['WY', 'Wyoming'],
].map(([code, name]) => ({ code: code!, name: name! }));

export const stateName = (code: string): string => US_STATES.find((s) => s.code === code)?.name ?? code;

/**
 * The state this phone seems to be in, for a form to start on (they can change it): Cloudflare's
 * answer for the visit, written into the page by deploy/worker.ts. Null outside the US, or unknown.
 */
export function likelyState(root: { dataset: DOMStringMap } = document.documentElement): string | null {
  const code = root.dataset.state ?? '';
  return US_STATES.some((s) => s.code === code) ? code : null;
}

/** The visit comes from outside the US, as deploy/worker.ts wrote it into the page. Unknown: false. */
export function isAbroad(root: { dataset: DOMStringMap } = document.documentElement): boolean {
  return root.dataset.abroad === 'true';
}

/** A state code from a code or full name ("nc", "North Carolina"), or null. */
export function stateCode(input: string): string | null {
  const n = input.trim().toLowerCase();
  return US_STATES.find((s) => s.code.toLowerCase() === n || s.name.toLowerCase() === n)?.code ?? null;
}

/** ZIP or ZIP+4. */
/** Five digits (plus four), and never 00000, which no address has (12 Dec 2026 user test, new-player-08). */
export const isValidPostalCode = (s: string): boolean => /^(?!00000)\d{5}(-\d{4})?$/.test(s);

// ---------------------------------------------------------------------------
// Sell-back offer and shipping
// ---------------------------------------------------------------------------

/** The full-value window the Sell button's light band drains over (the server's 2 minutes). */
export const FULL_VALUE_WINDOW_SECONDS = 120;

/**
 * The sell-back rate, said on the Sell button (the rip's panel and the collection): "Full value
 * for 1:42 · then 90%", "90% of value for 23h 5m · then 80%", "80% of value". The rate is of the
 * value at pull (the server's schedule: 100% for 2 minutes, 90% for the next 24 hours, then 80%).
 */
export function sellOfferCaption(bps: number, nextBps: number | null, remainingSeconds: number | null): string {
  const pct = percentFromBps(bps, 0);
  if (remainingSeconds === null || nextBps === null) return `${pct} of value`;
  if (remainingSeconds <= 0) return 'Offer updating…';
  const s = Math.ceil(remainingSeconds);
  if (bps === 10_000) return `Full value for ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} · then ${percentFromBps(nextBps, 0)}`;
  const time = s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.max(1, Math.ceil(s / 60))}m`;
  return `${pct} of value for ${time} · then ${percentFromBps(nextBps, 0)}`;
}

/** The whole schedule in one line, for the explainers (collection, terms, help). */
export const SELL_BACK_SCHEDULE = 'Full pull value for 2 minutes, 90% for the next 24 hours, then 80%.';

/** Every shipment pays this, whatever the item is worth (the server decides; this is the label). */
export const SHIPPING_FEE_CENTS = 999n;
export const FRAGRANCE_SHIPPING = 'Fragrance ships by ground only within the contiguous US.';

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

let rtf: Intl.RelativeTimeFormat | null = null;
const relativeFormatter = () => (rtf ??= new Intl.RelativeTimeFormat('en-US', { numeric: 'auto' }));

/**
 * SwiftUI `.relative(presentation: .named)`: "now", "3 minutes ago", "yesterday", "2 weeks ago".
 * Uses the largest unit that fits, like Foundation's RelativeDateTimeFormatter, and rounds within
 * it (measured: 2 h 32 min reads "3 hours ago" on iOS).
 */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const seconds = Math.round((new Date(iso).getTime() - now.getTime()) / 1000);
  const abs = Math.abs(seconds);
  // In `unit`, rounded half away from zero (Foundation's rounding), as a signed count.
  const inUnit = (size: number) => Math.sign(seconds) * Math.round(abs / size);
  if (abs < 60) return seconds <= 0 && abs < 1 ? 'now' : relativeFormatter().format(seconds, 'second');
  if (abs < 3600) return relativeFormatter().format(inUnit(60), 'minute');
  if (abs < 86400) return relativeFormatter().format(inUnit(3600), 'hour');
  if (abs < 7 * 86400) return relativeFormatter().format(inUnit(86400), 'day');
  if (abs < 35 * 86400) return relativeFormatter().format(inUnit(7 * 86400), 'week');
  if (abs < 365 * 86400) return relativeFormatter().format(inUnit(30 * 86400), 'month');
  return relativeFormatter().format(inUnit(365 * 86400), 'year');
}
