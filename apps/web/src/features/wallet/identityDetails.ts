/**
 * OWNER: wallet. What the ID check still needs (IDENTITY_DETAILS_REQUIRED's `details.missing`),
 * and the birthday rules for the details sheet. Pure, so it is unit tested.
 */
import type { User } from '../../api/types';

export type IdentityDetail = 'name' | 'birthday' | 'address';

const KNOWN: readonly IdentityDetail[] = ['name', 'birthday', 'address'];

/** The server's list, else what the signed-in user lacks; never empty (all three if unsure). */
export function missingDetails(serverMissing: unknown, user: User | null): IdentityDetail[] {
  const fromServer = Array.isArray(serverMissing) ? KNOWN.filter((d) => serverMissing.includes(d)) : [];
  if (fromServer.length > 0) return fromServer;
  const local = KNOWN.filter((d) => (d === 'name' ? !user?.legalName : d === 'birthday' ? !user?.dateOfBirth : !user?.address));
  return local.length > 0 ? local : [...KNOWN];
}

const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const MINIMUM_AGE = 18;
export const EARLIEST_BIRTHDAY = '1900-01-01';

/** The latest birthday an adult can have today (the date input's max), in local time. */
export function latestAdultBirthday(today: Date = new Date()): string {
  const d = new Date(today.getFullYear() - MINIMUM_AGE, today.getMonth(), today.getDate());
  // Feb 29 eighteen years back may not exist; the Date rolls to Mar 1, so step back a day.
  if (d.getMonth() !== today.getMonth()) d.setDate(0);
  return isoDay(d);
}

/** A real YYYY-MM-DD between 1900 and the adult cutoff. */
export function isAdultBirthday(iso: string, today: Date = new Date()): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (isoDay(d) !== iso) return false;
  return iso >= EARLIEST_BIRTHDAY && iso <= latestAdultBirthday(today);
}

/**
 * The birthday field: typed as MM / DD / YYYY digits. What a value typed, pasted or autofilled
 * comes to (up to 8 digits, month first); an ISO date (autofill, paste) is read as one.
 */
export function birthdayDigits(value: string): string {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (iso) return `${iso[2]}${iso[3]}${iso[1]}`;
  return value.replace(/\D/g, '').slice(0, 8);
}

/** Digits as shown: 0412 -> "04 / 12", 04121990 -> "04 / 12 / 1990". */
export function formatBirthday(digits: string): string {
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 8)].filter(Boolean).join(' / ');
}

/** All 8 digits as YYYY-MM-DD, else ''. */
export function birthdayIso(digits: string): string {
  return digits.length === 8 ? `${digits.slice(4, 8)}-${digits.slice(0, 2)}-${digits.slice(2, 4)}` : '';
}
