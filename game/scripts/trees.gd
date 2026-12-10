class_name Trees
extends RefCounted
## Baut Fichten aus Zweig-Karten (nah) und gekreuzten Silhouetten (fern). Textur: spruce.png
## (links Zweig von oben, rechts ganze Fichte von der Seite).

const H := 14.0                # Höhe des Grund-Baums (wird pro Baum skaliert)

static func material() -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = load("res://shaders/spruce.gdshader")
	m.set_shader_parameter("tex", load("res://assets/textures/spruce.png"))
	return m

static func trunk_material() -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = Color(0.2, 0.14, 0.1)
	m.roughness = 0.95
	return m

## Naher Baum: Stamm + Etagen aus Zweigen, jeder Zweig 2 Stücke (hängt, Spitze leicht hoch).
## simple = mittlere Distanz: halb so viele Etagen, Zweig aus einem Stück (~5x weniger Dreiecke).
static func near_mesh(seed: int, simple := false) -> ArrayMesh:
	var rng := RandomNumberGenerator.new()
	rng.seed = seed
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var rmax := H * 0.27
	var h0 := 0.7
	var y := h0
	while y < H - 0.25:
		var tt := (y - h0) / (H - h0)
		var r := rmax * pow(1.0 - tt, 0.92) + 0.25
		var n := (6 if tt < 0.7 else 5) - (1 if simple else 0)
		var off := rng.randf() * TAU
		for i in n:
			var az := off + TAU * i / n + rng.randf_range(-0.25, 0.25)
			var droop := lerpf(0.42, 0.12, tt) + rng.randf_range(-0.08, 0.08)
			_branch(st, Vector3(0, y, 0), az, r * rng.randf_range(0.85, 1.08) * (1.06 if simple else 1.0), droop, rng, simple)
		y += lerpf(0.5, 0.3, tt) * rng.randf_range(0.8, 1.2) * (2.2 if simple else 1.0)
	# Spitze
	_branch(st, Vector3(0, H - 0.6, 0), 0.0, 0.5, -1.2, rng, simple)
	# gekreuzte Silhouetten innen (füllen Lücken am Stamm)
	for k in 2:
		_silhouette(st, PI * 0.5 * k + 0.4, 0.15)
	var m := st.commit()
	m.surface_set_material(0, material())
	# Stamm
	var tr := SurfaceTool.new()
	tr.begin(Mesh.PRIMITIVE_TRIANGLES)
	var sides := 4 if simple else 7
	for s in sides:
		var a0 := TAU * s / sides
		var a1 := TAU * (s + 1) / sides
		var p0 := Vector3(cos(a0), 0, sin(a0))
		var p1 := Vector3(cos(a1), 0, sin(a1))
		var b0 := p0 * 0.2
		var b1 := p1 * 0.2
		var t0 := p0 * 0.03 + Vector3(0, H * 0.9, 0)
		var t1 := p1 * 0.03 + Vector3(0, H * 0.9, 0)
		tr.set_normal(p0); tr.add_vertex(b0 - Vector3(0, 0.4, 0))
		tr.set_normal(p0); tr.add_vertex(t0)
		tr.set_normal(p1); tr.add_vertex(b1 - Vector3(0, 0.4, 0))
		tr.set_normal(p1); tr.add_vertex(b1 - Vector3(0, 0.4, 0))
		tr.set_normal(p0); tr.add_vertex(t0)
		tr.set_normal(p1); tr.add_vertex(t1)
	tr.commit(m)
	m.surface_set_material(1, trunk_material())
	return m

static func _branch(st: SurfaceTool, base: Vector3, az: float, L: float, droop: float, rng: RandomNumberGenerator, simple := false) -> void:
	var out := Vector3(cos(az), 0, sin(az))
	var side := Vector3(-out.z, 0, out.x)
	var w := L * 0.62
	var roll := rng.randf_range(-0.25, 0.25)
	# zwei Stücke: innen stärker hängend, aussen flacher
	var d1 := out.rotated(side, -droop).normalized()
	var d2 := out.rotated(side, -droop * 0.45 + 0.08).normalized()
	var mid := base + d1 * L * 0.55
	var tip := mid + d2 * L * 0.45
	var sv := side.rotated(out, roll)
	var snow := clampf(0.55 + 0.6 * (1.0 - droop), 0.0, 1.0)
	var col := Color(snow, rng.randf(), 0.0)
	var pts := [base, mid, tip]
	var us: Array[float] = [0.0, 0.55, 1.0]
	if simple:
		pts = [base, tip]
		us = [0.0, 1.0]
		w *= 1.25
	var nrm_up := (Vector3.UP * 0.7 + out * 0.6).normalized()
	for seg in pts.size() - 1:
		var a: Vector3 = pts[seg]
		var b: Vector3 = pts[seg + 1]
		var ua: float = us[seg] * 0.5
		var ub: float = us[seg + 1] * 0.5
		var wa: float = w * (0.35 + 0.65 * us[seg])
		var wb: float = w * (0.35 + 0.65 * us[seg + 1]) * (0.75 if seg == pts.size() - 2 else 1.0)
		var A0: Vector3 = a - sv * wa * 0.5
		var A1: Vector3 = a + sv * wa * 0.5
		var B0: Vector3 = b - sv * wb * 0.5
		var B1: Vector3 = b + sv * wb * 0.5
		var va0: float = 0.5 - 0.5 * (0.35 + 0.65 * us[seg])
		var va1: float = 0.5 + 0.5 * (0.35 + 0.65 * us[seg])
		var vb0: float = 0.5 - 0.5 * (0.35 + 0.65 * us[seg + 1])
		var vb1: float = 0.5 + 0.5 * (0.35 + 0.65 * us[seg + 1])
		_v(st, A0, Vector2(ua, va0), nrm_up, col)
		_v(st, B0, Vector2(ub, vb0), nrm_up, col)
		_v(st, B1, Vector2(ub, vb1), nrm_up, col)
		_v(st, A0, Vector2(ua, va0), nrm_up, col)
		_v(st, B1, Vector2(ub, vb1), nrm_up, col)
		_v(st, A1, Vector2(ua, va1), nrm_up, col)

static func _silhouette(st: SurfaceTool, az: float, snow: float) -> void:
	var dir := Vector3(cos(az), 0, sin(az))
	var n := Vector3(-dir.z, 0, dir.x)
	var r := H * 0.29
	var col := Color(snow, 0.5, 0.0)
	var a := -dir * r
	var b := dir * r
	var top := H + 0.1
	var bot := -0.1
	var A := a + Vector3(0, bot, 0)
	var B := b + Vector3(0, bot, 0)
	var C := b + Vector3(0, top, 0)
	var D := a + Vector3(0, top, 0)
	_v(st, A, Vector2(0.5, 1.0), n, col)
	_v(st, B, Vector2(1.0, 1.0), n, col)
	_v(st, C, Vector2(1.0, 0.0), n, col)
	_v(st, A, Vector2(0.5, 1.0), n, col)
	_v(st, C, Vector2(1.0, 0.0), n, col)
	_v(st, D, Vector2(0.5, 0.0), n, col)

static func _v(st: SurfaceTool, p: Vector3, uv: Vector2, n: Vector3, c: Color) -> void:
	# weiche Normalen: Mischung aus Kartennormale und "Kugel" um den Baum
	var radial := Vector3(p.x, (p.y - H * 0.45) * 0.35, p.z).normalized()
	st.set_normal((n * 0.45 + radial * 0.75).normalized())
	st.set_color(c)
	st.set_uv(uv)
	st.add_vertex(p)

## Ferner Baum: 3 gekreuzte Silhouetten
static func far_mesh() -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for k in 3:
		_silhouette(st, PI / 3.0 * k, 0.7)
	var m := st.commit()
	m.surface_set_material(0, material())
	return m
