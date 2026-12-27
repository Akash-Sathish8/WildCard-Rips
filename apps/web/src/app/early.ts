/**
 * The packs, and a linked pack's own page, that public/early.js asked for while this script was on
 * its way. Each is handed over once, and only if it was asked the way the app would ask now; null
 * means ask as usual.
 */
import type { api } from '../api/client';

type Packs = Awaited<ReturnType<typeof api.packs>>;
type Pack = Awaited<ReturnType<typeof api.pack>>;

interface Early {
  api: string;
  shared: boolean;
  packs: Promise<Packs | null> | null;
  pack: Promise<Pack | null> | null;
}

declare global {
  interface Window {
    __early?: Early;
  }
}

/** Longer than this and it's a stalled connection: ask again, with the app's own time limit. */
export const EARLY_WAIT_MS = 6_000;

export async function takeEarly<K extends 'packs' | 'pack'>(kind: K, early: Early | undefined, base: string, shared: boolean): Promise<Awaited<Early[K]>> {
  const asked = early?.[kind];
  if (!early || !asked) return null as Awaited<Early[K]>;
  early[kind] = null;
  if (early.api !== base || early.shared !== shared) return null as Awaited<Early[K]>;
  let timer = 0;
  const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), EARLY_WAIT_MS) as unknown as number));
  try {
    return (await Promise.race([asked as Promise<unknown>, late])) as Awaited<Early[K]>;
  } finally {
    clearTimeout(timer);
  }
}
