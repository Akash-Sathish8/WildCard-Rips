/**
 * Signing out in one tab ends the session for every tab (the cookie is shared), but the others
 * only found out at their next /me: until then they kept showing the account. So the tab that
 * signs out says so at once, on a BroadcastChannel, and in localStorage for browsers without one
 * (a storage event reaches the other tabs). No imports: tested on its own.
 */
export const SIGNED_OUT_CHANNEL = 'rip.signed-out';
export const SIGNED_OUT_KEY = 'rip.signedOut';

type Listener = (e: { key: string | null; newValue: string | null }) => void;

interface Tabs {
  BroadcastChannel?: typeof BroadcastChannel;
  localStorage?: Pick<Storage, 'setItem' | 'removeItem'>;
  addEventListener?: (type: 'storage', fn: Listener) => void;
  removeEventListener?: (type: 'storage', fn: Listener) => void;
}

const here = () => globalThis as unknown as Tabs;
const channelIn = (tabs: Tabs) => (typeof tabs.BroadcastChannel === 'function' ? new tabs.BroadcastChannel(SIGNED_OUT_CHANNEL) : null);

/** This tab signed out: every other open tab forgets the account now. */
export function announceSignOut(tabs: Tabs = here()): void {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    const channel = channelIn(tabs);
    channel?.postMessage(id);
    channel?.close();
  } catch {
    // The storage event still carries it.
  }
  try {
    tabs.localStorage?.setItem(SIGNED_OUT_KEY, id);
    tabs.localStorage?.removeItem(SIGNED_OUT_KEY);
  } catch {
    // Blocked storage: the channel carried it, or the next /me does.
  }
}

/** Another tab signed out. Heard once each time, however many ways it arrives. Returns the unsubscribe. */
export function onSignOutElsewhere(then: () => void, tabs: Tabs = here()): () => void {
  const heard = new Set<string>();
  const hear = (id: unknown) => {
    if (typeof id !== 'string' || !id || heard.has(id)) return;
    heard.add(id);
    then();
  };
  let channel: BroadcastChannel | null = null;
  try {
    channel = channelIn(tabs);
    if (channel) channel.onmessage = (e: MessageEvent) => hear(e.data);
  } catch {
    channel = null;
  }
  const onStorage: Listener = (e) => {
    if (e.key === SIGNED_OUT_KEY) hear(e.newValue);
  };
  tabs.addEventListener?.('storage', onStorage);
  return () => {
    channel?.close();
    tabs.removeEventListener?.('storage', onStorage);
  };
}
