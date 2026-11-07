import { resetDatabase, TEST_DATABASE_URL } from '@rip/db/testing';

export default async function setup(): Promise<void> {
  await resetDatabase(TEST_DATABASE_URL);
}
