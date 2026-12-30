"""Fetch bottle-only images for harvested catalog items as dev placeholders.

    python3 tools/dev-images/fragrancenet.py docs/fragrance-catalog.json apps/ios/Rip/Resources/BottlesDev

FragranceNet's CDN serves a transparent, bottle-only PNG per size variant
(images/photos/bottle/900x900/<sku>.png), so no cutout pass is needed: trim the empty
margin, scale to 640 px tall, and write WebP. Development placeholders; the folder is
gitignored and excluded from Release builds. Items whose image is missing keep the
drawn bottle.

Second pass, for items still without a photo:
- the bottle shot is on white (not a cutout): lift it with tools/cutout (Apple Vision);
- the bottle shot is FragranceNet's "PHOTO COMING SOON" graphic: take the main product
  photo (images/photos/900x900/<sku>.png, also transparent) and keep only the bottle. That
  photo stands the bottle left of its box, or, for travel sizes, right of FragranceNet's
  own atomizer; objects are split on transparent column gaps, the atomizer (a short thin
  tube) is dropped, and the leftmost object left is the bottle. Photos on an opaque square
  are lifted with the cutout tool first.
"""
import hashlib, io, json, os, subprocess, sys, tempfile, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"
URL = "https://cdn.fragrancenet.com/images/photos/bottle/900x900/{sku}.png"
MAIN = "https://cdn.fragrancenet.com/images/photos/900x900/{sku}.png"
# Second-pass picks that came out wrong on review (a box, bottle and box fused, an opaque
# square, or FragranceNet's own atomizer). These keep the drawn bottle.
REJECT = {
    "aramis-aramis-edt-109",
    "ariana-grande-god-is-a-woman-edp-8",
    "burberry-weekend-edp-8",
    "dolce-gabbana-dolce-peony-edp-8",
    "jean-patou-joy-edp-8",
    "jean-paul-gaultier-ultra-male-edt-125",
    "jo-milano-game-of-spades-full-house-parfum-10",
    "john-varvatos-artisan-blu-edt-125",
    "loewe-7-cobalt-edp-100",
    "montblanc-explorer-ultra-blue-edp-4",
    "prada-amber-edp-8",
    "tiffany-love-edt-90",
    "tom-ford-oud-wood-edp-8",
    "vera-wang-princess-edt-8",
    "xerjoff-alexandria-ii-parfum-100",
    "yves-saint-laurent-mon-paris-edp-90",
}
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

def _get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read()

def _save(im, dest):
    box = im.split()[3].point(lambda a: 255 if a > 8 else 0).getbbox()
    if not box:
        return False
    im = im.crop(box)
    scale = 640 / im.height
    if scale < 1:
        im = im.resize((max(1, round(im.width * scale)), 640), Image.LANCZOS)
    im.save(dest, "WEBP", quality=82, method=6)
    return True

def _parts(solid):
    """Objects in a cutout, split on transparent column gaps of 6 px or more."""
    cols = solid.any(axis=0)
    spans, start, gap = [], None, 0
    for x, on in enumerate(cols):
        if on:
            if start is None:
                start = x
            gap = 0
        elif start is not None:
            gap += 1
            if gap >= 6:  # a real gap between objects, not a sliver of glass
                spans.append((start, x - gap + 1)); start, gap = None, 0
    if start is not None:
        spans.append((start, len(cols) - gap))
    parts = []
    for x0, x1 in spans:
        sub = solid[:, x0:x1]
        rows = np.where(sub.any(axis=1))[0]
        y0, y1 = int(rows[0]), int(rows[-1]) + 1
        sub = sub[y0:y1]
        width = x1 - x0
        # Share of rows that run (nearly) the full width: boxes and tubes ~1, capped bottles lower.
        lit = sub.any(axis=1)
        first = np.argmax(sub, axis=1)
        last = width - 1 - np.argmax(sub[:, ::-1], axis=1)
        extent = np.where(lit, last - first + 1, 0)
        parts.append(dict(box=(x0, y0, x1, y1), area=int(sub.sum()), rect=float((extent >= 0.9 * width).mean()),
                          fill=float(sub.mean()), aspect=(y1 - y0) / width))
    return parts

def _bottle_only(im, cutout_bin=None):
    """Keep the bottle from a product photo that also shows its box or a travel atomizer."""
    solid = np.array(im.split()[3]) > 8
    parts = _parts(solid)
    if len(parts) == 1 and parts[0]["fill"] > 0.97 and parts[0]["area"] > 0.9 * solid.size and cutout_bin:
        # Not a cutout at all: the photo sits on an opaque square. Lift it first.
        with tempfile.TemporaryDirectory() as tmp:
            src, out = os.path.join(tmp, "in.png"), os.path.join(tmp, "out.png")
            im.convert("RGB").save(src)
            if subprocess.run([cutout_bin, src, out, "--pick", "all"], capture_output=True).returncode != 0:
                return None
            im = Image.open(out).convert("RGBA")
            solid = np.array(im.split()[3]) > 8
            parts = _parts(solid)
    biggest = max(p["area"] for p in parts)
    parts = [p for p in parts if p["area"] >= 0.08 * biggest]
    if len(parts) == 1:
        return im.crop(parts[0]["box"])
    # FragranceNet lays these shots out the same way every time: the bottle on the left with
    # its box to the right, or for travel sizes their own atomizer on the left and the bottle
    # to its right. The atomizer is a thin tube, shorter than the bottle. Drop it, keep the
    # leftmost object.
    tallest = max(p["box"][3] - p["box"][1] for p in parts)
    keep = [p for p in parts if not (p["aspect"] >= 2.4 and (p["box"][3] - p["box"][1]) < 0.85 * tallest)] or parts
    return im.crop(min(keep, key=lambda p: p["box"][0])["box"])

def fallback(item, out_dir, cutout_bin, coming_soon):
    dest = os.path.join(out_dir, f"{item['key']}.webp")
    if os.path.exists(dest):
        return "cached"
    if item["key"] in REJECT:
        return "rejected"
    try:
        raw = _get(URL.format(sku=item["sku"]))
        im = Image.open(io.BytesIO(raw)); im.load()
        if im.mode != "RGBA" and cutout_bin:  # a real bottle shot, on white
            with tempfile.TemporaryDirectory() as tmp:
                src, out = os.path.join(tmp, "in.png"), os.path.join(tmp, "out.png")
                im.convert("RGB").save(src)
                if subprocess.run([cutout_bin, src, out, "--pick", "largest"], capture_output=True).returncode == 0:
                    return "cutout" if _save(Image.open(out).convert("RGBA"), dest) else "empty"
        raw = _get(MAIN.format(sku=item["sku"]))
        if hashlib.md5(raw).hexdigest() in coming_soon:
            return "no photo"
        im = Image.open(io.BytesIO(raw)); im.load()
        if im.mode != "RGBA":
            return "opaque"
        bottle = _bottle_only(im, cutout_bin)
        return "split" if bottle is not None and _save(bottle, dest) else "empty"
    except Exception:
        return "missing"

def _coming_soon_digests(items):
    """The CDN's "PHOTO COMING SOON" graphic: any main photo shared by several SKUs."""
    seen = {}
    for i in items[:200]:
        try:
            seen.setdefault(hashlib.md5(_get(MAIN.format(sku=i["sku"]))).hexdigest(), []).append(i["key"])
        except Exception:
            pass
    return {d for d, keys in seen.items() if len(keys) > 3}

def build_cutout():
    here = os.path.dirname(os.path.abspath(__file__))
    binary = os.path.join(tempfile.gettempdir(), "rip-cutout")
    src = os.path.join(here, "..", "cutout", "cutout.swift")
    if not os.path.exists(binary) or os.path.getmtime(binary) < os.path.getmtime(src):
        if subprocess.run(["swiftc", "-O", src, "-o", binary], capture_output=True).returncode != 0:
            return None
    return binary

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

    rest = [i for i in items.values() if not os.path.exists(os.path.join(out_dir, f"{i['key']}.webp"))]
    if not rest:
        return
    cutout_bin = build_cutout()
    coming_soon = _coming_soon_digests(rest)
    counts = {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        for status in pool.map(lambda i: fallback(i, out_dir, cutout_bin, coming_soon), rest):
            counts[status] = counts.get(status, 0) + 1
    print(f"second pass, {len(rest)} without a bottle shot: {counts}")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
