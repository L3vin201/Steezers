class_name Park
extends Node3D
## Steezers Park – erster Park (Plan des Besitzers, Dez 2026): leichter Einsteiger-Park,
## sanfter Hang (~6°), kleine Kicker, Boxen, kleine und grössere Rails, eine Tube.
## Koordinaten: d = Meter talwärts (Welt z = -d), x = quer (+ rechts von oben gesehen talwärts).
## Das Gelände ist eine Formel (height) – Physik und Bild nutzen dieselbe.

const HALF_W := 17.0          # präparierte Park-Breite / 2
const D_MIN := -60.0
const D_MAX := 660.0
const FINISH := 540.0
const END := 600.0
const STEP := 0.25

# Kicker-Modell (kicker.glb, Form ist fix – nur Grösse/Breite/Länge): gemessen im Modell
const KM_BASE := -0.0684
const KM_LIP_Y := 0.0701
const KM_LIP_Z := 0.239
const KM_SPLIT_Z := 0.12      # vor der Kerbe = Absprung, dahinter = Hügel + Landung
const KM_W := 0.69
const RAMP_K := 1.5           # Absprung etwas länger (Kante ~30°)
const BACK_K := 1.4           # Hügel/Landung etwas länger

# Kicker-Grössen
const K := {
	"XS": {"height": 0.9, "width": 6.0},
	"S": {"height": 1.3, "width": 7.0},
}

# Formen der Jibs: Höhe der Oberkante über dem Hang an Anteil t der Länge
const DOWN_LOW := [[0.0, 0.5], [0.4, 0.5], [1.0, 0.25]]
const DOWN_RAIL := [[0.0, 0.6], [0.4, 0.6], [1.0, 0.3]]
const RAINBOW_MID := [[0.0, 0.45], [0.22, 0.72], [0.5, 0.82], [0.78, 0.72], [1.0, 0.45]]

# Features wie im Plan (Abstand talwärts d, Länge, x)
var features := [
	{"type": "box", "name": "Flat Box", "d": 55.0, "len": 7.0, "x": -6.0, "h": 0.35, "w": 0.8},
	{"type": "box", "name": "Down Box", "d": 55.0, "len": 7.0, "x": 6.0, "h": 0.5, "w": 0.6, "profile": DOWN_LOW},
	{"type": "kicker", "name": "Small Jump", "size": "XS", "d": 110.0, "x": 0.0, "landing": 13.0},
	{"type": "rail", "name": "Flat Rail", "d": 160.0, "len": 8.0, "x": -6.0, "h": 0.55},
	{"type": "rail", "name": "Down Rail", "d": 160.0, "len": 8.0, "x": 6.0, "h": 0.6, "profile": DOWN_RAIL},
	{"type": "kicker", "name": "Small Jump", "size": "XS", "d": 215.0, "x": 6.0, "landing": 13.0},
	{"type": "kicker", "name": "Medium Jump", "size": "S", "d": 215.0, "x": -6.0, "landing": 16.0},
	{"type": "tube", "name": "Tube", "d": 285.0, "len": 9.0, "x": -6.0, "h": 0.78, "r": 0.32},
	{"type": "rail", "name": "Rainbow Rail", "d": 285.0, "len": 10.0, "x": 6.0, "h": 0.82, "profile": RAINBOW_MID},
	{"type": "kicker", "name": "Park Jump", "size": "S", "d": 345.0, "x": 0.0, "height": 1.7, "landing": 19.0},
	{"type": "rail", "name": "Long Rail", "d": 420.0, "len": 14.0, "x": -5.0, "h": 0.75},
	{"type": "box", "name": "Wide Box", "d": 420.0, "len": 12.0, "x": 6.0, "h": 0.5, "w": 1.2},
]

var base := PackedFloat32Array()     # Höhe der Parkmitte je STEP ab D_MIN
var kickers: Array = []              # {d, x, h, w, sy, ...}
var rails: Array = []                # {pts: PackedVector3Array (Mitte), r, kind, name}
var boxes: Array = []                # {d0, d1, x, w, profile, h}
var ramps: Array = []                # Schnee-Anfahrt vor Rails/Boxen: {d0, d1, x, w, h1}
var noise := FastNoiseLite.new()

# Echte Berge rundherum (Höhendaten Berner Oberland bei Mürren, Blick auf die Jungfrau), weich angeschlossen
const DEM_CENTER := Vector2(0.0, -300.0)   # Welt x/z, wo der Mittelpunkt der Daten liegt
const BLEND_A := Vector2(390.0, 560.0)     # innen: nur Park-Gelände (Ellipse x/z)
const BLEND_W := 650.0                     # Übergang zu den echten Bergen (m)
var dem := PackedFloat32Array()
var dem_n := 0
var dem_mpp := 1.0
var dem_rot := 0.0
var dem_alt := 0.0                         # Meter über Meer am Mittelpunkt
var dem_off := 0.0

func _init() -> void:
	noise.seed = 7
	noise.frequency = 0.02
	noise.fractal_octaves = 3
	_prepare_kickers()
	_build_base()
	_load_dem()
	_prepare_jibs()

static func smooth(a: float, b: float, x: float) -> float:
	var t := clampf((x - a) / (b - a), 0.0, 1.0)
	return t * t * (3.0 - 2.0 * t)

# ---------------------------------------------------------------- Gelände

func slope_at(d: float) -> float:
	# flacher Start, sanfter Park-Hang, flacher Auslauf, Landungen etwas steiler
	var s := 0.035 + 0.07 * smooth(10.0, 40.0, d) - 0.07 * smooth(500.0, 540.0, d)
	var extra := 0.0
	for k in kickers:
		var a: float = k.land0
		var b: float = k.land1
		extra = maxf(extra, 0.26 * smooth(a - 2.0, a + 2.0, d) * (1.0 - smooth(b - 3.0, b + 2.0, d)))
	s += extra
	if d > END: s -= 0.03 * smooth(END, END + 20.0, d)
	return s

func _build_base() -> void:
	var n := int((D_MAX - D_MIN) / STEP) + 2
	base.resize(n)
	var h := 0.0
	# Höhe bei d = 0 ist 0
	var i0 := int(-D_MIN / STEP)
	base[i0] = 0.0
	for i in range(i0 + 1, n):
		var d := D_MIN + (i - 0.5) * STEP
		h -= slope_at(d) * STEP
		base[i] = h
	h = 0.0
	for i in range(i0 - 1, -1, -1):
		var d := D_MIN + (i + 0.5) * STEP
		h += slope_at(d) * STEP
		base[i] = h

func center_h(d: float) -> float:
	var f := (clampf(d, D_MIN, D_MAX) - D_MIN) / STEP
	var i := int(f)
	i = clampi(i, 0, base.size() - 2)
	return lerpf(base[i], base[i + 1], f - i)

func _load_dem() -> void:
	var meta = JSON.parse_string(FileAccess.get_file_as_string("res://assets/terrain/alps.json"))
	var f := FileAccess.open("res://assets/terrain/alps.f32", FileAccess.READ)
	if meta == null or f == null: return
	dem_n = int(meta.n)
	dem_mpp = float(meta.mpp)
	dem_alt = float(meta.center_m)
	dem = f.get_buffer(dem_n * dem_n * 4).to_float32_array()
	# Daten so drehen, dass ihr Gefälle talwärts (-Z) zeigt
	dem_rot = float(meta.down_angle)
	dem_off = center_h(-DEM_CENTER.y) - dem_raw(0.0, 0.0)

## Höhe aus den Daten relativ zum Mittelpunkt (u = rechts, v = talwärts, Meter)
func dem_raw(u: float, v: float) -> float:
	if dem_n == 0: return 0.0
	# talwärts (v) zeigt im Bild in Richtung dem_rot
	var c := cos(dem_rot)
	var s := sin(dem_rot)
	var ix := (v * c - u * s) / dem_mpp + dem_n * 0.5
	var iy := (v * s + u * c) / dem_mpp + dem_n * 0.5
	ix = clampf(ix, 0.0, dem_n - 1.001)
	iy = clampf(iy, 0.0, dem_n - 1.001)
	var x0 := int(ix)
	var y0 := int(iy)
	var fx := ix - x0
	var fy := iy - y0
	var i := y0 * dem_n + x0
	var a := lerpf(dem[i], dem[i + 1], fx)
	var b := lerpf(dem[i + dem_n], dem[i + dem_n + 1], fx)
	return lerpf(a, b, fy)

func dem_height(x: float, z: float) -> float:
	return dem_raw(x - DEM_CENTER.x, -(z - DEM_CENTER.y)) + dem_off

## Anteil echte Berge (0 = Park-Gelände, 1 = Daten)
func dem_weight(x: float, z: float) -> float:
	if dem_n == 0: return 0.0
	var e := Vector2((x - DEM_CENTER.x) / BLEND_A.x, (z - DEM_CENTER.y) / BLEND_A.y).length()
	if e <= 1.0: return 0.0
	var r := (e - 1.0) * minf(BLEND_A.x, BLEND_A.y)
	return smoothstep(0.0, BLEND_W, r)

## Gelände (ohne Kicker/Boxen) an Welt-x, Welt-z
func height(x: float, z: float) -> float:
	var w := dem_weight(x, z)
	var hl := local_height(x, z) if w < 1.0 else 0.0
	if w <= 0.0: return hl
	return lerpf(hl, dem_height(x, z), w)

func local_height(x: float, z: float) -> float:
	var d := -z
	var h := center_h(d)
	var ax := absf(x)
	# seitliche Schneewälle und Hang hinaus zum Wald
	var t := ax - (HALF_W - 1.0)
	if t > 0.0:
		h += 2.4 * smooth(0.0, 9.0, t) + 0.06 * t + 0.0005 * t * t
		h += noise.get_noise_2d(x, z) * 1.6 * smooth(4.0, 30.0, t)
	# Startbereich oben etwas breiter flach, Ende: Auffang-Wall
	if d < -20.0: h += 0.04 * (-20.0 - d) * smooth(-20.0, -60.0, d)
	if d > END + 10.0: h += 0.12 * (d - END - 10.0)
	return h

func normal(x: float, z: float) -> Vector3:
	var e := 0.15
	var hx := height(x + e, z) - height(x - e, z)
	var hz := height(x, z + e) - height(x, z - e)
	return Vector3(-hx, 2.0 * e, -hz).normalized()

# ---------------------------------------------------------------- Kicker

func _prepare_kickers() -> void:
	for f in features:
		if f.type != "kicker": continue
		var size: Dictionary = K[f.size]
		var hgt: float = f.get("height", size.height)
		var sy := hgt / (KM_LIP_Y - KM_BASE)
		var k := {
			"d": f.d, "x": f.x, "h": hgt, "w": size.width, "sy": sy, "sx": size.width / KM_W,
			"name": f.name, "landing": f.landing,
		}
		# Ende des Modells (Landung) hinter der Lip
		var back := (KM_LIP_Z - KM_SPLIT_Z) * sy * RAMP_K + (KM_SPLIT_Z + 0.478) * sy * BACK_K
		k.end_d = f.d + back
		k.start_d = f.d - (0.478 - KM_LIP_Z) * sy * RAMP_K
		k.land0 = k.end_d - 1.0
		k.land1 = k.end_d + f.landing
		kickers.append(k)

## Kicker-Modell: Punkt im Modell -> Lage relativ zur Lip (x, y über Boden, z talwärts negativ)
static func kicker_local(p: Vector3, k: Dictionary) -> Vector3:
	var sy: float = k.sy
	var z := 0.0
	if p.z >= KM_SPLIT_Z:
		z = (p.z - KM_LIP_Z) * sy * RAMP_K
	else:
		z = (KM_SPLIT_Z - KM_LIP_Z) * sy * RAMP_K + (p.z - KM_SPLIT_Z) * sy * BACK_K
	return Vector3(p.x * k.sx, (p.y - KM_BASE) * sy, z)

func kicker_transform(k: Dictionary) -> Transform3D:
	var x: float = k.x
	var z: float = -k.d
	var s := slope_at(k.d)
	var b := Basis(Vector3.RIGHT, -atan(s))
	return Transform3D(b, Vector3(x, height(x, z) - 0.03, z))

# ---------------------------------------------------------------- Rails, Tube, Boxen

static func profile_h(profile, t: float, h: float) -> float:
	if profile == null: return h
	var p: Array = profile
	for i in range(p.size() - 1):
		var a: Array = p[i]
		var b: Array = p[i + 1]
		if t <= b[0]:
			return lerpf(a[1], b[1], (t - a[0]) / maxf(0.0001, b[0] - a[0]))
	return (p[p.size() - 1] as Array)[1]

func _prepare_jibs() -> void:
	for f in features:
		if f.type == "rail" or f.type == "tube":
			var r: float = f.get("r", 0.045)
			var pts := PackedVector3Array()
			var n := int(f.len / 0.5) + 1
			for i in n + 1:
				var t := float(i) / n
				var d: float = f.d + t * f.len
				var top := profile_h(f.get("profile"), t, f.h)
				var y := height(f.x, -d) + top - r
				pts.append(Vector3(f.x, y, -d))
			rails.append({"pts": pts, "r": r, "kind": f.type, "name": f.name})
			# Anfahrt: Schnee-Rampe bis knapp unter die Oberkante (kurz ollien zum Aufspringen)
			var top0 := profile_h(f.get("profile"), 0.0, f.h)
			ramps.append({"d0": f.d - 3.2, "d1": f.d + 0.05, "x": f.x, "w": 1.5 if f.type == "rail" else 1.9, "h1": maxf(0.0, top0 - 0.12)})
		elif f.type == "box":
			boxes.append({"d0": f.d, "d1": f.d + f.len, "x": f.x, "w": f.w, "h": f.h, "profile": f.get("profile"), "name": f.name})
			var top0b := profile_h(f.get("profile"), 0.0, f.h)
			ramps.append({"d0": f.d - 3.2, "d1": f.d + 0.02, "x": f.x, "w": f.w + 0.8, "h1": top0b - 0.02})

## Oberkante einer Box an Welt-x/z, sonst NAN
func box_top(b: Dictionary, x: float, z: float) -> float:
	var d := -z
	if d < b.d0 or d > b.d1 or absf(x - b.x) > b.w * 0.5: return NAN
	var t: float = (d - b.d0) / (b.d1 - b.d0)
	return height(b.x, z) + profile_h(b.profile, t, b.h)

## Oberkante einer Anfahrts-Rampe an Welt-x/z, sonst NAN (gerade Rampe, oben kurz flach)
func ramp_top(r: Dictionary, x: float, z: float) -> float:
	var d := -z
	if d < r.d0 or d > r.d1 or absf(x - r.x) > r.w * 0.5: return NAN
	var t := clampf((d - r.d0) / (r.d1 - r.d0 - 0.6), 0.0, 1.0)
	return height(r.x, z) + r.h1 * t
