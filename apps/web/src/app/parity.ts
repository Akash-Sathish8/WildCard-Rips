/**
 * Development only (removed from production builds): lets apps/web/parity capture the app the way
 * the iPhone shows it. `?parity=62,34` sets the safe-area insets (desktop WebKit reports none),
 * and `?api=` points the app at the parity API. Both stick for the tab (sessionStorage).
 */
export interface ParityOverrides {
  safe: [number, number] | null;
  api: string | null;
}

function read(): ParityOverrides {
  if (!import.meta.env.DEV) return { safe: null, api: null };
  const q = new URLSearchParams(location.search);
  const store = (k: string, v: string | null) => {
    try {
      if (v) sessionStorage.setItem(k, v);
      return v ?? sessionStorage.getItem(k);
    } catch {
      return v;
    }
  };
  const safeRaw = store('parity.safe', q.get('parity'));
  const api = store('parity.api', q.get('api'));
  const safe = safeRaw && /^\d+,\d+$/.test(safeRaw) ? (safeRaw.split(',').map(Number) as [number, number]) : null;
  return { safe, api: api && /^https?:\/\/localhost(:\d+)?$/.test(api) ? api : null };
}

export const PARITY = read();

export function applyParity(): void {
  if (!PARITY.safe) return;
  const root = document.documentElement.style;
  root.setProperty('--safe-top', `${PARITY.safe[0]}px`);
  root.setProperty('--safe-bottom', `${PARITY.safe[1]}px`);
  document.documentElement.dataset.parity = '';
}
