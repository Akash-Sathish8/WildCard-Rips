/**
 * The DOWN alarm's second way out: Cloudflare's own email (the Worker's `send_email` binding,
 * through Email Routing on ripwildcard.com, to its verified destination). Resend carries sign-in
 * codes and every other alert on one key and one daily quota; when that runs out, or Resend is
 * down, the alarm saying the site is down must still arrive. Used only when Resend refuses it.
 */

/** A plain-text email as the raw message the binding sends. Header values are kept to one line. */
export function plainMime(p: { from: string; to: string; subject: string; text: string; date: Date; id: string }): string {
  const line = (v: string) => v.replace(/[\r\n]+/g, ' ');
  const domain = p.from.split('@')[1] ?? 'ripwildcard.com';
  return [
    `From: Wildcard alerts <${line(p.from)}>`,
    `To: ${line(p.to)}`,
    `Subject: ${line(p.subject)}`,
    `Date: ${p.date.toUTCString()}`,
    `Message-ID: <${line(p.id)}@${domain}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    p.text.replace(/\r?\n/g, '\r\n'),
    '',
  ].join('\r\n');
}
