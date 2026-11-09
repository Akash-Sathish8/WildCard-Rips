"""Fetch bottle-only images for harvested catalog items as dev placeholders.

    python3 tools/dev-images/fragrancenet.py docs/fragrance-catalog.json apps/ios/Rip/Resources/BottlesDev

FragranceNet's CDN serves a transparent, bottle-only PNG per size variant
(images/photos/bottle/900x900/<sku>.png), so no cutout pass is needed: trim the empty
margin, scale to 640 px tall, and write WebP. Unlicensed placeholders; the folder is
gitignored and excluded from Release builds. Items whose image is missing keep the
drawn bottle.
"""
import hashlib, io, json, os, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"
URL = "https://cdn.fragrancenet.com/images/photos/bottle/900x900/{sku}.png"
# The CDN answers a missing bottle shot with a "PHOTO COMING SOON" graphic (also transparent).
# Any source image shared by more than a few SKUs is that placeholder, not a bottle.
_seen_sources = {}

def fetch(item, out_dir):
    dest = os.path.join(out_dir, f"{item['key']}.webp")
    if os.path.exists(dest) or os.path.exists(os.path.join(out_dir, f"{item['key']}.png")):
        return "cached"
    try:
        req = urllib.request.Request(URL.format(sku=item["sku"]), headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=20) as r:
            raw = r.read()
        digest = hashlib.md5(raw).hexdigest()
        _seen_sources.setdefault(digest, []).append(dest)
        im = Image.open(io.BytesIO(raw))
        im.load()
    except Exception:
        return "missing"
    if im.mode != "RGBA":
        return "opaque"  # not a cutout; keep the drawn bottle rather than a white box
    box = im.split()[3].point(lambda a: 255 if a > 8 else 0).getbbox()
    if not box:
        return "empty"
    im = im.crop(box)
    scale = 640 / im.height
    if scale < 1:
        im = im.resize((max(1, round(im.width * scale)), 640), Image.LANCZOS)
    im.save(dest, "WEBP", quality=82, method=6)
    return "ok"

def main(catalog_path, out_dir):
    cat = json.load(open(catalog_path))
    items = {i["key"]: i for pool in cat["pools"].values() for i in pool if i.get("source") == "fragrancenet"}
    os.makedirs(out_dir, exist_ok=True)
    counts = {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        for status in pool.map(lambda i: fetch(i, out_dir), items.values()):
            counts[status] = counts.get(status, 0) + 1
    placeholders = [paths for paths in _seen_sources.values() if len(paths) > 3]
    for paths in placeholders:
        for path in paths:
            if os.path.exists(path):
                os.remove(path)
    counts["placeholder"] = sum(len(p) for p in placeholders)
    print(f"{len(items)} harvested items: {counts}")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
