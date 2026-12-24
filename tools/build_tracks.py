#!/usr/bin/env python3
"""Bake game/data/<track>.js from public survey data. Run once; the game ships the result.

Usage: build_tracks.py <racetrack-database dir> <f1-circuits dir> <tile cache dir> [plot.png]

Sources
  Monza, Spa   github.com/TUMFTM/racetrack-database   centreline and widths   LGPL-3.0
  Singapore    github.com/bacinger/f1-circuits        centreline              MIT
  Heights      AWS Terrain Tiles (terrarium, zoom 14)
Axes in the output: x = east, z = south, y = up, metres. That keeps three.js unmirrored.
"""
import json, math, os, sys, urllib.request
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter1d, gaussian_filter, map_coordinates
from scipy.sparse import coo_matrix, identity
from scipy.sparse.linalg import spsolve
from scipy.spatial import cKDTree

R = 6371008.8
GRASS, GRAVEL, TARMAC = 0, 1, 2
STEP = 4.0

TRACKS = {
    'monza': dict(csv='Monza', geo='it-1922', reverse=False, length=5793, half=(5.6, 7.2), widen=1.25, smooth=2.6, hsmooth=130,
                  inside=9, straight=11, outside=60, corner=GRAVEL),
    'spa': dict(csv='Spa', geo='be-1925', reverse=False, length=7004, half=(5.6, 8.0), widen=1.25, smooth=2.6, hsmooth=70, dip=(894, 1500, 27),
                inside=9, straight=11, outside=56, corner=GRAVEL,
                keep=[(6540, 7004, -1, 27), (0, 330, -1, 27)],  # the pit lane needs its own room here
                paved=[(150, 440)]),  # La Source: tarmac run-off, as in reality
    'singapore': dict(csv=None, geo='sg-2008', reverse=True, length=4927, half=(5.8, 5.8), widen=1, smooth=3.2, hsmooth=150, flat=.12,
                      inside=1.6, straight=2.2, outside=7, corner=TARMAC),
}


def project(lonlat, origin):
    return np.c_[np.radians(lonlat[:, 0] - origin[0]) * R * math.cos(math.radians(origin[1])), np.radians(lonlat[:, 1] - origin[1]) * R]


def resample(p, step=None, n=None, *extra):
    q = np.vstack([p, p[:1]])
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]
    n = n or int(round(s[-1] / step))
    t = np.arange(n) * s[-1] / n
    out = np.c_[np.interp(t, s, q[:, 0]), np.interp(t, s, q[:, 1])]
    return (out, s[-1], *[np.interp(t, s, np.r_[e, e[0]]) for e in extra])


def catmull(p, per=24):
    """Centripetal Catmull-Rom through sparse points, closed."""
    out, n = [], len(p)
    for i in range(n):
        a, b, c, d = p[i - 1], p[i], p[(i + 1) % n], p[(i + 2) % n]
        t = [0]
        for u, v in ((a, b), (b, c), (c, d)):
            t.append(t[-1] + max(np.hypot(*(v - u)), 1e-6) ** .5)
        for k in range(per):
            x = t[1] + (t[2] - t[1]) * k / per
            A1 = (t[1] - x) / (t[1] - t[0]) * a + (x - t[0]) / (t[1] - t[0]) * b
            A2 = (t[2] - x) / (t[2] - t[1]) * b + (x - t[1]) / (t[2] - t[1]) * c
            A3 = (t[3] - x) / (t[3] - t[2]) * c + (x - t[2]) / (t[3] - t[2]) * d
            B1 = (t[2] - x) / (t[2] - t[0]) * A1 + (x - t[0]) / (t[2] - t[0]) * A2
            B2 = (t[3] - x) / (t[3] - t[1]) * A2 + (x - t[1]) / (t[3] - t[1]) * A3
            out.append((t[2] - x) / (t[2] - t[1]) * B1 + (x - t[1]) / (t[2] - t[1]) * B2)
    return np.array(out)


def align(p, ref):
    """Rigid fit of a survey in unknown local axes onto the geographic outline."""
    q, tree = p - p.mean(0) + ref.mean(0), cKDTree(ref)
    for _ in range(60):
        m = ref[tree.query(q)[1]]
        a, b = q - q.mean(0), m - m.mean(0)
        u, _, vt = np.linalg.svd(a.T @ b)
        rot = (vt.T @ np.diag([1, np.sign(np.linalg.det(vt.T @ u.T))]) @ u.T)
        q = a @ rot.T + m.mean(0)
    return q, np.sqrt(((q - ref[tree.query(q)[1]]) ** 2).sum(1)).mean()


class Heights:
    def __init__(self, cache, z=14):
        self.cache, self.z, self.t = cache, z, {}

    def tile(self, x, y):
        if (x, y) not in self.t:
            f = os.path.join(self.cache, f'{self.z}_{x}_{y}.png')
            if not os.path.exists(f):
                urllib.request.urlretrieve(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{self.z}/{x}/{y}.png', f)
            a = np.asarray(Image.open(f).convert('RGB')).astype(float)
            self.t[x, y] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
        return self.t[x, y]

    def at(self, p, origin):
        lon = origin[0] + np.degrees(p[:, 0] / (R * math.cos(math.radians(origin[1]))))
        lat = np.radians(origin[1] + np.degrees(p[:, 1] / R))
        n = 2 ** self.z * 256
        px, py = (lon + 180) / 360 * n - .5, (1 - np.arcsinh(np.tan(lat)) / math.pi) / 2 * n - .5
        x0, y0 = int(px.min() // 256), int(py.min() // 256)
        x1, y1 = int((px.max() + 1) // 256), int((py.max() + 1) // 256)
        big = np.block([[self.tile(x, y) for x in range(x0, x1 + 1)] for y in range(y0, y1 + 1)])
        return map_coordinates(big, [py - y0 * 256, px - x0 * 256], order=1, mode='nearest')


def frame(p):
    d = (np.roll(p, -1, 0) - np.roll(p, 1, 0))
    t = d / np.hypot(*d.T)[:, None]
    return t, np.c_[-t[:, 1], t[:, 0]]  # tangent, left normal (x east, y north)


def curvature(p, ds):
    a, b = (np.roll(p, -1, 0) - np.roll(p, 1, 0)) / (2 * ds), (np.roll(p, -1, 0) - 2 * p + np.roll(p, 1, 0)) / ds ** 2
    return (a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]) / np.hypot(*a.T) ** 3  # + = turning left


def racing_line(p, half, ds, rounds=8):
    """Path of least curvature between the edges.

    Curvature is linear in the sideways shifts once normals and spacing are frozen, so solve that
    bounded least-squares problem (active set on a banded system), refresh normals, and repeat.
    """
    n, i = len(p), np.arange(len(p))
    _, nl = frame(p)
    lim = half - 1.1
    a = np.zeros(n)
    for r in range(rounds):
        q = p + nl * a[:, None]
        h2 = np.hypot(*(np.roll(q, -1, 0) - q).T); h1 = np.roll(h2, 1)
        _, nq = frame(q)
        cn, cc, cp = 2 / (h2 * (h1 + h2)), -2 / (h1 * h2), 2 / (h1 * (h1 + h2))
        dot = lambda off: (nq * nl[(i + off) % n]).sum(1)
        wt = np.sqrt((h1 + h2) / 2)
        A = coo_matrix((np.r_[cn * dot(1) * wt, cc * dot(0) * wt, cp * dot(-1) * wt], (np.r_[i, i, i], np.r_[(i + 1) % n, i, (i - 1) % n])), shape=(n, n)).tocsc()
        b = -(cn * (nq * p[(i + 1) % n]).sum(1) + cc * (nq * p).sum(1) + cp * (nq * p[(i - 1) % n]).sum(1)) * wt
        H = (A.T @ A + identity(n) * 1e-9).tocsc(); g = A.T @ b
        new, held = np.clip(a, -lim, lim), np.zeros(n, int)
        for _ in range(80):
            free = np.flatnonzero(held == 0)
            x = held * lim
            x[free] = spsolve(H[free][:, free], g[free] - H[free] @ x)
            grad = H @ x - g
            over = (held == 0) & (np.abs(x) > lim + 1e-6)
            let_go = (held != 0) & (grad * held > 1e-12)
            if not over.any() and not let_go.any():
                break
            held = np.where(over, np.sign(x).astype(int), np.where(let_go, 0, held))
        a = a + (np.clip(x, -lim, lim) - a) * (1 if r == 0 else .7)
    return np.clip(gaussian_filter1d(a, .8, mode='wrap'), -lim, lim)


def clearance(p, nl, half, side, want, ds):
    """How far the barrier can stand from the centreline before it runs into another piece of track."""
    n, tree = len(p), cKDTree(p)
    out = np.empty(n)
    for i in range(n):
        o = half[i] + .8
        while o < want[i]:
            near = tree.query(p[i] + side * nl[i] * (o + 1) * 1.0)[1]
            gap = abs((near - i + n // 2) % n - n // 2) * ds
            if gap > 25 + 2.2 * o:
                # stop well short of half way
                o = max(half[i] + 1.2, min(o, np.hypot(*(p[near] - p[i])) / 2 - 1.5))
                break
            o += 1
        out[i] = min(o, want[i])
    return out


def build(name, cfg, tum, geo, heights):
    g = np.array(json.load(open(f'{geo}/circuits/{cfg["geo"]}.geojson'))['features'][0]['geometry']['coordinates'])[:, :2]
    if np.allclose(g[0], g[-1]):
        g = g[:-1]
    origin = g.mean(0)
    ref = project(g, origin)
    if cfg['reverse']:
        ref = np.roll(ref[::-1], 1, 0)
    start = ref[0]
    dense, _ = resample(ref, 1.0)
    if cfg['csv']:
        t = np.loadtxt(f'{tum}/tracks/{cfg["csv"]}.csv', delimiter=',')
        p, err = align(t[:, :2], dense)
        half = np.clip((t[:, 2] + t[:, 3]) / 2 * cfg['widen'], *cfg['half'])
        mid = (t[:, 3] - t[:, 2]) / 2
        p = p + frame(p)[1] * mid[:, None]
        p, L, half = resample(p, 1.0, None, half)
    else:
        p, L = resample(catmull(ref), 1.0)
        half, err = np.full(len(p), cfg['half'][0]), 0
    p = np.c_[gaussian_filter1d(p[:, 0], cfg['smooth'] * 2.0, mode='wrap'), gaussian_filter1d(p[:, 1], cfg['smooth'] * 2.0, mode='wrap')]
    p *= cfg['length'] / (np.hypot(*(np.roll(p, -1, 0) - p).T).sum())
    k0 = -int(np.argmin(np.hypot(*(p - start * cfg['length'] / L).T)))  # start line where the outline says it is
    half = np.roll(np.interp(np.linspace(0, 1, len(p), endpoint=False), np.linspace(0, 1, len(half), endpoint=False), half), k0)
    p = np.roll(p, k0, 0)
    p, L, half = resample(p, STEP, None, half)
    half = gaussian_filter1d(half, 8, mode='wrap')
    n, ds = len(p), L / len(p)
    k = curvature(p, ds)
    _, nl = frame(p)

    h = heights.at(p, origin)
    raw = h
    h = gaussian_filter1d(raw, cfg['hsmooth'] / ds, mode='wrap')
    if 'dip' in cfg:  # keep the sharp drop and climb where it is the point of the place (Eau Rouge)
        a, b, sig = cfg['dip']
        s = np.arange(n) * ds
        w = gaussian_filter1d(((s > a) & (s < b)).astype(float), 60 / ds, mode='wrap')
        h = h * (1 - w) + gaussian_filter1d(raw, sig / ds, mode='wrap') * w
    # city height data sees rooftops, not the street
    h = h.mean() + (h - h.mean()) * cfg.get('flat', 1)
    base = h.min()
    h -= base

    line = racing_line(p, half, ds)
    kl = curvature(p + nl * line[:, None], ds)

    # run-off: wide outside fast corners, tight inside, scaled by how sharp the bend is
    ks = gaussian_filter1d(k, 10 / ds, mode='wrap')
    bend = np.clip(np.abs(ks) * 90, 0, 1)
    walls, kinds, kerbs = [], [], []
    for side in (1, -1):
        out = bend * (np.sign(ks) == -side)
        # the danger zone starts at the corner and carries on past the exit
        spread = np.max([np.roll(out, j) for j in range(-int(16 / ds), int(56 / ds))], axis=0)
        inn = bend * (np.sign(ks) == side)
        inn = np.max([np.roll(inn, j) for j in range(-int(12 / ds), int(12 / ds))], axis=0)
        want = half + cfg['straight'] + (cfg['outside'] - cfg['straight']) * spread + (cfg['inside'] - cfg['straight']) * inn * (1 - spread)
        for a, b, sd, most in cfg.get('keep', []):
            if sd == side:
                on = (np.arange(n) * ds >= a) & (np.arange(n) * ds <= b)
                want = np.where(on, np.minimum(want, most), want)
        want = gaussian_filter1d(want, (20 if name != 'singapore' else 14) / ds, mode='wrap')
        # never past the centre of the bend
        lim = np.where(k * side > 1e-4, .80 / np.maximum(k * side, 1e-4), 1e9)
        lim = np.min([np.roll(lim, j) for j in range(-4, 5)], axis=0)
        want = np.maximum(half + 1.0, np.minimum(want, lim))
        w = clearance(p, nl, half, side, want, ds)
        w = np.min([np.roll(w, j) for j in range(-3, 4)], axis=0)
        w = np.maximum(gaussian_filter1d(w, 2.5, mode='wrap'), half + 1.0)
        walls.append(w)
        kind = np.where((spread > .25) | (inn > .6), cfg['corner'] if name != 'singapore' else TARMAC, GRASS if name != 'singapore' else TARMAC)
        for a, b in cfg.get('paved', []):
            kind[(np.arange(n) * ds >= a) & (np.arange(n) * ds <= b)] = TARMAC
        kinds.append(kind)
        # kerbs where the racing line comes close to this edge near a bend
        near = (half - side * line < 2.0) & (np.max([np.roll(np.abs(ks), j) for j in range(-10, 11)], axis=0) > 1 / 420)
        near = np.max([np.roll(near, j) for j in range(-3, 4)], axis=0)
        kerbs.append(near.astype(int))

    # ground around the circuit
    lo, hi = p.min(0) - 420, p.max(0) + 420
    cell = 40.0
    nx, ny = int((hi[0] - lo[0]) // cell) + 1, int((hi[1] - lo[1]) // cell) + 1
    gx, gy = np.meshgrid(lo[0] + np.arange(nx) * cell, hi[1] - np.arange(ny) * cell)
    gh = heights.at(np.c_[gx.ravel(), gy.ravel()], origin).reshape(ny, nx) - base
    gh = gaussian_filter(gh, 1.6) if 'flat' not in cfg else np.full_like(gh, -.4)

    rnd = lambda a, d=2: [round(float(v), d) for v in a]
    data = dict(id=name, length=round(L, 3), n=n, x=rnd(p[:, 0]), z=rnd(-p[:, 1]), h=rnd(h), half=rnd(half), line=rnd(line),
                wallL=rnd(walls[0], 1), wallR=rnd(walls[1], 1), sideL=''.join(map(str, kinds[0])), sideR=''.join(map(str, kinds[1])),
                kerbL=''.join(map(str, kerbs[0])), kerbR=''.join(map(str, kerbs[1])),
                ground=dict(x=round(lo[0], 1), z=round(-hi[1], 1), cell=cell, nx=nx, nz=ny, h=rnd(gh.ravel(), 1)))
    info = f'{name}: L={L:.1f} n={n} align={err:.2f} m, half {half.min():.1f}-{half.max():.1f}, height range {np.ptp(h):.1f} m, max slope {np.abs(np.gradient(h, ds)).max():.3f}, min radius {1/np.abs(k).max():.1f}, line min radius {1/np.abs(kl).max():.1f}, wall gap {min((w-half).min() for w in walls):.1f}, vertical g at 80 m/s {(gaussian_filter1d(np.gradient(np.gradient(h, ds), ds), 1)*6400/9.81).min():.2f}..{(gaussian_filter1d(np.gradient(np.gradient(h, ds), ds), 1)*6400/9.81).max():.2f}'
    return data, info, (p, nl, half, line, walls, kl, h, ds)


def corners(kl, ds):
    k = gaussian_filter1d(kl, 8 / ds, mode='wrap')
    out = []
    for i in range(len(k)):
        w = [abs(k[(i + j) % len(k)]) for j in range(-8, 9)]
        if abs(k[i]) == max(w) and abs(k[i]) > 1 / 330:
            out.append((round(i * ds), round(1 / k[i])))
    return out


if __name__ == '__main__':
    tum, geo, cache = sys.argv[1:4]
    here = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'game', 'data')
    plots = []
    from concurrent.futures import ProcessPoolExecutor
    with ProcessPoolExecutor() as ex:
        jobs = {name: ex.submit(build, name, cfg, tum, geo, Heights(cache)) for name, cfg in TRACKS.items()}
    for name, job in jobs.items():
        data, info, extra = job.result()
        print(info)
        print('   corners (s, radius, + = left):', corners(extra[5], extra[7]))
        with open(os.path.join(here, f'{name}.js'), 'w') as f:
            f.write('// Baked by tools/build_tracks.py. Sources and licences: game/data/README.md\n')
            f.write('(globalThis.TRACK_DATA ??= {}).%s = %s;\n' % (name, json.dumps(data, separators=(',', ':'))))
        plots.append((name, extra))
    if len(sys.argv) > 4:
        import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
        fig, ax = plt.subplots(2, 3, figsize=(27, 17), gridspec_kw=dict(height_ratios=[4, 1]))
        for i, (name, (p, nl, half, line, walls, kl, h, ds)) in enumerate(plots):
            a = ax[0, i]; c = lambda q: np.vstack([q, q[:1]])
            for sgn in (1, -1): a.plot(*c(p + sgn * nl * half[:, None]).T, 'k', lw=.7)
            a.plot(*c(p + nl * line[:, None]).T, 'r', lw=.9); a.plot(*c(p + nl * walls[0][:, None]).T, 'b', lw=.6); a.plot(*c(p - nl * walls[1][:, None]).T, 'g', lw=.6)
            for s, r in corners(kl, ds): q = p[int(s / ds) % len(p)]; a.text(*q, str(s), fontsize=9)
            a.plot(*p[0], 'mo'); a.arrow(*p[0], *(p[12] - p[0]), head_width=25, color='m'); a.set_aspect('equal'); a.set_title(name)
            ax[1, i].plot(np.arange(len(h)) * ds, h)
        plt.tight_layout(); plt.savefig(sys.argv[4], dpi=70)
