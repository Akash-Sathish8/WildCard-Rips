/**
 * The client seed is picked here, on the player's device, and sent only for a server seed hash the
 * device has already been shown. A new pair starts on a stand-in the server picked (apps that
 * never send a seed still draw with it): `clientSeedSource` says which one is active.
 */
import type { FairnessState } from '../../api/types';

/** 16 random bytes from the browser, as base64url (22 of the 64 characters a client seed allows). */
export function generateDeviceClientSeed(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export type SendDeviceSeed = (clientSeed: string, serverSeedHash: string) => Promise<FairnessState>;

const inFlight = new Map<string, Promise<FairnessState | null>>();

/**
 * Replace the server's stand-in with a seed from this device, once per commitment. Resolves to the
 * state to show, or null when nothing changed (already device-picked, or the request failed: the
 * stand-in stays active and disclosed, and the next load tries again).
 */
export function ensureDeviceClientSeed(state: FairnessState, send: SendDeviceSeed): Promise<FairnessState | null> {
  if (state.clientSeedSource !== 'server') return Promise.resolve(null);
  const key = state.serverSeedHash;
  let pending = inFlight.get(key);
  if (!pending) {
    pending = send(generateDeviceClientSeed(), key)
      .catch(() => null)
      .finally(() => inFlight.delete(key));
    inFlight.set(key, pending);
  }
  return pending;
}

/** One short line saying who picked the active client seed. */
export function clientSeedSourceNote(state: FairnessState | null | undefined): string | null {
  if (!state?.clientSeedSource) return null;
  return state.clientSeedSource === 'device'
    ? 'Your client seed was set from your device.'
    : 'Your client seed is a stand-in our server picked. Save your own to replace it.';
}
