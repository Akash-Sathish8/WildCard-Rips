"""Add rows read from stores that passed both terms checks (docs/designs/gaming-research.md) to gaming-prices.csv
and gaming-recheck.csv. Reads <RESEARCH_DIR>/<file>.jsonl written by gen2.mjs; existing keys are replaced, nothing else moves.

    RESEARCH_DIR=research-out python3 tools/catalog/gaming-research/add_rows.py razer.jsonl powera.jsonl ...
"""
import csv, json, math, os, re, sys
REPO = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../docs/designs/')
R = os.environ.get('RESEARCH_DIR', 'research-out').rstrip('/') + '/'

# host -> (retailer_id, retailer, brand, shipping rule (value -> usd), shipping source)
STORES = {
    'www.razer.com': ('razer', 'Razer', 'Razer', lambda v: 8.95, 'modeled: Razer terms of sale say prices exclude shipping unless the order qualifies for free shipping; no threshold shown, so $8.95 on every order (same as the existing Razer rows)'),
    'www.powera.com': ('powera', 'PowerA', 'PowerA', lambda v: 0 if v >= 49 else 6.99, 'store banner: "Free ground shipping on orders $49+"; under that $6.99 modeled'),
    'stoneagegamer.com': ('stoneagegamer', 'Stone Age Gamer', None, lambda v: 6.99, 'modeled: $6.99 per order (shipping page shows no rates)'),
    'www.gloriousgaming.com': ('glorious', 'Glorious', 'Glorious', lambda v: 0 if v >= 49 else 6.99, 'modeled: help page says free shipping depends on the address; $6.99 under $49 modeled'),
    'shop.8bitdo.com': ('8bitdo', '8BitDo', '8BitDo', lambda v: 0 if v >= 49 else 6.99, 'modeled: shipping page shows no rates; $6.99 under $49 modeled'),
    'www.keychron.com': ('keychron', 'Keychron', 'Keychron', lambda v: 0 if v >= 69 else 7.99, 'store banner: "free shipping $69+"; under that $7.99 modeled'),
}
CHARACTER = re.compile(r'amiibo|plush|\bpins?\b|badge|figure|figurine|statue|pok[eé]mon|pikachu|mario|zelda|kirby|sonic|yoshi|luigi|koopa|bowser|peach|metroid|mega ?man|castlevania|pac-?man|donkey kong|hello kitty|sanrio|star wars|marvel|disney|naruto|one piece|dragon ball|gundam|street fighter|evangelion|halo|minecraft|fortnite|call of duty|overwatch|wuthering|genshin|espeon|umbreon|spongebob|tmnt|turtles|batman|spider-?man|animal crossing|splatoon|master sword|mushroom|hyrule|triforce|heroes|color splash|pikmin|inkling|sneki|wuthering', re.I)
BANNED = re.compile(r'refurb|recertif|pre-owned|used\b|open box|gift card|digital code|download|e-?code|replacement|spare|\bparts?\b|cables?\b|\bcords?\b|adapter|dongle|receiver|car charger|batter(y|ies)|screws?\b|skates|mouse feet|\bswitch(es)? (pack|set)|\bswitches\b|lube|o-?rings?|keycap puller|ejector tool|manual|insert|label|vinyl soundtrack|\blp\b|t-?shirt|hoodie|\bhat\b|socks|poster|sticker|magnet|keychain|mug|reservation|deposit|\bfee\b|facial interface|\bpcb\b|reusable bag|stabili[sz]ers?|knobs?\b|brackets?\b|top frame|sliders|barebones?|flexkit|mystery|hydrator|tomahawk|laptop|17-3 sleeve', re.I)
PLAT = [('switch 2', 'Nintendo Switch 2'), ('nintendo switch', 'Nintendo Switch'), ('xbox series', 'Xbox Series X|S'), ('xbox one', 'Xbox One'), ('playstation 5|ps5', 'PlayStation 5'), ('playstation 4|ps4', 'PlayStation 4'), ('steam deck', 'Steam Deck')]
COLOR = re.compile(r'\b(black|white|red|blue|green|yellow|pink|purple|orange|gr[ae]y|silver|gold|teal|navy|clear|transparent|smoke|ice|cosmic|midnight|frost|arctic|camo|lavender|mint|matte|glossy|carbon|crimson|cyan|violet|edition|pastel|olive|charcoal|heather|dark|light|ash)\b', re.I)

def money(s): return [float(x.replace(',', '')) for x in re.findall(r'\$\s?([\d,]+\.\d{2})', s or '')]
def norm(n):
    n = re.sub(r'\s[-–]\s[^-–]*$', '', re.sub('[™®©]', '', n)) if re.search(r'\s[-–]\s', n) else n
    return ' '.join(re.findall(r'[a-z0-9]+', COLOR.sub('', re.sub(r'^(powera|razer|glorious|8bitdo|keychron)\s+', '', n, flags=re.I)).lower()))

def evaluate(j):
    host = re.match(r'https://([^/]+)/', j['url']).group(1)
    rid, retailer, brand, ship, ship_src = STORES[host]
    name = (j.get('h1') or j.get('ldName') or '').strip()
    seen = j.get('seen') or ''
    reasons = []
    if 'error' in j or j.get('blocked') or (j.get('status') or 200) >= 400: reasons.append('page unreadable')
    ld = j.get('ldPrice')
    cur = float(ld) if ld not in (None, '') else (float(j['prices'][0].replace(',', '')) if j.get('prices') else None)
    strikes = sorted({v for s in j.get('strike') or [] for v in money(s)})
    # A was-price counts only when it is the page's single struck price; product grids list other items' prices too.
    reg = strikes[0] if len(strikes) == 1 and cur and strikes[0] > cur else cur
    st = ' '.join(j.get('stockText') or []); av = (j.get('ldAvail') or '').split('/')[-1]
    if cur is None: reasons.append('price not readable')
    if cur is not None and any(v != cur for v in strikes): reasons.append('on sale: regular price not verified on the page')
    if re.search(r'sold out|out of stock|currently unavailable|notify me|coming soon|pre-?order', st, re.I) or (av and av not in ('InStock', 'LimitedAvailability')): reasons.append('not in stock: ' + (av or st)[:40])
    if not re.search(r'add to cart|buy now', st, re.I): reasons.append('no add-to-cart')
    if rid == 'razer': ident, idt = j['url'].rstrip('/').split('/')[-1], 'SKU'
    elif rid == 'powera':
        m = re.search(r'SKU (\S+)', seen); ident, idt = (m.group(1) if m else ''), 'SKU'
    elif rid == 'stoneagegamer':
        m = re.search(r'SKU: (\S+)', seen); ident, idt = (m.group(1) if m else ''), 'SKU'
    else:
        g = str(j.get('gtin') or '').lstrip('0'); ident, idt = (g, 'UPC') if g else (str(j.get('sku') or ''), 'SKU')
    if not ident: reasons.append('no item number on the page')
    if not brand:
        m = re.search(r' - ([A-Z][\w&. ]+)$', name)
        brand = m.group(1).strip() if m else ''
        if not brand: reasons.append('maker not named on the page')
    n = name.lower()
    platform = ''
    if rid == 'powera':
        seg = j['url'].split('/p/')[1].split('/')[1] if '/p/' in j['url'] else ''
        platform = {'nintendo-switch-2': 'Nintendo Switch 2', 'nintendo-switch': 'Nintendo Switch', 'xbox-series-x-s': 'Xbox Series X|S', 'playstation-5': 'PlayStation 5', 'pc': 'PC'}.get(seg, '')
    if not platform: platform = next((p for k, p in PLAT if re.search(k, n)), '')
    ty = 'Controller' if re.search(r'controller|gamepad|arcade stick|fight ?stick|fightpad|joystick|wolverine|kishi|raiju|\bprio\b', n) else 'Accessory'
    if re.search(r'\bfor (dreamcast|genesis|mega drive|snes|super nintendo|nes|game ?boy|n64|nintendo 64|colecovision|atari|neo ?geo|saturn|playstation 1|ps1|jaguar|virtual boy|turbografx)\b', n) and not re.search(r'case|cover|stand|protector|storage|box|grip|organizer|holder|rack|controller', n): ty = 'Game'
    if ty == 'Game': reasons.append('game: not in this accessories batch')
    if BANNED.search(name): reasons.append('banned type (part, cable, used, code or apparel)')
    character = 'yes' if CHARACTER.search(name) else ''
    v = reg
    return dict(key=f'g-{rid}-' + re.sub(r'[^a-z0-9]+', '-', ident.lower()).strip('-'), brand=brand, name=name, type=ty, platform=platform, retailer=retailer, retailer_id=rid, id_type=idt, identifier=ident,
                url=j['url'], condition='New', regular_price_usd=reg if reg is not None else '', current_price_usd=cur if cur is not None else '', stock=av or st[:40],
                shipping_to_winner_usd=ship(v or 0), shipping_source=ship_src, checked_utc=j.get('checked', ''), modeled_cost_usd=max(v, cur) if v and cur else (v or ''),
                character=character, reasons=reasons, ptxt=f"ld offer: {ld}; struck prices: {'; '.join(j.get('strike') or []) or 'none'}; page: {seen[:260]}", stxt=f"ld availability: {av or 'none'}; seen: {', '.join(j.get('stockText') or [])}")

def pools(v, ty):
    if ty == 'Console': return ['g10', 'g25', 'g75']
    return [p for p, ok in (('g10', 3.99 <= v <= 80), ('g25', 10 <= v <= 200), ('g75', v >= 30)) if ok]

prices = list(csv.DictReader(open(REPO + 'gaming-prices.csv')))
recheck = list(csv.DictReader(open(REPO + 'gaming-recheck.csv')))
cols, rcols = list(prices[0].keys()), list(recheck[0].keys())
reads = [json.loads(l) for f in sys.argv[1:] for l in open(R + f)]
new = list({r['key']: r for r in sorted((evaluate(j) for j in reads if re.match(r'https://([^/]+)/', j['url']).group(1) in STORES), key=lambda r: not r['reasons'])}.values())
by_url = {p['url'].rstrip('/'): p['key'] for p in prices}
for r in new: r['key'] = by_url.get(r['url'].rstrip('/')) or by_url.get(r['url'].rstrip('/').rsplit('/', 1)[0]) or r['key']  # published keys never change (Razer's older rows lack the SKU segment)
newkeys = {r['key'] for r in new}
old = [p for p in prices if p['key'] not in newkeys]
ids = {p['identifier'].lstrip('0'): p['key'] for p in old if p['identifier']}
names = {norm(p['name']): p['key'] for p in old}
seen_names = {}
for r in sorted(new, key=lambda r: (bool(r['reasons']), r['key'])):
    if r['reasons']: continue
    v = r['regular_price_usd']
    if r['identifier'].lstrip('0') in ids: r['reasons'].append('duplicate of ' + ids[r['identifier'].lstrip('0')])
    elif norm(r['name']) in names: r['reasons'].append('duplicate of ' + names[norm(r['name'])])
    elif (r['retailer_id'], norm(r['name'])) in seen_names: r['reasons'].append('colour variant of ' + seen_names[(r['retailer_id'], norm(r['name']))])
    else: seen_names[(r['retailer_id'], norm(r['name']))] = r['key']
    if not r['reasons'] and v > 100: r['reasons'].append('needs in-stock second source (over $100 or console)')
    if not r['reasons'] and not pools(v, r['type']): r['reasons'].append('value below $4')
# Stores that refused a scripted read: rows stay as evidence, out of the packs, checked by hand only.
HELD = {'8bitdo': "needs_manual_or_feed_check: shop.8bitdo.com answered a helper with a 429 on its first request, so 8BitDo is not opened again",
        'razer': "needs_manual_or_feed_check: Razer's image server refused a scripted read (403); held until the owner's lawyer and Razer's business team clear it"}
out = []
for r in new:
    v = r['regular_price_usd']; ok = not r['reasons']
    if ok and r['character']: r['reasons'].append('character item (kept out of the default packs)'); ok = False
    if ok and r['retailer_id'] in HELD: r['reasons'].append(HELD[r['retailer_id']]); ok = False
    row = {c: '' for c in cols}
    row.update({k: r[k] for k in r if k in row})
    row.update(in_catalog='yes' if ok else 'no', exclusion='; '.join(r['reasons']), chase='no', pools='|'.join(pools(v, r['type'])) if ok else '',
               seasonal='yes' if re.search(r'christmas|holiday|winter collection|ornament', r['name'], re.I) else '')
    out.append(row)
merged = sorted(old + out, key=lambda r: r['key'])
w = csv.DictWriter(open(REPO + 'gaming-prices.csv', 'w', newline=''), fieldnames=cols, lineterminator='\n'); w.writeheader(); w.writerows(merged)
rk = [x for x in recheck if x['key'] not in newkeys] + [{'key': r['key'], 'role': 'primary', 'url': r['url'], 'checked_utc': r['checked_utc'], 'condition': r['condition'], 'regular_price_usd': r['regular_price_usd'], 'current_price_usd': r['current_price_usd'], 'stock': r['stock'], 'price_text_seen': r['ptxt'], 'stock_text_seen': r['stxt']} for r in new]
w = csv.DictWriter(open(REPO + 'gaming-recheck.csv', 'w', newline=''), fieldnames=rcols, lineterminator='\n'); w.writeheader(); w.writerows(rk)
added = [r for r in out if r['in_catalog'] == 'yes']
print(f'{len(new)} read, {len(added)} in catalog')
for r in sorted(added, key=lambda r: float(r['regular_price_usd'])): print(f"  {r['key']}\t${r['regular_price_usd']}\t{r['pools']}\t{r['name']}")
