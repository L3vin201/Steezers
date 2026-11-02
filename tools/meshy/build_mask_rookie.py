# Farbzonen-Maske für den Fahrer "Alpine Rookie" (rider_rookie.glb).
#   python3 tools/meshy/build_mask_rookie.py assets/models/rider_rookie.glb
# Schreibt <modell>_mask.png (Rotkanal = Zone, siehe SLOTS in js/player.js)
# und gibt die Referenzhelligkeiten aus (→ SLOT_REF in js/player.js).
# Das Modell ist grau/weiss bemalt: Zone = Helligkeit des Texels + Lage am
# Körper (Knochen und Höhe der Dreiecke).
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
lum = img @ np.array([0.2126, 0.7152, 0.0722])
lum = np.asarray(Image.fromarray((lum * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(3))).astype(np.float32) / 255
warm = (img[:, :, 0] - img[:, :, 2]) > 0.12
R_ = lambda *ns: np.isin(reg, [REG.index(n) for n in ns])
on = reg != 255
HEM = float(os.environ.get('HEM', '0.80'))     # Unterkante der Jacke
BOOT = float(os.environ.get('BOOT', '0.13'))   # bis hier Schuh
out = np.zeros((S, S), np.uint8)
dark = lum < 0.33; grey = (lum >= 0.33) & (lum < 0.7); white = lum >= 0.7
# Kopf: Haut, Brille, Helm. Kragen/Kapuze hängen auch am Kopfknochen:
# unten am Kopf (unter dem Helm) und hinten am Nacken = Jacke
HOOD = float(os.environ.get('HOOD', '1.465'))
# Helm ist heller bemalt (~0.65) als der Kragen (~0.5): im Übergang entscheidet die Bemalung
base = HOOD + np.clip(-zt, 0, None) * 0.25
hood = R_('head', 'neck') & ~warm & (yt < base + 0.005) & ~((lum > 0.6) & (yt > base - 0.04))
head = R_('head') & (yt > 1.38) & ~hood
out[head & grey] = 5
out[head & white] = 5
out[head & dark & (zt > 0.02) & (yt > 1.5) & (yt < 1.615)] = 6     # Brillenglas (vorne, Augenhöhe; darüber Lüftungsschlitze = Helm)
out[head & dark & ~((zt > 0.02) & (yt > 1.5) & (yt < 1.615))] = 5  # dunkler Helm/Band hinten
# Brillenrahmen: weiss, vorne, auf Höhe des Glases (Helm ist hellgrau)
lens = out == 6
if lens.any():
  ly0, ly1 = np.percentile(yt[lens], 2), np.percentile(yt[lens], 98)
  out[head & white & (zt > 0.1) & (yt > ly0 - 0.035) & (yt < ly1 + 0.035)] = 7
out[(R_('head', 'neck')) & warm & (lum > 0.45)] = 8
# Vertiefung hinten am Helm: dunkel bemalt, wirkte als schwarzes Viereck.
# Eigene Zone 9 = Helmfarbe ohne die dunkle Bemalung (flach)
recess = head & (zt < -0.08) & (yt > 1.47) & (yt < 1.62) & (np.abs(xt) < 0.075) & (lum < 0.5)
out[recess] = 9
# Jacke: oben (Arme, Rumpf, Kapuze/Kragen)
jacket = on & ~head & (yt >= HEM) & ~R_('hand') & ~warm
jacket |= hood
out[jacket & white] = 1
out[jacket & grey] = 2
out[jacket & dark] = 2
# Fäustlinge
# Fäustling ab dem Handgelenk: fester Schnitt statt Bemalung (dort fleckig)
WRIST = float(os.environ.get('WRIST', '0.514'))
arms = R_('arm', 'hand') & ~warm
out[arms & (np.abs(xt) >= WRIST)] = 4
out[R_('arm') & ~warm & (np.abs(xt) < WRIST) & (out == 4)] = 1
# Hose
# Unten: Hosensaum ist weit (weg von der Beinachse), der Schuh darunter schmal
leg_v = np.isin(vr, [REG.index('leg')]) & (pos[:, 1] > 0.18) & (pos[:, 1] < 0.32)
axis = {sd: pos[leg_v & (np.sign(pos[:, 0]) == sd)][:, [0, 2]].mean(0) for sd in (-1, 1)}
ax_x = np.where(xt < 0, axis[-1][0], axis[1][0]); ax_z = np.where(xt < 0, axis[-1][1], axis[1][1])
rad = np.hypot(xt - ax_x, zt - ax_z)
RAD = float(os.environ.get('RAD', '0.095'))
pants = on & (yt < HEM) & R_('leg', 'hips', 'foot') & ((yt >= BOOT) | ((rad > RAD) & (yt > 0.05) & R_('leg')))
out[pants & ~warm & ~((yt < 0.2) & (lum > 0.66))] = 3   # weisser Schuh bleibt
# Saum: Unterseite (Normale nach unten) und Aussenwand gehören zur Jacke,
# der Hosenbund darunter zur Hose – unten ist die Jacke einfarbig
band = on & ~R_('hand') & ~warm & (yt > HEM - 0.025) & (yt < HEM + 0.06)
# unten ist die Jacke weiss bemalt, die Hose grau; die Unterseite des Saums
# (Normale nach unten) gehört zur Jacke
hem = band & ((lum > 0.68) | (nyt < -0.45))
out[hem] = 1
out[band & ~hem] = 3
# Skischuhe: was unten an Fuss/Unterschenkel nicht Hose ist (Schale, Schnallen)
boots = on & R_('foot', 'leg') & (yt < 0.24) & (out == 0)
out[boots] = 10
# Zunge/Schnalle unter dem Saum (nah an der Beinachse) gehört zum Schuh
out[(out == 3) & R_('foot', 'leg') & (yt < 0.17) & (rad < 0.1)] = 10
lin = np.where(img <= 0.04045, img / 12.92, ((img + 0.055) / 1.055) ** 2.4)
L = lin @ np.array([0.2126, 0.7152, 0.0722])
ref = [0.0] + [float(np.median(L[out == k])) if (out == k).any() else 1.0 for k in range(1, 11)]
print({k: int((out == k).sum()) for k in range(11)})
for it in range(4):
  empty = (reg == 255) & (out == 0)
  for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
    so = np.roll(out, (dy, dx), (0, 1))
    take = empty & (out == 0) & (so > 0)
    out[take] = so[take]
Image.fromarray(out).save(GLB.replace('.glb', '_mask.png'), optimize=True)
print('SLOT_REF =', [round(x, 4) for x in ref])
