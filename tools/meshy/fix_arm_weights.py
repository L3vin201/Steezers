# Jacke nicht an den Armen festhalten (Fahrer «Arctic», Nov 2026):
#   python3 tools/meshy/fix_arm_weights.py in.glb out.glb
# Das Meshy-Skelett bindet die Seiten der Jacke (unten, bis zum Saum) an die
# Armknochen. Hängen die Arme im Spiel enger als im Modell (A-Pose), ziehen sie
# die Jacke dort nach innen – von hinten wird sie unten schmal.
# Punkte, die nicht im Ärmel liegen (weiter als ~7 cm von der Armachse, auf
# der Körperseite), bekommen ihr Arm-Gewicht auf Rumpf/Hüfte umgelegt.
# Armachse: Schulter → Fäustling-Ende in der Ruhelage (Masse wie das Modell).
import sys, os, json, struct
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from glb import load, CT

src, dst = sys.argv[1], sys.argv[2]
SH = np.array([0.222, 1.225, -0.03])   # Schulter (LeftArm)
HE = np.array([0.43, 0.62, 0.03])      # Ende des Fäustlings
YTOP = 1.12                            # über der Achsel nichts ändern

j, b, acc = load(src)
b = bytearray(b)
p = j['meshes'][0]['primitives'][0]; A = p['attributes']
pos = acc(A['POSITION']).astype(float)
J = acc(A['JOINTS_0']).astype(int)
W = acc(A['WEIGHTS_0']).astype(float)
names = [j['nodes'][n]['name'].replace('mixamorig:', '') for n in j['skins'][0]['joints']]
NJ = len(names)
idx = {n: i for i, n in enumerate(names)}
arm = np.array([any(k in n for k in ('Arm', 'Hand')) or n.startswith('Bone_04') for n in names])
N = len(pos)
D = np.zeros((N, NJ))
np.add.at(D, (np.repeat(np.arange(N), 4), J.ravel()), W.ravel())

x = np.abs(pos[:, 0]); y = pos[:, 1]
P = np.c_[x, y, pos[:, 2]]
d = HE - SH
t = np.clip(((P - SH) @ d) / (d @ d), 0, 1)
dist = np.linalg.norm(P - (SH + t[:, None] * d), axis=1)
axis_x = SH[0] + t * d[0]
# Ärmeldicke je Stelle t entlang des Arms: an der Aussenseite des Ärmels
# gemessen (dort ist alles sicher Ärmel). Innen gehört nur zum Ärmel, was
# höchstens so weit von der Achse weg ist – alles weiter innen ist Jacke.
nrm = np.array([d[1], -d[0], 0.0]); nrm /= np.linalg.norm(nrm)
if nrm[0] < 0: nrm = -nrm
R = P - (SH + t[:, None] * d)
outer = R @ nrm > 0.02
dom_arm = D[:, arm].sum(1) > 0.5
bins = np.linspace(0, 1, 11)
rad = np.zeros(10)
for i in range(10):
    m = outer & dom_arm & (t >= bins[i]) & (t < bins[i + 1])
    rad[i] = np.percentile(dist[m], 99) if m.sum() > 5 else 0.06
rad = np.maximum.accumulate(rad[::-1])[::-1] * 0 + rad   # (kein Glätten nötig)
rS = np.interp(t, (bins[:-1] + bins[1:]) / 2, rad)
print('Ärmeldicke je Abschnitt:', np.round(rad, 3))
k = np.clip((dist - (rS + 0.012)) / 0.025, 0, 1)
k *= (R @ nrm < -0.01)                            # nur die Innenseite (zum Körper)
k *= np.clip((t - 0.1) / 0.06, 0, 1)              # Schulter selbst bleibt, wie Meshy sie gebunden hat
# Handgelenk und Fäustling nie anfassen (Hand ist dünner als der Ärmel): alles
# in der Nähe der Hand bleibt, wie es ist – der Jackensaum (gleiche Höhe) liegt weiter innen
WR = SH + 0.72 * d                                 # Handgelenk auf der Armachse
dh = HE - WR; th = np.clip(((P - WR) @ dh) / (dh @ dh), 0, 1)
distH = np.linalg.norm(P - (WR + th[:, None] * dh), axis=1)
k *= np.clip((distH - 0.1) / 0.03, 0, 1)
k *= np.clip((YTOP - y) / 0.06, 0, 1)             # unter der Achsel
aw = D[:, arm].sum(1)
move = aw * k
print('Punkte mit Arm-Gewicht umgelegt:', int((move > 0.02).sum()))

# Ziel: Rumpfknochen nach Höhe
def tgt(yy):
    if yy < 0.88: return 'Hips'
    if yy < 0.98: return 'Spine'
    if yy < 1.08: return 'Spine1'
    return 'Spine2'
D[:, arm] *= (1 - k)[:, None]
for i in np.nonzero(move > 0)[0]:
    D[i, idx[tgt(y[i])]] += move[i]

# zurück in 4 Einflüsse
order = np.argsort(-D, 1)[:, :4]
nw = np.take_along_axis(D, order, 1)
nw /= nw.sum(1, keepdims=True)

def write(ai, arr):
    a = j['accessors'][ai]; bv = j['bufferViews'][a['bufferView']]
    dt = CT[a['componentType']]
    o = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    st = bv.get('byteStride', 0); isz = np.dtype(dt).itemsize * 4
    data = arr.astype(dt)
    if st and st != isz:
        for r in range(len(data)):
            b[o + r * st:o + r * st + isz] = data[r].tobytes()
    else:
        b[o:o + data.nbytes] = data.tobytes()

aw_ = j['accessors'][A['WEIGHTS_0']]
if aw_.get('normalized'):
    mx = np.iinfo(CT[aw_['componentType']]).max
    q = np.floor(nw * mx).astype(int)
    q[:, 0] += mx - q.sum(1)        # Summe genau 1
    write(A['WEIGHTS_0'], q)
else:
    write(A['WEIGHTS_0'], nw.astype(np.float32))
write(A['JOINTS_0'], order)

d0 = open(src, 'rb').read()
l = struct.unpack('<I', d0[12:16])[0]
js = d0[20:20 + l]
with open(dst, 'wb') as f:
    f.write(d0[:20]); f.write(js)
    f.write(struct.pack('<II', len(b), 0x004E4942)); f.write(bytes(b))
print('geschrieben', dst)
