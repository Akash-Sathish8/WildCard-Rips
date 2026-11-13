# Porting the iOS app to the web (apps/web)

The web app is a screen-for-screen port of the SwiftUI app in `apps/ios/Rip`. At iPhone size it
must be pixel-identical to the iOS app; from 768px wide it gets a deliberate desktop layout. This
file is the shared brief for everyone porting a part of it.

## Goal and bar

- **Phones:** match the iOS app exactly: layout, spacing, type, colours (light and dark), copy,
  states, errors, motion. The iOS source is the spec: read the Swift, don't guess.
- **Measured:** `parity/` captures the iOS app (simulator, iPhone 17 Pro, 402×874 @3x) and the
  web app (WebKit, same size, scale and safe areas) on the same data and diffs them. The target is
  ≤ 0.5% differing pixels per state (antialiasing ignored). What can't match (icons: SF Symbols may
  not ship on the web; Apple's system materials) is explained in your report, with the numbers.
- **Desktop (≥ 768px):** top nav replaces the tab bar (already in the shell); content in a centered
  column (max 1120px); sheets become centered modals (the `Sheet` component does this); pack detail
  in two columns (box left, pool and odds right, sticky buy bar); collection shelves hold 6 to 8
  bottles; the rip stage fills the viewport keeping the vault's aspect, decision panel docked right.
  Keyboard: Space/Enter skips the reveal; S, K, P act on the decision panel; Esc closes sheets.
- **Behaviour parity:** same API calls, idempotency (keys from `newIdempotencyKey(scope)`, reused
  across retries until `ApiError.isDefiniteRefusal`), same error codes → same copy, same polling.

## Stack and shared code (lead-owned: don't edit; ask in your report)

- Vite + React 19 + TypeScript (strict), react-router 8, TanStack Query 5.
- `src/design/` tokens (ported from Theme.swift / Typography.swift / Motion.swift), base text
  classes (`.t-*`, `.eyebrow`), components (`PrimaryButton`, `SecondaryButton`, `StatView`, `Badge`,
  `RarityChip`, `BalancePill`, `SectionHeader`, `Hairline`, `Sheet`), icons.
  `Sheet` takes `detent="medium" | "large"` (iOS 26 geometry, measured), `glass`, `grabber` and
  `dark`, and handles stacks (a sheet over a sheet); put `SheetBar` (inline title, leading and
  trailing items) and `GlassButton` (bar buttons) in it rather than drawing your own. Line
  heights: one-line text at `--lh-tight` (SF's own height), wrapped text at `--lh-*` with
  `.t-wrapped`; see base.css.
- `src/app/` shell (tab bar, `.page`, `.page-title`, `.page-toolbar`), session model `useApp()`
  (user, balance, fairness, `applyBalance`, `holdingsChanged`, `refresh`, `signOut`, …), parity hook.
- `src/api/` the client (`api.*`, `ApiError`, `newIdempotencyKey`) and types mirroring the contract
  (`docs/api-contract.md`). Money is a string in JSON; convert with `cents()` from `src/lib/money`.
- `src/lib/` money/odds formatting, rarity, rules (usernames, states, ZIP, sell caption, relative time).
- `parity/states.ts`, `capture-*.ts`, `diff.ts`, `fixture.ts`, `setup.sh`, `vite.config.ts`, `package.json`.

You own only your folders (below). Add your own CSS files and icons there (draw icons to match the
SF Symbol the iOS code names). Cross-part pieces are stubs with fixed props: import and use them
even while stubbed; their owner fills them in. Don't change a stub's props without saying so.

| Part | Owns | Stubs it implements |
|---|---|---|
| art | `src/art/` | `ItemVisual`, `PackBox` (+ BottleArt, Guilloche, Cards) |
| packs | `src/features/packs/` | PacksView, PackDetailView |
| collection | `src/features/collection/`, `src/features/collectors/` | `UsernameEditor` |
| wallet | `src/features/wallet/`, `src/features/shipping/` | `DepositSheet`, `ShipSheet`, `AddressForm`, `ShipmentsView`, WalletReturn |
| profile | `src/features/profile/`, `src/features/fairness/` | `PullFairnessSheet`, `FairnessInfoSheet` |
| onboarding | `src/features/onboarding/`, `src/features/auth/` | `HowItWorks`, OnboardingFlow |
| rip | `src/features/rip/`, `src/features/vault/`, `public/sounds/` | `RipStage`, `VaultLoop` |

Routes (in `src/app/App.tsx`): `/packs`, `/packs/:slug`, `/collection`, `/wallet`, `/wallet/return`,
`/profile/*` (Profile renders its own sub-routes: `fairness`, `username`, `shipments`, `address`).
Signed-out and onboarding users see `OnboardingFlow` at any URL.

**Deep links for sheets:** support `?sheet=<name>` to open the same sheet iOS's `DEMO_SHEET` opens
(e.g. `/collection?sheet=item` opens the first bottle's sheet). The parity states use them.

## The parity loop

Already running (don't stop them): the parity API on `http://localhost:4100` (database
`rip_parity`, account `parity@rip.local`: $720, six kept bottles, username `parity`; plus
`fresh@rip.local` before eligibility and `eligible@rip.local` before How it works) and the web
dev server on `http://localhost:5181` (hot reloads your edits). iOS references are in
`parity/out/ios/<state>-<light|dark>.png`.

From `apps/web`:

```sh
npx tsx parity/capture-web.ts <stateId ...>   # web screenshots
npx tsx parity/diff.ts <stateId ...>          # numbers + parity/out/report-<first id>.html
```

Look at `parity/out/ios-<state>-<theme>.png`, `web-…` and `diff-…` (status bar cropped) with your
image viewer (the Read tool) and fix what differs. Repeat until each of your states passes or the
rest is explained. Need another state? Add it to `parity/states-<part>.ts` and capture its iOS
reference with `npx tsx parity/capture-ios.ts <id>` (waits for the simulator lock; never `--build`
unless you changed Swift, and only the rip part changes Swift).

## Rules

- `pnpm --filter @rip/web typecheck` and `pnpm lint` (repo root) must pass.
- Buttons are `<button>`, links are `<a>`; labels on icon buttons; visible focus; respects
  `prefers-reduced-motion` (fades instead of movement, as iOS's Reduce Motion does).
- No tokens in storage, no `dangerouslySetInnerHTML`, no new dependencies without saying why.
- Don't commit. Leave your changes in the working tree; the lead reviews and commits.
- Finish with a report: what you ported, parity per state (light/dark %), what still differs and
  why, any change you need in lead-owned files, any stub prop change.
