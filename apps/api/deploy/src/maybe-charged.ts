/**
 * POST /wallet/deposits/:id/apple-pay charges a wallet. When the connection to the API is lost while it runs,
 * Whop may have taken the money: the Worker must not answer BUSY, which the apps read as "nothing was
 * charged, try again" (walletPayStatus.ts, DepositInFlight.swift), and a new sheet would pay a second time.
 * It answers what the API itself does when Whop's answer is lost: the apps then watch the deposit.
 */
export const mayHaveCharged = (method: string, path: string): boolean => method === 'POST' && /^\/wallet\/deposits\/[^/]+\/apple-pay\/?$/i.test(path);

export const UNCONFIRMED = { code: 'PAYMENT_UNCONFIRMED', message: "We couldn't confirm that payment yet. If it went through, your balance will update.", details: { reason: 'edge' } } as const;
