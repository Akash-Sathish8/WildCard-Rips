# Product image permissions

Status: drafting (2026-11-08). Nothing has been sent yet.

## How the Icecat route actually works

Icecat distributes brand content, but it does not license the images itself:

- "The images themselves and other manufacturer or 3rd Party Copyrighted Materials ... are NOT
  included in the Icecat Information and thus not covered by this License."
- "Client is without exception responsible ... for securing the necessary permissions from
  respective manufacturers." Manufacturers "may at their own discretion deny or withdraw a
  permission to use their copyrighted product data."
- For "Full Icecat brands" (no generic license deal), the merchant sends the request to the
  brand contact and tells its Icecat account manager, naming "the name and the email address of
  the responsible person for each brand". The brand approves users in Icecat with one click.
- The license also says the client "shall not ... edit, alter or otherwise change" Icecat
  Information. We cut bottles out of their backgrounds, so each brand request asks for that
  explicitly.
- Icecat bans using its content to train or query AI models (RAG included). Keep Icecat data
  out of any AI feature.

Sources: https://iceclog.com/content-license-icecat/ (v1.34, 2026-02-11),
https://iceclog.com/permission-required-from-full-icecat-brands-to-see-a-products-rich-media-assets-on-icecat-biz/,
https://iceclog.com/faq-for-merchants/, https://iceclog.com/icecat-subscription-plans/

So the real work is getting each brand's permission; Icecat is then just the delivery pipe
(it had 7 of 10 sampled SKUs). Brands missing from Icecat would need to send files directly.

## Tracker

"In Icecat" is from a 10-SKU barcode spot check. "Owner" is the company that controls the
fragrance license; entries marked verify are from memory.

| Brand | Owner | In Icecat | SKUs we need | Contact | Status |
| --- | --- | --- | --- | --- | --- |
| Dior | Parfums Christian Dior (LVMH) | Yes | Sauvage EDT 10 ml, EDT 60 ml, EDP 100 ml; Homme Intense EDP 100 ml; Homme EDT 100 ml (2006, discontinued) | | Not sent |
| Chanel | Chanel | Yes | Bleu de Chanel EDP 50 ml, 100 ml | | Not sent |
| Versace | Euroitalia (licensee) | Yes | Pour Homme EDT 5 ml; Eros EDT 100 ml; Eros EDP 100 ml | | Not sent |
| Maison Francis Kurkdjian | LVMH | Yes | Baccarat Rouge 540 EDP 70 ml, Extrait 70 ml | | Not sent |
| Creed | Kering Beauté | Yes | Aventus EDP 100, 500 ml; 120 ml (2014) and 250 ml (2010), both discontinued | | Not sent |
| Tom Ford | Estée Lauder Companies | Yes | Ombré Leather EDP 50, 100 ml; Tobacco Vanille, Noir Extreme, Oud Wood EDP 100 ml | | Not sent |
| Lattafa | Lattafa Perfumes | Yes | Khamrah EDP 100 ml | | Not sent |
| Parfums de Marly | verify | No | Layton EDP 125 ml; Pegasus EDP 125 ml | | Not sent |
| Xerjoff | Xerjoff | No | Erba Pura, Naxos EDP 100 ml | | Not sent |
| Roja | verify | No | Haute Luxe, Elysium Pour Homme, Diaghilev Parfum 100 ml | | Not sent |
| Giorgio Armani | L'Oréal Luxe (licensee) | Not checked | Acqua di Giò EDT 15 ml | | Not sent |
| Yves Saint Laurent | L'Oréal Luxe | Not checked | Y EDP 60 ml | | Not sent |
| Prada | L'Oréal Luxe (licensee) | Not checked | Luna Rossa Carbon EDT 100 ml | | Not sent |
| Valentino | L'Oréal Luxe (licensee) | Not checked | Uomo Born in Roma Intense EDP 100 ml | | Not sent |
| Jean Paul Gaultier | Puig | Not checked | Le Male EDT 75 ml; Le Male Elixir Parfum 125 ml | | Not sent |
| Nautica | verify (licensee) | Not checked | Voyage EDT 100 ml | | Not sent |
| Armaf | Sterling Parfums (verify) | Not checked | Club de Nuit Intense Man EDT 105 ml | | Not sent |
| Amouage | Amouage | Not checked | Interlude Man EDP 100 ml | | Not sent |
| Initio | verify | Not checked | Oud for Greatness EDP 90 ml | | Not sent |
| Clive Christian | Clive Christian | Not checked | No. 1 Masculine Parfum 50 ml | | Not sent |

L'Oréal Luxe covers four brands, so one well-placed request there could cover Armani, YSL,
Prada and Valentino. Discontinued batches won't be in any brand's library; those stay as our
own photos.

## Icecat quote request

Submit through the contact form at https://www.icecat.biz/en/menu/contacts/index.html (or log in
at https://www.icecat.biz/authorization/ and use "request Full Icecat access").

> Subject: Full Icecat quote: fragrance, US marketplace (mobile app + API)
>
> Hello,
>
> We're [COMPANY], a US marketplace for genuine, authenticated fragrances. We'd like a quote for
> Full Icecat covering the Health & Beauty / fragrance vertical, delivered by API to our iOS app
> and backend. Expected volume: about 40 SKUs at launch, growing to a few thousand.
>
> Two questions before we choose a plan:
> 1. Which of these brands distribute through Full Icecat, and do they grant permissions to
>    marketplaces that are not their authorized retailers? Dior, Chanel, Versace, Maison Francis
>    Kurkdjian, Creed, Tom Ford, Lattafa, Parfums de Marly, Xerjoff, Roja, Giorgio Armani, Yves
>    Saint Laurent, Prada, Valentino, Jean Paul Gaultier, Amouage, Initio, Clive Christian.
> 2. Can our account manager help route permission requests to the right brand contacts?
>
> Thanks,
> [NAME], [TITLE], [COMPANY], [EMAIL], [WEBSITE]

## Brand request template

Honest about who we are: an independent reseller of genuine goods, not an authorized retailer.
Misstating that would void any permission we get.

> Subject: Permission to display [BRAND] product images: [COMPANY]
>
> Hello [NAME],
>
> I'm [NAME], [TITLE] at [COMPANY], a US marketplace for genuine fragrances. We buy sealed bottles
> from wholesale and secondary-market sources, authenticate each one (batch code, packaging,
> condition), and hold them in an insured vault. Customers reveal a bottle in our iOS app and can
> keep it, sell it back to us, or have it shipped.
>
> We are not an authorized [BRAND] retailer, so we'd like your permission before using any of
> your imagery. We're asking to display your official product images for these items:
>
> [SKU LIST]
>
> What we'd do with them:
> - Show them only alongside listings of genuine [BRAND] bottles we physically hold.
> - Remove the background and resize so the bottle sits on our display. No other changes, no
>   additions to the bottle or label, nothing that implies sponsorship or endorsement.
> - Credit the images however you specify, and remove them promptly if you ever ask.
>
> If you share assets through Icecat, we'd request access there [ICECAT USER ID]; otherwise
> files or a press-portal login would work. If the answer is no, we'll photograph the bottles
> ourselves, and we'd welcome any guidance you have on how you'd like the brand presented.
>
> Thank you,
> [NAME], [TITLE], [COMPANY], [EMAIL], [WEBSITE]

## Before anything is sent

- Company name, sender name and title, a website (even a one-pager), and a sending address on
  that domain. Brand teams rarely answer a personal Gmail.
- A named contact per brand (trade marketing, licensing, or the press office), not a generic
  info@ address. Icecat needs these names too.
- A short counsel review of the template, since it states how we source and resell.
