import type { AlertSink } from '@rip/core';
import type { PayoutsProvider } from './coinflow';

/**
 * Withdrawals without a payout provider (card-only processors such as NMI): people do it.
 * - ID check: the first request alerts ops, who check the person's ID (by email) and record the
 *   result with `ops user:kyc <user> verified|rejected`. Until then the check is `pending`.
 * - Where the money goes: a bank transfer, details collected by email.
 * - Payout: ops sends the transfer and records it with `ops wd:pay <id> <reference>`.
 */
export function manualPayouts(opts: { alerts: AlertSink; supportEmail: string; now?: () => number }): PayoutsProvider {
  const now = opts.now ?? Date.now;
  // One alert per person per hour, however often they tap Withdraw while the check is pending.
  const lastAlert = new Map<string, number>();
  return {
    name: 'manual',
    async verifyIdentity(info) {
      const last = lastAlert.get(info.userId) ?? 0;
      if (now() - last > 3_600_000) {
        lastAlert.set(info.userId, now());
        await opts.alerts.send({
          severity: 'warning',
          code: 'KYC_REVIEW_REQUESTED',
          message: `ID check requested by ${info.email}. Ask for a photo ID, compare it with \`ops user:identity ${info.email}\`, then \`ops user:kyc ${info.email} verified\` (or rejected).`,
          data: { userId: info.userId, email: info.email },
        });
      }
      return { status: 'pending', url: null };
    },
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
