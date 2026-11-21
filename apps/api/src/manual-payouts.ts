import type { AlertSink } from '@rip/core';
import type { PayoutsProvider } from './coinflow';

/**
 * Withdrawals without a payout provider (card-only processors such as NMI): people do it.
 * - Where the money goes: a bank transfer, details collected by email.
 * - Payout: ops sends the transfer and records it with `ops wd:pay <id> <reference>`.
 * The ID check before the first withdrawal is separate (KYC_PROVIDER, kyc.ts); its `manual`
 * provider is the matching by-hand review.
 */
export function manualPayouts(opts: { supportEmail: string; /** Not used: ID-check alerts moved to kyc.ts. */ alerts?: AlertSink }): PayoutsProvider {
  return {
    name: 'manual',
    async payoutAccountLinkUrl() {
      return `mailto:${opts.supportEmail}?subject=${encodeURIComponent('WildCard withdrawal: bank details')}`;
    },
    async payoutAccount() {
      return { token: 'manual', label: 'Bank transfer (we confirm details by email)', speed: 'standard' };
    },
    async sendPayout({ withdrawalId }) {
      throw new Error(`Payouts are manual: send the bank transfer, then \`ops wd:pay ${withdrawalId} <reference>\``);
    },
  };
}
