/**
 * The scripts the build puts inside index.html run only if the site's Content-Security-Policy knows
 * them by hash: one changed without the other is a script that silently never runs.
 */
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { INLINED, inlineText, missingHashes } from '../scripts/inline.mjs';

describe('the scripts inside the page', () => {
  it('are allowed by public/_headers, each by its own hash', () => {
    expect(missingHashes(), "put this hash in public/_headers' script-src, in place of the old one").toEqual([]);
  });
  for (const file of INLINED) {
    it(`${file} is whole without its comments, and can sit in a page`, () => {
      const text = inlineText(file);
      expect(text).not.toMatch(/<\/script|<!--/i);
      expect(text).toMatch(/^\(function \(\) \{[\s\S]*\}\)\(\);$/);
      const stub = () => undefined;
      expect(() => runInNewContext(text, { addEventListener: stub, document: { currentScript: null }, location: { pathname: '/' }, window: {} })).not.toThrow();
    });
  }
});
