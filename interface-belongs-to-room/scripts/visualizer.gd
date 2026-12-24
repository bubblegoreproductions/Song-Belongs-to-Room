extends ColorRect
## Feeds the visualizer shader from the baked room data at a 15 fps budget.
##
## Each update is a pure function of the audio clock quantized to 1/15 s:
## frame k always shows the same image, on every machine and every launch,
## whether you got there by playing or by seeking.

const Layout = preload("res://scripts/layout.gd")
const FPS := 15.0
const MAX_VOICES := 32
const MODES := 3

var room
var mode := 0
var frame_index := -1
var latest_tau := 0.0
## Wall-clock ticks (usec) of every frame change, for the self-test.
var stamps := PackedInt64Array()

var _window_s := 8.0
var _seeds := PackedVector4Array()


func setup(room_data, palette) -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	position = Vector2(Layout.VIS.position)
	size = Vector2(Layout.VIS.size)
	var mat := ShaderMaterial.new()
	mat.shader = preload("res://shaders/visualizer.gdshader")
	mat.set_shader_parameter("ramp", palette.as_vec3(palette.ramp))
	mat.set_shader_parameter("size", Vector2(Layout.VIS.size))
	material = mat
	set_mode(mode)
	set_room(room_data)


## Switch to another song's room data.
func set_room(room_data) -> void:
	room = room_data
	_window_s = 6.91 * maxf(room.tau_max(), 0.05)
	_seeds.resize(room.onset_time.size())
	for i in room.onset_time.size():
		_seeds[i] = Vector4(_hash01(i, 1), _hash01(i, 2), _hash01(i, 3), _hash01(i, 4))
	frame_index = -1
	update_for_time(0.0)


func set_mode(m: int) -> void:
	mode = posmod(m, MODES)
	(material as ShaderMaterial).set_shader_parameter("mode", mode)


## Returns true when the frame advanced.
func update_for_time(t: float) -> bool:
	var k := int(floor(t * FPS))
	if k == frame_index:
		return false
	frame_index = k
	var tq := k / FPS
	var voices := PackedVector4Array()
	var seeds := PackedVector4Array()
	voices.resize(MAX_VOICES)
	seeds.resize(MAX_VOICES)
	var n := 0
	var total := 0.0
	var times: PackedFloat32Array = room.onset_time
	var i := times.bsearch(tq, false) - 1
	latest_tau = room.onset_tau[i] if i >= 0 else 0.0
	while i >= 0 and n < MAX_VOICES:
		var age := tq - times[i]
		if age > _window_s:
			break
		var tau: float = room.onset_tau[i]
		if age <= 6.91 * tau:
			total += room.onset_strength[i] * exp(-age / tau)
			voices[n] = Vector4(age, tau, room.onset_strength[i], room.onset_band[i])
			seeds[n] = _seeds[i]
			n += 1
		i -= 1
	var mat := material as ShaderMaterial
	mat.set_shader_parameter("voices", voices)
	mat.set_shader_parameter("seeds", seeds)
	mat.set_shader_parameter("voice_count", n)
	# Dense passages ring many sounds at once; compress them so the field
	# keeps its shape instead of washing out. Sparse passages are untouched.
	mat.set_shader_parameter("norm", 1.0 / maxf(1.0, total / 2.5))
	stamps.append(Time.get_ticks_usec())
	return true


## Fixed per-onset random numbers (integer hash, same everywhere).
static func _hash01(i: int, k: int) -> float:
	var x := (i * 374761393 + k * 668265263) & 0xffffffff
	x = ((x ^ (x >> 13)) * 1274126177) & 0xffffffff
	x = x ^ (x >> 16)
	return float(x & 0xffff) / 65535.0
