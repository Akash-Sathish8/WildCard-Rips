import { rateLimitIp } from './network';

/**
 * Which per-IP limit a request counts against (pure, so it is tested without the Workers runtime).
 * Chosen from the decoded path: the API (Fastify) decodes `%73` to `s` before routing, so a raw path
 * like /auth/email/%73tart would otherwise count against the general limit, not the email one.
 */
export type LimitKind = 'email' | 'catalog' | 'general';

/** The path as the API will route it: decoded; a malformed escape keeps the raw path. */
export function routedPath(pathname: string): string {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

/** What a refused request is told. Apple and Google don't count against the email limit. */
export function refusal(kind: LimitKind): { message: string; retryAfterSeconds: number; details: Record<string, unknown> } {
  return kind === 'email'
    ? { message: 'Too many sign-ins from this network. Try again in a minute, or try Apple or Google.', retryAfterSeconds: 60, details: { retryAfterSeconds: 60, instead: 'social' } }
    : { message: 'Too many requests. Try again in a moment.', retryAfterSeconds: 30, details: {} };
}

/** Who a request counts against, as the API counts it (an IPv6 /64 is one network). Null: Cloudflare gave no address. */
export function limitKey(headers: Headers): string | null {
  const ip = headers.get('cf-connecting-ip');
  return ip ? rateLimitIp(ip) : null;
}

/** The methods that read the catalog. HEAD is one: the API answers it 404 (app.ts), but it is counted as a read. */
const CATALOG_READS = new Set(['GET', 'HEAD']);
const PACK_PATH = /^\/packs\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/**
 * The catalog route (/packs, /packs/:id, /categories) a request reads, spelled one way: from the
 * decoded path (`routedPath`), the pack id in lower case. Null for anything else. The per-IP limit
 * and the edge cache key both decide "catalog" here: apart, /%70acks and HEAD counted as catalog for
 * one and skipped the other, and every spelling of a pack id was its own copy.
 */
export function catalogRoute(method: string, path: string): string | null {
  if (!CATALOG_READS.has(method)) return null;
  if (path === '/packs' || path === '/categories') return path;
  const id = PACK_PATH.exec(path)?.[1];
  return id ? `/packs/${id.toLowerCase()}` : null;
}

export function limitKindFor(path: string, method: string): LimitKind | null {
  if (path.startsWith('/webhooks/')) return null;
  if (method === 'POST' && (path === '/auth/email/start' || path === '/auth/password/reset/start')) return 'email';
  if (catalogRoute(method, path) || (CATALOG_READS.has(method) && path.startsWith('/packs/'))) return 'catalog';
  if (method === 'OPTIONS') return null;
  return 'general';
}
