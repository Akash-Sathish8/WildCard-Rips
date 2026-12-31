import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { Status } from '@rip/data/queries';

const addDays = (iso: string, n: number): string => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export interface Loaded<T> {
  data: T | undefined;
  /** A newer answer is on its way; `data` is the last one. */
  loading: boolean;
  error: string | null;
}

export async function ask<T>(url: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { credentials: 'same-origin', ...init });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    // An expired sign-in is a redirect to another site, which a page can't follow: it looks like this too.
    throw new Error('You’re offline or signed out. Reload the page.', { cause: err });
  }
  const body = (res.headers.get('content-type')?.includes('json') ? await res.json() : null) as (T & { error?: string }) | null;
  if (!res.ok) throw new Error(res.status === 403 ? 'You’re signed out. Reload the page.' : (body?.error ?? `Something went wrong (${res.status})`));
  return body as T;
}

/** The last answer to each question, so going back to a page shows it at once while it is asked again. */
const seen = new Map<string, unknown>();

/** Goes up each time the numbers change, and every page asks again. */
export const Version = createContext(0);
/** Makes every page ask again now, after something was saved here. */
export const Reload = createContext<() => void>(() => {});

/** GET /api/<path>. Keeps the last answer on screen while the next loads: no flash, no jump. */
export function useApi<T>(path: string, params: Record<string, string | number | null | undefined> = {}): Loaded<T> {
  const version = useContext(Version);
  const query = Object.entries(params).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');
  const url = `/api/${path}${query ? `?${query}` : ''}`;
  const [state, setState] = useState<Loaded<T>>(() => ({ data: seen.get(url) as T | undefined, loading: true, error: null }));
  useEffect(() => {
    const stop = new AbortController();
    setState((s) => ({ data: (seen.get(url) as T | undefined) ?? s.data, loading: true, error: null }));
    ask<T>(url, { signal: stop.signal })
      .then((data) => {
        seen.set(url, data);
        setState({ data, loading: false, error: null });
      })
      .catch((err: Error) => {
        if (!stop.signal.aborted) setState((s) => ({ data: s.data, loading: false, error: err.message }));
      });
    return () => stop.abort();
  }, [url, version]);
  return state;
}

export const StatusContext = createContext<Status | null>(null);
export function useStatus(): Status {
  const s = useContext(StatusContext);
  if (!s) throw new Error('No status');
  return s;
}

export const RANGES = [
  { key: '7d', label: '7 days', days: 7 },
  { key: '30d', label: '30 days', days: 30 },
  { key: '90d', label: '90 days', days: 90 },
  { key: 'all', label: 'All time', days: null },
  { key: 'custom', label: 'Custom', days: null },
] as const;
export type RangeKey = (typeof RANGES)[number]['key'];

export interface RangeState {
  key: RangeKey;
  from: string;
  to: string;
  set(next: { range: RangeKey; from?: string; to?: string }): void;
}

const isDay = (v: string | null): v is string => v !== null && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** The dates live in the address bar, so a view can be shared and survives a reload. */
export function useRange(): RangeState {
  const { asOf, firstDay } = useStatus();
  const [search, setSearch] = useSearchParams();
  const latest = useRef(search);
  latest.current = search;
  return useMemo(() => {
    let key: RangeKey = RANGES.find((r) => r.key === search.get('range'))?.key ?? '30d';
    const [a, b] = [search.get('from'), search.get('to')];
    if (key === 'custom' && !(isDay(a) && isDay(b) && a <= b)) key = '30d';
    const days = RANGES.find((r) => r.key === key)!.days;
    const [from, to] = key === 'custom' ? [a!, b!] : [days ? addDays(asOf, 1 - days) : firstDay, asOf];
    return {
      key, from, to,
      set(next) {
        const q = new URLSearchParams(latest.current);
        q.set('range', next.range);
        for (const k of ['from', 'to'] as const) {
          if (next.range === 'custom') q.set(k, next[k] ?? (k === 'from' ? from : to));
          else q.delete(k);
        }
        setSearch(q, { replace: true });
      },
    };
  }, [asOf, firstDay, search, setSearch]);
}
