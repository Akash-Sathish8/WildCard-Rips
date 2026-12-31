# Creator links

Give each creator one short name and use it everywhere:

| Where it opens | Link |
|---|---|
| Home (Packs) | `https://ripwildcard.com/?c=name` |
| One pack | `https://ripwildcard.com/packs/daily-wear?c=name` |

- **The name:** letters, numbers, `.` `_` `-`, up to 64, starting with a letter or number. Capitals don't matter, and an `@`
  in front is ignored. Their Instagram or TikTok name works. Example: `https://ripwildcard.com/?c=maya.scents`.
- **One spelling per creator.** `maya` and `maya.scents` count as two people.
- Any page works: open it, copy its address, add `?c=name`. If the address already has a `?`, add `&c=name`.
- Capitals in the pack's address are fine: `/packs/Daily-Wear?c=name` goes to `/packs/daily-wear?c=name`.
- Test a new link before sending it: open it, and check the name is still at the end of the address.

## What it counts

- The first creator's link a person opens is the one that counts, for as long as their browser keeps it. A later link doesn't change it.
- It survives moving around the site, coming back later, and Open in Safari or Chrome from Instagram and TikTok.
- It is saved once, when the account is made. Someone who already has an account is never counted.
- `ops launch` shows the top 20 creators by sign-ups, with first deposits and rips; `ops launch --json` has them all. Demo and staff
  accounts are left out unless you add `--with-demo`.

**Not counted:** someone who opens the link and later types ripwildcard.com on another phone or browser, or signs up in the iPhone app.
Safari may also forget it after 7 days without a visit. So the numbers run a little low.

**Privacy.** The name sits in the visitor's own browser and goes to our API only with a sign-up. Our own count of
visits gets it too, with the page, the site they came from, device type and country, but nothing that says who the visitor is
(`apps/web/src/app/visits.ts`). No cookie, pixel or outside service.
Deleting the account clears the tag from the account and the browser used to delete it. Those sign-ups, deposits and pulls leave the creator totals.

Code: `apps/web/src/lib/creator.ts`.
