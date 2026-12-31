/** The one part of Cloudflare's runtime module used here (main.ts). */
declare module 'cloudflare:workers' {
  export class WorkerEntrypoint<E> {
    protected env: E;
  }
}
