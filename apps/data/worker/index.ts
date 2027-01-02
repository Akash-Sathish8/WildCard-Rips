/**
 * Wildcard Data on Cloudflare: one Worker.
 *
 * data.ripwildcard.com, behind Cloudflare Access: the dashboard and its API (packages/data/src/api.ts).
 * Access checks the email code at the edge; this Worker checks Access's signed token again on every
 * request, and refuses anyone who isn't on its own list.
 *
 * Every ten minutes it reads the main database through a role that can only read the columns it
 * needs, turns players into keys, checks the totals against the ledger and swaps the new numbers in
 * (packages/data/src/refresh.ts).
 *
 * data-job.ripwildcard.com/health is public and says only whether that is working, for the GitHub
 * check that emails us when it isn't (.github/workflows/data-live.yml).
 */
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { handleApi } from '@rip/data/api';
import { atOneMoment } from '@rip/data/pg';
import { status } from '@rip/data/queries';
import { refresh } from '@rip/data/refresh';
import type { ServingDb } from '@rip/data/serving';
import { exportAll, type Raw } from '@rip/data/source';

// The parts of Cloudflare's bindings used here.
interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
}
export interface D1 {
  prepare(sql: string): D1Statement;
  batch(statements: D1Statement[]): Promise<unknown>;
}

export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** The dashboard's own database (D1 `wildcard-data`). */
  DATA: D1;
  /** The main database, as the read-only role `wildcard_data`. */
  SOURCE_DATABASE_URL?: string;
  /** Turns a user id into a player key. Never changed: a new one would split every player's history. */
  PLAYER_KEY_SECRET?: string;
  /** Cloudflare Access: `<team>.cloudflareaccess.com` and the application's audience tag. */
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  /** Comma-separated. Only these people get in, whatever the Access policy says. */
  ALLOWED_EMAILS?: string;
}

/** Two missed refreshes and a slow one. */
const STALE_MS = 35 * 60_000;

const HSTS = 'max-age=31536000; includeSubDomains';

const text = (body: string, code: number): Response => new Response(body, { status: code, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'strict-transport-security': HSTS } });

const keySets = new Map<string, JWTVerifyGetKey>();

/** The email Cloudflare Access signed in, if it is on the list. */
async function accessEmail(request: Request, env: Env, keys?: JWTVerifyGetKey): Promise<string | null> {
  const token = request.headers.get('cf-access-jwt-assertion');
  const allowed = (env.ALLOWED_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD || !allowed.length) return null;
  const issuer = `https://${env.ACCESS_TEAM_DOMAIN}`;
  let getKey = keys ?? keySets.get(issuer);
  if (!getKey) keySets.set(issuer, (getKey = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`))));
  try {
    const { payload } = await jwtVerify(token, getKey, { issuer, audience: env.ACCESS_AUD });
    const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
    return allowed.includes(email) ? email : null;
  } catch {
    return null;
  }
}

export const serving = (d1: D1): ServingDb => ({
  all: async <T>(sql: string, params: (string | number | null)[] = []) => (await d1.prepare(sql).bind(...params).all<T>()).results,
  batch: async (statements) => {
    await d1.batch(statements.map((s) => d1.prepare(s.sql).bind(...(s.params ?? []))));
  },
});

async function readMain(env: Env): Promise<Raw> {
  const { SOURCE_DATABASE_URL: url, PLAYER_KEY_SECRET: secret } = env;
  if (!url || !secret) throw new Error('SOURCE_DATABASE_URL or PLAYER_KEY_SECRET is not set');
  return atOneMoment(url, (db) => exportAll(db, secret));
}

const PAGE_HEADERS: Record<string, string> = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex, nofollow',
  'strict-transport-security': HSTS,
};

/** For tests: Access's signing keys and the main database, without the network. */
export interface Stand {
  keys?: JWTVerifyGetKey;
  read?: (env: Env) => Promise<Raw>;
  now?: () => number;
}

export async function handle(request: Request, env: Env, stand: Stand = {}): Promise<Response> {
  const url = new URL(request.url);
  // Nothing is answered over plain http, not even /health: it goes to https first.
  if (url.protocol === 'http:') {
    url.protocol = 'https:';
    return Response.redirect(url.toString(), 308);
  }
  const res = await answer(request, url, env, stand);
  res.headers.set('strict-transport-security', HSTS);
  return res;
}

async function answer(request: Request, url: URL, env: Env, stand: Stand): Promise<Response> {
  const now = stand.now ?? Date.now;
  try {
    if (url.pathname === '/health') {
      const s = await status(serving(env.DATA));
      const fresh = s !== null && s.source === 'live' && now() - Date.parse(s.checkedAt) < STALE_MS;
      const answer = text(fresh ? 'ok' : 'stale', fresh ? 200 : 503);
      // When, never what: tools/deploy/data.sh waits for a refresh made after its deploy.
      if (s) answer.headers.set('x-last-refresh', s.checkedAt);
      return answer;
    }
    const who = await accessEmail(request, env, stand.keys);
    if (!who) return text('Wildcard Data is private. Sign in at https://data.ripwildcard.com', 403);
    const db = serving(env.DATA);
    const api = await handleApi(request, { db, who, refresh: () => refresh(db, () => (stand.read ?? readMain)(env), { now }), now: () => new Date(now()) });
    if (api) return api;
    const page = await env.ASSETS.fetch(request);
    const asset = url.pathname.startsWith('/assets/');
    // The single-page fallback must never answer for a missing script or style.
    if (asset && page.headers.get('content-type')?.includes('text/html')) return text('Not found', 404);
    const headers = new Headers(page.headers);
    for (const [k, v] of Object.entries(PAGE_HEADERS)) headers.set(k, v);
    // Hashed files never change; the page itself is always asked for again.
    headers.set('cache-control', asset && page.status === 200 ? 'private, max-age=31536000, immutable' : 'private, no-cache');
    return new Response(page.body, { status: page.status, statusText: page.statusText, headers });
  } catch (err) {
    console.error(`wildcard-data ${url.pathname}: ${err instanceof Error ? err.message : String(err)}`);
    return text('Something went wrong', 500);
  }
}

/** The ten-minute refresh. A failure is thrown, so Cloudflare records the run as failed. */
export async function tick(env: Env, stand: Stand = {}): Promise<void> {
  const result = await refresh(serving(env.DATA), () => (stand.read ?? readMain)(env), { now: stand.now });
  console.log(`refresh: ${result}`);
}
