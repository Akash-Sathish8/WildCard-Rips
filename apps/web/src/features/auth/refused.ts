import { ApiError } from '../../api/client';

/**
 * A refused email sign-in inside Instagram, TikTok and the like. The API says "or try Apple or
 * Google", which don't open there (inApp.ts): only in the phone's own browser. Null: the API's words stand.
 */
export function refusedInApp(e: unknown, inApp: boolean): string | null {
  if (!inApp || !(e instanceof ApiError) || e.code !== 'RATE_LIMITED' || e.details.instead !== 'social') return null;
  const minutes = Math.ceil(Number(e.details.retryAfterSeconds) / 60);
  const when = !(minutes > 1) ? 'in a minute' : minutes < 120 ? `in ${minutes} minutes` : `in ${Math.ceil(minutes / 60)} hours`;
  const code = e.details.newCode === 'needed' ? ' with a new code' : e.details.newCode === 'maybe' ? ' (you may need a new code)' : '';
  return `Too many sign-ins. Try again ${when}${code}, or open this page in your browser to try Apple or Google.`;
}
