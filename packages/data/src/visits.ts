/**
 * Our own visit counter. The site's Worker hands each page view over (apps/web/deploy/worker.ts); a
 * person is counted once a day, under where they first came from that day. Their address and browser
 * become a code that only means something on that day, and is deleted after the next.
 */
import { easternDay } from './model';
import type { ServingDb } from './serving';

export interface Visit {
  path: string;
  /** The site they came from. */
  referrer: string | null;
  creator: string | null;
  device: string;
  country: string | null;
  ip: string;
  agent: string;
}

/** Views past this from one visitor in a day are a script's. */
const MOST = 300;
const DEVICES = ['mobile', 'tablet', 'desktop'];
const clean = (text: string | null, most: number): string | null => (text && /^[\w.\-/]+$/.test(text) ? text.slice(0, most).toLowerCase() : null);

/** One name for a site however its links are wrapped: l.instagram.com and m.facebook.com are the apps' own. */
export function siteName(host: string): string {
  const name = host.toLowerCase().replace(/^(www|m|l|lm|out|old|amp)\.(?=[^.]+\.)/, '');
  return name === 't.co' || name === 'twitter.com' ? 'x.com' : name === 'youtu.be' ? 'youtube.com' : name;
}

async function codeFor(secret: string, day: string, v: Visit): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(`visits:${day}:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sum = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${v.ip}\n${v.agent}`)));
  return [...sum.slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function countVisit(db: ServingDb, secret: string, v: Visit, now: number): Promise<void> {
  const path = clean(v.path, 100);
  if (!path || !v.ip) return;
  const day = easternDay(now);
  const [seen] = await db.all<{ views: number }>(`INSERT INTO visit_seen (day, code, views) VALUES (?, ?, 1) ON CONFLICT (day, code) DO UPDATE SET views = views + 1 RETURNING views`, [day, await codeFor(secret, day, v)]);
  if (seen!.views > MOST) return;
  const creator = clean(v.creator, 64);
  const referrer = clean(v.referrer, 100);
  const source = creator ? `creator:${creator}` : referrer ? siteName(referrer) : 'direct';
  await db.batch([
    { sql: `INSERT INTO visit_pages (day, path, views) VALUES (?, ?, 1) ON CONFLICT (day, path) DO UPDATE SET views = views + 1`, params: [day, path] },
    ...(seen!.views === 1
      ? [{ sql: `INSERT INTO visits (day, origin, source, device, country, people) VALUES (?, 'site', ?, ?, ?, 1) ON CONFLICT (day, origin, source, device, country) DO UPDATE SET people = people + 1`, params: [day, source, DEVICES.includes(v.device) ? v.device : 'desktop', v.country === 'US' ? 'US' : 'other'] }]
      : []),
  ]);
}
