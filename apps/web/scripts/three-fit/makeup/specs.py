"""What each makeup item is made of, in the pixels of its photo. The number is its place in the list."""
import numpy as np
from scipy import ndimage as nd

SPECS = {}


def spec(i, brand, **o):
    return lambda f: SPECS.__setitem__(i, (brand, f, o))


@spec(0, 'NYX Professional Makeup')
def nyx(t):
    t.part('barrel', rows=[(60, .8, 42), (63, .3, 42.4), (560, .3, 42.4), (633, .3, 42.4), (638, 2, 40), (639.5, 6, 36)], clean='v', text=[(0, 64, 43, 587)], ends=[None, '#161616'], gloss=.25)
    t.part('wood', rows=[(28, 12.4, 30.6), (61, 1, 42)])
    t.part('lead', rows=[(.5, 19, 25), (2.5, 17.4, 26.2), (28.5, 12.2, 30.8)], ends=['#3a3a3a', None])


@spec(1, 'Anastasia Beverly Hills')
def abh_foundation(t):
    t.part('cap', rows=[(2, 138, 313, .85, .85), (22, 124, 326, .9, .88), (210.5, 122, 327, .9, .88)], ends=['#e9d3cc', None], gloss=.15)
    t.part('bottle', rows=[(211, 121, 326, .9, .8), (218, 117, 329, .9, .8), (612, 117, 331, .9, .8), (638, 133, 316, .88, .8)], text=[(198, 262, 264, 572)], ends=[None, '#efe2df'])


@spec(2, 'Anastasia Beverly Hills')
def abh_liquid(t):
    t.part('neck', over='#f4f4f5', rows=[(1.5, 16, 107), (5, 13, 110), (22, 12, 111), (27, 10.5, 112.5), (32, 12, 111), (46, 12, 111), (51, 10.5, 112.5), (56, 12, 111), (68, 12, 111), (72, 10.5, 112.5), (76, 12, 111), (90, 12, 111)], ends=['#e4e4e6', None], gloss=.3)
    t.part('tube', rows=[(88, 5, 121), (91, 1, 125), (632, 1, 125), (638, 4, 122)], text=[(46, 196, 92, 566, 'd')], gloss=.15)


@spec(3, 'Armani Beauty')
def armani(t):
    t.part('badge', box=[64, 221, 118, 275, 26.9], z=99, deep=12, edge=[1.5, 0], side='#c9c9c9')
    t.part('cap', rows=[(1.5, 24, 164), (4, 10, 178), (12, 6, 182), (246, 3, 187)], under=['badge'], fill='h', ends=['#1c1c1e', None], gloss=.2)
    t.part('bottle', rows=[(246, 2, 187), (249, .5, 189), (620, .5, 188.5), (633, 4, 185), (639, 14, 175)], under=['badge'], fill='h', text=[(0, 444, 190, 578, 'd')])


@spec(6, 'Bobbi Brown')
def bobbi(t):
    t.part('cap', rows=[(1, 7, 105), (3, 5, 107.5), (234, 5, 107.5)], ends=['#2b2b2b', None], gloss=.2)
    t.part('tube', rows=[(234, 5, 106), (236, 3, 108), (241, 3, 108), (242, 3.5, 107.5), (628, 3.5, 107), (637, 5, 105)], text=[(0, 312, 169, 592, 'd')])


@spec(11, 'Clinique')
def clinique(t):
    t.part('bottle', rows=[(12, 169, 306), (16, 166, 309), (36, 166, 309), (41, 162, 313), (47, 166, 309), (66, 165, 309), (73, 160, 315), (80, 165, 309), (98, 165, 309), (104, 161, 313), (111, 165, 310), (117, 152, 324), (124, 145, 330), (135, 142.5, 332.5), (630, 143, 332), (637, 147, 328)], text=[(140, 198, 335, 500, 'd')], ends=['#ecd2b4', None], gloss=.1)
    t.part('cap', rows=[(428, 1, 141), (431, 0, 142), (623, 0, 142), (627, 2, 140)], ends=['#d8d8d8', '#999999'], under=['bottle'], gloss=.2)
    t.part('stem', rows=[(116, 69, 106), (430, 67, 107)])
    t.part('tip', rows=[(1.5, 88, 100, .8), (5, 78, 110, .8), (16, 71, 116, .8), (40, 68, 117, .8), (70, 68, 114, .85), (118, 69, 111, .9), (122, 72, 108, .9)])


def dior(t):
    t.part('cap', rows=[(1.5, 4, 216, .8, .9), (4, 2, 218, .8, .9), (245, 2, 218, .8, .9)], ends=['#3c404e', None], gloss=.25)
    t.part('collar', rows=[(245, 5, 215, .8, .9), (247, 3, 218, .8, .9), (251, 3, 218, .8, .9), (252, 5, 215, .8, .9)])
    t.part('bottle', rows=[(252, 3, 217, .8, .86), (257, 1, 219, .8, .86), (633, 1, 219, .8, .86), (639, 5, 215, .79, .86)], text=[(96, 255, 126, 636, 'L'), (109, 255, 222, 640, 'm')], gloss=.15)


SPECS[13] = SPECS[14] = ('Dior', dior, {})


@spec(16, 'e.l.f. Cosmetics')
def elf_brow(t):
    t.part('spool', rows=[(1, 17, 25)] + [q for y in range(3, 110, 5) for q in ((y, 8 if y > 10 else 11, 34 if y > 10 else 31), (y + 2.5, 14, 27))] + [(112, 18, 24)], side='#1c1a1a', gloss=0)
    t.part('ferrule', rows=[(110, 14, 29), (113, 12, 31), (138, 12, 31), (140, 9, 36), (145, 6, 38)])
    t.part('barrel', rows=[(144, 5, 39), (158, 3, 42), (448, 3, 42), (450, 5, 40), (495, 5.5, 39), (560, 9, 35), (611, 12, 31)], text=[(0, 285, 44, 336, 'd')])
    t.part('lead', rows=[(609, 15, 29), (625, 17, 28), (639, 21, 25)])


@spec(17, 'e.l.f. Cosmetics')
def elf_kohl(t):
    t.part('barrel', rows=[(46, .8, 36), (49, .3, 36.7), (553, .3, 36.7), (632, .5, 36.5), (637, 3, 34), (639.5, 7, 30)], text=[(0, 352, 40, 540, 'd')], gloss=.15)
    t.part('wood', rows=[(20, 11.5, 26), (47, .8, 36)])
    t.part('lead', rows=[(.5, 17, 20), (21, 11.3, 26.2)])


@spec(18, 'Essence')
def essence(t):
    t.part('barrel', rows=[(215, 2.5, 34.5), (218, 1.5, 35.5), (247, 1.5, 35.5), (249, .5, 36.3), (632, .5, 36.3), (637, 2, 35), (639.5, 5, 32)], text=[(0, 285, 37, 625, 'd')], gloss=.2)
    t.part('point', rows=[(.5, 14, 20), (4, 11, 23), (30, 6, 29.5), (120, 5, 31), (216, 3.5, 33.5)], ends=['#333333', None], gloss=.15)


HEX = [-.5, 1, .5, 1, 1, 0, .5, -1, -.5, -1, -1, 0]


@spec(22, 'Fenty Beauty')
def eaze(t):
    t.part('cap', section=HEX, inset=6, rows=[(2, 186, 381, .78, .97), (190, 163, 410, .72, .73)], ends=['#f3f4f6', None])
    t.part('bottle', section=HEX, inset=4, rows=[(190, 164, 409, .72, .73), (478, 131, 447, .64, .563), (602, 199, 380, .88, .97)], text=[(270, 218, 302, 466, 'h')], ends=[None, '#a97c55'])
    for n in ('bottle', "bottle'"):
        # Its slanted sides are seen at a sharp angle in the photo: only their light is kept.
        i, x, *q = t.rects[n]; soft_ = np.stack([nd.gaussian_filter(i[..., c].astype(float), (7, 6)) for c in range(3)], -1)
        w = np.clip(np.maximum(190 - np.arange(i.shape[1]) - x, np.arange(i.shape[1]) + x - 388) / 8, 0, 1)[None, :, None]
        t.rects[n] = ((i * (1 - w) + soft_ * w).astype(np.uint8), x, *q)


@spec(23, 'Fenty Beauty')
def grip(t):
    W = '#eeeff0'
    t.part('head', over=W, outline=[23, 8, 27, 3, 40, 2, 62, 3, 95, 8, 125, 14, 143, 22, 152, 38, 156, 60, 159, 104, 24, 104, 26, 70, 31, 42, 24, 30, 22, 18], z=36, deep=72, edge=[18, 18], gloss=.25)
    t.part('collar', over=W, rows=[(103, 14, 165), (106, 10, 169), (160, 10, 169), (163, 6, 173)], gloss=.2, ends=['#e6e7e9', None])
    t.part('bottle', over=W, still=True, rows=[(161, 5, 175), (165, 1.5, 179), (632, 3, 178), (638, 8, 173)], text=[(76, 266, 108, 568, 'h')], gloss=.2)


@spec(25, 'Givenchy')
def giv_foundation(t):
    W = '#f3efec'
    t.part('badge', box=[50, 286, 101, 343, 1.5], z=68, deep=9, edge=[1, 0], side='#2a2a2a')
    t.part('cap', rows=[(31, 14, 136, .84, .9), (37, 1, 150, .84, .9), (314, 0, 150.5, .84, .9)], under=['badge'], fill='near', ends=['#16161a', None], gloss=.3)
    t.part('bottle', over=W, rows=[(314, 4, 146, .84, .85), (320, 1, 150, .84, .85), (624, .5, 150, .84, .85), (631, 4, 147, .84, .85)], under=['badge'], fill='h', text=[(60, 380, 90, 632, 'R'), (0, 380, 76, 632, 'm')], gloss=.2)


@spec(26, 'Givenchy')
def giv_concealer(t):
    t.part('badge', box=[29, 293, 81, 346, 2], z=59, deep=9, edge=[1, 0], side='#1c1c1c')
    t.part('cap', rows=[(67, 2, 107, .95, .88), (69, 0, 109, .95, .88), (320, 0, 109, .95, .88)], under=['badge'], wipe=[(0, 72, 16, 278)], ends=['#141416', None], gloss=.3)
    t.part('tube', rows=[(318, 17, 93), (590, 17, 93), (610, 19.5, 90.5), (624, 26, 84), (633, 36, 74), (637, 47, 63)], under=['badge'], fill='h', text=[(16, 380, 94, 599, 'd')])
    t.part('glass', pic=False, side='#ffffff', clear=.1, gloss=.5, rows=[(321, 2, 107, .95, .8), (634, 2, 107, .95, .8), (639, 5, 104, .95, .8)])


@spec(27, 'Gucci')
def gucci_foundation(t):
    t.part('cap', rows=[(1, 6, 161), (5, 1.5, 165), (221, 1, 165.5), (222.5, 1.6, 165), (224, 1, 165.5), (245, 1, 165.5)], ends=['#efeecb', None])
    t.part('bottle', rows=[(245.5, 3, 163), (248, 1, 165.5), (615, 1, 165.5), (630, 5, 161), (637, 14, 152)], text=[(0, 308, 168, 340, 'd'), (8, 488, 160, 557, 'd')])


@spec(29, 'Guerlain')
def guerlain(t):
    t.part('cap', rows=[(3, 12, 177, .86, .7), (9, 5, 183, .88, .76), (245, 5, 184, .88, .76), (255, 10, 179, .86, .7)], text=[(24, 192, 168, 226)], ends=['#e3cd9d', None], gloss=.35)
    t.part('bottle', over='#f3a3ac', rows=[(255, 12, 176, .86, .78), (261, 5.5, 183, .88, .8), (632, 5, 183, .88, .8), (638, 9, 179, .86, .8)], gloss=.25)


@spec(30, 'Haus Labs')
def haus_concealer(t):
    t.part('cap', rows=[(1.5, 12, 101), (4, 8, 105), (210, 8, 105.5)], ends=['#b9babd', None], gloss=.3)
    t.part('tube', rows=[(210, 11, 104), (213, 8, 107), (240, 4.5, 111), (270, 1.5, 114), (300, .5, 115), (630, .5, 115), (638, 4, 112)], text=[(38, 340, 78, 506, 'd')])


@spec(31, 'Haus Labs')
def haus_foundation(t):
    t.part('cap', rows=[(53, 76, 211, .86, .85), (57, 72, 214.5, .86, .85), (254, 72, 214.5, .86, .85)], ends=['#a5a9b0', None], gloss=.3)
    t.part('bottle', rows=[(254, 74, 213, .82, .4), (262, 67, 220, .82, .4), (290, 41, 248, .64, .4), (312, 20, 269, .55, .4), (335, 7, 282, .52, .4), (365, .5, 288.5, .5, .4), (595, .5, 288.5, .5, .4), (615, 5, 284, .5, .4), (629, 16, 273, .49, .4), (638, 34, 255, .46, .4)], mirror=[(216, 256, 290, 640)], text=[(68, 392, 214, 432), (76, 512, 210, 556)])


PRISM = [-.24, 1, 1, .45, .95, -.8, -.9, -.95, -1, .72]


@spec(34, 'Hourglass')
def vanish(t):
    t.part('stick', section=PRISM, rows=[(14, 25.5, 105, .95, 0, .33), (80, 25.5, 105, .95)], ends=['#dfae95', None], gloss=0)
    t.part('sleeve', section=PRISM, rows=[(61, 16.5, 118.5, .95, 0, .28), (374, 16, 122, .95)], ends=['#1a1a1b', None], gloss=.2)
    t.part('ring', section=PRISM, rows=[(373, 12, 125, .95), (377, 11, 127, .95), (409, 11, 127, .95)], gloss=.15)
    t.part('base', section=PRISM, rows=[(407, 4, 138, .95), (411, 0, 140.5, .95), (633, .5, 140.5, .95), (638, 4, 138, .95)], text=[(98, 442, 122, 598, 'd')], gloss=.25)


def flat(ys):
    return [(*q[:3], q[3]) for q in ys]


@spec(35, 'Hourglass')
def veil(t):
    t.part('tube', inset=6, rows=[(2, 114.5, 359, .02), (32, 115, 358, .035), (36, 116, 357.5, .05), (100, 121, 352, .24), (180, 131, 343, .48), (270, 143, 333, .72), (360, 156, 322, .9), (440, 167, 311, .98), (480, 172, 306), (491, 176, 302)], text=[(178, 88, 234, 258), (260, 86, 294, 248), (204, 360, 279, 440)])
    t.part('cap', rows=[(491, 177, 301), (494, 174, 304.5), (630, 178, 303), (637, 182, 299)], ends=[None, '#e2c48e'], gloss=.25)


@spec(50, 'NARS')
def nars(t):
    t.part('tube', inset=6, rows=[(1, .5, 292, .02), (32, 1, 292, .035), (37, 2, 290, .05), (110, 12, 281, .28), (200, 21, 273, .52), (300, 29, 265, .74), (400, 34, 260, .9), (470, 37, 257, .98), (490, 38, 256), (498, 44, 250)], text=[(66, 34, 220, 374), (38, 420, 256, 464)], gloss=.12)
    t.part('cap', still=True, inset=5, rows=[(497, 44, 250), (501, 40, 253), (630, 40, 253), (638, 45, 248)], text=[(92, 540, 198, 625, 'h')], ends=[None, '#1b1b1b'], gloss=.12)


@spec(52, 'One/Size')
def one_primer(t):
    t.part('tube', rows=[(1, 0.5, 197, .02), (28, 1, 196, .035), (34, 3, 194, .06), (100, 13, 182, .3), (200, 21, 172, .58), (300, 25, 165, .78), (420, 28, 158, .94), (500, 30, 155), (553, 31.5, 154)], text=[(73, 76, 122, 324), (58, 364, 138, 528)], gloss=.15)
    t.part('cap', rows=[(549, 32, 153), (552, 30.5, 155), (625, 33, 153), (638, 38, 148)], ends=[None, '#f4f3f5'], gloss=.05)


@spec(37, 'Huda Beauty')
def fauxfilter(t):
    t.part('cap', rows=[(1.5, 2, 149, .95, .86), (4, 0, 151.5, .95, .86), (260, 0, 151.5, .95, .86)], ends=['#2d2d2d', None], gloss=.1)
    t.part('bottle', rows=[(261, 5, 147, .95, .8), (265, .5, 151, .95, .8), (631, .5, 151, .95, .8), (638, 5, 147, .94, .8)], text=[(52, 350, 102, 562)], ends=[None, '#e0d5cf'])


@spec(38, 'ILIA')
def ilia(t):
    t.part('bulb', rows=[(1, 110, 126), (5, 97, 138), (13, 88, 146), (26, 81, 151), (42, 78.5, 153), (95, 78.5, 153), (108, 76, 156), (126, 75, 157)])
    t.part('collar', rows=[(124, 43, 191), (127, 40, 193.5), (257, 40, 193.5)], ends=['#c4935a', None])
    t.part('bottle', rows=[(256, 42, 192), (259, 27, 207), (276, 25, 209), (284, 12, 221), (294, 3, 229), (306, .5, 231.5), (612, .5, 231.5), (627, 4, 228), (637, 18, 213)], text=[(76, 312, 154, 490, 'd'), (4, 508, 228, 590, 'd')])


@spec(39, 'Innbeauty Project')
def glaze(t):
    t.part('cap', rows=[(26, 14, 194), (30, 10, 198), (286, 10, 198)], ends=['#ff8ba6', None], gloss=.1)
    t.part('bottle', over='#f1c9d2', rows=[(286, 14, 194), (290, 10, 198), (628, 10.5, 197.5), (637, 16, 192)], text=[(0, 368, 222, 596, 'd')], gloss=.2)


@spec(40, 'IT Cosmetics')
def it_concealer(t):
    t.part('head', rows=[(.5, 44, 64), (3, 34, 74), (9, 27, 80), (22, 24, 83), (50, 20, 86)])
    t.part('neck', rows=[(48, 18, 88), (54, 11, 94), (62, 9, 96), (117, 8, 97)])
    t.part('tube', rows=[(117, 4, 101), (120, 1.5, 104), (632, 1, 104.5), (638, 4, 101)], text=[(0, 128, 107, 204, 'd'), (0, 322, 107, 473, 'd'), (0, 487, 107, 512, 'd'), (0, 522, 107, 545, 'd')], ends=['#ececec', '#eeeeee'], gloss=.12)


@spec(41, 'Kulfi')
def kulfi(t):
    t.part('cap', rows=[(1, 4, 144), (4, .5, 147.5), (235, .5, 147.5)], ends=['#f2684a', None])
    t.part('tube', over='#d8d3d1', rows=[(235, 5, 143), (238, .5, 147), (628, .5, 147), (637, 5, 143)], wipe=[(0, 262, 20, 580), (125, 262, 152, 580)], fill='v', text=[(32, 342, 114, 524, 'd')], gloss=.15)


@spec(42, 'La Mer')
def la_mer(t):
    t.part('paddle', over='#eef0f1', rows=[(1.5, 42, 82, .16), (30, 37, 84, .2), (55, 37, 81, .26), (85, 41, 77, .5), (105, 44, 77, .8), (128, 44, 78, .95)], gloss=.5)
    t.part('cap', rows=[(125, 24, 95), (128, 19, 100.5), (164, 19, 100.5), (174, 14, 106), (184, 6, 114), (193, 2.5, 118), (206, 1, 120), (230, 1, 120), (231, 2.5, 118), (233, 1, 120), (252, 1, 120)], ends=['#6a5452', None], gloss=.2)
    t.part('tube', rows=[(252, 3, 118), (256, 1, 120), (575, 1, 120), (600, 3.5, 117.5), (618, 11, 110), (630, 22, 99), (638, 40, 81)], text=[(42, 464, 78, 578, 'd')], gloss=.15)


@spec(44, 'Laura Mercier')
def lm_concealer(t):
    t.part('cap', rows=[(1, 83, 188), (4, 79, 191), (245, 79, 191), (246.5, 80, 190), (248, 79, 191), (307, 79, 191)], ends=['#f0e2db', None])
    t.part('tube', rows=[(306, 82, 188), (309, 80, 190.5), (630, 80, 190.5), (637, 84, 187)], text=[(120, 380, 156, 548, 'd')], gloss=.1)
    t.part('wandcap', rows=[(394, 207, 312), (397, 204.5, 314), (630, 204.5, 314), (637, 208, 311)], ends=['#efe3dc', None])
    t.part('stem', inset=6, rows=[(120, 246, 271), (396, 244, 272)])
    t.part('tip', rows=[(39.5, 257, 270, .6), (46, 249, 277, .65), (70, 241.5, 278, .7), (95, 242, 275, .75), (124, 245, 272, .9)])


@spec(48, 'Makeup by Mario')
def mario_concealer(t):
    t.part('cap', rows=[(5, 4, 98), (9, 1, 101), (211, .5, 101)], ends=['#f2f2f2', None])
    t.part('tube', over='#e6e4e2', rows=[(210, 3, 99), (213, 2, 100), (246, 2, 100), (247, .5, 101), (630, .5, 101), (637, 4, 98)], text=[(24, 440, 74, 580, 'd')], gloss=.15)
    t.part('wandcap', rows=[(432, 143, 239), (436, 140.5, 241.5), (630, 140.5, 241.5), (637, 145, 237)], ends=['#efefef', None])
    t.part('stem', rows=[(130, 184.5, 200), (434, 183.5, 201)], side='#f4f4f4')
    t.part('tip', rows=[(59.5, 190, 197, .7), (66, 184, 203, .75), (90, 179.5, 207, .8), (115, 180, 207, .85), (134, 183, 202, .95)])


@spec(49, 'Merit')
def merit(t):
    t.part('balm', rows=[(.5, 60, 78), (4, 48, 90), (14, 39, 99), (28, 35, 103), (52, 34, 104)])
    t.part('gold', rows=[(50, 34, 105), (53, 32, 107), (90, 26, 112), (114, 23.5, 114.5), (116, 24.5, 113.5), (118, 23, 115), (145, 23, 115)], gloss=.3)
    t.part('body', rows=[(144, 3, 129), (147, .5, 132), (437, .5, 132), (438.5, 1.6, 131), (440, .5, 132), (632, .5, 132), (638, 4, 129)], text=[(46, 210, 88, 374, 'd')], ends=['#7b6a60', None])


@spec(54, 'Pat McGrath Labs')
def mcgrath(t):
    a = t.a
    glass = np.array([232, 227, 223, 255.])
    a[212:600, 0:308][a[212:600, 0:308, 3] < 250] = glass
    a[541:604] = glass
    a[530:554, 47:263] = np.linspace(a[528:534, 44].mean(0), a[528:534, 266].mean(0), 216)[None]
    a[554:560, 50:260] = np.linspace([150, 82, 50, 255], glass, 6)[:, None]
    a[541:604, :6] = a[541:604, 302:] = (205, 199, 195, 255)
    t.part('label', box=[46, 257, 263, 541, 2], z=125, deep=3, edge=[.8, 0], side='#c9a468')
    t.part('head', rows=[(1.5, 107, 199), (4, 103, 202), (76, 103, 202)], ends=['#b18e58', None], gloss=.25)
    t.part('collar', rows=[(75, 90, 218), (79, 86, 222), (193, 85, 222)], ends=['#a58350', None], gloss=.25)
    t.part('bottle', rows=[(192, 40, 270, .8, .8), (199, 16, 292, .8, .8), (212, 1, 306, .8, .82), (596, 1, 306, .8, .82), (602, 6, 301, .8, .82)], under=['label'], fill='h', gloss=.15)


@spec(55, 'Prada')
def prada(t):
    # The cut-out lost the white of the mirror: each column takes the colour it has where it is whole.
    top = t.a[4:206]
    good = top[..., 3] > 250
    for x in range(5, 107):
        k = nd.binary_erosion(good[:, x], iterations=3)
        top[:, x] = np.median(top[k, x], 0) if k.sum() > 12 else np.nan
    x = np.arange(top.shape[1]); ok = ~np.isnan(top[0, :, 0])
    for c in range(4): top[..., c] = np.interp(x, x[ok], top[0, ok, c])[None]
    t.part('cap', over='#e6e7e8', rows=[(1.5, 8, 103), (4, 6, 105.5), (212, 6, 105.5)], ends=['#c5c8ca', None], gloss=.3)
    t.part('collar', rows=[(209, 2, 109, .99, .9), (211, 0, 111, .99, .9), (265, 0, 111, .99, .9), (267, 2, 109, .99, .9)], text=[(5, 224, 106, 250)], ends=['#e9d6a6', '#d6c08e'], gloss=.25)
    t.part('tube', rows=[(266, 6, 105.5), (630, 6, 105.5), (638, 9, 103)], gloss=.15)


@spec(56, 'Rare Beauty')
def rare_blush(t):
    t.part('ball', rows=[(82 - 80 * np.cos(k * np.pi / 14), 85 - max(1, 80 * np.sin(k * np.pi / 14)), 85 + max(1, 80 * np.sin(k * np.pi / 14))) for k in range(12)] + [(140, 55, 115)], gloss=.3)
    t.part('collar', rows=[(136, 12, 160), (139, 3, 169), (145, 2, 170), (272, 2, 170)], ends=['#dcc79b', None], gloss=.25)
    t.part('bottle', rows=[(272, 6, 166), (277, .5, 171.5), (630, .5, 171.5), (638, 5, 167)], text=[(60, 350, 108, 570, 'd')])


@spec(58, 'Saie')
def saie_bronzer(t):
    t.part('cap', rows=[(2, 100, 280), (6, 84, 296), (14, 76, 304), (30, 73, 307), (232, 73, 308), (233.5, 74, 307), (235, 73, 308), (283, 73, 309)], ends=['#2c2c2e', None], gloss=.25)
    t.part('bottle', rows=[(282, 78, 306), (288, 74, 311), (612, 74, 312), (624, 80, 306)], text=[(100, 298, 254, 592, 'h')])
    t.part('wandcap', rows=[(396, 346, 574), (399, 342.5, 577.5), (600, 343, 577), (618, 350, 570), (627, 364, 556)], ends=['#232324', None], gloss=.25)
    t.part('stem', over='#dadada', rows=[(236, 434, 486), (320, 430.5, 489.5), (398, 430.5, 489.5)], gloss=.3)
    t.part('tip', rows=[(49, 445, 470, .5), (55, 432, 490, .5), (75, 420, 501, .5), (100, 415, 504, .52), (140, 420, 501, .58), (180, 428, 495, .7), (242, 431, 489, .95)])


@spec(60, 'Sephora Collection')
def sephora_liner(t):
    t.part('barrel', rows=[(76, 1.5, 54), (79, .5, 55), (621, .5, 55.3), (624, 1.5, 54.5), (633, 10, 46), (638.5, 20, 36)], text=[(6, 276, 48, 576, 'd')], gloss=.2)
    t.part('wood', rows=[(33, 14, 42.5), (77, 1, 54.5)])
    t.part('lead', rows=[(.5, 25, 31), (4, 22, 33), (34, 13.8, 42.7)])


@spec(64, 'Tom Ford')
def tf_stick(t):
    t.a[86:95, 20:126] = t.a[96, 20:126]
    t.part('stick', rows=[(89, 60, 86), (92, 36, 110), (98, 24, 122), (134, 22.5, 124)], ends=['#dcb486', None])
    t.part('gold', rows=[(132, 21, 125), (135, 18.5, 127), (303, 18.5, 127)], ends=['#b8923e', None], gloss=.3)
    t.part('neck', rows=[(302, 15, 133), (304, 13, 135.5), (322, 13, 135.5), (324, 12, 137), (352, 9, 139)], ends=['#35221f', None])
    t.part('base', rows=[(351, 4, 146), (354, 0, 150), (632, .5, 150), (638, 4, 146)], text=[(14, 356, 136, 380, 'd')], ends=['#35221f', None], gloss=.15)


@spec(65, 'Urban Decay')
def face_bond(t):
    t.part('tip', rows=[(1, 157, 174), (6, 152, 179), (20, 147, 185), (55, 134, 200), (92, 119, 215), (100, 116, 217)], gloss=.3)
    t.part('dome', rows=[(99, 121, 213, .95), (118, 109, 226, .9), (140, 88, 247, .82), (160, 61, 273, .7), (176, 34, 300, .6), (186, 21, 312, .56), (198, 13, 318, .55), (214, 11, 319, .55)], gloss=.3)
    t.part('ring', rows=[(213, 5, 326, .55), (216, 2, 328.5, .55), (277, 2, 328.5, .55)], text=[(10, 224, 322, 264)], gloss=.3)
    t.part('bottle', rows=[(277, 5, 326, .55), (281, 2, 328.5, .55), (530, 2, 328.5, .55), (565, 8, 322, .55), (592, 21, 309, .54), (614, 43, 287, .53), (629, 72, 258, .5), (638, 108, 222, .42)], text=[(14, 362, 318, 606, 'd')], gloss=.12)


@spec(68, 'Yves Saint Laurent')
def touche(t):
    t.a[453:590, 36:64] = np.median(t.a[592:608, 36:64], 0)[None]
    t.part('brush', rows=[(22, 38, 41, .8), (45, 32, 48, .8), (62, 29, 51, .9), (78, 28, 52)], over='#ffffff')
    t.part('nose', rows=[(75, 27, 57), (78, 25.5, 58.5), (104, 13, 64), (106, 10.5, 66), (140, 9.5, 67), (146, 8.5, 68), (165, 9, 68)], ends=['#2a2a28', None], gloss=.25)
    t.part('barrel', rows=[(163, 3, 75), (166, 0.5, 77.5), (612, 1, 77.5), (615, 3, 75)], text=[(18, 320, 64, 462, 'd')], ends=['#c9a765', '#b8955a'], gloss=.25)
    t.part('button', rows=[(614, 14, 63), (634, 14, 63), (639, 17, 60)], ends=[None, '#111111'], gloss=.2)


@spec(59, 'Saie')
def slip_tint(t):
    t.part('tube', inset=5, rows=[(1, .5, 221, .02), (28, 1, 221, .035), (34, 2, 219, .06), (100, 9, 213, .3), (200, 19, 204, .6), (300, 28, 195, .82), (400, 35, 188, .97), (418, 37, 186), (428, 44, 179), (433, 54, 170)], text=[(38, 52, 180, 402, 'd')])
    t.part('cap', over='#e9eaec', rows=[(433, 56, 168), (436, 54, 170), (632, 54, 169), (638, 57, 166)], gloss=.25)


def oval(cx, cy, rx, ry, n=72, a=0., b=360.):
    q = np.radians(np.linspace(a, b, n, endpoint=b - a < 360))
    return [(cx + rx * np.cos(v), cy + ry * np.sin(v)) for v in q]


def spread(*pts, n=6, close=True):
    """A smooth line through these points."""
    p = np.array(pts, float); k = len(p); out = []
    for i in range(k):
        a, b, c, d = p[i - 1], p[i], p[(i + 1) % k], p[(i + 2) % k]
        for u in np.arange(n) / n: out.append(tuple(b + .5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)))))
    return out


def soft(l, t, r, b, q, n=9):
    return [(x + q * np.cos(np.radians(a)), y + q * np.sin(np.radians(a))) for x, y, s in ((r - q, b - q, 0), (l + q, b - q, 90), (l + q, t + q, 180), (r - q, t + q, 270)) for a in np.linspace(s, s + 90, n)]


def shut_normal(deg):
    """A lid hinged at the top edge, opened this far toward the viewer: the way its outside faces."""
    return (0, np.sin(np.radians(deg)), np.cos(np.radians(deg)))


@spec(9, 'Charlotte Tilbury', q=76)
def glow_glide(t):
    t.seen_from(230)
    over = '#f2efec'
    base = [q for q in oval(303, 391, 287, 287, 120) if 150 < q[1] < 632]
    t.part('base', outline=sum(map(list, t.on(base)), []), seen=base, deep=56, edge=[8, 14], side='#e9bf9f', back='#edc7aa', gloss=.15)
    t.plate('lid', oval(302, 69, 300, 64), (0, -np.sin(np.radians(77)), np.cos(np.radians(77))), (302, 128, 20), deep=30, edge=[4, 10], over=over, side='#e3b293', back='#edc7aa', gloss=.15, seen=oval(302, 66, 301, 66))
    t.part('hinge', box=[*t.on([(260, 118)], 26)[0], *t.on([(346, 172)], 26)[0], 3], seen=soft(260, 118, 346, 172, 3), z=26, deep=60, edge=[3, 3], side='#c99a7b')


@spec(12, 'Dior', q=76)
def forever_nude(t):
    t.seen_from(220)
    face = oval(303, 95, 300, 91)
    rim = oval(303, 142, 302, 94)
    t.plate('lid', face, shut_normal(72), (303, 8, 14), deep=44, edge=[7, 4], over='#eceef0', seen=[(3, 95)] + [q for q in oval(303, 95, 301, 93, 72, 180, 360)] + [(605, 100), (604, 145)] + [q for q in oval(303, 142, 302, 94, 72, 0, 180)], side='#d5d9dd', back='#e8eaec', gloss=.2)
    t.mirror('lid')
    base = oval(297, 352, 283, 284)
    t.part('base', outline=sum(map(list, t.on(base)), []), seen=base, deep=64, edge=[10, 14], over='#eff0f2', under=['lid'], flip=(297, 365), side='#d9dcdf', back='#e6e8ea', gloss=.12)


@spec(28, 'Gucci', q=76)
def gucci_powder(t):
    t.seen_from(220)
    t.plate('lid', oval(296, 88, 293, 87), shut_normal(73), (296, 3, 12), deep=40, edge=[4, 3], seen=[q for q in oval(296, 88, 294, 88, 72, 180, 360)] + [q for q in oval(296, 126, 293, 88, 72, 0, 180)], side='#c9a65c', back='#e7b8a6', gloss=.2)
    t.mirror('lid')
    base = oval(296, 352, 286, 286)
    t.part('base', outline=sum(map(list, t.on(base)), []), seen=base, deep=56, edge=[8, 12], under=['lid'], wipe=[(268, 205, 326, 250)], flip=(296, 349), side='#d3b26c', back='#eab9a6', gloss=.15)


@spec(57, 'Rare Beauty')
def rare_powder(t):
    t.seen_from(200)
    face = spread((40, 10), (160, 1), (320, 0), (480, 1), (600, 10), (630, 60), (638, 118), (612, 168), (545, 206), (440, 230), (330, 239), (220, 232), (110, 206), (34, 168), (2, 118), (12, 60))
    whole = spread((40, 10), (160, 1), (320, 0), (480, 1), (600, 10), (630, 60), (639, 140), (612, 200), (545, 240), (440, 266), (330, 275), (220, 268), (110, 240), (34, 200), (1, 140), (12, 60))
    t.plate('lid', face, shut_normal(66), (320, 4, 14), deep=44, edge=[20, 6], seen=whole, side='#eed6cd', back='#f3ddd4', gloss=.05, text=[(180, 70, 470, 104)])
    t.mirror('lid')
    base = spread((60, 30), (320, 26), (585, 30), (622, 70), (629, 180), (628, 290), (602, 380), (548, 455), (470, 522), (440, 545), (320, 558), (200, 545), (170, 522), (92, 455), (42, 380), (20, 290), (18, 180), (26, 70))
    t.part('base', outline=sum(map(list, t.on(base)), []), seen=base, deep=60, edge=[10, 16], under=['lid'], fill='v', side='#efd8cf', back='#f3ddd4', gloss=.05)


@spec(15, 'e.l.f. Cosmetics')
def bite_size(t):
    t.seen_from(110)
    t.part('base', box=[*t.on([(14, 20)])[0], *t.on([(620, 263)])[0], 6], seen=soft(14, 20, 620, 263, 6), deep=54, edge=[3, 3], over='#eef0f4', wipe=[(0, 0, 640, 76)], fill='v', side='#eceef2', back='#f1f2f5', gloss=.15)
    lid = [(18, 1), (622, 1), (638, 43), (2, 43)]
    t.plate('lid', lid, shut_normal(81), (320, 1, 6), deep=26, edge=[2, 2], over='#eceef2', seen=[(18, 1), (622, 1), (639, 43), (636, 70), (4, 70), (1, 43)], clear=.62, side='#dfe3ea', back='#e6e9ee', gloss=.4)


@spec(32, 'Hourglass')
def edit_palette(t):
    t.seen_from(170)
    face = spread((60, 16), (320, 13), (575, 16), (618, 45), (637, 80), (600, 90), (320, 91), (40, 90), (2, 80), (22, 45))
    t.plate('lid', face, shut_normal(76), (320, 14, 12), deep=26, edge=[10, 5], seen=spread((60, 15), (320, 12), (575, 15), (618, 45), (638, 82), (600, 97), (320, 98), (40, 97), (1, 82), (22, 45)), wipe=[(246, 0, 390, 42)], fill='h', side='#c5a267', back='#cfae74', gloss=.2)
    t.mirror('lid')
    flower = spread((250, 18), (262, 6), (290, 8), (318, 1), (345, 8), (374, 6), (386, 18), (372, 27), (345, 24), (318, 34), (290, 24), (262, 27))
    t.plate('flower', flower, shut_normal(60), (318, 20, 150), deep=20, puff=2.4, side='#c5a267', back='#c5a267', gloss=.3)
    base = spread((90, 50), (320, 48), (548, 50), (585, 80), (601, 220), (598, 330), (586, 412), (560, 427), (538, 408), (440, 407), (320, 409), (296, 424), (180, 425), (70, 427), (44, 395), (36, 320), (35, 200), (52, 80))
    t.part('base', outline=sum(map(list, t.on(base)), []), seen=base, deep=54, edge=[7, 12], under=['lid'], fill='v', side='#bd9a60', back='#cfae74', gloss=.2)


@spec(51, 'Natasha Denona')
def eye_sculpt(t):
    t.seen_from(140)
    lid = [(28, 1), (612, 1), (638, 49), (2, 49)]
    t.plate('lid', lid, shut_normal(80), (320, 1, 8), deep=22, edge=[2, 2], seen=[(28, 1), (612, 1), (639, 49), (639, 71), (1, 71), (1, 49)], side='#a9786a', back='#c9d0d4', gloss=.15)
    t.part('base', box=[*t.on([(37, 22)])[0], *t.on([(597, 343)])[0], 16], seen=soft(37, 22, 597, 343, 16), deep=40, edge=[5, 5], wipe=[(0, 0, 640, 78)], fill='v', side='#a9786a', back='#f1efee', gloss=.1)


@spec(67, 'Yves Saint Laurent', q=76)
def all_hours(t):
    t.seen_from(210)
    lid = [(42, 1), (603, 1), (636, 219), (3, 219)]
    t.plate('lid', lid, shut_normal(68), (320, 1, 14), deep=62, edge=[3, 3], seen=[(42, 1), (603, 1), (639, 219), (639, 280), (1, 280), (1, 219)], side='#2c2629', back='#1b1a1b', gloss=.12)
    t.mirror('lid')
    base = [(22, 6), (620, 6), (622, 528), (614, 572), (30, 572), (22, 528)]
    t.part('base', outline=sum(map(list, t.on(base)), []), seen=base, deep=70, edge=[4, 6], under=['lid'], flip=(321, 284), side='#1d1c1d', back='#1d1c1d', gloss=.15)


@spec(43, 'Laura Mercier')
def lm_powder(t):
    t.seen_from(60)
    n = (-.797, .317, .515)
    whole = [q for q in oval(150, 228, 126, 242, 90)]
    c, s_ = np.cos(np.radians(21.7)), np.sin(np.radians(21.7))
    face = [(150 + 126 * np.cos(v) * c - 242 * np.sin(v) * s_, 228 + 126 * np.cos(v) * s_ + 242 * np.sin(v) * c) for v in np.linspace(0, 2 * np.pi, 72, endpoint=False)]
    from scipy.spatial import ConvexHull
    both = np.array(face + [(x + 97, y + 38) for x, y in face]); hull = [tuple(both[i]) for i in ConvexHull(both).vertices]
    t.plate('lid', face, n, (150, 228, 150), deep=112, edge=[8, 5], seen=hull, inset=5, side='#dcc7bc', back='#e6d6cc', gloss=.06)
    jar = oval(397, 357, 241, 241)
    t.part('jar', outline=sum(map(list, t.on(jar)), []), seen=jar, deep=130, edge=[16, 22], over='#e4e7ea', under=['lid'], flip=(397, 357), side='#dde1e4', back='#e8ebed', gloss=.25)


@spec(53, 'One/Size')
def one_powder(t):
    t.seen_from(20)
    lid = oval(222, 222, 220, 220)
    t.plate('lid', lid, (-.1, .1, 1), (222, 222, 92), deep=62, edge=[16, 6], seen=lid, side='#edc0ca', back='#f3ccd5', gloss=.08)
    jar = oval(416, 373, 224, 225)
    t.part('jar', outline=sum(map(list, t.on(jar)), []), seen=jar, deep=120, edge=[14, 20], over='#d5d6d7', under=['lid'], flip=(416, 373), side='#d2d4d5', back='#dcdddf', gloss=.25)


@spec(63, 'Tarte')
def smooth_operator(t):
    t.seen_from(110)
    puff = oval(366, 495, 142, 143)
    t.plate('puff', puff, (.08, .12, 1), (366, 495, 34), deep=16, edge=[6, 6], seen=puff, side='#f1e8d6', back='#f6eede', gloss=0)
    c, s_ = np.cos(np.radians(20)), np.sin(np.radians(20))
    lid = [(184 + 196 * np.cos(v) * c - 119 * np.sin(v) * s_, 133 + 196 * np.cos(v) * s_ + 119 * np.sin(v) * c) for v in np.linspace(0, 2 * np.pi, 72, endpoint=False)]
    t.plate('lid', lid, (.27, -.74, .62), (212, 252, 20), deep=30, edge=[5, 10], seen=lid, over='#e8e4e1', side='#dca48e', back='#eab9a5', gloss=.2)
    t.part('hinge', box=[*t.on([(190, 236)], 22)[0], *t.on([(236, 284)], 22)[0], 3], seen=soft(190, 236, 236, 284, 3), z=22, deep=50, edge=[3, 3], side='#c98f7b', gloss=.2)
    base = oval(179, 441, 173, 176)
    t.part('base', outline=sum(map(list, t.on(base)), []), seen=base, deep=40, edge=[6, 10], under=['puff', 'hinge'], flip=(179, 441), side='#dca48e', back='#eab9a5', gloss=.15)


@spec(36, 'Huda Beauty')
def easy_bake(t):
    # The cut-out lost the powders behind the lid: the jar is drawn new, a clear square tray with two half pans.
    rng = np.random.default_rng(3)
    y, x = np.mgrid[0:392, 0:392].astype(float); q = np.hypot(x - 196, y - 196)
    img = np.full((392, 392, 3), 236.) + (rng.random((392, 392, 1)) - .5) * 3
    grain = nd.gaussian_filter(rng.random((392, 392)) - .5, 1.1)[..., None] * 60 + nd.gaussian_filter(rng.random((392, 392)) - .5, 5)[..., None] * 90
    pan = np.where((x < 196)[..., None], (243., 208., 211.), (216., 202., 226.)) + grain * .8
    img = np.where((q < 176)[..., None], (222, 219, 220), img); img = np.where((np.abs(q - 172) < 2)[..., None], (190, 186, 186), img)
    img = np.where((q < 166)[..., None], pan, img)
    img = np.where(((q > 160) & (q < 166))[..., None], img * .86, img)
    img = np.where(((np.abs(x - 196) < 8) & (q < 170))[..., None], (229, 226, 226), img); img = np.where(((np.abs(np.abs(x - 196) - 8) < 1.2) & (q < 168))[..., None], (186, 182, 184), img)
    lid = [(p[0], p[1]) for p in np.array(soft(-172, -172, 172, 172, 40)) @ np.array([[np.cos(.755), np.sin(.755)], [-np.sin(.755), np.cos(.755)]]) + (247, 246)]
    whole = [(262, 1), (300, 8), (490, 200), (503, 238), (497, 262), (290, 494), (250, 507), (225, 500), (12, 290), (1, 262), (8, 235), (220, 12)]
    t.plate('lid', lid, (-.2, .25, .95), (247, 246, 105), deep=84, edge=[12, 5], seen=whole, inset=5, side='#191919', back='#222222', gloss=.3)
    t.carton('tray', [246, 226, 638, 618], 96, {'front': img}, round=46, edge=(8, 10), side='#e3e3e5', back='#dedfe2', gloss=.3)


def paper(t, box, deep, front, left, text, **o):
    t.carton('box', box, deep, {'front': front, 'l': left, 'r': left}, text=text, **o)


@spec(19, 'Fara Homidi', view=[.36, .12])
def cruise(t):
    paper(t, [0, 0, 545, 540], 92, [(17, 31.5), (541, 18), (540, 540), (18, 568)], [(4, 16), (16, 32), (17, 566), (2, 537)], [(110, 225, 460, 420), (60, 480, 520, 535)], edge=(3, 3))


@spec(20, 'Fara Homidi', view=[.36, .12])
def lip_duet(t):
    paper(t, [0, 0, 425, 610], 100, [(54.7, 6), (470, 6), (465, 610), (54, 637)], [(2, 3), (53, 7), (53, 635), (1, 605)], [(50, 232, 370, 405), (10, 540, 415, 605)], edge=(3, 3))


@spec(21, 'Fara Homidi', view=[.36, .12])
def lip_trio(t):
    paper(t, [0, 0, 425, 606], 90, [(43, 7), (463, 7), (461, 604), (43, 636)], [(8, 7), (42, 7), (42, 634), (1, 609)], [(50, 232, 370, 405), (10, 540, 415, 605)], edge=(3, 3))


@spec(69, 'Yves Saint Laurent', view=[.36, .12])
def candy_glaze(t):
    front = t.flat([(3, 3), (222, 2), (223, 505), (1, 510)], 440, 1016)
    t.carton('box', [0, 0, 220, 508], 64, {'front': front}, text=[(20, 60, 420, 920)], edge=(1.5, 1.5), side='#5a1828', gloss=.06)


@spec(66, 'Urban Decay', view=[-.42, .34])
def vice(t):
    front = t.flat([(2, 48), (165, 52), (167, 637), (8, 624)], 168, 590)
    right = t.flat([(166, 51), (195, 9), (195, 585), (168, 637)], 150, 590)
    top = t.flat([(33, 2), (194, 8), (164, 48), (3, 45)], 168, 150)
    # Waisted, as the case is: a little narrower at a third of its height from either end.
    side = [(0, 0), (4, 150), (6, 300), (3, 440), (0, 590)]
    t.carton('case', [0, 0, 168, 590], 150, {'front': front, 'r': right, 'l': right[:, ::-1], 't': top}, text=[(105, 340, 140, 575, 'd')], edge=(3, 3), round=3, side='#6f6070', gloss=.2)


def can(t, n, *rows, **o):
    """A small turned piece: height, left, right."""
    return t.part(n, inset=o.pop('inset', 1), rows=[tuple(q) for q in rows], **o)


def rod(t, n, a, b, ra, rb=None, z=0, stops=(), **o):
    """A round piece lying or leaning, from its top `a` to its foot `b` in the photo; `stops`: (how far along, half width)."""
    rb = ra if rb is None else rb; L = np.hypot(b[0] - a[0], b[1] - a[1]); deg = np.degrees(np.arctan2(a[0] - b[0], b[1] - a[1]))
    cx, cy = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2; top = cy - L / 2
    rows = [(0, ra * .8), (min(1.5, L * .03), ra), *[(f * L, w) for f, w in stops], (L - min(1.5, L * .03), rb), (L, rb * .8)]
    x = o.pop('flat', None)
    return t.part(n, inset=o.pop('inset', 1), rows=[(top + y, cx - w, cx + w, *([x + (1 - x) * y / L] if x else [])) for y, w in rows], lean=(cx, cy, deg), z=z, **o)


@spec(45, 'Lawless')
def lawless(t):
    t.part('cap', rows=[(1, 197, 298, .95, .6), (4, 195, 299.5, .95, .6), (168, 195, 299.5, .95, .6)], ends=['#c59a93', None], gloss=.2)
    t.part('tube', inset=4, rows=[(168, 196, 299, .95, .6), (171, 194, 301, .95, .6), (618, 194, 301, .95, .6), (629, 198, 297, .95, .6)], text=[(200, 196, 296, 228, 'd'), (236, 280, 262, 510, 'd'), (204, 568, 292, 602, 'd')], ends=[None, '#f3c5c8'], gloss=.15)
    t.part('wandcap', rows=[(463, 370, 474), (466, 370, 474), (624, 370, 474), (628, 374, 470)], ends=['#e0c3bd', None], gloss=.2)
    t.part('stem', pic=False, rows=[(108, 410, 437), (464, 408, 439)], side='#f3f1f2', gloss=.15)
    t.part('tip', inset=1, rows=[(50, 434, 443, .6), (56, 429, 447, .6), (75, 422, 446, .6), (92, 420, 441, .7), (112, 413, 435, .9)])


def pouch(t, l, u, r, d, text, pull):
    q = spread((l + 26, u + 6), (l + 60, u + 1), ((l + r) / 2, u), (r - 60, u + 1), (r - 22, u + 8), (r - 6, u + 70), (r, (u + d) / 2 + 30), (r - 10, d - 80), (r - 34, d - 22), (r - 90, d), ((l + r) / 2, d), (l + 90, d), (l + 34, d - 24), (l + 8, d - 84), (l, (u + d) / 2 + 30), (l + 8, u + 70))
    t.part('pouch', outline=sum(map(list, q), []), deep=150, puff=2.3, text=[(*text, 'h')], inset=6, gloss=0)
    t.part('zip', pic=False, cord=[v for x in np.linspace(l + 40, r - 40, 12) for v in (x, u + 3, -75)], thick=[4, 5], side='#e8e2d2', gloss=0)
    (a, b), (c, e), w = pull
    v = np.array([c - a, e - b], float); v /= np.hypot(*v); m = np.array([-v[1], v[0]]) * w
    t.part('pull', outline=[a + m[0], b + m[1], c + m[0], e + m[1], c - m[0], e - m[1], a - m[0], b - m[1]], z=-70, deep=5, edge=[1, 1], inset=1, side='#c9a758', gloss=.3)
    t.part('link', pic=False, cord=[v for k in np.linspace(0, 2 * np.pi, 20) for v in (a - 9 + 9 * np.cos(k), b + 7 + 6 * np.sin(k), -72)], thick=[1.8, 1.8], side='#c9a758', gloss=.4)


@spec(8, 'Chanel')
def expert_eyes(t):
    pouch(t, 2, 30, 577, 430, (218, 180, 378, 242), ((69, 25), (113, 10), 8))


@spec(7, 'Chanel')
def color_care(t):
    pouch(t, 2, 33, 637, 476, (240, 198, 418, 268), ((76, 28), (125, 11), 9))


@spec(10, 'Charlotte Tilbury')
def dreams(t):
    s = dict(side='#f6bcc4', back='#f6bcc4', gloss=.06)
    bow = {'knot': [(200, 110), (233, 110), (239, 125), (232, 141), (215, 155), (203, 153), (196, 130)],
           'loopl': [(103, 60), (114, 50), (148, 63), (175, 80), (200, 115), (201, 134), (160, 138), (136, 147), (100, 141), (86, 135), (94, 108)],
           'loopr': [(230, 114), (262, 80), (300, 61), (322, 54), (332, 75), (351, 143), (320, 147), (275, 151), (250, 144), (234, 132)],
           'taill': [(148, 132), (200, 126), (201, 148), (180, 175), (154, 213), (166, 245), (176, 280), (175, 294), (150, 303), (107, 331), (97, 310), (95, 280), (110, 230), (125, 180), (138, 145)],
           'tailr': [(222, 148), (236, 134), (258, 146), (276, 153), (300, 200), (322, 255), (322, 290), (270, 303), (235, 313), (236, 295), (254, 192), (240, 170)]}
    seen = []
    for n, z, deep in (('knot', 146, 30), ('loopl', 137, 30), ('loopr', 137, 30), ('taill', 130, 9), ('tailr', 130, 9)):
        t.part(n, outline=sum(map(list, bow[n]), []), z=z, deep=deep, under=seen[:], inset=1, **({'puff': 2.2} if deep > 9 else {'edge': [3, 3]}), **s); seen.append(n)
    t.part('badge', outline=[203, 173, 222, 215, 204, 257, 184, 215], z=128, deep=6, edge=[1.5, 0], side='#c98a6c', gloss=.25)
    seen.append('badge')
    lid = t.part('lid', rows=[(1.5, 90, 330, .6), (6, 40, 385, .6), (13, 12, 410, .6), (19, 3, 419, .6), (22, 1, 421, .6), (76, 1, 421, .6), (79, 3, 419, .6)], under=seen, fill='h', text=[(84, 28, 340, 74, 'h')], ends=['#efb4b9', None], gloss=.08)
    t.a[..., :3] = near(t.a[..., :3], nd.binary_erosion(t.a[..., 3] > 235, iterations=2)); k = np.ones(t.a.shape[:2], bool); k[80:, 58:352] = False
    t.a[80:276, :, :3] = across(t.a[80:276, :, :3], k[80:276], 1); t.a[80:276, 12:412, 3] = 255
    t.a[78:276, 202:204, :3] = (150, 84, 92)
    t.part('body', rows=[(78, 9, 414, .6), (272, 9, 414, .6), (279, 13, 410, .6)], inset=3, text=[(196, 79, 210, 284, 'h')], ends=[None, '#eab7bd'], gloss=.05)


from build import across, near, smooth


@spec(47, 'Makeup by Mario')
def mario_trio(t):
    W, H = t.w, t.h
    from PIL import Image
    big = Image.fromarray(np.clip(t.a, 0, 255).astype(np.uint8)).rotate(-21, Image.BICUBIC, center=(128, 196))
    a = np.asarray(big).astype(np.float32); prof = np.median(a[392:440, 80:177, :3], 0); prof = near(prof[None], (np.median(a[392:440, 80:177, 3], 0) > 235)[None])[0]
    prof = nd.gaussian_filter1d(prof, .8, axis=0)
    for n, (x, y), deg, z, (lead, wood), foot in (('a', (288, 1), 13, -100, (82, 140), '#6d3426'), ('b', (128, 195), -21, 0, (81, 144), '#a5545c'), ('c', (55, 356), -29, 100, (66, 148), '#94484a')):
        t.part(n + 'tip', lean=(x, y, deg), z=z, rows=[(y + 1, x - 7, x + 7), (y + 4, x - 9, x + 9), (y + lead, x - 26, x + 26)], inset=2)
        t.part(n + 'wood', lean=(x, y, deg), z=z, rows=[(y + lead - 1, x - 26, x + 26), (y + wood, x - 48, x + 48)], inset=2)
        top = y + wood - 1; p = t.part(n + 'barrel', pic=False, z=z, rows=[(top, x - 47.5, x + 47.5), (top + 1.5, x - 48.5, x + 48.5), (top + 270, x - 48.5, x + 48.5), (top + 274, x - 46, x + 46)], pose=[x, y, z, 0, 0, -np.radians(deg)], own=True, ends=['#d9b48c', foot], gloss=.1)
        p['pic'] = t.crop('barrel' + n, np.repeat(prof[None], 6, 0), x - 48.5, top, 97, 335)


@spec(62, 'Tarte', view=[.12, .05])
def juicy(t):
    P = '#fde4e8'; k = t.a[..., 3:] / 255
    box = t.a.copy(); box[..., :3] = t.a[..., :3] * k + np.array([253, 228, 232]) * (1 - k); box[..., 3] = 255
    for n, x0, x1, l, r, cut, text, end in (('one', 12, 77, 12.5, 76, 184, [(20, 215, 74, 432, 'd')], '#c9b5e2'), ('two', 80, 157, 85, 156, 186, [(96, 215, 152, 424, 'd')], '#c98a78'), ('three', 158, 228, 157.5, 225, 182, [(172, 212, 222, 412, 'd')], '#e6a9ae')):
        t.part(n + 'cap', still=True, inset=1, rows=[(86, x0 + 2, x1 - 2), (88, x0, x1), (cut - 2, x0, x1), (cut, x0 + 2, x1 - 2)], ends=['#dcb9bd', None], gloss=.1)
        t.part(n, inset=2, rows=[(cut, l + 1, r - 1), (cut + 3, l, r), (506, l, r)], text=text, ends=[None, end], gloss=.15)
    whole, t.a = t.a, box
    for n, b in (('top', [1, 2, 243, 86]), ('foot', [1, 509, 243, 612]), ('left', [1, 86, 11, 509]), ('right', [235, 86, 243, 509])):
        t.part(n, box=[*b, .5], z=44, deep=92, edge=[0, 0], inset=0, side=P, back=P, gloss=0, **({'wipe': [(224, 86, 243, 509)], 'over': P} if 0 else {}))
    t.a = whole
    t.part('inside', pic=False, box=[2.5, 3.5, 241.5, 610.5, .5], z=-38, deep=8, edge=[0, 0], side='#d58a94', back='#fbdfe4', gloss=0)
    t.part('stick', inset=2, rows=[(103, 312, 326), (105, 301, 336), (109, 297, 339), (127, 296, 339), (131, 292, 340), (180, 291, 341), (236, 290, 344), (241, 288, 346), (252, 288, 346)], z=60, gloss=.2)
    t.part('tube', inset=2, z=60, rows=[(251, 283, 348), (254, 281.5, 349.5), (549, 281.5, 349.5), (550, 282, 349), (551, 281.5, 349.5), (616, 281.5, 349.5), (619, 285, 346)], text=[(290, 285, 342, 484, 'd')], ends=['#d9c8ee', None], gloss=.12)
    t.part('base', pic=False, side='#f4f4f6', z=60, rows=[(618, 288, 341), (637, 289, 340), (639, 292, 337)])
    t.part('cap', still=True, z=75, inset=1, rows=[(482, 223, 281), (486, 221, 283), (626, 221, 283), (631, 224, 280)], ends=['#f6f3f3', '#d8c0c2'], gloss=.1)


def mph_photo(src):
    """The shop's photo of the item in our list shows another kit; this is the maker's own of this one (1200 x 1200, on white):
    https://www.sephora.com/productimages/sku/s3025053-main-zoom.jpg, saved as more/s3025053.jpg beside photos/."""
    from PIL import Image
    im = Image.open(src + '/more/s3025053.jpg').convert('RGB').resize((640, 640), Image.LANCZOS); a = np.asarray(im)
    lab, _ = nd.label(a.min(-1) > 246); bg = np.isin(lab, [v for v in np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])) if v])
    return Image.fromarray(np.dstack([a, np.where(nd.binary_dilation(bg), 0, 255).astype(np.uint8)]))


@spec(46, 'm.ph by Mary Phillips', image=mph_photo, view=[.3, .08])
def mph(t):
    k = 640 / 900; q = lambda *v: [(x * k, y * k) for x, y in v]
    W, H = int(316 * k), int(862 * k); l, u = 218 * k, 15 * k
    front = t.flat(q((225, 17), (535, 31), (533, 872), (221, 875)), W, H); left = t.flat(q((176, 32), (222, 17), (218, 874), (171, 874)), 92, H)
    t.carton('box', [l, u, l + W, u + H], 100, {'front': front, 'l': left[:, :], 'r': np.repeat(np.repeat(np.median(front[40:80], (0, 1))[None, None], 92, 1), H, 0)}, text=[(0, 0, W, H, 'v')], back='#c90f12', edge=(1, 1), gloss=.08)
    R = lambda *v: [(y * k, a * k, b * k, *w) for y, a, b, *w in v]
    S = dict(z=70)
    t.part('lead', rows=R((104, 578, 584), (107, 576, 586), (141, 568, 598)), inset=2, **S)
    t.part('wood', rows=R((140, 568, 598), (177, 561, 605)), inset=1, **S)
    t.part('pencil', rows=R((176, 560.5, 605.5), (178, 559.5, 606.5), (858, 559.5, 606.5), (861, 561, 605)), text=[(566 * k, 640 * k, 600 * k, 752 * k, 'd')], inset=2, gloss=.1, **S)
    t.part('plug', rows=R((860, 562, 604), (868, 565, 601), (874, 574, 592)), inset=1, **S)
    t.part('bullet', rows=R((368, 662, 708, 1, 0, -.36), (408, 662, 708, 1, 0, -.3)), inset=3, ends=['#4d1217', None], gloss=.2, **S)
    t.part('sleeve', rows=R((401, 660, 710, 1, 0, -.42), (440, 660, 710, 1, 0, -.1), (688, 660, 710)), inset=2, gloss=.1, ends=['#2a1d18', None], **S)
    t.part('collar', rows=R((686, 653, 719), (688, 652, 720), (736, 652, 720)), inset=2, ends=['#3a2d28', None], **S)
    t.part('case', rows=R((734, 646, 727), (738, 644, 729), (868, 644, 729), (875, 648, 725)), inset=2, ends=['#4a3d39', None], **S)


@spec(24, 'Fenty Beauty', view=[.14, .34], q=84)
def lip_vault(t):
    xs = [(98, 156, 100, 155), (178, 237, 181, 236), (260, 319, 262, 317), (341, 399, 343, 398), (421, 480, 423, 480), (502, 560, 505, 559)]
    ink = [('oil', '#c9cadf'), ('fu', '#d99a88'), ('hot', '#e3b48b'), ('fy', '#86686c'), ('cherry', '#b51f33'), ('heat', '#55231f')]
    for (l, r, a, b), (n, c) in zip(xs, ink):
        m = (a + b) / 2
        t.part(n + 'cap', inset=2, rows=[(168, l + 2, r - 2, .8, .72), (170, l, r, .8, .72), (252, l, r, .8, .72)], ends=['#dccdca', None], gloss=.12)
        t.part(n, over='#eceaec', inset=2, rows=[(252, a + 1, b - 1, .8, .6), (368, a, b, .8, .6), (372, a + 3, b - 3, .8, .6)], text=[(m - 16, 262, m + 20, 362, 'd')], ends=[None, '#e9e7e9'], gloss=.15)
    t.part('stix', inset=2, rows=[(171, 586, 636, .8, .72), (174, 584, 638, .8, .72), (290, 584, 638, .8, .72), (291, 585, 637, .8, .72), (292, 584, 638, .8, .72), (369, 584, 638, .8, .72), (373, 588, 634, .8, .72)], text=[(602, 180, 620, 280, 'd')], ends=['#d44ba3', '#b52d86'], gloss=.12)
    keep = t.a.copy()
    k = t.a[..., 3] > 235; k[133:192, 398:434] = False
    for l, r in [q[:2] for q in xs] + [(584, 640)]: k[166:, max(0, l - 4):r + 4] = False
    k[222:] = False
    t.a[:222, 24:, :3] = across(t.a[:222, 24:, :3], k[:222, 24:], 1); t.a[:222, 24:, 3] = 255
    front = t.flat([(25, 3), (637, 3), (637, 195), (26, 217)], 612, 215); left = t.flat([(2, 7), (24, 3), (25, 217), (3, 206)], 60, 215)
    t.a = keep
    t.carton('box', [25, 3, 637, 218], 120, {'front': front, 'l': left, 'r': left[:, ::-1]}, text=[(0, 0, 612, 215)], back='#f3b3bf', edge=(1, 1), side='#f0aebb', gloss=.05)
    for n in [q[0] for q in ink]: t.stand([n, n + 'cap'], 372, 218, 265)
    t.stand(['stix'], 373, 218, 265)


@spec(33, 'Hourglass', view=[0, .05], q=86)
def bestsellers(t):
    G = '#c59f63'
    t.part('stick', inset=1, rows=[(68, 243, 252), (71, 237, 255), (76, 236, 256)], z=62); t.part('sleeve', inset=1, rows=[(75, 235, 257), (134, 235, 257)], z=62, ends=['#1b1a1c', None])
    t.part('stickbase', inset=1, rows=[(134, 231, 260), (136, 230, 261), (247, 230, 261), (248, 231, 260), (249, 230, 261), (298, 230, 261), (301, 233, 258)], z=62, text=[(240, 160, 252, 220, 'd')], ends=['#dcc08a', None], gloss=.2)
    t.part('mascara', inset=1, rows=[(48, 263, 295), (51, 261, 297), (141, 261, 297), (142, 262, 296), (143, 261, 297), (299, 261, 297), (301, 264, 294)], z=70, text=[(266, 222, 290, 287, 'd')], ends=['#e0c188', None], gloss=.2)
    t.part('bristles', inset=1, rows=[(69, 313, 318)] + [v for y in range(74, 118, 4) for v in ((y, 310.5 - (y < 80) * -1.5, 320.5), (y + 2, 312.5, 318.5))] + [(119, 313, 318)], side='#1a1a1a', gloss=0, z=60)
    t.part('wand', inset=1, rows=[(118, 312, 319.5), (205, 312, 320)], z=60)
    t.part('wandcap', inset=1, rows=[(204, 299, 332), (206, 298, 333), (299, 298, 333), (301, 300, 331)], z=60, ends=['#caa66a', None], gloss=.2)
    # The brush: two heads on a gold handle, leaning.
    rod(t, 'handle', (62, 52), (31, 256), 20.5, 11, z=110, text=[(26, 70, 80, 226, 'd')], ends=['#caa66a', '#caa66a'], gloss=.2)
    t.part('head', outline=sum(map(list, spread((28, 6), (45, 3), (75, 11), (97, 26), (96, 40), (84, 60), (62, 56), (41, 53), (34, 30))), []), z=130, deep=40, puff=2, inset=1, gloss=0)
    t.part('foot', outline=sum(map(list, spread((21, 254), (32, 255), (43, 256), (45, 285), (40, 300), (22, 308), (4, 305), (3, 290), (10, 270))), []), z=124, deep=28, puff=2, inset=1, gloss=0)
    t.part('clasp', outline=sum(map(list, spread((76, 146), (84, 152), (88, 164), (84, 182), (76, 191), (70, 178), (69, 158))), []), z=46, deep=10, puff=2, inset=1, side=G, gloss=.3)
    # The lid comes toward the viewer, seen along its outside.
    side = [(x, y) for x, y in soft(74, 16, 170, 298, 40) if x < 114] ; side = [(122, 298)] + sorted([q for q in side if q[1] > 157], key=lambda q: -q[0]) + sorted([q for q in side if q[1] < 157], key=lambda q: q[0]) + [(122, 15)]
    t.plate('lid', side, (-.93, 0, .36), (122, 150, 128), deep=14, edge=[4, 3], under=['clasp', 'head'], fill='v', side=G, back='#cfd4d6', gloss=.12)
    t.a[60:299, 84:102] = (188, 146, 86, 255); t.a[60:76, 84:125] = (188, 146, 86, 255); t.a[284:299, 84:125] = (188, 146, 86, 255)
    base = soft(84, 57, 242, 298, 10)
    t.part('palette', outline=sum(map(list, base), []), z=4, deep=26, edge=[4, 4], under=['stickbase', 'stick', 'sleeve'], wipe=[(102, 76, 126, 284)], fill='h', side='#b98f52', back='#c9a467', gloss=.12)
    t.part('heart', outline=sum(map(list, spread((490, 92), (506, 81), (522, 84), (526, 98), (512, 122), (490, 138), (470, 122), (459, 102), (463, 86), (478, 83))), []), z=14, deep=10, edge=[4, 3], inset=1, side=G, gloss=.3)
    for i, y in enumerate(range(30, 88, 8)):
        w = (3.6, 1.2)[i % 2]
        t.part(f'link{i}', pic=False, cord=[v for a in np.linspace(0, 2 * np.pi, 13) for v in (492 + w * np.cos(a), y + 5.4 * np.sin(a), 8 + (0, 3)[i % 2] * np.cos(a))], thick=[1.2, 1.2], side='#cda55c', gloss=.4)
    bag = spread((300, 69), (400, 52), (520, 32), (580, 26), (612, 44), (633, 90), (639, 160), (639, 292), (600, 299), (460, 297), (300, 296), (286, 284), (283, 180), (286, 84), n=8)
    t.part('strap', cord=[v for x, y in spread((384, 52), (396, 35), (415, 20), (440, 14), (462, 22), (478, 34), (470, 40), n=5)[:26] for v in (x, y, -70)], thick=[7, 2.5], inset=0, side='#e6d3cf', gloss=0)
    t.part('bag', outline=sum(map(list, bag), []), z=0, deep=150, edge=[16, 16], under=['heart', 'wandcap', 'wand', 'bristles', 'mascara'], fill='smooth', wipe=[(484, 22, 526, 92)], side='#dfd2cf', back='#e3d7d4', gloss=.03)


def balm(t, n, x0, x1, y0, y1, l, r, z, cap=20, up=False, **o):
    """A tube of lip balm: crimped end x0..x1, cap l..r, standing on its cap (or `up`: on its crimp)."""
    D = [(0, 0, .03), (.05, .01, .05), (.12, .12, .2), (.35, .42, .5), (.65, .75, .82), (1, 1, 1)]; h = y1 - y0 - cap
    rows = [(y0 + f * h, x0 + (l - x0) * g, x1 + (r - x1) * g, d) for f, g, d in D]
    if up: rows = [(y0 + y1 - y, *q) for y, *q in rows][::-1]
    m = [(y0 + 14, y0 + h - 4), (y0 + cap + 4, y1 - 14)][up]
    t.part(n, inset=1, rows=rows, z=z, text=[(min(x0, l) + 5, m[0], max(x1, r) - 3, m[1], 'd')], gloss=.08, **o)
    c = (y0, y0 + cap) if up else (y1 - cap, y1)
    t.part(n + 'cap', inset=1, over='#f3f2f2', rows=[(c[0], l + 1, r - 1), (c[0] + 1.5, l, r), (c[1] - 1.5, l, r), (c[1], l + 1, r - 1)], z=z, ends=['#f4f3f3', '#ececec'])
    return [n, n + 'cap']


def lying(t, n, crimp, foot, w0, w1, z, cap=26, **o):
    """The same, lying: middle of its crimped end, middle of its cap's end."""
    a, b = np.array(crimp, float), np.array(foot, float); L = np.hypot(*(b - a)); c = b - (b - a) * cap / L
    rod(t, n, crimp, tuple(c), w0, w1, z=z, flat=.12, stops=((.12, w0 * .97), (.6, (w0 + w1) / 2)), text=[], **o)
    rod(t, n + 'cap', tuple(c), foot, w1 * .97, z=z, over='#f3f2f2', ends=['#f4f3f3', '#ececec'])
    return [n, n + 'cap']


@spec(61, 'Summer Fridays', view=[.1, .06], q=82)
def vault(t):
    n = []
    n += balm(t, 'b1', 108, 146, 34, 207, 119, 144, 10, 30); n += balm(t, 'b2', 145, 183, 31, 207, 154, 180, 22, 30); n += balm(t, 'b3', 183, 224, 31, 207, 190, 215, 10, 30)
    lean = (34, 312, 9, 0)
    rod(t, 'c1', (56, 316), (22, 468), 22, 15, z=66, flat=.12, stops=((.12, 21), (.6, 18))); rod(t, 'c1cap', (22, 466), (15, 496), 15, z=66, over='#f3f2f2', ends=['#eeeeee', '#eeeeee']); n += ['c1', 'c1cap']
    n += balm(t, 'c2', 65, 109, 251, 436, 66, 92, 30, 31); n += balm(t, 'c3', 104, 147, 255, 439, 107, 131, 44, 31, up=True); n += balm(t, 'c4', 133, 176, 252, 434, 144, 169, 30, 31)
    n += lying(t, 'c6', (213, 470), (34, 487), 21, 13, 48, 35, under=n[:]); n += lying(t, 'c5', (40, 455), (202, 446), 17, 13, 34, 31, under=n[:])
    n += balm(t, 'd1', 425, 463, 234, 405, 431, 456, 30, 28, under=[]); n += balm(t, 'd2', 463, 501, 237, 398, 463, 486, 30, 28, up=True); n += balm(t, 'd4', 526, 564, 236, 406, 532, 556, 22, 28); n += balm(t, 'd3', 493, 534, 237, 402, 501, 526, 36, 26)
    n += lying(t, 'e1', (395, 398), (566, 421), 20, 13, 44, 29, under=[]); n += lying(t, 'e2', (555, 442), (387, 428), 19, 13, 52, 29, under=['e1', 'e1cap']); n += lying(t, 'e3', (367, 459), (539, 467), 20, 13, 60, 29, under=['e2', 'e2cap'])
    rod(t, 'f1', (576, 307), (595, 449), 19.5, 13, z=40, flat=.12, stops=((.12, 19), (.6, 16))); rod(t, 'f1cap', (595, 448), (598, 477), 13, z=40, over='#f3f2f2', ends=['#eeeeee', '#eeeeee'])
    n += ['f1', 'f1cap']; n += balm(t, 'f2', 600, 639, 307, 477, 608, 633, 34, 28)
    t.part('strap', cord=[v for x, y in spread((236, 46), (240, 30), (256, 14), (285, 4), (320, 4), (355, 10), (380, 24), (392, 50), (380, 60), n=5)[:36] for v in (x, y, -60)], thick=[3.6, 6], pic=False, side='#c08c89', gloss=.05)
    case = spread((180, 60), (222, 46), (300, 44), (400, 47), (450, 54), (466, 80), (470, 130), (468, 190), (455, 207), (420, 211), (300, 209), (215, 207), (176, 200), (172, 130), n=8)
    t.part('case', outline=sum(map(list, case), []), z=-14, deep=110, edge=[12, 12], under=['b1', 'b2', 'b3', 'b1cap', 'b2cap', 'b3cap'], fill='h', side='#b98a87', back='#c39592', wipe=[(170, 40, 242, 212)], gloss=.05)
    keep = t.a.copy(); k = t.a[..., 3] > 235
    for q in n:
        if q[0] in 'cdef': k &= ~t.mask({**next(p for p in t.parts if p['n'] == q), 'pose': None}, 3) if q[0] not in 'e' and q not in ('c1', 'c1cap', 'c5', 'c6', 'c5cap', 'c6cap', 'f1', 'f1cap') else True
    k[245:492, 60:178] = False; k[232:492, 414:] = False; k[372:492, 355:] = False; k[432:, :216] = False; k[482:] = False
    w = np.s_[208:484, 146:444]
    t.a[w][..., :3] = near(t.a[w][..., :3], k[w]) if 0 else smooth(t.a[w][..., :3], k[w], 60); t.a[w][..., 3] = 255
    # The frame printed round the edge runs on behind the tubes: the right half's top left corner has it whole.
    front = t.flat([(148, 212), (441, 214), (437, 474), (148, 484)], 293, 270)
    t.a = keep
    t.carton('box', [147, 212, 440, 484], 150, {'front': front, 'l': np.full((270, 60, 3), (163, 112, 100), np.float32), 'r': np.full((270, 60, 3), (163, 112, 100), np.float32)}, text=[(0, 0, 293, 270)], back='#c79f8e', edge=(1.5, 1.5), round=2, side='#c49c8a', gloss=.12)


@spec(5, 'Benefit Cosmetics', view=[.24, .3], q=78)
def beneville(t):
    F, G = 542, ['#eeeeee', None]
    s = []
    can(t, 'setter', (488, 1, 45), (490, 0, 46.5), (622, 0, 46.5), (628, 3, 44), text=[(4, 498, 43, 612, 'd')], ends=['#f58fbd', None]); can(t, 'setterneck', (456, 5, 44), (458, 3, 45.5), (488, 3, 45.5), ends=G); can(t, 'setterhead', (414, 14, 34), (417, 10, 38), (457, 4, 42), ends=G)
    can(t, 'bounce', (550, 59, 87), (553, 57.5, 88), (616, 57.5, 88), (625, 63, 83), text=[(64, 566, 82, 612, 'd')], gloss=.15); can(t, 'bouncecap', (481, 69, 77), (484, 63, 83), (491, 59, 87), (498, 58, 88), (546, 58, 88), (549, 60, 86), gloss=.15)
    can(t, 'bang', (435, 528, 550), (437, 527, 551), (564, 529, 551), (569, 532, 548), text=[(531, 440, 549, 548, 'd')], ends=['#222222', None], gloss=.15)
    can(t, 'bangcap', (362, 539, 541), (368, 533, 546), (376, 528, 549), (435, 530, 548), gloss=.15)
    can(t, 'tint', (506, 564, 592), (508, 563, 594), (561, 563, 594), (565, 566, 591), text=[(565, 514, 592, 560, 'd')], ends=['#5c0f24', None], gloss=.2); can(t, 'tintcap', (461, 565, 592), (463, 563, 594), (506, 563, 594), ends=['#e9e8df', None])
    can(t, 'brow', (459, 607, 629), (463, 603, 634), (475, 604, 634), (520, 608, 630), (553, 609, 629), (560, 605, 633), (565, 604, 634), text=[(610, 472, 628, 550, 'd')], ends=['#cfd1d4', None], gloss=.25)
    can(t, 'browcap', (390, 616, 621), (393, 614, 623), (399, 615, 622), (403, 613, 624), (406, 611, 627), (430, 609, 629), (456, 605, 632), (459, 606, 631), ends=['#e0e1e3', None], gloss=.25)
    t.stand(['setter', 'setterneck', 'setterhead', 'bounce', 'bouncecap'], 628, F, 270); t.stand(['bang', 'bangcap', 'tint', 'tintcap', 'brow', 'browcap'], 567, F, 90)
    # The third small box lost its lower half to the cut-out: its own pink runs on.
    a = t.a; a[565:628, 346:404][a[565:628, 346:404, 3] < 250] = (247, 176, 172, 255)
    for n, q, w, h, z, c in (('hoola', [(188, 566), (249, 563), (249, 627), (188, 627)], 62, 62, 270, '#7a1f42'), ('crystal', [(265, 562), (328, 561), (328, 627), (265, 627)], 64, 64, 270, '#c79ae0'), ('shell', [(348, 562), (402, 560), (402, 625), (348, 625)], 62, 64, 270, '#f3dd7e'), ('cookie', [(435, 483), (512, 482), (508, 565), (436, 560)], 76, 80, 60, '#f0c1bc')):
        f = t.flat(q, w * 2, h * 2); k = 1 - z / (2.75 * 631); x = 320 + (q[0][0] - 320) * k
        t.carton(n, [x, F - h * k, x + w * k, F], 22 * k, {'front': f}, z=z, edge=(.6, .6), back=c, side=c, round=1)
        t.parts[-1]['walls'] = {}
    keep = t.a.copy(); k = t.a[..., 3] > 235; k[408:, :48] = False; k[476:, 40:92] = False; k[470:, 430:] = False; k[545:] = False
    front = [(62, 187), (493, 193), (493, 534), (62, 545)]
    w = np.s_[180:560, 60:495]; t.a[w][..., :3] = near(t.a[w][..., :3], k[w])
    # Behind the pieces: the arches to the other side of the door.
    t.a[470:540, 432:492, :3] = t.a[474:544, 128:188][:, ::-1, :3]
    t.a[w][..., 3] = 255
    f = t.flat(front, 431, 355)
    lw = np.full((355, 60, 3), (226, 40, 150), np.float32); lw[76:235] = t.flat([(21, 266), (61, 266), (61, 415), (21, 412)], 60, 159); lw[235:] = np.median(lw[180:232, 25:35], (0, 1))
    t.a = keep
    q = t.carton('case', [62, 188, 493, 542], 150, {'front': f, 'l': lw, 'r': lw[:, ::-1], 't': np.full((40, 431, 3), (240, 62, 165), np.float32)}, text=[(0, 0, 431, 355)], back='#e23a9c', edge=(3, 3), side='#e23a9c', gloss=.05)
    q.pop('box'); q['outline'] = sum(map(list, soft(62, 188, 493, 632, 84)), []); q['outline'] = sum(([x, min(y, 542)] for x, y in zip(q['outline'][::2], q['outline'][1::2])), [])
    q['outline'] = sum(map(list, [(493, 542), (62, 542)] + [(x, y) for x, y in soft(62, 188, 493, 632, 84, 14)[28:]]), [])
    arc = lambda l, r, u, z, d: [v for a in np.linspace(180, 360, 30) for v in ((l + r) / 2 + (r - l) / 2 * np.cos(np.radians(a)), d + (d - u) * np.sin(np.radians(a)), z)]
    for n, l, r, u, z in (('near', 201, 339, 10, -40), ('far', 175, 310, 20, -115)):
        c = [l, 192, z, l, 165, z] + arc(l + 1, r - 6, u, z, 150) + [r, 165, z, r, 192, z]
        t.part(n, cord=c, thick=[9.5, 9.5], inset=1, under=['near'] if n == 'far' else [], side='#d93a9c', gloss=.05)


@spec(4, 'Beauty Finds by ULTA Beauty', view=[.08, .36], q=84)
def ulta(t):
    F = 226
    at = lambda foot: (foot - F) * 2.75
    def put(foot, *names, z=None): t.stand(list(names), foot, F, at(foot) if z is None else z)
    G = ['#eeeeee', None]
    can(t, 'aboutcap', (230, 11, 28), (232, 9, 30), (251, 9, 30), (253, 11, 28), ends=['#d99a95', None], gloss=.15); can(t, 'about', (253, 10, 29), (255, 9, 30), (297, 11, 31), (304, 14, 28), gloss=.12)
    can(t, 'divi', (218, 74, 103, .6, .8), (221, 72, 106, .6, .8), (262, 74, 106, .6, .8), (265, 77, 103, .6, .8), over='#d8f0dc', ends=['#dff3e2', None]); can(t, 'divineck', (207, 82, 94), (219, 82, 95), ends=['#d8efdd', None]); can(t, 'divibulb', (196, 86, 90), (199, 84, 92), (207, 84, 93))
    can(t, 'ordinarycap', (164, 31, 46), (166, 30, 47), (182, 30, 47), ends=['#9b9698', None]); can(t, 'ordinary', (182, 32, 46), (188, 29, 49), (196, 22, 56), (203, 20, 59), (260, 21, 60), (269, 26, 56), over='#e4e6e6', under=['aboutcap', 'about', 'divi'], fill='h')
    can(t, 'dezi', (168, 54, 79), (170, 53, 80), (236, 55, 80), (241, 58, 78), under=['ordinary', 'divi', 'divibulb', 'divineck'], fill='h', over='#cfe6e4'); can(t, 'dezicap', (141, 56, 76), (144, 53, 79), (168, 53, 80), over='#e2e5e7', ends=['#eceeef', None])
    rod(t, 'roller', (6, 142), (11, 246), 5.5, z=0, under=['aboutcap', 'about', 'ordinary'], fill='v')
    rod(t, 'amika', (99, 126), (102.5, 231), 14, z=0, under=['divi', 'divibulb', 'divineck', 'dezi'], fill='h'); rod(t, 'amikacap', (98, 96), (99, 127), 13.5, z=0, ends=['#f6f6f6', None])
    can(t, 'kenra', (170, 119, 144), (173, 118, 146), (246, 118, 146), (252, 122, 142), text=[(122, 178, 146, 246, 'v')], gloss=.1); can(t, 'kenracap', (144, 121, 141), (147, 118, 144), (171, 118, 145), over='#d9dcdf', ends=['#e4e6e8', None])
    heel = spread((222, 212), (231, 226), (236, 238), (231, 246), (228, 249), (222, 262), (219, 285), (214, 300), (200, 303), (192, 297), (198, 288), (206, 275), (209, 255), (213, 236), n=4)
    t.part('heel', outline=sum(map(list, heel), []), deep=16, puff=2.4, inset=1, gloss=.2); t.part('spike', cord=[230, 246, -8, 229, 270, -8, 227, 294, -8], thick=[1.6, 1.6], inset=0, side='#d9b98f')
    can(t, 'opicap', (169, 290, 299), (171, 288, 301), (205, 287, 302), ends=['#23222c', None], gloss=.15); can(t, 'opi', (204, 286, 303), (208, 282, 307), (228, 284, 306), (236, 289, 301), gloss=.25, text=[(284, 209, 306, 224, 'd')])
    t.part('nails', outline=[302, 148, 356, 144, 355, 217, 304, 223], deep=10, edge=[1, 1], inset=1, under=['opi', 'opicap'], side='#f3c6cb', back='#f6d2d6')
    can(t, 'lift', (150, 366, 376), (152, 365, 377), (184, 365, 377), (216, 365.5, 376), (220, 367, 374)); can(t, 'lash', (135, 381, 391), (137, 380, 392), (203, 380, 392), ends=['#e2a6a3', None])
    can(t, 'pump', (137, 393, 419), (142, 391.5, 421), (202, 391.5, 421), gloss=.15, under=['lash']); can(t, 'pumpneck', (118, 400, 414), (122, 396, 418), (138, 395, 418), ends=G)
    t.part('spout', outline=sum(map(list, spread((399, 107), (408, 104), (425, 107), (430, 112), (418, 114), (415, 120), (403, 120), n=4)), []), z=4, deep=9, puff=2.2, inset=1)
    can(t, 'neomfoot', (290, 532, 546), (314, 532, 546), over='#f6f3ee', ends=G); can(t, 'neom', (195, 520, 558.5, .03), (200, 521, 558, .06), (225, 523, 555, .45), (260, 525, 551, .8), (292, 527, 548), text=[(526, 204, 553, 288, 'd')]); can(t, 'tint', (314, 532, 547), (343, 532, 546), (346, 534, 544), gloss=.2)
    can(t, 'glow', (258, 548, 578, .04), (264, 549, 577, .08), (285, 550, 575, .5), (314, 552, 571), under=['neom', 'neomfoot', 'tint'], fill='h'); can(t, 'glowcap', (313, 552, 571), (315, 551.5, 571), (333, 552, 569), (336, 555, 566), ends=['#f39a35', None])
    can(t, 'oilcap', (214, 588, 604), (217, 586, 606), (238, 588, 604), ends=['#2f8f98', None]); can(t, 'oil', (238, 587, 606, .8, .5), (246, 577, 612, .7, .5), (291, 576, 612, .7, .5), (297, 580, 609, .7, .5), gloss=.15, text=[(578, 250, 611, 295, 'h')])
    can(t, 'mary', (207, 616, 632), (213, 609, 638), (255, 609, 638), (265, 614, 634), text=[(609, 220, 639, 258, 'v')], gloss=.15, under=['oil']); can(t, 'marycap', (191, 616, 632), (193, 614, 634), (208, 615, 633), ends=['#2c2a2c', None])
    can(t, 'lola', (170, 568, 592), (173, 566, 594), (229, 566, 593), (234, 570, 590), text=[(568, 190, 592, 228, 'v')], under=['oil', 'oilcap'], fill='h'); can(t, 'lolacap', (133, 577, 586), (136, 574, 589), (158, 573, 589), (159, 571, 590), (171, 570, 590), gloss=.1)
    t.part('sachet', outline=[501, 116, 560, 115, 565, 201, 505, 206], deep=16, puff=4, inset=1, under=['neom', 'lola', 'lolacap'], fill='h', side='#c9b8dd', back='#cfc0e2')
    t.part('mask', outline=[403, 66, 506, 70, 505, 190, 402, 192], deep=5, edge=[1.5, 1.5], inset=1, under=['pump', 'pumpneck', 'spout', 'sachet'], fill='h', side='#ee8f86', back='#f3a096')
    rod(t, 'brow', (357, 269), (280, 262), 5.5, z=0, ends=['#eeeeee', '#b9524d']); rod(t, 'brush', (262, 239), (382, 256), 3, 6.5, z=0); t.part('hair', outline=sum(map(list, spread((382, 246), (390, 247), (394, 254), (394, 261), (384, 260), (380, 254), n=4)), []), deep=10, puff=2, inset=1, gloss=0)
    rod(t, 'milani', (293, 298), (348, 295), 9, z=0, gloss=.15); rod(t, 'milanicap', (348, 295), (394, 293), 9.5, z=0, gloss=.25, ends=['#b99557', '#c9a565'])
    rod(t, 'blue', (508, 279), (423, 271), 24, 16, z=0, flat=.1, stops=((.1, 23.5), (.6, 19))); rod(t, 'bluecap', (423, 271), (400, 270), 15.5, z=0, ends=['#6d93e6', '#6d93e6'])
    for n, q in (('rael', [(376, 203), (446, 193), (499, 244), (424, 256)]), ('rael2', [(395, 191), (467, 177), (515, 230), (440, 247)]), ('rael3', [(420, 190), (478, 172), (524, 214), (470, 220)])):
        s = 1 / np.sin(.36); g = max(y for _, y in q)
        p = t.part(n, outline=sum(map(list, q), []), deep=4, edge=[1, 1], inset=1, under=[v for v in ('rael', 'rael2') if v < n], fill='near')
        # Lying on the floor: as long as it is, laid down about its near edge.
        i, x, y, w, h = t.rects[p['pic']]; p['outline'] = [v if j % 2 == 0 else g + (v - g) * s for j, v in enumerate(p['outline'])]; t.rects[p['pic']] = (i, x, g + (y - g) * s, w, h * s)
        lift = {'rael': 8, 'rael2': 5, 'rael3': 2}[n]; p.update(own=True, pose=[400, g, 0, -np.pi / 2, 0, 0]); t.stand([n], g, F - lift, at(g)); p['z'] = p['pose'][2]
    put(304, 'about', 'aboutcap'); put(266, 'divi', 'divineck', 'divibulb'); put(269, 'ordinary', 'ordinarycap'); put(241, 'dezi', 'dezicap'); put(247, 'roller'); put(231, 'amika', 'amikacap', z=26); put(252, 'kenra', 'kenracap')
    put(303, 'heel', 'spike'); put(236, 'opi', 'opicap', z=34); put(222, 'nails', z=16); put(220, 'lift', z=14); put(203, 'lash', z=-6); put(203, 'pump', 'pumpneck', 'spout', z=-14)
    put(345, 'neom', 'neomfoot', 'tint'); put(336, 'glow', 'glowcap'); put(297, 'oil', 'oilcap'); put(265, 'mary', 'marycap'); put(234, 'lola', 'lolacap'); put(204, 'sachet', z=-40); put(191, 'mask', z=-60)
    put(274, 'brow'); put(262, 'brush', 'hair'); put(308, 'milani', 'milanicap'); put(303, 'blue', 'bluecap')
    # The box: two halves that open like a book. Where the pieces stand before it the paper's own pattern runs on.
    a = t.a; left, right = a[28:226, 131:267, :3].copy(), None
    a[140:256, 116:150, :3] = a[60:176, 160:194, :3]; a[205:226, 215:238, :3] = a[185:206, 165:188, :3]
    f1 = t.flat([(133, 29), (266, 28), (266, 225), (134, 225)], 136, 198)
    a[132:214, 281:397, :3] = a[40:122, 135:251, :3]; a[132:214, 281:397, 3] = 255; a[100:155, 281:300, :3] = a[60:115, 340:359, :3]
    f2 = t.flat([(283, 19), (393, 13), (393, 197), (283, 211)], 120, 196)
    gap = np.full((198, 30, 3), (92, 26, 52), np.float32); top = f1[8:68]
    t.carton('half', [131, 28, 267, 226], 84, {'front': f1, 't': top, 'l': f1[:, :60], 'r': gap}, text=[(0, 0, 136, 198)], back='#f6dbe1', edge=(.8, .8), side='#f3d3db')
    t.carton('other', [274, 28, 394, 226], 84, {'front': f2, 't': top, 'r': f1[:, 60:120], 'l': gap}, text=[(0, 0, 120, 196)], back='#f6dbe1', edge=(.8, .8), side='#f3d3db', z=-4, pose=[274, 226, -4, 0, .16, 0])
    t.part('label', box=[235, 105, 297, 152, .6], z=4, deep=3, edge=[.5, 0], inset=1, side='#c2185b')
