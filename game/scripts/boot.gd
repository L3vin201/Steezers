extends Control
## Start + Selbst-Update. Die .exe enthält das ganze Spiel; neuere Spieldaten (game.pck) werden von
## GitHub Releases geladen und das Spiel startet sich damit neu (--main-pack). Kanal steht in build.json.
## Im Editor und bei Tests (nicht exportiert) wird nichts geprüft.

const REPO := "L3vin201/steezers"

var info := {"build": 0, "channel": "dev"}
var label: Label
var bar: ProgressBar
var http: HTTPRequest
var cache_dir := "user://update"

func _ready() -> void:
	_ui()
	var f := FileAccess.open("res://build.json", FileAccess.READ)
	if f:
		var j = JSON.parse_string(f.get_as_text())
		if j is Dictionary: info.merge(j, true)
	print("steezers build ", info.build, " channel ", info.channel)
	var args := OS.get_cmdline_user_args()
	if not OS.has_feature("template") or "--from-update" in args or "--no-update" in args:
		_start()
		return
	DirAccess.make_dir_recursive_absolute(cache_dir)
	_say("Checking for updates …")
	http = HTTPRequest.new()
	http.timeout = 8.0
	add_child(http)
	http.request_completed.connect(_on_version)
	if http.request(_url("version.json")) != OK:
		_use_cache()

func _url(file: String) -> String:
	return "https://github.com/%s/releases/download/%s-latest/%s" % [REPO, info.channel, file]

func _cached_build() -> int:
	var f := FileAccess.open(cache_dir + "/version.json", FileAccess.READ)
	if f == null or not FileAccess.file_exists(cache_dir + "/game.pck"): return -1
	var j = JSON.parse_string(f.get_as_text())
	return int(j.build) if j is Dictionary and j.has("build") else -1

func _on_version(result: int, code: int, _h: PackedStringArray, body: PackedByteArray) -> void:
	if result != HTTPRequest.RESULT_SUCCESS or code != 200:
		_use_cache()
		return
	var j = JSON.parse_string(body.get_string_from_utf8())
	if not (j is Dictionary) or not j.has("build"):
		_use_cache()
		return
	var remote := int(j.build)
	if remote <= maxi(int(info.build), _cached_build()):
		_use_cache()
		return
	_say("Downloading update …")
	bar.visible = true
	http.request_completed.disconnect(_on_version)
	http.request_completed.connect(_on_pck.bind(body))
	http.download_file = cache_dir + "/game.part"
	http.timeout = 0.0
	if http.request(_url("game.pck")) != OK:
		_use_cache()

func _on_pck(result: int, code: int, _h: PackedStringArray, _b: PackedByteArray, version: PackedByteArray) -> void:
	if result != HTTPRequest.RESULT_SUCCESS or code != 200:
		DirAccess.remove_absolute(cache_dir + "/game.part")
		_use_cache()
		return
	DirAccess.rename_absolute(cache_dir + "/game.part", cache_dir + "/game.pck")
	var f := FileAccess.open(cache_dir + "/version.json", FileAccess.WRITE)
	f.store_buffer(version)
	f.close()
	_use_cache()

## Neuere Spieldaten vorhanden: damit neu starten, sonst das eingebaute Spiel
func _use_cache() -> void:
	if _cached_build() > int(info.build):
		_say("Starting …")
		var pck := ProjectSettings.globalize_path(cache_dir + "/game.pck")
		var pid := OS.create_process(OS.get_executable_path(), ["--main-pack", pck, "--", "--from-update"])
		if pid > 0:
			get_tree().quit()
			return
	_start()

func _start() -> void:
	get_tree().change_scene_to_file.call_deferred("res://scenes/main.tscn")

func _process(_dt: float) -> void:
	if http and bar.visible:
		var total := http.get_body_size()
		if total > 0: bar.value = 100.0 * http.get_downloaded_bytes() / total

func _say(t: String) -> void:
	label.text = t

func _ui() -> void:
	set_anchors_preset(Control.PRESET_FULL_RECT)
	var bg := ColorRect.new()
	bg.color = Color(0.07, 0.09, 0.1)
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	add_child(bg)
	var v := VBoxContainer.new()
	v.set_anchors_preset(Control.PRESET_CENTER)
	v.custom_minimum_size = Vector2(420, 90)
	v.position = -v.custom_minimum_size * 0.5
	add_child(v)
	var t := Label.new()
	t.text = "STEEZERS"
	t.add_theme_font_size_override("font_size", 44)
	t.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	v.add_child(t)
	label = Label.new()
	label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	label.add_theme_color_override("font_color", Color(0.75, 0.78, 0.8))
	v.add_child(label)
	bar = ProgressBar.new()
	bar.visible = false
	bar.custom_minimum_size = Vector2(420, 10)
	bar.show_percentage = false
	v.add_child(bar)
