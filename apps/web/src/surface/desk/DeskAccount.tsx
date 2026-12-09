/** The desk top bar's right end: the balance (Add funds) or Sign in, on every tab. */
import { useState } from 'react';
import { AccountPill } from '../../features/auth/AccountGate';
import { DepositSheet } from '../../features/wallet/DepositSheet';

export default function DeskAccount() {
  const [adding, setAdding] = useState(false);
  return (
    <>
      <AccountPill onAddFunds={() => setAdding(true)} />
      <DepositSheet open={adding} onClose={() => setAdding(false)} />
    </>
  );
}
