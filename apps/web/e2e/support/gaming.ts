/** The Gaming category for a test's own player: off for everyone else (packages/categories/gaming). */
import { readFileSync } from 'node:fs';
import { sql, type TestUser } from './backend';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as unknown;

/** Every gaming product that has its 3D model. */
export const gamingModels = read('../../three-items-gaming/_passes.json') as { id: string; title: string }[];
/** Products still waiting for one: they show their name on a plain tile. */
export const gamingWaiting = read('../../scripts/gaming-models/waiting.json') as string[];
/** The moving parts of a product's model. */
export const jointsOf = (id: string) => (read(`../../three-items-gaming/${id}.json`) as { gaming: { joints?: { label: string; press?: 1 }[] } }).gaming.joints ?? [];

export function showGaming(user: TestUser): void {
  sql(`insert into feature_flag_users (flag, user_id, enabled) values ('category:gaming', '${user.id}', true) on conflict do nothing`);
}
