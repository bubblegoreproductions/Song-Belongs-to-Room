extends Node
## `--self-test FILE.json`: start the player the way a listener would, drive
## it with real mouse and keyboard events for a few seconds, judge each step
## from the player's own state, write the results and quit.
##
## {"version": 1, "steps": [{"step": "...", "passed": true, "detail": "..."}]}
##
## Steps: act (play/pause by key and by button), move (the playhead: click
## the seek bar, drag it, arrow keys), hud (time readout, marquee, visualizer
## and seek knob are drawn and follow the clock), volume, modes, drawer,
## scale. Nothing is saved to the listener's settings.

const Layout = preload("res://scripts/layout.gd")
## Scripted events carry this device id; while the self-test runs the deck
## ignores mouse events from the real pointer so a stray hand on the mouse
## cannot steer a scripted drag.
const DEVICE := 77

var main
var out_path := ""
var steps := []


func start(m, path: String) -> void:
	main = m
	out_path = path
	_run.call_deferred()
	# Never hang the check step.
	get_tree().create_timer(60.0).timeout.connect(func(): _finish("watchdog: stopped after 60 s"))


func _frames(n: int) -> void:
	for i in n:
		await get_tree().process_frame


func _seconds(s: float) -> void:
	var until := Time.get_ticks_usec() + int(s * 1000000.0)
	while Time.get_ticks_usec() < until:
		await get_tree().process_frame


func _step(name: String, ok: bool, detail: String) -> void:
	steps.append({"step": name, "passed": ok, "detail": detail})
	print("[self-test] %s %s - %s" % [name, "PASS" if ok else "FAIL", detail])


# ---------------------------------------------------------------- input

## Scripted mouse events go straight into the player's logical canvas (the
## SubViewport), in logical pixels. Going through the OS window instead lets
## the real pointer entering or leaving the window cancel a scripted drag.
func _mouse(p: Vector2i, pressed: bool, motion := false) -> void:
	var pos := Vector2(p) + Vector2(0.5, 0.5)
	var e: InputEventMouse
	if motion:
		var m := InputEventMouseMotion.new()
		m.button_mask = MOUSE_BUTTON_MASK_LEFT if pressed else 0
		e = m
	else:
		var b := InputEventMouseButton.new()
		b.button_index = MOUSE_BUTTON_LEFT
		b.pressed = pressed
		b.button_mask = MOUSE_BUTTON_MASK_LEFT if pressed else 0
		e = b
	e.position = pos
	e.global_position = pos
	e.device = DEVICE
	main.viewport.push_input(e, true)


func _click(p: Vector2i) -> void:
	_mouse(p, false, true)
	await _frames(1)
	_mouse(p, true)
	await _frames(2)
	_mouse(p, false)
	await _frames(2)


func _center(r: Rect2i) -> Vector2i:
	return r.position + r.size / 2


func _key(code: Key) -> void:
	var e := InputEventKey.new()
	e.keycode = code
	e.physical_keycode = code
	e.pressed = true
	Input.parse_input_event(e)
	await _frames(1)
	var u := e.duplicate()
	u.pressed = false
	Input.parse_input_event(u)
	await _frames(2)


# ---------------------------------------------------------------- run

func _run() -> void:
	var a = main.audio
	await _seconds(0.5)

	# act: play/pause by space and by the play button.
	var was: bool = a.is_playing()
	await _key(KEY_SPACE)
	var after_space: bool = a.is_playing()
	await _key(KEY_SPACE)
	var after_space2: bool = a.is_playing()
	await _click(_center(Layout.BTN_PLAY))
	var after_click: bool = a.is_playing()
	await _click(_center(Layout.BTN_PLAY))
	var after_click2: bool = a.is_playing()
	_step("act", was and not after_space and after_space2 and not after_click and after_click2,
		"autoplay %s; space paused %s, resumed %s; play button paused %s, resumed %s" % [
			was, not after_space, after_space2, not after_click, after_click2])

	# move: the playhead goes where it is sent. One pixel of the seek bar is
	# length / track pixels seconds, so allow a pixel and a half of that.
	var px_s: float = a.length / float(Layout.SEEK.size.x - 2 - Layout.SEEK_KNOB_W)
	var tol := maxf(0.6, px_s * 1.5)
	await _click(Vector2i(Layout.seek_knob_x(0.5) + Layout.SEEK_KNOB_W / 2, _center(Layout.SEEK).y))
	await _seconds(0.1)
	var at_half: float = a.now()
	var half_ok := absf(at_half - a.length * 0.5) < tol
	var before_arrow: float = a.now()
	await _key(KEY_RIGHT)
	var after_arrow: float = a.now()
	var arrow_ok := absf((after_arrow - before_arrow) - Layout.SEEK_STEP_S) < 0.5
	# Drag: readout shows the requested point during the drag.
	var y := _center(Layout.SEEK).y
	_mouse(Vector2i(Layout.seek_knob_x(0.2) + Layout.SEEK_KNOB_W / 2, y), false, true)
	await _frames(1)
	_mouse(Vector2i(Layout.seek_knob_x(0.2) + Layout.SEEK_KNOB_W / 2, y), true)
	await _frames(2)
	_mouse(Vector2i(Layout.seek_knob_x(0.75) + Layout.SEEK_KNOB_W / 2, y), true, true)
	await _frames(2)
	var during: float = main.deck.shown_time()
	var during_ok: bool = main.deck.drag == "seek" and absf(during - a.length * 0.75) < tol
	_mouse(Vector2i(Layout.seek_knob_x(0.75) + Layout.SEEK_KNOB_W / 2, y), false)
	await _seconds(0.1)
	var released: float = a.now()
	var release_ok := absf(released - a.length * 0.75) < tol
	_step("move", half_ok and arrow_ok and during_ok and release_ok,
		"seek click to %.2f s (asked %.2f); right arrow +%.2f s; drag readout %.2f s, landed %.2f s (asked %.2f)" % [
			at_half, a.length * 0.5, after_arrow - before_arrow, during, released, a.length * 0.75])

	# hud: readout follows the clock, marquee scrolls, visualizer advances.
	var f0: int = main.vis.frame_index
	var m0: int = main.deck.marquee_offset()
	var t0: float = a.now()
	await _seconds(2.0)
	var f1: int = main.vis.frame_index
	var t1: float = a.now()
	var m_moved := false
	for i in 40:
		if main.deck.marquee_offset() != m0:
			m_moved = true
			break
		await _seconds(0.1)
	var now_s := int(floor(a.now()))
	var readout: String = main.deck.time_text(a.now())
	var expect_readout := "%d:%02d" % [now_s / 60, now_s % 60]
	var frames_per_s := (f1 - f0) / maxf(t1 - t0, 0.001)
	var pixels: Dictionary = await _drawn_regions()
	await _click(_center(Layout.TIME))
	var remaining: bool = main.deck.time_remaining
	var rem_text: String = main.deck.time_text(a.now())
	await _click(_center(Layout.TIME))
	var hud_ok: bool = absf(frames_per_s - 15.0) < 1.5 and m_moved and readout == expect_readout \
		and remaining and rem_text.begins_with("-") and not main.deck.time_remaining and pixels["ok"]
	_step("hud", hud_ok, "time %s (click shows %s), visualizer %.1f fps, marquee scrolling %s, drawn: %s" % [
		readout, rem_text, frames_per_s, m_moved, pixels["detail"]])

	# volume: click-to-position and keys.
	await _click(Vector2i(Layout.volume_knob_x(0.25) + Layout.VOL_KNOB_W / 2, _center(Layout.VOLUME).y))
	var v_click: float = a.volume
	await _key(KEY_UP)
	var v_up: float = a.volume
	# The test runs muted, so m should unmute and m again should mute.
	var mute0: bool = a.muted
	await _key(KEY_M)
	var mute1: bool = a.muted
	await _key(KEY_M)
	var mute2: bool = a.muted
	a.set_muted(true)
	_step("volume", absf(v_click - 0.25) < 0.03 and absf(v_up - v_click - Layout.VOLUME_STEP) < 0.001 and mute1 != mute0 and mute2 == mute0,
		"click set %.2f, up arrow %.2f, m toggled mute %s -> %s -> %s" % [v_click, v_up, mute0, mute1, mute2])

	# modes: click on the visualizer and press v.
	var mode0: int = main.vis.mode
	await _click(_center(Layout.VIS))
	var mode1: int = main.vis.mode
	await _key(KEY_V)
	var mode2: int = main.vis.mode
	await _key(KEY_V)
	var mode3: int = main.vis.mode
	_step("modes", mode1 == (mode0 + 1) % 3 and mode2 == (mode0 + 2) % 3 and mode3 == mode0,
		"modes %d -> %d -> %d -> %d" % [mode0, mode1, mode2, mode3])

	# drawer: opens inside the window, pages switch, closes.
	await _click(_center(Layout.BTN_DRAWER))
	var open_h: int = main.viewport.size.y
	var open_ok: bool = main.drawer_open and open_h == Layout.MAIN_H + Layout.DRAWER_H
	await _click(_center(Layout.TABS[1]))
	var page1: int = main.deck.page
	await _click(_center(Layout.TABS[2]))
	var page2: int = main.deck.page
	await _key(KEY_L)
	_step("drawer", open_ok and page1 == 1 and page2 == 2 and not main.drawer_open and main.viewport.size.y == Layout.MAIN_H,
		"opened to %d px tall, tabs went to pages %d and %d, l closed it" % [open_h, page1, page2])

	# tracks: the TRACKS page lists the album, a click plays a song, n / b
	# and the next / previous buttons move through it.
	var n: int = main.tracks.size()
	await _click(_center(Layout.BTN_DRAWER))
	await _click(_center(Layout.TABS[0]))
	var listed: int = main.deck._pages[0].size()
	var row0 := Vector2i(Layout.PAGE.position.x + 20, Layout.PAGE.position.y + 3 + 2)
	await _click(row0)
	await _seconds(0.3)
	var clicked_ok: bool = main.current == 0 and a.is_playing() and a.now() < 2.0
	await _key(KEY_N)
	var after_next: int = main.current
	var next_ok: bool = (after_next == 1 and a.is_playing()) if n > 1 else (after_next == 0 and not a.is_playing())
	await _click(_center(Layout.BTN_PLAY))
	if n > 1:
		await _click(_center(Layout.BTN_PREV))
	var after_prev: int = main.current
	await _key(KEY_L)
	if not a.is_playing():
		a.play()
	_step("tracks", main.deck.page == 0 and listed == n and n > 0 and clicked_ok and next_ok and after_prev == 0,
		"%d song(s) listed; clicking row 1 played song %d from %.1f s; next went to song %d (%s); previous back to song %d" % [
			listed, main.current + 1, a.now(), after_next + 1,
			"playing" if n > 1 else "end of the album: stopped at the top", after_prev + 1])

	# scale: 1x / 2x / 3x.
	var start_scale: int = main.scale
	var sizes := []
	for s in [1, 2, 3]:
		await _key(KEY_0 + s)
		await _frames(3)
		sizes.append("%dx=%s" % [main.scale, str(DisplayServer.window_get_size())])
	var scale_ok: bool = main.scale == 3
	await _key(KEY_0 + start_scale)
	_step("scale", scale_ok and main.scale == start_scale, ", ".join(sizes))

	_finish("")


## Read back the rendered logical canvas and confirm the readout, marquee,
## visualizer and seek knob regions are actually drawn (more than one colour).
func _drawn_regions() -> Dictionary:
	if DisplayServer.get_name() == "headless":
		return {"ok": true, "detail": "headless, pixels not read"}
	# Read a finished frame; give it a few tries, since a readback can land
	# on a frame the GPU hasn't finished drawing.
	var result := {"ok": false, "detail": "no image"}
	for attempt in 4:
		await main.wait_drawn(1.0)
		var img: Image = main.viewport.get_texture().get_image()
		if img == null or img.is_empty():
			continue
		var checks := {"time": Layout.TIME, "marquee": Layout.MARQUEE, "visualizer": Layout.VIS, "seek": Layout.SEEK, "transport": Layout.BTN_PLAY}
		var parts := []
		var ok := true
		for k in checks:
			var r: Rect2i = checks[k]
			var seen := {}
			for y in range(r.position.y, r.end.y):
				for x in range(r.position.x, r.end.x):
					seen[img.get_pixel(x, y).to_rgba32()] = true
			parts.append("%s %d colours" % [k, seen.size()])
			ok = ok and seen.size() > 1
		result = {"ok": ok, "detail": ", ".join(parts)}
		if ok:
			break
	return result


func _finish(note: String) -> void:
	if out_path == "":
		return
	if note != "":
		_step("complete", false, note)
	var data := {"version": 1, "steps": steps}
	var path := out_path
	out_path = ""
	DirAccess.make_dir_recursive_absolute(path.get_base_dir())
	var f := FileAccess.open(path, FileAccess.WRITE)
	if f:
		f.store_string(JSON.stringify(data, "  "))
		f.close()
	print("[self-test] wrote ", path)
	main.quit_cleanly(0)
