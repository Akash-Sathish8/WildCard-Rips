# Releasing the launch experience

Everything here is for Akash or whoever deploys. Nothing in it has been done. If something goes wrong, `docs/runbook.md`.

## 1. Merge, in this order

Use **Create a merge commit** every time. Squashing breaks the branches stacked on top.

1. **[#38](https://github.com/Akash-Sathish8/WildCard-Rips/pull/38)** into `overnight/integration`. Check, e2e and ios green first.
2. **[#44](https://github.com/Akash-Sathish8/WildCard-Rips/pull/44)**: change its base to `overnight/integration`, wait for green, merge.
3. **[#49](https://github.com/Akash-Sathish8/WildCard-Rips/pull/49)** (`claude/launch-experience-3`): the same.
4. **`overnight/integration` into `main`**, as one pull request, green on its exact last commit. This is the step that makes it production code.
5. Close the drafts already inside #38: #9, #17, #18, #19, #20, #21, #22 and #24. Devin says which of theirs are inside integration.

Before step 4:
- [ ] Decide W10 later: [the two pictures](designs/w10-vault-options.md) don't block this.
- [ ] A lawyer has the [eight questions](trust-copy.md), and the opening's (`vault/flags.ts`: the tell stays off).
- [ ] The placeholder photos are replaced or licensed (seeded items say "Placeholder image, not licensed").

## 2. Deploy

From a clean `main`, not in a freeze, and not between 07:30 and 11:00 ET. CI on `main` takes over an hour; both scripts wait up to
90 minutes for it.

1. API first. It brings three database migrations and the price and odds check the new site relies on. It can't be rolled back, only fixed forward.
```bash
tools/deploy/api.sh
```
2. Then the web. It runs `paycheck` and the sign-in check, and rolls itself back if the live site fails. **`paycheck` has not been run on this work**: Whop is
   blocked where it was built. If it stops the deploy, that is it doing its job.
```bash
tools/deploy/web.sh
```

**If only the opening is wrong,** this brings the old one back and changes nothing else:
```bash
VITE_VAULT_LIGHT=0 tools/deploy/web.sh
```

## 3. Ten minutes on real phones

Do it on an iPhone (Safari) and a cheap Android (Chrome). Use a new account and a real card.

| Min | Do | It should |
|---|---|---|
| 0 | Send yourself a pack link in Instagram or TikTok, tap it | Open on the pack, offer Safari or Chrome before paying |
| 1 | Read the pack page | Say what it is of (LEGO, Golf…), what most pulls are worth, what you can't choose |
| 2 | Sign up, tap Add funds | Suggest amounts for that pack; show tax and the total before you pay |
| 3 | Pay $10 with Apple Pay or Google Pay | Balance goes up once. **Write down the Whop payment id and check its status** |
| 4 | Rip. Hold, let go, find it with your finger | Feel smooth, sound right, buzz on Android. Try once with the ringer off |
| 5 | Tap Rip pack, then lock the phone at once. Unlock | Show your pull, or "is waiting" on the pack page. **Charged once** |
| 6 | Rip another in airplane mode, then turn it off and Try again | One charge |
| 7 | Sell one back, keep one, share one | Balance right; the picture shows no name, email or balance |
| 8 | Ship one | Show the exact version, $9.99, then "On its way soon" |
| 9 | iPhone Text Size at largest; then Reduce Motion on | Nothing cut off; the vault opens without the big movements |

Then withdraw something small. **Write down the Whop payout id and check it.** That proves the lines marked "not proven live" in
`docs/gaps.md`; tick them there.

## 4. The first hour

Look every 10 minutes: the alert inbox, then `ops deposit:check --dry-run`, then `ops wd:list`.

| Look for | Means | Do |
|---|---|---|
| `DEPOSIT_PAID_NOT_CREDITED` | Someone paid and has nothing | Runbook 4.1, now |
| `DEPOSITS_DECLINING`, `DEPOSIT_WALLET_PAY_FAILED` | Payments failing for many | Runbook 4.2; check the pay sheet yourself |
| `WITHDRAWALS_NOT_PAID` | A withdrawal over 30 minutes old | Runbook 4.5 |
| `SOLD_OUT_WIN` | Someone won an item its store is out of | Buy it from another US store, new; ship it |
| `API_ERRORS`, or `/health/ready` not 200 | The site is struggling | Runbook 3.1 |
| Two purchases of one pack, seconds apart, by a player who writes in | The double charge we fixed, or a new one | Look at both pulls; fix it by hand; tell engineering |
| "Stuck", "frozen", "blank" from players | The opening or a phone we didn't test | Ask which phone; `VITE_VAULT_LIGHT=0` if it is several |

Also open a pack link on your own phone once each half hour: a site can be up and still feel broken.

**Stop buttons**, smallest first, are in runbook section 1. The web can be rolled back. The API can't.
