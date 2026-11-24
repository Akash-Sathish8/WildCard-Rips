/**
 * Container entrypoint. Run as `node --import tsx apps/api/src/main.ts` so node is PID 1 and gets
 * SIGTERM directly. server.ts opens the database (in production: claims D1, migrates it, loads the
 * local copy) before it listens, so /health answers only once that's done.
 */
await import('./server');
