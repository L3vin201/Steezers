"""Echte Höhendaten (Terrarium-Kacheln, AWS Open Data / Mapzen) -> Rohdatei fürs Spiel.
Aufruf: python3 tools/gen/dem.py <ordner-mit-kacheln> game/assets/terrain/<name> <lat> <lon> [<blick-lat> <blick-lon>]
Erzeugt <name>.f32 (N*N float32, Meter über Mittelpunkt) und <name>.json (Grösse, m/Pixel, Drehung)."""
import sys, glob, json, math, re, numpy as np
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
lat, lon, z = float(sys.argv[3]), float(sys.argv[4]), 12
n = 2 ** z
xt = (lon + 180) / 360 * n
yt = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
tiles = {}
for f in glob.glob(f"{src}/t_*.png"):
    a, b = map(int, re.findall(r"t_(\d+)_(\d+)", f)[0])
    tiles[(a, b)] = f
xs = sorted({k[0] for k in tiles}); ys = sorted({k[1] for k in tiles})
M = np.zeros((len(ys) * 256, len(xs) * 256), np.float32)
for (a, b), f in tiles.items():
    im = np.array(Image.open(f).convert('RGB')).astype(np.float32)
    h = im[..., 0] * 256 + im[..., 1] + im[..., 2] / 256 - 32768
    M[(b - ys[0]) * 256:(b - ys[0] + 1) * 256, (a - xs[0]) * 256:(a - xs[0] + 1) * 256] = h
cx, cy = (xt - xs[0]) * 256, (yt - ys[0]) * 256
N = 1536
mpp = 40075016.686 * math.cos(math.radians(lat)) / (256 * n)
x0, y0 = int(round(cx - N / 2)), int(round(cy - N / 2))
D = M[y0:y0 + N, x0:x0 + N].copy()
c = D[N // 2, N // 2]
D -= c
# Richtung talwärts am Mittelpunkt (über ~1.5 km)
k = int(1500 / mpp)
gx = (D[N // 2, N // 2 + k] - D[N // 2, N // 2 - k]) / (2 * k * mpp)
gy = (D[N // 2 + k, N // 2] - D[N // 2 - k, N // 2]) / (2 * k * mpp)
down = math.atan2(-gy, -gx)   # Winkel im Bild (x rechts=Ost, y unten=Süd)
if len(sys.argv) > 6:          # Blick talwärts genau auf einen Punkt (z. B. einen Gipfel)
    alat, alon = float(sys.argv[5]), float(sys.argv[6])
    ax = ((alon + 180) / 360 * n - xs[0]) * 256 - x0
    ay = ((1 - math.asinh(math.tan(math.radians(alat))) / math.pi) / 2 * n - ys[0]) * 256 - y0
    down = math.atan2(ay - N / 2, ax - N / 2)
D.astype('<f4').tofile(dst + ".f32")
json.dump({"n": N, "mpp": mpp, "center_m": float(c), "down_angle": down, "lat": lat, "lon": lon,
           "source": "Terrarium elevation tiles (AWS Open Data, Mapzen)"}, open(dst + ".json", "w"), indent=1)
print(N, mpp, c, math.degrees(down), D.min(), D.max())
