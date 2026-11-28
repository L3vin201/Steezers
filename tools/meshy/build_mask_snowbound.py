# Farbzonen-Maske für den Fahrer "Snowbound" (rider_snowbound.glb, Modell des
# Besitzers, Nov 2026, Skelett aus tools/blender/rig_rider.py).
#   python3 tools/meshy/build_mask_snowbound.py assets/models/rider_snowbound.glb
# Schreibt <modell>_mask.png (Rotkanal = Zone, siehe SLOTS in js/player.js)
# und gibt die Referenzhelligkeiten aus (→ RIDER_MODELS in js/player.js).
# Bemalung: Jacke/Helm/Fäustlinge schwarz, Hose weiss, Brille: weisses Band,
# dunkelgraues Glas, Gesicht hautfarben, Schuhe grau. Zone = Bemalung + Lage
# am Körper (Knochen und Höhe, Koordinaten wie im Spiel: y oben, vorne = +z).
import sys, io, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image, ImageFilter
from glb import load
GLB = sys.argv[1]
j, b, acc = load(GLB)
p = j['meshes'][0]['primitives'][0]; A = p['attributes']
uv = acc(A['TEXCOORD_0']); J = acc(A['JOINTS_0']); W = acc(A['WEIGHTS_0']); idx = acc(p['indices']).ravel()
pos = acc(A['POSITION'])
skin = j['skins'][0]
def region(ni):
  nm = j['nodes'][ni]['name'].replace('mixamorig:', '')
  for k, r in [('Hand', 'hand'), ('ForeArm', 'arm'), ('Arm', 'arm'), ('Shoulder', 'torso'), ('Spine', 'torso'), ('Neck', 'neck'), ('Head', 'head'), ('UpLeg', 'leg'), ('Leg', 'leg'), ('Foot', 'foot'), ('Toe', 'foot'), ('Hips', 'torso')]:
    if k in nm: return r
  return 'torso'
REG = ['torso', 'arm', 'hand', 'head', 'neck', 'leg', 'foot']
jr = np.array([REG.index(region(n)) for n in skin['joints']])
if W.dtype != np.float32 and W.dtype != np.float64:
  W = W.astype(np.float32)
vr = jr[J[np.arange(len(J)), W.argmax(1)]]
texi = j['materials'][0]['pbrMetallicRoughness']['baseColorTexture']['index']
bv = j['bufferViews'][j['images'][j['textures'][texi]['source']]['bufferView']]
img = np.asarray(Image.open(io.BytesIO(b[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']])).convert('RGB')).astype(np.float32) / 255
S = img.shape[0]
reg = np.full((S, S), 255, np.uint8)
yt = np.zeros((S, S), np.float32); zt = np.zeros((S, S), np.float32); xt = np.zeros((S, S), np.float32)
for t in idx.reshape(-1, 3):
  r = np.bincount(vr[t], minlength=len(REG)).argmax()
  P = uv[t] * [S, S]
  x0, y0 = np.floor(P.min(0)).astype(int) - 1; x1, y1 = np.ceil(P.max(0)).astype(int) + 1
  x0 = max(x0, 0); y0 = max(y0, 0); x1 = min(x1, S); y1 = min(y1, S)
  if x1 <= x0 or y1 <= y0: continue
  ys, xs = np.mgrid[y0:y1, x0:x1]; px = xs + 0.5; py = ys + 0.5
  (ax, ay), (bx, by), (cx, cy) = P
  den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
  if abs(den) < 1e-9: continue
  l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den; l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den; l3 = 1 - l1 - l2
  e = -1.5 / max(np.hypot(*(P.max(0) - P.min(0))), 1)
  m = (l1 >= e) & (l2 >= e) & (l3 >= e)
  reg[ys[m], xs[m]] = r
  Q = pos[t]
  w1 = np.clip(l1[m], 0, 1); w2 = np.clip(l2[m], 0, 1); w3 = np.clip(l3[m], 0, 1); ws = w1 + w2 + w3 + 1e-9
  for k, arr in ((0, xt), (1, yt), (2, zt)):
    arr[ys[m], xs[m]] = (w1 * Q[0, k] + w2 * Q[1, k] + w3 * Q[2, k]) / ws
lum = img @ np.array([0.2126, 0.7152, 0.0722])
lum = np.asarray(Image.fromarray((lum * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(3))).astype(np.float32) / 255
warm = ((img[:, :, 0] - img[:, :, 2]) > 0.12) & (lum > 0.35)     # Haut
R_ = lambda *ns: np.isin(reg, [REG.index(n) for n in ns])
on = reg != 255
white = lum >= 0.62
black = lum < 0.16
grey = ~white & ~black
out = np.zeros((S, S), np.uint8)
headish = R_('head', 'neck') & on
# Brille: weisses Band rundherum, dunkelgraues Glas vorne
GOG = float(os.environ.get('GOG', '1.5'))     # Unterkante der Brille (unter dem Band)
band = headish & white & (yt > GOG)
out[band] = 7
lens = headish & grey & ~warm & (yt > GOG) & (zt > 0.02)
out[lens] = 6
# Gesicht: Haut
out[headish & warm] = 8
# Helm: dunkel, über der Unterkante der Brille (hinten/seitlich auch etwas tiefer)
HELM = float(os.environ.get('HELM', str(GOG - 0.02)))   # Unterkante Helm (Arctic: über dem hohen Kragen)
HELMB = float(os.environ.get('HELMB', str(HELM)))      # hinten (Kragen dort höher)
out[headish & ~warm & (out == 0) & (yt > np.where(zt < -0.02, HELMB, HELM)) & (black | grey)] = 5
# Kragen/Hals unter dem Gesicht: Jacke (Akzent = hoher Kragen)
COLLAR = float(os.environ.get('COLLAR', '1.33'))
out[on & (out == 0) & ~warm & R_('head', 'neck', 'torso') & (yt >= COLLAR) & ~white] = 2
# Zuerst nach der Bemalung, dann nach der Lage: weiss = Hose, schwarz = Jacke
# (sonst landen einzelne weisse Pixel in der Jacke und schwarze in der Hose
# und werden beim Umfärben zu Sprenkeln)
HEM = float(os.environ.get('HEM', '0.72'))     # Unterkante der Jacke
BOOT = 0.12
# Fäustlinge
out[on & R_('hand') & (out == 0)] = 4
# Fäustling-Oberkante, die am Unterarm hängt: dunkel und unter dem Handgelenk
WRIST = float(os.environ.get('WRIST', '0'))
if WRIST: out[on & R_('arm') & (out == 0) & ~white & (yt < WRIST) & (np.abs(xt) > 0.25)] = 4
# Schuhe: ganz unten
out[on & (out == 0) & (yt <= BOOT) & R_('leg', 'foot')] = 10
out[on & (out == 0) & R_('foot')] = 10
# Hose: alles Weisse unter dem Kragen (Beine und der Bund unter der Jacke)
out[on & (out == 0) & white & (yt < 1.0)] = 3
# Jacke: alles Dunkle am Rumpf und an den Armen
out[on & (out == 0) & ~white & ~warm & R_('torso', 'arm', 'neck', 'head')] = 1
# dunkle Pixel an den Beinen: unter dem Saum = Hose (Falten/Schatten), sonst Jacke
legdark = on & (out == 0) & ~white & R_('leg', 'foot')
out[legdark & (yt < HEM - 0.02)] = 3
out[legdark] = 1
out[on & (out == 0)] = 1      # Rest: Jacke
lin = np.where(img <= 0.04045, img / 12.92, ((img + 0.055) / 1.055) ** 2.4)
L = lin @ np.array([0.2126, 0.7152, 0.0722])
ref = [1.0] + [max(0.02, float(np.median(L[out == k]))) if (out == k).any() else 1.0 for k in range(1, 13)]
if (out == 10).any(): ref[10] = float(np.percentile(L[out == 10], 75))
print({k: int((out == k).sum()) for k in range(13)})
for it in range(12):   # Rand wie die ausgeblutete Textur (bleed_texture.py)
  empty = (reg == 255) & (out == 0)
  for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
    so = np.roll(out, (dy, dx), (0, 1))
    take = empty & (out == 0) & (so > 0)
    out[take] = so[take]
Image.fromarray(out).save(GLB.replace('.glb', '_mask.png'), optimize=True)
# Textur angleichen: Ausreisser innerhalb einer Zone (schwarze Pixel in der
# weissen Hose, weisse in der schwarzen Jacke) auf die typische Farbe der Zone
from glb import save_with_image
fix = img.copy()
for k, bad in ((3, lum < 0.45), (1, lum > 0.35), (4, lum > 0.35), (5, lum > 0.45)):
  m = (out == k)
  if not m.any(): continue
  good = m & ~bad
  if not good.any(): continue
  fix[m & bad] = np.median(img[good], axis=0)
buf = io.BytesIO()
Image.fromarray((fix * 255).clip(0, 255).astype(np.uint8)).save(buf, 'JPEG', quality=90)
save_with_image(j, b, j['textures'][texi]['source'], buf.getvalue(), GLB)
print('Textur angeglichen:', {k: int(((out == k) & bad).sum()) for k, bad in ((3, lum < 0.45), (1, lum > 0.35), (4, lum > 0.35), (5, lum > 0.45))})
print('slotRef:', [round(x, 4) for x in ref])
