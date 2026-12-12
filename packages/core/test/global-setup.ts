import { resetTestDatabase } from '@rip/db/testing';

// One Postgres database for the run (rip_test_core), emptied between tests by resetData.
export default async function setup(): Promise<void> {
  process.env.RIP_TEST_DB = 'rip_test_core';
  await resetTestDatabase();
}
