# TestFlight 1.0 feedback (Robby, 2026-11-10): plan

Source: "Test Flight 1.0 thoughts" tab of the WildCard team doc. Decisions were made by Akash on 2026-11-10 and are recorded inline.

## What the code does today

- **Sign-up**: account → About you (legal name + birthday, 18+ by birthday) → Address (full street address) → How it works. `POST /me/onboarding/complete` needs all three.
- **Why the address is required**: `requireProfile` (purchase, deposit) needs the profile and an address because the address's **state** joins the IP region in every region check (`addressRegionFor` → `GeoContext.addressRegion`, spec §8). So the address is a state-eligibility safeguard, not a shipping need. The street, city and ZIP are only needed to ship.
- **Sound**: synthesized effects already exist (`Resources/Sounds/*.wav`, `tools/sounds/synth.py`): one per vault beat (mines, ticks, drone, charge, blast, tiers, reveal, count-up, land). They run on an `.ambient` + `.mixWithOthers` session, so other audio keeps playing and the silent switch mutes them. `Sounds.isOn` exists but nothing in the UI reaches it.
- **Haptics**: already rich: CoreHaptics patterns for every vault beat, the count-up, keep and sell, plus `.sensoryFeedback` on button presses, tabs, the pack carousel and errors. No way to turn them off.
- **Prices**: every item's shown value (`fmvCents`) comes from `guideCents` in `docs/fragrance-catalog.json`, which is **FragranceNet's discounted "our price"** (2,687 of 2,734 items), not retail. The API seed sets cost basis to 85% of it. Retail (MSRP) isn't in the data.
- **Withdraw**: a disabled button right next to Add funds.
- **Usernames / public collections**: none.

## Changes per item

### 1 + 2. Shorter sign-up; 18+ by accepting the Terms
- **Server**: new nullable columns `users.home_region` ("NC"), `users.terms_accepted_at`, `users.terms_version`, plus `username`, `collection_public` (item 8). Migration `0005` backfills existing onboarded users (`terms_accepted_at = onboarded_at`, `terms_version = 'legacy'`, `home_region` from their address), so they're unaffected.
- New `PUT /me/eligibility { region, acceptTerms: true }`: validates a US state, refuses blocked states (`451 REGION_BLOCKED`), records the state, `TERMS_VERSION` (server constant = the date on the live Terms page) and the timestamp, and writes an audit row (`terms.accepted`).
- `addressRegionFor` → the address's state, else `home_region`, so the region gate keeps both IP and declared state. `requireProfile` and `completeOnboarding` accept terms + a state (or the legacy name + birthday + address).
- `/me/profile` and `/me/address` stay (legal name moves to ID verification at withdrawal; the address is for shipping and the Profile editor).
- **iOS**: onboarding becomes account → **Before you play** (state picker + one toggle row "I'm 18 or older and agree to the Terms and Privacy Policy", links to the live pages) → How it works. AboutYouStep is deleted; AddressStep stays for Profile and shipping.
- **Shipping**: Ship stays "Soon". `ShippingAddressGate` (a modifier) is wired to the Ship button: when shipping opens, tapping it asks for the street address first if none is on file.
- Account screen copy: the "18+ … by continuing you agree" line goes; the checkbox replaces it.

### 3 + 4. Audio on the blast; mute switch
- Audio stays on (assets exist). `Sounds` sets the ambient session at launch, skips effects during a phone call (`CXCallObserver`), and lets the looping drone fall silent when other audio asks for it (`secondaryAudioShouldBeSilencedHint`). Music apps keep playing; the silent switch still mutes.
- Profile → new **Sound** and **Haptics** toggles (`@AppStorage`), shared with `Sounds.isOn` / `Haptics.isOn`.
- Vault explosion visuals untouched.

### 5. Haptics
- `Haptics.isOn` gates every `Haptics` call; `.sensoryFeedback` sites go through `.hapticFeedback(...)`, which returns nil when off.
- Fill the gaps: deposit success already exists; add username saved, Before you play continue, report sent. Don't double up on beats that already fire.

### 6. Retail prices, internal cost
- Catalog items get an optional `retailCents` (MSRP). Shown value = `retailCents ?? guideCents` in the API seed and the iOS mock.
- Costs live in **`docs/catalog-prices.csv`** (server-side only): `key, brand, name, conc, ml, retail_cents, cost_cents, cost_source`. `cost_cents` is prefilled from the FragranceNet price we already have (that is the buy price), `retail_cents` is blank for the team to fill in. Nothing is scraped.
- `tools/catalog/prices.py apply` copies `retail_cents` into the catalog JSON and re-solves `mockWeight`s so each pack stays at 90% EV on the shown value. The API seed reads `cost_cents` for `items.cost_basis_cents` (fallback: 85% of shown value, as today).
- Cost never appears in any API response (test asserts it). Release excludes the catalog JSON; Beta/Debug bundle it (it carries `guideCents`, as today).

### 7. Withdraw
- Wallet: Add funds goes full width; Withdraw moves to its own section at the bottom ("Withdraw", disabled, "Opens after ID verification."). No play-through rule; Robby's "spend deposits before withdrawing" goes to TODO.md for the lawyer.

### 8. Usernames, public collections, report
- **Server**: `users.username` (unique on `lower(username)`), `users.collection_public` (default false).
  - `PUT /me/username { username }`: 3–20 of `[a-z0-9_.]`, no leading/trailing/double dot, reserved words and a small profanity list refused (`422 USERNAME_NOT_ALLOWED`), taken → `409 USERNAME_TAKEN`. Case-insensitive, stored lowercase.
  - `PUT /me/collection/visibility { public }`.
  - `GET /users/:username/collection` (signed in): `{ username, items: PublicCollectionItem[], totalValueCents }`; `404` when private or unknown (no existence leak). Items carry only the card, rarity and pack name.
  - `POST /users/:username/report { reason }`: audit row + alert `USER_REPORTED`; idempotent per reporter/target per day is overkill → plain log.
  - Deletion blanks username and makes the collection private.
- **iOS**: Profile header shows `@username` or "Choose a username"; Username editor; "Public collection" toggle; "Find a collector" search (exact username) → read-only collection page with a Report menu. Optional prompt: Collection tab shows a one-line prompt when no username is set.
- Profile pictures: skipped (UGC images need moderation, guideline 1.2). Noted in TODO.md.

## Tests
- API: eligibility (blocked state, missing terms, money routes unlocked, legacy users still pass), username rules (taken, case, reserved, profanity), visibility (private 404, public items), report audit, cost never serialized.
- iOS unit: OnboardingStep.first with new fields, UsernameRules mirror. UI tests updated for the new onboarding.

## Risks
- **Legal**: dropping the birthday means age is self-attested (checkbox) until KYC. Robby's proposal; flag for the lawyer. Region gate keeps IP + declared state.
- **Retail values**: until `retail_cents` is filled, the app still shows FragranceNet prices. Once filled, shown values (and sell-back cash) rise to retail; weights re-solve to keep 90% EV on the shown value, so the house edge on sell-back is unchanged, while the margin on kept/shipped bottles grows (cost stays at FragranceNet).
- UGC: usernames need a report path (done) and a way to act on reports (manual for now).
