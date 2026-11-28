# ==========================================================================
# rig_rider.py – Skelett für ein Meshy-Fahrermodell ohne Rig (Nov 2026)
#
#   python tools/blender/rig_rider.py <in.glb> <out.glb>
#   (Blender als Python-Modul: pip install bpy, Python 3.11)
#
# Baut ein Skelett mit Mixamo-Namen (mixamorig:Hips …) an die Körperpunkte
# des Modells und setzt die Gewichte nach der Lage der Punkte (nicht
# automatisch): die Arme hängen gerade und liegen eng an der Jacke – ein
# automatischer Rigger bindet dort Jacke und Arm zusammen.
# Das Spiel (attachMixamo in js/player.js) liest nur die Lage der Knochen.
#
# Masse für «Snowbound» (Modell des Besitzers, 1.80 m, Figur schaut nach -y,
# linke Körperseite bei +x). Andere Modelle: JOINTS und Grenzen anpassen.
# ==========================================================================

import sys

import bpy
import numpy as np
from mathutils import Vector

src, dst = sys.argv[-2], sys.argv[-1]

# Gelenkpunkte (Blender-Koordinaten, z oben). L = linke Körperseite = +x
JOINTS = {
    'Hips': (0, 0.0, 0.80),
    'Spine': (0, 0.0, 0.90),
    'Spine1': (0, 0.0, 1.03),
    'Spine2': (0, 0.0, 1.17),
    'Neck': (0, 0.0, 1.38),
    'Head': (0, 0.0, 1.46),
    'HeadTop_End': (0, 0.0, 1.80),
    'LeftShoulder': (0.07, 0.02, 1.30),
    'LeftArm': (0.235, 0.025, 1.27),
    'LeftForeArm': (0.28, 0.03, 1.00),
    'LeftHand': (0.285, 0.01, 0.79),
    'LeftHandEnd': (0.285, 0.0, 0.65),
    'LeftUpLeg': (0.12, 0.0, 0.74),
    'LeftLeg': (0.13, 0.0, 0.40),
    'LeftFoot': (0.135, 0.02, 0.09),
    'LeftToeBase': (0.135, -0.09, 0.03),
    'LeftToe_End': (0.135, -0.16, 0.03),
}
PARENT = {
    'Spine': 'Hips', 'Spine1': 'Spine', 'Spine2': 'Spine1', 'Neck': 'Spine2', 'Head': 'Neck', 'HeadTop_End': 'Head',
    'LeftShoulder': 'Spine2', 'LeftArm': 'LeftShoulder', 'LeftForeArm': 'LeftArm', 'LeftHand': 'LeftForeArm', 'LeftHandEnd': 'LeftHand',
    'LeftUpLeg': 'Hips', 'LeftLeg': 'LeftUpLeg', 'LeftFoot': 'LeftLeg', 'LeftToeBase': 'LeftFoot', 'LeftToe_End': 'LeftToeBase',
}
# Ende jedes Knochens = sein (erstes) Kind
CHILD = {}
for c, p in PARENT.items():
    CHILD.setdefault(p, c)
CHILD['Hips'] = 'Spine'
# rechte Seite spiegeln
for n in list(JOINTS):
    if n.startswith('Left'):
        x, y, z = JOINTS[n]
        JOINTS['Right' + n[4:]] = (-x, y, z)
for c, p in list(PARENT.items()):
    if c.startswith('Left'):
        PARENT['Right' + c[4:]] = p.replace('Left', 'Right')
for p, c in list(CHILD.items()):
    if p.startswith('Left'):
        CHILD['Right' + p[4:]] = c.replace('Left', 'Right')

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
mesh = [o for o in bpy.data.objects if o.type == 'MESH'][0]
bpy.context.view_layer.objects.active = mesh
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# --- Skelett ---------------------------------------------------------------
arm_data = bpy.data.armatures.new('Armature')
arm = bpy.data.objects.new('Armature', arm_data)
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
eb = {}
order = ['Hips'] + [n for n in JOINTS if n != 'Hips']
for n in order:
    b = arm_data.edit_bones.new('mixamorig:' + n)
    head = Vector(JOINTS[n])
    if n in CHILD:
        tail = Vector(JOINTS[CHILD[n]])
    else:
        # Endknochen: kurz in Richtung vom Eltern-Gelenk weg
        d = head - Vector(JOINTS[PARENT[n]])
        tail = head + (d.normalized() * 0.05 if d.length > 1e-6 else Vector((0, 0, 0.05)))
    if (tail - head).length < 1e-4:
        tail = head + Vector((0, 0, 0.05))
    b.head, b.tail = head, tail
    eb[n] = b
for c, p in PARENT.items():
    eb[c].parent = eb[p]
bpy.ops.object.mode_set(mode='OBJECT')

# --- Gewichte nach Lage ------------------------------------------------------
co = np.array([tuple(v.co) for v in mesh.data.vertices])
x, y, z = co[:, 0], co[:, 1], co[:, 2]
ax = np.abs(x)


def sm(e0, e1, t):
    k = np.clip((t - e0) / (e1 - e0), 0, 1)
    return k * k * (3 - 2 * k)


N = len(co)
W = {}


def add(name, w):
    W[name] = W.get(name, np.zeros(N)) + w


# Helligkeit der Bemalung je Punkt (Fäustling schwarz, Hose weiss): unten an
# der Hüfte liegen Fäustling und Hosenseite so nah, dass die Lage nicht reicht
lumv = np.ones(N)
img = None
for m in mesh.data.materials:
    for nd in (m.node_tree.nodes if m and m.use_nodes else []):
        if nd.type == 'TEX_IMAGE' and nd.image and 'normal' not in nd.image.name and 'metal' not in nd.image.name:
            img = nd.image
            break
if img is not None:
    W_, H_ = img.size
    pix = np.array(img.pixels[:]).reshape(H_, W_, 4)
    uvl = mesh.data.uv_layers.active.data
    vu = np.zeros((N, 2))
    for loop in mesh.data.loops:
        vu[loop.vertex_index] = uvl[loop.index].uv
    xs = np.clip((vu[:, 0] * W_).astype(int), 0, W_ - 1)
    ys = np.clip((vu[:, 1] * H_).astype(int), 0, H_ - 1)   # Blender: v nach oben, pixels von unten
    c = pix[ys, xs, :3]
    lumv = c @ np.array([0.2126, 0.7152, 0.0722])

# Arm: aussen an der Jacke (|x| > ~0.215), zwischen Fäustling und Schulter;
# an der Schulter blendet er in den Rumpf über. Unter dem Jackensaum nur
# dunkle Punkte (Fäustling), die weisse Hosenseite bleibt am Bein
arm_k = sm(0.205, 0.226, ax) * sm(0.6, 0.64, z) * (1 - sm(1.22, 1.36, z))
arm_k = np.where((z < 0.74) & (lumv > 0.35), 0.0, arm_k)
up = sm(1.0, 1.08, z)                  # Oberarm über dem Ellbogen
hand = 1 - sm(0.77, 0.82, z)           # Fäustling unter dem Handgelenk
fore = (1 - up) * (1 - hand)
for S, sgn in (('Left', 1), ('Right', -1)):
    side = (x * sgn) > 0
    a = arm_k * side
    add(f'{S}Arm', a * up)
    add(f'{S}ForeArm', a * fore)
    add(f'{S}Hand', a * hand)

rest = 1 - arm_k
# Beine: unter dem Jackensaum (~0.72), oben in die Hüfte überblendend
leg_k = (1 - sm(0.62, 0.74, z)) * rest
knee = sm(0.34, 0.46, z)               # 1 = Oberschenkel
foot = 1 - sm(0.07, 0.12, z)           # Schuh
for S, sgn in (('Left', 1), ('Right', -1)):
    s = sm(-0.03, 0.03, x * sgn)       # Seite, weich in der Mitte
    l = leg_k * s
    add(f'{S}UpLeg', l * knee * (1 - foot))
    add(f'{S}Leg', l * (1 - knee) * (1 - foot))
    add(f'{S}Foot', l * foot)

# Rumpf und Kopf: alles Übrige
body = rest * (1 - leg_k)
headw = sm(1.38, 1.44, z)
neck = sm(1.32, 1.38, z) * (1 - headw)
spine2 = sm(1.08, 1.18, z) * (1 - neck - headw).clip(0)
spine1 = sm(0.96, 1.04, z) * (1 - spine2 - neck - headw).clip(0)
spine = sm(0.84, 0.92, z) * (1 - spine1 - spine2 - neck - headw).clip(0)
hips = (1 - spine - spine1 - spine2 - neck - headw).clip(0)
add('Head', body * headw)
add('Neck', body * neck)
add('Spine2', body * spine2)
add('Spine1', body * spine1)
add('Spine', body * spine)
add('Hips', body * hips)

total = sum(W.values())
assert np.all(total > 0.5), ('ohne Gewicht', int((total <= 0.5).sum()))
for n, w in W.items():
    vg = mesh.vertex_groups.new(name='mixamorig:' + n)
    w = w / total
    for i in np.nonzero(w > 0.002)[0]:
        vg.add([int(i)], float(w[i]), 'REPLACE')

mesh.parent = arm
mod = mesh.modifiers.new('Armature', 'ARMATURE')
mod.object = arm

bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_skins=True, export_animations=False,
                          export_yup=True, export_apply=False)
print('fertig', dst, {n: int((w / total > 0.5).sum()) for n, w in W.items()})
