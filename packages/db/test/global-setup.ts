import { resetTestDatabase } from '../src/testing';

export default async function setup(): Promise<void> {
  process.env.RIP_TEST_DB ??= 'rip_test_db';
  await resetTestDatabase();
}
