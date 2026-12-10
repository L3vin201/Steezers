class_name Hud
extends CanvasLayer
## Schlichtes HUD: keine Punkte, keine Balance-Anzeige. Nur kurze Hinweise.

const CONTROLS := "W  push      A / D  turn      S  brake\nSpace  hold + release to pop      Shift  grab / tuck\nX  set marker      R  back to marker      hold R  new run\nEsc  pause      F1  hide controls"

var toast_label: Label
var help: Label
var pause_box: PanelContainer
var toast_t := 0.0
var rider: Rider

func setup(r: Rider) -> void:
	rider = r
	rider.toast.connect(show_toast)
	var font := SystemFont.new()
	font.font_names = PackedStringArray(["Inter", "Segoe UI", "Helvetica", "Arial", "sans-serif"])
	toast_label = Label.new()
	toast_label.add_theme_font_override("font", font)
	toast_label.add_theme_font_size_override("font_size", 26)
	toast_label.add_theme_color_override("font_color", Color(0.97, 0.97, 0.98))
	toast_label.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.55))
	toast_label.add_theme_constant_override("shadow_offset_y", 2)
	toast_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	toast_label.set_anchors_preset(Control.PRESET_CENTER_TOP)
	toast_label.position = Vector2(-300, 60)
	toast_label.size = Vector2(600, 40)
	add_child(toast_label)
	help = Label.new()
	help.text = CONTROLS
	help.add_theme_font_override("font", font)
	help.add_theme_font_size_override("font_size", 15)
	help.add_theme_color_override("font_color", Color(0.97, 0.97, 0.98, 0.85))
	help.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.6))
	help.add_theme_constant_override("shadow_offset_y", 1)
	help.add_theme_constant_override("line_spacing", 4)
	help.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	help.position = Vector2(28, -118)
	add_child(help)
	var bl := Label.new()
	var bi := FileAccess.get_file_as_string("res://build.json")
	var j: Variant = JSON.parse_string(bi) if bi != "" else null
	bl.text = "dev build %d" % int(j.build) if j is Dictionary and j.has("build") else "dev"
	bl.add_theme_font_override("font", font)
	bl.add_theme_font_size_override("font_size", 12)
	bl.add_theme_color_override("font_color", Color(1, 1, 1, 0.45))
	bl.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	bl.position = Vector2(-110, -26)
	add_child(bl)
	_build_pause(font)

func _build_pause(font: Font) -> void:
	pause_box = PanelContainer.new()
	pause_box.process_mode = Node.PROCESS_MODE_ALWAYS
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0.114, 0.141, 0.153, 0.96)
	sb.set_corner_radius_all(7)
	sb.content_margin_left = 36
	sb.content_margin_right = 36
	sb.content_margin_top = 28
	sb.content_margin_bottom = 28
	pause_box.add_theme_stylebox_override("panel", sb)
	pause_box.set_anchors_preset(Control.PRESET_CENTER)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 10)
	pause_box.add_child(v)
	var title := Label.new()
	title.text = "PAUSED"
	title.add_theme_font_override("font", font)
	title.add_theme_font_size_override("font_size", 30)
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	v.add_child(title)
	for item in [["Resume", _resume], ["Back to marker", _to_marker], ["New run", _new_run], ["Quit", _quit]]:
		var b := Button.new()
		b.text = item[0]
		b.custom_minimum_size = Vector2(260, 44)
		b.add_theme_font_override("font", font)
		b.add_theme_font_size_override("font_size", 18)
		b.pressed.connect(item[1])
		v.add_child(b)
		if item[0] == "New run":
			var g := Button.new()
			g.custom_minimum_size = Vector2(260, 44)
			g.add_theme_font_override("font", font)
			g.add_theme_font_size_override("font_size", 18)
			g.text = "Graphics: " + Gfx.NAMES[Gfx.level]
			g.pressed.connect(func():
				Gfx.set_level((Gfx.level + 1) % 3)
				g.text = "Graphics: " + Gfx.NAMES[Gfx.level])
			v.add_child(g)
	pause_box.visible = false
	add_child(pause_box)

func show_toast(text: String) -> void:
	if text == "": return
	toast_label.text = text
	toast_t = 1.8

func _process(dt: float) -> void:
	toast_t = maxf(0.0, toast_t - dt)
	toast_label.modulate.a = clampf(toast_t / 0.4, 0.0, 1.0)
	pause_box.position = (get_viewport().get_visible_rect().size - pause_box.size) * 0.5

func _unhandled_input(e: InputEvent) -> void:
	if e is InputEventKey and e.pressed and not e.echo:
		if e.physical_keycode == KEY_F1:
			help.visible = not help.visible
		elif e.physical_keycode == KEY_ESCAPE:
			if get_tree().paused: _resume()
			else: _pause()
	if e is InputEventJoypadButton and e.pressed and e.button_index == JOY_BUTTON_START:
		if get_tree().paused: _resume()
		else: _pause()

func _pause() -> void:
	get_tree().paused = true
	pause_box.visible = true
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE

func _resume() -> void:
	get_tree().paused = false
	pause_box.visible = false

func _to_marker() -> void:
	_resume()
	if rider.marker_set: rider.respawn(rider.marker_pos, rider.marker_yaw)
	else: rider.respawn(rider.start_pos, 0.0)

func _new_run() -> void:
	_resume()
	rider.marker_set = false
	rider.respawn(rider.start_pos, 0.0)

func _quit() -> void:
	get_tree().quit()
