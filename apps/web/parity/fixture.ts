/**
 * Build the parity account on a local API: signed up, eligible, onboarded, $1,000 deposited,
 * a few packs opened and kept, a username. Prints the session token both apps then use, so the
 * iOS app and the web app render exactly the same data.
 *
 *   PARITY_API=http://localhost:4100 npx tsx parity/fixture.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';

const API = process.env.PARITY_API ?? 'http://localhost:4100';
const EMAIL = 'parity@rip.local';
const PASSWORD = 'parity-password';
const OUT = new URL('./out/', import.meta.url);

let token = '';
async function call<T>(method: string, path: string, body?: unknown, idem?: string): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-dev-region': 'US-NC',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(idem ? { 'idempotency-key': idem } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json()) as T & { error?: { code: string; message: string } };
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${json.error?.code} ${json.error?.message}`);
  return json;
}

async function signIn(email: string): Promise<string> {
  token = '';
  const start = await call<{ devCode: string }>('POST', '/auth/email/start', { email, password: PASSWORD });
  return (token = (await call<{ token: string }>('POST', '/auth/email/verify', { email, code: start.devCode })).token);
}

// Mid-onboarding accounts: "fresh" has only signed up (the eligibility step comes next);
// "eligible" has passed eligibility (How it works comes next).
const fresh = await signIn('fresh@rip.local');
const eligible = await signIn('eligible@rip.local');
const eligibleMe = await call<{ user: { termsAcceptedAt: string | null } }>('GET', '/me');
if (!eligibleMe.user.termsAcceptedAt) await call('PUT', '/me/eligibility', { region: 'NC', acceptTerms: true });

await signIn(EMAIL);
const me = await call<{ user: { onboardedAt: string | null; username: string | null } }>('GET', '/me');

if (!me.user.onboardedAt) {
  await call('PUT', '/me/eligibility', { region: 'NC', acceptTerms: true });
  await call('PUT', '/me/address', { line1: '100 E Franklin St', line2: null, city: 'Chapel Hill', region: 'NC', postalCode: '27514', recipientName: 'Parity Tester' });
  await call('POST', '/me/onboarding/complete', {});
  await call('PUT', '/me/username', { username: 'parity' });
  await call('POST', '/wallet/deposit', { amountCents: '100000' }, 'parity-deposit-1');
  const { packs } = await call<{ packs: { id: string; slug: string; priceCents: string }[] }>('GET', '/packs');
  // One pull from each of the cheaper packs, kept in the collection.
  const cheap = packs.filter((p) => BigInt(p.priceCents) <= 10_000n).slice(0, 6);
  for (const [i, p] of cheap.entries()) {
    const { pull } = await call<{ pull: { id: string } }>('POST', `/packs/${p.id}/purchase`, { expectedPriceCents: p.priceCents }, `parity-buy-${i}`);
    await call('POST', `/pulls/${pull.id}/vault`, {});
  }
}

mkdirSync(OUT, { recursive: true });
writeFileSync(new URL('session.json', OUT), JSON.stringify({ token, sessions: { parity: token, fresh, eligible }, email: EMAIL, api: API }, null, 2));
console.log(`parity session ready (${EMAIL}); token in parity/out/session.json`);
