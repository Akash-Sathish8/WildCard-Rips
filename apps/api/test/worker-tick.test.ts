import { describe, expect, it } from 'vitest';
import { tick } from '../deploy/src/tick';

function deps(site: () => Promise<Response>, jobsStatus = 202) {
  const asked: string[] = [];
  return {
    asked,
    d: {
      api: async (req: Request) => {
        asked.push(new URL(req.url).pathname);
        return new URL(req.url).pathname === '/internal/jobs/tick' ? new Response(null, { status: jobsStatus }) : new Response('ok');
      },
      site,
      originSecret: 'o',
      jobSecret: 'j',
    },
  };
}

describe('the 5-minute check', () => {
  it('a site that fails its check never stops the money jobs, and is still reported', async () => {
    const { asked, d } = deps(async () => new Response(null, { status: 503 }));
    await expect(tick(d)).rejects.toThrow('ripwildcard.com answered 503');
    expect(asked).toEqual(['/health/ready', '/internal/jobs/tick']);
  });

  it('a site that does not answer at all: the same', async () => {
    const { asked, d } = deps(() => Promise.reject(new TypeError('fetch failed')));
    await expect(tick(d)).rejects.toThrow(/ripwildcard\.com answered TypeError: fetch failed/);
    expect(asked).toContain('/internal/jobs/tick');
  });

  it('both failing: both said', async () => {
    const { d } = deps(async () => new Response(null, { status: 503 }), 500);
    await expect(tick(d)).rejects.toThrow('ripwildcard.com answered 503; jobs/tick answered 500');
  });

  it('all well: quiet', async () => {
    const { asked, d } = deps(async () => new Response(null, { status: 200 }));
    await expect(tick(d)).resolves.toBeUndefined();
    expect(asked).toEqual(['/health/ready', '/internal/jobs/tick']);
  });
});
