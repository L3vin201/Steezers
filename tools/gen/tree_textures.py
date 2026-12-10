"""Fichten-Textur fürs Spiel (Alpha): links ein Zweig (von oben), rechts eine ganze Fichte von der Seite.
Aufruf: python3 tools/gen/tree_textures.py game/assets/textures
Bild 2048x1024: [0..1024) Zweig, [1024..2048) Silhouette. Weiss/Schnee macht der Shader."""
import sys, math, numpy as np
from PIL import Image, ImageDraw, ImageFilter

out = sys.argv[1]
rng = np.random.default_rng(12)
S = 2  # Überabtastung
W, H = 2048 * S, 1024 * S
img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

def green():
    g = rng.uniform(0.07, 0.17); r = g * rng.uniform(0.55, 0.75); b = g * rng.uniform(0.6, 0.85)
    return (int(r * 255), int(g * 255), int(b * 255), 255)

def needles_along(x0, y0, x1, y1, length, density, width):
    n = int(math.hypot(x1 - x0, y1 - y0) * density)
    ang = math.atan2(y1 - y0, x1 - x0)
    for i in range(n):
        t = rng.uniform(0, 1)
        px, py = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
        side = rng.choice([-1, 1])
        a = ang + side * rng.uniform(0.6, 1.25) - 0.2 * side * t
        L = length * rng.uniform(0.7, 1.15) * (1.0 - 0.45 * t)
        d.line([(px, py), (px + math.cos(a) * L, py + math.sin(a) * L)], fill=green(), width=width)

def twig(x0, y0, ang, L, depth, scale):
    x1, y1 = x0 + math.cos(ang) * L, y0 + math.sin(ang) * L
    d.line([(x0, y0), (x1, y1)], fill=(40, 30, 22, 255), width=max(1, int(3 * scale * S)))
    needles_along(x0, y0, x1, y1, 16 * scale * S, 0.55 / S * 2.2, max(1, int(1.6 * S)))
    if depth > 0:
        k = int(L / (26 * S * scale)) + 2
        for i in range(1, k):
            t = i / k
            px, py = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
            for side in (-1, 1):
                if rng.uniform() < 0.85:
                    twig(px, py, ang + side * rng.uniform(0.6, 0.95), L * (1 - t) * rng.uniform(0.38, 0.55), depth - 1, scale * 0.8)

# --- Zweig: von links (Stamm) nach rechts (Spitze), im Feld 1024x1024 (oben/unten Platz)
def frond(ox, oy, w, h):
    twig(ox + 10 * S, oy + h / 2, 0.0, w - 30 * S, 2, 1.0)

frond(0, 0, 1024 * S, 1024 * S)

# --- Silhouette einer Fichte: Etagen von hängenden Zweigen, Spitze oben
ox = 1024 * S
cx = ox + 512 * S
top, bot = 30 * S, 1010 * S
d.line([(cx, top), (cx, bot)], fill=(45, 32, 24, 255), width=10 * S)
y = top + 20 * S
while y < bot - 40 * S:
    t = (y - top) / (bot - top)
    R = (40 + 440 * t) * S * rng.uniform(0.85, 1.05)
    for side in (-1, 1):
        a = math.pi / 2 - side * (math.pi / 2 - rng.uniform(0.25, 0.45))   # leicht hängend
        ang = math.atan2(math.sin(a), side * abs(math.cos(a)))
        twig(cx, y, ang, R, 1, 0.75 + 0.5 * t)
    y += rng.uniform(16, 26) * S

img = img.resize((2048, 1024), Image.LANCZOS)
a = np.array(img).astype(np.float32)
# Farbe in leere Pixel ausbluten (keine dunklen Ränder bei Mipmaps)
rgb = a[..., :3]; al = a[..., 3:4] / 255.0
blur = np.array(Image.fromarray(rgb.astype(np.uint8)).filter(ImageFilter.GaussianBlur(6))).astype(np.float32)
wb = np.array(Image.fromarray((al[..., 0] * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(6))).astype(np.float32)[..., None] / 255.0
fill = np.where(wb > 0.01, blur / np.maximum(wb, 0.01), 30)
rgb = np.where(al > 0.5, rgb / np.maximum(al, 0.01), np.clip(fill, 0, 255))
rgb = np.clip(rgb, 0, 255)
out_a = np.concatenate([rgb, al * 255], -1).astype(np.uint8)
Image.fromarray(out_a, 'RGBA').save(f"{out}/spruce.png")
print("ok")
