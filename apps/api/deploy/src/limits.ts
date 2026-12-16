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

export function limitKindFor(path: string, method: string): LimitKind | null {
  if (path.startsWith('/webhooks/')) return null;
  if (method === 'POST' && (path === '/auth/email/start' || path === '/auth/password/reset/start')) return 'email';
  if (method === 'GET' && (path === '/packs' || path.startsWith('/packs/') || path === '/categories')) return 'catalog';
  if (method === 'OPTIONS') return null;
  return 'general';
}
