# Wildcard: can each new category be drop shipped? (researched 2026-12-11)

## Bottom line and order to open
1. **Tech: GO WITH CHANGES.** Buy each order as it comes from Amazon Business or Apple.com and ship it to the player.
2. **LEGO: GO WITH CHANGES.** Amazon Business, current sets only.
3. **Makeup: GO WITH CHANGES.** Use FragranceNet, which we already use, and rebuild the brand pool around what it stocks.
4. **Gold: GO WITH CHANGES.** JM Bullion explicitly ships anywhere when paid by wire or ACH, but the prize value has to follow the live gold price.
5. **Golf: GO WITH CHANGES.** Cap the top prize around $2.5k. The $14k top item is a NO.
6. **Wallets: GO WITH CHANGES.** Only brands that department stores carry. No Louis Vuitton (LV) or Chanel.
7. **Bags: NO as designed.** No authorized new-goods channel exists for LV, Chanel or Hermès.

**Rules that apply to every category:**
- **Retailer terms.** Most consumer retailers restrict purchases to personal use:
  - Best Buy: "personal, noncommercial use only", bans "buying agents", and any AI or digital agent must act for one logged-in customer ([Best Buy T&C](https://www.bestbuy.com/site/help-topics/terms-and-conditions/pcmcat204400050067.c?id=pcmcat204400050067)).
  - Ulta: personal use, with resale only by written approval ([Ulta T&C](https://ulta.com/company/terms-and-conditions)).
  - LEGO.com: "personal use, not for resale" ([LEGO T&C](https://lego.com/page/terms-and-conditions)).
  - Macy's: does not sell "for the purpose of resale or reshipping" ([Macy's](https://www.macys.com/customer-service/articles/what-is-macys-policy-on-resellers)).

  Buying one unit when a player asks for it rarely gets enforced. Still, it is a contract breach and the retailer can cancel the order. **Amazon Business** is the cleanest general channel. It accepts resale certificates through its tax-exemption program, so we avoid paying sales tax twice, though it needs a certificate for each state we ship to ([ATEP](https://business.amazon.com/en/learn/optimize-your-tax-exempt-buying-experience)). It also ships to multiple addresses ([release notes](https://business.amazon.com/en/release-notes/ship-to-multiple-addresses-update)).
- **Rye (purchasing API).** Buys from any product URL and ships to an address we give it. It places the order on the store's site "on behalf of the end user", one product per checkout, and does not track orders after purchase. It does **not** support Sephora (anti-bot protection) ([Rye dev notes](https://docs.commerce.jolly.dev/api-v2/developer-notes)). Pricing was not published. Using it on Best Buy conflicts with Best Buy's digital-agent rules above.
- **Sales tax.** We already charge players sales tax. When we buy at retail without a resale certificate, we pay sales tax a second time, roughly another 6–10% of cost.
- **Fraud (the biggest operational risk).** A stolen card is used for a deposit, wins a $3k item, and has it shipped before the chargeback lands. Before shipping anything over about $500:
  - Wait until deposits have settled.
  - Check the player's identity (KYC) and that the name matches the shipping name.
  - Require signature on delivery.
  - Refuse UPS stores and mail forwarders.
- **Trademarks.** Reselling genuine goods is generally lawful. Brands win when goods are not genuine or when the seller implies an affiliation. Chanel won against the reseller WGACA on exactly that basis ([Katten](https://katten.com/insights/articles/chanels-legal-victory-sends-a-clear-message-authenticity-isnt-just-a-luxury-its-the-law)). Every pack page needs a "not affiliated with or endorsed by [brand]" notice, and logos should not appear as pack art. I found no case law specific to mystery boxes (unconfirmed either way).

---

## Tech: GO WITH CHANGES
- **Options.**
  - Apple products: buy from Apple.com and ship to the player. Unlocked iPhones avoid carrier problems.
  - Everything else (Echo, controllers, Switch, AirPods): Amazon Business, choosing "ships from and sold by Amazon". Amazon ended commingled seller inventory on 2026-03-31, which lowers counterfeit risk but does not remove it ([GeekWire](https://www.geekwire.com/2025/after-years-of-backlash-amazon-finally-ends-a-practice-that-many-sellers-have-long-loathed/)).
  - Distributors (Ingram, TD SYNNEX, D&H) require authorized-reseller status. Apple runs that through a partner application ([Ingram Apple](https://na.ingrammicro.com/en-us/vendors/apple)). It is not realistic now.
- **Cost versus the retail price we show.** About 100% of retail plus tax. Margin comes from the pack math, not from buying below retail.
- **Lead time.** 1–5 days.
- **Authenticity.** High when buying first-party.
- **Blockers.**
  - Best Buy's terms as quoted above, so avoid Best Buy.
  - US Apple consumer terms showed no explicit resale ban. Apple's Singapore and Hong Kong stores do ban it ([Apple SG](https://www.apple.com/sg-edu/shop/go/salespolicies/edu)). Unconfirmed for the US.
- **Risks.** Tech prices only fall, so re-price the pool monthly. New models make old SKUs obsolete; carry the current generation only. Use signature delivery above $500.
- **Change.** A $3.7k MacBook top item is fine with signature delivery and the fraud holds above.

## LEGO: GO WITH CHANGES
- **Option.** Amazon Business, sold by Amazon. A LEGO wholesale account is impractical: you contact LEGO's regional retailer team and it effectively favors physical stores ([LEGO](https://www.lego.com/en-ca/service/help-topics/article/selling-lego-products-in-your-shop)). LEGO.com itself is personal use only and cancels orders that break its limits.
- **Cost.** Retail or below; Amazon often discounts.
- **Lead time.** 1–5 days.
- **Authenticity.** Sealed and first-party.
- **Change.** Use **current retail sets only**. The ~$1,000 top item works if it is a current set (UCS-class). Retired sets only come through the secondary market (BrickLink/eBay), where sealed condition and authenticity can't be guaranteed.
- **Risk.** Sets retire and go out of stock; check stock each week.

## Makeup: GO WITH CHANGES
- **Option.** **FragranceNet**, which already drop ships for us. It sells makeup from Lancôme, Estée Lauder, Dior and others at up to about 27% off retail ([FragranceNet makeup](https://www.fragrancenet.com/makeup?page=3)). It also runs a reseller drop-ship program ([Inventory Source](https://www.inventorysource.com/fragrancenet/)). This is the same contract and flow we already use.
- **Gaps.**
  - Sephora-exclusive brands (e.g. Rare Beauty, Charlotte Tilbury) have no drop-ship path.
  - Rye cannot buy from Sephora.
  - Ulta forbids resale.
  - Sephora's US resale clause could not be fetched (unconfirmed). One report says Sephora's terms ban resale ([ABC7](https://abc7news.com/archive/9385429/)).
- **Authenticity.** FragranceNet sells discounted grey-market stock, not brand-authorized product. Acceptable for fragrance today, but disclose it. Makeup expiry dates and batch age are a real risk.
- **Change.** Build the pool from FragranceNet's in-stock SKUs. Count on top items landing nearer $100–$250 than $390, unless skincare (prestige creams) is allowed into the pool.

## Gold: GO WITH CHANGES (mechanically easy, financially risky)
- **Option.**
  - **JM Bullion:** if paid by check, wire, ACH or crypto, "you may have your order shipped wherever you please", except UPS stores and mail forwarders. Card orders depend on order history; PayPal orders ship only to a verified address ([JM Bullion help](https://help.jmbullion.com/article/75-do-i-have-to-ship-my-order-to-my-billing-address)).
  - **APMEX:** offers signature on delivery as an option, and packages are not insured at drop-off points like the UPS Store ([APMEX](https://www.apmex.com/faq/shipping-gold-silver-physical-products-free-shipping-available)).
  - **SD Bullion:** wire only above $20k ([SDB](https://sdbullion.com/payment-pricing)).
  - A-Mark/Gold.com and Dillon Gage dealer drop-ship programs: **unconfirmed**; no public program page found.
- **Cost.** Gold price plus the dealer premium (unconfirmed estimate: about 3–6% for 1 oz coins). Lead time 3–10 business days because of wire settlement.
- **Authenticity.** Excellent with sovereign mint coins (Eagles, Maple Leafs).
- **Blockers.**
  - **Price volatility.** Gold hit an all-time high of $5,589/oz in January 2026 and Kitco showed about $3,600–3,700 in early December 2026 ([Kitco](https://www.kitco.com/charts/gold)), a drop of roughly 35%.
    - A fixed-price "$4,000 coin" is a speculative position that we lose on whenever gold rises.
    - The prize must be "1 oz gold coin" valued at **live gold price at the moment of the rip**, with sell-back at live price minus a spread.
    - When a player asks to ship, buy within minutes, or the value can change before we buy.
  - **AML rules.** Under 31 CFR 1027.100, a "dealer" in precious metals must run an anti-money-laundering program once it buys more than $50k **and** sells more than $50k of precious metals a year. A retailer that buys only from dealers is excluded ([LII](https://www.law.cornell.edu/cfr/text/31/1027.100)). Wildcard likely fits that exemption, since it buys only from dealers, but a product that pays out cash pegged to gold attracts regulator attention. **Get counsel.**
  - **State sales tax on bullion** varies by state.
- **Risks.** Package theft (use signature delivery and dealer insurance). Fraudsters favor gold because it is liquid, so apply the strictest fraud hold here.

## Golf: GO WITH CHANGES (cap around $2.5k; $14k is a NO)
- **Option.**
  - Amazon Business: rangefinders (Bushnell, Garmin), bags, balls, standard putters.
  - **Global Golf**, an authorized dealer: when an item is out of stock, the manufacturer ships it straight to the customer, taking 2–4 weeks ([Global Golf drop ship](https://www.globalgolf.com/about/faqs/order/dropship/)).
  - Brand dealer accounts (TaylorMade, Callaway) require store-style commitments. One self-published guide claims $30k–150k opening orders (unconfirmed).
- **Authenticity.** Callaway's position is that only authorized retailers guarantee genuine product ([Callaway FAQ](https://www.callawaygolf.ca/help/faqs)). Counterfeit clubs are common on marketplaces, so buy authorized only.
- **Blockers.**
  - Clubs come in variants: left or right hand, shaft flex, loft. A "won" driver needs the player to choose specs, and custom builds take weeks.
  - The ~$14k items are custom or luxury sets (e.g. Honma, PXG). They have no drop-ship path and carry a high fraud risk.
- **Change.** Use non-variant items (rangefinders, bags, putters, launch monitors) with a ~$2.5k top item, and let the player choose specs when shipping.

## Wallets: GO WITH CHANGES (swap brands)
- **Option.**
  - Brands sold through department stores: Gucci, Saint Laurent, Prada, Bottega Veneta, Burberry.
  - Buy from authorized department stores or brand.com and use gift shipping to the player.
  - Rye may be able to automate this. Per-site support is unconfirmed.
- **Cost.** Full retail plus tax, no discount.
- **Blockers.**
  - These stores' terms are personal use; Macy's is explicit (quoted above). Saks, Neiman Marcus and Nordstrom terms were not confirmed.
  - **LV wallets are a NO.** LV sells only through its own stores, its website and its sister site 24S ([LV FAQ](https://us.louisvuitton.com/eng-us/faq/orders/where-can-i-purchase-louis-vuitton-items)). It caps purchases at 2 of the same product per 4 weeks and tracks resale ([LV limits](https://uk.louisvuitton.com/eng-gb/faq/orders/what-is-the-sales-limitation-policy)).
  - Chanel says there are no authorized online sellers of its leather goods ([Chanel](https://www.chanel.com/lv/anti-counterfeit/)).
- **Change.** Cap the top item around $1,500–2,700 using brands that department stores carry.

## Bags: NO (as designed)
- **Why.**
  - LV, Chanel and Hermès have no wholesale and no authorized third-party online sellers (sources above).
  - B2B "luxury dropshippers" (e.g. BrandsGateway) are grey-market at best. Analysts call overseas luxury-bag drop shipping counterfeit-prone ([Closo](https://closo.co/blogs/blog/the-honest-truth-about-sourcing-wholesale-designer-handbags-for-cheap-in-2026)).
  - Pre-owned resellers (Fashionphile, Rebag) authenticate, but sell pre-owned. Fashionphile's "New" grade can still show storage wear ([Fashionphile grades](https://blog.fashionphile.com/?p=21354)). That fails our "new, sealed" promise.
- **What to do instead.** Pick one:
  - (a) Drop LV, Chanel and Hermès. Use department-store brands such as Gucci, Prada, Saint Laurent and Loewe, capped around $3–4k, bought on demand at full retail with gift shipping. Accept the personal-use terms risk and the fraud exposure.
  - (b) Keep the bags category **sell-back only** and say so plainly on the pack ("cash value only, not shippable").
  - (c) Pre-owned packs labeled "authenticated pre-owned" from Fashionphile or Rebag.

  Do not show "Louis Vuitton $9,300" as a shippable new prize.

## Substitutes
- **Sneakers through StockX:** authenticated and new. But orders ship to the account's address on file, and changing the address needs ID ([StockX](https://stockx.com/help/articles/can-i-change-my-shipping-address-after-my-purchase-is-confirmed)). Shipping to a player is unconfirmed. **Not clearly better.**
- **No substitute was clearly better** than fixing the categories above.

**Unconfirmed items to check by email or phone:**
- FragranceNet's makeup drop-ship terms.
- Whether JM Bullion will accept a business buyer making repeated third-party shipments.
- Apple's US resale terms.
- Saks, Nordstrom and Neiman Marcus terms.
- Rye's pricing.
