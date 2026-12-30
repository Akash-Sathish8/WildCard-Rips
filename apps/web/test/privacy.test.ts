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

  it('explains when order addresses are cleared and which records remain', () => {
    const privacy = read('../public/privacy.html');
    expect(privacy).toContain('canceled and delivered orders');
    expect(privacy).toContain('next daily cleanup after delivery is recorded');
    expect(privacy).toContain('payment and ID-check references');
    for (const page of [privacy, read('../public/support.html')]) {
      expect(page).toContain('cancel unshipped orders without refunding shipping');
      expect(page).toMatch(/unused funds[^<]*pack/);
    }
  });

  it('says the want list is kept in the browser, or with the account, as the code does', () => {
    expect(read('../src/features/packs/browserWants.ts')).toContain('localStorage.setItem(SAVED_KEY');
    expect(read('../src/api/client.ts')).toContain("'/me/wants'");
    expect(collected).toMatch(/<strong>Want list\.<\/strong>[^<]*your browser[^<]*your account once you sign in/);
  });

  it('names the page counter that the site’s headers allow', () => {
    expect(read('../public/_headers')).toContain('https://static.cloudflareinsights.com');
    expect(read('../public/privacy.html')).toContain('The website uses Cloudflare Web Analytics');
  });

  it('says what a public collection shows, and that browsers report problems', () => {
    const privacy = read('../public/privacy.html');
    expect(privacy).toMatch(/collection public, anyone can see your username, items, their rarity and pack names, and their total value/);
    expect(read('../src/app/problems.ts')).toContain('/client/problems');
    expect(collected).toContain('<strong>Problem reports.</strong>');
  });
});
