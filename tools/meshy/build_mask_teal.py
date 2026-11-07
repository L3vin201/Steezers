# Farbzonen-Maske für den Fahrer "Alpine Teal" (rider_teal.glb).
#   python3 tools/meshy/build_mask_teal.py assets/models/rider_teal.glb
# Schreibt <modell>_mask.png (Rotkanal = Zone, siehe SLOTS in js/player.js)
# und gibt die Referenzhelligkeiten aus (→ SLOT_REF in js/player.js).
# Das Modell ist farbig bemalt (Jacke petrol, Hose dunkelgrau, Helm und
# Fäustlinge schwarz, Schuhe und Brillenrahmen weiss, Glas hellgrau):
# Zone = Farbe des Texels + Lage am Körper (Knochen, Höhe, vorne/hinten).
import sys, io, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image, ImageFilter
from glb import load
GLB = sys.argv[1]
j, b, acc = load(GLB)
p = j['meshes'][0]['primitives'][0]; A = p['attributes']
uv = acc(A['TEXCOORD_0']); J = acc(A['JOINTS_0']); W = acc(A['WEIGHTS_0']); idx = acc(p['indices']).ravel()
pos = acc(A['POSITION']); nrm = acc(A['NORMAL'])
skin = j['skins'][0]
par = {}
for i, n in enumerate(j['nodes']):
  for c in n.get('children', []): par[c] = i
def region(ni):
  while True:
    nm = j['nodes'][ni]['name'].replace('mixamorig:', '')
    for k, r in [('Hand', 'hand'), ('ForeArm', 'arm'), ('Arm', 'arm'), ('Shoulder', 'torso'), ('Spine', 'torso'), ('Neck', 'neck'), ('Head', 'head'), ('headfront', 'head'), ('UpLeg', 'leg'), ('Leg', 'leg'), ('Foot', 'foot'), ('Toe', 'foot'), ('Hips', 'hips')]:
      if k in nm: return r
    ni = par[ni]
REG = ['torso', 'arm', 'hand', 'head', 'hips', 'leg', 'foot', 'neck']
jr = np.array([REG.index(region(n)) for n in skin['joints']])
vr = jr[J[np.arange(len(J)), W.argmax(1)]]
texi = j['materials'][0]['pbrMetallicRoughness']['baseColorTexture']['index']
bv = j['bufferViews'][j['images'][j['textures'][texi]['source']]['bufferView']]
img = np.asarray(Image.open(io.BytesIO(b[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']])).convert('RGB')).astype(np.float32) / 255
S = img.shape[0]
reg = np.full((S, S), 255, np.uint8)
nyt = np.zeros((S, S), np.float32); rt = np.zeros((S, S), np.float32)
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
  c = pos[t].mean(0)
  yt[ys[m], xs[m]] = c[1]; zt[ys[m], xs[m]] = c[2]; xt[ys[m], xs[m]] = c[0]
  nyt[ys[m], xs[m]] = nrm[t][:, 1].mean(); rt[ys[m], xs[m]] = np.hypot(c[0], c[2])
hsv = np.asarray(Image.fromarray((img * 255).astype(np.uint8)).convert('HSV')).astype(np.float32) / 255
lum = img @ np.array([0.2126, 0.7152, 0.0722])
H, Sat = hsv[:, :, 0] * 360, hsv[:, :, 1]
R_ = lambda *ns: np.isin(reg, [REG.index(n) for n in ns])
on = reg != 255
teal = (Sat > 0.3) & (H > 150) & (H < 210)
warm = ((img[:, :, 0] - img[:, :, 2]) > 0.1) & (Sat > 0.15)
skin = warm & (lum > 0.45)
hair = warm & (lum <= 0.45)
black = ~teal & ~warm & (lum < 0.13)
dgrey = ~teal & ~warm & (lum >= 0.13) & (lum < 0.38)
lgrey = ~teal & ~warm & (lum >= 0.38) & (lum < 0.72)
white = ~teal & ~warm & (lum >= 0.72)
head = R_('head', 'neck')
out = np.zeros((S, S), np.uint8)
# Jacke: alles Petrol; dunkle Details am Oberkörper = Akzent
out[on & teal] = 1
out[on & R_('torso', 'arm', 'hips') & (black | dgrey | lgrey | white) & (yt > 0.85)] = 2
# Hose: Beine/Hüfte dunkelgrau (und dunkle Reste unten)
out[on & R_('leg', 'hips', 'foot') & (dgrey | black | lgrey) & (yt <= 0.95) & (yt > 0.05)] = 3
# Fäustlinge: schwarz/dunkel an der Hand
out[on & R_('hand') & (black | dgrey)] = 4
out[on & R_('hand') & teal] = 1
# Kopf: Helm schwarz/dunkel, Glas hellgrau vorne, Rahmen weiss, Haut, Haare
EYE0, EYE1 = float(os.environ.get('EYE0', '1.50')), float(os.environ.get('EYE1', '1.62'))
front = zt > 0.02
out[on & head & (black | dgrey)] = 5
out[on & head & lgrey & front & (yt > EYE0) & (yt < EYE1)] = 6
out[on & head & lgrey & ~(front & (yt > EYE0) & (yt < EYE1))] = 5
out[on & head & white & front & (yt > EYE0 - 0.05) & (yt < EYE1 + 0.05)] = 7   # Rahmen nur auf Augenhöhe vorne
out[on & head & white & ~(front & (yt > EYE0 - 0.05) & (yt < EYE1 + 0.05))] = 5
out[on & head & skin] = 8
out[on & head & hair] = 9
out[on & head & teal] = 1
# Schuhe: weiss/hellgrau unten
out[on & R_('foot', 'leg') & white & (yt < 0.3)] = 10
out[on & R_('foot') & (out == 0)] = 10
# Haut ausserhalb des Kopfes (Hals/Kinn an der Jacke) bleibt Haut
out[on & ~head & skin & (yt > 1.35)] = 8
lin = np.where(img <= 0.04045, img / 12.92, ((img + 0.055) / 1.055) ** 2.4)
L = lin @ np.array([0.2126, 0.7152, 0.0722])
ref = [0.0] + [float(np.median(L[out == k])) if (out == k).any() else 1.0 for k in range(1, 11)]
print({k: int((out == k).sum()) for k in range(11)})
# Flecken entfernen: einzelne falsch zugeordnete Texel (weisse Punkte auf dem
# Helm, dunkle am Brustband) nach der Mehrheit der Umgebung setzen
for _ in range(3):
  hole = on & (out == 0)
  for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
    so = np.roll(out, (dy, dx), (0, 1))
    take = hole & (out == 0) & (so > 0)
    out[take] = so[take]
for _ in range(2):
  sm = np.asarray(Image.fromarray(out).filter(ImageFilter.ModeFilter(5)))
  out = np.where(on & (sm > 0), sm, out).astype(np.uint8)   # nie auf "keine Zone" setzen
for it in range(4):
  empty = (reg == 255) & (out == 0)
  for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
    so = np.roll(out, (dy, dx), (0, 1))
    take = empty & (out == 0) & (so > 0)
    out[take] = so[take]
Image.fromarray(out).save(GLB.replace('.glb', '_mask.png'), optimize=True)
# Vorschau (Farbe je Zone) zum Prüfen
pal = np.array([[0,0,0],[0,180,170],[255,0,255],[90,90,100],[30,30,30],[200,40,40],[120,200,255],[255,255,0],[240,180,140],[120,70,30],[255,255,255]], np.uint8)
Image.fromarray(pal[out]).resize((768, 768)).save(os.environ.get('PREVIEW', '/dev/null') if os.environ.get('PREVIEW') else GLB.replace('.glb', '_mask_preview.png'))
print('SLOT_REF =', [round(x, 4) for x in ref])
