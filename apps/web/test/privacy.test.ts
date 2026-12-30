/** The privacy page lists what we collect: what the code keeps has to be on it. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const collected = /<h2>What we collect<\/h2>([\s\S]*?)<h2>/.exec(read('../public/privacy.html'))![1]!;

describe('the privacy page', () => {
  it('says a creator’s link is kept in the browser and saved with the account, as the code does', () => {
    // Kept in the browser (src/lib/creator.ts), and sent with the calls that create an account.
    expect(read('../src/lib/creator.ts')).toContain('localStorage.setItem(KEY, name)');
    expect(read('../src/api/client.ts')).toMatch(/creator: creator\(\)/);
    expect(collected).toMatch(/<strong>Creator links\.<\/strong>[^<]*creator's link[^<]*your browser[^<]*your account when you sign up/);
  });

  it('says the want list is kept in the browser, or with the account, as the code does', () => {
    expect(read('../src/features/packs/browserWants.ts')).toContain('localStorage.setItem(SAVED_KEY');
    expect(read('../src/api/client.ts')).toContain("'/me/wants'");
    expect(collected).toMatch(/<strong>Want list\.<\/strong>[^<]*your browser[^<]*your account once you sign in/);
  });
});
