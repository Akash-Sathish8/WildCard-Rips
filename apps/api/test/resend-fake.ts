import { randomUUID } from 'node:crypto';

export interface SentEmail {
  from: string;
  to: string[];
  subject: string;
  text: string;
}

/**
 * Resend's POST /emails with its real Idempotency-Key rules (CLAUDE.md rule 3): a key is 1 to 256
 * characters, a used key with the same body gets the first answer again and sends nothing, and with
 * another body gets 409 `invalid_idempotent_request` (seen in production, 2027-01-02).
 * `sent` is what was delivered, `requests` every call.
 */
export function fakeResend(): { fetch: typeof fetch; sent: SentEmail[]; requests: Array<{ url: string; headers: Headers; body: string; status: number }> } {
  const sent: SentEmail[] = [];
  const requests: Array<{ url: string; headers: Headers; body: string; status: number }> = [];
  const byKey = new Map<string, { body: string; id: string }>();
  const doFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    const body = String(init?.body);
    const answer = (status: number, said: unknown) => {
      requests.push({ url: String(url), headers, body, status });
      return Response.json(said, { status });
    };
    const key = headers.get('idempotency-key');
    if (key !== null && (key.length < 1 || key.length > 256)) return answer(400, { name: 'invalid_idempotency_key', message: 'The key must be between 1-256 chars.' });
    const before = key === null ? undefined : byKey.get(key);
    if (before && before.body !== body) return answer(409, { name: 'invalid_idempotent_request', message: 'Same idempotency key used with a different request payload.' });
    if (before) return answer(200, { id: before.id });
    const id = randomUUID();
    if (key !== null) byKey.set(key, { body, id });
    sent.push(JSON.parse(body) as SentEmail);
    return answer(200, { id });
  }) as typeof fetch;
  return { fetch: doFetch, sent, requests };
}
