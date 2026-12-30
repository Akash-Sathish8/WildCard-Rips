import { describe, expect, it } from 'vitest';
import { mapStrings, maskEmails, withoutValues } from '../src/index';

describe('text that may hold something about a player', () => {
  it('emails are cut to a letter and the domain, once', () => {
    const cut = maskEmails('Moved ada.l+x@mail.example.com to B@x.io; ask @ada, see @rip/web');
    expect(cut).toBe('Moved a***@mail.example.com to B***@x.io; ask @ada, see @rip/web');
    expect(maskEmails(cut)).toBe(cut);
  });

  it('values go whole, in any case, longest first; words and codes that only contain one stay', () => {
    expect(withoutValues('12 OAK ST, Oak: insufficient_balance, balanced, $5 (a+b)', ['Oak', '12 Oak St', 'Balance', 'a+b', '', 'A'])).toBe('[removed], [removed]: insufficient_balance, balanced, $5 ([removed])');
    expect(withoutValues('as it was', [])).toBe('as it was');
  });

  it('every string inside changes, and nothing else does', () => {
    const at = new Date(0);
    expect(mapStrings({ a: ['x', 1n, null, undefined], b: { c: 'x', at } }, (t) => `${t}!`)).toEqual({ a: ['x!', 1n, null, undefined], b: { c: 'x!', at } });
  });
});
