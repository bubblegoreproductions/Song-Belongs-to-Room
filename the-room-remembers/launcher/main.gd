extends Control
## THE ROOM REMEMBERS — desktop launcher.
## Opens the browser work on this Mac. With --screenshot FILE or --self-test FILE it hands the
## request to tools/rr.py, which plays the real room in headless Chrome, then exits.

const PORT := 8080

var _server_pid := -1
var _status: Label
var _frames := 0
var _fallback_shot := ""


func _ready() -> void:
	var args: PackedStringArray = OS.get_cmdline_args()
	args.append_array(OS.get_cmdline_user_args())
	var shot := _arg_value(args, "--screenshot")
	var test := _arg_value(args, "--self-test")
	_build_ui()
	if shot != "":
		var code := _run_tool(["--screenshot", _absolute(shot)])
		if code == 0 and FileAccess.file_exists(_absolute(shot)):
			get_tree().quit(0)
		else:
			# no browser available: draw ~120 frames of the launcher and save that instead
			_fallback_shot = _absolute(shot)
		return
	if test != "":
		var code2 := _run_tool(["--self-test", _absolute(test)])
		get_tree().quit(code2)
		return


func _process(_delta: float) -> void:
	if _fallback_shot == "":
		return
	_frames += 1
	if _frames >= 120:
		var img := get_viewport().get_texture().get_image()
		if img != null:
			img.save_png(_fallback_shot)
		get_tree().quit(0)


func _arg_value(args: PackedStringArray, key: String) -> String:
	for i in range(args.size()):
		var a: String = args[i]
		if a == key and i + 1 < args.size():
			return args[i + 1]
		if a.begins_with(key + "="):
			return a.substr(key.length() + 1)
	return ""


func _app_dir() -> String:
	return ProjectSettings.globalize_path("res://").rstrip("/")


func _absolute(p: String) -> String:
	if p.is_absolute_path():
		return p
	var cwd := OS.get_environment("PWD")
	if cwd == "":
		cwd = _app_dir()
	return cwd.path_join(p).simplify_path()


func _run_tool(tool_args: Array) -> int:
	var argv: PackedStringArray = [_app_dir().path_join("tools/rr.py")]
	for a in tool_args:
		argv.append(str(a))
	var output: Array = []
	var code := OS.execute("python3", argv, output, true)
	for line in output:
		print(str(line).strip_edges())
	return code


func _build_ui() -> void:
	var bg := ColorRect.new()
	bg.color = Color(0.078, 0.059, 0.043)
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	add_child(bg)

	var glow := ColorRect.new()
	glow.color = Color(0.95, 0.76, 0.49, 0.08)
	glow.position = Vector2(420, 0)
	glow.size = Vector2(340, 460)
	add_child(glow)

	var box := VBoxContainer.new()
	box.position = Vector2(44, 40)
	box.size = Vector2(672, 380)
	box.add_theme_constant_override("separation", 14)
	add_child(box)

	var eyebrow := Label.new()
	eyebrow.text = "AN INTERACTIVE MUSIC WORK · SONG BELONGS TO ROOM"
	eyebrow.add_theme_color_override("font_color", Color(0.95, 0.76, 0.49))
	eyebrow.add_theme_font_size_override("font_size", 13)
	box.add_child(eyebrow)

	var title := Label.new()
	title.text = "THE ROOM REMEMBERS"
	title.add_theme_font_size_override("font_size", 38)
	title.add_theme_color_override("font_color", Color(0.95, 0.91, 0.85))
	box.add_child(title)

	var by := Label.new()
	by.text = "Brice Frillici"
	by.add_theme_color_override("font_color", Color(0.73, 0.66, 0.58))
	box.add_child(by)

	var body := Label.new()
	body.text = "The room plays in your web browser. Open it here, or run  ./run serve  in Terminal.\nYour iPhone can open the address shown in Terminal while on the same Wi-Fi."
	body.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	body.custom_minimum_size = Vector2(640, 0)
	body.add_theme_color_override("font_color", Color(0.91, 0.86, 0.79))
	box.add_child(body)

	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 10)
	box.add_child(row)
	var open_room := Button.new()
	open_room.text = "  Open the room  "
	open_room.pressed.connect(_open.bind(""))
	row.add_child(open_room)
	var open_studio := Button.new()
	open_studio.text = "  Open the Studio  "
	open_studio.pressed.connect(_open.bind("studio.html"))
	row.add_child(open_studio)

	_status = Label.new()
	_status.text = "Nothing is running yet."
	_status.add_theme_color_override("font_color", Color(0.73, 0.66, 0.58))
	box.add_child(_status)


func _open(page: String) -> void:
	if _server_pid <= 0:
		_server_pid = OS.create_process("python3", PackedStringArray([_app_dir().path_join("tools/rr.py"), "serve", "--port", str(PORT)]))
		_status.text = "Serving the room on http://localhost:%d/  (closes with this window)" % PORT
		await get_tree().create_timer(0.8).timeout
	OS.shell_open("http://localhost:%d/%s" % [PORT, page])


func _notification(what: int) -> void:
	if what == NOTIFICATION_WM_CLOSE_REQUEST or what == NOTIFICATION_PREDELETE:
		if _server_pid > 0:
			OS.kill(_server_pid)
			_server_pid = -1
