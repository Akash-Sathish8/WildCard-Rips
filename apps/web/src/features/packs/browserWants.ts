/** The want list's saves in this browser (signed out, or the account's list out of reach). See wants.ts. */

/** The key from when these were called saved items: what people saved then is still there. */
export const SAVED_KEY = 'wildcard.savedProducts.v1';

/** As the server's isProductKey (core accounts/wants.ts): one bad key would refuse the whole lot. */
export function isProductKey(key: unknown): key is string {
  if (typeof key !== 'string' || key.length > 400) return false;
  try {
    const v: unknown = JSON.parse(key);
    if (!Array.isArray(v) || v.length !== 4) return false;
    const [category, title, subtitle, badges] = v as unknown[];
    const words = (x: unknown) => typeof x === 'string';
    return words(category) && category !== '' && words(title) && title !== '' && words(subtitle) && Array.isArray(badges) && badges.every(words) && JSON.stringify(v) === key;
  } catch {
    return false;
  }
}

function read(): ReadonlySet<string> {
  try {
    const keys: unknown = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]');
    if (Array.isArray(keys)) return new Set(keys.filter(isProductKey));
  } catch {
    // Storage may be unavailable. Browsing still works.
  }
  return new Set();
}

let wants: ReadonlySet<string> | null = null;
let kept = true;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

/** The same set until it changes (useSyncExternalStore). */
export const browserWants = (): ReadonlySet<string> => (wants ??= read());
/** False once this browser refused to keep a save: it lasts for this visit only. */
export const keptInBrowser = (): boolean => kept;

function write(next: ReadonlySet<string>): void {
  wants = next;
  try {
    if (next.size > 0) localStorage.setItem(SAVED_KEY, JSON.stringify([...next]));
    else localStorage.removeItem(SAVED_KEY);
    kept = true;
  } catch {
    kept = false;
  }
  tell();
}

export function setBrowserWant(key: string, want: boolean): void {
  const next = new Set(browserWants());
  if (want) next.add(key);
  else next.delete(key);
  write(next);
}

/** Those joined the account: they leave the browser. Anything saved meanwhile stays. */
export function dropBrowserWants(keys: Iterable<string>): void {
  const next = new Set(browserWants());
  for (const k of keys) next.delete(k);
  if (next.size !== browserWants().size) write(next);
}

/** Another tab saved or removed one: read it again. */
const onStorage = (e: StorageEvent) => {
  if (e.key !== SAVED_KEY && e.key !== null) return;
  wants = null;
  tell();
};

export function subscribeWants(listener: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener('storage', onStorage);
    // Nobody was listening since the last screen that shows it: another tab may have changed it.
    if (kept) wants = null;
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('storage', onStorage);
  };
}
