class_name ChaseCam
extends Camera3D
## Kamera hinter dem Fahrer, folgt der Fahrtrichtung weich.

var rider: Rider
var park: Park
var dir := Vector3(0, 0, -1)
var dist := 5.4
var height := 2.1

func setup(r: Rider, p: Park) -> void:
	rider = r
	park = p
	fov = 62.0
	near = 0.05
	far = 40000.0
	snap()

func snap() -> void:
	dir = rider.ski_dir()
	global_position = _target_pos()
	look_at(rider.pos + Vector3(0, 1.0, 0))

func _target_pos() -> Vector3:
	var p := rider.pos - dir * dist + Vector3(0, height, 0)
	var g := park.height(p.x, p.z) + 0.6
	if p.y < g: p.y = g
	return p

func _process(dt: float) -> void:
	if rider == null: return
	var v := rider.vel
	v.y = 0.0
	var want := dir
	if v.length() > 1.5: want = v.normalized()
	elif rider.mode == Rider.Mode.GROUND:
		# langsam: hinter dem Fahrer bleiben, auch switch (nicht den Berg hinauf schauen)
		var sd := rider.ski_dir()
		sd.y = 0.0
		want = sd.normalized() * (1.0 if sd.dot(dir) >= 0.0 else -1.0)
	# in der Luft nicht mit den Drehungen mitdrehen
	var k := 1.0 - exp(-(1.2 if rider.mode == Rider.Mode.AIR else 3.0) * dt)
	dir = dir.lerp(want, k).normalized()
	var tp := _target_pos()
	if tp.distance_to(global_position) > 30.0:
		global_position = tp
	else:
		global_position = global_position.lerp(tp, 1.0 - exp(-8.0 * dt))
	look_at(rider.pos + Vector3(0, 1.0, 0) + dir * 2.0)
