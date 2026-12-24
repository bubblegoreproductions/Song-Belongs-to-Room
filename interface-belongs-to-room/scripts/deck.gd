extends Control
## The deck: draws every control on the logical grid and turns mouse input
## into actions. Lives inside the SubViewport, so its coordinates are logical
## pixels. Keyboard handling lives in main.gd.

const Layout = preload("res://scripts/layout.gd")
const Marquee = preload("res://scripts/marquee.gd")

var main  # main.gd
var page := 0
var page_scroll := [0, 0, 0, 0]
var time_remaining := false
var pressed := ""
var drag := ""
var seek_request := 0.0
var marquee_start_usec := 0

var _sig := ""
var _env_cols := PackedFloat32Array()
## Per page: Array of [text, is_placeholder, right_text, track_index].
## Pages: 0 TRACKS, 1 LINER, 2 FIDELITY, 3 ABOUT.
var _pages := []


func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_STOP
	marquee_start_usec = Time.get_ticks_usec()
	_build_env_columns()
	rebuild_pages()


func _build_env_columns() -> void:
	var room = main.room
	var cols := Layout.SEEK.size.x - 2
	_env_cols.resize(cols)
	var n: int = room.env.size()
	for c in cols:
		var a := int(float(c) / cols * n)
		var b := maxi(a + 1, int(float(c + 1) / cols * n))
		var m := 0.0
		for i in range(a, mini(b, n)):
			m = maxf(m, room.env[i])
		_env_cols[c] = m
	# Stretch to this song's own range so a loud master still shows its shape.
	var sorted := Array(_env_cols)
	sorted.sort()
	if sorted.size() > 0:
		var lo: float = sorted[int(sorted.size() * 0.05)]
		var hi: float = sorted[sorted.size() - 1]
		if hi - lo > 0.01:
			for c in cols:
				_env_cols[c] = clampf(0.12 + 0.88 * (_env_cols[c] - lo) / (hi - lo), 0.0, 1.0) if _env_cols[c] > 0.0 else 0.0


func rebuild_pages() -> void:
	var t = main.text
	var font = main.font
	var w: int = Layout.PAGE.size.x - Layout.PAGE_PAD * 2
	_pages = [[], [], [], []]
	# TRACKS
	var list: Array = _pages[0]
	var tl = main.tracks
	if tl.size() == 0:
		list.append(["NO SONGS YET - RUN ANALYSIS/BAKE_ALL.PY", true, "", -1])
	for i in tl.size():
		var title: String = tl.field(i, "title")
		var secs := int(round(tl.duration(i)))
		list.append(["%02d  %s" % [i + 1, title if title != "" else "[SONG TITLE?]"], title == "",
			"%d:%02d" % [secs / 60, secs % 60], i])
	# LINER (the current song, then the release)
	var liner: Array = _pages[1]
	_field_line(liner, t.get_field("label_performed", "PERFORMED BY"), t.get_field("artist"), "ARTIST?")
	_field_line(liner, t.get_field("label_written", "WRITTEN BY"), main.current_field("songwriter"), "SONGWRITER?")
	_field_line(liner, t.get_field("label_room", "RECORDED IN"), main.current_field("room"), "ROOM?")
	_field_line(liner, t.get_field("label_date", "DATE"), main.current_field("date"), "DATE?")
	var notes: String = main.current_field("notes")
	if notes != "":
		liner.append(["", false])
		_text_block(liner, notes, "", w, font)
	liner.append(["", false])
	_text_block(liner, t.credits, "CREDITS? SEE INBOX/QUESTIONS.MD", w, font)
	liner.append(["", false])
	_text_block(liner, t.liner, "RECORDING NOTES? SEE INBOX/QUESTIONS.MD", w, font)
	# FIDELITY
	var fid: Array = _pages[2]
	_text_block(fid, t.fidelity, "NO CHECK RESULTS YET - RUN TOOLS/SELFTEST.GD", w, font)
	# ABOUT
	var about: Array = _pages[3]
	_text_block(about, t.statement, "PROJECT STATEMENT? SEE INBOX/QUESTIONS.MD", w, font)
	about.append(["", false])
	if t.has("url"):
		about.append([t.get_field("url"), false])
	else:
		about.append(["URL?", true])
	about.append(["", false])
	_text_block(about, t.license, "LICENSE? SEE INBOX/QUESTIONS.MD", w, font)
	for pg in _pages:
		for e in pg:
			if (e as Array).size() == 2:
				e.append("")
				e.append(-1)


## A new song is loaded: its envelope in the seek bar, its credits, the
## marquee from the start, and the track list scrolled to show it.
func on_track_changed() -> void:
	_build_env_columns()
	rebuild_pages()
	seek_request = 0.0
	marquee_start_usec = Time.get_ticks_usec()
	var first: int = page_scroll[0]
	if main.current < first or main.current >= first + Layout.PAGE_LINES:
		page_scroll[0] = clampi(main.current - Layout.PAGE_LINES / 2, 0, maxi(0, main.tracks.size() - Layout.PAGE_LINES))
	_sig = ""


func _field_line(out: Array, label: String, value: String, missing: String) -> void:
	if value.is_empty():
		out.append([label + "  " + missing, true])
	else:
		out.append([label + "  " + value, false])


func _text_block(out: Array, body: String, missing: String, w: int, font) -> void:
	if body.is_empty():
		out.append([missing, true])
		return
	for line in font.wrap(body, w):
		out.append([line, false])


# ---------------------------------------------------------------- state

func shown_time() -> float:
	return seek_request if drag == "seek" else main.audio.now()


func time_text(t: float) -> String:
	var a = main.audio
	var v := t
	var sign := ""
	if time_remaining:
		v = maxf(0.0, a.length - t)
		sign = "-"
	var s := int(floor(v)) if not time_remaining else int(ceil(v - 0.0001))
	return "%s%d:%02d" % [sign, s / 60, s % 60]


func marquee_elapsed() -> float:
	return (Time.get_ticks_usec() - marquee_start_usec) / 1000000.0


## The marquee line for the current song. Missing parts show as [FIELD?].
func marquee_text() -> String:
	if not main.library.status.is_empty():
		return "%s  -  O FOR FOLDER  -  %s" % [main.library.status, main.current_field("title")]
	var t = main.text
	var title: String = main.current_field("title")
	var writer: String = main.current_field("songwriter")
	var num := "%02d. " % (main.current + 1) if main.tracks.size() > 1 else ""
	return "%s%s - %s (%s %s)" % [num, t.get_field("artist", "[ARTIST?]"),
		title if title != "" else "[SONG TITLE?]", t.get_field("label_written", "WRITTEN BY"),
		writer if writer != "" else "[SONGWRITER?]"]


func marquee_complete() -> bool:
	return main.text.has("artist") and main.current_field("title") != "" and main.current_field("songwriter") != ""


## Which song row of the TRACKS page is at p, or -1.
func track_row_at(p: Vector2i) -> int:
	if page != 0 or not main.drawer_open or not Layout.PAGE.has_point(p):
		return -1
	var row: int = (p.y - Layout.PAGE.position.y - 3) / main.font.line_height
	var li: int = page_scroll[0] + row
	if row < 0 or row >= Layout.PAGE_LINES or li >= (_pages[0] as Array).size():
		return -1
	return _pages[0][li][3]


func marquee_offset() -> int:
	var text: String = marquee_text()
	var tw: int = main.font.width(text)
	return Marquee.offset(tw, Layout.MARQUEE.size.x - 6, marquee_elapsed())


func tick() -> void:
	var a = main.audio
	var t := shown_time()
	var sig := "%s|%d|%d|%d|%s|%s|%d|%d|%d|%s|%d|%d|%d|%.2f|%d" % [
		time_text(t), Layout.seek_knob_x(t / maxf(a.length, 0.001)),
		Layout.volume_knob_x(a.volume), marquee_offset(), pressed, drag,
		a.state, int(a.muted), main.vis.mode, str(main.drawer_open), page,
		page_scroll[page], main.scale, main.vis.latest_tau, int(main.title_card)] \
		+ "|%d|%d" % [main.current, int(main.is_loading())]
	if sig != _sig:
		_sig = sig
		queue_redraw()
		main.card.queue_redraw()


# ---------------------------------------------------------------- input

func _gui_input(event: InputEvent) -> void:
	if main.scripted_input_only and event is InputEventMouse and event.device != 77:
		accept_event()
		return
	if event is InputEventMouseButton:
		var e := event as InputEventMouseButton
		var p := Vector2i(e.position.floor())
		if e.button_index == MOUSE_BUTTON_LEFT:
			if e.pressed:
				_press(p)
			else:
				_release(p)
			accept_event()
		elif e.pressed and (e.button_index == MOUSE_BUTTON_WHEEL_UP or e.button_index == MOUSE_BUTTON_WHEEL_DOWN):
			var dir := -1 if e.button_index == MOUSE_BUTTON_WHEEL_UP else 1
			var id := Layout.hit_test(p, main.drawer_open)
			if id == "page":
				scroll_page(dir)
			elif id == "volume":
				main.set_volume(main.audio.volume - dir * Layout.VOLUME_STEP)
			accept_event()
	elif event is InputEventMouseMotion and drag != "":
		_drag_to(Vector2i((event as InputEventMouseMotion).position.floor()))
		accept_event()


func _press(p: Vector2i) -> void:
	if main.title_card:
		main.begin()
		return
	var id := Layout.hit_test(p, main.drawer_open)
	match id:
		"seek":
			drag = "seek"
			_drag_to(p)
		"volume":
			drag = "volume"
			_drag_to(p)
		"page":
			var ti := track_row_at(p)
			if ti >= 0:
				pressed = "track:%d" % ti
		"":
			pass
		_:
			pressed = id


func _drag_to(p: Vector2i) -> void:
	if drag == "seek":
		# The readout and the knob show the requested position during a drag;
		# the audio moves there on release.
		seek_request = Layout.seek_fraction(p.x) * main.audio.length
	elif drag == "volume":
		main.set_volume(Layout.volume_fraction(p.x))


func _release(p: Vector2i) -> void:
	if drag == "seek":
		main.audio.seek(seek_request)
	elif drag == "volume":
		main.save_settings()
	drag = ""
	if pressed.begins_with("track:"):
		var ti := int(pressed.substr(6))
		if track_row_at(p) == ti:
			main.select_track(ti, true)
	elif pressed != "":
		var rects := Layout.hit_rects(main.drawer_open)
		if rects.has(pressed) and (rects[pressed] as Rect2i).has_point(p):
			main.activate(pressed)
	pressed = ""


func scroll_page(dir: int) -> void:
	var n: int = (_pages[page] as Array).size()
	page_scroll[page] = clampi(page_scroll[page] + dir, 0, maxi(0, n - Layout.PAGE_LINES))


# ---------------------------------------------------------------- drawing

func c(i: int) -> Color:
	return main.palette.ramp[clampi(i, 0, 15)]


func _rect(r: Rect2i, col: Color) -> void:
	draw_rect(Rect2(r), col)


func _bevel(r: Rect2i, raised: bool) -> void:
	var hi := c(7) if raised else c(0)
	var lo := c(0) if raised else c(6)
	_rect(Rect2i(r.position.x, r.position.y, r.size.x, 1), hi)
	_rect(Rect2i(r.position.x, r.position.y, 1, r.size.y), hi)
	_rect(Rect2i(r.position.x, r.end.y - 1, r.size.x, 1), lo)
	_rect(Rect2i(r.end.x - 1, r.position.y, 1, r.size.y), lo)


func _well(r: Rect2i) -> void:
	_rect(r, c(1))
	_bevel(r, false)


func _text(s: String, pos: Vector2i, col: Color, scale := 1, clip := Rect2i()) -> void:
	main.font.draw(self, s, pos, col, scale, clip)


func _text_centered(s: String, r: Rect2i, col: Color, nudge := 0) -> void:
	var w: int = main.font.width(s)
	var h: int = main.font.height
	_text(s, Vector2i(r.position.x + (r.size.x - w) / 2 + nudge, r.position.y + (r.size.y - h) / 2 + nudge), col)


## Missing asset: magenta field with an ink label.
func placeholder(r: Rect2i, label: String, sunk := false) -> void:
	_rect(r, Color(1, 0, 1))
	_rect(Rect2i(r.position.x, r.position.y, r.size.x, 1), c(0))
	_rect(Rect2i(r.position.x, r.end.y - 1, r.size.x, 1), c(0))
	_rect(Rect2i(r.position.x, r.position.y, 1, r.size.y), c(0))
	_rect(Rect2i(r.end.x - 1, r.position.y, 1, r.size.y), c(0))
	_text_centered(label, r, c(0), 1 if sunk else 0)


func _button(r: Rect2i, label: String, id: String, lit := false) -> void:
	var down := pressed == id
	_rect(r, c(4) if lit else c(3))
	_bevel(r, not down)
	_text_centered(label, r, c(15) if lit else c(12), 1 if down else 0)


func _transport(r: Rect2i, label: String, id: String) -> void:
	# The icon set has not been supplied, so each transport control is a
	# labelled magenta placeholder with the same hit rectangle.
	placeholder(r, label, pressed == id)


func _draw() -> void:
	var a = main.audio
	var t = main.text
	var font = main.font
	var W := Layout.W
	_rect(Rect2i(0, 0, W, Layout.MAIN_H), c(2))

	# Strip.
	_rect(Layout.STRIP, c(1))
	_rect(Rect2i(0, Layout.STRIP.end.y - 1, W, 1), c(0))
	if t.has("app_name"):
		_text(t.get_field("app_name"), Layout.APP_NAME.position + Vector2i(0, 2), c(14))
	else:
		placeholder(Layout.APP_NAME, "APP NAME?")
	_button(Layout.BTN_SCALE, "%dX" % main.scale, "scale")
	_button(Layout.BTN_DRAWER, "-" if main.drawer_open else "+", "drawer", main.drawer_open)

	# Visualizer frame (the panel itself is a child ColorRect).
	_bevel(Layout.VIS.grow(1), false)

	# Time readout: big digits, two logical pixels per glyph pixel.
	_well(Layout.TIME)
	var ts := time_text(shown_time())
	var tw: int = font.width(ts, 2)
	_text(ts, Vector2i(Layout.TIME.end.x - 5 - tw, Layout.TIME.position.y + 5), c(15), 2)

	# Status: mode name and volume / mute.
	_well(Layout.STATUS)
	var modes: Array = t.list("mode_names", ["RINGS", "STRINGS", "DRIFT"])
	_text(modes[main.vis.mode], Layout.STATUS.position + Vector2i(4, 4), c(12))
	var vol_s: String = t.get_field("label_mute", "MUTE") if a.muted else "%s %d" % [t.get_field("label_volume", "VOL"), int(round(a.volume * 100))]
	if main.is_loading():
		vol_s = t.get_field("label_loading", "LOADING")
	_text(vol_s, Layout.STATUS.position + Vector2i(4, 11), c(15) if a.muted or main.is_loading() else c(9))

	# Marquee.
	var mq := Layout.MARQUEE
	var mtext: String = marquee_text()
	var clip := Rect2i(mq.position.x + 3, mq.position.y, mq.size.x - 6, mq.size.y)
	if marquee_complete():
		_well(mq)
		_text(mtext, Vector2i(clip.position.x - marquee_offset(), mq.position.y + 3), c(13), 1, clip)
	else:
		_rect(mq, Color(1, 0, 1))
		_bevel(mq, false)
		_text(mtext, Vector2i(clip.position.x - marquee_offset(), mq.position.y + 3), c(0), 1, clip)

	# How long the most recent sound's tail runs in the room.
	var tail: float = main.vis.latest_tau * 6.91
	_text("%s %.2f S" % [t.get_field("label_tail", "TAIL"), tail], Layout.TAIL_POS, c(9))

	# Volume.
	_text(t.get_field("label_volume", "VOL"), Layout.VOL_LABEL_POS, c(9))
	var vr := Layout.VOLUME
	_well(vr)
	var kx := Layout.volume_knob_x(a.volume)
	_rect(Rect2i(vr.position.x + 1, vr.position.y + 3, kx - vr.position.x - 1, 2), c(8))
	var knob := Rect2i(kx, vr.position.y + 1, Layout.VOL_KNOB_W, vr.size.y - 2)
	_rect(knob, c(10) if drag != "volume" else c(13))
	_bevel(knob, true)

	# Seek: the room's envelope engraved in the groove, played part lit.
	var sr := Layout.SEEK
	_well(sr)
	var frac := shown_time() / maxf(a.length, 0.001)
	var sk := Layout.seek_knob_x(frac)
	var inner_h := sr.size.y - 2
	for col in _env_cols.size():
		var h := int(round(_env_cols[col] * (inner_h - 1)))
		if h <= 0:
			continue
		var x := sr.position.x + 1 + col
		_rect(Rect2i(x, sr.end.y - 1 - h, 1, h), c(6) if x < sk else c(3))
	var sknob := Rect2i(sk, sr.position.y + 1, Layout.SEEK_KNOB_W, inner_h)
	_rect(sknob, c(13) if drag == "seek" else c(11))
	_bevel(sknob, true)

	# Transport, left to right: previous, play/pause, stop, next.
	_transport(Layout.BTN_PREV, "PRV", "prev")
	_transport(Layout.BTN_PLAY, "PAU" if a.is_playing() else "PLY", "play")
	_transport(Layout.BTN_STOP, "STP", "stop")
	_transport(Layout.BTN_NEXT, "NXT", "next")
	_text(t.get_field("series", ""), Layout.SERIAL_POS, c(6))
	# Which song of how many.
	var n: int = main.tracks.size()
	var count := "%02d/%02d" % [main.current + 1, n] if n > 0 else "--/--"
	_text(count, Vector2i(Layout.W - 4 - font.width(count), Layout.SERIAL_POS.y), c(9))

	if main.drawer_open:
		_draw_drawer()


func _draw_drawer() -> void:
	var t = main.text
	var dr := Layout.DRAWER
	_rect(dr, c(2))
	_rect(Rect2i(0, dr.position.y, Layout.W, 1), c(0))
	_rect(Rect2i(0, dr.position.y + 1, Layout.W, 1), c(5))
	var names: Array = t.list("tab_names", ["TRACKS", "LINER", "FIDELITY", "ABOUT"])
	for i in 4:
		_button(Layout.TABS[i], names[i], Layout.TAB_IDS[i], page == i)
	var pr := Layout.PAGE
	_well(pr)
	var lines: Array = _pages[page]
	var first: int = page_scroll[page]
	var lh: int = main.font.line_height
	for row in Layout.PAGE_LINES:
		var li: int = first + row
		if li >= lines.size():
			break
		var entry: Array = lines[li]
		var pos := Vector2i(pr.position.x + Layout.PAGE_PAD, pr.position.y + 3 + row * lh)
		var is_current: bool = page == 0 and entry[3] == main.current
		if is_current:
			_rect(Rect2i(pr.position.x + 2, pos.y - 1, pr.size.x - 6, lh), c(4))
		if entry[2] != "":
			var rw: int = main.font.width(entry[2])
			_text(entry[2], Vector2i(pr.end.x - 6 - rw, pos.y), c(15) if is_current else c(9))
		if entry[1]:
			var w: int = main.font.width(entry[0]) + 4
			_rect(Rect2i(pos.x - 2, pos.y - 1, w, lh), Color(1, 0, 1))
			_text(entry[0], pos, c(0))
		else:
			_text(entry[0], pos, c(15) if is_current else c(12))
	# Scroll position.
	if lines.size() > Layout.PAGE_LINES:
		var track := pr.size.y - 4
		var span := maxi(3, track * Layout.PAGE_LINES / lines.size())
		var y := pr.position.y + 2 + (track - span) * first / maxi(1, lines.size() - Layout.PAGE_LINES)
		_rect(Rect2i(pr.end.x - 3, y, 1, span), c(8))
