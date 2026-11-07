import { resetDatabase, runMigrations } from './migrate';

const test = process.argv.includes('--test');
const url = test ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL;
if (!url) {
  console.error(`${test ? 'TEST_DATABASE_URL' : 'DATABASE_URL'} is not set`);
  process.exit(1);
}
await (test ? resetDatabase(url) : runMigrations(url));
console.log(`migrated ${new URL(url).pathname.slice(1)}`);
