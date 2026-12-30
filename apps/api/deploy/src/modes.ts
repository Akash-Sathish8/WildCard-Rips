/**
 * The maintenance switch, flipped without a deploy (KV key "mode" in the MODE namespace):
 *   open      normal (also when the key or the binding is missing)
 *   readonly  reads work; every write answers 503 MAINTENANCE (Whop webhooks, Sign out and ops still go)
 *   closed    everything answers 503 MAINTENANCE except Whop webhooks, health checks, Sign out and ops
 *   frozen    closed, and Whop's webhooks too (Whop retries them: 30 s, 2, 8, 30 min, ...), and the
 *             5-minute jobs tick is skipped, and ops commands: nothing writes at all. For moving the database.
 *   pnpm exec wrangler kv key put mode readonly --binding MODE --remote   (from apps/api/deploy)
 */
export type Mode = 'open' | 'readonly' | 'closed' | 'frozen';

export function parseMode(raw: string | null): Mode {
  return raw === 'readonly' || raw === 'closed' || raw === 'frozen' ? raw : 'open';
}

/** Whether `mode` answers this request with 503 MAINTENANCE. `path` is the decoded path, as the API routes it. */
export function refusedInMode(mode: Mode, method: string, path: string): boolean {
  if (mode === 'open') return false;
  if (path === '/health' || path === '/health/ready') return false;
  const preflight = method === 'OPTIONS';
  if (mode === 'frozen') return !preflight;
  if (path.startsWith('/webhooks/')) return false;
  // The ops commands (behind OPS_SECRET): the switches, holds and pauses are needed most while the
  // site is closed. Before 2026-12-19 these modes refused them, so a flag set after closing never went.
  if (method === 'POST' && path === '/ops/run') return false;
  // Read-only and closed still let a player sign out: "signed out" on a shared phone must be true.
  if (method === 'POST' && path === '/auth/logout') return false;
  if (mode === 'closed') return !preflight;
  return method !== 'GET' && method !== 'HEAD' && !preflight;
}
