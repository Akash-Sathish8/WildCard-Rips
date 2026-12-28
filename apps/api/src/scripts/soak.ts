/**
 * Synthetic players against a test deployment (never production): sign up, deposit (fake
 * payments), rip packs, sell back, vault, withdraw, all at once, with retried and duplicated
 * requests. Then asks the API (ops db:verify) whether the ledger still checks out.
 *
 *   SOAK_URL=https://wildcard-api-soak.<account>.workers.dev OPS_SECRET=… \
 *     pnpm --filter @rip/api exec tsx src/scripts/soak.ts [minutes=10] [players=8]
 */
import { randomUUID } from 'node:crypto';

const base = process.env.SOAK_URL;
if (!base || /api\.ripwildcard\.com/.test(base)) throw new Error('SOAK_URL must be a test deployment');
const minutes = Number(process.argv[2] ?? 10);
const players = Number(process.argv[3] ?? 8);
const REGION = { 'x-dev-region': 'US-NC' };
/** A deployed test copy returns sign-in codes only to its OPS_SECRET. */
const DEV_CODES: Record<string, string> = process.env.OPS_SECRET ? { 'x-ops-secret': process.env.OPS_SECRET } : {};

const stats = new Map<string, number>();
const bump = (k: string) => stats.set(k, (stats.get(k) ?? 0) + 1);

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose JSON from many endpoints
async function call(token: string | null, method: string, path: string, body?: unknown, idem?: string): Promise<{ status: number; json: any }> {
  const headers: Record<string, string> = path === '/auth/email/start' ? { ...REGION, ...DEV_CODES } : { ...REGION };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (idem) headers['idempotency-key'] = idem;
  const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000) }).catch((e: Error) => ({ status: 0, json: async () => ({ error: e.message }) }) as unknown as Response);
  const json = await res.json().catch(() => null);
  bump(`${method} ${path.replace(/[0-9a-f-]{36}/g, ':id')} ${res.status}`);
  return { status: res.status, json };
}

async function signUp(i: number): Promise<string> {
  const email = `soak-${i}-${randomUUID().slice(0, 6)}@soak.test`;
  const start = await call(null, 'POST', '/auth/email/start', { email, password: 'soak-password-123' });
  const code = start.json?.devCode;
  if (!code) throw new Error(`no devCode: ${JSON.stringify(start.json)}`);
  const v = await call(null, 'POST', '/auth/email/verify', { email, code });
  const token = v.json?.token as string;
  await call(token, 'PUT', '/me/profile', { legalFirstName: 'Soak', legalLastName: `Player${i}`, dateOfBirth: '1990-04-12' });
  await call(token, 'PUT', '/me/address', { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' });
  await call(token, 'POST', '/me/terms');
  await call(token, 'POST', '/me/onboarding/complete');
  return token;
}

const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)]!;

async function player(i: number, until: number) {
  const token = await signUp(i);
  const { json: packsJson } = await call(token, 'GET', '/packs');
  const packs = (packsJson?.packs ?? []).filter((p: { priceCents: string }) => BigInt(p.priceCents) <= 10_000n) as Array<{ id: string; priceCents: string }>;
  while (Date.now() < until) {
    const r = Math.random();
    if (r < 0.15) {
      // A deposit, sometimes sent twice with the same key (a retry): must credit once.
      const key = `dep-${randomUUID()}`;
      const body = { amountCents: String(5_000 + Math.floor(Math.random() * 20_000)) };
      if (Math.random() < 0.3) await Promise.all([call(token, 'POST', '/wallet/deposit', body, key), call(token, 'POST', '/wallet/deposit', body, key)]);
      else await call(token, 'POST', '/wallet/deposit', body, key);
    } else if (r < 0.65 && packs.length) {
      const p = pick(packs);
      const key = `buy-${randomUUID()}`;
      const buy = () => call(token, 'POST', `/packs/${p.id}/purchase`, { expectedPriceCents: p.priceCents }, key);
      const res = Math.random() < 0.2 ? (await Promise.all([buy(), buy()]))[0] : await buy();
      const pullId = res.json?.pull?.id as string | undefined;
      if (pullId) {
        const choice = Math.random();
        if (choice < 0.5) await call(token, 'POST', `/pulls/${pullId}/sell`, {}, `sell-${randomUUID()}`);
        else if (choice < 0.8) await call(token, 'POST', `/pulls/${pullId}/vault`);
      }
    } else if (r < 0.75) {
      const w = await call(token, 'GET', '/wallet');
      const withdrawable = BigInt(w.json?.withdrawableCents ?? '0');
      if (withdrawable >= 1_000n) await call(token, 'POST', '/wallet/withdrawals', { amountCents: String(withdrawable / 3n) }, `wd-${randomUUID()}`);
    } else if (r < 0.8) {
      await call(token, 'POST', '/fairness/client-seed', { clientSeed: randomUUID().slice(0, 12) });
    } else {
      await call(token, 'GET', pick(['/wallet', '/vault', '/me', '/packs']));
    }
  }
}

const until = Date.now() + minutes * 60_000;
console.log(`soak: ${players} players for ${minutes} min against ${base}`);
const results = await Promise.allSettled(Array.from({ length: players }, (_, i) => player(i, until)));
for (const r of results) if (r.status === 'rejected') console.log('player failed:', (r.reason as Error).message);
const sorted = [...stats.entries()].sort((a, b) => b[1] - a[1]);
for (const [k, n] of sorted) console.log(`${String(n).padStart(6)}  ${k}`);
const server = sorted.filter(([k]) => / 5\d\d$| 0$/.test(k)).reduce((s, [, n]) => s + n, 0);
console.log(`requests: ${sorted.reduce((s, [, n]) => s + n, 0)}, server errors: ${server}`);

if (process.env.OPS_SECRET) {
  const res = await fetch(`${base}/ops/run`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ops-secret': process.env.OPS_SECRET }, body: JSON.stringify({ command: 'db:verify', args: [] }) });
  console.log('db:verify:', res.status, JSON.stringify(await res.json()));
}
