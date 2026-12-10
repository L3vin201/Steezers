extends Node
## Eingaben an einem Ort: Tastatur + Gamepad. Tests können Eingaben vorgeben (sim).
## Achsen: steer (-1 links … 1 rechts), lean (-1 zurück … 1 vor)

var sim: Dictionary = {}          # z. B. {"steer": 1.0, "jump": true} – überschreibt echte Eingaben
var use_sim := false

func _key(k: Key) -> bool:
	return Input.is_physical_key_pressed(k)

func _pad_axis(a: JoyAxis) -> float:
	var v := Input.get_joy_axis(0, a)
	return 0.0 if absf(v) < 0.18 else v

func steer() -> float:
	if use_sim: return float(sim.get("steer", 0.0))
	var v := 0.0
	if _key(KEY_A) or _key(KEY_LEFT): v -= 1.0
	if _key(KEY_D) or _key(KEY_RIGHT): v += 1.0
	if v == 0.0: v = _pad_axis(JOY_AXIS_LEFT_X)
	return clampf(v, -1.0, 1.0)

func lean() -> float:
	if use_sim: return float(sim.get("lean", 0.0))
	var v := 0.0
	if _key(KEY_W) or _key(KEY_UP): v += 1.0
	if _key(KEY_S) or _key(KEY_DOWN): v -= 1.0
	if v == 0.0: v = -_pad_axis(JOY_AXIS_LEFT_Y)
	return clampf(v, -1.0, 1.0)

func jump() -> bool:
	if use_sim: return bool(sim.get("jump", false))
	return _key(KEY_SPACE) or Input.is_joy_button_pressed(0, JOY_BUTTON_A)

func grab() -> bool:
	if use_sim: return bool(sim.get("grab", false))
	return _key(KEY_SHIFT) or Input.is_joy_button_pressed(0, JOY_BUTTON_RIGHT_SHOULDER)

func brake() -> bool:
	if use_sim: return bool(sim.get("brake", false))
	return _key(KEY_S) or _key(KEY_DOWN) or Input.get_joy_axis(0, JOY_AXIS_TRIGGER_LEFT) > 0.4

func marker() -> bool:
	if use_sim: return bool(sim.get("marker", false))
	return _key(KEY_X) or Input.is_joy_button_pressed(0, JOY_BUTTON_DPAD_DOWN)

func restart() -> bool:
	if use_sim: return bool(sim.get("restart", false))
	return _key(KEY_R) or Input.is_joy_button_pressed(0, JOY_BUTTON_BACK)
