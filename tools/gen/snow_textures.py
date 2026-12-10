"""Erzeugt Schnee-Texturen fürs Spiel (Normalmaps, nahtlos kachelbar).
  corduroy_n.png – Cord-Rillen des Pistenfahrzeugs (Kachel = 0.5 m, Rillen ~2.5 cm, längs talwärts = Bild-y)
  snow_n.png     – feine Körnung / kleine Unebenheiten (Kachel = 2 m)
Aufruf: python3 tools/gen/snow_textures.py game/assets/textures
"""
import sys, numpy as np
from PIL import Image

out = sys.argv[1]
rng = np.random.default_rng(3)

def tile_noise(n, octaves, base, persist=0.55, seed=0):
    r = np.random.default_rng(seed)
    acc = np.zeros((n, n)); amp = 1.0; tot = 0
    for o in range(octaves):
        f = base * 2 ** o
        g = r.standard_normal((f, f))
        # periodische Interpolation (kachelbar)
        x = np.arange(n) * f / n
        i0 = np.floor(x).astype(int); t = x - i0; t = t * t * (3 - 2 * t)
        i1 = (i0 + 1) % f
        a = g[i0][:, i0] * (1 - t)[None, :] + g[i0][:, i1] * t[None, :]
        b = g[i1][:, i0] * (1 - t)[None, :] + g[i1][:, i1] * t[None, :]
        acc += amp * (a * (1 - t)[:, None] + b * t[:, None]); tot += amp; amp *= persist
    return acc / tot

def to_normal(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * strength
    n = np.stack([-dx, -dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8), 'RGB')

# --- Cord: 1024 px = 0.5 m, 20 Rillen (2.5 cm). Rillen leicht unregelmässig, Kämme abgerundet,
#     Täler schmal; kleine Bröckchen und Körnung darüber.
N = 1024
x = np.arange(N) / N
y = np.arange(N) / N
X, Y = np.meshgrid(x, y)
ridges = 20
wob = tile_noise(N, 3, 2, seed=5) * 0.012          # Rillen nicht schnurgerade
ph = (X + wob) * ridges
frac = ph - np.floor(ph)
prof = np.sin(np.pi * frac) ** 0.6                  # runde Kämme, scharfe Täler
amp = 0.75 + 0.25 * tile_noise(N, 3, 4, seed=7)     # Rillen-Höhe variiert entlang
h = prof * amp
h += tile_noise(N, 5, 8, seed=9) * 0.25             # Körnung
crumbs = np.clip(tile_noise(N, 2, 160, seed=11) - 0.75, 0, None) * 0.5
h += crumbs
to_normal(h, 9.0).save(f"{out}/corduroy_n.png")

# --- Feine Schnee-Unebenheit: 1024 px = 2 m
h2 = tile_noise(N, 6, 4, seed=21) * 0.6 + tile_noise(N, 4, 32, seed=22) * 0.4
to_normal(h2, 6.0).save(f"{out}/snow_n.png")
print("ok")
