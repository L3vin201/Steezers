class_name Rider
extends Node3D
## Fahrer-Physik (eigene, 120 Hz): Schnee, Kicker, Boxen, Rails mit echtem Balancieren,
## Luft (Drehung nur beim Absprung), Landung, Sturz, Aufstehen, Marker.
## pos = Punkt unter der Mitte der Ski auf der Oberfläche.

enum Mode { GROUND, AIR, RAIL, CRASH, GETUP }

const G := 9.81
const MU_SNOW := 0.05
const MU_BOX := 0.09
const MU_RAIL := 0.11
const DRAG := 0.0034          # 0.5·ρ·CdA / m
const CARVE_R := 9.0          # engster Carving-Radius bei hohem Tempo (m)
const CARVE_R_SLOW := 4.0     # engster Radius bei wenig Tempo (gerutscht)
const PIVOT := 1.8            # Drehen im Stand (rad/s)
const GRIP_SNOW := 10.0
const GRIP_BOX := 0.7
const PUSH_MAX := 5.5         # bis zu diesem Tempo mit Stöcken anschieben
const LAND_TOL := 0.87        # ~50° – Landehilfe richtet den Rest aus
const TILT_TOL := 0.8         # ~46° Schräglage bei der Landung
const IMPACT_MAX := 11.0
const SPIN_MAX := 7.5         # rad/s kompakt
const SPIN_OPEN := 6.0        # rad/s offen (reicht für einen 180 aus dem Stand)
const FLIP_MAX := 5.0
const TAKEOFF_WIN := 0.35

signal toast(text: String)

var park: Park
var mode := Mode.GROUND
var pos := Vector3.ZERO
var vel := Vector3.ZERO
var yaw := 0.0                # Richtung der Skispitzen (0 = talwärts, -Z)
var body := Basis()           # Lage des Fahrers (Luft/Sturz)
var normal := Vector3.UP
var surface := "snow"
var on_box := false

# Eingabe/Haltung (für das Bild)
var charge := 0.0             # Absprung aufladen (0..1)
var crouch := 0.0
var turn_rate := 0.0
var skid := 0.0
var pushing := 0.0
var air_time := 0.0
var spin_w := 0.0
var flip_w := 0.0
var tuck := 0.0
var since_takeoff := 0.0
var takeoff_input := Vector2.ZERO
var lean_hold := 0.0          # wie lange W/S schon gehalten wird (lang gehalten = Anschieben, kein Flip)
var pivot_out := false        # von der Rail: Ski schnell heraus drehen (Oberkörper schaut schon talwärts)

# Rail
var rail: Dictionary = {}
var rail_s := 0.0             # Position entlang (m)
var rail_theta := 0.0         # Balance-Winkel (+ = nach rechts)
var rail_omega := 0.0
var rail_cool := 0.0

# Sturz
var crash_t := 0.0
var crash_spin := Vector3.ZERO
var crash_side := 1.0
var spin_dir := 0.0           # laufender Spin: +1 links, -1 rechts, 0 keiner
var realign := false          # nach Querlandung: Ski auf dem Schnee in Fahrtrichtung ausdrehen

# Marker / Neustart
var marker_set := false
var marker_pos := Vector3.ZERO
var marker_yaw := 0.0
var start_pos := Vector3.ZERO
var restart_hold := 0.0
var marker_prev := false
var restart_prev := false
var jump_prev := false

var rng := RandomNumberGenerator.new()

func setup(p: Park, start_d: float, start_x := 0.0) -> void:
	park = p
	rng.seed = 5
	start_pos = Vector3(start_x, 0.0, -start_d)
	start_pos.y = park.height(start_pos.x, start_pos.z)
	respawn(start_pos, 0.0)

func respawn(p: Vector3, y: float) -> void:
	mode = Mode.GROUND
	pos = p
	pos.y = surface_at(p, p.y + 2.0).h
	vel = Vector3.ZERO
	yaw = y
	body = Basis(Vector3.UP, yaw)
	charge = 0.0
	rail = {}
	crash_t = 0.0

# ---------------------------------------------------------------- Oberfläche

## Höchste Oberfläche unter p (Schnee, Box, Kicker), nur was unter from_y liegt
func surface_at(p: Vector3, from_y: float) -> Dictionary:
	var h := park.height(p.x, p.z)
	var n := park.normal(p.x, p.z)
	var kind := "snow"
	for b in park.boxes:
		var t := park.box_top(b, p.x, p.z)
		if not is_nan(t) and t > h and t <= from_y + 0.05:
			var e := 0.2
			var ta := park.box_top(b, p.x, p.z + e)
			var tb := park.box_top(b, p.x, p.z - e)
			if is_nan(ta): ta = t
			if is_nan(tb): tb = t
			var dhdz := (ta - tb) / (2.0 * e)
			h = t
			n = Vector3(0, 1, -dhdz).normalized()
			kind = "box"
	for r in park.ramps:
		var t := park.ramp_top(r, p.x, p.z)
		if not is_nan(t) and t > h and t <= from_y + 0.05:
			var e := 0.2
			var ta := park.ramp_top(r, p.x, p.z + e)
			var tb := park.ramp_top(r, p.x, p.z - e)
			if is_nan(ta): ta = t
			if is_nan(tb): tb = t
			h = t
			n = Vector3(0, 2.0 * e, -(ta - tb)).normalized()
			kind = "snow"
	var space := get_world_3d().direct_space_state if is_inside_tree() else null
	if space:
		var q := PhysicsRayQueryParameters3D.create(Vector3(p.x, from_y + 0.05, p.z), Vector3(p.x, h - 0.05, p.z))
		q.collision_mask = 1 << (World.KICKER_LAYER - 1)
		q.hit_back_faces = false
		var hit := space.intersect_ray(q)
		if hit and hit.position.y > h:
			h = hit.position.y
			n = hit.normal
			kind = "kicker"
	return {"h": h, "n": n, "kind": kind}

func ski_dir() -> Vector3:
	return Vector3(-sin(yaw), 0.0, -cos(yaw))

# ---------------------------------------------------------------- Takt

func _physics_process(dt: float) -> void:
	lean_hold = lean_hold + dt if absf(Ctl.lean()) > 0.3 else 0.0
	_meta_input(dt)
	match mode:
		Mode.GROUND: _ground(dt)
		Mode.AIR: _air(dt)
		Mode.RAIL: _rail(dt)
		Mode.CRASH: _crash(dt)
		Mode.GETUP: _getup(dt)

func _meta_input(dt: float) -> void:
	var m := Ctl.marker()
	if m and not marker_prev and (mode == Mode.GROUND):
		marker_set = true
		marker_pos = pos
		marker_yaw = yaw
		toast.emit("Marker set")
	marker_prev = m
	var r := Ctl.restart()
	if r:
		restart_hold += dt
		if restart_hold >= 2.0 and restart_hold - dt < 2.0:
			marker_set = false
			respawn(start_pos, 0.0)
			toast.emit("New run")
	else:
		if restart_prev and restart_hold < 2.0:
			if marker_set:
				respawn(marker_pos, marker_yaw)
				toast.emit("Back to marker")
			else:
				respawn(start_pos, 0.0)
				toast.emit("Back to start")
		restart_hold = 0.0
	restart_prev = r

# ---------------------------------------------------------------- Boden

func _ground(dt: float) -> void:
	var steer := Ctl.steer()
	var lean := Ctl.lean()
	var jump := Ctl.jump()
	var brake := Ctl.brake()
	var s := surface_at(pos, pos.y + 0.3)
	normal = s.n
	surface = s.kind
	var n: Vector3 = normal
	var speed := vel.length()

	# Drehen: Carving-Radius bei Tempo, Drehen auf der Stelle langsam
	var R := lerpf(CARVE_R_SLOW, CARVE_R, smoothstep(4.0, 16.0, speed))
	var w := steer * maxf(speed / R, PIVOT * (1.0 - smoothstep(1.0, 4.0, speed)) + speed / R)
	w = clampf(w, -2.6, 2.6)
	if surface == "box": w *= 0.25
	turn_rate = lerpf(turn_rate, w, 1.0 - exp(-14.0 * dt))
	yaw -= turn_rate * dt

	# nach Querlandung: Ski rutschen quer und drehen in Fahrtrichtung (vorwärts oder switch)
	var slide := 0.0
	if realign:
		var vh := Vector3(vel.x, 0.0, vel.z)
		var fw0 := ski_dir()
		fw0.y = 0.0
		if vh.length() < 0.5:
			realign = false
		else:
			var a := atan2(fw0.cross(vh).y, fw0.dot(vh))
			var dlt := a if absf(a) <= PI * 0.5 else a - signf(a) * PI
			yaw += clampf(dlt, -3.2 * dt, 3.2 * dt)
			slide = clampf(absf(dlt) / 0.8, 0.0, 1.0)
			if absf(dlt) < 0.05: realign = false

	# Ski-Achse in der Ebene der Oberfläche
	var f := ski_dir()
	f = (f - n * f.dot(n)).normalized()
	var side := f.cross(n).normalized()

	# Schwerkraft entlang des Hangs
	var gvec := Vector3(0, -G, 0)
	var acc := gvec - n * gvec.dot(n)
	vel = vel - n * vel.dot(n)

	# Reibung + Luftwiderstand
	var mu := MU_BOX if surface == "box" else MU_SNOW
	speed = vel.length()
	if speed > 0.01:
		var dir := vel / speed
		acc -= dir * (mu * G * n.y + DRAG * speed * speed)
		# Bremsen (Ski quer stellen)
		skid = move_toward(skid, 1.0 if brake and speed > 0.5 else 0.0, dt * 4.0)
		acc -= dir * skid * 4.2
		acc -= dir * slide * 3.0           # quer rutschen bremst
		acc -= dir * absf(turn_rate) * speed * 0.06 * smoothstep(0.6, 1.6, absf(turn_rate))   # enge Kurve: Drift bremst
	else:
		skid = move_toward(skid, 0.0, dt * 4.0)
		# Stillstand: Haftreibung hält, wenn der Hang flach ist
		if acc.length() < mu * G * 1.6: acc = Vector3.ZERO

	# Anschieben mit den Stöcken
	pushing = move_toward(pushing, 1.0 if lean > 0.3 and speed < PUSH_MAX and charge == 0.0 else 0.0, dt * 3.0)
	if pushing > 0.0:
		acc += f * signf(f.dot(vel) + 0.001) * 1.4 * pushing

	vel += acc * dt

	# Seitlicher Halt der Kanten (Carving)
	var vl := vel.dot(side)
	var grip := GRIP_BOX if surface == "box" else GRIP_SNOW
	grip = lerpf(grip, 0.8, slide)          # beim Ausdrehen rutschen statt hart stoppen
	vel -= side * vl * (1.0 - exp(-grip * dt))

	# Absprung aufladen / Pop
	if jump:
		charge = minf(1.0, charge + dt / 0.3)
	elif jump_prev and charge > 0.0:
		vel += n * (1.6 + 1.8 * charge)
		takeoff_input = Vector2(steer, _flip_lean(lean))
		since_takeoff = 0.0
		charge = 0.0
		_leave_ground(true)
		jump_prev = jump
		return
	jump_prev = jump
	crouch = lerpf(crouch, clampf(0.35 * absf(turn_rate) / 1.5 + charge * 0.8 + skid * 0.3, 0.0, 1.0), 1.0 - exp(-8.0 * dt))
	takeoff_input = Vector2(steer, _flip_lean(lean))

	# Bewegen + an die Oberfläche halten oder abheben
	var np := pos + vel * dt
	var ns := surface_at(np, np.y + 0.5)
	if ns.h > np.y + 0.35 and ns.kind == "kicker" and s.kind != "kicker":
		_crash_now("Hit the side")
		return
	var gap: float = np.y - ns.h
	if gap > 0.03:
		pos = np
		_leave_ground(false)
		return
	pos = Vector3(np.x, ns.h, np.z)
	if ns.kind != surface and vel.dot(ns.n) < -IMPACT_MAX:
		_crash_now("Too hard")
		return
	normal = ns.n
	vel = vel - normal * vel.dot(normal)
	body = _ground_basis()
	_check_rail()

## Flip nur bei frisch gedrücktem W/S (nicht wenn W schon lange zum Anschieben gehalten wird)
func _flip_lean(lean: float) -> float:
	return lean if absf(lean) > 0.5 and lean_hold < 0.4 else 0.0

func _ground_basis() -> Basis:
	var f := ski_dir()
	var n := normal
	f = (f - n * f.dot(n)).normalized()
	var x := n.cross(-f).normalized()
	return Basis(x, n, -f)

func _leave_ground(popped: bool) -> void:
	mode = Mode.AIR
	pivot_out = false
	air_time = 0.0
	if not popped:
		since_takeoff = 0.0
	spin_w = 0.0
	flip_w = 0.0
	spin_dir = 0.0
	body = _ground_basis()

# ---------------------------------------------------------------- Luft

func _air(dt: float) -> void:
	var steer := Ctl.steer()
	var lean := Ctl.lean()
	var grab := Ctl.grab()
	air_time += dt
	since_takeoff += dt
	tuck = move_toward(tuck, 1.0 if grab else 0.0, dt * 4.0)
	# Drehimpuls nur im Absprung-Fenster
	if since_takeoff < TAKEOFF_WIN:
		var sx := takeoff_input.x if absf(takeoff_input.x) > absf(steer) else steer
		var fl := _flip_lean(lean)
		var sy := takeoff_input.y if absf(takeoff_input.y) > absf(fl) else fl
		if spin_dir != 0.0 or absf(sx) > 0.3: sy = 0.0      # Spin hat Vorrang, kein ungewollter Flip
		if pivot_out:
			spin_w = -sx * SPIN_MAX * 1.6
		elif absf(sx) > 0.3 and spin_dir == 0.0:
			spin_dir = -signf(sx)
		flip_w = -sy * FLIP_MAX * (0.0 if pivot_out else 1.0)
	var rate := 1.0 if pivot_out else lerpf(0.7, 1.0, tuck)      # Flip kompakt schneller
	if spin_dir != 0.0 and not pivot_out:
		var w := lerpf(SPIN_OPEN, SPIN_MAX, tuck)
		var holding := since_takeoff < TAKEOFF_WIN or (absf(steer) > 0.3 and -signf(steer) == spin_dir)
		spin_w = spin_dir * w
		if not holding:
			# bis zur nächsten halben Drehung (vorwärts oder switch zur Fahrtrichtung) fertig drehen
			var vh := Vector3(vel.x, 0.0, vel.z)
			var fw := -body.z
			fw.y = 0.0
			if vh.length() > 0.3 and fw.length() > 0.1:
				var a := atan2(fw.cross(vh).y, fw.dot(vh))
				var rem := fposmod(spin_dir * a, PI)
				if rem < 0.12 or rem > PI - 0.02:
					body = Basis(Vector3.UP, spin_dir * minf(rem, 0.12) if rem < 0.12 else 0.0) * body
					spin_w = 0.0
					spin_dir = 0.0
				elif rem < w * dt:
					body = Basis(Vector3.UP, spin_dir * rem) * body
					spin_w = 0.0
					spin_dir = 0.0
	if pivot_out and spin_w != 0.0:
		# Ski stoppen, sobald sie wieder in Fahrtrichtung zeigen (vor- oder rückwärts)
		var vh := Vector3(vel.x, 0.0, vel.z)
		var fw := -body.z
		fw.y = 0.0
		if vh.length() > 0.5 and fw.length() > 0.1:
			var mis := fw.normalized().angle_to(vh.normalized())
			mis = minf(mis, PI - mis)
			if mis < 0.1 and since_takeoff > 0.03:
				spin_w = 0.0
				since_takeoff = TAKEOFF_WIN
	# Drehen um die Hochachse (Spin) und die Querachse (Flip)
	body = Basis(Vector3.UP, spin_w * dt) * body
	if flip_w != 0.0:
		body = Basis(body.x.normalized(), flip_w * rate * dt) * body
	else:
		# ohne Flip: Körper ruhig halten, leicht zur Landung ausrichten
		var target := Vector3.UP
		var up := body.y
		var ax := up.cross(target)
		if ax.length() > 0.001:
			var ang := minf(up.angle_to(target), 1.6 * dt)
			body = Basis(ax.normalized(), ang) * body
	body = body.orthonormalized()
	crouch = lerpf(crouch, 0.25 + 0.6 * tuck, 1.0 - exp(-6.0 * dt))

	vel += Vector3(0, -G, 0) * dt
	vel -= vel * DRAG * vel.length() * dt
	var np := pos + vel * dt
	pos = np
	if _check_rail(): return
	var s := surface_at(pos, pos.y + 0.6)
	if pos.y <= s.h:
		pos.y = s.h
		_land(s)

func _land(s: Dictionary) -> void:
	var n: Vector3 = s.n
	var up := body.y
	var tilt := up.angle_to(n)
	var fwd := -body.z
	var vh := vel - n * vel.dot(n)
	var mis := 0.0
	if vh.length() > 1.0:
		var fh := (fwd - n * fwd.dot(n)).normalized()
		mis = fh.angle_to(vh.normalized())
		mis = minf(mis, PI - mis)   # vorwärts oder switch
	var impact := -vel.dot(n)
	if tilt > TILT_TOL:
		_crash_now("Landed off balance")
		return
	if impact > IMPACT_MAX:
		_crash_now("Too hard")
		return
	mode = Mode.GROUND
	normal = n
	surface = s.kind
	var fh := fwd - n * fwd.dot(n)
	fh.y = 0.0
	if fh.length() > 0.01:
		fh = fh.normalized()
		yaw = atan2(-fh.x, -fh.z)
	vel = vel - n * vel.dot(n)
	# harte Landung kostet Tempo
	vel *= 1.0 - clampf(impact / 40.0, 0.0, 0.2)
	crouch = clampf(0.3 + impact / 8.0, 0.0, 1.0)
	spin_w = 0.0
	flip_w = 0.0
	spin_dir = 0.0
	tuck = 0.0
	realign = mis > 0.12
	body = _ground_basis()
	if air_time > 0.6: toast.emit("")

# ---------------------------------------------------------------- Rails

## Kein Einrasten: Füsse müssen wirklich auf der Rail sein.
func _check_rail() -> bool:
	if rail_cool > 0.0:
		rail_cool -= get_physics_process_delta_time()
		return false
	for r in park.rails:
		var pts: PackedVector3Array = r.pts
		var rad: float = r.r
		# grobe Vorprüfung
		if absf(pos.x - pts[0].x) > 1.5: continue
		var z0 := pts[0].z
		var z1 := pts[pts.size() - 1].z
		if pos.z > maxf(z0, z1) + 0.3 or pos.z < minf(z0, z1) - 0.3: continue
		var best := _rail_closest(pts, pos)
		var c: Vector3 = best.p
		var top := c.y + rad
		var off := pos - c
		var lateral := off.x
		if absf(lateral) > rad + 0.16: continue
		if pos.y < top - 0.12 or pos.y > top + 0.2: continue
		if vel.y > 1.0 and mode == Mode.AIR: continue
		_enter_rail(r, best.s, lateral)
		return true
	return false

func _rail_closest(pts: PackedVector3Array, p: Vector3) -> Dictionary:
	var best_d := INF
	var best := {}
	var acc := 0.0
	for i in pts.size() - 1:
		var a := pts[i]
		var b := pts[i + 1]
		var ab := b - a
		var l := ab.length()
		var t := clampf((p - a).dot(ab) / (l * l), 0.0, 1.0)
		var q := a + ab * t
		var dd := Vector2(p.x - q.x, p.z - q.z).length() + absf(p.y - q.y) * 0.2
		if dd < best_d:
			best_d = dd
			best = {"p": q, "s": acc + l * t}
		acc += l
	return best

func _rail_point(s: float) -> Dictionary:
	var pts: PackedVector3Array = rail.pts
	var acc := 0.0
	for i in pts.size() - 1:
		var l := pts[i].distance_to(pts[i + 1])
		if s <= acc + l:
			var t := (s - acc) / l
			return {"p": pts[i].lerp(pts[i + 1], t), "t": (pts[i + 1] - pts[i]) / l, "end": false}
		acc += l
	var n := pts.size()
	return {"p": pts[n - 1], "t": (pts[n - 1] - pts[n - 2]).normalized(), "end": true}

func _rail_len() -> float:
	var pts: PackedVector3Array = rail.pts
	var acc := 0.0
	for i in pts.size() - 1: acc += pts[i].distance_to(pts[i + 1])
	return acc

func _enter_rail(r: Dictionary, s: float, lateral: float) -> void:
	rail = r
	rail_s = s
	mode = Mode.RAIL
	surface = r.kind
	var t: Vector3 = _rail_point(s).t
	var along := vel.dot(t)
	var cross := vel - t * along
	cross.y = 0.0
	# Seitliche Abweichung und Quer-Tempo werfen aus dem Gleichgewicht
	rail_theta = clampf(lateral * 1.6 + rng.randf_range(-0.03, 0.03), -0.4, 0.4)
	rail_omega = clampf(cross.dot(Vector3(1, 0, 0)) * 0.9, -1.2, 1.2)
	vel = t * along
	if vel.y < -0.5 and along < 0.0: vel = t * absf(along)
	spin_w = 0.0
	flip_w = 0.0
	# Ski bleiben, wie sie aufgesetzt haben (quer = Slide, längs = Lipslide)
	var fwd := -body.z
	fwd.y = 0.0
	if fwd.length() > 0.01:
		fwd = fwd.normalized()
		yaw = atan2(-fwd.x, -fwd.z)

func _rail(dt: float) -> void:
	var steer := Ctl.steer()
	var info := _rail_point(rail_s)
	var t: Vector3 = info.t
	var along := vel.dot(t)
	var speed := absf(along)
	# Hang der Rail + Reibung
	var a := -G * t.y
	a -= signf(along) * MU_RAIL * G * sqrt(maxf(0.0, 1.0 - t.y * t.y))
	a -= signf(along) * DRAG * along * along
	along += a * dt
	rail_s += along * dt
	# Balance: umgekehrtes Pendel, Fahrer gleicht mit Gewicht aus
	var noise := rng.randf_range(-1.0, 1.0) * 0.35
	var acc := 3.0 * sin(rail_theta) - 1.2 * rail_omega + 4.5 * steer + noise
	rail_omega += acc * dt
	rail_theta += rail_omega * dt
	crouch = lerpf(crouch, 0.45, 1.0 - exp(-6.0 * dt))
	var info2 := _rail_point(rail_s)
	t = info2.t
	vel = t * along
	var rad: float = rail.r
	pos = info2.p + Vector3(0, rad, 0)
	var side := Vector3(1, 0, 0)
	var up := Vector3.UP.rotated(t.normalized(), -rail_theta)
	var f := ski_dir()
	var tf := (f - up * f.dot(up)).normalized()
	body = Basis(up.cross(-tf).normalized(), up, -tf).orthonormalized()
	var fell := absf(rail_theta) > 0.6
	# Absprung von der Rail: aufladen + loslassen
	var jump := Ctl.jump()
	var popped := false
	if jump:
		charge = minf(1.0, charge + dt / 0.3)
	elif jump_prev and charge > 0.0:
		popped = true
		vel += Vector3.UP * (1.0 + 1.0 * charge)
		charge = 0.0
	jump_prev = jump
	if info2.end or rail_s < 0.0 or fell or speed < 0.3 or popped:
		mode = Mode.AIR
		air_time = 0.0
		# beim Verlassen kann man sich heraus drehen (z. B. 90 out)
		since_takeoff = TAKEOFF_WIN if fell else 0.0
		takeoff_input = Vector2(Ctl.steer(), 0.0)
		pivot_out = not fell
		spin_w = 0.0
		flip_w = 0.0
		rail_cool = 0.25
		if fell:
			vel += side * signf(rail_theta) * 1.4 + Vector3.UP * 0.3
			body = Basis(t.normalized(), -rail_theta * 0.6) * Basis(Vector3.UP, yaw)
			toast.emit("Lost balance")
		else:
			body = Basis(Vector3.UP, yaw)
		rail = {}

# ---------------------------------------------------------------- Sturz

func _crash_now(why: String) -> void:
	mode = Mode.CRASH
	crash_t = 0.0
	crash_spin = Vector3.ZERO
	spin_dir = 0.0
	# auf die Seite, zu der der Schwung zieht (sonst zufällig)
	var side_v := vel.dot(body.x)
	crash_side = signf(side_v) if absf(side_v) > 0.5 else (1.0 if rng.randf() < 0.5 else -1.0)
	toast.emit(why)
	rail = {}

func _crash(dt: float) -> void:
	crash_t += dt
	var s := surface_at(pos, pos.y + 0.6)
	if pos.y > s.h + 0.02:
		vel += Vector3(0, -G, 0) * dt
	else:
		pos.y = s.h
		var n: Vector3 = s.n
		vel = vel - n * minf(0.0, vel.dot(n))
		var gvec := Vector3(0, -G, 0)
		vel += (gvec - n * gvec.dot(n)) * dt
		var sp := vel.length()
		if sp > 0.01: vel -= vel / sp * minf(sp, 0.55 * G * dt)
		crash_spin *= exp(-3.0 * dt)
	pos += vel * dt
	var s2 := surface_at(pos, pos.y + 0.6)
	if pos.y < s2.h: pos.y = s2.h
	# Körper kippt auf die Seite (um die Ski-Achse), Ski bleiben an den Füssen
	var fh := -body.z
	fh.y = 0.0
	if fh.length() < 0.1: fh = Vector3(0, 0, -1)
	fh = fh.normalized()
	var yaw_b := Basis(Vector3.UP, atan2(-fh.x, -fh.z))
	var target := yaw_b * Basis(Vector3(0, 0, 1), -crash_side * 1.3)
	body = body.slerp(target.orthonormalized(), 1.0 - exp(-7.0 * dt)).orthonormalized()
	if crash_t > 1.4 and vel.length() < 0.6:
		mode = Mode.GETUP
		crash_t = 0.0
		vel = Vector3.ZERO

func _getup(dt: float) -> void:
	crash_t += dt
	var target := 0.0
	# quer zum Hang aufstehen, dann talwärts drehen
	var b := Basis(Vector3.UP, target)
	body = body.slerp(b, 1.0 - exp(-5.0 * dt)).orthonormalized()
	crouch = lerpf(crouch, 0.6, 1.0 - exp(-5.0 * dt))
	if crash_t > 1.1:
		respawn(pos, target)
