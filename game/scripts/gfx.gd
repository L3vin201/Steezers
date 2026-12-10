extends Node
## Grafik-Stufen (Autoload `Gfx`): 0 Niedrig, 1 Mittel, 2 Hoch.
## Erster Start: Laptop-/Prozessor-Grafik → Niedrig, Grafikkarte → Hoch, sonst Mittel.
## Gespeichert in user://settings.cfg. Wechsel im Pausenmenü wirkt sofort.

signal changed(level: int)

const NAMES := ["Low", "Medium", "High"]
const PATH := "user://settings.cfg"

var level := 1

## Werte pro Stufe
const SCALE := [0.8, 0.9, 1.0]           # 3D-Auflösung (FSR hochskaliert)
const SHADOW_SIZE := [2048, 4096, 8192]
const SHADOW_DIST := [80.0, 110.0, 140.0]
const SHADOW_SPLITS := [2, 2, 4]
const SHADOW_SOFT := [1, 2, 3]
const TREE_NEAR := [45.0, 80.0, 120.0]     # bis hier volle Fichten
const TREE_MID := [140.0, 220.0, 320.0]    # bis hier einfache Fichten, danach Silhouetten

func _ready() -> void:
	var cfg := ConfigFile.new()
	if cfg.load(PATH) == OK and cfg.has_section_key("gfx", "level"):
		level = clampi(int(cfg.get_value("gfx", "level")), 0, 2)
	else:
		level = auto_level()
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--gfx="): level = clampi(int(a.split("=")[1]), 0, 2)
	print("gfx level ", NAMES[level], " (", RenderingServer.get_video_adapter_name(), ")")
	apply_viewport()

func auto_level() -> int:
	match RenderingServer.get_video_adapter_type():
		RenderingDevice.DEVICE_TYPE_DISCRETE_GPU: return 2
		RenderingDevice.DEVICE_TYPE_INTEGRATED_GPU, RenderingDevice.DEVICE_TYPE_CPU: return 0
	return 1

func set_level(l: int) -> void:
	level = clampi(l, 0, 2)
	var cfg := ConfigFile.new()
	cfg.load(PATH)
	cfg.set_value("gfx", "level", level)
	cfg.save(PATH)
	apply_viewport()
	changed.emit(level)

func apply_viewport() -> void:
	var vp := get_viewport()
	vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_FSR if SCALE[level] < 1.0 else Viewport.SCALING_3D_MODE_BILINEAR
	vp.scaling_3d_scale = SCALE[level]
	vp.msaa_3d = Viewport.MSAA_2X if level == 2 else Viewport.MSAA_DISABLED
	vp.screen_space_aa = Viewport.SCREEN_SPACE_AA_DISABLED if level == 2 else Viewport.SCREEN_SPACE_AA_FXAA
	RenderingServer.directional_shadow_atlas_set_size(SHADOW_SIZE[level], true)
	RenderingServer.directional_soft_shadow_filter_set_quality(SHADOW_SOFT[level])

## Licht und Umgebung (aus main.gd bei Start und bei Wechsel)
func apply_env(env: Environment, sun: DirectionalLight3D) -> void:
	env.ssao_enabled = level >= 1
	env.ssao_radius = 1.2
	env.ssao_intensity = 1.4
	env.glow_enabled = level >= 1
	sun.directional_shadow_max_distance = SHADOW_DIST[level]
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS if SHADOW_SPLITS[level] == 4 else DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
