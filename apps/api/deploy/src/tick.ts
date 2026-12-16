import { HEALTH_DEADLINE_MS, JOBS_DEADLINE_MS, SITE_DEADLINE_MS, within } from './deadline';

export type TickDeps = {
  /** The API container (through its Durable Object). */
  api: (req: Request) => Promise<Response>;
  /** A HEAD of the website. */
  site: (signal: AbortSignal) => Promise<Response>;
  originSecret: string;
  jobSecret?: string;
};

/**
 * The 5-minute check: the API is ready, the site answers, and the API runs its jobs (deposit
 * watch, payout retries, stuck withdrawals, the ledger check). The jobs need only the API, so a
 * site that fails its check never stops them (it used to: a site outage or a challenge page left
 * money unwatched). Every failure is thrown together, for the DOWN alarm.
 */
export async function tick(d: TickDeps): Promise<void> {
  const res = await within(HEALTH_DEADLINE_MS, 'api health/ready', d.api(new Request('https://api/health/ready', { headers: { 'x-origin-secret': d.originSecret } })));
  if (!res.ok) throw new Error(`api health/ready answered ${res.status}`);
  await res.body?.cancel();
  const problems: string[] = [];
  const site = await d.site(AbortSignal.timeout(SITE_DEADLINE_MS)).catch((err: unknown) => err);
  if (!(site instanceof Response) || !site.ok) problems.push(`ripwildcard.com answered ${site instanceof Response ? site.status : String(site)}`);
  if (d.jobSecret) {
    try {
      // Answers at once; the container runs the tick in the background.
      const jobs = await within(
        JOBS_DEADLINE_MS,
        'jobs/tick',
        d.api(new Request('https://api/internal/jobs/tick', { method: 'POST', headers: { 'x-origin-secret': d.originSecret, 'x-job-secret': d.jobSecret } })),
      );
      await jobs.body?.cancel();
      if (jobs.status !== 202) problems.push(`jobs/tick answered ${jobs.status}`);
    } catch (err) {
      problems.push(err instanceof Error ? err.message : String(err));
    }
  }
  if (problems.length > 0) throw new Error(problems.join('; '));
}
