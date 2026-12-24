extends Node
## One AudioStreamPlayer on the dedicated "Release" bus, and the one clock
## everything reads.
##
## now() returns what the listener is hearing:
##   get_playback_position() + AudioServer.get_time_since_last_mix()
##     - AudioServer.get_output_latency()
## The time readout, the seek bar and the visualizer all read now().

signal state_changed
## The current song played to its end.
signal track_finished

enum State { STOPPED, PLAYING, PAUSED }

const BUS := "Release"

var player: AudioStreamPlayer
var state := State.STOPPED
var length := 0.0
var volume := 0.8
var muted := false

## Ticks (usec since engine start) when play was first asked for, and when
## the first sample reached the listener.
var play_requested_usec := -1
var first_audible_usec := -1

var _held := 0.0      # position while stopped or paused
var _last := 0.0      # keeps the display from stepping backwards between mixes
var _start_pos := 0.0 # where the current run of playback began
var _bus := 0


func setup() -> void:
	player = AudioStreamPlayer.new()
	player.bus = BUS
	# Mix through the engine on every target (including the browser) so the
	# playback position and the mix clock mean the same thing everywhere.
	player.playback_type = AudioServer.PLAYBACK_TYPE_STREAM
	add_child(player)
	player.finished.connect(_on_finished)
	_bus = maxi(0, AudioServer.get_bus_index(BUS))
	_apply_volume()


## Load a song, stopped at its start. `length_hint` stands in for the length
## while the stream is still on its way (the browser fetches songs on demand).
func set_stream(stream: AudioStream, length_hint := 0.0) -> void:
	player.stop()
	player.stream = stream
	length = stream.get_length() if stream else length_hint
	_held = 0.0
	_last = 0.0
	_start_pos = 0.0
	state = State.STOPPED
	state_changed.emit()


func has_stream() -> bool:
	return player != null and player.stream != null


## The raw listener-time formula, unclamped.
func heard_position() -> float:
	return player.get_playback_position() + AudioServer.get_time_since_last_mix() \
		- AudioServer.get_output_latency()


func now() -> float:
	if state != State.PLAYING:
		return _held
	var t := clampf(heard_position(), 0.0, length)
	# Before the first post-seek samples reach the speaker the formula reads
	# slightly behind the requested point; hold the requested point until the
	# listener catches up, and never step backwards between mixes.
	t = maxf(t, _last)
	_last = t
	return t


func is_playing() -> bool:
	return state == State.PLAYING


func play() -> void:
	if state == State.PLAYING or not has_stream():
		return
	if play_requested_usec < 0:
		play_requested_usec = Time.get_ticks_usec()
	if _held >= length - 0.05:
		_held = 0.0
	_start_pos = _held
	_last = _held
	player.play(_held)
	state = State.PLAYING
	state_changed.emit()


func pause() -> void:
	if state != State.PLAYING:
		return
	_held = now()
	player.stop()
	state = State.PAUSED
	state_changed.emit()


func toggle() -> void:
	if state == State.PLAYING:
		pause()
	else:
		play()


func stop() -> void:
	player.stop()
	_held = 0.0
	_last = 0.0
	state = State.STOPPED
	state_changed.emit()


func seek(pos: float) -> void:
	pos = clampf(pos, 0.0, maxf(0.0, length - 0.01))
	_held = pos
	_last = pos
	_start_pos = pos
	if state == State.PLAYING:
		player.seek(pos)
	state_changed.emit()


func set_volume(v: float) -> void:
	volume = clampf(v, 0.0, 1.0)
	_apply_volume()


func set_muted(m: bool) -> void:
	muted = m
	AudioServer.set_bus_mute(_bus, muted)


func _apply_volume() -> void:
	if player:
		# Squared so the slider's middle sits near -12 dB, closer to how loud
		# it feels than a straight line.
		player.volume_db = linear_to_db(maxf(volume * volume, 0.00001))


func _process(_delta: float) -> void:
	if first_audible_usec < 0 and state == State.PLAYING:
		if heard_position() > _start_pos:
			first_audible_usec = Time.get_ticks_usec()


## Let the mixer drop its playback before the engine shuts down.
func release() -> void:
	if player:
		player.stop()
		player.stream = null
	state = State.STOPPED


func _on_finished() -> void:
	_held = 0.0
	_last = 0.0
	state = State.STOPPED
	state_changed.emit()
	track_finished.emit()
