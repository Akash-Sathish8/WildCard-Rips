/**
 * The dashboard's API, run by the data Worker in production and by Vite's dev server. Who may call
 * it is decided before this runs.
 */
import { BadCost, addCosts, removeCost } from './costs';
import { DATASETS, type DatasetName } from './dictionary';
import { addDays } from './model';
import { BadRange, checkRange, csvOf, dataPage, growth, money, operations, overview, packs, player, players, profit, status, type Range } from './queries';
import type { Refreshed } from './refresh';
import type { ServingDb } from './serving';

export interface ApiDeps {
  db: ServingDb;
  /** The email Cloudflare Access verified, or `local`. */
  who: string;
  refresh?: () => Promise<Refreshed>;
  now?: () => Date;
}

const json = (body: unknown, code = 200): Response => new Response(JSON.stringify(body), { status: code, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store' } });

/** Answers /api/*. Null for any other path. */
export async function handleApi(request: Request, deps: ApiDeps): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!path.startsWith('/api/')) return null;
  const q = url.searchParams;
  const { db } = deps;
  try {
    if (path === '/api/refresh') {
      // The header can't be sent from another site without asking first, which nothing here allows.
      if (request.method !== 'POST' || !request.headers.get('x-wildcard')) return json({ error: 'Not allowed' }, 405);
      if (!deps.refresh) return json({ error: 'Nothing to refresh from here' }, 409);
      return json({ result: await deps.refresh() });
    }
    if (path === '/api/costs' || path === '/api/costs/remove') {
      if (request.method !== 'POST' || !request.headers.get('x-wildcard')) return json({ error: 'Not allowed' }, 405);
      const text = await request.text();
      let body: unknown = null;
      try {
        body = text.length <= 10_000 ? JSON.parse(text) : null;
      } catch { /* Refused below, as anything else unreadable. */ }
      const now = deps.now?.() ?? new Date();
      if (path === '/api/costs') await addCosts(db, body, deps.who, now);
      else await removeCost(db, (body as { id?: unknown } | null)?.id, deps.who, now);
      return json({ ok: true });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'Read only' }, 405);
    const s = await status(db);
    if (path === '/api/status') return json(s);
    if (!s) return json({ error: 'No data yet' }, 409);

    const to = q.get('to') || s.asOf;
    const asked = (): Range => checkRange({ from: q.get('from') || addDays(to, -29), to });
    switch (path) {
      case '/api/overview': return json(await overview(db, asked(), s));
      case '/api/money': return json(await money(db, asked(), s));
      case '/api/profit': return json(await profit(db, asked(), s));
      case '/api/packs': return json(await packs(db, asked(), q.get('category')));
      case '/api/players': return json(await players(db, asked(), s, { sort: q.get('sort'), stage: q.get('stage'), limit: Number(q.get('limit')) }));
      case '/api/growth': return json(await growth(db, asked(), s));
      case '/api/operations': return json(await operations(db, s));
      case '/api/data': return json(await dataPage(db));
    }
    const one = /^\/api\/players\/(p_[0-9a-f]+)$/.exec(path)?.[1];
    if (one) {
      const found = await player(db, one);
      return found ? json(found) : json({ error: 'No such player' }, 404);
    }
    const name = /^\/api\/csv\/([a-z]+)$/.exec(path)?.[1];
    if (name && Object.hasOwn(DATASETS, name)) {
      const { csv, rows } = await csvOf(db, name as DatasetName, q.has('from') ? asked() : null);
      await db.batch([{ sql: `INSERT INTO downloads (at, who, dataset, rows) VALUES (?, ?, ?, ?)`, params: [(deps.now?.() ?? new Date()).toISOString(), deps.who, name, rows] }]);
      return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="wildcard-${name}-${s.asOf}.csv"`, 'cache-control': 'private, no-store' } });
    }
    return json({ error: 'Not found' }, 404);
  } catch (err) {
    if (err instanceof BadCost) return json({ error: err.message }, 400);
    if (err instanceof BadRange) return json({ error: err.message }, 400);
    console.error(`data api ${path}: ${err instanceof Error ? err.message : String(err)}`);
    return json({ error: path === '/api/refresh' ? 'The refresh failed. The numbers below are the last good ones.' : 'Something went wrong' }, 500);
  }
}
