"""What each makeup item is made of, in the pixels of its photo. The number is its place in the list."""
SPECS = {}


def spec(i, brand, **o):
    return lambda f: SPECS.__setitem__(i, (brand, f, o))


@spec(0, 'NYX Professional Makeup')
def nyx(t):
    t.part('barrel', rows=[(60, .8, 42), (63, .3, 42.4), (560, .3, 42.4), (633, .3, 42.4), (638, 2, 40), (639.5, 6, 36)], clean='v', text=[(0, 64, 43, 587)], ends=[None, '#161616'], gloss=.25)
    t.part('wood', rows=[(28, 12.4, 30.6), (61, 1, 42)])
    t.part('lead', rows=[(.5, 19, 25), (2.5, 17.4, 26.2), (28.5, 12.2, 30.8)], ends=['#3a3a3a', None])
