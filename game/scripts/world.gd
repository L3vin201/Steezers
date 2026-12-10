class_name World
extends Node3D
## Baut das Bild des Parks: Gelände, Kicker (Modell des Besitzers), Rails, Tube, Boxen,
## Wald, Berge, Start/Ziel. Die Physik nutzt dieselben Daten aus Park.

const KICKER_LAYER := 2

var park: Park
var snow_mat: ShaderMaterial

func build(p: Park) -> void:
	park = p
	var sh: Shader = load("res://shaders/snow.gdshader")
	snow_mat = ShaderMaterial.new()
	snow_mat.shader = sh
	snow_mat.set_shader_parameter("cord_n", load("res://assets/textures/corduroy_n.png"))
	snow_mat.set_shader_parameter("snow_n", load("res://assets/textures/snow_n.png"))
	_terrain()
	_kickers()
	_rails()
	_boxes()
	_ramps()
	_trees()
	_arches()
	_dressing()

# ---------------------------------------------------------------- Gelände

func _grid(x0: float, x1: float, d0: float, d1: float, step: float, drop: float, skip: Rect2, mat: Material = null) -> ArrayMesh:
	var nx := int(round((x1 - x0) / step)) + 1
	var nd := int(round((d1 - d0) / step)) + 1
	var verts := PackedVector3Array()
	var norms := PackedVector3Array()
	verts.resize(nx * nd)
	norms.resize(nx * nd)
	for j in nd:
		var d := d0 + j * step
		for i in nx:
			var x := x0 + i * step
			verts[j * nx + i] = Vector3(x, park.height(x, -d) - drop, -d)
			norms[j * nx + i] = park.normal(x, -d) if step <= 1.0 else _nrm(x, -d, step)
	var idx := PackedInt32Array()
	for j in nd - 1:
		for i in nx - 1:
			var cx := x0 + (i + 0.5) * step
			var cd := d0 + (j + 0.5) * step
			if skip.has_point(Vector2(cx, cd)): continue
			var a := j * nx + i
			var b := a + 1
			var c := a + nx
			var e := c + 1
			idx.append_array([a, c, b, b, c, e])
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = verts
	arr[Mesh.ARRAY_NORMAL] = norms
	arr[Mesh.ARRAY_INDEX] = idx
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	m.surface_set_material(0, mat if mat else snow_mat)
	return m

func _nrm(x: float, z: float, e: float) -> Vector3:
	var hx := park.height(x + e, z) - park.height(x - e, z)
	var hz := park.height(x, z + e) - park.height(x, z - e)
	return Vector3(-hx, 2.0 * e, -hz).normalized()

func _terrain() -> void:
	# fein im Park, mittel rundherum, grob bis zu den echten Gipfeln
	var inner := MeshInstance3D.new()
	inner.name = "TerrainInner"
	inner.mesh = _grid(-48.0, 48.0, -64.0, 664.0, 1.0, 0.0, Rect2())
	inner.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(inner)
	var mat := ShaderMaterial.new()
	mat.shader = load("res://shaders/mountain.gdshader")
	mat.set_shader_parameter("snow_n", load("res://assets/textures/snow_n.png"))
	mat.set_shader_parameter("alt_offset", park.dem_alt - park.dem_off)
	mat.set_shader_parameter("ell_center", Park.DEM_CENTER)
	mat.set_shader_parameter("ell_axes", Park.BLEND_A)
	var mid := MeshInstance3D.new()
	mid.name = "TerrainMid"
	mid.mesh = _grid(-1800.0, 1800.0, -1500.0, 2100.0, [20.0, 10.0, 10.0][Gfx.level], 0.08, Rect2(-48.0, -64.0, 96.0, 728.0), mat)
	mid.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(mid)
	# echte Berge: bis 12 km fein (40 m), dahinter grob (160 m)
	var half := park.dem_n * park.dem_mpp * 0.5 - 300.0
	var rings := [[12000.0, [120.0, 60.0, 40.0][Gfx.level], Rect2(-1790.0, -1490.0, 3580.0, 3580.0)], [half, 160.0, Rect2(-11950.0, -11650.0, 23900.0, 23900.0)]]
	for ring in rings:
		var r: float = ring[0]
		var far := MeshInstance3D.new()
		far.name = "TerrainFar"
		far.mesh = _grid(-r, r, -r + 300.0, r + 300.0, ring[1], 1.0, ring[2], mat)
		far.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(far)

# ---------------------------------------------------------------- Kicker

func _kickers() -> void:
	var src: Node = load("res://assets/models/kicker.glb").instantiate()
	var mi: MeshInstance3D = src.find_children("*", "MeshInstance3D", true, false)[0]
	var arrays := mi.mesh.surface_get_arrays(0)
	var mv: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var mind: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
	var mxf := mi.transform
	for k in park.kickers:
		var xf := park.kicker_transform(k)
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		var faces := PackedVector3Array()
		for v in mv:
			st.add_vertex(xf * Park.kicker_local(mxf * v, k))
		for i in mind:
			st.add_index(i)
		st.generate_normals()
		var mesh := st.commit()
		mesh.surface_set_material(0, snow_mat)
		var inst := MeshInstance3D.new()
		inst.name = "Kicker_" + str(k.d)
		inst.mesh = mesh
		add_child(inst)
		# Kollision: dieselben Dreiecke
		var tri := mesh.surface_get_arrays(0)
		var tv: PackedVector3Array = tri[Mesh.ARRAY_VERTEX]
		var ti: PackedInt32Array = tri[Mesh.ARRAY_INDEX]
		for i in ti: faces.append(tv[i])
		var shape := ConcavePolygonShape3D.new()
		shape.set_faces(faces)
		shape.backface_collision = true
		var body := StaticBody3D.new()
		body.collision_layer = 1 << (KICKER_LAYER - 1)
		body.collision_mask = 0
		var cs := CollisionShape3D.new()
		cs.shape = shape
		body.add_child(cs)
		add_child(body)
		_kicker_marks(k, xf)
	src.free()

## Blaue Linie über der Lip + orange Fähnchen an den Ecken (gut sichtbar)
func _kicker_marks(k: Dictionary, xf: Transform3D) -> void:
	var lip := xf * Vector3(0, k.h + 0.01, 0.0)
	var line := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(k.w * 0.82, 0.02, 0.12)
	line.mesh = bm
	var m := StandardMaterial3D.new()
	m.albedo_color = Color(0.1, 0.35, 0.85)
	m.roughness = 0.7
	line.material_override = m
	line.transform = Transform3D(xf.basis, lip)
	add_child(line)
	for s in [-1.0, 1.0]:
		var base := xf * Vector3(s * k.w * 0.48, k.h * 0.6, 0.6)
		base.y = park.height(base.x, base.z)
		_flag(base, Color(1.0, 0.45, 0.08))

func _flag(at: Vector3, col: Color) -> void:
	var pole := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = 0.015
	cm.bottom_radius = 0.015
	cm.height = 1.3
	pole.mesh = cm
	var pm := StandardMaterial3D.new()
	pm.albedo_color = Color(0.15, 0.15, 0.15)
	pole.material_override = pm
	pole.position = at + Vector3(0, 0.65, 0)
	add_child(pole)
	var cloth := MeshInstance3D.new()
	var qm := BoxMesh.new()
	qm.size = Vector3(0.01, 0.32, 0.45)
	cloth.mesh = qm
	var fm := StandardMaterial3D.new()
	fm.albedo_color = col
	fm.roughness = 0.8
	cloth.material_override = fm
	cloth.position = at + Vector3(0, 1.12, 0.22)
	add_child(cloth)

# ---------------------------------------------------------------- Rails + Tube

func _tube_mesh(pts: PackedVector3Array, r: float, sides: int) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var n := pts.size()
	for i in n:
		var t: Vector3
		if i == 0: t = pts[1] - pts[0]
		elif i == n - 1: t = pts[n - 1] - pts[n - 2]
		else: t = pts[i + 1] - pts[i - 1]
		t = t.normalized()
		var side := t.cross(Vector3.UP).normalized()
		var up := side.cross(t).normalized()
		for s in sides + 1:
			var a := TAU * s / sides
			var dir := side * cos(a) + up * sin(a)
			st.set_normal(dir)
			st.set_uv(Vector2(float(s) / sides, float(i)))
			st.add_vertex(pts[i] + dir * r)
	for i in n - 1:
		for s in sides:
			var a := i * (sides + 1) + s
			var b := a + 1
			var c := a + sides + 1
			var d := c + 1
			st.add_index(a); st.add_index(c); st.add_index(b)
			st.add_index(b); st.add_index(c); st.add_index(d)
	return st.commit()

func _rails() -> void:
	var metal := StandardMaterial3D.new()
	metal.albedo_color = Color(0.32, 0.34, 0.37)
	metal.metallic = 0.85
	metal.roughness = 0.32
	var tube_mat := StandardMaterial3D.new()
	tube_mat.albedo_color = Color(0.08, 0.09, 0.1)
	tube_mat.roughness = 0.45
	var stand := StandardMaterial3D.new()
	stand.albedo_color = Color(0.18, 0.19, 0.2)
	stand.metallic = 0.6
	stand.roughness = 0.5
	for r in park.rails:
		var pts: PackedVector3Array = r.pts
		var radius: float = r.r
		var inst := MeshInstance3D.new()
		inst.mesh = _tube_mesh(pts, radius, 24 if r.kind == "tube" else 12)
		inst.material_override = tube_mat if r.kind == "tube" else metal
		add_child(inst)
		# Endkappen
		for e in [0, pts.size() - 1]:
			var cap := MeshInstance3D.new()
			var sm := SphereMesh.new()
			sm.radius = radius
			sm.height = radius * 2.0
			cap.mesh = sm
			cap.material_override = inst.material_override
			cap.position = pts[e]
			add_child(cap)
		# Stützen alle ~3 m (Pfosten + Kufen im Schnee)
		var length := pts[0].distance_to(pts[pts.size() - 1])
		var count := maxi(2, int(length / 3.0) + 1)
		for i in count:
			var p := pts[int(round(float(i) / (count - 1) * (pts.size() - 1)))]
			var g := park.height(p.x, p.z)
			var post := MeshInstance3D.new()
			var bm := BoxMesh.new()
			var w := 0.08 if r.kind == "rail" else 0.14
			bm.size = Vector3(w, maxf(0.05, p.y - g), w)
			post.mesh = bm
			post.material_override = stand
			post.position = Vector3(p.x, (p.y + g) * 0.5, p.z)
			add_child(post)
			var foot := MeshInstance3D.new()
			var fm := BoxMesh.new()
			fm.size = Vector3(1.0, 0.06, 0.1)
			foot.mesh = fm
			foot.material_override = stand
			foot.position = Vector3(p.x, g + 0.01, p.z)
			add_child(foot)

# ---------------------------------------------------------------- Boxen

func _boxes() -> void:
	var top_mat := StandardMaterial3D.new()
	top_mat.albedo_color = Color(0.13, 0.14, 0.16)
	top_mat.roughness = 0.38
	var side_mat := StandardMaterial3D.new()
	side_mat.albedo_color = Color(0.62, 0.64, 0.66)
	side_mat.metallic = 0.7
	side_mat.roughness = 0.4
	for b in park.boxes:
		var n := 24
		var w: float = b.w
		var top := SurfaceTool.new()
		top.begin(Mesh.PRIMITIVE_TRIANGLES)
		var side := SurfaceTool.new()
		side.begin(Mesh.PRIMITIVE_TRIANGLES)
		var prev: Array = []
		for i in n + 1:
			var t := float(i) / n
			var d: float = lerpf(b.d0, b.d1, t)
			var z := -d
			var y := park.height(b.x, z) + Park.profile_h(b.profile, t, b.h)
			var g := park.height(b.x, z) - 0.15
			var L := Vector3(b.x - w * 0.5, y, z)
			var R := Vector3(b.x + w * 0.5, y, z)
			var Lg := Vector3(L.x, g, z)
			var Rg := Vector3(R.x, g, z)
			if prev.size() > 0:
				var pL: Vector3 = prev[0]
				var pR: Vector3 = prev[1]
				var pLg: Vector3 = prev[2]
				var pRg: Vector3 = prev[3]
				_quad(top, pL, pR, R, L, Vector3.UP)
				_quad(side, pLg, pL, L, Lg, Vector3.LEFT)
				_quad(side, pR, pRg, Rg, R, Vector3.RIGHT)
			else:
				_quad(side, Lg, Rg, R, L, Vector3.BACK)
			prev = [L, R, Lg, Rg]
		_quad(side, prev[0], prev[1], prev[3], prev[2], Vector3.FORWARD)
		top.generate_normals()
		var ti := MeshInstance3D.new()
		ti.mesh = top.commit()
		ti.material_override = top_mat
		add_child(ti)
		side.generate_normals()
		var si := MeshInstance3D.new()
		si.mesh = side.commit()
		si.material_override = side_mat
		add_child(si)

func _quad(st: SurfaceTool, a: Vector3, b: Vector3, c: Vector3, d: Vector3, _n: Vector3) -> void:
	# Godot: Vorderseite im Uhrzeigersinn
	st.add_vertex(a); st.add_vertex(c); st.add_vertex(b)
	st.add_vertex(a); st.add_vertex(d); st.add_vertex(c)

# ---------------------------------------------------------------- Anfahrts-Rampen (gekantet)

func _ramps() -> void:
	for r in park.ramps:
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		var n := 16
		var w: float = r.w
		var prev: Array = []
		for i in n + 1:
			var d: float = lerpf(r.d0, r.d1, float(i) / n)
			var z := -d
			var y := park.ramp_top(r, r.x, z)
			if is_nan(y): y = park.height(r.x, z)
			var g := park.height(r.x, z) - 0.2
			var L := Vector3(r.x - w * 0.5, y, z)
			var R := Vector3(r.x + w * 0.5, y, z)
			var Lg := Vector3(L.x, g, z)
			var Rg := Vector3(R.x, g, z)
			if prev.size() > 0:
				_quad(st, prev[0], prev[1], R, L, Vector3.UP)
				_quad(st, prev[2], prev[0], L, Lg, Vector3.LEFT)
				_quad(st, prev[1], prev[3], Rg, R, Vector3.RIGHT)
			prev = [L, R, Lg, Rg]
		_quad(st, prev[0], prev[1], prev[3], prev[2], Vector3.FORWARD)
		st.generate_normals()
		var m := st.commit()
		m.surface_set_material(0, snow_mat)
		var inst := MeshInstance3D.new()
		inst.mesh = m
		add_child(inst)

# ---------------------------------------------------------------- Wald

var tree_near: Array[MultiMeshInstance3D] = []
var tree_mid: Array[MultiMeshInstance3D] = []
var tree_far: Array[MultiMeshInstance3D] = []

func _trees() -> void:
	var near := [Trees.near_mesh(1), Trees.near_mesh(2), Trees.near_mesh(3)]
	var simple := [Trees.near_mesh(1, true), Trees.near_mesh(2, true), Trees.near_mesh(3, true)]
	var far := Trees.far_mesh()
	var rng := RandomNumberGenerator.new()
	rng.seed = 11
	var chunks := {}
	var dens := FastNoiseLite.new()
	dens.seed = 3
	dens.frequency = 0.01
	var CH := 30.0
	for i in 26000:
		var d := rng.randf_range(-300.0, 950.0)
		var side := -1.0 if rng.randf() < 0.5 else 1.0
		var x := side * (Park.HALF_W + 7.0 + pow(rng.randf(), 1.4) * 330.0)
		var ax := absf(x) - Park.HALF_W
		# Wald in Gruppen, nahe der Piste dichter, mit Lichtungen
		var keep := dens.get_noise_2d(x, d) + 0.35 * (1.0 - smoothstep(10.0, 60.0, ax))
		if keep < 0.05: continue
		if d < -40.0 and absf(x) < 45.0: continue
		var key := Vector2i(int(floor(x / CH)), int(floor(d / CH)))
		if not chunks.has(key): chunks[key] = []
		var s := rng.randf_range(0.65, 1.3)
		var b := Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3(s * rng.randf_range(0.9, 1.1), s, s * rng.randf_range(0.9, 1.1)))
		chunks[key].append([Transform3D(b, Vector3(x, park.height(x, -d) - 0.3, -d)), rng.randi() % 3])
	for key in chunks:
		var list: Array = chunks[key]
		var per := [[], [], []]
		var all := []
		for e in list:
			per[e[1]].append(e[0])
			all.append(e[0])
		for v in 3:
			if per[v].is_empty(): continue
			tree_near.append(_mm(near[v], per[v]))
			tree_mid.append(_mm(simple[v], per[v]))
		tree_far.append(_mm(far, all))
	apply_gfx(Gfx.level)
	Gfx.changed.connect(apply_gfx)

func _mm(mesh: Mesh, xfs: Array) -> MultiMeshInstance3D:
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = mesh
	mm.instance_count = xfs.size()
	for i in xfs.size(): mm.set_instance_transform(i, xfs[i])
	var mmi := MultiMeshInstance3D.new()
	mmi.multimesh = mm
	add_child(mmi)
	return mmi

## Baum-Stufen nach Grafik-Stufe: voll → einfach → Silhouette
func apply_gfx(level: int) -> void:
	var a: float = Gfx.TREE_NEAR[level]
	var b: float = Gfx.TREE_MID[level]
	var fade := GeometryInstance3D.VISIBILITY_RANGE_FADE_SELF if level == 2 else GeometryInstance3D.VISIBILITY_RANGE_FADE_DISABLED
	var m := 10.0 if level == 2 else 0.0
	for n in tree_near: _range(n, 0.0, a, 0.0, m, fade, true)
	for n in tree_mid: _range(n, a, b, m, m, fade, true)
	for n in tree_far: _range(n, b, 0.0, m, 0.0, fade, false)

func _range(n: GeometryInstance3D, begin: float, end: float, mb: float, me: float, fade: int, shadow: bool) -> void:
	n.visibility_range_begin = begin
	n.visibility_range_end = end
	n.visibility_range_begin_margin = mb
	n.visibility_range_end_margin = me
	n.visibility_range_fade_mode = fade
	n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if shadow else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF

# ---------------------------------------------------------------- Berge

# ---------------------------------------------------------------- Start / Ziel

func _arches() -> void:
	_arch(-4.0, "STEEZERS PARK")
	_arch(Park.FINISH, "FINISH")

func _arch(d: float, text: String) -> void:
	var z := -d
	var span := Park.HALF_W * 2.0 - 4.0
	var post_mat := StandardMaterial3D.new()
	post_mat.albedo_color = Color(0.11, 0.12, 0.13)
	post_mat.roughness = 0.6
	for s in [-1.0, 1.0]:
		var x: float = s * span * 0.5
		var g := park.height(x, z)
		var post := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(0.35, 5.2, 0.35)
		post.mesh = bm
		post.material_override = post_mat
		post.position = Vector3(x, g + 2.6, z)
		add_child(post)
	var gy := park.height(0.0, z)
	var banner := MeshInstance3D.new()
	var bb := BoxMesh.new()
	bb.size = Vector3(span + 0.4, 1.1, 0.25)
	banner.mesh = bb
	var bmat := StandardMaterial3D.new()
	bmat.albedo_color = Color(0.11, 0.12, 0.13)
	bmat.roughness = 0.5
	banner.material_override = bmat
	banner.position = Vector3(0, gy + 5.0, z)
	add_child(banner)
	for face in [1.0, -1.0]:
		var label := Label3D.new()
		label.text = text
		label.font_size = 160
		label.pixel_size = 0.005
		label.modulate = Color(0.97, 0.97, 0.98)
		label.outline_size = 0
		label.position = Vector3(0, gy + 5.0, z + face * 0.14)
		if face < 0.0: label.rotation.y = PI
		add_child(label)

# ---------------------------------------------------------------- Park-Ausstattung

func _mat(c: Color, rough := 0.7, metal := 0.0) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	m.roughness = rough
	m.metallic = metal
	return m

func _box(size: Vector3, at: Vector3, m: Material, rot := 0.0) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	mi.mesh = bm
	mi.material_override = m
	mi.position = at
	mi.rotation.y = rot
	add_child(mi)
	return mi

func _dressing() -> void:
	_fences()
	_feature_signs()
	_start_area()

## Orange Sicherheitsnetze links und rechts entlang des ganzen Parks
func _fences() -> void:
	var net := ShaderMaterial.new()
	net.shader = load("res://shaders/net.gdshader")
	var post := _mat(Color(0.75, 0.62, 0.38), 0.8)     # Bambus-Stangen
	var seg := 4.0
	for sx in [-1.0, 1.0]:
		var x: float = sx * (Park.HALF_W + 0.6)
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		var d := -16.0
		while d < Park.FINISH + 20.0:
			var z0 := -d
			var z1 := -(d + seg)
			var g0 := park.height(x, z0)
			var g1 := park.height(x, z1)
			var hh := 1.25
			var a := Vector3(x, g0 + 0.05, z0)
			var b := Vector3(x, g1 + 0.05, z1)
			var c := Vector3(x, g1 + hh, z1)
			var e := Vector3(x, g0 + hh, z0)
			st.set_normal(Vector3(-sx, 0, 0))
			st.set_uv(Vector2(0, 1)); st.add_vertex(a)
			st.set_uv(Vector2(0, 0)); st.add_vertex(e)
			st.set_uv(Vector2(1, 0)); st.add_vertex(c)
			st.set_uv(Vector2(0, 1)); st.add_vertex(a)
			st.set_uv(Vector2(1, 0)); st.add_vertex(c)
			st.set_uv(Vector2(1, 1)); st.add_vertex(b)
			var pm := MeshInstance3D.new()
			var cm := CylinderMesh.new()
			cm.top_radius = 0.025
			cm.bottom_radius = 0.03
			cm.height = 1.6
			cm.radial_segments = 6
			pm.mesh = cm
			pm.material_override = post
			pm.position = Vector3(x, g0 + 0.7, z0)
			add_child(pm)
			d += seg
		var mi := MeshInstance3D.new()
		mi.mesh = st.commit()
		mi.material_override = net
		add_child(mi)
	# Banner am Netz
	var i := 0
	for d2 in [30.0, 130.0, 250.0, 380.0, 480.0]:
		for sx in [-1.0, 1.0]:
			var x2: float = sx * (Park.HALF_W + 0.55)
			var g := park.height(x2, -d2)
			var col := Color(0.11, 0.12, 0.13) if (i % 2 == 0) else Color(0.96, 0.96, 0.97)
			var bmi := _box(Vector3(0.02, 0.9, 3.6), Vector3(x2 + sx * 0.0, g + 0.62, -d2), _mat(col, 0.6))
			var lab := Label3D.new()
			lab.text = "STEEZERS"
			lab.font_size = 96
			lab.pixel_size = 0.006
			lab.modulate = Color(0.97, 0.97, 0.98) if i % 2 == 0 else Color(0.11, 0.12, 0.13)
			lab.outline_size = 0
			lab.position = Vector3(x2 - sx * 0.02, g + 0.62, -d2)
			lab.rotation.y = -sx * PI * 0.5
			add_child(lab)
			i += 1

## Tafel vor jedem Feature: Name + Schwierigkeit (grün = leicht, blau = mittel)
func _feature_signs() -> void:
	var board := _mat(Color(0.1, 0.11, 0.12), 0.6)
	var postm := _mat(Color(0.2, 0.2, 0.21), 0.5, 0.5)
	for f in park.features:
		var level := "blue" if (f.type == "kicker" and f.size == "S") or f.get("h", 0.0) > 0.7 or f.name == "Rainbow Rail" else "green"
		var d: float = f.d - (9.0 if f.type == "kicker" else 6.0)
		var x: float = f.x + (2.2 if f.x <= 0.0 else -2.2)
		if f.type == "kicker": x = f.x + (k_side(f) * (Park.K[f.size].width * 0.5 + 1.5))
		var g := park.height(x, -d)
		_box(Vector3(0.06, 1.3, 0.06), Vector3(x, g + 0.65, -d), postm)
		var b := _box(Vector3(1.1, 0.55, 0.04), Vector3(x, g + 1.35, -d), board)
		var dot := MeshInstance3D.new()
		var sm := SphereMesh.new() if level == "green" else null
		if level == "green":
			sm.radius = 0.09
			sm.height = 0.02
			dot.mesh = sm
		else:
			var bm := BoxMesh.new()
			bm.size = Vector3(0.16, 0.16, 0.02)
			dot.mesh = bm
			dot.rotation.z = PI * 0.25
		dot.material_override = _mat(Color(0.1, 0.62, 0.25) if level == "green" else Color(0.1, 0.35, 0.85), 0.5)
		dot.position = Vector3(x - 0.38, g + 1.35, -d + 0.03)
		add_child(dot)
		var lab := Label3D.new()
		lab.text = String(f.name).to_upper()
		lab.font_size = 48
		lab.pixel_size = 0.0028
		lab.modulate = Color(0.97, 0.97, 0.98)
		lab.outline_size = 0
		lab.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		lab.position = Vector3(x + 0.08, g + 1.35, -d + 0.03)
		lab.offset = Vector2(0, 0)
		lab.position.y -= 0.01
		add_child(lab)

func k_side(f: Dictionary) -> float:
	return -1.0 if f.x <= 0.0 else 1.0

## Start: flaches Deck, Regeln-Tafel, Shaper-Hütte
func _start_area() -> void:
	var wood := _mat(Color(0.42, 0.29, 0.18), 0.85)
	var roof := _mat(Color(0.12, 0.12, 0.13), 0.6)
	var x := -Park.HALF_W - 6.0
	var z := 8.0
	var g := park.height(x, z)
	_box(Vector3(3.2, 2.4, 2.6), Vector3(x, g + 1.1, z), wood)
	var r := _box(Vector3(3.6, 0.15, 3.0), Vector3(x, g + 2.45, z), roof)
	r.rotation.z = 0.12
	var door := _box(Vector3(0.05, 1.8, 0.9), Vector3(x + 1.61, g + 0.9, z), _mat(Color(0.18, 0.12, 0.08), 0.8))
	var lab := Label3D.new()
	lab.text = "PARK CREW"
	lab.font_size = 72
	lab.pixel_size = 0.005
	lab.modulate = Color(0.97, 0.97, 0.98)
	lab.position = Vector3(x + 1.62, g + 2.05, z)
	lab.rotation.y = PI * 0.5
	add_child(lab)
	# Regeln
	var sx := Park.HALF_W - 3.0
	var sz := 2.0
	var sg := park.height(sx, sz)
	_box(Vector3(0.08, 1.8, 0.08), Vector3(sx - 0.7, sg + 0.9, sz), _mat(Color(0.2, 0.2, 0.21), 0.5, 0.5))
	_box(Vector3(0.08, 1.8, 0.08), Vector3(sx + 0.7, sg + 0.9, sz), _mat(Color(0.2, 0.2, 0.21), 0.5, 0.5))
	_box(Vector3(1.7, 1.1, 0.05), Vector3(sx, sg + 1.45, sz), _mat(Color(0.96, 0.96, 0.97), 0.6))
	var rules := Label3D.new()
	rules.text = "PARK RULES\n\nLook before you drop\nInspect every feature first\nOne at a time\nClear the landing\nRespect the park crew"
	rules.font_size = 40
	rules.pixel_size = 0.0035
	rules.modulate = Color(0.1, 0.11, 0.12)
	rules.outline_size = 0
	rules.position = Vector3(sx, sg + 1.45, sz + 0.03)
	add_child(rules)
