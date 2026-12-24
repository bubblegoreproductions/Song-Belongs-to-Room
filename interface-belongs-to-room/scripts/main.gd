extends Node
## Builds the player: one window, everything drawn into a SubViewport on the
## logical grid, one full-screen palette/dither pass over it.
##
## Window: 288 x 120 logical, 288 x 216 with the drawer open (the drawer is
## revealed inside the same window). Scale 1x / 2x / 3x through
## DisplayServer.window_set_size(), saved to user:// and restored on launch.
##
## Keyboard: space play/pause, left/right seek 5 s, up/down volume, m mute,
## v visualizer mode, l drawer, 1/2/3 scale, n / b next / previous song.
##
## Songs: every song baked by analysis/bake_all.py, in the order of
## assets/text/tracks.txt. Desktop reads local MP3s (O to choose a folder).
## The browser fetches each song from tracks/ beside index.html on demand.
##
## Command line: --screenshot FILE (or --shot=FILE) saves a screenshot and quits;
## --self-test FILE.json drives the player with scripted input and reports;
## --at=SECONDS, --mode=N, --drawer, --page=N, --card stage it.

const Layout = preload("res://scripts/layout.gd")
const Palette = preload("res://scripts/palette.gd")
const PixelFont = preload("res://scripts/pixel_font.gd")
const ReleaseText = preload("res://scripts/release_text.gd")
const AudioDeck = preload("res://scripts/audio_deck.gd")
const Deck = preload("res://scripts/deck.gd")
const Visualizer = preload("res://scripts/visualizer.gd")
const TitleCard = preload("res://scripts/title_card.gd")
const PlayTest = preload("res://scripts/play_test.gd")
const Tracklist = preload("res://scripts/tracklist.gd")

const Mp3Library = preload("res://scripts/mp3_library.gd")
const SETTINGS_PATH := "user://settings.cfg"

## Set by tools/selftest.gd before the node enters the tree.
var selftest := false

var scale := 2
var drawer_open := false
var title_card := false
## During --self-test only scripted mouse events reach the deck.
var scripted_input_only := false

var palette
var font
var text
var tracks
var current := 0
var library := Mp3Library.new()
var saved_folder := ""
var room
## A song asked to play before its audio arrived (browser).
var _pending_play := false
var _web_streams := {}
var _web_requests := {}
var audio
var deck
var vis
var card
var container: SubViewportContainer
var viewport: SubViewport
var post: ShaderMaterial

var _args := {}
var _shot_frames := -1


func _ready() -> void:
	get_tree().auto_accept_quit = false
	_args = _parse_args()
	if _args.has("self-test"):
		selftest = true  # leave the listener's saved settings alone
		scripted_input_only = true
	palette = Palette.load_default()
	font = PixelFont.load_default()
	text = ReleaseText.load_default()
	tracks = Tracklist.load_default()
	room = tracks.room(0)

	audio = AudioDeck.new()
	audio.name = "Audio"
	add_child(audio)
	audio.setup()
	audio.track_finished.connect(_on_track_finished)

	_load_settings()
	if not OS.has_feature("web"):
		var path := str(_args.get("library", saved_folder))
		if path.is_empty() and OS.get_name() == "macOS":
			# Finder displays POSIX colons as slashes. The picker handles other spellings.
			path = "/Volumes/PHOTOX/::: BRICE FRILLICI ARTIST/COVER ALBUM/:::MP3S"
		if not path.is_empty():
			library.scan(path)
		get_window().files_dropped.connect(_files_dropped)

	container = SubViewportContainer.new()
	container.name = "Screen"
	container.stretch = false
	container.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
	post = ShaderMaterial.new()
	post.shader = preload("res://shaders/palette_dither.gdshader")
	post.set_shader_parameter("palette", palette.as_vec3(palette.colors))
	post.set_shader_parameter("spread", palette.dither_spread())
	container.material = post
	add_child(container)

	viewport = SubViewport.new()
	viewport.name = "Logical"
	viewport.disable_3d = true
	viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	viewport.canvas_item_default_texture_filter = Viewport.DEFAULT_CANVAS_ITEM_TEXTURE_FILTER_NEAREST
	container.add_child(viewport)

	deck = Deck.new()
	deck.name = "Deck"
	deck.main = self
	vis = Visualizer.new()
	vis.name = "Visualizer"
	card = TitleCard.new()
	card.name = "TitleCard"
	card.main = self
	viewport.add_child(deck)
	vis.setup(room, palette)
	deck.add_child(vis)
	deck.add_child(card)
	vis.set_mode(int(_args.get("mode", vis.mode)))
	if _args.has("drawer"):
		drawer_open = true
	if _args.has("page"):
		deck.page = clampi(int(_args["page"]), 0, 3)

	apply_geometry(true)

	var first := clampi(int(_args.get("track", 1)) - 1, 0, maxi(0, tracks.size() - 1))
	if (OS.has_feature("web") or _args.has("card")) and not selftest:
		title_card = true
		select_track(first, false)
	else:
		select_track(first, true)
		if _args.has("at"):
			audio.seek(float(_args["at"]))
	if _args.has("mute") or _args.has("shot") or _args.has("self-test"):
		audio.set_muted(true)
	if _args.has("self-test"):
		var pt := PlayTest.new()
		pt.name = "PlayTest"
		add_child(pt)
		pt.start(self, _abs_path(str(_args["self-test"])))
	if _args.has("shot"):
		_shot_frames = 120


## Options come after `--` (Godot's user arguments) or straight on the
## command line. Both `--name=value` and `--name value` work.
## `--screenshot FILE` (alias `--shot`) draws about 120 frames, saves the
## window's picture and quits.
func _parse_args() -> Dictionary:
	var d := {}
	var args := Array(OS.get_cmdline_args()) + Array(OS.get_cmdline_user_args())
	var i := 0
	while i < args.size():
		var a: String = args[i]
		i += 1
		if not a.begins_with("--"):
			continue
		var s := a.trim_prefix("--")
		var eq := s.find("=")
		if eq >= 0:
			d[s.substr(0, eq)] = s.substr(eq + 1)
		elif s in ["library", "screenshot", "self-test", "at", "mode", "page", "track"] and i < args.size() and not String(args[i]).begins_with("--"):
			d[s] = args[i]
			i += 1
		else:
			d[s] = true
	if d.has("screenshot"):
		d["shot"] = d["screenshot"]
	return d


# ---------------------------------------------------------------- geometry

func logical_size() -> Vector2i:
	return Layout.window_size(drawer_open)


## Pixel size of the window at a scale. On macOS a logical pixel is one
## point, so Retina screens double it.
func window_pixels(s: int, open: bool) -> Vector2i:
	var dpi := 1
	if OS.get_name() == "macOS":
		dpi = maxi(1, int(round(DisplayServer.screen_get_scale())))
	return Layout.window_size(open) * s * dpi


func apply_geometry(first := false) -> void:
	var logical := logical_size()
	get_window().content_scale_size = logical
	container.size = Vector2(logical)
	viewport.size = logical
	deck.size = Vector2(logical)
	card.size = Vector2(Layout.W, Layout.MAIN_H)
	if DisplayServer.get_name() == "headless":
		return
	if OS.has_feature("web"):
		_layout_web(first)
		return
	var px := window_pixels(scale, drawer_open)
	var wid := get_window().get_window_id()
	var pos := DisplayServer.window_get_position(wid)
	DisplayServer.window_set_size(px, wid)
	if first:
		var screen := DisplayServer.window_get_current_screen(wid)
		var area := DisplayServer.screen_get_usable_rect(screen)
		var main_px := window_pixels(scale, false)
		DisplayServer.window_set_position(area.position + (area.size - main_px) / 2, wid)
	else:
		# Grow downward: the top-left corner stays where it was.
		DisplayServer.window_set_position(pos, wid)


## In the browser the canvas fills the page and cannot be resized from
## inside, so the same integer scale is applied to the deck itself and it is
## centred on the page. A scale that does not fit steps down to one that does.
func _layout_web(first: bool) -> void:
	var win := get_window()
	if first:
		win.content_scale_mode = Window.CONTENT_SCALE_MODE_DISABLED
		win.size_changed.connect(apply_geometry)
	var logical := logical_size()
	var dpi := maxi(1, int(round(DisplayServer.screen_get_scale())))
	var avail: Vector2i = win.size
	var fit := maxi(1, mini(avail.x / logical.x, avail.y / logical.y))
	var s := mini(scale * dpi, fit)
	container.scale = Vector2(s, s)
	container.position = Vector2((avail - logical * s) / 2)


func set_scale(s: int) -> void:
	scale = clampi(s, 1, 3)
	apply_geometry()
	save_settings()


func toggle_drawer() -> void:
	drawer_open = not drawer_open
	apply_geometry()


func cycle_mode() -> void:
	vis.set_mode(vis.mode + 1)
	vis.frame_index = -1
	save_settings()


func set_volume(v: float) -> void:
	audio.set_volume(v)


func begin() -> void:
	if title_card:
		title_card = false
		_play_when_ready()


# ---------------------------------------------------------------- songs

func current_field(key: String) -> String:
	return tracks.field(current, key)


## Load song i. It starts playing when `autoplay` is set (in the browser, as
## soon as its audio has arrived).
func select_track(i: int, autoplay: bool) -> void:
	if tracks.size() == 0:
		return
	current = posmod(i, tracks.size())
	room = tracks.room(current)
	vis.set_room(room)
	_pending_play = false
	if OS.has_feature("web"):
		var slug: String = tracks.slug(current)
		if _web_streams.has(slug):
			audio.set_stream(_web_streams[slug])
		else:
			audio.set_stream(null, tracks.duration(current))
			_fetch(current)
	else:
		var stream := library.stream_for(tracks, current)
		# Preserve playback for older builds with bundled audio.
		if not library.available and ResourceLoader.exists(tracks.ogg_path(current)):
			stream = load(tracks.ogg_path(current))
			library.status = ""
		audio.set_stream(stream, tracks.duration(current))
	deck.on_track_changed()
	if autoplay:
		_play_when_ready()


func _play_when_ready() -> void:
	if audio.has_stream():
		audio.play()
	elif OS.has_feature("web"):
		_pending_play = true


func next_track() -> void:
	if current + 1 < tracks.size():
		select_track(current + 1, audio.is_playing())
	else:
		# Past the last song: stop, back at the top of the list.
		select_track(0, false)


func previous_track() -> void:
	if audio.now() > 3.0 or current == 0:
		audio.seek(0.0)
	else:
		select_track(current - 1, audio.is_playing())


func _on_track_finished() -> void:
	if current + 1 < tracks.size():
		select_track(current + 1, true)
	else:
		select_track(0, false)


func is_loading() -> bool:
	return tracks.size() > 0 and not audio.has_stream()


## Browser: fetch tracks/<slug>.ogg beside index.html, then the next song
## in the background.
func _fetch(i: int) -> void:
	var slug: String = tracks.slug(i)
	if slug == "" or _web_streams.has(slug) or _web_requests.has(slug):
		return
	var req := HTTPRequest.new()
	add_child(req)
	_web_requests[slug] = req
	req.request_completed.connect(_on_fetched.bind(i, slug, req))
	var err := req.request(_web_base() + "tracks/" + slug.uri_encode() + ".ogg")
	if err != OK:
		_web_requests.erase(slug)
		req.queue_free()


func _on_fetched(result: int, code: int, _headers: PackedStringArray, body: PackedByteArray,
		i: int, slug: String, req: HTTPRequest) -> void:
	_web_requests.erase(slug)
	req.queue_free()
	if result != HTTPRequest.RESULT_SUCCESS or code != 200:
		push_error("could not fetch %s (%d / HTTP %d)" % [slug, result, code])
		return
	var stream := AudioStreamOggVorbis.load_from_buffer(body)
	if stream == null:
		return
	_web_streams[slug] = stream
	if tracks.slug(current) == slug and not audio.has_stream():
		audio.set_stream(stream)
		if _pending_play:
			_pending_play = false
			audio.play()
	# Fetch only the song after the one now playing, not the whole album.
	if tracks.size() > 1 and i == current:
		_fetch((i + 1) % tracks.size())


func _web_base() -> String:
	var href = JavaScriptBridge.eval("window.location.href.split('#')[0].split('?')[0]", true)
	var h := str(href)
	return h.substr(0, h.rfind("/") + 1)


func _files_dropped(paths: PackedStringArray) -> void:
	if paths.size() == 1 and DirAccess.dir_exists_absolute(paths[0]):
		_open_library(paths[0])


func _choose_library() -> void:
	if OS.has_feature("web") or DisplayServer.get_name() == "headless":
		return
	var picker := FileDialog.new()
	picker.file_mode = FileDialog.FILE_MODE_OPEN_DIR
	picker.access = FileDialog.ACCESS_FILESYSTEM
	picker.use_native_dialog = true
	picker.title = "Choose the PHOTOX MP3 folder"
	add_child(picker)
	picker.dir_selected.connect(_open_library)
	picker.dir_selected.connect(func(_dir): picker.queue_free())
	picker.canceled.connect(picker.queue_free)
	picker.popup_centered_ratio()


func _open_library(path: String) -> void:
	library.scan(path)
	saved_folder = path
	save_settings()
	select_track(current, not title_card)


# ---------------------------------------------------------------- actions

func activate(id: String) -> void:
	match id:
		"play":
			if not OS.has_feature("web") and not audio.has_stream():
				_choose_library()
			else:
				audio.toggle()
		"stop": audio.stop()
		"prev": previous_track()
		"next": next_track()
		"scale": set_scale(scale % 3 + 1)
		"drawer": toggle_drawer()
		"time":
			deck.time_remaining = not deck.time_remaining
			save_settings()
		"vis": cycle_mode()
		"tab_tracks": deck.page = 0
		"tab_liner": deck.page = 1
		"tab_fidelity": deck.page = 2
		"tab_about": deck.page = 3


func _input(event: InputEvent) -> void:
	if not (event is InputEventKey) or not event.pressed:
		return
	var k := event as InputEventKey
	if title_card:
		begin()
		get_viewport().set_input_as_handled()
		return
	var handled := true
	match k.keycode:
		KEY_SPACE:
			if not k.echo:
				activate("play")
		KEY_O:
			if not k.echo:
				_choose_library()
		KEY_LEFT:
			audio.seek(audio.now() - Layout.SEEK_STEP_S)
		KEY_RIGHT:
			audio.seek(audio.now() + Layout.SEEK_STEP_S)
		KEY_UP:
			set_volume(audio.volume + Layout.VOLUME_STEP)
			save_settings()
		KEY_DOWN:
			set_volume(audio.volume - Layout.VOLUME_STEP)
			save_settings()
		KEY_M:
			if not k.echo:
				audio.set_muted(not audio.muted)
		KEY_V:
			if not k.echo:
				cycle_mode()
		KEY_L:
			if not k.echo:
				toggle_drawer()
		KEY_N:
			if not k.echo:
				next_track()
		KEY_B:
			if not k.echo:
				previous_track()
		KEY_1, KEY_2, KEY_3:
			if not k.echo:
				set_scale(k.keycode - KEY_0)
		KEY_PAGEUP:
			deck.scroll_page(-Layout.PAGE_LINES)
		KEY_PAGEDOWN:
			deck.scroll_page(Layout.PAGE_LINES)
		_:
			handled = false
	if handled:
		get_viewport().set_input_as_handled()


func _process(_delta: float) -> void:
	var t: float = 0.0 if title_card else audio.now()
	vis.update_for_time(t)
	deck.tick()
	if _shot_frames >= 0:
		_shot_frames -= 1
		# About 120 frames, or 4 seconds if frames come slowly.
		if _shot_frames == 0 or (_shot_frames > 0 and Time.get_ticks_msec() > 4000):
			_shot_frames = -1
			_save_shot(str(_args["shot"]))


## Wait for the next drawn frame, but never longer than `timeout_s`: macOS
## stops drawing a window that is hidden, and then no frame comes.
func wait_drawn(timeout_s := 1.0) -> bool:
	var state := {"drawn": false}
	var mark := func(): state["drawn"] = true
	RenderingServer.frame_post_draw.connect(mark, CONNECT_ONE_SHOT)
	var until := Time.get_ticks_msec() + int(timeout_s * 1000.0)
	while not state["drawn"] and Time.get_ticks_msec() < until:
		await get_tree().process_frame
	if RenderingServer.frame_post_draw.is_connected(mark):
		RenderingServer.frame_post_draw.disconnect(mark)
	return state["drawn"]


func _save_shot(path: String) -> void:
	await wait_drawn(2.0)
	var img := get_viewport().get_texture().get_image()
	# The root viewport renders the logical canvas; enlarge it by the window's
	# integer scale so the file matches what the window shows.
	var logical := logical_size()
	var win := DisplayServer.window_get_size()
	var k := maxi(1, mini(win.x / logical.x, win.y / logical.y))
	if img.get_width() == logical.x and k > 1:
		img.resize(logical.x * k, logical.y * k, Image.INTERPOLATE_NEAREST)
	path = _abs_path(path)
	DirAccess.make_dir_recursive_absolute(path.get_base_dir())
	var err := img.save_png(path)
	print("shot ", path, " ", img.get_size(), " ", error_string(err))
	quit_cleanly()


func _abs_path(path: String) -> String:
	if path.is_relative_path() and OS.get_environment("PWD") != "":
		return OS.get_environment("PWD").path_join(path)
	return path


## Stop the audio and give the mixer a few frames to let go of the stream
## before the engine shuts down.
func quit_cleanly(code := 0) -> void:
	audio.release()
	for i in 3:
		await get_tree().process_frame
	get_tree().quit(code)


func _notification(what: int) -> void:
	if what == NOTIFICATION_WM_CLOSE_REQUEST:
		quit_cleanly()


# ---------------------------------------------------------------- settings

func _load_settings() -> void:
	if selftest:
		return
	var cf := ConfigFile.new()
	if cf.load(SETTINGS_PATH) != OK:
		return
	saved_folder = str(cf.get_value("audio", "folder", ""))
	scale = clampi(int(cf.get_value("view", "scale", scale)), 1, 3)
	audio.set_volume(float(cf.get_value("audio", "volume", audio.volume)))
	call_deferred("_restore_view", cf)


func _restore_view(cf: ConfigFile) -> void:
	if not _args.has("mode"):
		vis.set_mode(int(cf.get_value("view", "mode", 0)))
	deck.time_remaining = bool(cf.get_value("view", "remaining", false))


func save_settings() -> void:
	if selftest:
		return
	var cf := ConfigFile.new()
	cf.set_value("view", "scale", scale)
	cf.set_value("view", "mode", vis.mode)
	cf.set_value("view", "remaining", deck.time_remaining)
	cf.set_value("audio", "volume", audio.volume)
	cf.set_value("audio", "folder", saved_folder)
	cf.save(SETTINGS_PATH)
