/**
 * The player closed the Apple Pay / Google Pay sheet: not an error, nothing to show or report.
 * By Whop's documented code only (`payment_request_cancelled`, @whop/elements payments.d.ts):
 * never by words in a message. A message like "card canceled" is a refusal that must be
 * reported, not a closed sheet (CLAUDE.md, money rule 1).
 */
export function isWalletCancel(e: unknown): boolean {
  const code = (e as { code?: unknown } | null)?.code;
  return (typeof code === 'string' && code.toLowerCase() === 'payment_request_cancelled') || (e instanceof DOMException && e.name === 'AbortError');
}
