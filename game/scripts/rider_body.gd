class_name RiderBody
extends Node3D
## Bild des Fahrers: Skin (Modell des Besitzers), Ski unter den Füssen, Stöcke in den Fäusten.
## Haltung: locker wie ein Freestyler – aufrecht, Knie leicht gebeugt, Arme hängen nah am Körper,
## Hände etwas vor der Hüfte, Stöcke locker schräg nach hinten. Nie wie ein Rennfahrer.
##
## Knochen werden im Modell-Raum gedreht (Modell: +Z vorne, +X links des Fahrers, +Y oben).
## T[b] = gesamte Drehung eines Knochens gegenüber der Grundhaltung (Eltern zuerst).

const SKIN_SCALE := 0.95
const THIGH := 0.375
const SHIN := 0.357
const STANCE := 0.175         # halber Abstand der Ski (Freestyle: etwas breiter als hüftbreit)
# Ski: Länge bis Kopfhöhe (~1.80 m), breiter Park-Ski
const SKI_LEN := 0.947
const SKI_WIDE := 1.45
const SKI_THICK := 1.15
const BIND_TOP := (0.0335 + 0.0427) * SKI_THICK
const BIND_Z := 0.12          # Mitte der Bindung im Ski-Modell (vor der Ski-Mitte) – wird beim Laden in die Mitte geschoben
const BOOT_Z := -0.03         # Mitte des Schuhs (Körper-Raum, -Z = vorne)
# Stock: ~1.24 m, Griff-Mitte im Modell
const POLE_S := 0.65
const POLE_THIN := 0.62       # Stock dünner als das Modell (nur quer)
const POLE_GRIP := Vector3(0.115, 0.80, 0.03)

const FINGERS := ["Index", "Middle", "Ring", "Pinky"]

var rider: Rider
var skin: Node3D
var skel: Skeleton3D
var ski_l: Node3D
var ski_r: Node3D
var pole_l: Node3D
var pole_r: Node3D
var bones := {}
var rest := {}
var grest := {}
var gpos := {}
var t := 0.0

var s_roll := 0.0
var s_skid := 0.0
var s_basis := Basis()
var s_bal := 0.0
var s_push := 0.0

# --- Bewegung: Federn (Wert, Tempo). Leicht unterdämpft, damit alles nachschwingt.
var comp := 0.25               # Einfedern: 0 gestreckt … 1 tief
var comp_v := 0.0
var fore := 0.0                # Gewicht vor (+) / zurück (−)
var fore_v := 0.0
var sep := 0.0                 # Oberkörper gegen die Ski gedreht (+ = nach links)
var sep_v := 0.0
var head := Vector2.ZERO       # Kopf: x = drehen (+ links), y = nicken (+ runter)
var head_v := Vector2.ZERO
var arm := [Vector3.ZERO, Vector3.ZERO]      # Arm-Versatz links/rechts (Brust-Raum)
var arm_v := [Vector3.ZERO, Vector3.ZERO]
var grab_s := 0.0
var flip_s := 0.0
var lift_s := 0.0
var foot_err := 0.0            # grösster Abstand Schuh–Bindung (m), für Tests
var prev_vel := Vector3.ZERO
var prev_mode := 0
var prev_charge := 0.0
var idle_t := 0.0
var look_t := 0.0
var look_at := Vector2.ZERO
var rng := RandomNumberGenerator.new()

func setup(r: Rider) -> void:
	rider = r
	skin = load("res://assets/models/rider_park.glb").instantiate()
	skin.scale = Vector3.ONE * SKIN_SCALE
	skin.rotation.y = PI
	add_child(skin)
	skel = skin.find_children("*", "Skeleton3D", true, false)[0]
	for i in skel.get_bone_count():
		var n := skel.get_bone_name(i)
		bones[n] = i
		rest[n] = skel.get_bone_rest(i).basis
		grest[n] = skel.get_bone_global_rest(i).basis
		gpos[n] = skel.get_bone_global_rest(i).origin
	for m in skin.find_children("*", "MeshInstance3D", true, false):
		(m as MeshInstance3D).cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	ski_l = _ski()
	ski_r = _ski()
	pole_l = _pole()
	pole_r = _pole()

func _ski() -> Node3D:
	var holder := Node3D.new()
	var m: Node3D = load("res://assets/models/ski.glb").instantiate()
	m.rotation.y = PI * 0.5
	m.scale = Vector3(SKI_LEN, SKI_THICK, SKI_WIDE)
	# Freestyle-Montage: Bindung (alles über dem Belag-Deck im Bindungsbereich) in die Ski-Mitte schieben
	for mi in m.find_children("*", "MeshInstance3D", true, false):
		var mesh_i := mi as MeshInstance3D
		var src := mesh_i.mesh
		var out := ArrayMesh.new()
		for si in src.get_surface_count():
			var arr := src.surface_get_arrays(si)
			arr = _split_binding(arr)
			out.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
			out.surface_set_material(si, src.surface_get_material(si))
		mesh_i.mesh = out
	m.position.y = 0.0427 * SKI_THICK
	holder.add_child(m)
	add_child(holder)
	var top := StandardMaterial3D.new()
	top.albedo_color = Color(0.07, 0.07, 0.08)
	top.roughness = 0.3
	top.clearcoat_enabled = true
	top.clearcoat = 0.4
	for mi in holder.find_children("*", "MeshInstance3D", true, false):
		(mi as MeshInstance3D).material_override = top
	return holder

## Dreiecke einzeln (ohne Index); erhöhte Dreiecke im Bindungsbereich = Bindung → um BIND_Z in die Mitte
static func _split_binding(arr: Array) -> Array:
	var v: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
	var nr: PackedVector3Array = arr[Mesh.ARRAY_NORMAL]
	var uv: PackedVector2Array = arr[Mesh.ARRAY_TEX_UV] if arr[Mesh.ARRAY_TEX_UV] != null else PackedVector2Array()
	var idx: PackedInt32Array = arr[Mesh.ARRAY_INDEX]
	var ov := PackedVector3Array()
	var on := PackedVector3Array()
	var ou := PackedVector2Array()
	for t in range(0, idx.size(), 3):
		var c := (v[idx[t]] + v[idx[t + 1]] + v[idx[t + 2]]) / 3.0
		var bind := c.y > -0.024 and c.x > -0.2 and c.x < 0.55
		for k in 3:
			var i := idx[t + k]
			ov.append(v[i] - Vector3(BIND_Z, 0, 0) if bind else v[i])
			on.append(nr[i])
			if uv.size() > 0: ou.append(uv[i])
		if bind:
			# alte Stelle flach auf Deck-Höhe zudecken (keine Löcher)
			for k in 3:
				var i := idx[t + k]
				ov.append(Vector3(v[i].x, minf(v[i].y, -0.0262), v[i].z))
				on.append(Vector3.UP)
				if uv.size() > 0: ou.append(uv[i])
	var out := []
	out.resize(Mesh.ARRAY_MAX)
	out[Mesh.ARRAY_VERTEX] = ov
	out[Mesh.ARRAY_NORMAL] = on
	if ou.size() > 0: out[Mesh.ARRAY_TEX_UV] = ou
	return out

func _pole() -> Node3D:
	# Ursprung des Halters = Griff-Mitte, +Y = Stock nach oben
	var holder := Node3D.new()
	var m: Node3D = load("res://assets/models/pole.glb").instantiate()
	var sc := Vector3(POLE_S * POLE_THIN, POLE_S, POLE_S * POLE_THIN)
	m.scale = sc
	m.position = -POLE_GRIP * sc
	holder.add_child(m)
	add_child(holder)
	var pm := StandardMaterial3D.new()
	pm.albedo_color = Color(0.1, 0.1, 0.11)
	pm.metallic = 0.55
	pm.roughness = 0.38
	for mi in holder.find_children("*", "MeshInstance3D", true, false):
		(mi as MeshInstance3D).material_override = pm
	return holder

# ---------------------------------------------------------------- jedes Bild

func _process(dt: float) -> void:
	if rider == null: return
	dt = minf(dt, 0.05)
	t += dt
	var k := 1.0 - exp(-12.0 * dt)
	s_skid = lerpf(s_skid, rider.skid, k)
	var roll := 0.0
	if rider.mode == Rider.Mode.GROUND:
		var sp := rider.vel.length()
		var travel := signf(rider.vel.dot(rider.ski_dir()) + 0.001)
		roll = clampf(atan(sp * rider.turn_rate / Rider.G) * 0.8, -0.62, 0.62) * travel
	s_roll = lerpf(s_roll, roll, 1.0 - exp(-7.0 * dt))
	var b := rider.body
	if rider.mode == Rider.Mode.GROUND:
		b = b * Basis(Vector3(0, 0, 1), -s_roll)
		b = b * Basis(Vector3.UP, -s_skid * 1.1)
	s_basis = s_basis.slerp(b.orthonormalized(), 1.0 - exp(-25.0 * dt)) if rider.mode != Rider.Mode.CRASH else b
	var at := rider.global_transform * rider.pos
	if rider.mode == Rider.Mode.CRASH or rider.mode == Rider.Mode.GETUP:
		# liegend: Ski auf der Kante → etwas anheben, damit sie nicht im Schnee stecken
		at.y += 0.13 * clampf(1.0 - s_basis.y.normalized().y, 0.0, 1.0) / 0.73
	global_transform = Transform3D(s_basis, at)
	_motion(dt)
	_pose(dt)
	prev_vel = rider.vel
	prev_mode = rider.mode
	prev_charge = rider.charge

## Feder: Beschleunigung zum Ziel, Dämpfung z (0.4 federt nach, 1 = ruhig)
static func _spring(x: float, v: float, target: float, w: float, z: float, dt: float) -> Vector2:
	v += (w * w * (target - x) - 2.0 * z * w * v) * dt
	return Vector2(x + v * dt, v)

## Bewegungs-Zustand aus der Physik: Kräfte, Landungen, Absprung, Blick
func _motion(dt: float) -> void:
	var mode := rider.mode
	var ground := mode == Rider.Mode.GROUND
	var air := mode == Rider.Mode.AIR
	var crash := mode == Rider.Mode.CRASH or mode == Rider.Mode.GETUP
	var vel := rider.vel
	var speed := vel.length()
	var accel := (vel - prev_vel) / maxf(dt, 0.001)
	if accel.length() > 60.0: accel = accel.normalized() * 60.0
	var B := s_basis.orthonormalized()
	var fwd := -B.z
	var up := B.y
	var steer := Ctl.steer()
	var lean := Ctl.lean()

	# --- Ereignisse
	if prev_mode == Rider.Mode.AIR and ground:
		var impact := maxf(0.0, -prev_vel.dot(rider.normal))
		comp_v += 0.9 + impact * 0.75
		fore_v -= impact * 0.25
		for i in 2: arm_v[i] += Vector3(0.0, 0.5 + impact * 0.2, 0.45 + impact * 0.1)
	if prev_mode == Rider.Mode.GROUND and air:
		comp_v -= 3.0 + prev_charge * 3.0      # Pop: Beine strecken
		for i in 2: arm_v[i] += Vector3(0.0, 0.45, 0.35)
	if prev_mode == Rider.Mode.RAIL and mode != Rider.Mode.RAIL:
		comp_v -= 1.5

	# --- Einfedern
	var ct := 0.16 + rider.crouch * 0.6
	if ground:
		ct += 0.12 * smoothstep(7.0, 16.0, speed)               # schneller = tiefer
		ct += 0.25 * s_push * (0.5 - 0.5 * cos(t * 5.5))       # Stockschub
		ct += (sin(t * 37.0) * 0.6 + sin(t * 23.0) * 0.4) * 0.012 * smoothstep(3.0, 12.0, speed)   # Pistenrillen
		var an := clampf(accel.dot(up), -25.0, 25.0)
		comp_v += an * 0.06 * dt * 8.0                          # Wellen, Kicker-Übergang
	if air:
		var tuck := 0.46 + 0.3 * grab_s + 0.35 * flip_s
		ct = lerpf(0.12, tuck, smoothstep(0.05, 0.3, rider.air_time))   # erst strecken, dann anziehen
	if mode == Rider.Mode.RAIL: ct = 0.32 + absf(rider.rail_theta) * 0.4
	if mode == Rider.Mode.CRASH: ct = 0.75 + 0.15 * sin(t * 6.0)
	if mode == Rider.Mode.GETUP: ct = lerpf(0.95, 0.3, clampf(rider.crash_t / 1.1, 0.0, 1.0))
	var r := _spring(comp, comp_v, ct, 11.0, 0.42, dt)
	comp = clampf(r.x, -0.05, 1.05)
	comp_v = r.y

	# --- Gewicht vor/zurück (Trägheit bei Bremsen/Schieben + Eingabe)
	var ft := 0.0
	if ground:
		ft = lean * 0.35 - s_skid * 0.25 + (0.6 if rider.surface == "kicker" else 0.0)
		fore_v += clampf(-accel.dot(fwd), -15.0, 15.0) * 0.08 * dt * 8.0
	if air:
		# nach dem Abheben aktiv nach vorne kommen (nicht mit der Kante nach hinten kippen)
		ft = clampf(rider.flip_w / Rider.FLIP_MAX, -1.0, 1.0) * 0.4 + 0.9 * (1.0 - smoothstep(0.25, 0.7, rider.air_time))
	r = _spring(fore, fore_v, ft, 7.0, 0.55, dt)
	fore = clampf(r.x, -1.0, 1.0)
	fore_v = r.y

	# --- Oberkörper gegen die Ski + Blick
	var st := 0.0
	var ht := Vector2.ZERO
	var Bi := B.inverse()
	if air:
		var sw := rider.spin_w
		st = clampf(sw * 0.11, -0.85, 0.85)                    # Schultern führen den Spin
		ht.x = clampf(sw * 0.09, -0.6, 0.6)                    # Blick voraus
		ht.y = clampf(-vel.y * 0.05, -0.15, 0.45) + flip_s * 0.3   # zur Landung schauen
	elif not crash and speed > 0.8:
		var vl := Bi * vel
		var ang := atan2(-vl.x, -vl.z)       # + = Fahrt nach links (Modell +Y)
		var sw := smoothstep(1.7, 2.3, absf(ang))
		if sw < 1.0:
			st = clampf(ang, -1.35, 1.35) * 0.75 * (1.0 - sw)
			ht.x = clampf(ang, -1.4, 1.4) * 0.3 * (1.0 - sw)
		# Switch: über die Schulter talwärts schauen
		st += signf(ang) * 0.5 * sw
		ht.x += signf(ang) * 1.0 * sw
		# in die Kurve schauen, Oberkörper leicht vorausdrehen
		ht.x += -rider.turn_rate * 0.16
		st += -rider.turn_rate * 0.06
		ht.y = 0.12 + 0.1 * comp
	if ground and rider.charge > 0.0:
		st += steer * 0.6 * rider.charge                       # für den Spin aufdrehen
		ht.x += steer * 0.25 * rider.charge
	if mode == Rider.Mode.RAIL:
		ht.y = 0.35
	# Stillstand: Gewicht verlagern, umherschauen
	if ground and speed < 0.4 and absf(steer) < 0.1:
		idle_t += dt
		look_t -= dt
		if look_t <= 0.0:
			look_t = rng.randf_range(1.8, 4.5)
			look_at = Vector2(rng.randf_range(-0.9, 0.9), rng.randf_range(-0.1, 0.3)) if rng.randf() < 0.7 else Vector2(0.0, 0.1)
		if idle_t > 1.0:
			ht = look_at
			st = look_at.x * 0.25
	else:
		idle_t = 0.0
	r = _spring(sep, sep_v, st, 8.5, 0.62, dt)
	sep = r.x
	sep_v = r.y
	var hx := _spring(head.x, head_v.x, ht.x, 9.0, 0.8, dt)
	var hy := _spring(head.y, head_v.y, ht.y, 9.0, 0.8, dt)
	head = Vector2(hx.x, hy.x)
	head_v = Vector2(hx.y, hy.y)

	# --- Arme: Trägheit + Kurven (Innenarm vor, Aussenarm etwas raus)
	var lat := clampf(accel.dot(B.x), -20.0, 20.0)     # + = Kraft nach rechts
	for i in 2:
		var sx := 1.0 if i == 0 else -1.0                 # 0 links, 1 rechts (Modell +X = links)
		var tgt := Vector3.ZERO
		if ground:
			var inside := clampf(-rider.turn_rate * sx * 0.6, -1.0, 1.0)   # >0: dieser Arm innen
			tgt += Vector3(-0.15 * sx * inside, 0.05 * absf(inside), 0.35 * inside) if inside > 0.0 else Vector3(0.25 * sx * -inside, 0.15 * -inside, -0.05 * inside)
			tgt.z -= rider.charge * 0.55                    # ausholen vor dem Pop
			tgt.y += rider.charge * 0.1
		if air:
			tgt += Vector3(0.22 * sx, 0.04, -0.12) * (1.0 - grab_s) * (1.0 - flip_s)   # locker neben dem Körper
		if mode == Rider.Mode.CRASH:
			tgt = Vector3(0.6 * sx, 0.6 + 0.5 * sin(t * 9.0 + sx), 0.4 + 0.5 * cos(t * 7.0 + sx * 2.0))
		# lockeres Pendeln
		tgt += Vector3(sin(t * 1.3 + sx) * 0.03, sin(t * 1.7 + sx * 2.0) * 0.03, sin(t * 1.1 + sx * 0.5) * 0.04)
		var av: Vector3 = arm_v[i]
		av.x += lat * 0.16 * dt                              # Kurvenkraft: Arme schwingen nach aussen
		var ax: Vector3 = arm[i]
		av += (tgt - ax) * 81.0 * dt - av * 2.0 * 0.45 * 9.0 * dt
		ax += av * dt
		arm[i] = ax.limit_length(1.2)
		arm_v[i] = av

	grab_s = lerpf(grab_s, rider.tuck if air else 0.0, 1.0 - exp(-9.0 * dt))
	flip_s = lerpf(flip_s, clampf(absf(rider.flip_w) / Rider.FLIP_MAX, 0.0, 1.0) if air else 0.0, 1.0 - exp(-6.0 * dt))
	lift_s = lerpf(lift_s, (0.1 + 0.42 * grab_s + 0.1 * flip_s) * smoothstep(0.08, 0.35, rider.air_time) if air else 0.0, 1.0 - exp(-10.0 * dt))

## Dreht Knochen b um R (Modell-Raum), Eltern-Drehung pt. Gibt die neue Gesamt-Drehung zurück.
func _turn(acc: Dictionary, b: String, pt: Basis, r: Basis) -> Basis:
	var g: Basis = pt * (grest[b] as Basis)
	acc[b] = g.inverse() * r * g
	return r * pt

## Wie _turn, aber R im eigenen (mitgedrehten) Raum. Gesamt = pt * R.
func _turnl(acc: Dictionary, b: String, pt: Basis, r: Basis) -> Basis:
	return _turn(acc, b, pt, pt * r * pt.inverse())

## Gesamt-Drehung eines Knochens: Grund-Richtung d0 → d1, Beuge-Seite f0 → f1
static func _aim(d0: Vector3, f0: Vector3, d1: Vector3, f1: Vector3) -> Basis:
	var a0 := d0.normalized()
	var b0 := (f0 - a0 * a0.dot(f0)).normalized()
	var a1 := d1.normalized()
	var b1 := (f1 - a1 * a1.dot(f1)).normalized()
	var B0 := Basis(a0, b0, a0.cross(b0))
	var B1 := Basis(a1, b1, a1.cross(b1))
	return B1 * B0.inverse()

## Zwei-Knochen-IK: gibt [Gesamt oben, Gesamt unten] zurück
func _ik(root: Vector3, target: Vector3, hint: Vector3, b0: String, b1: String, b2: String, f0: Vector3) -> Array:
	var L1 := ((gpos[b1] as Vector3) - (gpos[b0] as Vector3)).length()
	var L2 := ((gpos[b2] as Vector3) - (gpos[b1] as Vector3)).length()
	var d := target - root
	var dist := clampf(d.length(), absf(L1 - L2) + 0.01, (L1 + L2) * 0.999)
	var dn := d.normalized()
	var ca := clampf((L1 * L1 + dist * dist - L2 * L2) / (2.0 * L1 * dist), -1.0, 1.0)
	var bend := hint - dn * hint.dot(dn)
	if bend.length() < 0.001: bend = f0
	bend = bend.normalized()
	var mid := root + dn * (ca * L1) + bend * (sqrt(1.0 - ca * ca) * L1)
	var end := root + dn * dist
	var A1 := _aim((gpos[b1] as Vector3) - (gpos[b0] as Vector3), f0, mid - root, bend)
	var A2 := _aim((gpos[b2] as Vector3) - (gpos[b1] as Vector3), f0, end - mid, bend)
	return [A1, A2]

## Drehung, die Richtung a auf Richtung b bringt
static func _from_to(a: Vector3, b: Vector3) -> Basis:
	a = a.normalized()
	b = b.normalized()
	var ax := a.cross(b)
	var s := ax.length()
	if s < 1e-5: return Basis()
	return Basis(ax / s, atan2(s, a.dot(b)))

func _dir(from: String, to: String) -> Vector3:
	return ((gpos[to] as Vector3) - (gpos[from] as Vector3)).normalized()

static func _rx(a: float) -> Basis: return Basis(Vector3(1, 0, 0), a)
static func _ry(a: float) -> Basis: return Basis(Vector3(0, 1, 0), a)
static func _rz(a: float) -> Basis: return Basis(Vector3(0, 0, 1), a)

func _pose(dt: float) -> void:
	var acc := {}
	var air := rider.mode == Rider.Mode.AIR
	var crash := rider.mode == Rider.Mode.CRASH or rider.mode == Rider.Mode.GETUP
	var on_rail := rider.mode == Rider.Mode.RAIL
	var breath := sin(t * 1.6)

	# --- Ski: beide auf dem Schnee (in der Kurve Innenski höher → Innenbein mehr gebeugt), in der Luft angezogen
	var lift := lift_s
	var ski_y := [-STANCE * tan(s_roll) * (1.0 if not air else 0.0), STANCE * tan(s_roll) * (1.0 if not air else 0.0)]   # links, rechts (Körper-Raum)
	for s in [[ski_l, -1.0, 0], [ski_r, 1.0, 1]]:
		var n: Node3D = s[0]
		var sx: float = s[1]
		n.position = Vector3(sx * STANCE, lift + ski_y[s[2]], BOOT_Z)
		n.rotation = Vector3.ZERO
	skin.position = Vector3(0, BIND_TOP, 0)

	# --- Becken: tiefer und zurück beim Einfedern, kippt vor, dreht mit dem Oberkörper
	var c := clampf(comp, -0.05, 1.05)
	var hips_drop := 0.045 + 0.33 * c
	var sway := sin(t * 0.55) * 0.025 * clampf(idle_t - 1.0, 0.0, 1.0)
	var hips_off := Vector3(sway, -hips_drop + lift / SKIN_SCALE * 0.35, -(0.005 + 0.05 * c) + fore * 0.06)
	# Kurve: Hüfte nach innen (Angulation), Beine kippen parallel statt A-Form
	if not air and not crash: hips_off.x += -s_roll * 0.16
	var bal := 0.0
	if on_rail: bal = clampf(0.45 + absf(rider.rail_theta) * 1.4, 0.0, 1.0)
	s_bal = lerpf(s_bal, bal, 1.0 - exp(-5.0 * dt))
	if on_rail: hips_off.x += -rider.rail_theta * 0.12
	var reach := 0.0
	for side in ["Left", "Right"]:
		var by: float = ski_y[0 if side == "Left" else 1] + lift
		var tg := _foot_target(side, by)
		var hp0: Vector3 = (gpos["Hips"] as Vector3) + hips_off + ((gpos[side + "UpLeg"] as Vector3) - (gpos["Hips"] as Vector3))
		var Lmax: float = (((gpos[side + "Leg"] as Vector3) - (gpos[side + "UpLeg"] as Vector3)).length() + ((gpos[side + "Foot"] as Vector3) - (gpos[side + "Leg"] as Vector3)).length()) * 0.985
		var dv := hp0 - tg
		var hz := Vector2(dv.x, dv.z).length()
		if hz < Lmax:
			var need := dv.y - sqrt(Lmax * Lmax - hz * hz)
			reach = maxf(reach, need)
	hips_off.y -= reach
	var hp := 0.04 + 0.2 * c + fore * 0.16
	var HR := _ry(sep * 0.22) * _rx(hp) * _rz(sway * 1.5)
	skel.set_bone_pose_position(bones["Hips"], (gpos["Hips"] as Vector3) + hips_off)
	_turn(acc, "Hips", Basis(), HR)
	var hips_pos: Vector3 = (gpos["Hips"] as Vector3) + hips_off

	# --- Beine (IK): Fuss bleibt auf dem Ski, Knie zeigt nach vorne
	for side in ["Left", "Right"]:
		var sxm := 1.0 if side == "Left" else -1.0
		var body_y: float = ski_y[0 if side == "Left" else 1] + lift
		var target := _foot_target(side, body_y)
		var hip := hips_pos + HR * ((gpos[side + "UpLeg"] as Vector3) - (gpos["Hips"] as Vector3))
		var hint := Vector3(0.12 * sxm - s_roll * 0.45, 0.0, 1.0)      # Knie zeigen in die Kurve
		if crash: hint = Vector3(0.35 * sxm, 0.0, 1.0)
		var r := _ik(hip, target, hint, side + "UpLeg", side + "Leg", side + "Foot", Vector3(0, 0, 1))
		var A1: Basis = r[0]
		var A2: Basis = r[1]
		_turn(acc, side + "UpLeg", HR, A1 * HR.inverse())
		_turn(acc, side + "Leg", A1, A2 * A1.inverse())
		_turn(acc, side + "Foot", A2, A2.inverse() * Basis())

	# --- Oberkörper: vorgeneigt je nach Einfedern, gegen die Kurve aufgerichtet (Angulation), dreht zur Fahrt
	s_push = lerpf(s_push, rider.pushing, 1.0 - exp(-6.0 * dt))
	var stroke := 0.5 - 0.5 * cos(t * 5.5)
	var push := s_push * stroke
	var sp := 0.03 + 0.28 * c + fore * 0.22 + grab_s * 0.45 + flip_s * 0.35 + push * 0.3 + breath * 0.012
	var ang := -s_roll * 0.7 if not air else 0.0
	if on_rail: ang += rider.rail_theta * 0.5
	if crash: sp += 0.2 * sin(t * 5.0)
	var ts := _turnl(acc, "Spine", HR, _ry(sep * 0.25) * _rx(sp * 0.4) * _rz(ang * 0.35))
	ts = _turnl(acc, "Spine1", ts, _ry(sep * 0.25) * _rx(sp * 0.35) * _rz(ang * 0.35))
	ts = _turnl(acc, "Spine2", ts, _ry(sep * 0.28) * _rx(sp * 0.25 - breath * 0.01) * _rz(ang * 0.3))
	var tot := hp + sp
	var tn := _turnl(acc, "Neck", ts, _ry(head.x * 0.45) * _rx(-tot * 0.5 + head.y * 0.4) * _rz(-ang * 0.3))
	_turnl(acc, "Head", tn, _ry(head.x * 0.55) * _rx(-tot * 0.45 + head.y * 0.6) * _rz(-ang * 0.25 - s_roll * 0.1))
	# Schultern: leicht hoch beim Ausholen / in der Luft
	for side in ["Left", "Right"]:
		var sxm := 1.0 if side == "Left" else -1.0
		var sh := 0.06 * grab_s + 0.04 * (1.0 - c) * (1.0 if air else 0.0)
		_turnl(acc, side + "Shoulder", ts, _rz(-sxm * sh))

	# Schulter-Positionen für den Grab: Rumpf jetzt anwenden
	var grab_on := grab_s > 0.02
	if grab_on: _apply(acc)

	# --- Arme
	for side in ["Left", "Right"]:
		var i := 0 if side == "Left" else 1
		var sx := 1.0 if side == "Left" else -1.0
		var off: Vector3 = arm[i]
		# Grundhaltung im Brust-Raum (Modell: +X = links)
		var up_arm := Vector3(0.36 * sx, -0.92, 0.3)          # locker, Ellbogen leicht raus
		var fore_a := Vector3(0.15 * sx, -0.45, 0.88)           # Hände vor dem Körper, Hüfthöhe
		var pole_up := Vector3(-0.24 * sx, 0.6, 0.76)         # Spitzen schräg hinten und aussen
		# Balance auf der Rail: Arme seitlich
		up_arm = up_arm.lerp(Vector3(0.85 * sx, -0.55, 0.12), s_bal)
		fore_a = fore_a.lerp(Vector3(0.75 * sx, -0.25, 0.55), s_bal)
		pole_up = pole_up.lerp(Vector3(-0.05 * sx, 0.6, 0.8), s_bal)
		# Anschieben: Arme vor, Stöcke vorne einstecken
		up_arm = up_arm.lerp(Vector3(0.18 * sx, -0.75, 0.62).lerp(Vector3(0.18 * sx, -0.95, -0.25), push), s_push)
		fore_a = fore_a.lerp(Vector3(0.08 * sx, -0.35, 0.95).lerp(Vector3(0.1 * sx, -0.9, 0.2), push), s_push)
		pole_up = pole_up.lerp(Vector3(-0.08 * sx, 0.9, -0.42).lerp(Vector3(-0.1 * sx, 0.85, 0.5), push), s_push)
		# Schwung/Trägheit
		up_arm = (up_arm.normalized() + off * 0.8).normalized()
		fore_a = (fore_a.normalized() + off * 1.1).normalized()
		pole_up = (pole_up + Vector3(0, 0, -off.z * 0.3)).normalized()
		# Flip: Arme an den Körper
		up_arm = up_arm.lerp(Vector3(0.2 * sx, -0.6, 0.75), flip_s * 0.7)
		fore_a = fore_a.lerp(Vector3(-0.1 * sx, -0.3, 0.95), flip_s * 0.7)
		# Grab: andere Hand raus zur Seite (Style)
		if side == "Left":
			up_arm = up_arm.lerp(Vector3(0.75 * sx, -0.2, -0.35), grab_s)
			fore_a = fore_a.lerp(Vector3(0.7 * sx, 0.05, -0.4), grab_s)
			pole_up = pole_up.lerp(Vector3(0.1 * sx, 0.4, 0.9), grab_s)
		var cur := ts * _dir(side + "Arm", side + "ForeArm")
		var TA := _from_to(cur, ts * up_arm) * ts
		cur = TA * _dir(side + "ForeArm", side + "Hand")
		var TF := _from_to(cur, ts * fore_a) * TA
		if side == "Right" and grab_on:
			# Grab: rechte Hand an die Aussenkante des rechten Ski, unter dem Schuh
			var sh := skel.get_bone_global_pose(bones["RightArm"]).origin
			var ski_skel := Vector3(-(STANCE + 0.15), (lift + ski_y[1]) + 0.07, -(BOOT_Z - 0.06)) / SKIN_SCALE
			var target := ski_skel
			var ik := _ik(sh, target, Vector3(-1.0, 0.2, -0.2), "RightArm", "RightForeArm", "RightHand", Vector3(0, 0, -1))
			var ga: Basis = ik[0]
			var gf: Basis = ik[1]
			TA = Basis(TA.get_rotation_quaternion().slerp(ga.get_rotation_quaternion(), grab_s))
			TF = Basis(TF.get_rotation_quaternion().slerp(gf.get_rotation_quaternion(), grab_s))
			pole_up = pole_up.lerp(Vector3(0.3, 0.1, 0.95), grab_s)     # Stock liegt nach hinten
		var ta := _turn(acc, side + "Arm", ts, TA * ts.inverse())
		var tf := _turn(acc, side + "ForeArm", ta, TF * ta.inverse())
		# Handgelenk so drehen, dass die Faust-Achse (kleiner Finger → Zeigefinger) = Stock nach oben
		var grip := _dir(side + "HandPinky1", side + "HandIndex1")
		cur = tf * grip
		var th := _turn(acc, side + "Hand", tf, _from_to(cur, ts * pole_up))
		# Finger um den Griff schliessen
		var curl_axis := th * grip
		for f in FINGERS:
			var tp := th
			var angs := [1.0, 1.25, 0.8]
			for j in 3:
				var bn: String = side + "Hand" + f + str(j + 1)
				if not bones.has(bn): continue
				tp = _turn(acc, bn, tp, Basis(curl_axis, -sx * angs[j]))
		var tt := th
		for j in 3:
			var bn: String = side + "HandThumb" + str(j + 1)
			if not bones.has(bn): continue
			tt = _turn(acc, bn, tt, Basis(curl_axis, -sx * 0.35))
	_apply(acc)
	_poles()
	# Prüfen: Schuh (Knöchel) wirklich auf dem Ski? (für Tests: foot_err)
	for side in ["Left", "Right"]:
		var by: float = ski_y[0 if side == "Left" else 1] + lift
		var want := _foot_target(side, by)
		var got := skel.get_bone_global_pose(bones[side + "Foot"]).origin
		foot_err = maxf(foot_err, got.distance_to(want) * SKIN_SCALE)

## Ziel des Knöchels (Skelett-Raum): mitten auf dem Ski (Ski bei ±STANCE, Höhe by)
func _foot_target(side: String, by: float) -> Vector3:
	var f: Vector3 = gpos[side + "Foot"]
	return Vector3((STANCE if side == "Left" else -STANCE) / SKIN_SCALE, f.y + by / SKIN_SCALE, f.z)

func _apply(acc: Dictionary) -> void:
	for n in acc:
		var r: Basis = rest[n]
		var add: Basis = acc[n]
		skel.set_bone_pose_rotation(bones[n], (r * add).get_rotation_quaternion())
	skel.force_update_all_bone_transforms()

func _bone_pos(n: String) -> Vector3:
	return skel.global_transform * skel.get_bone_global_pose(bones[n]).origin

func _poles() -> void:
	for s in [[pole_l, "Left"], [pole_r, "Right"]]:
		var p: Node3D = s[0]
		var side: String = s[1]
		var hand := _bone_pos(side + "Hand")
		var idx := _bone_pos(side + "HandIndex1")
		var pky := _bone_pos(side + "HandPinky1")
		var mid2 := _bone_pos(side + "HandMiddle2")
		# Achse durch die Faust, Mitte zwischen Knöcheln und eingerollten Fingern
		var y := (idx - pky).normalized()
		var center := (idx + pky) * 0.5 * 0.55 + mid2 * 0.45
		center = center.lerp(hand, 0.12)
		var fwd := -global_transform.basis.z.normalized()
		var x := y.cross(fwd).normalized()
		if x.length() < 0.1: x = global_transform.basis.x.normalized()
		var z := x.cross(y).normalized()
		p.global_transform = Transform3D(Basis(x, y, z), center)
