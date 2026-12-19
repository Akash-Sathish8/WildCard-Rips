import { describe, expect, it } from 'vitest';
import { plainMime } from '../deploy/src/mail';

describe("the DOWN alarm through Cloudflare's own email", () => {
  it('is a plain-text message with one-line headers (a reason with a line break cannot add a header)', () => {
    const raw = plainMime({ from: 'alerts@ripwildcard.com', to: 'ops@example.com', subject: 'DOWN: api\r\nBcc: x@evil.test', text: 'line one\nline two', date: new Date('2026-12-19T17:00:00Z'), id: 'abc' });
    const [head, body] = raw.split('\r\n\r\n');
    expect(head!.split('\r\n')).toEqual([
      'From: Wildcard alerts <alerts@ripwildcard.com>',
      'To: ops@example.com',
      'Subject: DOWN: api Bcc: x@evil.test',
      'Date: Sat, 19 Dec 2026 17:00:00 GMT',
      'Message-ID: <abc@ripwildcard.com>',
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: 8bit',
    ]);
    expect(body).toBe('line one\r\nline two\r\n');
  });
});
