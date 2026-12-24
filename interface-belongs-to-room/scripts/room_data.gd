extends Resource
## How the room rings, baked offline by analysis/analyze.py from the master
## WAV. Every array is plain data; nothing here listens to the audio bus, so
## the motion it drives is identical on every machine and every launch.

@export var source_name := ""
@export var placeholder := false
@export var sample_rate := 44100
@export var duration := 0.0
@export var frame_rate := 60.0
## RMS envelope, 0..1 over -72..0 dBFS, one value per frame.
@export var env := PackedFloat32Array()
## Four bands per frame, interleaved (low, low-mid, high-mid, high), 0..1.
@export var bands := PackedFloat32Array()
## Onset times in seconds, ascending.
@export var onset_time := PackedFloat32Array()
@export var onset_strength := PackedFloat32Array()
@export var onset_band := PackedFloat32Array()
## Fitted amplitude decay constant per onset, seconds (tail = 6.91 * tau).
@export var onset_tau := PackedFloat32Array()


func env_at(t: float) -> float:
	var i := int(t * frame_rate)
	if i < 0 or i >= env.size():
		return 0.0
	return env[i]


func tau_max() -> float:
	var m := 0.0
	for v in onset_tau:
		m = maxf(m, v)
	return m


func tau_stats() -> Vector3:
	if onset_tau.is_empty():
		return Vector3.ZERO
	var s := Array(onset_tau)
	s.sort()
	return Vector3(s[0], s[s.size() / 2], s[s.size() - 1])
