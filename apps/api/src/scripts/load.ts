/**
 * A launch day against a test deployment (never production): signed-out visitors browsing the
 * shelves and pack pages, and players who sign up, add funds (fake payments) and rip at a human pace
 * (open a pack, watch the vault, sell or keep), with wallet and collection reads between. Reports
 * latency percentiles and status counts per endpoint, then asks the API (ops db:verify) whether the
 * ledger still checks out.
 *
 *   SOAK_URL=https://wildcard-api-soak.<account>.workers.dev OPS_SECRET=… \
 *     pnpm --filter @rip/api exec tsx src/scripts/load.ts [minutes=10] [rippers=100] [visitors=200] [rampSeconds=60] [signUpShare=0.1]
 *
 * Pace (per person): a ripper opens a pack about every 8-12 s (the vault opening takes ~6 s), so 100
 * rippers ≈ 10 rips/s ≈ 25 writes/s; a visitor loads a page every 3-6 s. Rippers ramp up over
 * rampSeconds, and visitors arrive over it too (0 = everyone at once: the spike). Every rippable
 * category's packs are opened (GET /categories says which). About a tenth of visitors (signUpShare)
 * make an account partway through and keep browsing signed in.
 *
 * On this machine, against the API started with the Resend and Whop stand-ins (docs/load-test.md):
 * set LOAD_FAKES_URL (http://127.0.0.1:4011). The sign-in code is then read from the "delivered"
 * email, and a deposit is paid at the fake Whop checkout, whose webhook credits it.
 *
 * Signed-in players read the catalog as the web app does (R2): without their token once GET /me
 * says `catalogShared`, so those reads are the ones the edge can answer from its copy.
 */
import { randomUUID } from 'node:crypto';
import { fetchDirect, testTarget } from './test-target';

/** The stand-ins, when the run is on this machine; the API under test is then on this machine too. */
const fakes = process.env.LOAD_FAKES_URL ? testTarget('LOAD_FAKES_URL', process.env.LOAD_FAKES_URL, { localOnly: true }) : undefined;
const base = testTarget('SOAK_URL', process.env.SOAK_URL, { localOnly: Boolean(fakes) });
const minutes = Number(process.argv[2] ?? 10);
const rippers = Number(process.argv[3] ?? 100);
const visitors = Number(process.argv[4] ?? 200);
const rampSeconds = Number(process.argv[5] ?? 60);
/** Share of visitors who sign up without adding funds (launch day's browsers who make an account). */
const signUpShare = Number(process.argv[6] ?? 0.1);
const REGION = { 'x-dev-region': 'US-NC' };
/** A deployed test copy returns sign-in codes only to its OPS_SECRET. */
const DEV_CODES: Record<string, string> = process.env.OPS_SECRET ? { 'x-ops-secret': process.env.OPS_SECRET } : {};

const latencies = new Map<string, number[]>();
const statuses = new Map<string, number>();
const reasons = new Map<string, number>();
let busy = 0;
let retried = 0;
const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const between = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose JSON from many endpoints
type Res = { status: number; json: any };

async function once(token: string | null, method: string, path: string, body?: unknown, idem?: string): Promise<Res> {
  const headers: Record<string, string> = path === '/auth/email/start' ? { ...REGION, ...DEV_CODES } : { ...REGION };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (idem) headers['idempotency-key'] = idem;
  const started = performance.now();
  const res = await fetchDirect(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000) }).catch(
    // Why it never got an answer: refused, reset or timed out (fetch's own words are only "fetch failed").
    (e: Error & { cause?: { code?: string; message?: string } }) => ({ status: 0, json: async () => ({ error: e.cause?.code ?? e.cause?.message ?? e.message }) }) as unknown as Response,
  );
  const json = (await res.json().catch(() => null)) as Res['json'];
  const key = `${method} ${path.replace(/[0-9a-f-]{36}/g, ':id').replace(/\?.*$/, '')}`;
  const list = latencies.get(key) ?? [];
  list.push(performance.now() - started);
  latencies.set(key, list);
  bump(statuses, `${key} ${res.status}`);
  if (res.status === 503) {
    busy++;
    bump(reasons, `${res.status} ${json?.error?.code ?? '?'} ${json?.error?.details?.reason ?? ''}`);
  } else if (res.status === 0 || res.status >= 500) bump(reasons, `${res.status} ${String(json?.error ?? '').slice(0, 80)}`);
  return { status: res.status, json };
}

/** Like the apps: a keyed write that meets a 503 or a dropped connection is sent again, same key. */
async function call(token: string | null, method: string, path: string, body?: unknown, idem?: string): Promise<Res> {
  for (let attempt = 0; ; attempt++) {
    const r = await once(token, method, path, body, idem);
    if (!idem || attempt >= 2 || (r.status !== 503 && r.status !== 0)) return r;
    retried++;
    await sleep((attempt + 1) * between(300, 900));
  }
}

/** A sign-up step the run can't do without: a refusal stops this player, loudly, instead of every later call failing. */
async function need(r: Promise<Res>, step: string): Promise<Res> {
  const res = await r;
  if (res.status !== 200) throw new Error(`${step}: ${res.status} ${JSON.stringify(res.json?.error ?? res.json)}`);
  return res;
}

async function signUp(i: number): Promise<string> {
  const email = `load-${i}-${randomUUID().slice(0, 8)}@soak.test`;
  const start = await call(null, 'POST', '/auth/email/start', { email, password: 'load-password-123' });
  const code = start.json?.devCode ?? (start.status === 200 ? await deliveredCode(email) : null);
  if (!code) throw new Error(`no sign-in code: ${start.status} ${JSON.stringify(start.json)}`);
  const v = await call(null, 'POST', '/auth/email/verify', { email, code });
  const token = v.json?.token as string;
  if (!token) throw new Error(`no token: ${v.status} ${JSON.stringify(v.json)}`);
  // Sign-up's one step (an allowed home state, 18+ and the Terms), then what the first deposit asks.
  await need(call(token, 'PUT', '/me/eligibility', { region: 'NC', acceptTerms: true }), 'eligibility');
  // Letters only, as on an ID.
  const name = `Player${i.toString(26).replace(/\d/g, (d) => 'abcdefghij'[Number(d)]!)}`;
  await need(call(token, 'PUT', '/me/profile', { legalFirstName: 'Load', legalLastName: name, dateOfBirth: '1990-04-12' }), 'profile');
  await need(call(token, 'PUT', '/me/address', { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' }), 'address');
  await need(call(token, 'POST', '/me/onboarding/complete'), 'onboarding');
  return token;
}

/**
 * The code in the email the fake Resend accepted. In a crowd the email goes out in its turn, up
 * to a minute behind the answer (EMAIL_QUEUE_WAIT_MS), so the player waits for it to arrive.
 */
async function deliveredCode(email: string): Promise<string | null> {
  if (!fakes) return null;
  for (const until = Date.now() + 75_000; Date.now() < until; await sleep(1_000)) {
    const res = await fetchDirect(`${fakes}/code?email=${encodeURIComponent(email)}`).catch(() => null);
    if (res?.ok) return ((await res.json()) as { code: string | null }).code;
  }
  return null;
}

/** The token to read the catalog with: none when GET /me says this player's catalog is the shared one. */
async function catalogToken(token: string): Promise<string | null> {
  const me = await call(token, 'GET', '/me');
  return me.json?.catalogShared === true ? null : token;
}

/** Add funds. With the fake Whop, pay at its checkout and wait, as the app does, for the webhook's credit. */
async function deposit(token: string): Promise<Res> {
  const res = await call(token, 'POST', '/wallet/deposit', { amountCents: '50000' }, `dep-${randomUUID()}`);
  const id = res.json?.deposit?.id as string | undefined;
  if (res.status !== 200 || !fakes || !res.json?.checkoutId || !id) return res;
  const paid = await fetchDirect(`${fakes}/pay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ checkoutId: res.json.checkoutId }) }).catch(() => null);
  if (!paid?.ok) bump(reasons, `fake Whop's webhook was not accepted (${paid?.status ?? 'unreachable'})`);
  for (let i = 0; i < 20; i++) {
    const seen = await call(token, 'GET', `/wallet/deposits/${id}`);
    if (seen.json?.deposit?.status === 'succeeded') return res;
    await sleep(500);
  }
  return { status: 0, json: { error: 'deposit not credited 10 s after it was paid' } };
}

const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)]!;
type Pack = { id: string; priceCents: string; status: string; categoryId: string };

/** Categories players can open (the rest show "Not available yet"), read once. */
let rippable: Promise<Set<string>> | null = null;
function rippableCategories(): Promise<Set<string>> {
  rippable ??= call(null, 'GET', '/categories').then(({ json }) => new Set(((json?.categories ?? []) as Array<{ id: string; rippable: boolean }>).filter((c) => c.rippable).map((c) => c.id)));
  return rippable;
}

async function shelves(token: string | null): Promise<Pack[]> {
  const { json } = await call(token, 'GET', '/packs');
  const open = await rippableCategories();
  return ((json?.packs ?? []) as Pack[]).filter((p) => p.status === 'active' && open.has(p.categoryId) && BigInt(p.priceCents) <= 10_000n);
}

async function visitor(i: number, until: number) {
  await sleep(rampSeconds > 0 ? (i / Math.max(1, visitors)) * rampSeconds * 1000 : between(0, 5_000));
  const packs = await shelves(null);
  // About one in ten signs up after a few pages and keeps browsing signed in, without adding funds.
  const signsUpAfter = Math.random() < signUpShare ? 2 + Math.floor(Math.random() * 4) : -1;
  let token: string | null = null;
  let catalog: string | null = null;
  for (let page = 0; Date.now() < until; page++) {
    if (page === signsUpAfter) {
      token = await signUp(rippers + i).catch(() => null);
      if (token) catalog = await catalogToken(token);
    }
    if (Math.random() < 0.2 || !packs.length) await call(catalog, 'GET', '/packs');
    else await call(catalog, 'GET', `/packs/${pick(packs).id}`);
    if (Math.random() < 0.05) await call(null, 'GET', '/categories');
    if (token && Math.random() < 0.1) await call(token, 'GET', '/me');
    await sleep(between(3_000, 6_000));
  }
}

async function ripper(i: number, until: number) {
  await sleep(rampSeconds > 0 ? (i / Math.max(1, rippers)) * rampSeconds * 1000 : 0);
  const token = await signUp(i);
  const catalog = await catalogToken(token);
  const packs = await shelves(catalog);
  if (!packs.length) throw new Error('no rippable packs');
  await need(deposit(token), 'deposit');
  while (Date.now() < until) {
    const p = pick(packs);
    await call(catalog, 'GET', `/packs/${p.id}`);
    await sleep(between(1_000, 3_000));
    const buy = await call(token, 'POST', `/packs/${p.id}/purchase`, { expectedPriceCents: p.priceCents }, `buy-${randomUUID()}`);
    const pullId = buy.json?.pull?.id as string | undefined;
    if (buy.json?.error?.code === 'INSUFFICIENT_FUNDS') {
      await deposit(token);
      continue;
    }
    await sleep(between(5_000, 7_000)); // the vault opening
    if (pullId) {
      if (Math.random() < 0.6) await call(token, 'POST', `/pulls/${pullId}/sell`, {}, `sell-${randomUUID()}`);
      else await call(token, 'POST', `/pulls/${pullId}/vault`);
    }
    const r = Math.random();
    if (r < 0.15) await call(token, 'GET', '/wallet');
    else if (r < 0.25) await call(token, 'GET', '/vault');
    else if (r < 0.3) await call(token, 'GET', '/me');
    await sleep(between(1_000, 3_000));
  }
}

const pct = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))]!) : 0;
};

const until = Date.now() + minutes * 60_000;
console.log(`load: ${rippers} rippers (ramp ${rampSeconds}s) + ${visitors} visitors for ${minutes} min against ${base}`);
const started = Date.now();
const results = await Promise.allSettled([
  ...Array.from({ length: rippers }, (_, i) => ripper(i, until)),
  ...Array.from({ length: visitors }, (_, i) => visitor(i, until)),
]);
const failed = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
for (const r of failed.slice(0, 5)) console.log('person failed:', (r.reason as Error).message);
const seconds = (Date.now() - started) / 1000;

console.log('\nendpoint                               count    p50    p95    p99   (ms)');
const total = [...latencies.values()].reduce((s, l) => s + l.length, 0);
for (const [k, l] of [...latencies.entries()].sort((a, b) => b[1].length - a[1].length)) {
  console.log(`${k.padEnd(36)} ${String(l.length).padStart(7)} ${String(pct(l, 0.5)).padStart(6)} ${String(pct(l, 0.95)).padStart(6)} ${String(pct(l, 0.99)).padStart(6)}`);
}
console.log('\nstatus counts:');
for (const [k, n] of [...statuses.entries()].sort((a, b) => b[1] - a[1])) console.log(`${String(n).padStart(7)}  ${k}`);
console.log('\nserver errors by reason:');
for (const [k, n] of [...reasons.entries()].sort((a, b) => b[1] - a[1])) console.log(`${String(n).padStart(7)}  ${k}`);
const serverErrors = [...statuses.entries()].filter(([k]) => / 5\d\d$| 0$/.test(k)).reduce((s, [, n]) => s + n, 0);
const writes = [...latencies.entries()].filter(([k]) => !k.startsWith('GET')).flatMap(([, l]) => l);
const all = [...latencies.values()].flat();
// An error is an answer the player did not get: 5xx (503 Busy included, retried or not) or no answer.
console.log(`\nall requests: p50 ${pct(all, 0.5)} ms, p95 ${pct(all, 0.95)} ms, p99 ${pct(all, 0.99)} ms; error rate ${((100 * serverErrors) / Math.max(1, total)).toFixed(3)}% (${serverErrors} of ${total})`);
if (fakes) console.log('fakes:', JSON.stringify(await fetchDirect(`${fakes}/stats`).then((r) => r.json()).catch(() => null)));
console.log(
  `\n${total} requests in ${seconds.toFixed(0)} s (${(total / seconds).toFixed(1)}/s); writes p95 ${pct(writes, 0.95)} ms; 503s ${busy} (retried ${retried}); 5xx/network ${serverErrors}; people failed ${failed.length}`,
);

if (process.env.OPS_SECRET) {
  const res = await fetchDirect(`${base}/ops/run`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ops-secret': process.env.OPS_SECRET }, body: JSON.stringify({ command: 'db:verify', args: [] }) });
  console.log('db:verify:', res.status, JSON.stringify(await res.json()));
}
