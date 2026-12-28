/** Someone outside the US hears it's US only before they sign up, not after (docs/gaps.md). Only told: nothing is blocked. */
import { expect, test } from '@playwright/test';
import { gate } from './support/ui';

const LINE = 'You need to live in the US to use Wildcard.';

for (const [where, told] of [
  ['the UK', true],
  ['North Carolina', false],
] as const)
  test(`from ${where}, the sign-up sheet ${told ? 'says' : 'does not say'} it is US only`, async ({ page }) => {
    // As the worker writes it into the page (deploy/worker.ts; test/worker.test.ts).
    await page.addInitScript((abroad) => {
      const mark = () => {
        const html = document.documentElement as HTMLElement | null;
        if (!html) return false;
        delete html.dataset.state;
        if (abroad) html.dataset.abroad = 'true';
        else html.dataset.state = 'NC';
        return true;
      };
      // The page's own <html> comes after this script.
      new MutationObserver((_, o) => mark() && document.body && o.disconnect()).observe(document, { childList: true, subtree: true });
    }, told);
    await page.goto('/packs/designer-edit');
    await page.getByRole('button', { name: 'Rip pack' }).click();
    const sheet = gate(page);
    await expect(sheet.getByRole('textbox', { name: 'Email' })).toBeVisible();
    await expect(sheet.getByText(LINE)).toHaveCount(told ? 1 : 0);
    if (told) await expect(sheet.getByText(LINE)).toBeInViewport({ ratio: 1 });
    // Told, not stopped: they can still go on.
    await sheet.getByRole('textbox', { name: 'Email' }).fill('someone@example.com');
    await sheet.getByRole('textbox', { name: 'Password' }).fill('a long password');
    await expect(sheet.getByRole('button', { name: 'Continue', exact: true })).toBeEnabled();
    await expect(sheet.getByRole('button', { name: 'Continue', exact: true })).toBeInViewport({ ratio: 1 });
    if (process.env.WALK_SHOTS) await page.screenshot({ path: `${process.env.WALK_SHOTS}/abroad-${told}-${test.info().project.name}.png` });
  });
