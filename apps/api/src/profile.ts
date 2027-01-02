import { and, eq, notInArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { schema, type DbOrTx } from '@rip/db';
import { DomainError, inTransaction, isRegionListed, loadComplianceSnapshot, writeAudit, type CoreContext } from '@rip/core';
import { addressFor, type AddressRow, type UserRow } from './auth';

/** Spec §8: users must be 18 or older. KYC confirms it before the first withdrawal or shipment. */
export const MINIMUM_AGE = 18;

import { TERMS_VERSION } from './terms';

export { TERMS_VERSION };

/** The 50 states plus DC. Territories are out of scope for now. */
export const US_STATES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS',
  'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC',
  'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
] as const;

/** A first or last name, as on an ID. */
export const NamePart = z.string().trim().min(1).max(60).regex(/^[\p{L}\p{M}' .’-]+$/u, 'Use letters as on your ID.');

/** Five digits (plus four), and never 00000, which no address has. */
export const POSTAL_CODE_RE = /^(?!00000)\d{5}(-\d{4})?$/;

/** Parse a `YYYY-MM-DD` calendar date, rejecting impossible dates like 2001-02-30. */
export function parseDate(iso: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return null;
  return { y, m, d };
}

/** Whole years between a birth date and `today` (UTC calendar date). */
export function ageOn(dob: { y: number; m: number; d: number }, today: Date): number {
  const ty = today.getUTCFullYear();
  const tm = today.getUTCMonth() + 1;
  const td = today.getUTCDate();
  const hadBirthday = tm > dob.m || (tm === dob.m && td >= dob.d);
  return ty - dob.y - (hadBirthday ? 0 : 1);
}

export interface ProfileInput {
  legalFirstName: string;
  legalLastName: string;
  dateOfBirth: string;
}

/**
 * The ID check was started with the legal name, birthday and address (the provider keeps what it
 * was sent), so they stay put while it runs (`pending`) and once it passed (`verified`): otherwise
 * the check approves one identity and the account shows another.
 */
const DETAILS_LOCKED = ['pending', 'verified'] as const;

function detailsLocked(status: UserRow['kycStatus']): DomainError {
  return status === 'verified'
    ? new DomainError('INVALID_STATE', 'Verified details can only be changed by support.')
    : new DomainError('INVALID_STATE', "Your ID check is under way. You can change these once it's done.");
}

/** Save the self-reported legal name and birthday. Refuses under-18s. */
export async function updateProfile(ctx: CoreContext, user: UserRow, input: ProfileInput): Promise<UserRow> {
  if ((DETAILS_LOCKED as readonly string[]).includes(user.kycStatus)) throw detailsLocked(user.kycStatus);
  const dob = parseDate(input.dateOfBirth);
  if (!dob) throw new DomainError('VALIDATION', 'Enter a real birthday.', { field: 'dateOfBirth' });
  const age = ageOn(dob, ctx.now());
  if (age < 0 || age > 120) throw new DomainError('VALIDATION', 'Enter a real birthday.', { field: 'dateOfBirth' });
  if (age < MINIMUM_AGE) {
    throw new DomainError('AGE_RESTRICTED', `You must be ${MINIMUM_AGE} or older.`, { minimumAge: MINIMUM_AGE });
  }
  const [row] = await ctx.db
    .update(schema.users)
    .set({ legalFirstName: input.legalFirstName.trim(), legalLastName: input.legalLastName.trim(), claimedDateOfBirth: input.dateOfBirth })
    // Re-checked in the write: an ID check can start or complete between the read above and here.
    .where(and(eq(schema.users.id, user.id), notInArray(schema.users.kycStatus, [...DETAILS_LOCKED])))
    .returning();
  if (!row) {
    const [now] = await ctx.db.select({ kycStatus: schema.users.kycStatus }).from(schema.users).where(eq(schema.users.id, user.id));
    throw detailsLocked(now?.kycStatus ?? 'verified');
  }
  return row;
}

export interface AddressInput {
  /** Who parcels go to. Optional here; shipping asks for it the first time. */
  recipientName?: string | null;
  line1: string;
  line2?: string | null;
  city: string;
  region: string;
  postalCode: string;
}

/**
 * Whether saving `input` replaces a saved address with a different place (parcels would go
 * somewhere else). Setting the first address, re-saving the same one, or changing only the
 * recipient's name doesn't.
 */
export function movesAddress(saved: AddressRow | null, input: AddressInput): boolean {
  if (!saved) return false;
  const norm = (s: string | null | undefined) => (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  return (
    norm(saved.line1) !== norm(input.line1) ||
    norm(saved.line2) !== norm(input.line2) ||
    norm(saved.city) !== norm(input.city) ||
    norm(saved.region) !== norm(input.region) ||
    norm(saved.postalCode) !== norm(input.postalCode)
  );
}

/** An address on one line, for the "address changed" email. */
export function addressLine(a: AddressRow): string {
  return [a.line1, a.line2, a.city, `${a.region} ${a.postalCode}`].filter(Boolean).join(', ');
}

/**
 * Save the home address. Refuses addresses in blocked states, and moving while an ID check is under
 * way (it was started with this address). Editing clears any verification.
 */
export async function updateAddress(ctx: CoreContext, user: UserRow, input: AddressInput) {
  const region = input.region.trim().toUpperCase();
  if (!(US_STATES as readonly string[]).includes(region)) {
    throw new DomainError('VALIDATION', 'Choose a US state.', { field: 'region' });
  }
  const postalCode = input.postalCode.trim();
  if (!POSTAL_CODE_RE.test(postalCode)) throw new DomainError('VALIDATION', 'Enter a 5-digit ZIP.', { field: 'postalCode' });

  const snap = await loadComplianceSnapshot(ctx.db);
  if (isRegionListed(snap.blockedRegions, `US-${region}`)) {
    throw new DomainError('REGION_BLOCKED', 'Not available in your state yet.', { region: `US-${region}` });
  }

  const recipientName = input.recipientName?.trim() || null;
  // Saved without a recipient (the ID check's "Home address" doesn't ask): the legal name, so the
  // first shipment doesn't stop to ask for a name the player already gave.
  const legalName = user.legalFirstName && user.legalLastName ? `${user.legalFirstName} ${user.legalLastName}` : null;
  const values = {
    // Keep a saved name when an edit doesn't send one.
    ...(recipientName ? { recipientName } : legalName ? { recipientName: sql`coalesce(${schema.addresses.recipientName}, ${legalName})` } : {}),
    line1: input.line1.trim(),
    line2: input.line2?.trim() || null,
    city: input.city.trim(),
    region,
    postalCode,
    country: 'US',
    verifiedAt: null,
    updatedAt: ctx.now(),
  };
  return inTransaction(ctx.db, async (tx) => {
    // The user row's lock orders this with an ID check being recorded (setKycStatus takes it too).
    const [locked] = await tx.select({ kycStatus: schema.users.kycStatus }).from(schema.users).where(eq(schema.users.id, user.id)).for('update');
    if (locked?.kycStatus === 'pending' && movesAddress(await addressFor(tx, user.id), { ...input, region, postalCode })) {
      throw detailsLocked('pending');
    }
    const [row] = await tx
      .insert(schema.addresses)
      .values({ userId: user.id, ...values, ...(recipientName ? {} : { recipientName: legalName }) })
      .onConflictDoUpdate({ target: schema.addresses.userId, set: values })
      .returning();
    return row!;
  });
}

/** What an ID check was started with: the legal name, birthday and the address's fields it sends. */
export interface IdentitySnapshot {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  address: { line1: string; city: string; region: string; postalCode: string; country: string };
}

/**
 * After an ID check started: if the player's details changed while it was being started (a profile
 * or address save landing before the check was recorded as pending), the check describes someone
 * else. It is dropped: back to no check, and its reference forgotten, so its result (a webhook, the
 * player coming back) can't verify the account. Returns whether the check is no longer the account's
 * (dropped here, or already replaced or dropped).
 */
export async function dropStaleIdentityCheck(ctx: CoreContext, userId: string, sent: IdentitySnapshot, reference?: string): Promise<boolean> {
  return inTransaction(ctx.db, async (tx) => {
    const [u] = await tx.select().from(schema.users).where(eq(schema.users.id, userId)).for('update');
    if (!u) return false;
    // Another check has replaced or dropped this one since: it is no longer the account's (its result
    // isn't recorded, setKycStatus), so it isn't offered, and the account's current check is left alone.
    if (reference !== undefined && u.kycReference !== reference) return true;
    const a = await addressFor(tx, userId);
    const same =
      u.legalFirstName === sent.firstName &&
      u.legalLastName === sent.lastName &&
      u.claimedDateOfBirth === sent.dateOfBirth &&
      a !== null &&
      a.country === sent.address.country &&
      !movesAddress(a, { line1: sent.address.line1, line2: a.line2, city: sent.address.city, region: sent.address.region, postalCode: sent.address.postalCode });
    if (same || u.kycStatus === 'rejected') return false;
    await tx.update(schema.users).set({ kycStatus: 'none', kycVerifiedAt: null, kycReference: null }).where(eq(schema.users.id, userId));
    await writeAudit(tx, {
      actor: { type: 'system', name: 'identity:stale' },
      action: 'kyc.status',
      entityType: 'user',
      entityId: userId,
      reason: 'details changed while the ID check started',
      before: { kycStatus: u.kycStatus, kycReference: u.kycReference },
      after: { kycStatus: 'none', kycReference: null },
    });
    return true;
  });
}

export interface EligibilityInput {
  /** Two-letter US state the user lives in. */
  region: string;
  /** The user ticked "I'm 18 or older and agree to the Terms and Privacy Policy". */
  acceptTerms: boolean;
}

/**
 * Sign-up's one required step: the user's state (for the region gate) and their 18+ / Terms
 * confirmation, recorded with the Terms version and time. Age is self-attested here and
 * checked against an ID at the first withdrawal.
 */
export async function saveEligibility(ctx: CoreContext, user: UserRow, input: EligibilityInput): Promise<UserRow> {
  const region = input.region.trim().toUpperCase();
  if (!(US_STATES as readonly string[]).includes(region)) {
    throw new DomainError('VALIDATION', 'Choose a US state.', { field: 'region' });
  }
  if (!input.acceptTerms) {
    throw new DomainError('VALIDATION', 'Confirm you are 18 or older and accept the Terms.', { field: 'acceptTerms' });
  }
  const snap = await loadComplianceSnapshot(ctx.db);
  if (isRegionListed(snap.blockedRegions, `US-${region}`)) {
    throw new DomainError('REGION_BLOCKED', 'Not available in your state yet.', { region: `US-${region}` });
  }
  const now = ctx.now();
  const [row] = await ctx.db
    .update(schema.users)
    .set({ homeRegion: region, termsAcceptedAt: now, termsVersion: TERMS_VERSION })
    .where(eq(schema.users.id, user.id))
    .returning();
  await writeAudit(ctx.db, {
    actor: { type: 'user', userId: user.id },
    action: 'terms.accepted',
    entityType: 'user',
    entityId: user.id,
    after: { termsVersion: TERMS_VERSION, homeRegion: region, adult: true, at: now.toISOString() },
  });
  return row!;
}

/** Accept the current Terms again after they changed (the update screen's Accept button). */
export async function acceptCurrentTerms(ctx: CoreContext, user: UserRow): Promise<UserRow> {
  if (user.termsVersion === TERMS_VERSION) return user;
  const now = ctx.now();
  const [row] = await ctx.db
    .update(schema.users)
    .set({ termsAcceptedAt: now, termsVersion: TERMS_VERSION })
    .where(eq(schema.users.id, user.id))
    .returning();
  await writeAudit(ctx.db, {
    actor: { type: 'user', userId: user.id },
    action: 'terms.accepted',
    entityType: 'user',
    entityId: user.id,
    before: { termsVersion: user.termsVersion },
    after: { termsVersion: TERMS_VERSION, at: now.toISOString() },
  });
  return row!;
}

/** Buying packs and adding funds need the current Terms; an older acceptance is asked again. */
export function requireCurrentTerms(user: UserRow): void {
  if (user.termsVersion !== TERMS_VERSION) {
    throw new DomainError('TERMS_REQUIRED', 'We updated our Terms. Accept them to continue.', { termsVersion: TERMS_VERSION });
  }
}

/** Mark onboarding finished. Needs the state and the Terms (or, for older accounts, name, birthday and address). */
export async function completeOnboarding(ctx: CoreContext, user: UserRow): Promise<UserRow> {
  if (!(await isEligible(ctx.db, user))) {
    throw new DomainError('ONBOARDING_REQUIRED', 'Choose your state and accept the Terms first.');
  }
  if (user.onboardedAt) return user;
  const [row] = await ctx.db.update(schema.users).set({ onboardedAt: ctx.now() }).where(eq(schema.users.id, user.id)).returning();
  return row!;
}

export function hasProfile(user: UserRow): boolean {
  return Boolean(user.legalFirstName && user.legalLastName && user.claimedDateOfBirth);
}

/**
 * Accepted the Terms (18+) and declared a state. Accounts from the old sign-up (name, birthday,
 * address) also qualify; migration 0005 backfills them, this covers rows written by older code.
 */
async function isEligible(db: DbOrTx, user: UserRow): Promise<boolean> {
  if (user.termsAcceptedAt && user.homeRegion) return true;
  return hasProfile(user) && (await addressFor(db, user.id)) !== null;
}

/**
 * Money-moving routes need the 18+ / Terms confirmation and a state on file. The state matters:
 * it joins the IP region in every region check, which would otherwise fall back to the IP alone.
 */
export async function requireProfile(db: DbOrTx, user: UserRow): Promise<void> {
  if (!(await isEligible(db, user))) throw new DomainError('ONBOARDING_REQUIRED', 'Finish sign-up first.');
}

/** "US-NC" from the saved address, else the declared home state, for the region gate. */
export async function addressRegionFor(db: DbOrTx, userId: string): Promise<string | null> {
  const address = await addressFor(db, userId);
  if (address) return `${address.country}-${address.region}`;
  const [row] = await db.select({ homeRegion: schema.users.homeRegion }).from(schema.users).where(eq(schema.users.id, userId));
  return row?.homeRegion ? `US-${row.homeRegion}` : null;
}

export type IdentityDetail = 'name' | 'birthday' | 'address';

/** What of the legal name, birthday and home address is still missing (sign-up skips all three). */
export function missingIdentityDetails(user: UserRow, address: AddressRow | null): IdentityDetail[] {
  const missing: IdentityDetail[] = [];
  if (!user.legalFirstName || !user.legalLastName) missing.push('name');
  if (!user.claimedDateOfBirth) missing.push('birthday');
  if (!address) missing.push('address');
  return missing;
}

/** Whether the user has ever had a deposit go through. */
export async function hasDeposited(db: DbOrTx, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: schema.deposits.id })
    .from(schema.deposits)
    .where(and(eq(schema.deposits.userId, userId), eq(schema.deposits.status, 'succeeded')))
    .limit(1);
  return row !== undefined;
}

/**
 * The first deposit collects the legal name, birthday and home address (the card is charged in
 * that name and address, and the ID check before the first withdrawal uses them). Older accounts
 * that already deposited are asked at the ID check instead.
 */
export async function detailsNeededToDeposit(db: DbOrTx, user: UserRow, address: AddressRow | null): Promise<IdentityDetail[]> {
  const missing = missingIdentityDetails(user, address);
  if (missing.length === 0 || (await hasDeposited(db, user.id))) return [];
  return missing;
}
