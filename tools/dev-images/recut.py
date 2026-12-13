"""Find bottle photos that show something else beside the bottle, and keep only the bottle.

    python3 tools/dev-images/recut.py docs/fragrance-catalog.json <bottles-dir>            # report; exit 1 if any
    python3 tools/dev-images/recut.py docs/fragrance-catalog.json <bottles-dir> --fix [key=left|right ...]

Only the catalog's own products are looked at: the folder also holds other categories' photos
(a makeup set is several objects on purpose) and bottles no longer sold.

A cutout with more than one object in it (objects are split on fully transparent columns) is a
retailer's product shot, not a bottle: FragranceNet stands its own travel atomizer to the left
of the bottle, or the bottle to the left of its box or the rest of a gift set. 19 of these were
live on 2026-12-12 (15 atomizers with another shop's name on them).

--fix drops the atomizer by itself: the left of two objects, a thin tube shorter than what's
beside it. Anything else needs saying which object is the bottle (key=left or key=right), so a
photo is never cropped on a guess. Run tools/images/manifest.py afterwards.
"""
import glob, json, os, sys
import numpy as np
from PIL import Image

def objects(alpha):
    """Objects left to right, as (x0, x1, height, area); specks under 4% of the biggest are ignored."""
    solid = alpha > 8
    cols = solid.any(axis=0)
    spans, start = [], None
    for x, on in enumerate(cols):
        if on and start is None:
            start = x
        elif not on and start is not None:
            spans.append((start, x)); start = None
    if start is not None:
        spans.append((start, len(cols)))
    found = []
    for x0, x1 in spans:
        sub = solid[:, x0:x1]
        rows = np.where(sub.any(axis=1))[0]
        found.append((x0, x1, int(rows[-1] - rows[0] + 1), int(sub.sum())))
    biggest = max((f[3] for f in found), default=0)
    return [f for f in found if f[3] >= 0.04 * biggest]

def is_atomizer(left, right, image_height):
    """FragranceNet's travel atomizer: a thin tube, shorter than the bottle on its right."""
    width, height = left[1] - left[0], left[2]
    return height / width >= 3 and width <= 0.2 * image_height and height < 0.9 * right[2]

def photos(catalog, folder):
    keys = {i["key"] for pool in json.load(open(catalog))["pools"].values() for i in pool}
    for path in sorted(glob.glob(os.path.join(folder, "*.webp")) + glob.glob(os.path.join(folder, "*.png"))):
        if os.path.splitext(os.path.basename(path))[0] not in keys:
            continue
        im = Image.open(path)
        if im.mode != "RGBA":
            continue
        parts = objects(np.array(im.split()[3]))
        if len(parts) > 1:
            yield os.path.splitext(os.path.basename(path))[0], path, im, parts

def save(im, dest):
    box = im.split()[3].point(lambda a: 255 if a > 8 else 0).getbbox()
    im = im.crop(box)
    if im.height > 640:
        im = im.resize((max(1, round(im.width * 640 / im.height)), 640), Image.LANCZOS)
    if dest.endswith(".png"):
        im.save(dest, "PNG")
    else:
        im.save(dest, "WEBP", quality=82, method=6)

def main(catalog, folder, fix, choices):
    left = []
    for key, path, im, parts in photos(catalog, folder):
        keep = None
        if key in choices:
            keep = parts[0] if choices[key] == "left" else parts[-1]
        elif len(parts) == 2 and is_atomizer(parts[0], parts[1], im.height):
            keep = parts[1]
        if not fix or keep is None:
            what = "atomizer + bottle" if keep is not None and key not in choices else f"{len(parts)} objects"
            print(f"{key}: {what} {[(p[0], p[1]) for p in parts]}")
            left.append(key)
            continue
        save(im.crop((keep[0], 0, keep[1], im.height)), path)
        print(f"{key}: kept x {keep[0]}..{keep[1]} of {im.width}")
    if left:
        print(f"{len(left)} photo(s) show more than the bottle." + ("" if fix else " Re-run with --fix."))
    return 1 if left else 0

if __name__ == "__main__":
    args = sys.argv[1:]
    if len(args) < 2:
        sys.exit(__doc__)
    picks = dict(a.split("=", 1) for a in args[2:] if "=" in a)
    if any(v not in ("left", "right") for v in picks.values()):
        sys.exit("key=left or key=right")
    sys.exit(main(args[0], args[1], "--fix" in args, picks))
