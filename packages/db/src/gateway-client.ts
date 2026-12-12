/**
 * The container's side of the D1 gateway: HTTP to the Worker (intercepted on the way out of the
 * container, so it never crosses the internet). A 409 is D1 refusing the batch (definite); any
 * other failure leaves the outcome unknown, which the replicator settles.
 */
import { D1Rejected, type D1Transport, type Statement } from './replication';

/** D1's own execution time, summed by statement (first 60 characters), since boot: ops db:stats. */
export const d1Timings = new Map<string, { n: number; ms: number }>();

export function gatewayTransport(baseUrl: string, secret: string, opts: { timeoutMs?: number; fetch?: typeof fetch } = {}): D1Transport {
  const doFetch = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 20_000;
  async function post(path: string, body: unknown): Promise<Response> {
    return doFetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-d1-secret': secret },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  }
  return {
    async batch(statements: Statement[]) {
      const res = await post('/batch', { statements });
      if (res.status === 200) {
        const body = (await res.json().catch(() => null)) as { ms?: number[] } | null;
        body?.ms?.forEach((ms, i) => {
          const key = (statements[i]?.sql ?? '').replace(/\s+/g, ' ').slice(0, 60);
          const t = d1Timings.get(key) ?? { n: 0, ms: 0 };
          t.n++;
          t.ms += ms;
          if (d1Timings.size < 50 || d1Timings.has(key)) d1Timings.set(key, t);
        });
        return;
      }
      const text = await res.text().catch(() => '');
      if (res.status === 409) throw new D1Rejected(text || 'D1 refused the batch');
      throw new Error(`D1 gateway: HTTP ${res.status} ${text.slice(0, 300)}`);
    },
    async query<T>(sql: string, params: Array<string | number | null> = []) {
      const res = await post('/query', { sql, params });
      if (res.status !== 200) throw new Error(`D1 gateway query: HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 300)}`);
      return ((await res.json()) as { rows: T[] }).rows;
    },
  };
}
