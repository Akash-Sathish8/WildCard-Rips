/**
 * Solana wallets in this browser (Phantom, Solflare, Backpack, …), found through the Wallet
 * Standard, the registry every current Solana wallet announces itself in (their extensions and
 * their in-app browsers alike). Used only to link a wallet: connect, then sign a plain-text message.
 * Nothing here can send a transaction.
 */
import { getWallets } from '@wallet-standard/app';
import type { Wallet, WalletAccount } from '@wallet-standard/base';
import { SolanaSignMessage, type SolanaSignMessageFeature } from '@solana/wallet-standard-features';

const CONNECT = 'standard:connect';
const SOLANA_MAINNET = 'solana:mainnet';

interface ConnectFeature {
  [CONNECT]: { connect(input?: { silent?: boolean }): Promise<{ accounts: readonly WalletAccount[] }> };
}

export interface SigningWallet {
  name: string;
  icon: string;
  /** Connect (the wallet asks the player), then sign `messageFor(address)` with that account. */
  signFor(messageFor: (address: string) => Promise<string>): Promise<{ address: string; signature: string }>;
}

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

function usable(w: Wallet): boolean {
  return CONNECT in w.features && SolanaSignMessage in w.features && w.chains.some((c) => c.startsWith('solana:'));
}

function wrap(w: Wallet): SigningWallet {
  return {
    name: w.name,
    icon: w.icon,
    async signFor(messageFor) {
      const { accounts } = await (w.features as unknown as ConnectFeature)[CONNECT].connect();
      const account = accounts.find((a) => a.chains.includes(SOLANA_MAINNET)) ?? accounts[0];
      if (!account) throw new Error(`${w.name} didn't share an account`);
      const message = await messageFor(account.address);
      const [out] = await (w.features as unknown as SolanaSignMessageFeature)[SolanaSignMessage].signMessage({ account, message: new TextEncoder().encode(message) });
      if (!out) throw new Error(`${w.name} didn't sign`);
      return { address: account.address, signature: toBase64(out.signature) };
    },
  };
}

/** The wallets available now, and a subscription for ones that register later (extensions load late). */
export function watchSigningWallets(onChange: (wallets: SigningWallet[]) => void): () => void {
  const registry = getWallets();
  const emit = () => onChange(registry.get().filter(usable).map(wrap));
  emit();
  const offRegister = registry.on('register', emit);
  const offUnregister = registry.on('unregister', emit);
  return () => {
    offRegister();
    offUnregister();
  };
}

/** Open a page inside a wallet app's own browser (phones without a wallet extension). */
export const openInWallet = {
  Phantom: (url: string) => `https://phantom.app/ul/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(new URL(url).origin)}`,
  Solflare: (url: string) => `https://solflare.com/ul/v1/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(new URL(url).origin)}`,
} as const;
