/**
 * Creating an account or signing in: which of the two the sheet is for. The server takes both the same
 * way (it never says up front whether an email has an account), so this only decides what the sheet
 * says, asks the browser's password manager for, and suggests when it turns out to be the other one.
 */
export type AccountWay = 'signup' | 'signin';

/** This browser has been signed in before: whoever it is most likely has an account. */
const KNOWN = 'rip.known';
/** The way in under way in this tab: a reload, or a trip to Google's page, comes back to the same one. */
const NOW = 'rip.gate.way';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const storage = (kind: 'localStorage' | 'sessionStorage'): Store | null => {
  try {
    return window[kind];
  } catch {
    return null;
  }
};

/** What to open on when they didn't say (Rip, Add funds): a new browser is most likely a new player. */
export function usualWay(store: Store | null = storage('localStorage')): AccountWay {
  try {
    return store?.getItem(KNOWN) ? 'signin' : 'signup';
  } catch {
    return 'signup';
  }
}

export function rememberKnown(store: Store | null = storage('localStorage')): void {
  try {
    store?.setItem(KNOWN, '1');
  } catch {
    // Private mode: the sheet opens on Create account, one tap from Sign in.
  }
}

export function readWay(store: Store | null = storage('sessionStorage')): AccountWay | null {
  try {
    const v = store?.getItem(NOW);
    return v === 'signup' || v === 'signin' ? v : null;
  } catch {
    return null;
  }
}

export function saveWay(way: AccountWay | null, store: Store | null = storage('sessionStorage')): void {
  try {
    if (way) store?.setItem(NOW, way);
    else store?.removeItem(NOW);
  } catch {
    // Storage off: a reload opens on the usual one.
  }
}
