# Farbzonen-Maske für den Fahrer "Snowbound Sentinel" (rider_sentinel.glb).
#   python3 tools/meshy/build_mask_sentinel.py assets/models/rider_sentinel.glb
# Schreibt <modell>_mask.png (Rotkanal = Zone, siehe SLOTS in js/player.js)
# und gibt die Referenzhelligkeiten aus (→ RIDER_MODELS in js/player.js).
# Das Modell ist schwarz/weiss bemalt, Brillenglas gelb: Zone = Bemalung +
# Lage am Körper (Knochen und Höhe der Dreiecke).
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
par = {}
for i, n in enumerate(j['nodes']):
  for c in n.get('children', []): par[c] = i
def region(ni):
  while True:
    nm = j['nodes'][ni]['name'].replace('mixamorig:', '')
    for k, r in [('Hand', 'hand'), ('ForeArm', 'arm'), ('Arm', 'arm'), ('Shoulder', 'torso'), ('Spine', 'torso'), ('Neck', 'head'), ('Head', 'head'), ('headfront', 'head'), ('UpLeg', 'leg'), ('Leg', 'leg'), ('Foot', 'foot'), ('Toe', 'foot'), ('Hips', 'torso')]:
      if k in nm: return r
    ni = par[ni]
REG = ['torso', 'arm', 'hand', 'head', 'leg', 'foot']
jr = np.array([REG.index(region(n)) for n in skin['joints']])
# Meshy-Hilfsknochen an der Hand (Bone_0xx unter dem Unterarm, nahe am Handgelenk) = Hand
for k, n in enumerate(skin['joints']):
  nm = j['nodes'][n]['name']
  if nm.startswith('Bone_') and jr[k] == REG.index('arm'): jr[k] = REG.index('hand')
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
  # genaue Lage je Pixel (baryzentrisch) statt Dreiecksmitte: glatte Zonengrenzen
  Q = pos[t]
  w1 = np.clip(l1[m], 0, 1); w2 = np.clip(l2[m], 0, 1); w3 = np.clip(l3[m], 0, 1); ws = w1 + w2 + w3 + 1e-9
  for k, arr in ((0, xt), (1, yt), (2, zt)):
    arr[ys[m], xs[m]] = (w1 * Q[0, k] + w2 * Q[1, k] + w3 * Q[2, k]) / ws
lum = img @ np.array([0.2126, 0.7152, 0.0722])
lum = np.asarray(Image.fromarray((lum * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(3))).astype(np.float32) / 255
warm = (img[:, :, 0] - img[:, :, 2]) > 0.25
R_ = lambda *ns: np.isin(reg, [REG.index(n) for n in ns])
on = reg != 255
white = lum >= 0.5
dark = ~white
INNER_R = float(os.environ.get('INNER_R', '0.145'))  # Maske innen, Kapuze aussen
BACK = float(os.environ.get('BACK', '-0.06'))  # dahinter (Hinterkopf) bleibt es Helm
SIDE = float(os.environ.get('SIDE', '0.03'))   # Helm an der Seite erst ab hier (über dem Glasrand)
HEM = float(os.environ.get('HEM', '0.77'))      # Unterkante der Jacke
BOOT = float(os.environ.get('BOOT', '0.17'))    # Schuh bis hier (darüber Hose)
out = np.zeros((S, S), np.uint8)
head = R_('head') & on
# Brille: Glas (gelb) und Rahmen/Band (weiss, auf Höhe des Glases)
out[head & warm] = 6
lens = out == 6
ly0, ly1 = (np.percentile(yt[lens], 1), np.percentile(yt[lens], 99)) if lens.any() else (1.44, 1.55)
band = head & ~warm & (yt > ly0 - 0.03) & (yt < ly1 + 0.03)
out[band & white] = 7
# Helm: dunkel, über dem Brillenband – und hinten/seitlich auf Höhe des Bandes
out[head & dark & (yt >= ly1 + 0.005)] = 5
# (hinten am Kopf reicht der Helm weiter hinunter; nur an den Seiten beginnt er erst über dem Glasrand)
# Unterkante der Helmschale (gemessen an der Maske darunter): hinten tiefer,
# nach vorne zur Brille hin steigend – eine glatte Linie für Seite und Hinterkopf
edge = np.interp(zt, [-0.25, -0.12, -0.06, -0.02, 0.0, 0.02, 0.035], [1.42, 1.432, 1.441, 1.451, 1.468, 1.483, 1.492])
out[head & dark & ~warm & (yt > ly0 - 0.03) & (yt < ly1 + 0.005) & (zt < 0.06) & ((yt > ly0 + SIDE) | ((zt < BACK) & (yt > edge)))] = 5
# Halstuch: das Schwarze vorne unter der Brille. Zone 11 = übers Gesicht
# (ohne Halstuch: Haut mit Mund), Zone 12 = Kragen am Hals darunter
# (ohne Halstuch: Farbe der Kapuze). Grenze vorne als Bogen um den Kopf.
CHIN = float(os.environ.get('CHIN', '1.372'))
frontal = np.abs(np.arctan2(xt, zt)) < 1.05
gaiter = head & dark & ~warm & (yt < ly0 + 0.004) & (yt > 1.25) & frontal & (zt > 0.04) & (out == 0)
out[gaiter & (yt >= CHIN)] = 11
out[gaiter & (yt < CHIN)] = 12
# Reste dazwischen (dunkle Kante zwischen Gesicht und Kragen, auch an Hals-/
# Rumpfknochen): vorne über dem Kinn = Gesicht, darunter = Kragen
gap = on & (out == 0) & dark & ~warm & (yt < ly0 + 0.004) & (yt > 1.2) & frontal & (zt > 0.0) & R_('head', 'torso')
out[gap & (yt >= CHIN)] = 11
out[gap & (yt < CHIN)] = 12
# Seite unter Helm und Brillenband (Wangen): gehört zur Maske, nicht zum Helm
cheek = head & (out == 0) & dark & ~warm & (yt > ly0 - 0.035) & (yt <= ly0 + SIDE) & (zt < 0.06) & (zt >= BACK)
# Unterkante der Helmschale an der Seite (gemessen an der Maske darunter):
# hinten tiefer, nach vorne zur Brille hin steigend – glatte Linie statt
# Abstands-Schwelle (die gab einen gezackten Rand)
helm = cheek & (yt > edge) & (zt < 0.035)
out[helm] = 5
out[cheek & ~helm] = 11
# schwarze Reste zwischen Band, Brille und Maske (seitlich): Maske
rest = head & (out == 0) & dark & ~warm & (yt > ly0 - 0.035) & (yt < ly1 - 0.01) & (zt >= BACK)
out[rest & (yt <= ly0 + SIDE)] = 11
out[rest & (yt > ly0 + SIDE)] = 5          # oben am Band: Helm
# kleines schwarzes Stück oben an der Brillenseite (über dem Band): Helm
out[head & (out == 0) & dark & ~warm & (yt >= ly1 - 0.01)] = 5
# Nasenkerbe der Brille: dunkles Stück vorne zwischen Glas und Halstuch = Halstuch
notch = head & (out == 0) & dark & ~warm & frontal & (zt > 0.04) & (yt >= ly0 + 0.004) & (yt < ly1)
out[notch] = 11
# Kapuze/Kragen: Rest am Kopf unten = Jacke (dunkler Teil)
hood = head & (yt < ly0 - 0.03) & ~gaiter & ~warm
out[hood & dark] = 2
out[hood & white] = 1
# Gesicht seitlich unter der Brille, das als Kapuze galt: was innen nahe der
# Kopfachse liegt, ist Maske (die Kapuze liegt weiter aussen)
inner = on & R_("head", "torso") & (out == 2) & ~warm & (yt > 1.3) & (yt < ly0) & (np.hypot(xt, zt + 0.01) < INNER_R) & (zt > -0.06)
out[inner & (yt >= CHIN)] = 11
out[inner & (yt < CHIN)] = 12
# Jacke: Rumpf, Arme, Oberschenkel über dem Saum
jacket = on & ~head & ~R_('hand') & (yt >= HEM) & ~warm
out[jacket & white] = 1
out[jacket & dark] = 2
# Saum unten: Unterkante gehört zur Grundfarbe der Jacke (sonst gezackter Rand in der Akzentfarbe)
out[jacket & dark & (yt < HEM + 0.035) & ~R_('arm')] = 1
# Saum: weiss bemalter Rand knapp unter der Saumhöhe gehört noch zur Jacke
out[on & white & ~warm & (yt < HEM) & (yt > 0.6) & ~R_('hand') & (out == 0)] = 1
# Fäustlinge
out[on & R_('hand')] = 4
# Hose: Beine unter dem Saum, über dem Schuh (dunkel)
pants = on & R_('leg', 'foot', 'torso') & (yt < HEM) & (yt >= 0.025) & dark
out[pants] = 3
# Schuhe: unten (weisse Schale, dunkle Sohle) und alles Weisse unter dem Saum der Hose
# Schuh nur, was weiss bemalt ist (Schale) oder ganz unten (Sohle) – der
# dunkle Hosensaum über dem Schuh bleibt Hose
boots = on & R_('leg', 'foot') & (out == 0) & (white | (yt < 0.025)) & (yt < 0.3)
out[boots] = 10
lin = np.where(img <= 0.04045, img / 12.92, ((img + 0.055) / 1.055) ** 2.4)
L = lin @ np.array([0.2126, 0.7152, 0.0722])
ref = [1.0] + [max(0.02, float(np.median(L[out == k]))) if (out == k).any() else 1.0 for k in range(1, 13)]
# Schuhe: Bezug ist die helle Schale (nicht der Median mit der Sohle)
if (out == 10).any(): ref[10] = float(np.percentile(L[out == 10], 75))
print({k: int((out == k).sum()) for k in range(13)})
for it in range(4):
  empty = (reg == 255) & (out == 0)
  for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
    so = np.roll(out, (dy, dx), (0, 1))
    take = empty & (out == 0) & (so > 0)
    out[take] = so[take]
Image.fromarray(out).save(GLB.replace('.glb', '_mask.png'), optimize=True)
print('slotRef:', [round(x, 4) for x in ref])
