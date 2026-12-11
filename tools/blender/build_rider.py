# ==========================================================================
# build_rider.py – baut das Fahrer-Modell in Blender und exportiert es als GLB
#
# Aufruf (Blender als Python-Modul, pip install bpy):
#   python tools/blender/build_rider.py
# oder in Blender:
#   blender -b -P tools/blender/build_rider.py
#
# Ergebnis: assets/models/rider.glb
# Danach komprimieren (Meshopt, ~4x kleiner), das Spiel dekodiert das:
#   npx @gltf-transform/cli meshopt assets/models/rider.glb assets/models/rider.glb
#
# Aufbau:
# - Kleidung als Lofts (Ringe übereinander), mit Falten, Dicke (Solidify),
#   Unterteilung (Subsurf) und feinem Rauschen (Displace)
# - Kopf mit Gesicht, Helm, grosse gebogene Brille mit Band, Beanie, Halstuch
# - Skelett mit denselben Gelenkpunkten wie der Fahrer im Spiel (player.js),
#   Gewichte je Teil berechnet
# - Ambient Occlusion (Cycles) in die Vertex-Farben gebacken
#
# Koordinaten in diesem Skript wie im Spiel (three.js): x rechts, y oben,
# Blick nach -z. Umrechnung nach Blender: (x, -z, y).
# Materialnamen sind die Schlüssel, unter denen das Spiel die Farben setzt.
# ==========================================================================

import math
import os
import random

import bpy  # zuerst: bmesh und mathutils kommen mit bpy
import bmesh
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'assets', 'models', 'rider.glb')

random.seed(7)
TAU = math.pi * 2


def B(x, y, z):
    """three.js-Koordinaten -> Blender"""
    return Vector((x, -z, y))


def T(v):
    """Blender -> three.js-Koordinaten"""
    return v.x, v.z, -v.y


def smooth(e0, e1, x):
    if e0 == e1:
        return 0.0 if x < e0 else 1.0
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def interp(table, y):
    """Lineare Interpolation in einer Tabelle [(y, a, b, ...)], y aufsteigend"""
    if y <= table[0][0]:
        return table[0][1:]
    for i in range(len(table) - 1):
        y0, y1 = table[i][0], table[i + 1][0]
        if y0 <= y <= y1:
            t = (y - y0) / (y1 - y0)
            return tuple(lerp(a, b, t) for a, b in zip(table[i][1:], table[i + 1][1:]))
    return table[-1][1:]


# --------------------------------------------------------------------------
# Szene leeren
# --------------------------------------------------------------------------

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# --------------------------------------------------------------------------
# Materialien (Grundfarben nur für die Vorschau in Blender)
# --------------------------------------------------------------------------

MAT_COLORS = {
    'jacket': (1.0, 0.31, 0.12), 'accent': (0.07, 0.07, 0.07), 'pants': (0.12, 0.23, 0.18),
    'gloves': (0.07, 0.07, 0.07), 'skin': (0.86, 0.67, 0.52), 'lips': (0.7, 0.42, 0.36),
    'helmet': (0.93, 0.92, 0.89), 'beanie': (0.85, 0.64, 0.17), 'goggleFrame': (0.08, 0.08, 0.08),
    'strap': (0.08, 0.08, 0.08), 'lens': (0.43, 0.7, 0.84), 'gaiter': (0.07, 0.07, 0.07),
    'patch': (0.95, 0.94, 0.91), 'trim': (0.06, 0.06, 0.06), 'boot': (0.1, 0.1, 0.1), 'buckle': (0.6, 0.6, 0.6),
}
MATS = {}
for name, col in MAT_COLORS.items():
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*col, 1)
    MATS[name] = m


def set_mats(obj, names):
    for n in names:
        obj.data.materials.append(MATS[n])


# --------------------------------------------------------------------------
# Hilfen zum Bauen
# --------------------------------------------------------------------------

PARTS = []  # (Objekt, Gewichtsfunktion, Exportgruppe)


def new_obj(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    return ob


def loft(name, rings, n=24, cap_top=False, cap_bottom=False, mat_of=None, power=2.0):
    """
    Röhre aus horizontalen Ringen. rings: [(y, rx, rz, cx, cz, mod)], y absteigend
    oder aufsteigend; mod(theta, y) -> relative Radiusänderung (Falten).
    power > 2 macht den Querschnitt eckiger (Superellipse).
    theta = 0 zeigt nach vorne (-z), Naht hinten.
    mat_of(y_mid, theta_mid) -> Material-Index je Fläche.
    """
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    grid = []
    for (y, rx, rz, cx, cz, mod) in rings:
        row = []
        for j in range(n):
            th = TAU * j / n
            s, c = math.sin(th), math.cos(th)
            e = 2.0 / power
            sx = math.copysign(abs(s) ** e, s)
            sz = math.copysign(abs(c) ** e, c)
            k = 1.0 + (mod(th, y) if mod else 0.0)
            row.append(bm.verts.new(B(cx + rx * sx * k, y, cz - rz * sz * k)))
        grid.append(row)
    ys = [r[0] for r in rings]
    vmin, vmax = min(ys), max(ys)
    for i in range(len(rings) - 1):
        for j in range(n):
            j2 = (j + 1) % n
            a, b_, c_, d = grid[i][j], grid[i][j2], grid[i + 1][j2], grid[i + 1][j]
            f = bm.faces.new((a, b_, c_, d))
            u0, u1 = j / n, (j + 1) / n
            v0 = (rings[i][0] - vmin) / (vmax - vmin) * 3
            v1 = (rings[i + 1][0] - vmin) / (vmax - vmin) * 3
            for loop, (uu, vv) in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                loop[uv].uv = (uu * 4, vv)
            if mat_of:
                f.material_index = mat_of((rings[i][0] + rings[i + 1][0]) / 2, TAU * (j + 0.5) / n)
    if cap_top:
        bm.faces.new(grid[-1])
    if cap_bottom:
        bm.faces.new(list(reversed(grid[0])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_obj(name, bm)


def ellipsoid(name, center, radii, seg=24, rings=16, shape=None):
    """Kugel mit Radien (rx, ry, rz), optional verformt: shape(x, y, z) -> (x, y, z) relativ zum Zentrum"""
    bm = bmesh.new()
    bm.loops.layers.uv.new('UVMap')  # calc_uvs braucht eine vorhandene UV-Ebene
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0, calc_uvs=True)
    for v in bm.verts:
        x, y, z = T(v.co)
        x, y, z = x * radii[0], y * radii[1], z * radii[2]
        if shape:
            x, y, z = shape(x, y, z)
        v.co = B(center[0] + x, center[1] + y, center[2] + z)
    return new_obj(name, bm)


def box(name, center, size, rot=None):
    bm = bmesh.new()
    bm.loops.layers.uv.new('UVMap')
    bmesh.ops.create_cube(bm, size=1.0, calc_uvs=True)
    for v in bm.verts:
        x, y, z = T(v.co)
        p = Vector((x * size[0], y * size[1], z * size[2]))
        if rot is not None:
            p = rot @ p
        v.co = B(center[0] + p.x, center[1] + p.y, center[2] + p.z)
    return new_obj(name, bm)


_noise_tex = bpy.data.textures.new('fold_noise', 'CLOUDS')
_noise_tex.noise_scale = 0.06
_noise_tex.noise_depth = 2


MAX_SUB = 1  # Unterteilung begrenzen: genug für weiche Formen, klein genug fürs Web


def finish(ob, solid=0.0, subsurf=2, noise=0.0, bevel=0.0, rim=True):
    """Modifier anwenden: Dicke, Kantenrundung, Unterteilung, Stoffrauschen.
    rim: bei Stoff nur den Rand verdicken (Innenseite zeigt das Spiel doppelseitig)"""
    subsurf = min(subsurf, MAX_SUB)
    if bevel:
        m = ob.modifiers.new('bevel', 'BEVEL')
        m.width = bevel
        m.segments = 3
        m.limit_method = 'ANGLE'
    if solid:
        m = ob.modifiers.new('solid', 'SOLIDIFY')
        m.thickness = solid
        m.offset = -1
        m.use_even_offset = True
        m.use_rim_only = rim
    if subsurf:
        m = ob.modifiers.new('sub', 'SUBSURF')
        m.levels = subsurf
        m.render_levels = subsurf
    if noise:
        m = ob.modifiers.new('noise', 'DISPLACE')
        m.texture = _noise_tex
        m.strength = noise
        m.texture_coords = 'GLOBAL'
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    old = ob.data
    ob.modifiers.clear()
    ob.data = me
    bpy.data.meshes.remove(old)
    for p in me.polygons:
        p.use_smooth = True
    return ob


def part(ob, mats, weights, group, **kw):
    set_mats(ob, mats)
    finish(ob, **kw)
    PARTS.append((ob, weights, group))
    return ob


def place_on(ob_center, normal, size, name, spin=0.0):
    """Flacher Quader, dessen dünne Seite entlang der Normalen zeigt"""
    n = Vector(normal).normalized()
    up = Vector((0, 1, 0))
    side = up.cross(n).normalized()
    up2 = n.cross(side).normalized()
    rot = Matrix((side, up2, n)).transposed()
    if spin:
        rot = rot @ Matrix.Rotation(spin, 3, 'Z')
    return box(name, ob_center, size, rot)


# --------------------------------------------------------------------------
# Gelenke (wie in player.js, Ruhepose: alle Winkel 0)
# --------------------------------------------------------------------------

SX = 0.235  # Schulterbreite (Gelenk); im Spiel setzt attachModel denselben Wert

BONES = [
    ('hips', None, (0, 1.02, 0), (0, 1.10, 0)),
    ('torso', 'hips', (0, 1.10, 0), (0, 1.54, 0)),
    ('head', 'torso', (0, 1.66, 0), (0, 1.90, 0)),
]
for S, s in (('L', -1), ('R', 1)):
    BONES += [
        (f'shoulder_{S}', 'torso', (s * SX, 1.52, 0), (s * SX, 1.22, 0)),
        (f'elbow_{S}', f'shoulder_{S}', (s * SX, 1.22, 0), (s * SX, 0.92, 0)),
        (f'hand_{S}', f'elbow_{S}', (s * SX, 0.92, 0), (s * SX, 0.82, 0)),
        (f'hip_{S}', 'hips', (s * 0.12, 1.02, 0), (s * 0.12, 0.58, 0)),
        (f'knee_{S}', f'hip_{S}', (s * 0.12, 0.58, 0), (s * 0.12, 0.14, 0)),
        (f'ankle_{S}', f'knee_{S}', (s * 0.12, 0.14, 0), (s * 0.12, 0.14, -0.15)),
    ]

SIDES = (('L', -1), ('R', 1))

# --------------------------------------------------------------------------
# Jacke
# --------------------------------------------------------------------------

def jacket_folds(th, y):
    # Stoff wirft lockere Falten, an der Taille etwas Bausch, unten Fall
    f = 0.016 * math.sin(th * 5 + y * 9) + 0.01 * math.sin(th * 9 - y * 23 + 1.3)
    f += 0.012 * math.sin(th * 3 + 1.0) * smooth(1.0, 0.8, y)            # Saum fällt
    f += 0.01 * math.sin(y * 40 + th * 2) * smooth(1.2, 1.05, y) * smooth(0.85, 0.98, y)  # Bausch
    return f


TORSO = [  # y, rx, rz, cz
    (0.80, 0.262, 0.198, 0.006),
    (0.84, 0.254, 0.192, 0.005),
    (0.92, 0.238, 0.194, -0.006),
    (1.02, 0.218, 0.182, -0.004),
    (1.12, 0.208, 0.166, -0.004),
    (1.22, 0.206, 0.168, -0.01),
    (1.30, 0.208, 0.172, -0.012),
    (1.36, 0.21, 0.172, -0.012),
    (1.42, 0.214, 0.166, -0.008),
    (1.48, 0.21, 0.155, -0.002),
    (1.53, 0.185, 0.14, 0.004),
    (1.57, 0.14, 0.122, 0.008),
    (1.595, 0.108, 0.106, 0.008),
    (1.64, 0.1, 0.1, 0.006),
    (1.69, 0.104, 0.104, 0.006),
]
YOKE = (1.36, 1.595)


def torso_rings():
    rows = []
    y = TORSO[0][0]
    keys = [r[0] for r in TORSO]
    # feinere Ringe als die Tabelle, Tabellenwerte immer dabei (Farbgrenzen)
    pts = sorted(set([round(k, 4) for k in keys] + [round(0.80 + i * 0.05, 4) for i in range(20) if 0.80 + i * 0.05 < 1.69]))
    for y in pts:
        rx, rz, cz = interp(TORSO, y)
        rows.append((y, rx, rz, 0.0, cz, jacket_folds))
    return rows


def torso_surface(y, th, out=0.0):
    """Punkt + Normale auf der Jacke (für Taschen, Patch, Zipper)"""
    rx, rz, cz = interp(TORSO, y)
    k = 1.0 + jacket_folds(th, y)
    e = 2.0 / 2.6
    s, c = math.sin(th), math.cos(th)
    sx = math.copysign(abs(s) ** e, s)
    sz = math.copysign(abs(c) ** e, c)
    p = Vector((rx * sx * k, y, cz - rz * sz * k))
    # Normale über Nachbarpunkte
    d = 0.01
    def at(t):
        s2, c2 = math.sin(t), math.cos(t)
        return Vector((rx * math.copysign(abs(s2) ** e, s2), 0, cz - rz * math.copysign(abs(c2) ** e, c2)))
    tangent = at(th + d) - at(th - d)
    n = Vector((0, 1, 0)).cross(tangent).normalized()
    if n.dot(Vector((p.x, 0, p.z - cz))) < 0:
        n = -n
    return p + n * out, n


def w_torso(x, y, z):
    t = smooth(0.88, 1.04, y)
    w = {'torso': t, 'hips': 1 - t}
    # Vorderer Saum geht ein wenig mit den Oberschenkeln mit
    if z < 0 and y < 0.98:
        k = 0.35 * (1 - smooth(0.8, 0.98, y)) * smooth(0.02, 0.15, abs(x))
        side = 'hip_R' if x > 0 else 'hip_L'
        w[side] = k * w['hips']
        w['hips'] *= 1 - k
    return w


def mat_torso(y, th):
    return 1 if YOKE[0] <= y < YOKE[1] else 0


jacket = loft('jacket', torso_rings(), n=28, power=2.6, mat_of=mat_torso)
part(jacket, ['jacket', 'accent'], w_torso, 'Body', solid=0.012, subsurf=2, noise=0.004)

# Kapuze hinten am Kragen
hood = ellipsoid('hood', (0, 1.585, 0.108), (0.13, 0.055, 0.07),
                 shape=lambda x, y, z: (x, y + 0.012 * math.sin(x * 40), z))
part(hood, ['jacket'], lambda x, y, z: {'torso': 1}, 'Body', subsurf=1, noise=0.003)

# Reissverschluss mit Abdeckleiste
zip_rows = []
for i in range(40):
    y = 0.805 + i * (1.685 - 0.805) / 39
    p, n = torso_surface(y, 0.0, out=0.004)
    zip_rows.append(p)
bm = bmesh.new()
prev = None
for p in zip_rows:
    a = bm.verts.new(B(p.x - 0.007, p.y, p.z))
    b_ = bm.verts.new(B(p.x + 0.007, p.y, p.z))
    if prev:
        bm.faces.new((prev[0], prev[1], b_, a))
    prev = (a, b_)
zipper = new_obj('zipper', bm)
part(zipper, ['trim'], lambda x, y, z: w_torso(x, y, z), 'Body', solid=0.004, subsurf=1, rim=False)

# Taschenklappen, Brust-Patch, Kordelstopper am Saum
for S, s in SIDES:
    p, n = torso_surface(1.0, s * 0.8, out=0.004)
    flap = place_on((p.x, p.y, p.z), (n.x, n.y, n.z), (0.15, 0.036, 0.012), f'flap_{S}', spin=s * 0.12)
    part(flap, ['jacket'], w_torso, 'Body', subsurf=1, bevel=0.004)
    p, n = torso_surface(0.79, s * 1.0, out=0.01)
    tog = ellipsoid(f'toggle_{S}', (p.x, p.y - 0.025, p.z), (0.008, 0.016, 0.008), seg=8, rings=6)
    part(tog, ['trim'], lambda x, y, z: {'hips': 1}, 'Body', subsurf=0)
p, n = torso_surface(1.3, 0.55, out=0.002)
patch = place_on((p.x, p.y, p.z), (n.x, n.y, n.z), (0.066, 0.034, 0.004), 'patch')
part(patch, ['patch'], w_torso, 'Body', subsurf=1, bevel=0.002)

# --------------------------------------------------------------------------
# Ärmel und Fäustlinge
# --------------------------------------------------------------------------

SLEEVE = [  # y, r
    (0.955, 0.084), (0.98, 0.086), (1.02, 0.088), (1.06, 0.09), (1.14, 0.092), (1.22, 0.094),
    (1.28, 0.096), (1.38, 0.099), (1.46, 0.1), (1.52, 0.097), (1.555, 0.085), (1.58, 0.06), (1.595, 0.03),
]


def sleeve_folds(th, y):
    y += 0.02  # Tabelle unten liegt 2 cm tiefer als die Faltenwerte
    f = 0.035 * math.sin(th * 4 + y * 14) + 0.02 * math.sin(th * 7 - y * 31)
    f += 0.03 * math.sin(y * 70) * smooth(1.32, 1.24, y) * smooth(1.12, 1.2, y)   # Ellbogen-Bausch
    f += 0.025 * math.sin(y * 90 + th) * smooth(1.1, 1.04, y)                     # Stauchung am Bündchen
    return f * smooth(1.615, 1.55, y)


for S, s in SIDES:
    cx = s * SX
    rows = []
    ys = sorted(set([r[0] for r in SLEEVE] + [round(0.96 + i * 0.04, 4) for i in range(16) if 0.96 + i * 0.04 < 1.59]))
    for y in ys:
        (r,) = interp(SLEEVE, y)
        rows.append((y, r, r * 1.05, cx, 0.0, sleeve_folds))

    def w_sleeve(x, y, z, S=S):
        e = smooth(1.28, 1.16, y)
        t = smooth(1.5, 1.6, y) * 0.55
        return {f'elbow_{S}': e * (1 - t), f'shoulder_{S}': (1 - e) * (1 - t), 'torso': t}

    sl = loft(f'sleeve_{S}', rows, n=22, cap_top=True, mat_of=lambda y, th: 1 if y < 1.02 else 0)
    part(sl, ['jacket', 'accent'], w_sleeve, 'Body', solid=0.01, subsurf=2, noise=0.003)

    # Fäustling: Stulpe über dem Bündchen, flacher Handteil, Daumen
    mit_rows = [
        (0.765, 0.016, 0.022, cx, -0.004, None),
        (0.78, 0.032, 0.044, cx, -0.004, None),
        (0.80, 0.044, 0.058, cx, -0.004, None),
        (0.83, 0.052, 0.067, cx, -0.006, None),
        (0.87, 0.054, 0.069, cx, -0.006, None),
        (0.91, 0.05, 0.064, cx, -0.004, None),
        (0.935, 0.068, 0.072, cx, 0.0, None),
        (0.97, 0.088, 0.09, cx, 0.0, lambda th, y: 0.03 * math.sin(th * 6 + y * 50)),
        (1.01, 0.094, 0.096, cx, 0.0, lambda th, y: 0.03 * math.sin(th * 6 + y * 50)),
    ]

    def w_hand(x, y, z, S=S):
        t = smooth(0.97, 1.01, y) * 0.45
        return {f'hand_{S}': 1 - t, f'elbow_{S}': t}

    mit = loft(f'mitten_{S}', mit_rows, n=20, cap_bottom=True)
    part(mit, ['gloves'], w_hand, 'Body', solid=0.006, subsurf=2, noise=0.002)
    thumb = ellipsoid(f'thumb_{S}', (cx - s * 0.03, 0.865, -0.05), (0.02, 0.04, 0.021),
                      shape=lambda x, y, z: (x, y * math.cos(0.5) - z * math.sin(0.5), y * math.sin(0.5) + z * math.cos(0.5)))
    part(thumb, ['gloves'], lambda x, y, z, S=S: {f'hand_{S}': 1}, 'Body', subsurf=1)

# --------------------------------------------------------------------------
# Hose und Schuhe
# --------------------------------------------------------------------------

PANTS = [  # y, r, cz
    (0.05, 0.17, -0.014), (0.065, 0.17, -0.012), (0.09, 0.168, -0.01), (0.12, 0.165, -0.01), (0.16, 0.16, -0.008),
    (0.21, 0.154, -0.006), (0.27, 0.148, -0.004), (0.34, 0.143, -0.004), (0.42, 0.138, -0.006),
    (0.5, 0.134, -0.01), (0.58, 0.132, -0.012), (0.62, 0.131, -0.008), (0.72, 0.132, 0.0),
    (0.82, 0.127, 0.004), (0.92, 0.118, 0.006), (1.0, 0.112, 0.006), (1.08, 0.105, 0.004),
]


for S, s in SIDES:
    cx = s * 0.12
    ph = 0.0 if s < 0 else 1.7

    def pants_folds(th, y, ph=ph):
        stack = 0.085 * (1 - smooth(0.1, 0.42, y))
        f = stack * math.sin(th * 3 + y * 30 + ph) * math.cos(th * 2 - y * 45)
        f += 0.018 * math.sin(th * 5 + y * 12 + ph)
        f += 0.03 * math.sin(y * 60 + th) * smooth(0.66, 0.6, y) * smooth(0.5, 0.56, y)  # Knie
        return f

    rows = []
    ys = sorted(set([round(0.05 + i * 0.028, 4) for i in range(38) if 0.05 + i * 0.028 <= 1.08] + [1.08]))
    for y in ys:
        r, cz = interp(PANTS, y)
        rows.append((y, r, r * lerp(1.02, 0.88, smooth(0.8, 1.0, y)), cx, cz, pants_folds))  # oben flacher, bleibt unter der Jacke

    def w_leg(x, y, z, S=S):
        h = smooth(0.96, 1.07, y) * 0.7
        k = smooth(0.66, 0.52, y)
        a = smooth(0.24, 0.1, y) * 0.5
        return {'hips': h, f'hip_{S}': (1 - k) * (1 - h), f'knee_{S}': k * (1 - a), f'ankle_{S}': a}

    leg = loft(f'leg_{S}', rows, n=24)
    part(leg, ['pants'], w_leg, 'Body', solid=0.01, subsurf=1, noise=0.004)

    pocket = box(f'cargo_{S}', (cx + s * 0.128, 0.64, 0.0), (0.03, 0.15, 0.12))
    part(pocket, ['pants'], lambda x, y, z, S=S: {f'hip_{S}': 1}, 'Body', subsurf=2, bevel=0.012, noise=0.002)
    flapc = box(f'cargoflap_{S}', (cx + s * 0.142, 0.705, 0.0), (0.012, 0.04, 0.125))
    part(flapc, ['pants'], lambda x, y, z, S=S: {f'hip_{S}': 1}, 'Body', subsurf=1, bevel=0.004)

    # Skischuh: Schale, Sohle mit Zehen-/Fersenblock, Schnallen
    def boot_shape(x, y, z):
        # Spitze vorne flacher
        if z < -0.05 and y > 0:
            y *= 1 - 0.55 * smooth(-0.05, -0.15, z)
        return x, y, z
    shell = ellipsoid(f'boot_{S}', (cx, 0.09, -0.025), (0.066, 0.06, 0.158), seg=20, rings=12, shape=boot_shape)
    part(shell, ['boot'], lambda x, y, z, S=S: {f'ankle_{S}': 1}, 'Body', subsurf=1)
    shaft = loft(f'shaft_{S}', [(0.1, 0.07, 0.075, cx, 0.0, None), (0.26, 0.068, 0.072, cx, 0.0, None)], n=16, cap_top=True)
    part(shaft, ['boot'], lambda x, y, z, S=S: {f'ankle_{S}': 0.6, f'knee_{S}': 0.4}, 'Body', subsurf=1)
    sole = box(f'sole_{S}', (cx, 0.038, -0.022), (0.124, 0.02, 0.32))
    part(sole, ['trim'], lambda x, y, z, S=S: {f'ankle_{S}': 1}, 'Body', subsurf=1, bevel=0.008)

# --------------------------------------------------------------------------
# Kopf: Hals, Gesicht, Ohren
# --------------------------------------------------------------------------

HEAD = {'head': 1}

neck = loft('neck', [(1.6, 0.054, 0.056, 0, 0.012, None), (1.7, 0.05, 0.052, 0, 0.012, None), (1.74, 0.052, 0.054, 0, 0.01, None)], n=16)
part(neck, ['skin'], lambda x, y, z: {'head': smooth(1.62, 1.68, y), 'torso': 1 - smooth(1.62, 1.68, y)}, 'Body', subsurf=1)


def face_shape(x, y, z):
    t = max(0.0, -y / 0.108)
    x *= 1 - 0.24 * t * t                     # Kiefer schmaler
    if z < 0:
        z -= 0.01 * t                         # Kinn leicht nach vorne
        z *= 1 - 0.08 * smooth(0.0, 0.6, abs(x) / 0.083)  # Gesicht flacher als Kugel
    else:
        z *= 1.05                             # Hinterkopf
    return x, y, z


skull = ellipsoid('skull', (0, 1.785, 0.0), (0.083, 0.108, 0.1), seg=32, rings=22, shape=face_shape)
part(skull, ['skin'], lambda x, y, z: HEAD, 'Body', subsurf=1)
nose = ellipsoid('nose', (0, 1.768, -0.1), (0.015, 0.026, 0.02), seg=12, rings=8,
                 shape=lambda x, y, z: (x * (1 + max(0, -y) * 12), y, z - max(0, -y) * 0.3))
part(nose, ['skin'], lambda x, y, z: HEAD, 'Body', subsurf=1)
for S, s in SIDES:
    ear = ellipsoid(f'ear_{S}', (s * 0.082, 1.782, 0.01), (0.011, 0.03, 0.021), seg=12, rings=8)
    part(ear, ['skin'], lambda x, y, z: HEAD, 'Body', subsurf=1)
chin = ellipsoid('chin', (0, 1.705, -0.068), (0.03, 0.022, 0.026), seg=12, rings=8)
part(chin, ['skin'], lambda x, y, z: HEAD, 'Body', subsurf=1)
lips = ellipsoid('lips', (0, 1.729, -0.088), (0.022, 0.006, 0.01), seg=12, rings=6)
part(lips, ['lips'], lambda x, y, z: HEAD, 'Body', subsurf=1)

# --------------------------------------------------------------------------
# Helm
# --------------------------------------------------------------------------

HC = (0, 1.805, 0.008)
HR = (0.113, 0.119, 0.129)


def helmet_cut(z):
    t = -z / HR[2]                             # 1 vorne, -1 hinten
    return -0.04 + 0.08 * max(t, 0) ** 1.5 - 0.02 * max(-t, 0)


bm = bmesh.new()
bm.loops.layers.uv.new('UVMap')
bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=18, radius=1.0, calc_uvs=True)
for v in bm.verts:
    x, y, z = T(v.co)
    v.co = B(HC[0] + x * HR[0], HC[1] + y * HR[1], HC[2] + z * HR[2])
cut = [v for v in bm.verts if (T(v.co)[1] - HC[1]) < helmet_cut(T(v.co)[2] - HC[2])]
bmesh.ops.delete(bm, geom=cut, context='VERTS')
helmet = new_obj('helmet', bm)
part(helmet, ['helmet'], lambda x, y, z: HEAD, 'Helmet', solid=0.014, subsurf=2, rim=False)

# --------------------------------------------------------------------------
# Brille: gebogener Rahmen, getöntes Spiegelglas, Band
# --------------------------------------------------------------------------

GC = (0.0, 1.80, 0.0)
GX, GZ = 0.12, 0.141          # Radien des Bogens (aussen)
PHI = 1.42                    # halber Öffnungswinkel


def arc_point(phi, rx, rz):
    return Vector((GC[0] + rx * math.sin(phi), GC[1], GC[2] - rz * math.cos(phi)))


def arc_normal(phi, rx, rz):
    # Normale einer Ellipse
    return Vector((math.sin(phi) / rx, 0, -math.cos(phi) / rz)).normalized()


def band(name, phis, height, depth, out, profile=8, bulge=0.0):
    """Ring-Loft entlang des Bogens; Querschnitt = abgerundetes Rechteck"""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    grid = []
    for phi in phis:
        h = height(phi)
        c = arc_point(phi, GX + out, GZ + out)
        n = arc_normal(phi, GX + out, GZ + out)
        row = []
        for k in range(profile):
            a = TAU * k / profile
            # abgerundetes Rechteck: Superellipse
            sa, ca = math.sin(a), math.cos(a)
            e = 0.35
            u = math.copysign(abs(ca) ** e, ca) * depth / 2       # entlang Normale
            v = math.copysign(abs(sa) ** e, sa) * h / 2           # nach oben
            if bulge:
                u += bulge * (1 - (v / (h / 2)) ** 2)            # Glas nach vorne gewölbt
            p = c + n * u + Vector((0, v, 0))
            row.append(bm.verts.new(B(p.x, p.y, p.z)))
        grid.append(row)
    for i in range(len(grid) - 1):
        for k in range(profile):
            k2 = (k + 1) % profile
            f = bm.faces.new((grid[i][k], grid[i][k2], grid[i + 1][k2], grid[i + 1][k]))
            for loop, (uu, vv) in zip(f.loops, ((i, k), (i, k + 1), (i + 1, k + 1), (i + 1, k))):
                loop[uv].uv = (uu / len(grid), vv / profile)
    bm.faces.new(grid[0])
    bm.faces.new(list(reversed(grid[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_obj(name, bm)


phis = [lerp(-PHI, PHI, i / 36) for i in range(37)]
frame = band('goggle_frame', phis, lambda p: 0.09 - 0.026 * (abs(p) / PHI) ** 2, 0.03, -0.012, profile=12)
part(frame, ['goggleFrame'], lambda x, y, z: HEAD, 'Goggles', subsurf=2)
lphis = [lerp(-PHI + 0.12, PHI - 0.12, i / 36) for i in range(37)]
lens = band('goggle_lens', lphis, lambda p: 0.074 - 0.024 * (abs(p) / PHI) ** 2, 0.006, 0.006, profile=12, bulge=0.006)
part(lens, ['lens'], lambda x, y, z: HEAD, 'Goggles', subsurf=2)
# Band hinten um den Helm
sphis = [lerp(PHI - 0.05, TAU - PHI + 0.05, i / 30) for i in range(31)]
strap = band('goggle_strap', sphis, lambda p: 0.042, 0.007, 0.003, profile=8)
part(strap, ['strap'], lambda x, y, z: HEAD, 'Goggles', subsurf=1)

# --------------------------------------------------------------------------
# Beanie (Alternative zum Helm) und Halstuch
# --------------------------------------------------------------------------

def rib(th, y):
    return 0.018 * math.cos(th * 22) * (1 if y > 1.80 else 0.6)


bean_rows = [
    (1.76, 0.112, 0.126, 0, 0.008, rib), (1.78, 0.116, 0.13, 0, 0.008, rib), (1.80, 0.117, 0.131, 0, 0.008, rib),
    (1.806, 0.112, 0.126, 0, 0.008, rib), (1.84, 0.111, 0.124, 0, 0.01, rib), (1.88, 0.1, 0.112, 0, 0.014, rib),
    (1.915, 0.078, 0.088, 0, 0.018, rib), (1.94, 0.045, 0.052, 0, 0.02, rib), (1.952, 0.012, 0.014, 0, 0.02, None),
]
beanie = loft('beanie', bean_rows, n=44, cap_top=True)
part(beanie, ['beanie'], lambda x, y, z: HEAD, 'Beanie', solid=0.012, subsurf=1, noise=0.002)
bm = bmesh.new()
bmesh.ops.create_icosphere(bm, subdivisions=3, radius=0.048)
for v in bm.verts:
    d = v.co.normalized()
    v.co = v.co * (1 + 0.12 * random.random()) + Vector((0, -0.02, 1.985))
pompom = new_obj('pompom', bm)
part(pompom, ['beanie'], lambda x, y, z: HEAD, 'Beanie', subsurf=1)

gaiter = loft('gaiter', [
    (1.6, 0.072, 0.074, 0, 0.012, None),
    (1.64, 0.076, 0.08, 0, 0.004, lambda th, y: 0.05 * math.sin(y * 120 + th * 2)),
    (1.67, 0.08, 0.09, 0, -0.002, lambda th, y: 0.05 * math.sin(y * 120 + th * 2)),
    (1.70, 0.088, 0.1, 0, -0.004, lambda th, y: 0.03 * math.sin(y * 120 + th * 2)),
    (1.73, 0.092, 0.108, 0, -0.002, None),
    (1.758, 0.093, 0.108, 0, 0.0, None),
], n=28)
part(gaiter, ['gaiter'], lambda x, y, z: {'head': smooth(1.62, 1.69, y), 'torso': 1 - smooth(1.62, 1.69, y)},
     'Gaiter', solid=0.008, subsurf=1, noise=0.002)

# Kopfteile 20 % grösser (um den Halsansatz), damit der Kopf zur weiten Kleidung passt
HEAD_PARTS = ('skull', 'nose', 'ear_', 'chin', 'lips', 'helmet', 'rib', 'goggle_', 'beanie', 'pompom', 'gaiter')
for ob, _, _ in PARTS:
    if ob.name.startswith(HEAD_PARTS):
        for v in ob.data.vertices:
            x, y, z = T(v.co)
            v.co = B(x * 1.2, 1.66 + (y - 1.66) * 1.2, z * 1.2)

# --------------------------------------------------------------------------
# Skelett + Gewichte
# --------------------------------------------------------------------------

arm_data = bpy.data.armatures.new('Rig')
arm = bpy.data.objects.new('Rig', arm_data)
scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for name, parent, head, tail in BONES:
    eb = arm_data.edit_bones.new(name)
    eb.head = B(*head)
    eb.tail = B(*tail)
    if parent:
        eb.parent = arm_data.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')

for ob, wfn, group in PARTS:
    groups = {}
    for v in ob.data.vertices:
        x, y, z = T(v.co)
        w = wfn(x, y, z)
        tot = sum(w.values()) or 1
        for bone, val in w.items():
            if val <= 1e-4:
                continue
            if bone not in groups:
                groups[bone] = ob.vertex_groups.new(name=bone)
            groups[bone].add([v.index], val / tot, 'REPLACE')
    ob['export_group'] = group

# Teile zu Exportobjekten zusammenfügen
EXPORT = {}
for group in ('Body', 'Helmet', 'Goggles', 'Beanie', 'Gaiter'):
    obs = [ob for ob, _, g in PARTS if g == group]
    bpy.ops.object.select_all(action='DESELECT')
    for ob in obs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = group
    ob.data.name = group
    EXPORT[group] = ob

# --------------------------------------------------------------------------
# Ambient Occlusion in Vertex-Farben backen
# --------------------------------------------------------------------------

scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 96
world = bpy.data.worlds.new('w')
scene.world = world
world.light_settings.distance = 0.1


def bake(targets, hidden):
    for ob in EXPORT.values():
        ob.hide_render = ob in hidden
    bpy.ops.object.select_all(action='DESELECT')
    for ob in targets:
        attr = ob.data.color_attributes.get('AO') or ob.data.color_attributes.new('AO', 'BYTE_COLOR', 'POINT')
        ob.data.color_attributes.active_color = attr
        try:
            ob.data.attributes.default_color_name = 'AO'
        except AttributeError:
            pass
        ob.select_set(True)
    bpy.context.view_layer.objects.active = targets[0]
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')


bake([EXPORT['Body'], EXPORT['Helmet'], EXPORT['Goggles']], hidden=[EXPORT['Beanie'], EXPORT['Gaiter']])
bake([EXPORT['Beanie']], hidden=[EXPORT['Helmet'], EXPORT['Gaiter']])
bake([EXPORT['Gaiter']], hidden=[EXPORT['Beanie']])
for ob in EXPORT.values():
    ob.hide_render = False

# AO weicher machen: nur Falten und Kontaktstellen deutlich dunkler
for ob in EXPORT.values():
    attr = ob.data.color_attributes['AO']
    for d in attr.data:
        v = d.color[0]
        v = 0.38 + 0.62 * (v ** 0.85)
        d.color = (v, v, v, 1.0)

# --------------------------------------------------------------------------
# Armature anhängen und exportieren
# --------------------------------------------------------------------------

for ob in EXPORT.values():
    ob.parent = arm
    m = ob.modifiers.new('Armature', 'ARMATURE')
    m.object = arm

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.object.select_all(action='DESELECT')
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format='GLB',
    export_yup=True,
    export_apply=False,
    export_skins=True,
    export_animations=False,
    export_morph=False,
    export_texcoords=True,
    export_normals=True,
    export_vertex_color='ACTIVE',
    export_materials='EXPORT',
    export_image_format='NONE',
    export_cameras=False,
    export_lights=False,
)

tris = sum(len(ob.data.polygons) for ob in EXPORT.values())
verts = sum(len(ob.data.vertices) for ob in EXPORT.values())
print(f'rider.glb: {verts} verts, {tris} faces, {os.path.getsize(OUT) / 1e6:.2f} MB')
