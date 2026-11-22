# WildCard: full context

Everything known about WildCard as of **2026-11-18**: the company, product, market, money, legal risk,
payments history and research, code, infrastructure, people, open work, and the conversations behind the
decisions. Meant to be handed to a new teammate, advisor, or AI session as the single starting point.

Sources: the repo (`~/rip-platform`), `docs/WILDCARD.md` (the 2026-11-16 overview this file extends),
`docs/decisions.md`, `TODO.md`, `TODO-payments.md`, `CHANGELOG.md`, the team Google Doc "WildCard",
Claude's working memory, and web research done 2026-11-18. Where an older doc disagrees (README still
says Railway, Coinflow live, $10,000 deposits), this file is newer.

**Not in this file on purpose:** passwords, API keys, the staging fixed sign-in code, and anything else
secret. Secrets live in `~/.config/wildcard/` on Akash's Mac, in Cloudflare Worker secrets, and (for team
logins) in the Google Doc's "Account Log-ins" tab.

---

## 0. One-minute summary

- **What:** a "rip" app for **fragrances**. You buy a digital pack ($15 to $500), open it in an animated
  vault, and get one real, authenticated cologne or perfume bottle. Keep it, ship it, or sell it back
  instantly for balance credit. Cash withdrawals after an ID check.
- **Why it can win:** rips are a fast-growing category (Arena Club ~$50M, Triumph ~$40M, Trove ~$20M
  valuations), and WildCard is the only rip company aimed at a **female audience** (perfume), with
  For Him / For Her shelves. Plan to expand into other categories (CS:GO / Valorant / Rocket League skins).
- **Who:** Akash (engineering) and Robby (GTM, ex-Trove), Delaware C corp filed 2026-11-11. Anna planned
  for content/growth at 3-5% equity.
- **Where it stands:** iOS app on TestFlight (play money), web app built and running on staging with
  sandbox card payments, marketing site live at ripwildcard.com with a waitlist. **Not taking real money
  yet.**
- **The two blockers:** (1) a **payment processor** that will accept the category (Stripe refused, Whop
  suspended us, Coinflow stalled, PayKings application pending), and (2) a **gaming lawyer's opinion**
  on paid random pulls with cash sell-back and withdrawals.

---

## 1. Company

| | |
|---|---|
| Legal entity | Delaware C corporation, filed **2026-11-11** through Clerky (replaced an NC LLC plan) |
| Founders | **Akash Sathish** (engineering, all code) and **Robby** (GTM, head of contact for Trove previously) |
| Planned | **Anna Keefer**: content/growth strategy, part time for equity, 3-5% (4-year vest, 1-year cliff), cash later, renegotiable quarterly |
| Consultants | Zeidan Reza (incoming PM, Mastercard), Abhi Aremanda (SWE, Apple), Tanish Dongre (incoming BA, Capital One) |
| Emails | `support@ripwildcard.com` → forwards to `ripswildcard@gmail.com` (Cloudflare Email Routing). Alerts go to `ripswildcard@gmail.com`. Outbound mail from `hello@ripwildcard.com` via Resend |
| Banking | Mercury account opened (first $5 deposit on Robby's debt sheet). **Slash** business account approved through an internal contact (see §9) |
| Product name | "WildCard" (home-screen name). App Store name is **"WildCard Rips"** because "WildCard" was taken. Robby's web feedback asks for a **lowercase c ("Wildcard")** everywhere and the logo in place of the wordmark: not applied yet, decide and apply consistently |
| Codename | `Rip` (bundle id `dev.akash.Rip`, npm scope `@rip`, Xcode target `Rip`) |

### Credibility (from the team doc, for pitches)

- **Akash:** worked at Snapback Sports (NYC), worked with Trove; incoming AI-native SWE at Fidelity;
  ex-Handshake, Mercor, UNC research, Deloitte Launchpad; founded Arceo (agentic cost/security, raised
  $35k, Fortune 500 users, JLL Tech paying customer).
- **Robby:** head of contact for Trove, built GTM; GTM at Underdog (sold for $1.3B, per the doc); worked
  with Godpack (YC W27) before leaving to start this; built the UGC program at Tash Cards (YC S26).

### Company to-dos (open)

- [ ] **83(b) elections** within 30 days of the founder stock grants. Hard deadline.
- [ ] Founder stock with vesting, bylaws, board consent, IP assignment (Clerky package; Stock Adoption Plan paid).
- [ ] EIN (free, irs.gov).
- [ ] NC Certificate of Authority as an out-of-state corp (~$250; needs a Delaware good-standing certificate).
- [ ] D-U-N-S number (free, via Apple's lookup; ~1 week).
- [ ] Convert the Apple Developer membership (team `6LUH3937N2`, individual) to the company. Ask Apple whether the team id stays; if not, follow the "Switching Apple Developer accounts" checklist in `TODO-payments.md` §5.
- [ ] Anna's equity: board approval, restricted stock or options, her own 83(b) if restricted stock.
- [ ] Delaware franchise tax + annual report every **March 1**, filed with the **assumed par value capital** method (or the bill looks huge).
- [ ] Name the company as operator in the Terms and Privacy Policy, then redeploy the site.
- [ ] Trademark search for "WildCard" in retail/apps; file if clear.
- [ ] Business insurance (general + product liability).

### Spending so far (Robby's debt sheet)

Clerky C corp $427 · Cloudflare domains ripwildcard.com + buywildcard.com (the second by accident)
$11.17 each · Clerky post-incorporation $299 · Clerky Stock Adoption Plan $199 · Mercury first deposit $5
→ **$952** fronted by Robby. Akash's column is empty.

---

## 2. The product

### Core loop

1. **Add funds** by card to a WildCard balance ($10 min, $2,500 max per deposit).
2. **Buy a pack** (or "Pay $X and open" straight from the pack page if the balance is short).
3. **Rip it:** the vault opening animation reveals one bottle.
4. Choose:
   - **Keep** it in your Collection (a dresser you swipe along, real bottle cutouts).
   - **Ship** it to a US address (free for bottles worth $100+, else $9.99 from the balance; ground only).
   - **Sell it back** for balance credit: **100% of value for 2 minutes, 90% until 24 hours, 80% after**.
5. **Withdraw** cash to your own bank after an ID check, once deposited money has been played through.

### Packs (production database, 2026-11-15)

Eight packs, named after card ranks, on two shelves. Each priced for about **90% expected value**
(a ~10% house edge).

| Pack | For him | For her |
|---|---|---|
| **Deuce** | $15 · 327 bottles · $6.99–$90.99 | $15 · 420 bottles · $5.99–$90.99 |
| **Jack** | $25 · 484 bottles · $8.49–$243.99 | $25 · 420 bottles · $8.99–$259.99 |
| **King** | $100 · 429 bottles · $40.99–$900.00 | $100 · 360 bottles · $40.99–$679.99 |
| **Ace** | $500 · 222 bottles · $140.99–$2,800.00 | **$250** · 216 bottles · $140.99–$868.99 |

- Her Ace is $250 because women's top bottles top out near $870; $500 would be flat.
- Packs are drawn as lidded cologne **gift boxes** (copper/cobalt/emerald/gold for him; lilac/peony/ruby/plum
  for her), seals marked 2 / J / K / A.
- Robby wants to discuss **slimming the price points** at launch, and floated a "Tilt DM" idea:
  **custom packs where the user sets price/odds**.

### Odds and fairness

- Five rarity tiers: common, uncommon, rare, epic, legendary. Odds are shown **by tier**, not per bottle
  (the Terms match; changed 2026-11-14 because the old Terms promised per-bottle odds the apps never showed).
- **Fixed odds, drawn with replacement** (built 2026-11-21): a pull never removes a bottle. The drawn
  pool entry stays active and the buyer gets a new unit of that bottle (a per-pull `items` row), so odds
  and EV are the same on every pull until the rebalance re-solves them. Out-of-stock bottles are pulled
  by the rebalance and come back on their own.
- **Odds version**: each level's odds have an `oddsVersion` hash; the apps send the one they showed and
  the purchase is refused (`ODDS_CHANGED`) if the odds moved. Odds and seed are locked before you pay.
- **No repeats** (planned, not built): a pull landing on a bottle you already own would get a second
  provably-fair step picking a different bottle of about the same value. Repeats can happen today.
- **EV band** 85–95% enforced when a pack is activated or repriced, plus a margin floor on real cost
  (cost + processor fee + expected shipping).
- **No adaptive odds**: never per user, never behaviour-driven.
- **Provably fair** (commit–reveal): the server publishes a hash of its seed; each pull computes
  `roll = BigInt(HMAC_SHA256(serverSeed, clientSeed:nonce)) mod totalWeight` over the pool sorted by
  item id. Users can set their own client seed and rotate the server seed to reveal it and re-run every
  past pull. Verifiers in `packages/fairness` (WebCrypto) and `FairnessVerifier.swift` (CryptoKit),
  pinned to the same test vectors.

### Catalog and pricing

- ~1,506 bottles in `docs/fragrance-catalog.json`, harvested from FragranceNet top sellers.
- **Shown value** = retail list price where known, else a market guide price. Retail and cost live in
  `docs/catalog-prices.csv`; `python3 tools/catalog/prices.py apply` writes them into the catalog and
  re-solves weights to 90% EV.
- **Open:** real retail (MSRP) prices. FragranceNet's `retailPrice` is empty for most designer houses.
  Robby wants every pull shown at retail, with FragranceNet's discounted price kept separately as our cost.

### Fulfilment

- **Drop shipped** from suppliers. WildCard holds no stock and no longer claims bottles are "held in our
  vault" (a kept bottle is "yours until you sell it back or ship it"). "Authenticated" stays.
- Shipping: US ground only; fragrance can't fly, so Alaska, Hawaii and territories are refused.
- Ops fulfil by hand: `ops ship:list | ship:mark <id> <carrier> <tracking> | ship:delivered | ship:cancel`.
- **Open with counsel:** what happens when a kept bottle is out of stock or costs more at ship time
  (substitute equal or higher value, or refund the shown value).
- The "How it works" explainer promises an **authenticity receipt** that doesn't exist yet.

### Accounts

- Email + password with a 6-digit emailed code; Google (web popup OIDC, iOS SDK); Sign in with Apple (iOS).
- **Invite-only** at launch, enforced on the server for every client (`INVITE_REQUIRED`).
  `ops invite:add|import|list|revoke`; the site waitlist can be imported.
- Sign-up asks only for state + "I'm 18 or older and agree to the Terms". Legal name, DOB and address
  come later (address at first shipment; name/DOB at the ID check before the first withdrawal).
- Usernames, public/private collections, reports and moderation (`ops reports`, `user:rename`,
  `user:clear-username`, `user:block`, `user:unblock`). Profile pictures were dropped.
- Forgot password; account deletion with re-auth in the last 10 minutes, forfeiting the exact balance and
  bottles shown in the confirmation.

### Compliance controls (all server-side)

| Control | Rule |
|---|---|
| Invite-only | Only invited emails can sign up |
| Age | 18+, self-attested at sign-up; confirmed by the ID check before withdrawal |
| Location | Device location and home state must both be allowed; **Washington blocked**; states switchable per feature without a deploy (`blocked_regions`) |
| Deposits | $10 to $2,500 each |
| Play-through | Deposited money must be spent on packs before withdrawal (`users.unplayed_deposit_cents`); sell-back proceeds count as played |
| Withdrawals | $10 minimum, ID check first, **a person approves every one**, paid only to the verified customer's own account |
| Audit | Double-entry ledger, audit log of ops actions |

**Standing product rule from Akash:** never build, stub, or suggest spending limits, deposit-limit
controls, budget caps or self-exclusion features. (The $2,500 per-deposit cap exists only because of a
processor limit.)

### Design and feel

- Inspiration: Trove's rip flow "from the animations onwards", but original visuals (no cloning Trove's
  look, to avoid trade-dress issues).
- Look: premium, professional, light and dark themes consistent on every screen, no drop shadows; the rip
  stage is always dark. Motion is the focus. Design bar: Emil Kowalski's skills (ease-out
  `cubic-bezier(0.23, 1, 0.32, 1)`, press scale 0.97), terse copy, no em dashes.
- **Vault opening (v3):** mines thrown at the door → countdown (LEDs speed up, rim heats mint→red,
  camera creeps) → held breath → the **original explosion** (Akash asked to keep it: flash, Canvas
  fireballs, sparks, door blown off at the camera; polish around it, never the blast) → smoke and
  silhouette → the vault light climbs the rarity tiers and stops at the pull's tier → the bottle comes
  forward → decision panel with the value counting up.
- Sounds: 26 synthesized WAVs in E major (`tools/sounds/synth.py`), never judged by ear; haptics per beat,
  with a Haptics switch in Profile.
- Copy rule: shortest sentence that keeps the meaning, on every screen. Use real bottle cutouts, never
  drawn bottles, as heroes (drawn ones "look cheap").
- Native first: system controls, official SDK buttons, libraries over hand-rolled code.
- Brand: Robby's **Wildcard Brand Kit v1** (Nov 2026) is the source of truth, committed in
  `brand/wildcard-kit-v1/` (Dropbox original: "Wildcard Brand Kit"). `IMPLEMENTATION.md` there has the
  exact values the iOS app, web app and site use: Vault Black #050806, Signal Green #39FF7A, Bone text,
  holo only for the logo/CARD/reveals/Ace; tiers Deuce #8FA89A, Jack #5CE1E6, King #E9FF8A, Ace holo;
  no brown or gold; Russo One (display, caps) + Black Ops One (stamps, hits), body stays system in the
  apps and Inter on the site. Name: "Wildcard" in sentences, WILDCARD in the logo, never "WildCard".
  Tagline RIP EVERYTHING. Avoid casino words (bet, gamble, jackpot, cash out, payout, win money).
- Logo: the tilted Vault Card (`brand/wildcard-kit-v1/01_Logo`; Holo default, White on photos, Black on
  green). The code-drawn W (`WildMark`, `drawWildMark`) uses the kit's W glyph polyline.
- Promo videos: `tools/promo/` (shoot.sh, cut.py, score.py), shot slowed (`SLOW=5`) and retimed to
  60 fps; they show unlicensed bottle photos, so not publishable yet.

### Bottle photos (a launch blocker)

- 1,457 of ~1,506 bottles have photos, but **only 2 are licensed** (CC BY-SA). The rest are scraped
  retailer packshots used as **dev placeholders**.
- Production skips unlicensed photos and shows drawn bottle art; staging and TestFlight show placeholders.
- Research (2026-11-08): no third-party source grants image rights to an unauthorized reseller (affiliate
  feeds, barcode APIs, brand syndication, press kits all fail). Clean path = **own photography**: soona
  hero shots (~$1.7–2.1k for 40 SKUs) or an in-house lightbox ($100–300). Counsel should sign off on
  showing branded packaging in our photos.

---

## 3. Market and competition

### The category

Online "rips": buy a digital pack, reveal a real collectible (usually a graded card), then keep it,
ship it, or sell it back. Robby's framing: **"It is 1840 and we know about the gold rush in California
before 99% of the world."**

| Company | What | Notes |
|---|---|---|
| **Trove** | Sports/TCG card rips, PSA slabs | ~$20M valuation, raised $11M (team doc). Card/Apple Pay/Google Pay into a balance; ~100% sell-back in the first 2 minutes, lower later; withdrawals by debit, ACH, PayPal, Venmo after KYC; TroveCash bonus currency can't be withdrawn; "verifiable" draws. Robby was their head of contact |
| **Arena Club** | Graded card "Slab Packs" $25–$2,500 | ~$50M valuation. Card, Apple Pay, Affirm. Review sites list **Stripe** for deposits and payouts (unconfirmed). ~90% buyback |
| **Triumph** | Rips (gaming software company) | ~$40M valuation |
| **Courtyard** | Tokenized physical collectibles | Card checkout through **thirdweb's NFT Checkout** (crypto onramp); payouts in USDC then card/PayPal/Venmo/bank; ~90% buyback. **ClassAction.org has a plaintiff-recruitment investigation** arguing cash-out rips resemble online slots |
| **Phygitals** | Crypto-first rips | USDC/USDT/SOL; 85% buyback, withdrawable to bank |
| **Collector Crypt** | Solana tokenized graded cards, gacha | Record weeks of 215k pack opens, $50M+ revenue; MoonPay PayBox plugin |
| Godpack (YC W27), Tash Cards (YC S26), Beezie, blockrips, Rarible Gacha, top.market, renaiss, deadstock | Other rip/gacha players | Robby worked with Godpack and Tash; the site redesign used several as references |

### Competitor payouts (research 2026-11-21; sources in the session report)

Few platforms publish EV; when they do, it's in their own valuation and then cut by an 85–93% buyback.

| Platform | Stated EV | Buyback | Volatility choice |
|---|---|---|---|
| Trove | not published (~93% estimated from a Starter odds table) | 100% for 2 min, 90% to 24h, 80% after (same as ours) | no |
| Arena Club | not published | 90% of its own estimate; "Slab Safe" paid floor | Slab Safe only |
| Courtyard | 96% of price in its own FMV (third-party) | 90% for 7 days (~86% cash) | no |
| Collector Crypt / Rarible gacha | ~100–101% card EV; ~93% returned overall | 85–93% of "insured value" | no |
| Tilt Rips | markets "100% EV" (unverified) | 90% | Conservative / Speculative / Risky / Full Tilt |
| Rips by Triumph | not published | "100% FMV" (one measurement ~92% of eBay) | volatility setting |
| Fanatics, GameStop, Repackz | not published | 90% minus 6% ≈ 84–85% | no |

Market-wide (Crypto.com Research, Q3 2026): buyback payouts ≈ 86% of pack sales. Takeaway: our 90% EV
× 100% instant buyback = 90% cash back beats most, but a headline "88%/90%" reads low next to "96–100%"
claims; lead with cash back, name the FMV source, and our 88/90/92 is the only volatility choice that
changes EV. Icybox: not found.

### WildCard's angle

- **Fragrance, and the only rip company catering to women** (For Her shelf, priced for women's market).
- Real everyday-use product (people actually wear what they pull), not just a store of value.
- Drop shipping means no inventory to deplete: every pull is a new unit, so odds stay fixed between
  rebalances.
- Profitability story Akash wants in pitches: **~10% house edge per pack plus sell-back recycling**
  (sold-back value is spent on more packs).
- Expansion: other categories plug into `packages/categories` (`_template`); team doc names
  **CS:GO / Valorant / Rocket League skins** next. Since 2026-11-21 a category is plug-and-play:
  `pnpm new:category watches "Watches" watch watches` scaffolds and installs it; the apps read its
  name, noun, Packs-screen tabs and art from the API, so no app release is needed. Until photos
  exist, items are drawn by art kind (bottle, watch, bag, lipstick, compact, sneaker, ring, object).
  Full guide: `packages/categories/README.md`.

### Future of the market and the regulatory weather (research, 2026-11-18)

- Rips are growing fast and are being funded at tens of millions in valuation.
- Card networks are tightening on gambling-adjacent merchants: **Visa's dispute/fraud threshold (VAMP)
  tightened to 1.5% in April 2026**; Visa treats MCC 7995 (betting) as high integrity risk.
- **Sweepstakes casinos** are under heavy fire: 100+ class actions in 2026, **8 states banned
  dual-currency sweepstakes casinos** between Oct 2025 and Aug 2026, and **California AB 831** extends
  criminal penalties to payment processors, KYC vendors and platform providers. That's a different model
  from rips, but it's why processors are skittish.
- Rips themselves have no court ruling yet. Courtyard is the first public target (plaintiff recruitment,
  not a filed case). Expect more scrutiny as the category grows.
- EU's draft Digital Fairness Act would restrict paid loot boxes / random-reward features and require
  odds disclosure (not directly relevant to a US-only launch, but the direction of travel).

---

## 4. Money: unit economics and launch budget

- Revenue: ~10% house edge on packs (90% EV), plus margin when sell-backs decay (90% → 80%) and when
  sold-back value is re-spent.
- Costs per sale: processor fees (unknown until a contract; Coinflow advertises "2.75% starting rate";
  high-risk card processors typically charge more plus a rolling reserve), chargebacks (~$15 each plus
  the lost money), shipping $6–12 per bottle ground.
- Each pack's activation checks a margin floor on real cost (bottle cost + processor fee + expected shipping).

**Launch budget (team doc, 11/10 estimate):**

| Item | Cost |
|---|---|
| Clerky C corp + NC registration | ~$400 + ~$250, then ~$500+/yr (franchise tax, agent, NC fees) |
| Apple Developer (company) | $99/yr |
| **Gaming lawyer's opinion** | **$5k–25k** (biggest unknown) |
| Inventory | $5k–20k (less relevant now that bottles are drop shipped) |
| Own bottle photos | $100–300 lightbox (or ~$2k outsourced) |
| Servers + email | ~$20–50/month (Cloudflare Workers Paid $5/mo, Neon, Resend) |
| **Total before launch** | **~$10–15k lean, $25–50k typical**, marketing not included |

Accounting to-dos: user balances are **liabilities**; keep a cash reserve covering every outstanding
sell-back offer; sales tax on bottles delivered through packs and treatment of sell-backs (accountant).

---

## 5. Fundraising

- Stage: very early; waitlist live, raising soon.
- **Pre-seed bar (team doc):** 100+ on the waitlist, incorporated (done), working product in sandbox (done).
- **Seed bar:** 1,000+ on the waitlist, app on the App Store, real users.
- Calendar: **Robby ↔ Steve Ziff, 2026-11-18, 4pm**.
- Pipeline / to-dos: Colgate funding, Berm / Jack Settleman outreach, Faisal outreach (Robby to share his
  approach so Akash can use it for Carson), UNC Innovators, LeapYear application, YC application, pitch
  deck, "every reach-out you can find". Done/crossed off: Dorm Room Fund (Charlie Aschkenasy), Boston
  Square Ventures application, Berm.
- Demo screen recording: the team Google Drive folder linked from the doc.

---

## 6. Payments: the whole story

### Why it's hard

Mainstream processors (Stripe, Square, PayPal, Whop, and Slash's processing) classify "pay money for a
random prize of value" as gambling. Stripe's restricted list prohibits an "entry or player fee that
promise[s] ... prize of value". Cash withdrawals make it worse ("a prize you can turn into cash").

### History

| Date | Processor | What happened |
|---|---|---|
| ≤ 2026-11-10 | **Stripe** | PaymentSheet (cards + Apple Pay) built and tested end-to-end in a sandbox (account "Wildcard Rips"). Dropped: category prohibited. Apple Pay merchant id `merchant.dev.akash.Rip` was set up then removed with Stripe |
| 2026-11-12 | **Coinflow** | Hosted checkout, KYC (SSN last 4 + ID/selfie page), bank linking, payouts, all built from their docs. **Never run**: no merchant account; sales/underwriting stalled. Coinflow names Courtyard as a customer (per our earlier reading of their materials) |
| 2026-11-15 | **Whop** | Embedded checkout + subaccount payouts built (`d1aa457`, `feat/whop-payments`). **Suspended the same day** (account `biz_nBo93Zj6DK3APi`), reclassified as `mystery_box_gambling_site` minutes after the profile, Terms and Apple Pay domain were added. **Appeal window ends 2026-12-15** |
| 2026-11-15 | Coinflow again | Restored on `feat/coinflow-restore` (`b821249`). Underwriting packet written for their sales call |
| 2026-11-15 → now | **PayKings (NMI gateway)** | Launch path. High-risk broker placing merchants with banks that accept the category (~24h approval). Card deposits via NMI Collect.js, withdrawals paid by hand. Branch `feat/nmi-cards`. Chosen over Soar. **Application pending, must be done by an owner** |

**Lesson from Whop:** high-risk processors re-review on any profile change. Warn before editing a
processor account's profile, Terms URL or domains.

### Current deposit flow (NMI)

1. `POST /wallet/deposit` creates a pending deposit and returns NMI's tokenization key + Collect.js URL.
2. Card fields live in NMI's iframes; "Pay $X" tokenizes into a single-use token.
3. `POST /wallet/deposits/:id/pay` checks NMI's Query API for an existing sale (no double charges), then
   runs a `sale`. Approved → credited at once. Declined → `402 PAYMENT_DECLINED`, deposit stays open.
4. `POST /webhooks/nmi` (HMAC) credits a sale whose answer was lost, refunds a second sale for the same
   deposit, alerts on refunds and chargebacks.
5. Credits always equal the deposit amount exactly. Refunds/chargebacks don't auto-debit (no negative
   balances); ops block and debit by hand.

Verified on staging 2026-11-16 with the NMI sandbox (test card 4111 1111 1111 1111, exp 10/29).

### Current withdrawal flow (manual)

1. Customer taps Withdraw → ops get a `KYC_REVIEW_REQUESTED` email alert.
2. Ops ask for a photo ID by email, compare with `ops user:identity <email>`, record `ops user:kyc <email> verified|rejected`.
3. Customer requests a withdrawal → money moves to pending.
4. Ops collect bank details by email, send a transfer **from the company account**, record
   `ops wd:pay <id> <reference>` (or `wd:reject` to return the money).
5. **Counsel must confirm paying users from the company account is OK**, and the bank must allow it (see Slash, §9).

### Before real money

- [ ] **PayKings application** by an owner (handoff: https://claude.ai/artifact/EHWLLFfDeQFhhBHJSxsshX). Disclose cash withdrawals; get rates, reserve, release schedule and termination fee in writing. Read any **personal guarantee** before signing.
- [ ] Live NMI keys → production secrets `NMI_SECURITY_KEY`, `NMI_TOKENIZATION_KEY`, `NMI_WEBHOOK_SIGNING_KEY` (+ `NMI_GATEWAY_URL` and the CSP in `apps/web/public/_headers` if PayKings white-labels the gateway).
- [ ] Live NMI webhook → `https://api.ripwildcard.com/webhooks/nmi` (sale/refund/void/credit success, chargeback batch).
- [ ] Redeploy production API and web from `feat/nmi-cards`; one small real deposit + refund.
- [ ] Not built: Apple Pay / Google Pay via Collect.js, 3-D Secure, NMI on iOS (iOS still uses Coinflow).
- [ ] Withdraw without a legal profile just says "Finish sign-up first" with no link; deposits allowed without a legal name (NMI gets a blank cardholder). Consider requiring the profile before the first deposit.

### Processor research (2026-11-18)

Recommendation: **keep PayKings as the launch card rail, add a pay-by-bank provider (Aeropay) for both
deposits and payouts, keep Coinflow warm as backup.** Apply to several at once; approvals are fragile.

| Option | Type | Fit | Next step |
|---|---|---|---|
| **PayKings / NMI** | High-risk card broker | Places the category; built | Owner submits the application |
| **Coinflow** | Card + payouts + KYC, gaming-focused | Built (`feat/coinflow-restore`); KYC = SSN last 4 + ID/selfie, only gates withdrawals | Push sales; ask whether their KYC satisfies counsel on the stolen-card loop |
| **Aeropay** | Pay-by-bank (RTP/ACH) pay-ins + instant payouts | Sells to sweepstakes, contests, skill gaming (PrizePicks, Splash Sports); KYC via Soap partnership; claims 24h go-live; quote-only pricing | **Email now.** Avoids card-network gambling rules and card chargebacks; would replace manual payouts |
| **Trustly / Paynote (SeamlessChex)** | Pay-by-bank | Same niche as Aeropay | Alternatives |
| **TabaPay** | Push-to-card payouts (+ card pay-ins) | Explicitly serves sweepstakes, contests, giveaways, skill gaming | **Email now** if NMI stays the deposit rail |
| **Finix / EPX** | Direct processors with gaming pages | Unknown on our category | One sales email each |
| **Stripe (pre-approval)** | Card | Arena Club reportedly on Stripe (unconfirmed) | Long shot, free to ask |
| **Dots** | Payouts API, 1099s | Category fit unclear | Low priority |
| **Crypto rails** (thirdweb checkout, MoonPay, USDC) | How Courtyard/Phygitals/Collector Crypt do it | Requires tokenizing packs/bottles: a pivot | Not now |
| Square, PayPal, standard Stripe, Whop | | Prohibited / refused | — |

Coinflow open questions (in writing): Apple Pay inside a WKWebView, idempotency after a decline,
IP-binding vs IPv6/cellular/Private Relay, webhook auth scheme, settlement type, fee payer default
(customer pays on top by default), chargeback protection price, Plaid-only payouts or routing numbers.

---

## 7. Legal and risk

### The big question (needs a gaming lawyer, $5k–25k, 2–6 weeks)

Is a paid random pull with cash sell-back and cash withdrawals legal, and where? Specifically: state
gambling and sweepstakes law, which states to block, required disclosures, App Store guidelines
**5.3 / 3.1.1**, whether paying cash out of a deposit-funded balance is **money transmission**, whether
self-attested age is enough until KYC, and a Terms/Privacy review naming the company as operator.

Possible outcomes the lawyer may require (from the Roadmap): block some states, 18+ or 21+, a free way to
enter (sweepstakes model), sell-back as store credit only.

### Options that genuinely change the category (discussed 2026-11-18)

1. **Sell-back as store credit only, no cash withdrawal.** The biggest lever (removes "prize convertible
   to cash", money transmission, and the stolen-card loop). The 11/10 Roadmap recommended this for v1;
   **Akash decided on 2026-11-15 that withdrawals must exist at launch.**
2. **Guaranteed minimum value per pack** (closer to retail mystery box). Costs margin.
3. **Sweepstakes model with a free alternative method of entry.** How sweepstakes casinos get processing; needs counsel.
4. **A lawyer's opinion letter** that it isn't gambling in the states served. What high-risk underwriters
   actually accept; the honest route to keep withdrawals.

Accurate positioning is fine ("every pack delivers a real, authenticated fragrance"), but applications
must disclose the random draw, sell-back and cash withdrawals. Misdescribing the business to a bank or
processor is the fastest route to frozen funds and the MATCH list, and is legally risky in itself.

### Personal exposure (asked 2026-11-18)

- **MATCH list** (Mastercard's terminated-merchant file, used by all acquirers): lists the business **and
  its principals** (owners/signers) for 5 years. Blocks card acceptance for any company those people own.
- **Not on consumer credit reports** (Equifax/Experian/TransUnion); doesn't touch FICO.
- What **can** hit personal credit: an unpaid **personal guarantee** (high-risk processors often require
  one) that goes to collections/judgment; hard credit pulls during applications. Company collections show
  on business credit (D&B, Experian Business).
- Misrepresentation on an application falls on whoever signed it; the C corp doesn't shield that.

### Other open legal/risk items

- Terms and Privacy are public **drafts**; Refund and Shipping policy pages drafted (`apps/site/public/refunds.html`, `shipping.html`) but not linked or deployed until counsel reviews.
- Terms need a withdrawals section.
- **Stolen-card loop** (stolen card → deposit → rip → sell back → withdraw): narrowed by play-through,
  ID checks, own-account payouts and human approval, not closed. Consider refund-to-card.
- Visa 1.5% dispute threshold; no target dispute rate set.
- Trademark search for "WildCard".
- Sales tax on bottles; sell-back treatment.
- Supplier agreements with an authenticity guarantee; intake checks (batch code, condition, fill level).
- Drawn/branded packaging in our own photos: counsel sign-off.
- Old explainer line "Real bottles, chance to win big on every pull" flagged for legal check.
- **Website copy:** all uses of "chance" were removed from ripwildcard.com on 2026-11-18 (the FAQ line now
  reads "Each pack lists every bottle you can pull."). The FAQ question "How do the odds work?" still says
  "odds". Odds by tier remain disclosed in the Terms and apps, which is correct to keep.

---

## 8. Where everything is

### Repo

| | |
|---|---|
| Local path | **`~/rip-platform`** (Akash's Mac) |
| Remote | **`github.com/Akash-Sathish8/WildCard-Rips`** (private), CI on GitHub Actions |
| Package manager | pnpm 10 (in `~/.local/bin`) + Turborepo; TypeScript 6 (TS 7 breaks typescript-eslint) |
| Checks | `pnpm lint && pnpm typecheck && pnpm test` |
| Local setup | `README.md`: Postgres 16+ (Homebrew, dbs `rip_dev`, `rip_test`), Redis, `pnpm db:migrate && pnpm db:seed`, API on :4000, web on :5173 |

### Branches (as of 2026-11-18)

| Branch | Last commit | What |
|---|---|---|
| `feat/nmi-cards` | `1fcfd4a` 11/16 | **Current product branch**: NMI deposits + manual withdrawals; staging API runs this |
| `site/holo-landing` | `a7158bd` 11/17 | Off `feat/nmi-cards`; Holo marketing site. **Checked out now**, with uncommitted changes (below) |
| `feat/coinflow-restore` | `5d5e19d` 11/15 | Coinflow restored + draft refund/shipping pages |
| `feat/whop-payments` | `d1aa457` 11/15 | Whop integration, archived |
| `fix/full-audit`, `audit/impl` | `57b8f36` 11/14 | Full audit work + waitlist admin |
| `main`, `feat/onboarding` | `1c37e66` 11/14 | Behind; merge the current line back eventually |

**Uncommitted right now on `site/holo-landing`:**
- `apps/web/src/features/auth/AccountStep.tsx`, `apps/web/src/vite-env.d.ts`: staging team login (see §10).
- `apps/site/public/index.html`: "chance" removed from the FAQ (deployed).
- `docs/WILDCARD.md` (untracked) and this file.

### Code layout

| Path | What |
|---|---|
| `apps/api` | Fastify API, Drizzle ORM, Postgres. Contract: `docs/api-contract.md`. Ops CLI: `src/scripts/ops.ts` |
| `apps/api/deploy` | Cloudflare Worker fronting the API Container; cron; env passthrough |
| `apps/web` | Vite + React SPA, a screen-for-screen port of iOS (`PORTING.md`, `parity/` screenshot diffs) |
| `apps/ios` | SwiftUI, iOS 18+, Swift 6, XcodeGen (`project.yml`); Metal shaders for the vault; mock server for Debug/Beta |
| `apps/site` | Static marketing site (`public/`) + waitlist function (`functions/`, KV `WAITLIST`) |
| `packages/core` | Ledger, pack engine, fairness, buyback policy (`buyback/policy.ts`), compliance, payments, shipping |
| `packages/fairness` | Draw steps + WebCrypto verifier |
| `packages/categories/fragrances` | Fragrance plug-in (`_template` for the next category; `pnpm new:category` copies it). Installed categories are listed once, in `apps/api/src/registry.ts` (`INSTALLED_CATEGORIES`) |
| `packages/db` | Drizzle schema + SQL migrations `0000`–`0011` (ledger guards in SQL triggers; `0011` = packs.shelf replaces the him/her enum) |
| `tools/` | `catalog` (harvest, prices), `cutout` (Vision cutouts), `dev-images`, `images` (R2 upload), `promo` (videos), `sounds` |

### Money rules in code

Integer cents as `bigint` end to end, strings in JSON, no floats. Every movement is a balanced
double-entry transaction; Postgres enforces balance at commit, append-only entries, cached balances,
no user overdraft. Every money endpoint takes an `Idempotency-Key`. Pack row lock serializes pulls.

### Docs in the repo

| File | What |
|---|---|
| `docs/WILDCARD.md` | 2026-11-16 overview (this file extends it) |
| `docs/decisions.md` | Engineering decisions, newest last (company log = Google Doc "WildCard: Decisions log") |
| `TODO.md` | Launch, App Store, iOS, site, company to-dos |
| `TODO-payments.md` | §0 = NMI runbook; Coinflow setup and questions; Apple account switch checklist |
| `CHANGELOG.md` | Change history |
| `docs/api-contract.md` | API contract |
| `docs/fragrance-catalog.json`, `docs/catalog-prices.csv` | Catalog and prices |
| `docs/image-permissions.md`, `docs/image-credits.md`, `docs/bottle-images.json` | Photo licensing |
| `docs/plans/testflight-1.0-feedback.md` | Robby's TestFlight feedback plan |

### Outside the repo

| Thing | Where |
|---|---|
| Secrets | `~/.config/wildcard/` (`prod.env`, `staging.env` incl. `TEAM_LOGIN_CODE`, Apple key `AuthKey_5T8SY7L7BF.p8`; back that key up, Apple won't re-issue it) and Cloudflare Worker secrets. Never in git |
| Team Google Doc "WildCard" | https://docs.google.com/document/d/1fatA3FHyZiQMIkNoUerKB77wU-P4MEDTePkv7Y2uy_c/edit (tabs: Overview, Things To-Do, Debt Sheet, Account Log-ins, Money needed to launch, Test Flight 1.0 thoughts, Roadmap, Raising, Robby To-Do, Investor Leads, Web feedback) |
| Underwriting packet | https://claude.ai/artifact/ULkiz61SqwcccDPs1eNZNd (written for Coinflow; reuse for every processor) |
| PayKings handoff | https://claude.ai/artifact/EHWLLFfDeQFhhBHJSxsshX |
| Demo recording | Google Drive folder linked from the team doc |

---

## 9. Infrastructure and accounts

All production infrastructure lives under **ripswildcard@gmail.com** accounts.

| Surface | URL | Runs on |
|---|---|---|
| Marketing site | https://ripwildcard.com | Cloudflare Pages project `wildcard` (wildcard-1pl.pages.dev), KV `WAITLIST` |
| Web app | https://app.ripwildcard.com | Cloudflare Worker static assets (`apps/web/deploy`) |
| API | https://api.ripwildcard.com | Cloudflare Worker `wildcard-api` + one Container (`standard-1`, ½ vCPU, 4 GiB) |
| **Staging web** | **https://app-staging.ripwildcard.com** | Worker `wildcard-app-staging` |
| Staging API | https://api-staging.ripwildcard.com | Worker `wildcard-api-staging` + Container (`basic`) |
| Bottle photos | https://img.ripwildcard.com/bottles | Cloudflare R2, content-addressed, cached a year |
| buywildcard.com | redirects to ripwildcard.com | Cloudflare redirect rule |
| Waitlist admin | https://ripwildcard.com/admin/waitlist | Basic Auth (`ADMIN_PASSWORD` / `ADMIN_USERS` Pages secrets), `?format=csv` |

| Service | Account / detail |
|---|---|
| Cloudflare | ripswildcard@gmail.com (account `ac70971995455ea013592df704d40a3a`). Needs Workers Paid ($5/mo). A second, older Cloudflare account (Akash's personal) still holds an unused Pages project and KV from the old `wildcard.akashsathish.com` site; delete if not needed |
| Database | **Neon** project `wildcard`, AWS us-east-1, Postgres 18; branches `production` and `staging` with separate credentials. Paid plan recommended (point-in-time restore) |
| Email | **Resend**, domain ripwildcard.com verified; codes emailed, never logged in production |
| Apple | Developer team `6LUH3937N2` (individual, to convert); App Store Connect app "WildCard Rips" id `6833111378`, SKU `wildcard-ios`; Sign in with Apple key `5T8SY7L7BF` |
| Google | Cloud project `wildcard-514220`: iOS OAuth client + web client "WildCard Web"; consent screen points at ripwildcard.com; **branding verification pending** (verify ripwildcard.com in Search Console) |
| MapKit JS | Token restricted to app.ripwildcard.com (no address suggestions on staging/local) |
| Stripe | Sandbox account "Wildcard Rips" (unused now) |
| Coinflow | Account exists (login in the team doc), no merchant approval |
| Whop | Business account suspended; appeal window ends 2026-12-15 |
| Social | Twitter (Google login), Instagram @ripwildcard |
| Banking | Mercury; **Slash** (approved via an internal contact) |

### Slash (asked 2026-11-18)

- Slash launched card processing in **September 2026**, but it is a **separate application** with its own
  risk review. A Slash bank account does **not** grant processing.
- Slash's processing rules **prohibit gambling** ("betting platforms, wagering operations, lotteries"),
  and its eligibility page says it can't support businesses that use Slash accounts to "receive, hold,
  move, or distribute funds on behalf of customers, users, players". WildCard holds user balances and pays
  withdrawals, so this risks the **bank account itself**.
- Recommendation: use Slash only as the operating account (payroll, vendors, card spend); keep user money
  flows with the processor. Before relying on manual payouts from the company account, confirm with Slash
  that it's allowed.
- **The internal contact:** use him for a fast, honest answer ("can this business ever be approved, and
  what would you need to see?") and for getting a real risk reviewer to look. Don't use him to push an
  approval past policy: re-reviews would catch it, funds freeze, MATCH listing names the founders, and the
  existing bank account and his job are put at risk.

### Environment state (2026-11-18)

| | Staging | Production |
|---|---|---|
| Web | Deployed 11/18 from the `site/holo-landing` working tree (= `feat/nmi-cards` app code + team login) | Deployed, but still the **Whop build** |
| API | `feat/nmi-cards`, NMI sandbox, manual payouts, healthy; team-login secrets set 11/18 | Whop config, **won't boot**; config now NMI + manual; needs live NMI keys then redeploy |
| Database | Migrated to 0009 | Migrated to 0009, 8 packs seeded, no demo money, admin only |
| Email | Real (Resend) | Real (Resend) |
| Google sign-in, MapKit | Off | On |
| Invites | `ripswildcard@gmail.com` (joined), `akakash.sathish@gmail.com` (pending), `wildcardteam@ripwildcard.com` (joined) | — |

### Deploy commands

```sh
# API (Docker Desktop running; its bin first on PATH)
cd ~/rip-platform/apps/api/deploy && npx -y wrangler@4.156.0 deploy [--env staging]

# Staging web: MUST include the team-login vars (code is TEAM_LOGIN_CODE in ~/.config/wildcard/staging.env).
# --mode staging: skips apps/web/.env.production (so no Google sign-in) and its production check.
cd ~/rip-platform
VITE_API_BASE_URL=https://api-staging.ripwildcard.com \
VITE_TEAM_LOGIN_EMAIL=wildcardteam@ripwildcard.com VITE_TEAM_LOGIN_CODE=<code> \
  pnpm --filter @rip/web build --mode staging
cd apps/web/deploy && npx -y wrangler@4.156.0 deploy --env staging

# Production web: no team-login vars, ever. The API URL and Google web client id come from the
# committed apps/web/.env.production (the build fails without them); the MapKit token isn't in
# the repo, so pass it here or address search is off.
VITE_MAPKIT_TOKEN=<token> pnpm --filter @rip/web build
cd apps/web/deploy && npx -y wrangler@4.156.0 deploy

# Marketing site (bump ?v= in all HTML files before any CSS/JS change; the edge caches them 4h)
rsync -a --delete --exclude refunds.html --exclude shipping.html apps/site/public/ /tmp/wc-site/
cd apps/site && npx -y wrangler@4.40.0 pages deploy /tmp/wc-site --project-name wildcard --branch main

# Ops against a database (load that env first)
set -a; source ~/.config/wildcard/staging.env; set +a
cd ~/rip-platform/apps/api && npx tsx src/scripts/ops.ts invite:list
```

Gotchas:
- **Never run wrangler with the home folder as the working directory.** It creates `~/.wrangler`, which
  hides the real login ("set CLOUDFLARE_API_TOKEN" error). Delete `~/.wrangler` if it appears.
- wrangler is logged in as ripswildcard@gmail.com, so deploys of Akash's other Cloudflare projects need a re-login.
- Local site dev needs `--kv WAITLIST`; a stale wrangler may hold :8788.
- Container: a new deploy or secret change replaces the running API container (since 11/16).
- Rate limits are in memory: one API instance on purpose; move to Redis before scaling.

---

## 10. Testing access

### Staging web app (shareable, test money only)

> **https://app-staging.ripwildcard.com**
> Username **wildcardteam** · Password **wildcardpassword**
> Tap "Continue with email", type the username in the Email box. No emailed code needed.
> Test card **4111 1111 1111 1111**, exp **10/29**, any CVC.

- Account `wildcardteam@ripwildcard.com`, onboarded (state NC), balance starts at $0.
- How it works: the API's App Review fixed-code mechanism (`REVIEW_ACCOUNT_EMAIL` +
  `REVIEW_ACCOUNT_CODE` secrets on `wildcard-api-staging`), and the staging web build maps the username to
  that email and enters the code itself (`TeamLogin` in `AccountStep.tsx`). Password still checked;
  10 tries per address per IP per 15 minutes.
- If someone gets "Wrong email or password", it's almost always a mistyped password (one tester's
  attempt had 15 characters; the password is 16).
- Google sign-in is off on staging. Other people can get their own staging login via `ops invite:add`.

### iOS

- **TestFlight**: internal group "WildCard team"; latest build **1.0 (5)**, 2026-11-12. The Beta build runs
  an in-app mock server: fake money ($1,000 start), codes autofill, placeholder photos, resets on cold launch.
- Debug-only dev login: email `user` / password `pwd` → the seeded demo account (compiled out of Release).
- Simulator: **"Rip iPhone 17 Pro"** (`C10B9FB0-3DCD-4B7A-BB0C-6D89833D4C5E`) is the only one kept; verify
  layouts there, make components responsive. QA flags: `DEMO_SCREEN`, `DEMO_RARITY`, `DEMO_AUTOPLAY`,
  `DEMO_SEED_PULLS`, `DEMO_TIME_SCALE`, `DEMO_NO_DEV_PHOTOS`.
- Upload a build: bump `CURRENT_PROJECT_VERSION` in `apps/ios/project.yml`, `xcodegen generate`, archive
  the `Beta` configuration, export with `ExportOptions.plist` (full commands in `TODO.md` "TestFlight").

---

## 11. What's next (prioritized)

### Go / no-go

1. **Get a processor live.** Owner submits PayKings; email Aeropay and TabaPay; keep Coinflow moving;
   one-line asks to Finix, EPX, Stripe pre-approval. Reuse the underwriting packet. Disclose withdrawals.
2. **Gaming lawyer's opinion** ($5k–25k). Then adjust the product to it (blocked states, age, AMOE, credit-only sell-back if required).
3. **Company basics**: 83(b)s (deadline!), EIN, NC registration, D-U-N-S, Apple org account.
4. **Ask Slash** (via the contact or in-app chat) whether this business can use the account, and whether manual payouts from it are allowed.

### Launch engineering

- Production: live NMI keys → redeploy prod API + web from `feat/nmi-cards`; real $ deposit + refund test.
- Commit the staging team-login change and the site edit; merge the current line back to `main`.
- Health checks / alerts on `/health/ready`; database backups with a tested restore; error tracking.
- Apple Pay / Google Pay in Collect.js; 3-D Secure; move iOS off Coinflow to the live processor.
- Launch-day site copy: "Join the waitlist" → "Request an invite" / "Enter the vault", "Sign in" link to the
  app, drop "on iPhone", operator name in the footer.
- Web polish from Robby's desktop feedback: smoother box swiping on desktop, dead space top-right.
  (Logo, green/black branding and favicon: done with the brand kit, `feat/brand-kit`.)
- Retail prices for the catalog; licensed bottle photos (soona or lightbox).
- Authenticity receipt (promised in the explainer).
- Product backlog from the 11/10 once-over: show sell-back rule + EV on the pack page, share card, recent
  big pulls, notification before the offer drops, multi-open, richer wallet rows, collection sort/filter,
  plain-language Provable Odds, Settings + in-app support, deposit presets matching pack prices.

### App Store (after web launch)

Legal opinion, licensed photos, live payments on iOS, KYC, authenticity receipt, privacy labels, age
rating answers per the lawyer, review notes with the reviewer login, US-only minus blocked states,
phased release. Expect 1–3 rejections in this category.

### Growth and raise

Waitlist to 100+ (pre-seed) then 1,000+ (seed); Anna on content/UGC; Steve Ziff meeting (11/18);
LeapYear, YC, Jack Settleman, Faisal, Colgate, UNC Innovators; pitch deck leading with profitability
(house edge + sell-back recycling) and the female-audience wedge.

---

## 12. Decisions log (condensed, newest last)

| Date | Decision |
|---|---|
| 11/06 | Category = **colognes/fragrances**, not coins. Mobile-first native SwiftUI; TypeScript API |
| 11/07 | Rip should feel like Trove's flow with original visuals; motion is the focus |
| 11/08 | Use scraped photos as dev placeholders for now; licensed photos before launch |
| 11/09 | For Him / For Her shelves; packs are gift boxes; pack names Deuce/Jack/King/Ace; Vault tab → **Collection** (a dresser); onboarding; **never build spending limits** |
| 11/10 | Vault opening v3, keep the original explosion; TestFlight Beta config with mock server |
| 11/11 | Delaware C corp via Clerky |
| 11/12 | **Web first, invite-only, real money.** Stripe → Coinflow. Marketing site live. Shipping open. Profile pictures dropped. /about page removed (don't re-add without asking) |
| 11/13 | Cloudflare Workers + Containers for the API; Neon Postgres 18; bottles **drop shipped** (no "held in our vault" claims) |
| 11/14 | Fixed odds with replacement (built 11/21); no repeats (planned, not built); odds by tier; production hides unlicensed photos |
| 11/15 | **Withdrawals must exist at launch.** Whop tried and suspended. Back to Coinflow, then **PayKings/NMI as the launch path**; manual withdrawals; $2,500 deposit cap |
| 11/16 | NMI verified on staging (sandbox) |
| 11/17 | Site redesign "Holo" shipped (separate phone and desktop layouts) |
| 11/18 | Staging team login `wildcardteam` created; "chance" removed from the website; processor research (Aeropay/TabaPay/Finix/EPX); Slash processing is separate and prohibits gambling; don't push approvals through the contact |

---

## 13. Working preferences (how Akash wants things done)

- Concise copy everywhere; real bottle photos over drawings.
- Native/system components first; light and dark consistent everywhere.
- Never suggest or build spending/deposit limits.
- Keep the original vault explosion; polish around it.
- Promo videos use `tools/promo/assets/logo.png`, shot slowed, verified smooth.
- Work autonomously, ask only when essential, open the finished result at the end.
- "The website" with no qualifier = ripwildcard.com (not Akash's portfolio).
- Keep the team Google Doc updated when WildCard developments happen (not the Onboarding, Debt Sheet,
  Account Log-ins, Anna overview or TestFlight-thoughts tabs).

**Security note:** the Google Doc's "Account Log-ins" tab holds plaintext passwords and a live Resend API
key. Consider moving them to a password manager (1Password/Bitwarden shared vault) and rotating the
Resend key, since anyone with doc access has them.
