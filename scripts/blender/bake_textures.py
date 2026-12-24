"""
Bakes the game's tileable surface textures in Blender (5.1+).

Every surface is modelled as real geometry (displaced bricks, planks, grass blades, straw...) that wraps around at
the tile edges, then photographed straight down with an orthographic camera. Two images come out per surface:
  public/tex/<name>.webp    colour with baked ambient occlusion
  public/tex/<name>-n.webp  tangent-space normal map (OpenGL, +Y up: what three.js expects)

Run everything:   blender -b -P scripts/blender/bake_textures.py
Run some:         blender -b -P scripts/blender/bake_textures.py -- brick thatch
Through the MCP:  runpy.run_path(".../bake_textures.py", init_globals={"ONLY": ["brick"]})

It works in its own temporary scene, so running it from an open Blender session leaves the open file's scene alone.
"""

import os
import sys
import tempfile

import bpy
import numpy as np

try:
    ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
except NameError:
    ROOT = os.getcwd()
OUT = os.path.join(ROOT, "public", "tex")
RENDER = 1024  # rendered size; averaged down 2x for clean edges
SAMPLES = 24
PAD = 0.12  # how far the geometry continues past the tile edge, so occlusion wraps too

# ------------------------------------------------------------------ periodic noise (x, y in tile units, period 1)


def smooth(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def vnoise(x, y, px, py, seed):
    """Value noise on a px * py lattice that repeats every tile."""
    tab = np.random.default_rng(seed).random((py, px))
    fx, fy = x * px, y * py
    xi, yi = np.floor(fx).astype(int), np.floor(fy).astype(int)
    u, v = fx - xi, fy - yi
    u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
    a, b = tab[yi % py, xi % px], tab[yi % py, (xi + 1) % px]
    c, d = tab[(yi + 1) % py, xi % px], tab[(yi + 1) % py, (xi + 1) % px]
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v


def fbm(x, y, px, py=None, seed=0, octaves=4):
    py = py or px
    out, amp, norm = 0, 0.5, 0
    for i in range(octaves):
        out = out + amp * vnoise(x, y, px << i, py << i, seed + i * 31)
        norm += amp
        amp *= 0.5
    return out / norm


def worley(x, y, p, seed):
    """Distance to the nearest and second nearest feature point, and the nearest one's random id."""
    rng = np.random.default_rng(seed)
    jx, jy, ids = rng.random((p, p)), rng.random((p, p)), rng.random((p, p))
    fx, fy = x * p, y * p
    cx, cy = np.floor(fx).astype(int), np.floor(fy).astype(int)
    f1 = np.full(x.shape, 9.0)
    f2 = np.full(x.shape, 9.0)
    idn = np.zeros(x.shape)
    for oy in (-1, 0, 1):
        for ox in (-1, 0, 1):
            gx, gy = cx + ox, cy + oy
            d = np.hypot(gx + jx[gy % p, gx % p] - fx, gy + jy[gy % p, gx % p] - fy)
            near = d < f1
            f2 = np.where(near, f1, np.minimum(f2, d))
            idn = np.where(near, ids[gy % p, gx % p], idn)
            f1 = np.where(near, d, f1)
    return f1, f2, idn


def rgb(h):
    """Hex colour -> linear RGB."""
    c = np.array([int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def mix(a, b, t):
    t = np.asarray(t)[..., None]
    return a * (1 - t) + b * t


def pillow(d, width):
    """Rounded edge profile: 0 at the edge, 1 once `width` inside."""
    t = np.clip(d / width, 0, 1)
    return np.sqrt(np.clip(1 - (1 - t) ** 2, 0, 1))


# ------------------------------------------------------------------ surfaces made from a height field


def courses(x, y, rows, splits, gap, seed, ratio=1.0):
    """
    Lays blocks in horizontal courses. `splits(row)` gives the joint positions in [0, 1).
    Returns distance to the block's edge (tile units, minus the joint), a random value per block, and the
    position inside the block from its centre (fractions, -0.5..0.5).
    """
    fy = (y % 1) * rows
    row = np.floor(fy).astype(int) % rows
    vy = fy - np.floor(fy)
    edge, rand, ux = np.zeros(x.shape), np.zeros(x.shape), np.zeros(x.shape)
    rng = np.random.default_rng(seed)
    for r in range(rows):
        s = np.sort(np.array(splits(r)) % 1)
        ids = rng.random(len(s))
        m = row == r
        xx = x[m] % 1
        k = np.searchsorted(s, xx, side="right") - 1
        left = np.where(k < 0, s[-1] - 1, s[k])
        right = np.where(k < 0, s[0], np.append(s[1:], s[0] + 1)[k])
        dx = np.minimum(xx - left, right - xx)
        dy = np.minimum(vy[m], 1 - vy[m]) / rows * ratio
        # rounded corners: inside a small radius measure from the corner's circle
        rad = 0.012
        cx, cy = np.clip(rad + gap - dx, 0, None), np.clip(rad + gap - dy, 0, None)
        edge[m] = np.where((cx > 0) & (cy > 0), rad - np.hypot(cx, cy), np.minimum(dx, dy) - gap)
        rand[m] = ids[k % len(s)]
        ux[m] = (xx - left) / (right - left) - 0.5
    return edge, rand, ux, vy - 0.5


def sand(x, y):
    warp = fbm(x, y, 3, seed=2) * 0.45
    ripple = 0.5 + 0.5 * np.sin((y * 11 + warp * 11 + 0.4 * np.sin(x * 2 * np.pi)) * 2 * np.pi)
    ripple = ripple * smooth(0.42, 0.72, fbm(x, y, 3, seed=9))  # only in patches, the rest is smooth
    lumps = fbm(x, y, 7, seed=4)
    grit = vnoise(x, y, 220, 220, 6)
    h = 0.005 * ripple + 0.022 * lumps + 0.0026 * grit
    c = mix(rgb("#e6dccb"), rgb("#fffaf0"), smooth(0.2, 0.85, 0.2 * ripple + 0.75 * lumps))
    c = c * (0.90 + 0.16 * grit)[..., None]
    # Pebbles and shell chips, half buried.
    f1, _, idn = worley(x, y, 17, 12)
    size = 0.08 + 0.16 * ((idn * 7.3) % 1)
    keep = idn > 0.84
    dome = np.where(keep, np.sqrt(np.clip(1 - (f1 / size) ** 2, 0, 1)), 0)
    h = h + dome * size / 17 * 0.55
    pebble = np.where(((idn * 31.7) % 1)[..., None] > 0.4, rgb("#ffffff"), rgb("#a8988a"))
    return h, np.where((dome > 0)[..., None], pebble, c)


def rock(x, y):
    """Weathered boulder: broad chipped faces that meet in worn grooves, strata and fine pitting."""
    wx = x + 0.10 * (fbm(x, y, 4, seed=1) - 0.5)
    wy = y + 0.10 * (fbm(x, y, 4, seed=2) - 0.5)
    f1, f2, idn = worley(wx, wy, 4, 21)
    g1, g2, idm = worley(wx, wy, 9, 22)
    n = fbm(x, y, 5, seed=5, octaves=7)
    face = smooth(0.0, 0.45, f2 - f1)
    chip = smooth(0.0, 0.4, g2 - g1) * (idm > 0.45)
    strata = fbm(x, y, 2, 14, seed=44, octaves=3)
    h = 0.050 * face * (0.4 + 0.6 * idn) + 0.012 * chip + 0.055 * n + 0.016 * strata
    c = mix(rgb("#b4afa6"), rgb("#f4f0e8"), smooth(0.25, 0.75, 0.6 * n + 0.2 * idn + 0.2 * strata))
    c = c * (0.84 + 0.16 * face)[..., None]
    speck = vnoise(x, y, 180, 180, 61)
    return h, c * (0.90 + 0.14 * speck)[..., None]


def brick(x, y):
    """Balinese temple brick: thin courses, tight joints, worn edges, the odd mossy or burnt one."""
    rows = 10
    rng = np.random.default_rng(3)
    jit = rng.random((rows, 3)) * 0.03
    e, r, ux, uy = courses(x, y, rows, lambda i: [(k + 0.5 * (i % 2)) / 3 + jit[i, k] for k in range(3)], 0.004, 5)
    e = e + 0.006 * (fbm(x, y, 24, seed=8) - 0.5)
    body = pillow(e, 0.014)
    wear = fbm(x, y, 18, seed=14, octaves=5)
    h = 0.030 * body * (0.8 + 0.35 * r) + 0.010 * wear
    h = h - 0.012 * smooth(0.66, 0.78, fbm(x, y, 14, seed=33)) * (body > 0.5)  # chipped spots
    c = mix(rgb("#a8462c"), rgb("#d77a4e"), r)
    c = np.where((r > 0.86)[..., None], rgb("#7c3527"), c)
    c = c * (0.82 + 0.34 * wear)[..., None]
    c = mix(c, rgb("#eda273"), 0.35 * smooth(0.9, 0.3, body) * (e > 0))  # sun-bleached worn edges
    mortar = mix(rgb("#8d7a63"), rgb("#b5a183"), wear)
    c = np.where((e <= 0)[..., None], mortar, c)
    moss = smooth(0.6, 0.72, fbm(x, y, 5, seed=41, octaves=5)) * smooth(0.9, 0.2, body)
    return h, mix(c, rgb("#6d7f3d"), moss * 0.75)


def stone(x, y):
    """Andesite ashlar: big cut blocks of uneven width with chisel marks and pits."""
    sp = [[0.0, 0.42], [0.2, 0.55, 0.86], [0.08, 0.62], [0.32, 0.7, 0.97]]
    e, r, ux, uy = courses(x, y, 4, lambda i: sp[i], 0.006, 17)
    e = e + 0.010 * (fbm(x, y, 16, seed=3) - 0.5)
    body = pillow(e, 0.028)
    n = fbm(x, y, 12, seed=6, octaves=5)
    chisel = vnoise(x + 0.35 * y, y, 70, 14, 19)
    pits = smooth(0.70, 0.82, vnoise(x, y, 64, 64, 23))
    h = 0.040 * body * (0.85 + 0.25 * r) + 0.010 * n + 0.005 * chisel - 0.006 * pits
    c = mix(rgb("#8f8b80"), rgb("#c4bdac"), 0.6 * r + 0.4 * n)
    c = c * (0.88 + 0.16 * chisel)[..., None] * (1 - 0.3 * pits)[..., None]
    c = mix(c, rgb("#ddd6c4"), 0.4 * smooth(1.0, 0.4, body))
    c = np.where((e <= 0)[..., None], rgb("#5d594f"), c)
    moss = smooth(0.56, 0.7, fbm(x, y, 4, seed=52, octaves=5)) * smooth(1.0, 0.3, body)
    return h, mix(c, rgb("#71833f"), moss * 0.8)


def planks(x, y):
    """Four weathered boards running along u, with grain, knots, butt joints and nail heads."""
    rows = 4
    sp = [[0.1], [0.62], [0.33], [0.87]]
    e, r, ux, uy = courses(x, y, rows, lambda i: sp[i], 0.004, 8)
    row = np.floor((y % 1) * rows)
    e = e + 0.004 * (fbm(x, y, 12, 24, seed=3) - 0.5)
    body = pillow(e, 0.016)
    # Grain: long contour lines that swirl around a knot or two.
    flow = fbm(x, y, 3, 16, seed=60, octaves=4) * 5 + uy * 1.6 + row * 0.37
    for kx, ky, s in ((0.36, 0.125, 0.9), (0.80, 0.63, 1.0), (0.12, 0.88, 0.7)):
        dx = (x - kx + 0.5) % 1 - 0.5
        dy = (y - ky + 0.5) % 1 - 0.5
        flow = flow + s * 2.2 * np.exp(-((dx / 0.055) ** 2 + (dy / 0.026) ** 2))
    g = 0.5 + 0.5 * np.sin(flow * 2 * np.pi * 1.6)
    fine = vnoise(x, y, 18, 260, 71)
    h = 0.026 * body * (0.8 + 0.4 * r) + 0.0055 * g * body + 0.0030 * fine
    c = mix(rgb("#8d5730"), rgb("#c48b54"), 0.55 * r + 0.45 * fbm(x, y, 4, 12, seed=77))
    c = c * (0.70 + 0.30 * g)[..., None] * (0.88 + 0.16 * fine)[..., None]
    c = mix(c, rgb("#e0b581"), 0.35 * smooth(1.0, 0.35, body) * (e > 0))
    for jx, jr in zip((s[0] for s in sp), range(rows)):
        for off in (-0.035, 0.035):
            for v in (0.28, 0.72):
                d = np.hypot((x - jx - off + 0.5) % 1 - 0.5, (y - (jr + v) / rows + 0.5) % 1 - 0.5)
                nail = np.sqrt(np.clip(1 - (d / 0.0095) ** 2, 0, 1))
                h = h + 0.008 * nail
                c = np.where((nail > 0)[..., None], rgb("#4b4744"), c)
                c = c * (1 - 0.35 * smooth(0.02, 0.0095, d) * (nail == 0))[..., None]
    return h, np.where((e <= 0)[..., None], rgb("#2e1a0d"), c)


def rooftile(x, y):
    """Overlapping terracotta tiles with rounded feet (v runs up the roof)."""
    rows, cols = 6, 5
    c = np.zeros(x.shape + (3,))
    best = np.full(x.shape, -9.0)
    ids = np.random.default_rng(6).random((rows, cols))
    base = np.floor(y * rows).astype(int)
    for up in (0, 1):  # a tile hangs down over the course below it
        r = base + up
        fx = x * cols + 0.5 * (r % 2)
        k = np.floor(fx).astype(int)
        u = fx - k - 0.5
        v = y * rows - r  # 0 at the course line, negative on the overhang
        foot = -0.52 + 0.34 * (np.abs(u) * 2) ** 2.6
        inside = (v > foot) & (np.abs(u) < 0.475)
        curve = np.sqrt(np.clip(1 - (u * 1.7) ** 2, 0, 1))
        lip = pillow(v - foot, 0.16)
        hh = 0.030 * curve + 0.030 * (1 - (v + 0.5) * 0.62) - 0.012 * (1 - lip)
        col = mix(rgb("#b04a2e"), rgb("#e07c50"), ids[r % rows, k % cols])
        col = mix(col, rgb("#f2a77a"), 0.4 * (1 - lip))
        take = inside & (hh > best)
        best = np.where(take, hh, best)
        c = np.where(take[..., None], col, c)
    n = fbm(x, y, 20, seed=9, octaves=4)
    empty = best < -1
    h = np.where(empty, 0.0, best) + 0.005 * n
    c = np.where(empty[..., None], rgb("#4a1d12"), c * (0.82 + 0.32 * n)[..., None])
    moss = smooth(0.62, 0.74, fbm(x, y, 5, seed=91, octaves=5))
    return h, mix(c, rgb("#76803c"), moss * 0.5)


def bark(x, y):
    """Coconut trunk: uneven ring scars where old leaves fell off, with fine vertical cracks (v runs up the trunk)."""
    rows = 6
    wob = 0.035 * (fbm(x, y, 3, seed=2) - 0.5) + 0.012 * (fbm(x, y, 14, seed=4) - 0.5)
    v = (y + wob) * rows
    row = np.floor(v).astype(int) % rows
    f = v - np.floor(v)
    tone = np.random.default_rng(12).random(rows)[row]
    lip = smooth(0.0, 0.16, f) * smooth(1.0, 0.80, f)  # each ring swells between two scars
    fibre = vnoise(x, y, 110, 14, 31)
    crack = smooth(0.72, 0.95, vnoise(x, y, 64, 11, 33)) * lip
    n = fbm(x, y, 9, seed=8, octaves=5)
    h = 0.026 * lip + 0.006 * fibre + 0.012 * n - 0.012 * crack
    c = mix(rgb("#8a7862"), rgb("#b9a88d"), 0.5 * tone + 0.5 * n)
    c = c * (0.62 + 0.38 * lip)[..., None] * (0.86 + 0.2 * fibre)[..., None] * (1 - 0.35 * crack)[..., None]
    lichen = smooth(0.6, 0.72, fbm(x, y, 6, seed=51, octaves=5))
    return h, mix(c, rgb("#a9b08f"), lichen * 0.45)


def limestone(x, y):
    """Pale dressed stone for the lettering: soft clouds, faint bedding and small open pores."""
    n = fbm(x, y, 4, seed=5, octaves=7)
    bed = fbm(x, y, 2, 18, seed=9, octaves=3)
    f1, _, idn = worley(x, y, 46, 14)
    size = 0.10 + 0.24 * ((idn * 7.1) % 1)
    pore = np.where(idn > 0.72, np.sqrt(np.clip(1 - (f1 / size) ** 2, 0, 1)), 0)
    grit = vnoise(x, y, 190, 190, 3)
    h = 0.016 * n + 0.006 * bed + 0.0016 * grit - 0.006 * pore
    c = mix(rgb("#e9e0cf"), rgb("#ffffff"), smooth(0.25, 0.7, 0.7 * n + 0.3 * bed))
    return h, c * (0.95 + 0.06 * grit)[..., None] * (1 - 0.16 * pore)[..., None]


def paint(x, y):
    """Old marine paint on steel: brush marks, chips that show rust, and rust running down from them (v is up)."""
    n = fbm(x, y, 5, seed=3, octaves=6)
    brush = vnoise(x, y, 120, 10, 7)
    spots = fbm(x, y, 9, seed=21, octaves=6)
    chip = smooth(0.655, 0.675, spots)
    rim = smooth(0.625, 0.655, spots) * (1 - chip)
    # Each chip bleeds downwards: sample the chips a little higher up, fading with the distance.
    run = np.zeros_like(x)
    wob = 0.006 * (vnoise(x, y, 8, 12, 5) - 0.5)
    for k in range(1, 15):
        up = fbm((x + wob) % 1, (y + k * 0.013) % 1, 9, seed=21, octaves=6)
        run = np.maximum(run, smooth(0.655, 0.69, up) * (1 - k / 15))
    run = run * (0.45 + 0.55 * vnoise(x, y, 70, 3, 9)) * (1 - chip)
    h = 0.004 * brush + 0.008 * n - 0.006 * chip + 0.002 * rim
    c = mix(rgb("#dcdcda"), rgb("#ffffff"), 0.6 * n + 0.4 * brush)
    c = mix(c, rgb("#a8602f"), 0.75 * run)
    rust = mix(rgb("#5e3220"), rgb("#9a5228"), fbm(x, y, 40, seed=8))
    return h, mix(c, rust, chip)


def carving(x, y):
    """Balinese relief in grey paras stone: a lotus between two mirrored leaf scrolls, framed by rows of beads."""
    u, v = np.abs(x % 1 - 0.5), y % 1
    h = 0.006 * fbm(x, y, 14, seed=4, octaves=5)
    dx, dy = u - 0.285, v - 0.47
    r, th = np.hypot(dx, dy), np.arctan2(dy, dx)
    # Leaf tongues flaring out around the curl.
    lobe = np.abs(np.cos(3.5 * th + 0.5))
    reach = 0.185 + 0.11 * lobe**0.55
    leaf = pillow(reach - r, 0.05) * (0.78 + 0.22 * np.cos(24.5 * th + 3.5) ** 2)
    h = np.maximum(h, 0.026 * leaf)
    # The curl itself: a raised spiral.
    coil = (0.5 + 0.5 * np.cos(2 * np.pi * r / 0.082 - th)) ** 0.6
    h = np.maximum(h, (0.02 + 0.026 * coil) * smooth(0.185, 0.16, r))
    h = np.maximum(h, 0.052 * pillow(0.034 - r, 0.034))
    # Lotus in the middle, outer petals behind the inner ones.
    for k, (angle, length, width) in enumerate([(66, 0.2, 0.05), (40, 0.25, 0.052), (17, 0.3, 0.05), (0, 0.36, 0.046)]):
        a = np.radians(angle)
        along = u * np.sin(a) + (v - 0.27) * np.cos(a)
        across = u * np.cos(a) - (v - 0.27) * np.sin(a)
        taper = width * np.sqrt(np.clip(np.sin(np.pi * np.clip(along / length, 0, 1) ** 0.8), 0, 1))
        petal = pillow(taper - np.abs(across), 0.02) * (along > 0) * (along < length)
        crease = 1 - 0.25 * np.exp(-((across / 0.006) ** 2))
        h = np.where(petal > 0, (0.034 + 0.007 * k) * (0.45 + 0.55 * petal) * crease, h)
    # Frame: a fillet and a string of beads along the top and the bottom.
    edge = np.minimum(v, 1 - v)
    h = np.where(edge < 0.125, 0.034 * pillow(np.minimum(edge, 0.125 - edge) + 0.004, 0.012), h)
    bu = ((x * 12) % 1 - 0.5) / 12
    bead = np.sqrt(np.clip(1 - (bu**2 + (edge - 0.062) ** 2) / 0.034**2, 0, 1))
    h = np.where((edge > 0.024) & (edge < 0.1), 0.01 + 0.036 * bead, h)
    wear = fbm(x, y, 9, seed=12, octaves=6)
    h = h + 0.003 * wear
    c = mix(rgb("#857c6b"), rgb("#e6dcc6"), smooth(0.004, 0.042, h)) * (0.84 + 0.3 * wear)[..., None]
    moss = smooth(0.52, 0.68, fbm(x, y, 5, seed=27, octaves=5)) * smooth(0.034, 0.008, h)
    return h, mix(c, rgb("#66743f"), moss * 0.7)


def paintwood(x, y):
    """Painted boards (along u) after years at sea: brush marks, paint lost along the seams and the grain. White paint, tinted by the game."""
    rows = 4
    sp = [[0.22], [0.71], [0.05], [0.52]]
    e, r, ux, uy = courses(x, y, rows, lambda i: sp[i], 0.0022, 18)
    row = np.floor((y % 1) * rows)
    body = pillow(e + 0.003 * (fbm(x, y, 12, 24, seed=3) - 0.5), 0.011)
    flow = fbm(x, y, 3, 16, seed=61, octaves=4) * 5 + uy * 1.5 + row * 0.41
    g = 0.5 + 0.5 * np.sin(flow * 2 * np.pi * 1.5)
    fine = vnoise(x, y, 16, 240, 72)
    brush = vnoise(x, y, 9, 150, 7)
    # Paint lets go first along the seams, then in long flakes.
    wear = 0.62 * fbm(x, y, 5, 20, seed=21, octaves=5) + 0.38 * fbm(x, y, 8, seed=29, octaves=5) + 0.17 * smooth(0.02, 0.0, e) + 0.03 * g
    chip = smooth(0.625, 0.645, wear)
    rim = smooth(0.59, 0.625, wear) * (1 - chip)
    h = 0.015 * body + 0.0022 * g * (0.4 + chip) + 0.0016 * fine + 0.0012 * brush + 0.0034 * (1 - chip) + 0.0012 * rim
    paint_c = mix(rgb("#d6d4cd"), rgb("#ffffff"), 0.45 * fbm(x, y, 4, seed=5, octaves=6) + 0.3 * brush + 0.25 * r)
    paint_c = paint_c * (1 - 0.16 * smooth(0.5, 0.75, fbm(x, y, 3, 9, seed=88, octaves=5)))[..., None]
    wood = mix(rgb("#7a4c2a"), rgb("#bd8a56"), 0.6 * g + 0.4 * fine)
    c = mix(paint_c, wood, chip)
    return h, np.where((e <= 0)[..., None], rgb("#4a3828"), c)


def bamboo(x, y):
    """Bamboo culm: v runs along it, two joints per tile, with fibres, a waxy ring under each joint and dark mildew."""
    f = (y * 2) % 1
    seg = np.floor(y * 2).astype(int) % 2
    d = np.minimum(f, 1 - f)
    ridge = np.exp(-((d - 0.018) ** 2) / 0.00012)
    groove = np.exp(-(d**2) / 0.00005)
    fibre = vnoise(x, y, 80, 3, 31)
    n = fbm(x, y, 5, seed=8, octaves=5)
    h = 0.012 * ridge - 0.008 * groove + 0.0022 * fibre + 0.003 * n
    tone = np.array([0.35, 0.75])[seg]
    c = mix(rgb("#b98f48"), rgb("#ecd596"), 0.35 * tone + 0.4 * n + 0.25 * fibre)
    c = mix(c, rgb("#9aa257"), 0.35 * smooth(0.52, 0.7, fbm(x, y, 3, 2, seed=44)))
    c = mix(c, rgb("#f1e8cc"), 0.5 * smooth(0.13, 0.04, 1 - f) * smooth(0.0, 0.03, 1 - f))
    c = mix(c, rgb("#5a3d1c"), np.clip(0.85 * groove + 0.3 * ridge, 0, 1))
    mildew = smooth(0.58, 0.7, fbm(x, y, 14, 5, seed=52, octaves=5))
    return h, mix(c, rgb("#4e3f27"), 0.5 * mildew)


def whaleskin(x, y):
    """Old whale skin (u around, v along): clouds, fine creases, long scars, rake marks and colonies of barnacles."""
    n = fbm(x, y, 4, seed=5, octaves=7)
    crease = fbm(x, y, 40, 8, seed=9, octaves=4)
    h = 0.006 * n + 0.007 * crease
    c = mix(rgb("#aeb4b8"), rgb("#ffffff"), smooth(0.3, 0.7, n)) * (0.82 + 0.34 * crease * fbm(x, y, 9, seed=33, octaves=5) * 2)[..., None]
    rng = np.random.default_rng(40)
    scars = np.zeros(x.shape)
    for i in range(34):
        cx, cy, ln, a = rng.random(), rng.random(), rng.uniform(0.05, 0.26), rng.uniform(0, np.pi)
        w, bow = rng.uniform(0.0012, 0.003), rng.uniform(-0.8, 0.8)
        dx, dy = (x - cx + 0.5) % 1 - 0.5, (y - cy + 0.5) % 1 - 0.5
        s, t = dx * np.cos(a) + dy * np.sin(a), -dx * np.sin(a) + dy * np.cos(a)
        t = t - bow * s * s
        for k in range(3 if i % 5 == 0 else 1):
            scars = np.maximum(scars, np.exp(-(((t - k * 0.012) / w) ** 2)) * smooth(ln / 2, ln / 2 - 0.03, np.abs(s)) * rng.uniform(0.4, 1))
    h = h - 0.002 * scars
    c = mix(c, rgb("#ffffff"), 0.8 * scars) * (1 + 0.45 * scars)[..., None]
    # Pale rings where barnacles sat, and patches where they still do.
    f1, _, idn = worley(x, y, 11, 14)
    ring = np.exp(-(((f1 - 0.2 - 0.12 * idn) / 0.05) ** 2)) * (idn > 0.72)
    c = c * (1 + 0.1 * ring * n)[..., None]
    b1, _, bid = worley(x, y, 44, 15)
    colony = smooth(0.62, 0.68, fbm(x, y, 5, seed=63, octaves=4))
    on = colony * (bid > 0.25)
    cone = np.clip(1 - b1 / 0.46, 0, 1)
    hole = smooth(0.16, 0.08, b1)
    h = h + on * (0.02 * np.sqrt(cone) - 0.012 * hole)
    shell = mix(rgb("#b9b29f"), rgb("#fffdf0"), cone) * (1 - 0.65 * hole)[..., None]
    return h, mix(c, shell, on * smooth(0.0, 0.12, cone))


def sailcloth(x, y):
    """Coarse woven sail: thread by thread, two sewn seams, creases and salt stains. Near white, tinted by the game."""
    T = 72
    u, v = x * T, y * T
    over = (np.floor(u) + np.floor(v)) % 2
    pu, pv = np.abs(np.sin(np.pi * u)), np.abs(np.sin(np.pi * v))
    weave = np.where(over > 0, pu * (0.6 + 0.4 * pv), pv * (0.6 + 0.4 * pu))
    slub = vnoise(x, y, T, 7, 3) * 0.5 + vnoise(x, y, 7, T, 4) * 0.5
    n = fbm(x, y, 3, seed=5, octaves=5)
    fold = np.abs(fbm(x, y, 5, 3, seed=17, octaves=4) - 0.5)
    d = np.abs((x * 2) % 1 - 0.5) / 2
    seam = smooth(0.02, 0.016, d)
    stitch = seam * (np.abs(d - 0.011) < 0.0026) * (np.sin(y * 2 * np.pi * 36) > -0.2)
    h = 0.0034 * weave + 0.03 * n + 0.012 * smooth(0, 0.09, fold) + 0.004 * seam - 0.003 * stitch
    c = mix(rgb("#cfc6b2"), rgb("#ffffff"), 0.55 * smooth(0.25, 0.75, n) + 0.45 * slub)
    c = c * (0.74 + 0.26 * weave)[..., None] * (0.86 + 0.14 * smooth(0, 0.07, fold))[..., None] * (1 - 0.12 * seam - 0.35 * stitch)[..., None]
    stain = fbm(x, y, 4, seed=71, octaves=5)
    edge = np.exp(-(((stain - 0.57) / 0.012) ** 2))
    return h, mix(c, rgb("#a98d5e"), 0.22 * smooth(0.55, 0.62, stain) + 0.25 * edge)


def iron(x, y):
    """Forged iron: hammer marks, pits and rust that starts in the hollows."""
    f1, _, idn = worley(x, y, 9, 4)
    n = fbm(x, y, 6, seed=3, octaves=6)
    grit = vnoise(x, y, 150, 150, 6)
    pit = smooth(0.66, 0.74, fbm(x, y, 34, seed=12, octaves=3))
    h = 0.02 * f1 * f1 + 0.008 * n + 0.0014 * grit - 0.006 * pit
    c = mix(rgb("#3c3f45"), rgb("#7b7f86"), 0.55 * smooth(0.2, 0.8, f1) + 0.3 * idn + 0.15 * grit)
    rust = smooth(0.5, 0.62, n + 0.12 * pit)
    c = mix(c, mix(rgb("#4a2c1e"), rgb("#85502f"), fbm(x, y, 30, seed=8)), 0.6 * rust)
    return h, c * (1 - 0.45 * pit)[..., None]


# ------------------------------------------------------------------ surfaces made from scattered strands


def strands(px, py, z0, z1, length, width, angle, col_root, col_tip, bend, seed):
    """Tapered three-segment ribbons, duplicated across the tile edges. Returns verts, quads, colours."""
    n = len(px)
    rng = np.random.default_rng(seed)
    t = np.array([0.0, 0.35, 0.7, 1.0])
    taper = np.array([0.75, 1.0, 0.7, 0.08])
    d = np.stack([np.cos(angle), np.sin(angle)], -1)
    side = np.stack([-d[:, 1], d[:, 0]], -1)
    roll = rng.uniform(-0.6, 0.6, n)
    vs, cs = [], []
    for ti, w in zip(t, taper):
        mid = np.stack([px, py], -1) + d * (length * ti)[:, None] + side * (bend * ti * ti)[:, None]
        z = z0 + (z1 - z0) * np.sin(ti * np.pi * 0.62) / np.sin(np.pi * 0.62 * 0.8)
        for s in (-1, 0, 1):
            off = side * (s * width * w / 2)[:, None]
            crease = -abs(s) * width * w * 0.32 + s * width * w * 0.3 * roll
            vs.append(np.concatenate([mid + off, (z + crease)[:, None]], -1))
            cs.append(col_root * (1 - ti) + col_tip * ti)
    v = np.stack(vs, 1)
    c = np.stack(cs, 1)
    q = []
    for i in range(3):
        for j in range(2):
            a = i * 3 + j
            q.append([a, a + 3, a + 4, a + 1])
    q = np.array(q)
    allv, allc, allq, off = [], [], [], 0
    for ox in (-1, 0, 1):
        for oy in (-1, 0, 1):
            m = v + np.array([ox, oy, 0.0])
            lo, hi = m[..., :2].min(1), m[..., :2].max(1)
            keep = ((hi > -PAD) & (lo < 1 + PAD)).all(-1)
            k = int(keep.sum())
            allv.append(m[keep].reshape(-1, 3))
            allc.append(c[keep].reshape(-1, 3))
            allq.append((np.arange(k)[:, None, None] * 12 + q[None] + off).reshape(-1, 4))
            off += k * 12
    return np.concatenate(allv), np.concatenate(allq), np.concatenate(allc)


def grass():
    rng = np.random.default_rng(7)
    n = 4200
    x, y = rng.random(n), rng.random(n)
    clump = fbm(x, y, 5, seed=3)
    ang = vnoise(x, y, 4, 4, 9) * 2 * np.pi * 1.4 + rng.normal(0, 0.75, n)
    ln = rng.uniform(0.05, 0.10, n) * (0.75 + 0.6 * clump)
    tone = np.clip(0.55 * clump + 0.45 * rng.random(n), 0, 1)
    root = mix(rgb("#8f9f84"), rgb("#b3c2a2"), tone)
    tip = mix(rgb("#d6e2c0"), rgb("#ffffee"), tone)
    z = 0.02 + 0.05 * rng.random(n) + 0.03 * clump
    return strands(x, y, z * 0.2, z, ln, rng.uniform(0.013, 0.022, n), ang, root, tip, rng.normal(0, 0.02, n), 5), rgb("#7f8f76")


def thatch():
    rng = np.random.default_rng(11)
    rows, per = 4, 1500
    xs, ys, zs, ln, tone = [], [], [], [], []
    for r in range(rows):
        xs.append(rng.random(per))
        ys.append((r + 1 + rng.normal(0, 0.05, per)) / rows)
        zs.append(rng.random(per) * 0.035)
        ln.append(rng.uniform(0.30, 0.40, per) + 0.03 * np.sin(xs[-1] * 2 * np.pi * 3 + r))
        tone.append(np.clip(0.6 * vnoise(xs[-1], ys[-1] % 1, 14, 4, 5) + 0.4 * rng.random(per), 0, 1))
    x, y, z, ln, tone = map(np.concatenate, (xs, ys, zs, ln, tone))
    ang = -np.pi / 2 + rng.normal(0, 0.055, len(x))
    root = mix(rgb("#7d5526"), rgb("#a87a3c"), tone)
    tip = mix(rgb("#c79a52"), rgb("#f3d68f"), tone)
    # Each course lies on top of the one below it: the tips end high, the roots are buried.
    parts = strands(x, y, z * 0.3, 0.05 + z, ln, rng.uniform(0.007, 0.012, len(x)), ang, root, tip, rng.normal(0, 0.012, len(x)), 13)
    return parts, rgb("#5d3d1b")


# ------------------------------------------------------------------ Blender side

# name: (builder, AO distance, AO strength, neutral) - neutral textures multiply the game's vertex colours, so they
# are normalised to a light average; the others carry the surface's full colour.
SURFACES = {
    "grass": (grass, 0.06, 0.6, 0.86),
    "sand": (sand, 0.05, 0.7, 0.90),
    "rock": (rock, 0.08, 0.8, 0.84),
    "brick": (brick, 0.04, 0.8, None),
    "stone": (stone, 0.06, 0.8, None),
    "planks": (planks, 0.04, 0.8, None),
    "thatch": (thatch, 0.06, 0.85, None),
    "rooftile": (rooftile, 0.06, 0.8, None),
    "bark": (bark, 0.05, 0.8, None),
    "limestone": (limestone, 0.04, 0.6, 0.94),
    "paint": (paint, 0.03, 0.5, None),
    "carving": (carving, 0.05, 0.85, None),
    "paintwood": (paintwood, 0.03, 0.7, None),
    "bamboo": (bamboo, 0.04, 0.6, None),
    "whaleskin": (whaleskin, 0.04, 0.8, 0.84),
    "sailcloth": (sailcloth, 0.03, 0.4, 0.88),
    "iron": (iron, 0.04, 0.7, None),
}

# Soft or very busy surfaces: a half-size normal map looks the same and downloads four times faster.
SMALL_NORMALS = {"grass", "sand", "thatch", "rooftile", "limestone", "paintwood", "bamboo", "whaleskin", "sailcloth", "iron"}


def make_mesh(name, verts, quads, colors):
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(verts))
    me.vertices.foreach_set("co", np.asarray(verts, np.float32).ravel())
    me.loops.add(quads.size)
    me.loops.foreach_set("vertex_index", np.asarray(quads, np.int32).ravel())
    me.polygons.add(len(quads))
    me.polygons.foreach_set("loop_start", np.arange(0, quads.size, 4, dtype=np.int32))
    me.update(calc_edges=True)
    me.shade_smooth()
    attr = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    attr.data.foreach_set("color", np.concatenate([colors, np.ones((len(colors), 1))], -1).astype(np.float32).ravel())
    return bpy.data.objects.new(name, me)


def field_mesh(name, fn, n=760):
    pad = int(n * PAD)
    k = np.arange(-pad, n + pad + 1) / n
    x, y = np.meshgrid(k, k)
    h, c = fn(x, y)
    w = len(k)
    idx = np.arange(w * w).reshape(w, w)
    quads = np.stack([idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]], -1).reshape(-1, 4)
    return make_mesh(name, np.stack([x, y, h], -1).reshape(-1, 3), quads, c.reshape(-1, 3))


def emission_material(name, kind, ao_dist=0.05, ao_amount=0.8):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(emit.outputs[0], out.inputs[0])
    if kind == "normal":
        geo = nt.nodes.new("ShaderNodeNewGeometry")
        ma = nt.nodes.new("ShaderNodeVectorMath")
        ma.operation = "MULTIPLY_ADD"
        ma.inputs[1].default_value = ma.inputs[2].default_value = (0.5, 0.5, 0.5)
        nt.links.new(geo.outputs["Normal"], ma.inputs[0])
        nt.links.new(ma.outputs[0], emit.inputs["Color"])
        return mat
    col = nt.nodes.new("ShaderNodeVertexColor")
    col.layer_name = "Col"
    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 16
    ao.inputs["Distance"].default_value = ao_dist
    dim = nt.nodes.new("ShaderNodeMapRange")
    dim.inputs["To Min"].default_value = 1 - ao_amount
    scale = nt.nodes.new("ShaderNodeVectorMath")
    scale.operation = "SCALE"
    nt.links.new(ao.outputs["AO"], dim.inputs["Value"])
    nt.links.new(col.outputs["Color"], scale.inputs[0])
    nt.links.new(dim.outputs[0], scale.inputs["Scale"])
    nt.links.new(scale.outputs[0], emit.inputs["Color"])
    return mat


def blur_wrap(a, radius):
    """Box blur that wraps around the tile edges (three passes, close to a gaussian)."""
    for axis in (0, 1):
        for _ in range(3):
            k = 2 * radius + 1
            ext = np.concatenate([np.take(a, range(-radius - 1, 0), axis), a, np.take(a, range(radius), axis)], axis)
            cs = np.cumsum(ext, axis)
            a = (np.take(cs, range(k, cs.shape[axis]), axis) - np.take(cs, range(cs.shape[axis] - k), axis)) / k
    return a


def render_pixels(scene, path, view):
    scene.view_settings.view_transform = view
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True, scene=scene.name)
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = "Non-Color"  # read the stored values as they are
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    px = px.reshape(h, w, 4)[..., :3]
    return px.reshape(h // 2, 2, w // 2, 2, 3).mean((1, 3))


def save_webp(name, px, quality):
    h, w = px.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(np.concatenate([np.clip(px, 0, 1), np.ones((h, w, 1))], -1).astype(np.float32).ravel())
    path = os.path.join(OUT, name + ".webp")
    img.file_format = "WEBP"
    img.filepath_raw = path
    img.save(filepath=path, quality=quality)
    bpy.data.images.remove(img)
    return os.path.getsize(path)


def bake(name):
    builder, ao_dist, ao_amount, neutral = SURFACES[name]
    scene = bpy.data.scenes.new("TextureBake")
    made = []
    try:
        if builder in (grass, thatch):
            (v, q, c), floor = builder()
            g = np.array([[-1, -1, 0], [2, -1, 0], [2, 2, 0], [-1, 2, 0]], float)
            objs = [make_mesh(name, v, q, c), make_mesh(name + "-floor", g, np.array([[0, 1, 2, 3]]), np.tile(floor, (4, 1)))]
        else:
            objs = [field_mesh(name, builder)]
        cam = bpy.data.objects.new("BakeCam", bpy.data.cameras.new("BakeCam"))
        cam.data.type = "ORTHO"
        cam.data.ortho_scale = 1
        cam.location = (0.5, 0.5, 5)
        made = [*objs, cam]
        for o in made:
            scene.collection.objects.link(o)
        scene.camera = cam
        scene.render.engine = "CYCLES"
        scene.cycles.samples = SAMPLES
        scene.cycles.use_denoising = False
        scene.cycles.max_bounces = 0
        scene.cycles.pixel_filter_type = "BOX"
        scene.cycles.filter_width = 1.0
        scene.render.resolution_x = scene.render.resolution_y = RENDER
        scene.render.resolution_percentage = 100
        scene.render.image_settings.file_format = "PNG"
        scene.render.image_settings.color_mode = "RGB"
        scene.render.image_settings.color_depth = "16"
        tmp = tempfile.gettempdir()
        sizes = []
        for kind, view in (("color", "Standard"), ("normal", "Raw")):
            mat = emission_material(f"Bake-{kind}", kind, ao_dist, ao_amount)
            for o in objs:
                o.data.materials.clear()
                o.data.materials.append(mat)
            px = render_pixels(scene, os.path.join(tmp, f"bake-{name}-{kind}.png"), view)
            if kind == "color":
                if neutral:
                    px = px * (neutral / px.mean())
                sizes.append(save_webp(name, px, 74))
            else:
                nrm = px * 2 - 1
                if builder in (grass, thatch):
                    # Blades leaning the same way tilt whole patches, which would light up as blotches: keep the detail only.
                    nrm[..., :2] -= blur_wrap(nrm[..., :2], 24)
                if name in SMALL_NORMALS:
                    nrm = nrm.reshape(nrm.shape[0] // 2, 2, nrm.shape[1] // 2, 2, 3).mean((1, 3))
                nrm[..., 2] = np.maximum(nrm[..., 2], 0.25)  # no grazing normals: they alias in the distance
                nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True)
                sizes.append(save_webp(name + "-n", nrm * 0.5 + 0.5, 66))
            bpy.data.materials.remove(mat)
        return sizes
    finally:
        for o in made:
            data = o.data
            bpy.data.objects.remove(o)
            (bpy.data.cameras if isinstance(data, bpy.types.Camera) else bpy.data.meshes).remove(data)
        bpy.data.scenes.remove(scene)


def main(names):
    os.makedirs(OUT, exist_ok=True)
    return {n: bake(n) for n in names}


_argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
BAKED = main(globals().get("ONLY") or _argv or list(SURFACES))
print("baked (bytes: colour, normal):", BAKED)
