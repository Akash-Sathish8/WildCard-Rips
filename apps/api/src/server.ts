import { consoleAlerts, parseSeedKey, type CoreContext } from '@rip/core';
import { createDb } from '@rip/db';
import { buildApp } from './app';
import { loadEnv } from './env';
import { consoleEmailSender, fakePayments, headerGeoProvider, stripePayments } from './providers';
import { buildRegistry } from './registry';

const env = loadEnv();
const { db, close } = createDb(env.DATABASE_URL, { max: 20 });

const ctx: CoreContext = {
  db,
  registry: buildRegistry(env),
  seedKey: parseSeedKey(env.SEED_ENCRYPTION_KEY),
  alerts: consoleAlerts,
  now: () => new Date(),
};

const app = await buildApp({
  ctx,
  geo: headerGeoProvider,
  payments: env.PAYMENTS_PROVIDER === 'stripe' ? stripePayments(env.STRIPE_SECRET_KEY!) : fakePayments,
  email: consoleEmailSender((m) => app.log.info(m)),
  sessionSecret: env.SESSION_SECRET,
  exposeDevCodes: env.NODE_ENV !== 'production' && env.EMAIL_PROVIDER === 'console',
  stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET,
});

const shutdown = async () => {
  await app.close();
  await close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ port: env.API_PORT, host: env.API_HOST });
