import type { FastifyReply, FastifyRequest } from 'fastify';
import { DomainError } from '@rip/core';
import { SESSION_TTL_MS } from './auth';

/**
 * Browser sessions. The iOS app keeps its session token in the Keychain and sends it as a
 * Bearer header. The web app never sees the token: sign-in sets it as an httpOnly cookie,
 * so script injected into the page can't read it.
 *
 * In production the cookie is `__Host-rip_session` (Secure, no Domain, Path=/: bound to the
 * API's exact host). Local development over plain http uses `rip_session` without Secure,
 * because Safari won't store a Secure cookie for http://localhost.
 *
 * A cookie is sent by the browser on its own, so cookie-authenticated writes are checked
 * for cross-site forgery: they must come from an allow-listed Origin (see `assertSameOrigin`).
 */

/** A request from the web app (it sends `X-Rip-Client: web`). Decides cookie vs token in the response. */
export function isWebClient(req: FastifyRequest): boolean {
  return req.headers['x-rip-client'] === 'web';
}

export interface WebSessionConfig {
  /** Secure cookies (`__Host-` prefix). True in production. */
  secure: boolean;
  /** Origins the web app is served from, e.g. https://app.ripwildcard.com. */
  origins: readonly string[];
}

export const cookieName = (secure: boolean) => (secure ? '__Host-rip_session' : 'rip_session');

/** The session token from the request's Cookie header, if any. */
export function cookieToken(req: FastifyRequest, cfg: WebSessionConfig): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  const name = cookieName(cfg.secure);
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    const value = part.slice(eq + 1).trim();
    return /^[A-Za-z0-9_-]{20,}$/.test(value) ? value : null;
  }
  return null;
}

function serialize(cfg: WebSessionConfig, value: string, maxAgeSeconds: number): string {
  const attrs = [`${cookieName(cfg.secure)}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`];
  if (cfg.secure) attrs.push('Secure');
  return attrs.join('; ');
}

export function setSessionCookie(reply: FastifyReply, cfg: WebSessionConfig, token: string): void {
  reply.header('set-cookie', serialize(cfg, token, Math.floor(SESSION_TTL_MS / 1000)));
}

export function clearSessionCookie(reply: FastifyReply, cfg: WebSessionConfig): void {
  reply.header('set-cookie', serialize(cfg, '', 0));
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Cross-site request forgery guard for cookie-authenticated requests. Browsers always send
 * Origin on cross-origin requests and on same-origin POST/PUT/DELETE, so a write that carries
 * the session cookie must name one of our origins. (SameSite=Lax already keeps the cookie off
 * cross-site POSTs; this also covers sibling subdomains and older browsers.)
 */
export function assertSameOrigin(req: FastifyRequest, cfg: WebSessionConfig): void {
  if (SAFE_METHODS.has(req.method)) return;
  const origin = req.headers.origin;
  if (!origin || !cfg.origins.includes(origin)) {
    throw new DomainError('FORBIDDEN', 'This request must come from the WildCard app');
  }
}
