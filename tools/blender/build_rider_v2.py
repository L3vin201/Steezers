# ==========================================================================
# build_rider_v2.py – neuer Fahrer (Plan des Besitzers, Nov 2026)
#
# Proportionen wie ein erwachsener Freeskier (~7 Köpfe): kleiner Helm,
# lange Beine, lange Arme (Hände auf Mitte Oberschenkel), lange kräftige
# Jacke bis über die Hüfte mit hohem Kragen bis zur Brille, gerade weite Hose
# bis über die Schuhe. Schlichte, saubere Formen, matte Flächen.
# Eigener Stil (Vorlage nur als Inspiration, kein Nachbau).
#
# Schritt 1 (dieses Skript): Formen bauen und Vorschau-Bilder rendern.
#   python tools/blender/build_rider_v2.py [ausgabe-ordner]
# Schritt 2 (folgt nach Freigabe): Skelett, Farbzonen, Export als GLB.
#
# Koordinaten: Blender (z oben), Figur schaut nach -y, Füsse auf z = 0.
# ==========================================================================

import math
import os
import sys

import bpy
import bmesh
from mathutils import Vector

OUT = sys.argv[-1] if len(sys.argv) > 1 and not sys.argv[-1].endswith('.py') else os.getcwd()
TAU = math.pi * 2


def lerp(a, b, t):
    return a + (b - a) * t


def smooth(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


# --------------------------------------------------------------------------
# Szene leeren, Materialien
# --------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

MATS = {}


def mat(name, color, rough=0.8, metal=0.0, sheen=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if sheen and 'Sheen Weight' in b.inputs:
        b.inputs['Sheen Weight'].default_value = sheen
    MATS[name] = m
    return m


mat('jacket', (0.025, 0.026, 0.03), 0.85, sheen=0.4)
mat('accent', (0.09, 0.095, 0.105), 0.85, sheen=0.4)
mat('pants', (0.86, 0.86, 0.84), 0.9, sheen=0.3)
mat('gloves', (0.02, 0.02, 0.022), 0.7)
mat('helmet', (0.03, 0.03, 0.035), 0.45)
mat('goggleFrame', (0.9, 0.9, 0.9), 0.5)
mat('lens', (0.05, 0.06, 0.08), 0.08, metal=0.9)
mat('boot', (0.75, 0.76, 0.78), 0.45)
mat('dark', (0.015, 0.015, 0.018), 0.6)


def obj_from_bm(name, bm, material, subsurf=2, smooth_shade=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    me.materials.append(MATS[material])
    if smooth_shade:
        for p in me.polygons:
            p.use_smooth = True
    if subsurf:
        mod = ob.modifiers.new('sub', 'SUBSURF')
        mod.levels = subsurf
        mod.render_levels = subsurf
    return ob


def loft(name, rings, material, seg=20, cap_bottom=True, cap_top=True, subsurf=2):
    """rings: Liste (z, rx, ry, cx, cy[, fn]) – Ellipsen übereinander.
    fn(angle) -> Faktor für den Radius (Falten, Abflachen)."""
    bm = bmesh.new()
    loops = []
    for ring in rings:
        z, rx, ry, cx, cy = ring[:5]
        fn = ring[5] if len(ring) > 5 else None
        loop = []
        for i in range(seg):
            a = TAU * i / seg
            k = fn(a) if fn else 1.0
            loop.append(bm.verts.new((cx + math.cos(a) * rx * k, cy + math.sin(a) * ry * k, z)))
        loops.append(loop)
    for j in range(len(loops) - 1):
        a, b = loops[j], loops[j + 1]
        for i in range(seg):
            bm.faces.new((a[i], a[(i + 1) % seg], b[(i + 1) % seg], b[i]))
    if cap_bottom:
        bm.faces.new(list(reversed(loops[0])))
    if cap_top:
        bm.faces.new(loops[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(name, bm, material, subsurf)


def tube_along(name, pts, radii, material, seg=16, subsurf=2, flat=1.0):
    """Rohr entlang einer Punktfolge (Ärmel, Beine), Radius je Punkt."""
    bm = bmesh.new()
    loops = []
    for k, (p, r) in enumerate(zip(pts, radii)):
        p = Vector(p)
        d = (Vector(pts[min(k + 1, len(pts) - 1)]) - Vector(pts[max(k - 1, 0)])).normalized()
        side = d.cross(Vector((0, 1, 0)))
        if side.length < 1e-4:
            side = Vector((1, 0, 0))
        side.normalize()
        up = side.cross(d).normalized()
        loop = []
        for i in range(seg):
            a = TAU * i / seg
            loop.append(bm.verts.new(p + side * math.cos(a) * r + up * math.sin(a) * r * flat))
        loops.append(loop)
    for j in range(len(loops) - 1):
        a, b = loops[j], loops[j + 1]
        for i in range(seg):
            bm.faces.new((a[i], a[(i + 1) % seg], b[(i + 1) % seg], b[i]))
    bm.faces.new(list(reversed(loops[0])))
    bm.faces.new(loops[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(name, bm, material, subsurf)


def rbox(name, size, loc, material, bevel=0.03, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    ob = bpy.context.active_object
    ob.name = name
    ob.scale = size
    bpy.ops.object.transform_apply(scale=True)
    m = ob.modifiers.new('bev', 'BEVEL')
    m.width = bevel
    m.segments = 4
    ob.data.materials.append(MATS[material])
    for p in ob.data.polygons:
        p.use_smooth = True
    return ob


def ellipsoid(name, r, loc, material, seg=32):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, location=loc)
    ob = bpy.context.active_object
    ob.name = name
    ob.scale = r
    bpy.ops.object.transform_apply(scale=True)
    ob.data.materials.append(MATS[material])
    for p in ob.data.polygons:
        p.use_smooth = True
    return ob


# --------------------------------------------------------------------------
# Masse (m): Gesamthöhe ~1.88 bis Helm oben, Hüfte 0.98, Schultern 1.49
# --------------------------------------------------------------------------
HIP = 0.98
SHOULDER = 1.49
HEMLINE = 0.80          # Jacke endet über der Hüfte / am oberen Oberschenkel
HELMET_C = 1.725        # Helm-Mitte
HELMET_R = 0.138

# --- Hose: zwei gerade, weite Beine bis über die Schuhe -----------------------
for s in (-1, 1):
    def fold(a, s=s):
        return 1.0 + 0.03 * math.sin(a * 3 + s) + 0.015 * math.sin(a * 5 - s)
    rings = []
    for z, r in [(0.02, 0.128), (0.05, 0.135), (0.09, 0.128), (0.13, 0.134), (0.19, 0.126), (0.32, 0.124),
                 (0.52, 0.128), (0.7, 0.134), (0.86, 0.143), (0.98, 0.15)]:
        cx = s * lerp(0.13, 0.105, smooth(0.0, 0.98, z))
        rings.append((z, r, r * 0.96, cx, -0.005, fold))
    loft(f'pant_{s}', rings, 'pants', seg=20, cap_bottom=True)
loft('pelvis', [(0.84, 0.25, 0.15, 0, 0), (0.95, 0.255, 0.155, 0, 0), (1.02, 0.25, 0.15, 0, 0)], 'pants', seg=24)

# --- Schuhe (nur Spitze schaut unter der Hose hervor) -------------------------
for s in (-1, 1):
    rbox(f'boot_{s}', (0.115, 0.27, 0.1), (s * 0.125, -0.06, 0.05), 'boot', bevel=0.04)

# --- Jacke: lang, kräftig, leicht trapezförmig, hoher Kragen -----------------
def jfold(a):
    # vorne leicht flacher (Reissverschluss), seitlich etwas voller
    return 1.0 + 0.02 * math.cos(a * 2) - 0.015 * max(0.0, -math.sin(a)) ** 4


jr = [
    (HEMLINE, 0.27, 0.19),
    (HEMLINE + 0.04, 0.285, 0.198),
    (0.98, 0.292, 0.205),
    (1.18, 0.3, 0.21),
    (1.34, 0.302, 0.205),
    (1.43, 0.29, 0.195),
    (SHOULDER - 0.01, 0.255, 0.18),
    (SHOULDER + 0.03, 0.2, 0.16),
    (SHOULDER + 0.05, 0.15, 0.145),
]
loft('jacket', [(z, rx, ry, 0, 0.005, jfold) for z, rx, ry in jr], 'jacket', seg=28)
# Schulterpasse (Akzent): Streifen über Brust und Rücken
loft('yoke', [(1.3, 0.3, 0.207, 0, 0.005, jfold), (1.36, 0.299, 0.204, 0, 0.005, jfold)], 'accent', seg=28,
     cap_bottom=False, cap_top=False, subsurf=1)
# Bund unten
loft('hem', [(HEMLINE - 0.005, 0.281, 0.196, 0, 0.005), (HEMLINE + 0.035, 0.29, 0.2, 0, 0.005)], 'accent', seg=28,
     cap_bottom=False, cap_top=False, subsurf=1)
# Kragen: hoch bis unter die Brille, oben etwas weiter
loft('collar', [(SHOULDER - 0.02, 0.16, 0.155, 0, 0.0), (1.56, 0.14, 0.142, 0, -0.008),
                (1.63, 0.148, 0.15, 0, -0.014), (1.665, 0.158, 0.16, 0, -0.016)], 'jacket', seg=24)
# Kragen-Rand (Akzent) oben
loft('collar_rim', [(1.645, 0.156, 0.158, 0, -0.016), (1.67, 0.16, 0.162, 0, -0.016)], 'accent', seg=24,
     cap_bottom=False, cap_top=False, subsurf=1)
# Reissverschluss vorne
rbox('zip', (0.01, 0.02, 0.6), (0, -0.182, 1.15), 'dark', bevel=0.004)
rbox('zip_collar', (0.01, 0.02, 0.12), (0, -0.138, 1.59), 'dark', bevel=0.004)

# --- Ärmel: lang, leicht vom Körper weg, Hände auf Mitte Oberschenkel --------
for s in (-1, 1):
    sh = (s * 0.26, 0.005, SHOULDER - 0.06)
    el = (s * 0.33, 0.03, 1.15)
    wr = (s * 0.335, -0.03, 0.86)
    pts = [sh, (s * 0.3, 0.015, 1.34), el, (s * 0.335, 0.0, 1.0), wr]
    tube_along(f'sleeve_{s}', pts, [0.105, 0.1, 0.09, 0.084, 0.08], 'jacket', seg=16)
    tube_along(f'cuff_{s}', [(s * 0.335, -0.028, 0.885), (s * 0.336, -0.032, 0.85)], [0.082, 0.076], 'accent', seg=16, subsurf=1)
    # Fäustling
    ellipsoid(f'glove_{s}', (0.052, 0.058, 0.078), (s * 0.338, -0.04, 0.785), 'gloves')
    ellipsoid(f'thumb_{s}', (0.022, 0.024, 0.04), (s * 0.31, -0.085, 0.805), 'gloves', seg=16)

# --- Helm + Brille (Gesicht verdeckt: Kragen bis zur Brille) -----------------
helm = ellipsoid('helmet', (HELMET_R, HELMET_R * 1.06, HELMET_R * 0.98), (0, 0.005, HELMET_C), 'helmet', seg=40)
# untere Hälfte des Helms flacher abschneiden (Rand)
bpy.context.view_layer.objects.active = helm
bm = bmesh.new()
bm.from_mesh(helm.data)
for v in bm.verts:
    if v.co.z < HELMET_C - 0.06:
        v.co.z = HELMET_C - 0.06 + (v.co.z - (HELMET_C - 0.06)) * 0.25
bm.to_mesh(helm.data)
bm.free()
# Band der Brille rundherum
loft('strap', [(HELMET_C - 0.035, HELMET_R * 1.01, HELMET_R * 1.07, 0, 0.005),
               (HELMET_C + 0.005, HELMET_R * 1.01, HELMET_R * 1.07, 0, 0.005)], 'goggleFrame', seg=32,
     cap_bottom=False, cap_top=False, subsurf=1)
# Brillenrahmen vorne (gebogen) und Glas
bm = bmesh.new()
W, H, R = 0.2, 0.09, HELMET_R + 0.012
cols, rows = 20, 4
grid = []
for j in range(rows + 1):
    row = []
    for i in range(cols + 1):
        u = (i / cols - 0.5)
        a = u * 2.0
        v = (j / rows - 0.5) * H
        row.append(bm.verts.new((math.sin(a) * R, -math.cos(a) * R * 1.02 + 0.0, HELMET_C - 0.03 + v)))
    grid.append(row)
for j in range(rows):
    for i in range(cols):
        bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))
bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.02)
frame = obj_from_bm('goggles', bm, 'goggleFrame', subsurf=1)
bm = bmesh.new()
grid = []
for j in range(rows + 1):
    row = []
    for i in range(cols + 1):
        u = (i / cols - 0.5) * 0.86
        a = u * 2.0
        v = (j / rows - 0.5) * H * 0.75
        row.append(bm.verts.new((math.sin(a) * (R + 0.006), -math.cos(a) * (R + 0.006) * 1.02, HELMET_C - 0.03 + v)))
    grid.append(row)
for j in range(rows):
    for i in range(cols):
        bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))
obj_from_bm('lens', bm, 'lens', subsurf=1)

# --------------------------------------------------------------------------
# Vorschau rendern: vorne, schräg, Seite, hinten
# --------------------------------------------------------------------------
world = bpy.data.worlds.new('w')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.33, 0.38, 0.46, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.7
scene.world = world
sun = bpy.data.lights.new('sun', 'SUN')
sun.energy = 3.2
sun.angle = 0.35
so = bpy.data.objects.new('sun', sun)
so.rotation_euler = (math.radians(50), 0, math.radians(-35))
scene.collection.objects.link(so)
# Boden (Schnee)
bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, 0))
floor = bpy.context.active_object
fm = mat('floor', (0.82, 0.85, 0.9), 0.9)
floor.data.materials.append(fm)

cam_data = bpy.data.cameras.new('cam')
cam_data.lens = 70
cam = bpy.data.objects.new('cam', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
scene.render.engine = 'CYCLES'
scene.cycles.samples = 48
scene.cycles.use_denoising = True
scene.cycles.device = 'CPU'
scene.render.resolution_x = 460
scene.render.resolution_y = 760
scene.render.film_transparent = False
scene.view_settings.view_transform = 'AgX' if 'AgX' in [v.identifier for v in scene.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Filmic'

target = Vector((0, 0, 0.95))
for name, ang in [('front', 0), ('three', 35), ('side', 90), ('back', 180)]:
    a = math.radians(ang)
    dist = 5.2
    cam.location = (math.sin(a) * dist, -math.cos(a) * dist, 1.05)
    d = target - Vector(cam.location)
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(OUT, f'rider_v2_{name}.png')
    bpy.ops.render.render(write_still=True)
print('fertig', OUT)
