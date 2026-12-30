"""How a product page's own price and stock are read, shared by the importers (add_rows.py).

Mirrors pageSellingPrice / ownStock in tools/catalog/gaming-packs.ts; test: page_rules_test.py.
"""
import re

PRICE = re.compile(r'\$\s?([\d,]+\.\d{2})')
YOU_SAVE = re.compile(r'\(You save', re.I)
# How far past the product's own title its price line may sit; beyond that "(You save" belongs to another product.
NEAR_TITLE = 400


def you_save(main: str) -> bool:
    """BigCommerce marks a markdown "$5.99 $4.49 (You save $1.50)" right by the title: the product is on sale."""
    m = YOU_SAVE.search(main or '')
    return bool(m and m.start() <= NEAR_TITLE)


def selling_price(main: str):
    """(regular, selling) from the text after the title: with "(You save", the selling price is the LAST price before it
    and the regular price the first; otherwise (None, None), and the caller uses the page's offer price."""
    if not you_save(main):
        return None, None
    before = [float(x.replace(',', '')) for x in PRICE.findall(main[:YOU_SAVE.search(main).start()])]
    return (before[0], before[-1]) if before else (None, None)


def own_stock(host: str, j: dict) -> str:
    """The product's own stock, never the related-products strip:
    - BigCommerce (Stone Age Gamer): only the page's "instock" flag; "purchasable": false also means no; no flag means no.
      Its pre-orders carry "instock": true too: "Expected release date is <date>" or "PRE-ORDER DELAYED SHIPPING" means not in stock.
    - PowerA: "item(s) are backordered. Expected in stock <date>" means not in stock, whatever the JSON-LD says.
    Returns 'InStock', 'OutOfStock', 'BackOrder' or '' (use the page's other signals)."""
    flags = j.get('ownFlags') or {}
    if host == 'stoneagegamer.com':
        if j.get('preorder'):
            return 'PreOrder'
        return 'InStock' if flags.get('instock') == 'true' and flags.get('purchasable') != 'false' else 'OutOfStock'
    if host == 'www.powera.com' and re.search(r'backordered', j.get('backorder') or '', re.I):
        return 'BackOrder'
    return ''
