/**
 * /link-wallet#t=<code>: link a Solana wallet to a Wildcard account by signing a message with it.
 * Opened from Add funds: on a computer in the same tab (the wallet extension asks), on a phone
 * inside the wallet app's own browser (Phantom, Solflare), where there is no Wildcard session: the
 * single-use code in the fragment is the authority (it never reaches a server log).
 */
import { useEffect, useState } from 'react';
import { ApiError, api } from '../../api/client';
import { PrimaryButton, SecondaryButton } from '../../design/components';
import { openInWallet, watchSigningWallets, type SigningWallet } from '../../lib/solanaWallets';
import './wallet.css';

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export default function LinkWalletPage() {
  const token = new URLSearchParams(location.hash.slice(1)).get('t');
  const [wallets, setWallets] = useState<SigningWallet[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linked, setLinked] = useState<string | null>(null);

  useEffect(() => watchSigningWallets(setWallets), []);

  const link = async (w: SigningWallet) => {
    if (!token) return;
    setBusy(w.name);
    setError(null);
    try {
      const { address, signature } = await w.signFor(async (addr) => (await api.walletLinkChallenge(token, addr)).message);
      await api.walletLinkComplete(token, signature);
      setLinked(address);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : `${w.name} didn't sign. Try again.`);
    } finally {
      setBusy(null);
    }
  };

  let body;
  if (!token) {
    body = <p className="ios-sheet-error" role="alert">This link is incomplete. Start again from Add funds in Wildcard.</p>;
  } else if (linked) {
    body = (
      <>
        <p className="link-wallet-done" role="status">Linked {short(linked)}</p>
        <p className="ios-sheet-note">USDC you send from this wallet to Wildcard now goes to your balance. Any amount.</p>
        <PrimaryButton type="button" onClick={() => location.assign('/wallet')}>
          Back to Wildcard
        </PrimaryButton>
      </>
    );
  } else if (wallets === null) {
    body = <span className="spinner tertiary" aria-busy="true" />;
  } else if (wallets.length === 0) {
    const here = location.href;
    body = (
      <>
        <p className="ios-sheet-note">No wallet in this browser. Open this page in your wallet app:</p>
        <div className="link-wallet-list">
          {(Object.keys(openInWallet) as Array<keyof typeof openInWallet>).map((name) => (
            <SecondaryButton key={name} type="button" onClick={() => location.assign(openInWallet[name](here))}>
              Open in {name}
            </SecondaryButton>
          ))}
        </div>
        <p className="t-footnote tertiary">Cash App and exchanges can't be linked. Use the exact amount for those.</p>
      </>
    );
  } else {
    body = (
      <>
        <div className="link-wallet-list">
          {wallets.map((w) => (
            <SecondaryButton key={w.name} type="button" loading={busy === w.name} disabled={busy !== null} onClick={() => void link(w)}>
              <img src={w.icon} alt="" width={22} height={22} className="link-wallet-icon" />
              Link {w.name}
            </SecondaryButton>
          ))}
        </div>
        {error && (
          <p className="ios-sheet-error" role="alert">
            {error}
          </p>
        )}
        <p className="t-footnote tertiary">Signing proves the wallet is yours. It doesn't send anything or cost a fee.</p>
      </>
    );
  }

  return (
    <main className="center-screen link-wallet">
      <div className="link-wallet-card">
        <h1>Link your wallet</h1>
        {!linked && <p className="ios-sheet-note">Sign once. After that, USDC you send from it is added to your balance, any amount.</p>}
        {body}
      </div>
    </main>
  );
}
