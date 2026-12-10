extends Node3D
## Startet den Steezers Park: Gelände, Licht, Fahrer, Kamera, HUD.
## Test-Optionen (nach `--`): --d=110 --x=0 --v=8 --yaw=0 --sim="steer:0.5@1-3,jump@4-4.5"
##   --shots="2.0:a.png,3.5:b.png" --cam=side|front|chase --log --quit=6

var park: Park
var world: World
var rider: Rider
var body: RiderBody
var cam: ChaseCam
var hud: Hud
var args := {}
var sim := []
var shots := []
var clock := 0.0
var log_t := 0.0
var fixed_cam := ""

func _ready() -> void:
	for a in OS.get_cmdline_user_args():
		var kv := a.trim_prefix("--").split("=", true, 1)
		args[kv[0]] = kv[1] if kv.size() > 1 else "1"
	park = Park.new()
	world = World.new()
	add_child(world)
	world.build(park)
	_environment()
	rider = Rider.new()
	add_child(rider)
	rider.setup(park, float(args.get("d", "-8")), float(args.get("x", "0")))
	if args.has("yaw"): rider.respawn(rider.pos, deg_to_rad(float(args.yaw)))
	if args.has("v"): rider.vel = rider.ski_dir() * float(args.v)
	body = RiderBody.new()
	add_child(body)
	body.setup(rider)
	cam = ChaseCam.new()
	add_child(cam)
	cam.setup(rider, park)
	cam.current = true
	hud = Hud.new()
	hud.process_mode = Node.PROCESS_MODE_ALWAYS
	add_child(hud)
	hud.setup(rider)
	if args.has("sim"): _parse_sim(args.sim)
	if args.has("log"): rider.toast.connect(func(t): print("  >> ", t, "  t=%.2f" % clock))
	if args.has("shots"):
		for s in String(args.shots).split(","):
			var p := s.split(":")
			var q := p[1].split("@")
			shots.append([float(p[0]), q[0], q[1] if q.size() > 1 else ""])
	fixed_cam = args.get("cam", "")
	for sh in shots:
		if sh[2] != "": fixed_cam = sh[2]; break
	if fixed_cam != "": cam.set_process(false)
	if args.has("nohud"): hud.visible = false
	if args.has("perf"): RenderingServer.viewport_set_measure_render_time(get_viewport().get_viewport_rid(), true)
	if args.has("off"): _perf_off(String(args.off))

## Zum Messen Teile abschalten: --off=trees,shadow,ssao,glow,far,mid,inner,msaa,dress
func _perf_off(list: String) -> void:
	for k in list.split("+"):
		match k:
			"shadow": for n in find_children("*", "DirectionalLight3D", true, false): n.shadow_enabled = false
			"ssao": for n in find_children("*", "WorldEnvironment", true, false): n.environment.ssao_enabled = false
			"glow": for n in find_children("*", "WorldEnvironment", true, false): n.environment.glow_enabled = false
			"msaa": get_viewport().msaa_3d = Viewport.MSAA_DISABLED
			"trees": for n in world.find_children("*", "MultiMeshInstance3D", true, false): n.visible = false
			_: var n := world.find_child(k, true, false); if n: n.visible = false

func _parse_sim(s: String) -> void:
	Ctl.use_sim = true
	for part in s.split(","):
		var a := part.split("@")
		var kv := a[0].split(":")
		var tt := a[1].split("-")
		var val: Variant = true if kv.size() == 1 else float(kv[1])
		sim.append({"k": kv[0], "v": val, "t0": float(tt[0]), "t1": float(tt[1])})

func _physics_process(dt: float) -> void:
	clock += dt
	if Ctl.use_sim:
		Ctl.sim = {}
		for e in sim:
			if clock >= e.t0 and clock < e.t1: Ctl.sim[e.k] = e.v
	if args.has("log"):
		log_t += dt
		if log_t >= 0.1:
			log_t = 0.0
			print("t=%.2f mode=%s d=%.2f x=%.2f y=%.2f v=%.2f vy=%.2f yaw=%.0f surf=%s th=%.2f" % [clock, Rider.Mode.keys()[rider.mode], -rider.pos.z, rider.pos.x, rider.pos.y - park.height(rider.pos.x, rider.pos.z), rider.vel.length(), rider.vel.y, rad_to_deg(atan2(rider.body.z.x, rider.body.z.z)), rider.surface, rider.rail_theta])
	if args.has("quit") and clock >= float(args.quit):
		if args.has("log"): print("foot_err max=%.3f m" % body.foot_err)
		get_tree().quit()

var perf_t := 0.0
var perf_n := 0

func _process(dt: float) -> void:
	if args.has("perf"):
		perf_n += 1
		if perf_n >= 5:
			var now := Time.get_ticks_usec() / 1e6
			perf_t = now - perf_t
			var vp := get_viewport().get_viewport_rid()
			print("fps=%.1f cpu=%.1fms gpu=%.1fms prims=%d draws=%d objs=%d" % [perf_n / perf_t,
				RenderingServer.viewport_get_measured_render_time_cpu(vp) + RenderingServer.get_frame_setup_time_cpu(),
				RenderingServer.viewport_get_measured_render_time_gpu(vp),
				RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME),
				RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME),
				RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_OBJECTS_IN_FRAME)])
			perf_t = now
			perf_n = 0
	if fixed_cam != "":
		var p := rider.pos + Vector3(0, 1.0, 0)
		var f := rider.ski_dir()
		var r := f.cross(Vector3.UP)
		match fixed_cam:
			"side": cam.global_position = p + r * 4.0 + Vector3(0, 0.3, 0)
			"front": cam.global_position = p + f * 4.0 + Vector3(0, 0.2, 0)
			"back": cam.global_position = p - f * 4.0 + Vector3(0, 0.4, 0)
			"quarter": cam.global_position = p + (f + r).normalized() * 4.0 + Vector3(0, 0.6, 0)
			"wide": cam.global_position = p + r * 14.0 + Vector3(0, 4.0, 4.0)
			"pano":
				cam.global_position = p + Vector3(0, 18.0, 30.0)
				cam.look_at(p + Vector3(0, 10.0, -400.0))
			"forest":
				cam.global_position = p + Vector3(14.0, 1.2, 0.0)
				cam.look_at(p + Vector3(40.0, 4.0, -30.0))
		var c := Vector3(0, -0.15, 0)
		match fixed_cam:
			"cfront": cam.global_position = p + f * 2.6 + c
			"cside": cam.global_position = p + r * 2.6 + c
			"cback": cam.global_position = p - f * 2.6 + c
			"cquarter": cam.global_position = p + (f + r).normalized() * 2.6 + c
			"cbackq": cam.global_position = p + (r - f).normalized() * 2.6 + c
			"hands": cam.global_position = p + (f * 0.6 + r).normalized() * 1.3 + Vector3(0, -0.2, 0)
			"feet": cam.global_position = rider.pos + r * 1.3 + f * 0.3 + Vector3(0, 0.35, 0)
			"feettop": cam.global_position = rider.pos - f * 1.2 + r * 0.5 + Vector3(0, 1.3, 0)
		if fixed_cam == "pano" or fixed_cam == "forest":
			pass
		elif fixed_cam == "feet" or fixed_cam == "feettop":
			cam.fov = 40.0
			cam.look_at(rider.pos + Vector3(0, 0.15, 0))
		elif fixed_cam.begins_with("c") or fixed_cam == "hands":
			cam.fov = 40.0
			cam.look_at(p + Vector3(0, -0.12, 0))
		else:
			cam.look_at(p)
	if shots.size() > 0 and shots[0][2] != "": fixed_cam = shots[0][2]
	while shots.size() > 0 and clock >= shots[0][0]:
		var path: String = shots.pop_front()[1]
		await RenderingServer.frame_post_draw
		get_viewport().get_texture().get_image().save_png(path)
		print("shot ", path)

func _environment() -> void:
	var env := Environment.new()
	var sky := Sky.new()
	var sm := ProceduralSkyMaterial.new()
	sm.sky_top_color = Color(0.22, 0.42, 0.72)
	sm.sky_horizon_color = Color(0.72, 0.8, 0.88)
	sm.ground_horizon_color = Color(0.72, 0.8, 0.88)
	sm.ground_bottom_color = Color(0.5, 0.55, 0.6)
	sm.sun_angle_max = 20.0
	sm.sun_curve = 0.12
	sky.sky_material = sm
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_energy = 0.9
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_AGX
	env.tonemap_exposure = 1.25
	env.tonemap_white = 6.0
	env.ssao_enabled = true
	env.glow_enabled = true
	env.glow_intensity = 0.35
	env.glow_bloom = 0.04
	env.glow_hdr_threshold = 1.3
	env.fog_enabled = true
	env.fog_mode = Environment.FOG_MODE_DEPTH
	env.fog_light_color = Color(0.74, 0.81, 0.89)
	env.fog_depth_begin = 400.0
	env.fog_depth_end = 45000.0
	env.fog_depth_curve = 0.8
	env.fog_sky_affect = 0.0
	env.adjustment_enabled = true
	env.adjustment_saturation = 1.05
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)
	var sun := DirectionalLight3D.new()
	sun.rotation = Vector3(deg_to_rad(-36.0), deg_to_rad(155.0), 0.0)
	sun.light_energy = 2.0
	sun.light_color = Color(1.0, 0.97, 0.92)
	sun.shadow_enabled = true
	sun.shadow_blur = 1.0
	sun.light_angular_distance = 0.6
	add_child(sun)
	Gfx.apply_env(env, sun)
	Gfx.changed.connect(func(_l): Gfx.apply_env(env, sun))
