# Wildcard Brand Kit v1: how it maps onto the code

Source: Robby's Dropbox kit (Nov 2026). Everything else in this folder is the kit itself, unedited
(minus the social banners and the vault-timer badges, which the app has no use for yet). Read
`00_START_HERE.pdf`, `04_Colors/RULES.txt`, `09_Voice_Copy/Wildcard_Voice_and_Copy.md` first.

The iOS app, the web app and the site must use **exactly** these values. Web and iOS mirror each
other value for value (art files cross-reference each other).

## Palette

| Token | Hex | Use |
|---|---|---|
| vault-black | #050806 | page background |
| deep-vault | #0B2216 | cards, surfaces, glow falloff |
| surface | #111A15 | raised panels, inputs |
| line | #1E2E25 | borders, dividers, progress tracks |
| signal-green | #39FF7A | primary accent: buttons, links, active states. Never big filled areas. |
| mint | #7CFFC4 | foil highlight, hover |
| volt | #E9FF8A | big hits, reveal light |
| ice | #5CE1E6 | foil shift, **sold back** |
| bone | #F2F5F3 | main text |
| sage | #9FE8BC | tagline, small-caps labels |
| muted | #A7B3AC | secondary text |
| on-green | #050806 | text on Signal Green buttons |

- Holo: `linear-gradient(120deg, #7CFFC4 0%, #39FF7A 28%, #E9FF8A 52%, #5CE1E6 76%, #2BD96B 100%)`
  (stops for native: mint 0, green .28, volt .52, ice .76, #2BD96B 1).
- Glow `0 0 24px rgba(57,255,122,.35)`, strong glow `0 0 48px rgba(57,255,122,.55)`.
- Spotlight background `radial-gradient(ellipse at 50% 0%, #1D5C36 0%, #0A1F13 45%, #030504 100%)`.
- Holo only on: the logo, the CARD half of the wordmark, rip/reveal moments, top-tier (Ace) and hit stamps.
  **Not** on buttons.
- No brown, no gold, no white backgrounds. Gold → volt, warm/brown lights → mint/deep-vault.

## Rarity (kit has none; only legendary changes, gold is banned)
legendary core #E9FF8A, highlight #F7FFD0. Common/uncommon/rare/epic unchanged.

## Tiers (pack = black box + edge/seal/glow in tier color; higher tier = more glow, more foil)

Tier keys: minis = Deuce, starter = Jack (default), core = King, elite = Ace.

| key | name | tier | foil | foilLight | band | bandLight | glowLight | glowBase | glowStrength | numeral |
|---|---|---|---|---|---|---|---|---|---|---|
| minis | Deuce | #8FA89A | 0x8FA89A | 0xDCE8E1 | 0x5E6F66 | 0xB9CBC1 | 0x8FA89A | 0x2B3631 | 0.55 | 2 |
| starter | Jack | #5CE1E6 | 0x5CE1E6 | 0xC9F7F8 | 0x2E8E93 | 0x9BEEF1 | 0x5CE1E6 | 0x0F3E40 | 0.70 | J |
| core | King | #E9FF8A | 0xE9FF8A | 0xF7FFD0 | 0x9DB44A | 0xF2FFB8 | 0xE9FF8A | 0x3E4716 | 0.85 | K |
| elite | Ace | holo | 0x7CFFC4 | 0xE9FF8A | 0x0B2216 | 0x39FF7A | 0x39FF7A | 0x0B2216 | 1.00 | A |

Ace's seal/foil is drawn with the holo stops (it is the only holo pack). Pack names render in their
tier color (Ace: holo text). The pack box body stays black for every tier.

## Vault finishes (ids unchanged: sounds `clank-<id>` and canvas cache keys use them)

Shared black body for every finish:
frameA 0x14201A, frameB 0x070C09, hingeA 0x2A3A31, hingeB 0x111A15,
faceA 0x111A15, faceB 0x050806, dial 0x050806, hub 0x060A08.

| id (tier) | boltA | boltB | engrave | engraveAlpha | guilloche | mark | edge | edgeBoost |
|---|---|---|---|---|---|---|---|---|
| steel (Deuce) | 0x8FA89A | 0x4A5A52 | 0x8FA89A | 0.10 | false | 0xF2F5F3 | 0x8FA89A | 1 |
| bronze (Jack) | 0x5CE1E6 | 0x2A7F84 | 0x5CE1E6 | 0.13 | false | 0xC9F7F8 | 0x5CE1E6 | 1.4 |
| gold (King) | 0xE9FF8A | 0x8A9A3E | 0xE9FF8A | 0.20 | true | 0xF7FFD0 | 0xE9FF8A | 2 |
| obsidian (Ace) | 0x7CFFC4 | 0x2BD96B | 0x39FF7A | 0.22 | true | 0xE9FF8A | 0x7CFFC4 | 3 |

The legendary inner vault (web `vault/draw.ts` ~1096, iOS `InnerVault.swift` ~52) uses `gold` (King),
which is now volt, not gold. The brand rim lights (web `vault/metrics.ts` `Brand`, iOS `Brand.swift`
icon-edge colors) become mint #7CFFC4, green #39FF7A, cyan → ice #5CE1E6, lime → volt #E9FF8A.
**Never touch the detonation/explosion** (fire colors, timing, particles).

## W mark
Kit `06_Stamps_Submarks/W_Glyph/*.svg`: in a 240×240 rounded square (rx 56), a polyline through
(48, 76.8) (76.8, 166.8) (120, 112.8) (163.2, 166.8) (192, 76.8), stroke width 30, round joins and
caps. Normalised to the box: x/240, y/240, stroke 0.125. Every code-drawn W (pack lid, vault hub)
uses this polyline, scaled; no other W shape.

## Type
- Display: **Russo One** (one weight). Headlines, pack names, static prices, buttons, nav. Always caps.
  Tracking: h1 .04em, pack name .06em, price .02em, button .12em, small-caps label .3em (sage).
- Stamp: **Black Ops One**. Badges and hit moments only. Never body text.
- Body: the iOS and web apps keep the system font (Akash's call); the site keeps Inter.
- Counting/animated money values keep the system font with tabular figures (Russo One has no tnum).
- Files: TTF in `05_Typography/fonts`, woff2 in `05_Typography/web`.

## Badges (`06_Stamps_Submarks`, PNG 440 px and @2x 880 px)
- Hit stamp on the reveal: rare → `Hits/BigW_Volt`, epic → `Hits/BigW_Holo`, legendary → `Hits/KingPull_Burst`.
- Outcomes: vaulted → `Status/Vaulted_Tile`, shipped → `Status/Shipped_Tile`, sold back → `Status/SoldBack_Ring`.
- Decorative next to existing text (alt="" / accessibilityHidden). Use as-is: never recolor or redraw.

## Copy
"Wildcard" in sentences, WILDCARD in logo/headlines, never "WildCard". Avoid gamble, bet, wager,
casino, jackpot, win money, cash out, odds-on, loot box, payout. Say "sell back" not "cash out",
"pull"/"hit" not "win". Button text: RIP PACK / OPEN VAULT / SHIP IT / SELL BACK / JOIN WAITLIST.
