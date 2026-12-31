/** What Cloudflare runs. Apart from index.ts because `cloudflare:workers` exists only there. */
import { WorkerEntrypoint } from 'cloudflare:workers';
import { countVisit, type Visit } from '@rip/data/visits';
import { handle, serving, tick, type Env } from './index';

export default {
  fetch: (request: Request, env: Env) => handle(request, env),
  scheduled: (_event: unknown, env: Env) => tick(env),
};

/** For the player site's Worker alone, through its service binding: it can add a visit and read nothing. */
export class Visits extends WorkerEntrypoint<Env> {
  async count(visit: Visit): Promise<void> {
    if (!this.env.PLAYER_KEY_SECRET) throw new Error('PLAYER_KEY_SECRET is not set');
    await countVisit(serving(this.env.DATA), this.env.PLAYER_KEY_SECRET, visit, Date.now());
  }
}
