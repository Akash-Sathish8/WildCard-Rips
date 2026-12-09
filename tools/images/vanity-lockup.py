# Run from apps/web/public/img/brand: python3 ../../../../../tools/images/vanity-lockup.py
# The For Her lockup (option A, "kit logo, berry & rose gold"): the kit's Compact lockup recoloured,
# since the holo one is drawn for black. Two layers, as the options board drew them with CSS masks:
#   fill  = the art's shape (alpha), deep berry, under the card only (its dark face);
#   lines = the art's brightness (luminance x alpha): card line work in pale rose gold,
#           WILD in deep berry, CARD in rose-gold foil (120deg, #8e4b55 55% / #c98e8e 78% / #8e4b55).
# Also writes the iOS asset (BrandLockupVanity.imageset) from the @2x/@3x.
import math, os, shutil
from PIL import Image

INK, PALE = (0x3b, 0x1f, 0x2a), (0xe2, 0xa9, 0x9f)
FOIL = [(0.55, (0x8e, 0x4b, 0x55)), (0.78, (0xc9, 0x8e, 0x8e)), (1.00, (0x8e, 0x4b, 0x55))]
CARD_END, WILD_END = 0.24, 0.615


def foil(t):
    if t <= FOIL[0][0]:
        return FOIL[0][1]
    for (t0, c0), (t1, c1) in zip(FOIL, FOIL[1:]):
        if t <= t1:
            k = (t - t0) / (t1 - t0)
            return tuple(round(a + (b - a) * k) for a, b in zip(c0, c1))
    return FOIL[-1][1]


def render(suffix):
    src = Image.open(f'lockup-compact-holo{suffix}.png').convert('RGBA')
    w, h = src.size
    out = Image.new('RGBA', (w, h))
    sp, op = src.load(), out.load()
    ang = math.radians(120)
    sx, sy = math.sin(ang), -math.cos(ang)  # CSS: 0deg points up, 90deg right
    length = abs(w * sx) + abs(h * sy)
    for x in range(w):
        f = (x + 0.5) / w
        for y in range(h):
            r, g, b, a8 = sp[x, y]
            a = a8 / 255
            lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
            la = lum * a  # lines layer alpha
            fa = a if f < CARD_END else 0.0  # fill layer alpha
            if f < CARD_END:
                lc = PALE
            elif f < WILD_END:
                lc = INK
            else:
                t = 0.5 + ((x + 0.5 - w / 2) * sx + (y + 0.5 - h / 2) * sy) / length
                lc = foil(t)
            # lines over fill
            oa = la + fa * (1 - la)
            if oa <= 0:
                op[x, y] = (0, 0, 0, 0)
                continue
            col = tuple(round((lc[i] * la + INK[i] * fa * (1 - la)) / oa) for i in range(3))
            op[x, y] = (*col, round(oa * 255))
    name = f'lockup-compact-vanity{suffix}.png'
    out.save(name, optimize=True)
    print(name, w, h)
    return name


names = {s: render(s) for s in ('', '@2x', '@3x')}

ios = os.path.join(os.path.dirname(__file__), '../../apps/ios/Rip/Resources/Assets.xcassets/BrandLockupVanity.imageset')
os.makedirs(ios, exist_ok=True)
for s in ('', '@2x', '@3x'):
    shutil.copy(names[s], os.path.join(ios, names[s]))
