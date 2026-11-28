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
R0, R1 = 0.115, 0.15                    # Ärmel-Radius (gemessen bis ~0.13 m): darin bleibt alles, ab R1 ganz zum Rumpf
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
k = np.clip((dist - R0) / (R1 - R0), 0, 1)
k *= (x < axis_x)                                 # nur auf der Körperseite der Armachse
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
