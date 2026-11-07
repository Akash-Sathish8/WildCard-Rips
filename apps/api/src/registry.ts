import { createFixtureFragrancePlugin } from '@rip/category-fragrances';
import { CategoryRegistry, type CategoryPlugin } from '@rip/core';
import type { Env } from './env';

/**
 * The single place categories are composed into the app. The core only sees
 * the registry. Adding a category = one more register() line here.
 */
export function buildRegistry(env: Pick<Env, 'FRAGRANCE_BATCH_VERIFIER'>): CategoryRegistry {
  const registry = new CategoryRegistry();
  // Only the fixture batch-code verifier exists so far; a live decoding service plugs in here.
  if (env.FRAGRANCE_BATCH_VERIFIER === 'fixture') {
    registry.register(createFixtureFragrancePlugin() as CategoryPlugin);
  }
  return registry;
}
