import { createFixtureCoinsPlugin } from '@rip/category-coins';
import { CategoryRegistry, type CategoryPlugin } from '@rip/core';
import type { Env } from './env';

/**
 * The single place categories are composed into the app. The core only sees
 * the registry. Adding a category = one more register() line here.
 */
export function buildRegistry(env: Pick<Env, 'COINS_CERT_VERIFIER' | 'METALS_SPOT_PROVIDER'>): CategoryRegistry {
  const registry = new CategoryRegistry();
  // Only fixture providers exist so far; live PCGS/spot providers plug in here.
  if (env.COINS_CERT_VERIFIER === 'fixture' && env.METALS_SPOT_PROVIDER === 'fixture') {
    registry.register(createFixtureCoinsPlugin() as CategoryPlugin);
  }
  return registry;
}
