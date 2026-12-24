extends SceneTree
var p: AudioStreamPlayer
var fin := false
func _initialize():
	p = AudioStreamPlayer.new()
	p.stream = load("res://assets/tracks/master.ogg")
	p.playback_type = AudioServer.PLAYBACK_TYPE_STREAM
	p.volume_db = -80
	root.add_child(p)
	p.finished.connect(func(): fin = true)
	_run.call_deferred()
func _run():
	print("length ", p.stream.get_length())
	p.play(0.0)
	for target in [30.0, 100.0, 156.0, 200.0, 234.0, 280.0]:
		fin = false
		p.seek(target)
		var t0 := Time.get_ticks_msec()
		while Time.get_ticks_msec() - t0 < 600:
			await process_frame
		print("seek %.1f -> pos %.2f playing=%s finished=%s" % [target, p.get_playback_position(), p.playing, fin])
		if not p.playing:
			p.play(target)
	quit()
