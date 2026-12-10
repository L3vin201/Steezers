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
const STANCE := 0.152         # halber Abstand der Ski (Füsse hüftbreit)
# Ski: Länge bis Kopfhöhe (~1.80 m), breiter Park-Ski
const SKI_LEN := 0.947
const SKI_WIDE := 1.45
const SKI_THICK := 1.15
const BIND_TOP := (0.0335 + 0.0427) * SKI_THICK
const BIND_Z := 0.12          # Mitte der Bindung im Ski-Modell (vor der Ski-Mitte)
const BOOT_Z := -0.03         # Mitte des Schuhs (Körper-Raum, -Z = vorne)
# Stock: ~1.24 m, Griff-Mitte im Modell
const POLE_S := 0.65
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

var s_crouch := 0.2
var s_roll := 0.0
var s_skid := 0.0
var s_basis := Basis()
var s_bal := 0.0
var s_push := 0.0
var s_tuck := 0.0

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

func _pole() -> Node3D:
	# Ursprung des Halters = Griff-Mitte, +Y = Stock nach oben
	var holder := Node3D.new()
	var m: Node3D = load("res://assets/models/pole.glb").instantiate()
	m.scale = Vector3.ONE * POLE_S
	m.position = -POLE_GRIP * POLE_S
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
	t += dt
	var k := 1.0 - exp(-12.0 * dt)
	s_crouch = lerpf(s_crouch, rider.crouch, 1.0 - exp(-9.0 * dt))
	s_skid = lerpf(s_skid, rider.skid, k)
	var roll := 0.0
	if rider.mode == Rider.Mode.GROUND:
		var sp := rider.vel.length()
		var travel := signf(rider.vel.dot(rider.ski_dir()) + 0.001)
		roll = clampf(atan(sp * rider.turn_rate / Rider.G), -0.85, 0.85) * travel
	s_roll = lerpf(s_roll, roll, 1.0 - exp(-7.0 * dt))
	var b := rider.body
	if rider.mode == Rider.Mode.GROUND:
		b = b * Basis(Vector3(0, 0, 1), -s_roll)
		b = b * Basis(Vector3.UP, -s_skid * 1.1)
	s_basis = s_basis.slerp(b.orthonormalized(), 1.0 - exp(-25.0 * dt)) if rider.mode != Rider.Mode.CRASH else b
	global_transform = Transform3D(s_basis, rider.global_transform * rider.pos)
	_pose(dt)

## Dreht Knochen b um R (Modell-Raum), Eltern-Drehung pt. Gibt die neue Gesamt-Drehung zurück.
func _turn(acc: Dictionary, b: String, pt: Basis, r: Basis) -> Basis:
	var g: Basis = pt * (grest[b] as Basis)
	acc[b] = g.inverse() * r * g
	return r * pt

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

func _pose(dt: float) -> void:
	var acc := {}
	var air := rider.mode == Rider.Mode.AIR
	var crash := rider.mode == Rider.Mode.CRASH or rider.mode == Rider.Mode.GETUP
	var on_rail := rider.mode == Rider.Mode.RAIL
	var breath := sin(t * 1.7) * 0.008
	var I := Basis()

	# --- Beine: Schuh hält das Schienbein vorgeneigt, Knie über den Zehen, Hüfte etwas zurück
	var a := 0.3 + 0.75 * s_crouch + breath
	if crash: a = 0.95
	var thigh := a * 1.25
	var shin := a * 0.85
	for side in ["Left", "Right"]:
		var tu := _turn(acc, side + "UpLeg", I, Basis(Vector3(-1, 0, 0), thigh))
		var tl := _turn(acc, side + "Leg", tu, Basis(Vector3(-1, 0, 0), -thigh - shin))
		_turn(acc, side + "Foot", tl, Basis(Vector3(-1, 0, 0), shin))

	# --- Oberkörper: Brust leicht vor, Kopf oben, in Kurven leicht talwärts
	var lean := thigh * 0.62 + 0.06 + (Ctl.lean() * 0.05 if not air else 0.0)
	var ts := _turn(acc, "Spine", I, Basis(Vector3(1, 0, 0), lean * 0.45))
	ts = _turn(acc, "Spine1", ts, Basis(Vector3(1, 0, 0), lean * 0.35) * Basis(Vector3(0, 0, 1), s_roll * 0.2))
	ts = _turn(acc, "Spine2", ts, Basis(Vector3(1, 0, 0), lean * 0.2))
	var tn := _turn(acc, "Neck", ts, Basis(Vector3(1, 0, 0), -lean * 0.5))
	_turn(acc, "Head", tn, Basis(Vector3(1, 0, 0), -lean * 0.4))

	# --- Arme
	var bal := 0.0
	if on_rail: bal = clampf(0.45 + absf(rider.rail_theta) * 1.4, 0.0, 1.0)
	s_bal = lerpf(s_bal, bal, 1.0 - exp(-5.0 * dt))
	s_push = lerpf(s_push, rider.pushing, 1.0 - exp(-6.0 * dt))
	s_tuck = lerpf(s_tuck, rider.tuck if air else 0.0, 1.0 - exp(-8.0 * dt))
	var stroke := 0.5 - 0.5 * cos(t * 5.5)        # Stockschub 0..1
	var push := s_push * stroke
	for side in ["Left", "Right"]:
		var sx := 1.0 if side == "Left" else -1.0
		# Ziel-Richtungen im Brust-Raum (Modell: +X = links)
		var up_arm := Vector3(0.24 * sx, -1.0, 0.16)          # hängt locker, leicht vor
		var fore := Vector3(0.1 * sx, -0.72, 0.68)            # Ellbogen ~45° gebeugt
		var pole_up := Vector3(-0.1 * sx, 0.82, 0.57)          # Spitze schräg hinten
		# Balance auf der Rail: Arme seitlich
		up_arm = up_arm.lerp(Vector3(0.85 * sx, -0.55, 0.12), s_bal)
		fore = fore.lerp(Vector3(0.75 * sx, -0.25, 0.55), s_bal)
		pole_up = pole_up.lerp(Vector3(-0.05 * sx, 0.6, 0.8), s_bal)
		# Anschieben: Arme vor, Stöcke vorne einstecken
		up_arm = up_arm.lerp(Vector3(0.18 * sx, -0.75, 0.62).lerp(Vector3(0.18 * sx, -0.95, -0.25), push), s_push)
		fore = fore.lerp(Vector3(0.08 * sx, -0.35, 0.95).lerp(Vector3(0.1 * sx, -0.9, 0.2), push), s_push)
		pole_up = pole_up.lerp(Vector3(-0.08 * sx, 0.9, -0.42).lerp(Vector3(-0.1 * sx, 0.85, 0.5), push), s_push)
		# Luft (kompakt): Hände vor die Knie
		up_arm = up_arm.lerp(Vector3(0.22 * sx, -0.55, 0.8), s_tuck)
		fore = fore.lerp(Vector3(0.0, -0.35, 0.95), s_tuck)
		if crash:
			up_arm = Vector3(0.6 * sx, -0.3, 0.6)
			fore = Vector3(0.5 * sx, 0.1, 0.8)
		var tsh := ts
		var cur := tsh * _dir(side + "Arm", side + "ForeArm")
		var ta := _turn(acc, side + "Arm", tsh, _from_to(cur, ts * up_arm))
		cur = ta * _dir(side + "ForeArm", side + "Hand")
		var tf := _turn(acc, side + "ForeArm", ta, _from_to(cur, ts * fore))
		# Handgelenk so drehen, dass die Faust-Achse (kleiner Finger → Zeigefinger) = Stock nach oben
		var grip := _dir(side + "HandPinky1", side + "HandIndex1")
		cur = tf * grip
		var th := _turn(acc, side + "Hand", tf, _from_to(cur, ts * pole_up))
		# Finger um den Griff schliessen
		var curl_axis := th * grip
		for f in FINGERS:
			var tp := th
			var angs := [1.0, 1.25, 0.8]
			for i in 3:
				var bn: String = side + "Hand" + f + str(i + 1)
				if not bones.has(bn): continue
				tp = _turn(acc, bn, tp, Basis(curl_axis, -sx * angs[i]))
		var tt := th
		for i in 3:
			var bn: String = side + "HandThumb" + str(i + 1)
			if not bones.has(bn): continue
			tt = _turn(acc, bn, tt, Basis(curl_axis, -sx * 0.35))
	_apply(acc)

	# --- Haut runter und zurück, damit die Füsse auf den Ski bleiben
	var ks := SKIN_SCALE
	var drop := (THIGH * (1.0 - cos(thigh)) + SHIN * (1.0 - cos(shin))) * ks
	var back := (THIGH * sin(thigh) - SHIN * sin(shin)) * ks
	var lift := drop * 0.5 if air else 0.0
	skin.position = Vector3(0, BIND_TOP - drop + lift, back)
	for s in [[ski_l, -1.0], [ski_r, 1.0]]:
		var n: Node3D = s[0]
		var sx: float = s[1]
		n.position = Vector3(sx * STANCE, lift, BOOT_Z + BIND_Z * SKI_LEN)
		n.rotation = Vector3(0.0, sx * 0.25, 0.0) if crash else Vector3.ZERO
	_poles()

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
