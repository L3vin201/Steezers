# Farbtextur eines GLB "ausbluten": jede Fläche der UV-Karte bekommt einen
# Rand in ihrer eigenen Farbe (sonst mischt sich beim Verkleinern und bei
# Mipmaps die schwarze Lücke dazwischen hinein → dunkle Sprenkel auf hellen
# Flächen, z. B. auf der weissen Hose).
#   python3 tools/meshy/bleed_texture.py in.glb out.glb [rand_px]
import sys, os, io, json, struct
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
from glb import load

src, dst = sys.argv[1], sys.argv[2]
PAD = int(sys.argv[3]) if len(sys.argv) > 3 else 12
j, b, acc = load(src)
p = j['meshes'][0]['primitives'][0]
uv = acc(p['attributes']['TEXCOORD_0']).astype(np.float64)
idx = acc(p['indices']).ravel()
texi = j['materials'][0]['pbrMetallicRoughness']['baseColorTexture']['index']
img_i = j['textures'][texi]['source']
bvi = j['images'][img_i]['bufferView']
bv = j['bufferViews'][bvi]
o = bv.get('byteOffset', 0)
img = np.asarray(Image.open(io.BytesIO(b[o:o + bv['byteLength']])).convert('RGB')).astype(np.float32)
S = img.shape[0]

# benutzte Pixel: alle Dreiecke in die UV-Karte rastern
cov = np.zeros((S, S), bool)
for t in idx.reshape(-1, 3):
    P = uv[t] * [S, S]
    x0, y0 = np.floor(P.min(0)).astype(int); x1, y1 = np.ceil(P.max(0)).astype(int) + 1
    x0 = max(x0, 0); y0 = max(y0, 0); x1 = min(x1, S); y1 = min(y1, S)
    if x1 <= x0 or y1 <= y0:
        continue
    ys, xs = np.mgrid[y0:y1, x0:x1]; px = xs + 0.5; py = ys + 0.5
    (ax, ay), (bx, by), (cx, cy) = P
    den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
    if abs(den) < 1e-12:
        continue
    l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den
    l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den
    l3 = 1 - l1 - l2
    m = (l1 >= -0.02) & (l2 >= -0.02) & (l3 >= -0.02)
    cov[ys[m], xs[m]] = True

# Rand nach aussen wachsen lassen (Mittel der schon gefüllten Nachbarn)
col = img * cov[..., None]
filled = cov.copy()
for it in range(PAD):
    acc_c = np.zeros_like(col); n = np.zeros((S, S), np.float32)
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):
        f = np.roll(filled, (dy, dx), (0, 1))
        c = np.roll(col, (dy, dx), (0, 1))
        acc_c += c * f[..., None]; n += f
    new = ~filled & (n > 0)
    col[new] = acc_c[new] / n[new][:, None]
    filled |= new
out = np.where(filled[..., None], col, img).clip(0, 255).astype(np.uint8)
buf = io.BytesIO()
Image.fromarray(out).save(buf, 'JPEG', quality=90)
data = buf.getvalue()

# GLB neu schreiben: alle bufferViews nacheinander, das Bild ersetzt
views = []
for i, v in enumerate(j['bufferViews']):
    vo = v.get('byteOffset', 0)
    views.append(data if i == bvi else b[vo:vo + v['byteLength']])
j['images'][img_i]['mimeType'] = 'image/jpeg'
blob = b''
for i, v in enumerate(j['bufferViews']):
    while len(blob) % 4:
        blob += b'\0'
    v['byteOffset'] = len(blob)
    v['byteLength'] = len(views[i])
    blob += views[i]
while len(blob) % 4:
    blob += b'\0'
j['buffers'] = [{'byteLength': len(blob)}]
js = json.dumps(j, separators=(',', ':')).encode()
while len(js) % 4:
    js += b' '
total = 12 + 8 + len(js) + 8 + len(blob)
with open(dst, 'wb') as f:
    f.write(struct.pack('<III', 0x46546C67, 2, total))
    f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
    f.write(struct.pack('<II', len(blob), 0x004E4942)); f.write(blob)
print('written', dst, total, 'gedeckt', round(cov.mean(), 3), 'gefüllt', round(filled.mean(), 3))
