/**
 * The test's hands on the backend: SQL on the e2e database (its SQLite file), the ops CLI, and direct API
 * calls (Bearer token, like the iOS app) for setup that isn't the journey under test.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BrowserContext } from '@playwright/test';
import { API_ENV, API_URL, DB_FILE, DEV_REGION } from '../env';

const webDir = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * Run SQL on the e2e database (the API's SQLite file, written beside the running API: it waits
 * for the API's writer); returns rows as `a|b` lines, like psql -At. Only test-built values go in.
 */
export function sql(statement: string): string {
  return execFileSync(process.execPath, [resolve(webDir, 'e2e/support/sql-runner.mjs'), DB_FILE, statement], { encoding: 'utf8' }).trim();
}

/** Now, in the database's time unit (ms since the epoch). */
const NOW = `cast(unixepoch('subsec') * 1000 as integer)`;

/** The API's current Terms version (apps/api/src/terms.ts), so seeded users have accepted it. */
export const TERMS_VERSION = /TERMS_VERSION = '([^']+)'/.exec(readFileSync(resolve(webDir, '../api/src/terms.ts'), 'utf8'))![1]!;

const literal = (v: string | null) => (v === null ? 'null' : `'${v.replace(/'/g, "''")}'`);

/** The ops CLI (`pnpm --filter @rip/api ops …`) as the seeded admin. */
export function ops(...args: string[]): string {
  return execFileSync('pnpm', ['--silent', '--filter', '@rip/api', 'ops', ...args], {
    cwd: webDir,
    env: { ...process.env, ...API_ENV },
    encoding: 'utf8',
  });
}

/** A fresh address per test (and per project and retry), so tests never share an account. */
export function uniqueEmail(tag: string): string {
  return `e2e-${tag}-${randomUUID().slice(0, 8)}@rip.test`;
}

/** argon2id of OLD_PASSWORD, as the API stores it (hash once with @node-rs/argon2's defaults). */
export const OLD_PASSWORD = 'e2e-old-password';
const OLD_PASSWORD_HASH = '$argon2id$v=19$m=19456,t=2,p=1$cmBP2plgu7H5PE1QdBVLQA$syc6MRFdWTxyUbavyietK07JWdxShUwjyG0jjzDN2MQ';

export interface TestUser {
  id: string;
  email: string;
  /** The session token: the web app's cookie, or a Bearer token for `apiCall`. */
  token: string;
}

/**
 * An account and a session, written straight to the database, for journeys that start signed
 * in. Sign-in itself is covered by the invite and forgot-password journeys through the UI;
 * doing it for every test would hit the API's per-IP limit (30 code requests per 15 minutes),
 * since every browser here is 127.0.0.1.
 *
 * `onboarded` (default): the state and the Terms on file and onboarding finished, as after
 * sign-up. Otherwise the account is at "Before you rip".
 */
export function createUser(opts: { tag: string; onboarded?: boolean; password?: boolean }): TestUser {
  const email = uniqueEmail(opts.tag);
  const onboarded = opts.onboarded ?? true;
  const id = sql(
    `insert into users (email, password_hash, home_region, terms_accepted_at, terms_version, onboarded_at, signup_region)
     values (${literal(email)}, ${literal(opts.password ? OLD_PASSWORD_HASH : null)}, ${onboarded ? `'NC', ${NOW}, ${literal(TERMS_VERSION)}, ${NOW}` : 'null, null, null, null'}, '${DEV_REGION}')
     returning id`,
  );
  return { id, email, token: createSession(id) };
}

/** A new session for the user, opened now (the same row the API writes at sign-in). */
export function createSession(userId: string): string {
  const token = randomBytes(32).toString('base64url');
  const hash = createHash('sha256').update(token).digest('hex');
  sql(
    `insert into sessions (token_hash, user_id, created_at, last_seen_at, expires_at, user_agent, ip)
     values ('${hash}', '${userId}', ${NOW}, ${NOW}, ${NOW} + ${30 * 86_400_000}, 'e2e', '127.0.0.1')`,
  );
  return token;
}

export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

/** Revoke the session, as sign-out elsewhere or a password reset would. */
export function revokeSession(token: string): void {
  sql(`update sessions set revoked_at = ${NOW} where token_hash = '${tokenHash(token)}'`);
}

/** Pretend the session was opened `minutes` ago (account deletion wants a sign-in within 10). */
export function ageSession(token: string, minutes: number): void {
  sql(`update sessions set created_at = ${NOW} - ${Math.floor(minutes) * 60_000} where token_hash = '${tokenHash(token)}'`);
}

/** Sign the browser in with the user's session: the API's httpOnly cookie, as sign-in sets it. */
export async function signIn(context: BrowserContext, user: TestUser): Promise<void> {
  await context.addCookies([{ name: 'rip_session', value: user.token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
}

/** Call the API as the user (Bearer token), for setup outside the journey under test. */
export async function apiCall<T>(user: TestUser, method: string, path: string, body?: unknown, idempotent = false): Promise<T> {
  const headers: Record<string, string> = { authorization: `Bearer ${user.token}`, 'x-dev-region': DEV_REGION };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (idempotent) headers['idempotency-key'] = `e2e-${randomUUID()}`;
  const res = await fetch(`${API_URL}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await res.json()) as T;
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(json)}`);
  return json;
}

/**
 * Put money in the user's balance through the fake payments provider (settles at once). The first
 * deposit needs the legal name, birthday and home address, so those are saved first.
 */
export async function deposit(user: TestUser, dollars: number): Promise<void> {
  await apiCall(user, 'PUT', '/me/profile', { legalFirstName: 'Avery', legalLastName: 'Tester', dateOfBirth: '1990-04-12' });
  await apiCall(user, 'PUT', '/me/address', { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' });
  await apiCall(user, 'POST', '/wallet/deposit', { amountCents: String(dollars * 100) }, true);
}

/** Buy a pack (by slug) and leave the pull in the collection. */
export async function ripPack(user: TestUser, slug: string): Promise<{ title: string }> {
  const { packs } = await apiCall<{ packs: { id: string; slug: string; priceCents: string }[] }>(user, 'GET', '/packs');
  const pack = packs.find((p) => p.slug === slug);
  if (!pack) throw new Error(`no pack ${slug}`);
  const res = await apiCall<{ pull: { item: { title: string } } }>(user, 'POST', `/packs/${pack.id}/purchase`, { expectedPriceCents: pack.priceCents }, true);
  return { title: res.pull.item.title };
}
