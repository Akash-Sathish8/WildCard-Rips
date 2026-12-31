# Gaming: price research, sources and the weekly routine

Checked 2026-12-30 (UTC times per row in [gaming-prices.csv](gaming-prices.csv)). Every price was read
from the product page itself; nothing comes from memory, search snippets or MSRP lists. Rows a page
didn't show clearly are in the CSV with `in_catalog=no` and the reason.

## What a row records

Exact name, platform, identifier (UPC from the page's own data; PlayStation Direct and Logitech
SKUs or model numbers where no UPC is shown), retailer, URL, regular price, current price, stock,
delivery to the winner, UTC time, modeled cost, and for every console and every item over $100 a
second source with its price, stock and time, and the gap (flagged over 5%).

- **Value** is the regular price (repo rule: never a sale or a marketplace price).
- **Modeled cost** is the higher of regular and current price: sales come and go, and the pack
  must still pay at full price. All cost figures are modeled.

## Sources

| Store | robots.txt | How the page was read | Delivery to the winner |
|---|---|---|---|
| Nintendo Store | allows product pages | page data (UPC, price, stock) and the rendered page | $6.99 UPS Ground, free over $50 (store page) |
| GameStop | allows product pages | browser page; only the New condition card counts (below) | Ship to Home $7.99 (free only for paid Pro members, not used); consoles $15 each (modeled) |
| Logitech G | allows product pages | browser page | free shipping (store page) |
| Funko | allows product pages (plain requests get 403; the browser page loads) | browser page | free over $65 (store page); $8.95 under is modeled |
| Razer | allows product pages | browser page | modeled $8.95 |
| PlayStation Direct, Xbox.com | allow product pages | browser page | not used: their terms bar resellers (below) |

**GameStop rule.** A GameStop page opens on whichever condition is in stock, and its top price and
Add to Cart button belong to that card. The first pass read the page-wide price and button, so a
Pre-Owned price or button could pass as New. Now a row counts only if the New card is selected,
has its own price, is buyable, offers Ship to Home (not store pickup only) and Add to Cart is
present, and the New price is not below the Pre-Owned price (clearance, no regular price shown).
`tools/catalog/gaming-research/gs3.mjs` reads the cards; `curate.py` applies the rule.

**Sale prices.** Every page is read for a strike-through, was or list price, and for "% off" and
"save $" text next to the price; a higher price whose discount matches is the regular price.
Funko's "FINAL SALE" is a return policy, not a discount.

Not used: Target (search page returned no product links to us), Walmart (not tried), Pokémon
Center (403 to us; not retried around), gear.xbox.com (rate limited).
No logins, CAPTCHAs or blocks were bypassed.

## Resale and third-party shipping terms (each store's own page)

| Store | Finding | Used |
|---|---|---|
| PlayStation Direct | Terms of Use: "NO RESELLERS ... Resellers, as determined by us in our sole discretion, are not eligible to purchase." | no |
| Microsoft Store (xbox.com) | Terms of Sale: products are "for use by end users only and are not available for purchase or use by resellers." | no |
| Sega shop | Terms bar reselling and relisting site content. | no |
| Turtle Beach / PDP | Products are for end users and not authorized for resale. | no |
| HP / HyperX | Terms prohibit resale. | no |
| Mattel Shop (Hot Wheels) | Mattel may refuse sales to dealers or resellers. Its gaming pages also showed no Add to Cart to us. | no |
| Razer | [Terms of Sale](https://www.razer.com/legal/terms-of-sale): Razer may "decline to process or accept any Order ... at our absolute discretion" and "prohibit the re-sale of certain Products that are identified as \"not for resale\" at the time you place an Order"; an order may be cancelled if "you place an unusually large Order" or "there is a high volume (beyond the usual amounts) of Products sent to the shipping address". None of the 3 rows is marked "not for resale" on its page. **Risks for the owner's lawyer:** an order may be cancelled if "you place an unusually large Order" or "there is a high volume (beyond the usual amounts) of Products sent to the shipping address specified by you" ([terms of sale](https://www.razer.com/legal/products-and-services-general-terms-of-sale), read 2026-12-30 05:02Z); its store does not honour resale certificates (reported by the reviewer, not read by us); and its [vendor terms](https://www.razer.com/legal/vendor-terms-conditions) bar vendors from "resell[ing] the Razer products in combination with any other products". | No for now: held, `needs_manual_or_feed_check` (see below) |
| Nintendo Store | [Purchase Terms](https://www.nintendo.com/us/purchase-terms/) section 4: "Products are for personal use and may not be resold for commercial purposes." Also: "Nintendo may impose a limit on the quantity of a particular Product that you may purchase" and "Nintendo reserves the right to reject your order for any reason." This is the same kind of clause that excluded PlayStation Direct and Microsoft Store. It covers 150 of the 306 rows and the only console. Other sellers for the same items: `gaming-sourcing.csv`. | in the catalog until the owner decides |
| GameStop | [Conditions of Use](https://www.gamestop.com/disclaimer.html): users may not "Reproduce, duplicate, copy, sell, resell or otherwise exploit for any commercial purposes any portion of, use of, or access to the Sites" or "Use a buying agent to conduct transactions on the Sites"; "GameStop reserves the right to refuse service, terminate accounts, remove or edit content, or cancel orders in its sole discretion." No clause on reselling goods bought there was found. | yes |
| Funko | [Reseller portal](https://www.funko.com/reseller-portal): wholesale needs "a verifiable brick-and-mortar location or your company's own e-commerce site" and a "Minimum of $50,000 USD in invoiced goods directly through Funko per calendar year"; it does "NOT accept applications for online resellers selling only through 3rd party platforms". The consumer Terms & Conditions page (funko.com/terms-and-conditions/terms-conditions.html) rendered only its menu to us, so the consumer terms are unread. | yes, terms unread |
| Logitech G | [Logitech Terms of Use](https://www.logitech.com/tos/terms.html) bar exploiting "any information, software, or other material obtained through this Website for commercial purposes"; nothing on reselling goods. The sale terms pages tried (logitechg.com and logitech.com `/legal/terms-of-sale`, `/legal/sales-terms.html`) rendered only menus to us, so the sale terms are unread. | yes, sale terms unread |
| Walmart (other seller, not used yet) | [Terms of Use](https://www.walmart.com/help/article/walmart-com-terms-of-use/3b75080af40340d6bbd596f116fae5a0): "Walmart also reserves the right, at our sole discretion, to prohibit sales to dealers or resellers", defining reselling as "purchasing or intending to purchase any Product(s) from Walmart for the purpose of engaging in a commercial sale of the same Product(s) to a third party." | no |

**Stores checked 2026-12-30.**

| Store | Finding | Used |
|---|---|---|
| Videogames New York | robots.txt allows our reader (10 s apart, no search or sorted lists). Terms bar evading purchase limits for resale; no reseller ban found. Pages state the condition and the store's own stock. | yes: stock of 3 or more, or untracked |
| Colamco | read in full | yes |
| Central Computers | 36 more pages: marked down, under 3 left, or office gear | nothing new |
| Beach Audio | well above ordinary prices | no |
| Neobits | may be read; a reseller at marked-up prices | not explored |
| PCNation | terms: not for commercial use | no |
| JSAUX, Hand Held Legend | bar resellers and scraping | no |
| CDW, Connection, ShopBLT, GameGenix | refused our reader (403); not retried | no |
| TigerDirect | closed | no |
| Incube8 Games | terms bar resellers and scraping | no |
| Songbird Productions | robots.txt blocks Claude's crawler | no |
| Arcade Shock, Alpha Omega Hobby | terms bar resellers and scraping | no |
| Focus Attack, Qanba USA, Level Up Video Games | robots.txt blocks Claude's crawler | no |
| Paradise Arcade Shop | allowed, but sells arcade parts only | no |
| Old Skool, Player One Start, Surge | refused our reader (403); not retried | no |
| Pink Gorilla, Physicality Games, Homebrew Factory | no terms page found where their shop software keeps it | not used |

**Small runs.** A game whose page gives a small fixed run (1,500 or 2,000 made), a copy number or a pre-order is out,
whatever its Add to Cart button says. At Videogames New York that took Galactic Wars EX, Hyper-5, Overdriven Evolution,
Rick Henderson and Stellar Interface for PS5. Inertial Drift and R-Type Final 2 had sold out, Radiant Silvergun had 2 left,
and Wolflame's page warns that some Dreamcasts can't read it.

Shipping a prize straight from a store to a winner (a different name and address from the buyer)
is not addressed by any terms read. Owner decision.

## Automated reading: each store's terms and robots.txt (read 2026-12-30)

Checked before reading any more product pages. A store whose terms or robots.txt bar automated
tools or AI agents is not read again; its existing rows stay listed for the owner to check by hand.

| Store | Terms on automated access | robots.txt | Read again |
|---|---|---|---|
| Nintendo Store | [Terms of Use](https://www.nintendo.com/us/terms-of-use/): users may not "Use any robot, iframe, spider, crawler, scraper or other automated means or interface not provided by us to access the Services". | [robots.txt](https://www.nintendo.com/robots.txt) names GPTBot, Claude-Web and Claudebot and allows them only `/jp/nintendo-direct/description/`. | no (150 rows) |
| GameStop | [Conditions of Use](https://www.gamestop.com/disclaimer.html): users may not "Use or attempt to use any engine, software, tool, agent, data or other device or mechanism (including browsers, spiders, robots, avatars or intelligent agents) to navigate or search the Site other than the search engine and search agents provided by GameStop or generally publicly available browsers", or "Make any use of data extraction, scraping, mining or other data gathering tools". | No AI-specific group. | no (25 rows) |
| Logitech G | [Terms of Use](https://www.logitech.com/tos/terms.html): users may not "Use any robot, spider, scraper, or other automated means to access this Website or services for any purpose without our express written permission". | Lists AI crawlers by name. | no (17 rows) |
| Funko | [Terms & Conditions](https://funko.com/terms-and-conditions/terms-conditions.html) did not render any text to us (only the menu); `/terms-of-use/` returns 404. | No AI-specific group. | not until the terms are read (111 rows) |
| Razer | [General Terms of Use](https://www.razer.com/legal/general-terms-of-use): no clause on robots, scraping or agents; "Without our prior written consent, you may not exploit the Razer Sites or any content appearing therein for commercial purposes." | Has AI-crawler groups; product pages are not disallowed to them. | No: Razer's image server returned 403 to a helper on 2026-12-30, so Razer is not read again. `needs_manual_or_feed_check`: rows kept as evidence, out of the default packs until the owner's lawyer and Razer's business team clear it. |
| PowerA | [Terms of Use](https://www.powera.com/terms-of-use/): no clause on automated access or resale. | No AI-specific group. | yes |
| Corsair, SCUF | [Terms of Use](https://www.corsair.com/us/en/s/terms-of-use): users may not "modify, copy, distribute, download, scrape or transmit in any form or by any means any Content from the Service". SCUF is Corsair; its own terms page returns 404. | — | no |
| Elgato | [Terms of Use](https://www.elgato.com/us/en/s/terms-of-use): same Corsair wording, "download, scrape or transmit ... any Content". | — | no |
| KontrolFreek | [Terms of Service](https://www.kontrolfreek.com/policies/terms-of-service): users may not "Use any robot, spider, scraper, or other automated means to access this Website or services for any purpose without our express written permission". Its `/agents.md` allows read-only browsing, but the terms are stricter. | — | no |
| Secretlab | [Website Terms of Use](https://assets.secretlab.co/docs/2024-03-11/website_terms_of_use/website-terms-of-use_US.pdf): access "only through web browsers"; no "page-scrape", "spider", "robot", "web crawl" or "any device or algorithm or method, automated or otherwise, to access, acquire, copy or monitor any part of this Site". | — | no |
| Atari | [Terms of Service](https://atari.com/policies/terms-of-service): no use of the site "in connection with the development, training, data mining, automated content extraction, fine tuning, grounding (including through retrieval-augmented generation (RAG)), of any large language model ... or any software or tool that incorporates generative artificial intelligence". | — | no |
| Backbone | [Terms of Service](https://playbackbone.com/policies/terms-of-service): users may not "access or search the Services or Content ... through the use of any engine, software, tool, agent, device, or mechanism (including spiders, robots, crawlers, data mining tools, or the like) other than the software and/or search agents provided by Backbone or other generally available third-party web browsers". | — | no |
| GameSir | Not read. | [robots.txt](https://gamesir.com/robots.txt): `Disallow: /` for GPTBot, ClaudeBot, CCBot, Applebot-Extended, meta-externalagent, Bytespider, Amazonbot. | no |
| SteelSeries | [Terms & Conditions](https://steelseries.com/policies/terms), the only terms its [policies page](https://steelseries.com/policies) links, cover sales and warranty; no clause on automated access or resale. | No AI-specific group. | yes |
| 8BitDo | [Terms of service](https://shop.8bitdo.com/policies/terms-of-service) of its only official shop hold the warranty policy only; no clause on automated access or resale. | www.8bitdo.com: `Content-Signal: search=yes,ai-train=no,use=reference`; shop.8bitdo.com: no AI-specific group. | no: hand-checked only. shop.8bitdo.com answered a helper with a 429 on its first request (2026-12-30), so it is not opened again; its rows are `needs_manual_or_feed_check`. |
| Hyperkin | Footer links to [Terms of Use](https://wholesale.hyperkin.com/pages/terms-of-use), a wholesale page with no terms text. | No AI-specific group. | no (terms unreadable) |
| Hori | No US store or terms page found (horiusa.com does not resolve; hori.com links none). | — | no |
| Keychron | [Terms of service](https://www.keychron.com/policies/terms-of-service): restrictions cover copying content, reverse engineering and malware; no clause on automated access or resale. | `anthropic-ai` and PerplexityBot have an empty `Disallow:` (allowed). | yes |
| Glorious | [Terms of service](https://www.gloriousgaming.com/policies/terms-of-service): "You agree not to sell, resell, reproduce, duplicate, copy or use for any commercial purposes any portion of this site" (the site, not products); no clause on automated access. | No AI-specific group. | yes |
| Stone Age Gamer | [Terms & Conditions](https://stoneagegamer.com/terms.html): no clause on automated access or resale. | Claude-Web, ClaudeBot, GPTBot and anthropic-ai are kept only from account, cart and checkout pages. | yes |
| Castlemania Games, My Arcade, Arcade1Up, JSAUX, Pulsar, Looney Labs | Shopify terms (e.g. [Castlemania](https://www.castlemaniagames.com/policies/terms-of-service)): users may not use the site "to spam, phish, pharm, pretext, spider, crawl, or scrape", and "We reserve the right to limit or prohibit orders that, in our sole judgment, appear to be placed by dealers, resellers or distributors." | — | no |
| iam8bit | [Terms of service](https://store.iam8bit.com/policies/terms-of-service): "You agree that you will not resell any Products or Services obtained through a Transaction, unless we have provided our express prior written consent", plus the Shopify "spider, crawl, or scrape" clause. | — | no |
| Limited Run Games | [Terms of service](https://limitedrungames.com/policies/terms-of-service): no "automated searches, requests, or queries to (or to strip, scrape, or mine data from) the Service or our website" (search engines excepted). | — | no |
| Tomtoc | [Terms of service](https://www.tomtoc.com/policies/terms-of-service): "You must not conduct any systematic or automated data collection activities (including without limitation scraping, data mining, data extraction and data harvesting)". | — | no |
| Analogue | [Terms & Conditions](https://www.analogue.co/terms-conditions): "You will not use any robot, spider, scraper or other automated measures to (i) access or use the Services". | — | no |
| Super Impulse | [Terms of Use](https://superimpulse.com/terms-of-use/): users may not "Introduce ... automated scraping tools, or other technologies intended to ... improperly extract Website content". | — | no |
| Exploding Kittens | [Terms of service](https://www.explodingkittens.com/policies/terms-of-service): no "trainers and automation programs that interact with the Services in any way". | — | no |
| ThinkFun (Ravensburger US store) | [Terms of Use](https://www.ravensburger.us/en-US/start/terms-of-use): no access "through the use of indexing agents, spiders, scrapers, bots, web crawlers, or other automated devices", and orders that "appear to be placed by dealers, resellers or distributors" may be refused. | — | no |
| dbrand | [Terms of Use](https://dbrand.com/about/terms-of-use): no "deep-link", "page-scrape", "robot", "spider", "agent" or other automatic device; [Terms of Sale](https://dbrand.com/about/terms-of-sale) may "prohibit sales to dealers or resellers". | — | no |
| Evercade, Playdate, Basic Fun, Retro-Bit, Skull & Co, Gamewright, Mayflash, Artisan, Brook, Lethal Gaming Gear | No readable store terms yet: Evercade's [legal page](https://evercade.co.uk/legal-information) lists copyrights only; Playdate links only its digital Catalog terms; Basic Fun's [legal page](https://www.basicfun.com/legal/) is a privacy policy; Retro-Bit's and Skull & Co's terms pages are empty; the others link none or did not resolve. | None of these robots.txt files bars AI agents. | not until terms are found |
| Micro Center | Not read by us: its site security refuses scripted requests (Cloudflare 403), and residential orders need matching billing and shipping addresses, so it cannot ship to winners. Its terms bar commercial use of the site's "materials" (**open point for the owner's lawyer**). | — | no: rows are `needs_manual_or_feed_check` only |
| eStarland | [Terms of use](https://www.estarland.com/terms-of-use) (read 2026-12-30 05:12Z): no clause on resale or automated access; content is "intended only for means of shopping, trading, and placing an order" and may not be reproduced or reused without permission. | robots.txt disallows only login, checkout, cart and handler paths. Its sitemap.xml returned 403 to a script, so we stopped reading it: no buy link checked, not a source. | No |
| HORI USA | [Terms of use](https://stores.horiusa.com/terms-of-use/) and [Policies](https://stores.horiusa.com/policies/) (read 2026-12-30 05:14Z): no clause on resale or automated access. Orders are cancelled when billing and shipping addresses differ, so it cannot ship to winners. | Disallows /search.php, cart and checkout; product pages allowed. One product page read (Split Pad Compact, SKU NSW-373U, $49.99). | Checked by hand only (`needs_manual_or_feed_check`) |
| ASUS Store (ROG Ally) | Not read: https://shop.asus.com/robots.txt returned 403 to a plain request on 2026-12-30 05:00Z, so we stopped. | — | no (blocked us) |
| MSI Store (Claw) | Not read: https://www.msi.com/robots.txt returned 403 on 2026-12-30 05:00Z, so we stopped. | — | no (blocked us) |
| Lenovo (Legion Go) | [Terms of use](https://www.lenovo.com/us/en/legal/): may not "sell, resell or exploit any portion of the Web Site", and bars access by automated means "(including without limitation robots, spiders or scripts)". | — | no |
| Valve / Steam (Steam Deck) | [Steam Subscriber Agreement](https://store.steampowered.com/subscriber_agreement/) (the hardware-terms link opens it): licenses content for "personal, non-commercial use"; no clause found on reselling hardware or on robots; robots.txt only blocks account and email paths. | — | open point for the owner's lawyer; no product pages read |
| Miniature Market | Checked by the owner's helper, not read by us. When we opened its search page once to test the buy link, it redirected to a maintenance page. | — | owner's helper only; buy link unverified, not retried |
| Antonline | Checked by the owner's helper. When we opened its search page twice to test the buy link, the second request got a Cloudflare challenge ("Just a moment..."). Its retail orders are "not for resale". | — | no: rows are `needs_manual_or_feed_check` only; not opened again |
| Newegg, B&H, Best Buy, Target, Costco, Barnes & Noble, Bookshop.org, Penguin Random House, Dark Horse Direct, Chessex | Bar automated tools or AI agents (owner's list). Rows read from them are discarded. | — | no |
| Sam's Club | May exclude resellers. | — | no |

Recheck on 2026-12-30, before the last product batch: `www.gloriousgaming.com/robots.txt` and `www.keychron.com/robots.txt` both answered 403 with a "Verifying your connection…" challenge page, so Glorious and Keychron are not read again; their existing rows stay as evidence. SteelSeries, PowerA and Stone Age Gamer robots.txt answered 200 with no crawl-delay, and all 209 product pages read from them answered without a 403, 429 or challenge.

Stores tried on 2026-12-30 for a $30-100 batch (one request every 13 s or slower; none read again):

| Store | Result | Evidence |
|---|---|---|
| Turtle Beach / PDP (Victrix), HyperX, My Arcade, Limited Run Games, iam8bit | Not opened again | Already barred in the tables above (resale or automated reading). |
| Thrustmaster | Stopped | https://www.thrustmaster.com/ answered 403 with a "Just a moment..." challenge (its robots.txt had answered 200). |
| Retro-Bit | Stopped | https://www.retro-bit.com/robots.txt and the home page answered with a "One moment, please..." page that reloads itself, a challenge. |
| Skull & Co | No store | https://skullandco.com/ only sends the browser to `/lander`, a parked-domain page. |
| Evercade (Blaze) | No own store | https://evercade.co.uk/ sells nothing itself and links to retailers; its [legal page](https://evercade.co.uk/legal-information) lists copyrights only. |
| Nacon / RIG | Not usable | https://www.nacongaming.com/ is a French store priced in euros. Its [terms of sale](https://www.nacongaming.com/terms-of-sale): "Les CGV ne sont pas applicables aux professionnels" (they do not cover buyers acting for a business). Its [terms of use](https://www.nacongaming.com/terms-of-use) limit MyNacon services to "une utilisation domestique et non-commerciale". |
| Fangamer | Stopped | Its [terms of service](https://www.fangamer.com/policies/terms-of-service) have no clause on resale or automated reading, and robots.txt allows product pages but asks agents to identify themselves and use its UCP interfaces. The first collection page, https://www.fangamer.com/collections/physical-games, answered 429. |

No product qualified, so no rows were added.

Maker stores tried on 2026-12-30 for the Stone Age Gamer and maker-store batch (robots.txt first, then the terms; one request every 12 s or slower; stopped stores are not opened again):

| Store | Result | Evidence |
|---|---|---|
| CRKD | Stopped | https://crkd.gg/robots.txt answered 403 with a Cloudflare verification challenge. |
| Genki | Stopped | https://www.genkithings.com/robots.txt answered 403 with a Cloudflare verification challenge. |
| Mega Cat Studios (own store) | Stopped | https://megacatstudios.com/robots.txt answered 403 with a Cloudflare verification challenge. |
| VGNY Soft | Stopped | https://www.vgnysoft.com/robots.txt answered 403 with a "Checking Your Request" page. |
| Flydigi | Stopped | https://www.flydigi.com/robots.txt redirected to https://shops.flydigi.com/, which answered 403 with a Cloudflare verification challenge. |
| Lizard Skins | Stopped | https://www.lizardskins.com/robots.txt answered 403 with a Cloudflare verification challenge. |
| GuliKit | Stopped | https://www.gulikit.com/ sends a script that unpacks the page; its own comment says requests it judges to be abnormal crawlers get "压缩报文内容无法直接识别" (compressed content that can't be read). Treated as a block; not read around. |
| 8BitMods | Not usable | [Terms](https://8bitmods.com/terms-and-conditions/): you may not use the site "to spam, phish, pharm, pretext, spider, crawl, or scrape", and "We reserve the right to limit or prohibit orders that, in our sole judgment, appear to be placed by dealers, resellers or distributors." |
| Insert Coin | Not usable | https://www.insertcoinclothing.com/robots.txt: `User-agent: ClaudeBot` / `Disallow: /` and `User-agent: anthropic-ai` / `Disallow: /`; it sells clothing. |
| ZOWIE | Not read | Its store is https://buy.benq.com/us-buy-zowie/. The [shopping FAQ](https://zowie.benq.com/en-us/shopping-faqs.html): "Sometimes we cannot process your order if your billing address does not match your credit card's billing address OR if your billing address does not match your shipping address." So it can't ship to winners; no terms of sale were found. Could be checked by hand only, like HORI, if the owner wants it. |
| Retro Fighters (own store) | Read, 24 product pages | robots.txt (https://retrofighters.com/robots.txt): `Crawl-delay: 30`, disallows only `/my-account/`, `/cart/`, `/checkout/`; read 31 s apart. As it happened: the first three requests (robots.txt at 07:58:00Z, the home page at 07:58:14Z, the terms at 07:58:36Z) were 14 s and 22 s apart, before the 30 s delay had been read; every product page after that was 31 s or more apart (24 page loads), and the colour photos came from its image CDN (i0.wp.com) 13 s apart. Its [terms of use](https://retrofighters.com/terms-of-use/) page shows no terms text, so nothing bars resale or automated reading. Prices in USD; [FAQ](https://retrofighters.com/faqs/): "we use USPS with tracking for both Domestic (U.S.) and International orders" from Chatsworth, CA (no rate given, $6.99 modeled). Each colour's stock, SKU, price and photo come from the page's own colour list. |

Handheld and small-console makers (2026-12-30, 09:15-09:17Z; robots.txt first, then the terms; at most one request a store every 12 s):

| Store | Result | Clause or response (URL) |
|---|---|---|
| Panic (Playdate), Analogue | not opened again | already in these notes: Playdate links no store terms; Analogue's terms bar robots and scrapers |
| Special Reserve Games | stopped | specialreservegames.com/robots.txt redirects to devolverdigital.com, which answered 429 |
| ModRetro, Polymega, Premium Edition Games, First Press Games, Bitmap Bureau (shop.bitmapbureau.com) | ruled out | each store's /policies/terms-of-service: "(i) to spam, phish, pharm, pretext, spider, crawl, or scrape" and "We reserve the right to limit or prohibit orders that, in our sole judgment, appear to be placed by dealers, resellers or distributors" (as for 8BitMods) |
| TinyCircuits (Thumby) | stopped | robots.txt and [terms](https://tinycircuits.com/policies/terms-of-service) allowed it (no resale or scraping clause), but its first product listing (/collections/all) answered 429 |
| Nex Playground | ruled out | [nex.inc terms](https://www.nex.inc/content/legal/terms): "solely for your own personal, non-commercial use" and no "automated agents or scripts ... to generate automated searches, requests, or queries to (or to strip, scrape, or mine data from) the Services" |
| Arduboy | not until terms are found | robots.txt groups AI agents with every other agent (no bar), but the Squarespace store has no terms (its store settings give `"termsOfService":null`) |

No product page was opened at any of these stores, so no rows were added.

## Exclusions

Banned by the brief and enforced by the build or its tests: used, refurbished, recertified and
pre-owned stock, download codes and code-in-box games, gift cards, memberships, old annual sports
games (EA FC, Madden, NBA 2K, College Football, MLB, NHL, PGA, WWE 2K), off-brand or unlicensed
items. From the review: spare parts (replacement eyeshades, brackets, stands, battery and pot
covers, straps), cables, AC adapters, cable covers, baby items, clothing and other size variants,
kitchen and personal items, and Funko items that are not from a game. The same game sold by two
stores is one product; the other store is kept as its second source. Rows without a readable
UPC, SKU or model number are out. Out-of-stock and pre-order items are out.

`build_gaming.py` stops on any catalog row that is not New, has no regular or current price, a
current price above regular, is not in stock, has no identifier, a game or console without a
platform, a console or an item over $100 without an in-stock second source, or is in no pack.

**Seasonal.** Christmas ornaments and the Super Mario Winter Collection are marked
`seasonal=yes` in gaming-prices.csv; they will sell out or be cleared after the season, so the
simulation is also run without them (`NO_SEASONAL=1`, results in `gaming-sim/no-seasonal`).

**Dearer than elsewhere (2026-12-30).** An item is left out, or listed from the cheaper shop, when the maker or
another shop we may read sells the same thing for over 10% less at its ordinary price. By this rule
nine Colamco items went (Apex 3 keyboards, both QcK Prism mats, MSI Force GC300, Logitech F310) and two
SteelSeries headsets are now listed from SteelSeries.

## Consoles

Only one console qualifies today: the Nintendo Switch 2 System ($499.99 at Nintendo, GameStop
in stock as the second source). The Switch 2 + Mario Kart World ($549.99) and + Nintendo Switch
Sports ($529.99) bundles are in stock at GameStop but sold out at Nintendo, and no other store we
can read has them, so they have no second source and stay out. The Zelda 40th Anniversary Edition
is sold out at both. Every PS5 and Xbox console is sold out or unavailable at GameStop, and the
makers' stores bar resellers anyway. They are listed, not used.

## Art

No product photos, store images or box art are in the repo. 3D models for every product are
being built separately; [gaming-models.csv](gaming-models.csv) gives the modelers one row per
catalog product: key, name, type, platform, model family, dimensions in mm with the page they came
from (blank when the page does not state them), main colors and a short description, all from
product-page text.

## Weekly routine (manual; no automation built)

1. **Price and stock check (every row in the catalog).** Open each URL, record regular price,
   current price, stock and UTC time. Consoles and items over $100: also the second source.
2. **Remove.** Out of stock at every source, regular price gone up more than 5%, or a page that no
   longer reads: set `in_catalog=no` with the reason. A console out everywhere comes off the
   pack; the others share its odds (fixed total), and with none left the pack pauses.
3. **Add.** New releases and new merch from the same stores, same checks, second source where
   needed. Aim for 10 to 20 a week, mostly $8 to $30 for the $10 pack.
4. **Rebuild and check.** `python3 tools/catalog/build_gaming.py`, then
   `pnpm exec tsx tools/catalog/gaming-sim.ts --pulls 1000000 --runs 2000 --players 20000`; a
   pack under 4% margin sold back or shipped does not go out.
5. **Ship it** through the normal catalog sync. Odds versions change; wins already made are
   untouched.

## Counts (2026-12-30)

519 product pages read; 305 pass every check and are in the catalog; 214 are listed with the reason
they are out ([gaming-prices.csv](gaming-prices.csv), `in_catalog=no`).

| In the catalog | Count |
|---|---|
| Collectibles (Funko, amiibo) | 142 |
| Games (Switch 2 47, Xbox Series X\|S 14, PS5 12, Switch 9) | 82 |
| Accessories | 40 |
| Official merch | 21 |
| Controllers | 17 |
| Consoles (Switch 2 family) | 3 |

By store: Nintendo Store 126, Funko 116, GameStop 45, Logitech G 17, Xbox.com 1. Pools: $10 293
products, $25 289, $75 131 (most products sit in more than one pack).

| Left out (a row can have several reasons) | Rows |
|---|---|
| Not in stock (sold out, pre-order or unclear) | 156 |
| Over $100 or a console, no second source in stock | 65 |
| No UPC, SKU or model on the page | 36 |
| Price not readable | 13 |
| Only found as a second source | 12 |
| Duplicate page | 8 |
| Banned type | 2 |

PlayStation Direct: none of its 87 pages showed an item in stock to a signed-out visitor, so no
PlayStation Direct product is in the catalog; PS5 games come from GameStop.

## Final recheck

Every catalog page and second source (309 pages) was read again right before the final simulation.
No price or stock changed; [gaming-recheck.csv](gaming-recheck.csv) lists moves and is empty.

### Shipping to an address other than the billing address

Read 2026-12-30 04:58Z. No store below states a rule either way, so this is unconfirmed until a real order is placed. Micro Center is the only store known to refuse it.

| Store | Page read | Finding |
|---|---|---|
| Razer | https://www.razer.com/legal/products-and-services-general-terms-of-sale | No clause on a different shipping address. |
| PowerA | https://www.powera.com/terms-of-use/ | No clause on a different shipping address. |
| Stone Age Gamer | https://stoneagegamer.com/stone-age-gamer-retroworks-inc-terms-conditions.html | Asks for "your billing address, and your shipping information" separately; no rule that they must match. |
| Glorious | https://glorious.ladesk.com/601931-Orders-and-Shipping | No clause on a different shipping address. |
| 8BitDo | https://shop.8bitdo.com/pages/shipping-policy | No clause on a different shipping address. |
| Keychron | https://www.keychron.com/policies/shipping-policy | Lists countries and islands it can't ship to; no clause on a different shipping address. |
| Micro Center | (not read by us, owner's helper) | Residential orders need matching billing and shipping addresses: cannot ship to winners. |
| HORI USA | https://stores.horiusa.com/policies/ (read 2026-12-30 05:14Z) | "if your billing address and shipping address do not match, your order will be automatically cancelled": cannot ship to winners. |

## Margins with tax and delivery, two ways

`tools/catalog/gaming-packs.ts` prices each pack's margin per level with tax (`--tax`, default 7.5%) and the deposit fee, for:

- **Bought and shipped singly:** the store's own price plus each row's store shipping to the winner (`shipping_usd`).
- **From the owner's own stock:** bought ahead (`--bulk-discount`, default 0) and posted by the owner (`--postage`, default $5.00 a parcel: an assumption, not a quote).

The winner's shipping fee is also an input (`--ship-fee`, default $9.99, as in `gaming-sim.ts`, topped up with a $10 deposit). Each table gives the margin with every prize sold back, every prize shipped (both ways) and the worse of the two per prize (both ways).

Cost of one shipped prize, before the deposit fee on the pack (Miniature Market's $5.99 under $59 as the single-order shipping):

| Prize | Singly, winner pays $9.99 | Own stock, winner pays $9.99 | Singly, free to the winner | Own stock, free to the winner |
|---|---|---|---|---|
| $4.99 | $2.24 | $1.25 | $11.35 | $10.36 |
| $6.99 | $4.39 | $3.40 | $13.50 | $12.51 |
| $9.99 | $7.61 | $6.62 | $16.73 | $15.74 |
| $14.99 | $12.99 | $12.00 | $22.10 | $21.11 |
| $24.99 | $23.74 | $22.75 | $32.85 | $31.86 |
| $49.99 | $50.61 | $49.62 | $59.73 | $58.74 |

What this means:

- While winners pay $9.99 to ship, a shipped $4–7 prize costs less than its sell-back value both ways.
- If shipping is free to winners, a $5 prize costs about twice its value to deliver either way.
- Buying singly also fails on things the margin can't show:
  - HORI cancels orders whose billing and shipping addresses differ.
  - eStarland holds such orders for a check.
  - Per-order minimums make one-item orders dearer.
- So own stock is the workable way for cheap prizes. The owner chose buy_on_win for launch anyway (Launch decisions, below).

**Launch decisions (2026-12-30, owner):**
- Two packs: $15 (`g15`, values $6–$60, 88% payout, centered, Steady and Classic only: Wild put one item at 29% of pulls) and $25 (`g25`, 86.7%, centered, all three levels). The $10 and $75 packs are gone.
- Two console groups, each with its own published odds per level:

| Pack | New consoles (Steady / Classic / Wild) | Retro consoles |
|---|---|---|
| $15 | 1 in 1,000 / 500 / — | 1 in 400 / 200 / — |
| $25 | 1 in 1,000 / 500 / 250 | 1 in 200 / 100 / 50 |

- Consoles come from `docs/designs/gaming-consoles.json` (key, name, store, sku, platform, price, group). Every one is `confirmed: false` until hand-checked before launch, and opening needs every one confirmed (`gamingSellable`). They are the only items that may come from a store we check by hand.
- Stock model is buy_on_win: nothing is held, and each prize is bought after it is won. So only what is easy to buy counts: in stock (never "limited availability"), and `gaming-packs.ts --write` refuses any everyday row checked more than 7 days before `--now`.
- Sale items stay out; the tabletop cap stays 40%.
- Rebuild: `pnpm exec tsx tools/catalog/gaming-packs.ts --write` (rule check first: `python3 tools/catalog/build_gaming.py`), then `pnpm exec tsx tools/catalog/gaming-sim.ts`.

## Settled left-outs (2026-12-30, SteelSeries, PowerA, Stone Age Gamer)

Pages re-read at one request per 12 s or slower; no 403, 429 or challenge. Evidence is in the
`maker_evidence_url` and `price_evidence` columns of gaming-prices.csv, and `on_sale=yes` marks a
real markdown.

- **Maker found:** the Evercade cartridges are Blaze Entertainment (evercade.co.uk, its own site),
  Creepy Brawlers is Mega Cat Studios and Escape 2042 is VGNY Soft (box photos). All of them show
  characters on the box, so they are `character=yes` and out of the default packs. MSDEXP's Mega Sg
  case, Charging Matz, the PS2 Expansion Bay Cover and the Battle Dock name no maker on the page or
  in the photos, so they stay out.
- **PowerA's own listing replaces the duplicate:** the Slim Case for Switch 2 is in from PowerA;
  the Nintendo Store row is the duplicate. The Protection Case for PlayStation Portal shows "In
  Stock on 02/05/2027" at PowerA, so it stays out; the PlayStation Direct row is still the duplicate.
- **Sale items (out until the owner agrees to them), valued at the selling price:**

| Store | Item | Regular / MSRP | Selling price |
|---|---|---|---|
| SteelSeries | QcK Prism Cloth XL | $69.99 | $48.99 |
| SteelSeries | Apex 3 US | $54.99 | $44.99 |
| SteelSeries | Apex 5 US | $99.99 | $79.99 |
| SteelSeries | Rival 3 Wireless | $49.99 | $34.99 |
| SteelSeries | Arena Wireless Mic | $99.99 | $49.99 |
| SteelSeries | Arctis Nova 1, Black | $59.99 | $49.99 |
| SteelSeries | Stratus+ | $59.99 | $41.99 |
| SteelSeries | Aerox 3 Wireless Gen 2, Ghost | $109.99 | $79.99 |
| SteelSeries | Aerox 3 Wireless Gen 2, Shadow | $109.99 | $79.99 |
| SteelSeries | Apex 100 US | $29.99 | $24.99 |
| Stone Age Gamer | MultiVolt 4-Port Joy-Con Charging Dock | $19.99 | $12.99 |
| Stone Age Gamer | HyperPodium 4-Port GameCube Controller Base | $29.99 | $24.99 |
| Stone Age Gamer | Retro85 Nintendo Switch Game Cases | $19.99 | $14.99 |
| Stone Age Gamer | Ultimate Wired Controller for Xbox One | $44.99 | $39.99 |

- **Stands the title rule rejects:** the Retro Frog Switch stand is a whole display stand whose
  name doesn't say "display", "charging" or "vertical", so it is out until the owner decides. The
  owner allowed the Retro Frog Analogue Pocket stand and the Humble Bazooka Virtual Boy cartridge
  and box stand by name.
