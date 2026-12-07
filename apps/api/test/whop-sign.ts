import { createHmac, randomUUID } from 'node:crypto';

/** Headers for a webhook body signed the way Whop signs (Standard Webhooks, `ws_…` key used as-is). */
export function whopSignedHeaders(body: string, secret: string, timestamp = Math.floor(Date.now() / 1000)): Record<string, string> {
  const id = `msg_${randomUUID().replaceAll('-', '')}`;
  const sig = createHmac('sha256', Buffer.from(secret, 'utf8')).update(`${id}.${timestamp}.${body}`).digest('base64');
  return { 'content-type': 'application/json', 'webhook-id': id, 'webhook-timestamp': String(timestamp), 'webhook-signature': `v1,${sig}` };
}
