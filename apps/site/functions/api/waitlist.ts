// POST /api/waitlist  { email, company? }
// Stores one KV entry per email: `email:<addr>`, with { createdAt, country } as both the value and
// the key's metadata (read by functions/admin/waitlist.ts). Always answers { ok: true } for a
// well-formed email, so the endpoint never reveals who is already on the list. `company` is a
// honeypot: bots fill it, people never see it.

interface Env {
  WAITLIST: KVNamespace;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const LIMIT = 8; // submissions per IP
const WINDOW = 600; // seconds

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  let body: { email?: unknown; company?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'bad_request' }, 400);
  }

  if (typeof body.company === 'string' && body.company.length > 0) return json({ ok: true });

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (email.length > 254 || !EMAIL.test(email)) return json({ ok: false, error: 'invalid_email' }, 400);

  const ip = request.headers.get('cf-connecting-ip') ?? 'local';
  const rateKey = `rate:${ip}`;
  const hits = Number((await env.WAITLIST.get(rateKey)) ?? 0);
  if (hits >= LIMIT) return json({ ok: false, error: 'rate_limited' }, 429);
  await env.WAITLIST.put(rateKey, String(hits + 1), { expirationTtl: WINDOW });

  const key = `email:${email}`;
  // A seeded entry (one with a tag, e.g. "target") is replaced by the person's own sign-up.
  const existing = await env.WAITLIST.get(key);
  if (!existing || isTagged(existing)) {
    const record = { createdAt: new Date().toISOString(), country: request.cf?.country ?? null };
    // The value stays as it always was; the same fields as metadata let /admin/waitlist list every
    // sign-up from list() alone, without a read per key.
    await env.WAITLIST.put(key, JSON.stringify(record), { metadata: record });
  }
  return json({ ok: true });
};

function isTagged(value: string): boolean {
  try {
    const record = JSON.parse(value) as { tag?: unknown };
    return typeof record?.tag === 'string' && record.tag !== '';
  } catch {
    return false;
  }
}
