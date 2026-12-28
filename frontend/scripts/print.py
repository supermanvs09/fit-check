"""Usage: python scripts/print.py (needs numpy, scipy, scikit-image); writes src/components/print-lines.ts.
Grows an invented fingerprint: noise, filtered again and again along the flow lines of a finger, then traced into lines. Nobody's finger."""
import json, sys, numpy as np
from pathlib import Path
from scipy.ndimage import gaussian_filter1d
from skimage.morphology import skeletonize
W, H, T = 460, 600, float(sys.argv[1]) if len(sys.argv) > 1 else 14.2
rng = np.random.default_rng(5)
y, x = np.mgrid[0:H, 0:W].astype(float); z = x + 1j * -y
P = lambda a, b: a + 1j * -b
cores, deltas = [P(236, 228), P(222, 286)], [P(28, 452), P(438, 470)]
th = .5 * (sum(np.angle(z - c) for c in cores) - sum(np.angle(z - d) for d in deltas))
K = 32; g = np.linspace(-T * 1.5, T * 1.5, int(T * 3) | 1); gx, gy = np.meshgrid(g, g); bank = []
for k in range(K):
    a = np.pi * k / K; n = gx * -np.sin(a) + gy * -np.cos(a); f = np.exp(-(gx**2 + gy**2) / (2 * (T * .48)**2)) * np.cos(2 * np.pi * n / T); bank.append(f - f.mean())
idx = np.round((th % np.pi) / np.pi * K).astype(int) % K
im = rng.normal(size=(H, W)) * .2
from scipy.fft import rfft2, irfft2
fs = (H + 64, W + 64); FB = rfft2(np.stack([np.roll(np.pad(f, ((0, fs[0] - f.shape[0]), (0, fs[1] - f.shape[1]))), (-(f.shape[0] // 2), -(f.shape[1] // 2)), (0, 1)) for f in bank]), workers=4)
for it in range(26):
    r = irfft2(FB * rfft2(im, fs), fs, workers=4)[:, :H, :W]; im = np.tanh(np.take_along_axis(r, idx[None], 0)[0] / 12)
mask = (((x - W / 2) / (W * .475))**2 + ((y - H * .47) / (H * .46))**2) < 1
sk = skeletonize((im > 0) & mask); pts = {tuple(p) for p in np.argwhere(sk)}
nb = lambda p: [q for q in ((p[0] + i, p[1] + j) for i in (-1, 0, 1) for j in (-1, 0, 1) if i or j) if q in pts]
def near(p):  # corners of a stair count once
    n = nb(p); s = [q for q in n if q[0] == p[0] or q[1] == p[1]]; return s + [q for q in n if q not in s and not any(abs(q[0] - r[0]) + abs(q[1] - r[1]) == 1 for r in s)]
deg = {p: len(near(p)) for p in pts}; seen = set(); lines = []
def walk(a, b):
    path = [a, b]; seen.add((a, b)); seen.add((b, a))
    while deg[path[-1]] == 2:
        nx = [q for q in near(path[-1]) if q != path[-2] and (path[-1], q) not in seen]
        if not nx: break
        seen.add((path[-1], nx[0])); seen.add((nx[0], path[-1])); path.append(nx[0])
    return path
for p in [p for p in pts if deg[p] != 2] + list(pts):
    for q in near(p):
        if (p, q) not in seen: lines.append(walk(p, q))
out = []
for l in lines:
    if len(l) < T * 1.1: continue
    a = np.array(l, float)[:, ::-1]; closed = l[0] == l[-1]; a = gaussian_filter1d(a, 3.2, axis=0, mode='wrap' if closed else 'nearest') if len(a) > 8 else a
    if not closed: a[0], a[-1] = l[0][::-1], l[-1][::-1]
    n = max(2, round(len(a) / 11)); q = a[np.linspace(0, len(a) - 1, n + 1).round().astype(int)]
    out.append(dict(p=[[round(u * 2) , round(v * 2)] for u, v in q], a=deg[l[0]], b=deg[l[-1]], n=len(l)))

# What the web page needs: short pieces (so that they can light up one by one), whole lines for the pulses, and the ends.
def curve(p, i0, i1):
    d = 'M%d %d' % tuple(p[i0])
    for i in range(i0, i1):
        a, b, c, e = p[max(i - 1, 0)], p[i], p[i + 1], p[min(i + 2, len(p) - 1)]
        d += 'C%d %d %d %d %d %d' % (b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6, *c)
    return d
bits, ends = [], []
inside = lambda q: ((q[0] / 2 - W / 2) / (W * .475))**2 + ((q[1] / 2 - H * .47) / (H * .46))**2 < .88
for o in out:
    p = o['p']; n = len(p) - 1; k = max(1, round(n / 5))
    for j in range(k):
        i0, i1 = n * j // k, n * (j + 1) // k; m = p[(i0 + i1) // 2]; bits.append([curve(p, i0, i1), *m])
    ends += [q for q, g in ((p[0], o['a']), (p[-1], o['b'])) if g == 1 and inside(q)]
c = (458, 512); bits.sort(key=lambda b: np.hypot(b[1] - c[0], b[2] - c[1]))
long = sorted((o for o in out if len(o['p']) > 14 and not any(q[1] > 540 and q[0] < 640 for q in o['p'])), key=lambda o: min(np.hypot(q[0] - c[0], q[1] - c[1]) for q in o['p']))
runs = [curve(o['p'], 0, len(o['p']) - 1) for o in long[1::max(1, len(long) // 7)]][:7]
open(Path(__file__).parent.parent / 'src/components/print-lines.ts', 'w').write('/** Made by scripts/print.py. An invented fingerprint: pieces of its ridges with the middle of each, from the core outwards; whole ridges for the pulses; loose ends. */\nexport const BITS: [d: string, x: number, y: number][] = ' + json.dumps(bits, separators=(',', ':')) + ';\nexport const RUNS = ' + json.dumps(runs, separators=(',', ':')) + ';\nexport const ENDS = ' + json.dumps(ends, separators=(',', ':')) + ';\n'); print(len(bits), len(runs), len(ends))
