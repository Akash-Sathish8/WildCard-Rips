#!/usr/bin/env python3
"""Build a non-fragrance category's catalog (packs, pools, products) from retailer harvests.

    python3 tools/catalog/build_category.py makeup        # -> packages/categories/makeup/data/catalog.json
    python3 tools/catalog/build_category.py bags          # -> packages/categories/bags/data/catalog.json
    python3 tools/catalog/build_category.py bags --no-images

Input: the harvests in tools/catalog/data/ (gitignored; pipe-separated rows, one product each,
harvested at human pace through a signed-in Chrome from the retailers' own listing pages):

    makeup-sephora-*.psv   productId|sku|brand|name|price|type|limited(0/1)|variants
    makeup-ulta-*.psv      sku|brand|name|price|type
    bags-nordstrom-*.psv   productId|brand|title|price|nordstrom type|colour|image uuid

Every product is a new, full-price item from an authorized retailer (sale, outlet and
pre-owned listings were left out at harvest). Shown value = the retailer's price rounded up
to the dollar (docs/decisions.md); cost = the same (dropshipped at retail).

Photos: each product's retailer image is downloaded once (cache in tools/catalog/data/img/),
lifted with tools/cutout (Apple Vision), trimmed and saved as
apps/ios/Rip/Resources/BottlesDev/<key>.webp (UNLICENSED dev placeholders, like the bottles).
Its aspect (width/height) and main colour go into the catalog, so frames fit the item and
the stage light matches it. Then: python3 tools/images/manifest.py && tools/images/upload.sh.

Packs: the four rank tiers, each pool = the products whose value sits in the pack's band,
capped and spread across the band, and checked to reach its configured payout target
like the seed does.
A feed CSV in the reprice format is written next to the catalog's harvest for ops reprice.
"""
from build import solve

import argparse
import concurrent.futures as cf
import glob
import json
import math
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import unicodedata
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[2]
DATA = ROOT / "tools/catalog/data"
DEV_DIR = ROOT / "apps/ios/Rip/Resources/BottlesDev"
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"

# --------------------------------------------------------------------------------------------
# Brand names as printed on the item card
# --------------------------------------------------------------------------------------------
BRANDS = {
    "rare beauty by selena gomez": "Rare Beauty",
    "rare beauty": "Rare Beauty",
    "fenty beauty by rihanna": "Fenty Beauty",
    "dior": "Dior",
    "huda beauty": "Huda Beauty",
    "natasha denona": "Natasha Denona",
    "tom ford": "Tom Ford",
    "pat mcgrath labs": "Pat McGrath Labs",
    "makeup by mario": "Makeup by Mario",
    "guerlain": "Guerlain",
    "clinique": "Clinique",
    "sephora collection": "Sephora Collection",
    "sephora favorites": "Sephora Favorites",
    "hourglass": "Hourglass",
    "chanel": "Chanel",
    "urban decay cosmetics": "Urban Decay",
    "mac cosmetics": "MAC",
    "patrick ta": "Patrick Ta",
    "merit": "Merit",
    "kaja": "Kaja",
    "lawless": "Lawless",
    "violette_fr": "Violette_FR",
    "make up for ever": "Make Up For Ever",
    "innbeauty project": "Innbeauty Project",
    "one/size by patrick starrr": "One/Size",
    "half magic": "Half Magic",
    "nudestix": "Nudestix",
    "byroe": "Byroe",
    "tarte": "Tarte",
    "rhode": "Rhode",
    "coach": "Coach",
    "ferragamo": "Ferragamo",
    "toteme": "Totême",
    "polo ralph lauren": "Polo Ralph Lauren",
    "kurt geiger london": "Kurt Geiger",
    "jacquemus": "Jacquemus",
    "alaïa": "Alaïa",
}


def brand_name(raw):
    return BRANDS.get(raw.strip().lower(), raw.strip())


def slug(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def tidy(name):
    """Retailer titles carry SEO tails; keep the product's own name."""
    name = re.sub(r"\s+", " ", name).strip()
    name = name.replace("™", "").replace("®", "").replace("​", "")
    return name[0].upper() + name[1:] if name else name


def dollars_up(price):
    return int(math.ceil(float(price) - 1e-9))


# --------------------------------------------------------------------------------------------
# Harvest readers -> products
# --------------------------------------------------------------------------------------------
SKIN_OR_OTHER = re.compile(r"serum(?! foundation| concealer| blush| lip oil| lip)|sunscreen|moisturizer|cleanser|skincare|treatment oil|night cream|fragrance|perfume|eau de|mist|spray|nail|polish|lash|brush|sponge", re.I)


def read_makeup():
    products = []
    for path in sorted(glob.glob(str(DATA / "makeup-sephora-*.psv"))):
        for line in open(path, encoding="utf-8"):
            if not line.strip():
                continue
            pid, sku, brand, name, price, mtype, ltd, _variants = line.rstrip("\n").split("|")
            products.append(dict(retailer="sephora", sku=sku, ref=pid, brand=brand_name(brand), name=tidy(name), price=float(price), type=mtype, limited=ltd == "1",
                                 image=f"https://www.sephora.com/productimages/sku/s{sku}-main-zoom.jpg?imwidth=1000"))
    for path in sorted(glob.glob(str(DATA / "makeup-ulta-*.psv"))):
        for line in open(path, encoding="utf-8"):
            if not line.strip():
                continue
            sku, brand, name, price, mtype = line.rstrip("\n").split("|")
            products.append(dict(retailer="ulta", sku=sku, ref=sku, brand=brand_name(brand), name=tidy(name), price=float(price), type=mtype, limited=bool(re.search(r"limited", name, re.I)),
                                 image=f"https://media.ulta.com/i/ulta/{sku}?w=1000&h=1000&fmt=png"))
    out, seen = [], set()
    for p in products:
        # Complexion products must match the wearer, including Dior 01 Fair marketed as translucent.
        if p["type"] in ("foundation", "concealer") or (p["retailer"] == "sephora" and p["sku"] == "2995884"):
            continue
        if SKIN_OR_OTHER.search(p["name"]) and p["type"] not in ("primer", "gloss", "lip-oil", "blush", "set"):
            continue
        ident = (p["brand"].lower(), re.sub(r"[^a-z0-9]", "", p["name"].lower()))
        if ident in seen:
            continue
        seen.add(ident)
        p["kind"] = "set" if p["type"] == "set" else "mini" if re.search(r"\b(mini|travel[- ]size|travel size)\b", p["name"], re.I) else "limited" if p["limited"] else "full"
        p["key"] = f"makeup-{slug(p['brand'])}-{slug(p['name'])}"[:90].rstrip("-")
        out.append(p)
    return dedupe_keys(out)


NORD_STYLE = {
    "card": "card-case", "coin_purses": "pouch", "wallets": "wallet", "tote": "tote", "clutches": "clutch",
    "backpacks": "backpack", "belt": "belt-bag", "bucket": "bucket", "crossbody": "crossbody", "top_handle": "top-handle",
    "messenger": "crossbody", "pouch": "pouch",
}


def bag_style(nord_type, title):
    t = title.lower()
    if nord_type in NORD_STYLE:
        style = NORD_STYLE[nord_type]
    elif "wallet on a chain" in t or "clutch" in t:
        style = "clutch"
    elif "tote" in t or "shopper" in t or "carryall" in t:
        style = "tote"
    elif "bucket" in t:
        style = "bucket"
    elif "crossbody" in t or "camera" in t:
        style = "crossbody"
    elif "top handle" in t or "satchel" in t or "vanity" in t:
        style = "top-handle"
    else:
        style = "shoulder"
    if "wallet on a chain" in t:
        style = "clutch"
    return style


def bag_size(title, style):
    t = title.lower()
    if style in ("card-case", "wallet", "pouch"):
        return None
    for word, size in (("nano", "mini"), ("micro", "mini"), ("mini", "mini"), ("toy", "mini"), ("baby", "small"), ("teen", "small"),
                       ("petite", "small"), ("small", "small"), ("medium", "medium"), ("large", "large"), ("maxi", "large")):
        if re.search(rf"\b{word}\b", t):
            return size
    return None


def read_bags():
    products = []
    for path in sorted(glob.glob(str(DATA / "bags-nordstrom-*.psv"))):
        for line in open(path, encoding="utf-8"):
            if not line.strip():
                continue
            pid, brand, title, price, ntype, colour, uuid = line.rstrip("\n").split("|")
            style = bag_style(ntype, title)
            colour = re.sub(r"^[A-Z0-9]{1,4}/\s*|^\d{3,5}[A-Z]?\s+", "", colour.strip()).strip() or None
            products.append(dict(retailer="nordstrom", sku=pid, ref=pid, brand=brand_name(brand), name=tidy(title), price=float(price), style=style,
                                 size=bag_size(title, style), color=colour, image=f"https://n.nordstrommedia.com/it/{uuid}.jpeg?w=1000"))
    for p in products:
        p["key"] = f"bags-{slug(p['brand'])}-{slug(p['name'])}-{slug(p['color'] or '')}"[:100].rstrip("-")
    return dedupe_keys(products)


GOLF_TYPE = {
    "driver": ("Driver", "Right-handed · Stiff · 10.5°"), "putter": ("Putter", "Right-handed · 34 in"),
    "irons": ("Iron set", "Right-handed · Stiff · 5-PW"), "wedge": ("Wedge", "Right-handed · 56°"),
    "ball": ("Golf balls", None), "glove": ("Glove", None), "rangefinder": ("Rangefinder", None),
    "launch-monitor": ("Launch monitor", None), "gps": ("GPS", None), "bag": ("Golf bag", None), "accessory": ("Accessory", None),
    "speaker": ("Speaker", None), "training": ("Training aid", None), "headcover": ("Headcover", None),
}


def read_golf():
    out = []
    for path in sorted(glob.glob(str(DATA / "golf-*.psv"))):
        for line in open(path, encoding="utf-8"):
            if not line.strip():
                continue
            pid, brand, name, price, kind = line.rstrip("\n").split("|")
            label, spec = GOLF_TYPE[kind]
            out.append(dict(retailer="pgatss", sku=pid, brand=brand_name(brand), name=tidy(name), price=float(price), type=label, spec=spec,
                            image=f"https://cdn.media.amplience.net/i/pgatss/{pid}-01_pc?w=1000&fmt=png"))
    return keyed(out, "golf")


TECH_TYPES = [("airtag", "Tracker"), ("fire tv|roku|streaming", "Streaming"), ("power bank", "Charger"),
              ("headphones|over-ear|airpods max|wh-1000", "Headphones"), ("earbuds|buds|powerbeats|airpods", "Earbuds"), ("speaker|pill|flip|party", "Speaker"),
              ("controller|dualsense", "Controller"), ("switch|playstation|portal|xbox", "Gaming"), ("ipad|kindle|tablet", "Tablet"),
              ("macbook|laptop", "Laptop"), ("iphone", "Phone"), ("watch|fitbit|oura|tracker|venu|vivoactive|forerunner|instinct", "Wearable"),
              ("glasses|ray-ban|meta", "Smart glasses"), ("vision pro", "Headset"), ("echo|ring|blink|doorbell|cam", "Smart home"),
              ("mac studio|mac mini|imac", "Desktop")]


def tech_type(name):
    n = name.lower()
    for pattern, label in TECH_TYPES:
        if re.search(pattern, n):
            return label
    return "Tech"


def read_tech():
    out = []
    for path in sorted(glob.glob(str(DATA / "tech-*.psv"))):
        for line in open(path, encoding="utf-8"):
            if not line.strip():
                continue
            src, pid, brand, name, price, img = line.rstrip("\n").split("|")
            image = f"{img}?wid=1000&hei=1000&fmt=png-alpha" if src == "apple" else f"{img}?wid=1000&hei=1000"
            out.append(dict(retailer=src, sku=pid, brand=brand_name(brand), name=tidy(name), price=float(price), type=tech_type(name), spec=None, image=image))
    return keyed(out, "tech")


def read_lego():
    out = []
    for path in sorted(glob.glob(str(DATA / "lego-*.psv"))):
        for line in open(path, encoding="utf-8"):
            if not line.strip():
                continue
            sid, name, theme, cents, img = line.rstrip("\n").split("|")
            out.append(dict(retailer="lego", sku=sid, brand="LEGO", name=tidy(name), price=int(cents) / 100, type=theme or "LEGO", spec=f"Set {sid}",
                            image=f"https://www.lego.com/cdn/cs/set/assets/{img}?width=1000"))
    return keyed(out, "lego")


SPOT_AT_HARVEST = {"gold": 3583.90, "silver": 41.118}  # gold-api.com, 2026-11-24 15:50 UTC


def read_gold():
    out = []
    for path in sorted(glob.glob(str(DATA / "gold-*.psv"))):
        for line in open(path, encoding="utf-8"):
            if not line.strip():
                continue
            sku, name, metal, oz, price, img = line.rstrip("\n").split("|")
            if img.startswith("S:"):
                rest = img[2:].split("/", 1)[1]
                image = f"https://static.jmbullion.com/image/upload/q_auto,f_png,w_1000,h_1000/{rest}"
            else:
                image = "https://cdn.jmbullion.com/wp-content/uploads/" + re.sub(r"-\d+x\d+(\.\w+)$", r"\1", img[2:])
            oz = float(oz)
            premium = max(0, round((float(price) / (SPOT_AT_HARVEST[metal] * oz) - 1) * 10000))
            form = "bar" if " bar" in name.lower() else "round" if " round" in name.lower() else "coin"
            mint = re.sub(r"^(\d{4} )?[\d/]+ oz ", "", name)
            brand = next((b for b in ["American", "Canadian", "British", "Australian", "Austrian", "South African", "Isle of Man", "PAMP Suisse", "Royal Mint", "Royal Canadian Mint", "SilverTowne", "Sunshine", "Scottsdale", "Monarch", "JM Bullion"] if b.lower() in name.lower()), "Bullion")
            out.append(dict(retailer="jmbullion", sku=sku, brand=brand, name=name, price=float(price), metal=metal, fineOzMilli=round(oz * 1000), form=form, premiumBps=premium, image=image, mint=mint))
    return keyed(out, "gold")


def read_wallets():
    products = []
    for path in sorted(glob.glob(str(DATA / "wallets-nordstrom-*.psv"))):
        for line in open(path, encoding="utf-8"):
            if not line.strip():
                continue
            pid, brand, title, price, ntype, colour, img = line.rstrip("\n").split("|")
            style = {"card_cases": "card-case", "money_clips": "card-case", "passport_holders": "wallet"}.get(ntype, "wallet")
            image = f"https://n.nordstrommedia.com/it/{img if '.' in img else img + '.jpeg'}?w=1000"
            products.append(dict(retailer="nordstrom", sku=pid, ref=pid, brand=brand_name(brand), name=tidy(title), price=float(price), style=style, size=None,
                                 color=colour.strip() or None, image=image))
    # A unisex card case already on the Bags shelf stays there (one product, one category).
    bags = ROOT / "packages/categories/bags/data/catalog.json"
    taken = {p["retailerSku"] for p in json.loads(bags.read_text())["products"].values()} if bags.exists() else set()
    products = [p for p in products if p["sku"] not in taken]
    for p in products:
        p["key"] = f"wallets-{slug(p['brand'])}-{slug(p['name'])}-{slug(p['color'] or '')}"[:100].rstrip("-")
    return dedupe_keys(products)


def keyed(products, cat):
    for p in products:
        p["key"] = f"{cat}-{slug(p['brand'])}-{slug(p['name'])}"[:100].rstrip("-")
    return dedupe_keys(products)


def dedupe_keys(products):
    seen = {}
    for p in products:
        k = p["key"]
        if k in seen:
            p["key"] = f"{k}-{p['sku']}"
        seen[p["key"]] = True
    return products


# --------------------------------------------------------------------------------------------
# Photos
# --------------------------------------------------------------------------------------------
def build_cutout():
    binary = os.path.join(tempfile.gettempdir(), "rip-cutout")
    src = ROOT / "tools/cutout/cutout.swift"
    if not os.path.exists(binary) or os.path.getmtime(binary) < os.path.getmtime(src):
        if subprocess.run(["swiftc", "-O", str(src), "-o", binary], capture_output=True).returncode != 0:
            sys.exit("could not build tools/cutout")
    return binary


def photo(p, category, cutout_bin):
    """Download (cached), cut out, trim, save webp. Returns (aspectMilli, tint) or None."""
    from PIL import Image

    raw_dir = DATA / "img" / category
    raw_dir.mkdir(parents=True, exist_ok=True)
    raw = raw_dir / f"{p['key']}.img"
    dest = DEV_DIR / f"{p['key']}.webp"
    if not raw.exists():
        req = urllib.request.Request(p["image"], headers={"User-Agent": UA})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                raw.write_bytes(r.read())
        except Exception as e:  # noqa: BLE001
            print(f"  photo download failed {p['key']}: {e}", file=sys.stderr)
            return None
    if not dest.exists():
        with tempfile.TemporaryDirectory() as tmp:
            out = os.path.join(tmp, "cut.png")
            if subprocess.run([cutout_bin, str(raw), out, "--pick", "largest", "--max", "1400"], capture_output=True).returncode != 0:
                print(f"  no subject found {p['key']}", file=sys.stderr)
                return None
            im = Image.open(out).convert("RGBA")
            box = im.split()[3].point(lambda a: 255 if a > 8 else 0).getbbox()
            if not box:
                return None
            im = im.crop(box)
            scale = 640 / max(im.width, im.height)
            if scale < 1:
                im = im.resize((max(1, round(im.width * scale)), max(1, round(im.height * scale))), Image.LANCZOS)
            DEV_DIR.mkdir(parents=True, exist_ok=True)
            im.save(dest, "WEBP", quality=82, method=6)
    im = Image.open(dest).convert("RGBA")
    aspect = max(100, min(4000, round(1000 * im.width / im.height)))
    return aspect, main_colour(im)


def main_colour(im):
    """The most common opaque colour (coarse buckets), skipping near-white and near-grey highlights."""
    small = im.copy()
    small.thumbnail((64, 64))
    buckets = {}
    for r, g, b, a in small.getdata():
        if a < 200:
            continue
        if r > 235 and g > 235 and b > 235:
            continue
        key = (r // 24, g // 24, b // 24)
        acc = buckets.setdefault(key, [0, 0, 0, 0])
        acc[0] += r; acc[1] += g; acc[2] += b; acc[3] += 1
    if not buckets:
        return None
    r, g, b, n = max(buckets.values(), key=lambda v: v[3])
    return "#%02x%02x%02x" % (r // n, g // n, b // n)


# --------------------------------------------------------------------------------------------
# Packs
# --------------------------------------------------------------------------------------------
PACKS = {
    "makeup": [
        dict(slug="makeup-deuce", name="Deuce", tier="minis", price=15, lo=4, hi=75, cap=90,
             description="Drugstore favourites and luxury minis, with full-size chases."),
        dict(slug="makeup-jack", name="Jack", tier="starter", price=25, lo=8, hi=160, cap=90,
             description="Full-size lips, cheeks and lashes from the brands everyone wants."),
        dict(slug="makeup-king", name="King", tier="core", price=50, lo=18, hi=320, cap=90,
             description="Luxury palettes, cheeks and gift sets."),
        dict(slug="makeup-ace", name="Ace", tier="elite", price=100, lo=35, hi=400, cap=80,
             description="Mothership palettes, Chanel, Dior and the holiday vaults."),
    ],
    "bags": [
        dict(slug="bags-deuce", name="Deuce", tier="minis", price=100, lo=60, hi=650, cap=70,
             description="Designer card cases and wallets, with Coach and Tory bags to chase."),
        dict(slug="bags-jack", name="Jack", tier="starter", price=250, lo=60, hi=1600, cap=80,
             description="Coach, Tory Burch, Longchamp and Marc Jacobs, with luxury at the top."),
        dict(slug="bags-king", name="King", tier="core", price=1000, lo=150, hi=5000, cap=90,
             description="Saint Laurent, Chloé and Bottega within reach."),
        dict(slug="bags-ace", name="Ace", tier="elite", price=2500, lo=500, hi=9500, cap=90,
             description="Bottega Andiamo, Saint Laurent and the big icons."),
    ],
    "tech": [
        dict(slug="tech-deuce", name="Deuce", tier="minis", price=50, lo=25, hi=500, cap=60, shelf="vault",
             description="Controllers, speakers and smart home, with headphones to chase."),
        dict(slug="tech-jack", name="Jack", tier="starter", price=200, lo=45, hi=1300, cap=60, shelf="vault",
             description="Headphones, wearables and tablets, with an iPhone at the top."),
        dict(slug="tech-king", name="King", tier="core", price=500, lo=100, hi=2600, cap=60, shelf="vault",
             description="iPads, phones and Macs."),
        dict(slug="tech-ace", name="Ace", tier="elite", price=1500, lo=300, hi=4000, cap=60, shelf="vault",
             description="MacBook Pro, Mac Studio and Vision Pro."),
    ],
    "golf": [
        dict(slug="golf-deuce", name="Deuce", tier="minis", price=50, lo=25, hi=500, cap=130, shelf="vault",
             description="Tour balls, GPS and speakers, with drivers to chase."),
        dict(slug="golf-jack", name="Jack", tier="starter", price=150, lo=60, hi=1300, cap=130, shelf="vault",
             description="Bags, GPS and rangefinders, with Scotty Camerons at the top."),
        dict(slug="golf-king", name="King", tier="core", price=500, lo=90, hi=4500, cap=80, shelf="vault",
             description="Drivers, Scotty Cameron putters and launch monitors."),
        dict(slug="golf-ace", name="Ace", tier="elite", price=2000, lo=400, hi=14000, cap=80, shelf="vault",
             description="Drivers, putters and launch monitors, up to a Trackman."),
    ],
    "lego": [
        dict(slug="lego-deuce", name="Deuce", tier="minis", price=25, lo=13, hi=200, cap=120, shelf="vault", ev=89.4,
             description="Botanicals, cars and mini builds, up to Icons."),
        dict(slug="lego-jack", name="Jack", tier="starter", price=75, lo=40, hi=500, cap=115, shelf="vault", ev=90.3,
             description="Star Wars, Technic, Botanicals and racing helmets."),
        dict(slug="lego-king", name="King", tier="core", price=250, lo=60, hi=1000, cap=80, shelf="vault", ev=88,
             description="Big Icons and Technic cars, up to the Death Star."),
        dict(slug="lego-ace", name="Ace", tier="elite", price=750, lo=150, hi=1000, cap=60, shelf="vault",
             description="Rivendell, Titanic, the Falcon and the Death Star."),
    ],
    "gold": [
        dict(slug="gold-deuce", name="Deuce", tier="minis", price=50, lo=10, hi=500, cap=40, shelf="vault",
             description="Silver rounds and coins, with gold tenths to chase."),
        dict(slug="gold-jack", name="Jack", tier="starter", price=250, lo=40, hi=1200, cap=40, shelf="vault",
             description="Silver ounces, ten-ounce bars and gold tenths."),
        dict(slug="gold-king", name="King", tier="core", price=1000, lo=400, hi=4000, cap=40, shelf="vault",
             description="Gold quarters and halves, with a full ounce at the top."),
        dict(slug="gold-ace", name="Ace", tier="elite", price=2500, lo=900, hi=4000, cap=40, shelf="vault",
             description="Half and full ounces of gold."),
    ],
    "wallets": [
        dict(slug="wallets-deuce", name="Deuce", tier="minis", price=75, lo=30, hi=500, cap=60, shelf="him",
             description="Bellroy, Coach and Tumi, with luxury card cases to chase."),
        dict(slug="wallets-jack", name="Jack", tier="starter", price=150, lo=45, hi=800, cap=60, shelf="him",
             description="Coach, Tumi and Montblanc."),
        dict(slug="wallets-king", name="King", tier="core", price=300, lo=80, hi=1000, cap=60, shelf="him",
             description="Burberry, Ferragamo and Montblanc."),
        dict(slug="wallets-ace", name="Ace", tier="elite", price=600, lo=240, hi=2700, cap=60, shelf="him",
             description="Bottega, Tom Ford and Brunello Cucinelli."),
    ],
}


def pick_pool(products, spec):
    inside = sorted((p for p in products if spec["lo"] <= p["value"] <= spec["hi"]), key=lambda p: p["value"])
    if len(inside) <= spec["cap"]:
        return inside
    # Spread across the band: keep the top chases, then sample evenly by value rank.
    chase = inside[-12:]
    rest = inside[:-12]
    n = spec["cap"] - len(chase)
    step = len(rest) / n
    return [rest[int(i * step)] for i in range(n)] + chase


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("category", choices=sorted(PACKS))
    ap.add_argument("--no-images", action="store_true")
    args = ap.parse_args()
    cat = args.category

    readers = {"makeup": read_makeup, "bags": read_bags, "tech": read_tech, "golf": read_golf, "lego": read_lego, "gold": read_gold, "wallets": read_wallets}
    products = readers[cat]()
    for p in products:
        p["value"] = dollars_up(p["price"])
    print(f"{cat}: {len(products)} products from the harvest")

    if not args.no_images:
        cutout_bin = build_cutout()
        with cf.ThreadPoolExecutor(max_workers=6) as pool:
            results = list(pool.map(lambda p: photo(p, cat, cutout_bin), products))
        kept = []
        for p, r in zip(products, results):
            if r is None:
                continue
            p["aspectMilli"], p["tint"] = r
            kept.append(p)
        print(f"  {len(kept)} with a photo ({len(products) - len(kept)} dropped: no photo)")
        products = kept
    else:
        for p in products:
            p["aspectMilli"], p["tint"] = None, None

    target = ROOT / {"tech": "packages/categories/retail/data/tech.json", "golf": "packages/categories/retail/data/golf.json",
                     "lego": "packages/categories/retail/data/lego.json", "wallets": "packages/categories/bags/data/wallets.json"}.get(cat, f"packages/categories/{cat}/data/catalog.json")
    prior = json.loads(target.read_text()) if target.exists() else {}
    settings = {p["slug"]: p for p in prior.get("packs", [])}
    packs, pools, used = [], {}, {}
    for spec in PACKS[cat]:
        pool = pick_pool(products, spec)
        values = [p["value"] for p in pool]
        current = settings.get(spec["slug"], {})
        ev = current.get("ev", spec.get("ev", 85 if spec["tier"] == "elite" else 90))
        profile = current.get("classicShape", "standard")
        _, ratio = solve(values, spec["price"], ev / 100, profile == "centered")
        ok = min(values) < ev / 100 * spec["price"] < max(values) and abs(ratio - ev / 100) < 0.001
        print(f"  {spec['name']:<6} ${spec['price']:>5}  {len(pool):>3} items  ${min(values)}–${max(values)}  classic EV {ratio * 100:.2f}%{'' if ok else f'  <-- CANNOT REACH {ev}%'}")
        if not ok:
            sys.exit(1)
        pools[spec["slug"]] = [p["key"] for p in pool]
        for p in pool:
            used[p["key"]] = p
        packs.append(dict(slug=spec["slug"], name=spec["name"], tier=spec["tier"], shelf=spec.get("shelf", "her"), price=spec["price"], pool=spec["slug"], description=spec["description"],
                          **({"classicShape": profile} if profile != "standard" else {}), **({"ev": ev} if ev != 90 else {})))

    def product_json(p):
        base = dict(brand=p["brand"], retailer=p["retailer"], retailerSku=p["sku"], valueCents=p["value"] * 100, costCents=p["value"] * 100, units=1,
                    aspectMilli=p["aspectMilli"], tint=p["tint"])
        if cat == "makeup":
            return dict(base, product=p["name"], shade=None, type=p["type"], size=None, kind=p["kind"])
        if cat in ("tech", "golf", "lego"):
            return dict(base, product=p["name"], type=p["type"], spec=p["spec"])
        if cat == "gold":
            return dict(base, product=p["name"], metal=p["metal"], fineOzMilli=p["fineOzMilli"], form=p["form"], premiumBps=p["premiumBps"])
        return dict(base, model=p["name"], style=p["style"], size=p["size"], color=p["color"])

    out = dict(version=1, category=cat, packs=packs, products={k: product_json(p) for k, p in sorted(used.items())}, pools=pools)
    # A listing harvest may omit the size or configuration checked on the product page.
    for key, product in out["products"].items():
        old = prior.get("products", {}).get(key, {})
        if (old.get("retailer"), old.get("retailerSku")) != (product["retailer"], product["retailerSku"]):
            continue
        # Keep existing key fields when the listing omits them.
        if cat in ("bags", "makeup"):
            for field in ("size", "shade"):
                if field in product and not product[field] and old.get(field):
                    product[field] = old[field]
        for field in ("size", "spec", "shade"):
            source = field + "Source"
            if old.get(source):
                product[field], product[source] = product.get(field) or old[field], old[source]
    target.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    print(f"  wrote {target.relative_to(ROOT)}: {len(packs)} packs, {len(used)} products")

    feed = DATA / f"{cat}-feed.csv"
    with open(feed, "w") as f:
        f.write("product_key,retail_cents,cost_cents,in_stock,source,as_of\n")
        for k, p in sorted(used.items()):
            f.write(f"{k},{round(p['price'] * 100)},{round(p['price'] * 100)},true,{p['retailer']},2026-11-24\n")
    print(f"  wrote {feed.relative_to(ROOT)} (ops reprice --feed ... --category {cat})")


if __name__ == "__main__":
    main()
