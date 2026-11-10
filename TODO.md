# WildCard to-do

Open items after the sign-in work of 2026-11-09 (commits `50b03aa`, `a0d00c9` on `feat/onboarding`).

## Sign-in: finish and verify

- [ ] **Phone test.** Plug in the iPhone, install the build, sign in with Apple and with Google against the API on the Mac. Then delete the account and confirm WildCard is gone from Settings → Apple Account → Sign in with Apple.
- [ ] **Support mailbox.** The legal pages list `support@wildcard.akashsathish.com`, which receives no mail yet. Add a forward in Cloudflare → Email Routing → Routing rules, or pick another address and update `apps/site` (then redeploy).
- [ ] **Back up the Apple key.** `~/.config/wildcard/AuthKey_5T8SY7L7BF.p8` (copy in Downloads). Apple will not let it be downloaded again.

## Production server

- [ ] **Railway account** (paid). Sign up and log in in Chrome.
- [ ] **Resend account.** Sign up and log in in Chrome.
- [ ] Deploy the API to Railway with Postgres (`Dockerfile`, `railway.json`; the Docker build has never been run). Set the production env vars listed in the README, then seed once.
- [ ] Point `wildcard-api.akashsathish.com` at Railway through Cloudflare (proxied).
- [ ] Cloudflare: turn on "Add visitor location headers" and add a Transform Rule that sets `X-Origin-Secret` to `ORIGIN_SECRET`.
- [ ] Resend: verify the sender domain (DNS records in Cloudflare), set `EMAIL_FROM`.
- [ ] Apple Developer → Services → Sign in with Apple for Email Communication: register the sender domain and address, so codes reach Hide My Email users.
- [ ] Apple Developer → App ID → Sign in with Apple: set the server-to-server notification URL to `https://wildcard-api.akashsathish.com/auth/apple/notifications`.
- [ ] Release build on the iPhone against production: Apple, Google, email code, reviewer account, delete account.

## Legal

- [ ] Name the operator (company or person) in the privacy policy and terms.
- [ ] Lawyer review of the privacy policy and terms. They are drafts and already public at https://wildcard.akashsathish.com.
- [ ] Decide whether your personal Gmail should stay as the support email on Google's consent screen.

## Still blocks App Review (outside sign-in)

- [ ] Legal opinion on paid random pulls with cash sell-back (guidelines 5.3 and 3.1.1, state law).
- [ ] Licensed bottle photos; the current ones are dev placeholders excluded from Release. They now also show on the pack boxes (best bottle on the front), the Collection dresser and the How it works vault; Release falls back to the seal-only box and drawn bottles.
- [ ] Live payments (Stripe + Apple Pay). Built and tested in test mode; what's left is in **[TODO-payments.md](TODO-payments.md)** (Stripe's written OK, live account, webhook, disputes, phone tests).
- [ ] Identity verification (KYC).
- [ ] Shipping and withdrawals.
- [ ] Authenticity receipt promised in "How it works".
- [ ] Forgot-password flow.
- [ ] App Store Connect: privacy labels, review notes with the reviewer login, privacy policy URL.

## Company and Apple account

- [ ] Form the company: NC LLC ($125 to file; ~$200/yr annual report due April 15). Get an EIN (free, irs.gov).
- [ ] D-U-N-S number through Apple's lookup tool (free; up to 5 business days, then ~2 for Apple to see it).
- [ ] After the Apple renewal goes through, ask Apple Developer Support to convert the individual membership to an organization (no extra fee listed). MailSentry moves to the company too. Ask whether the team id stays the same: if it does, the "Switching Apple Developer accounts" section below isn't needed.

## Design pass of 2026-11-09 (Collection, packs, How it works)

- [ ] **Commit.** Everything since `a0d00c9` is uncommitted on `feat/onboarding`, mixed with the Stripe work. Split it: Collection shelves; gift-box packs, card-rank names and shelf carousel; simpler pack page (odds sheet); How it works changes; Provable Odds + Profile arrows; Debug `user`/`pwd` login; Stripe.
- [ ] **Redeploy the site.** `apps/site` now says "collection" instead of "vault"; the live site still says "vault". `cd apps/site && npx -y wrangler@4.40.0 pages deploy . --project-name wildcard --branch main`
- [ ] Legal check of the new explainer line "Real bottles, chance to win big on every pull." (goes with the legal opinion above).
- [ ] Real iPhone pass: shelf carousel swipe and haptics, pack page tilt light, collection shelves scroll, the looping vault on How it works.
- [ ] Reduce Motion pass: shelf carousel, collection shelves, How it works vault.
- [ ] Collection with a big collection: `DEMO_SEED_PULLS=200`, scroll end to end, watch memory (fallback: downsample in `ImagePipeline`).
- [ ] Collection: selling a bottle shifts the bottles after it along the shelves (positions aren't saved). Decide if that's fine.
- [ ] Profile: "Home address" opens an editor but has no arrow, unlike the other rows.
- [ ] `apps/ios/scripts/sweep.sh` still uses removed rip stages (`sealed`, `tearing`, `building`, `revealed`); update it to `decision|sold|vaulted|error`.

## Switching Apple Developer accounts (planned)

Checklist (team id, bundle id, Google iOS client, Apple Pay merchant id and certificate, Sign in with Apple key) is in [TODO-payments.md §5](TODO-payments.md#5-switching-apple-developer-accounts-planned).
