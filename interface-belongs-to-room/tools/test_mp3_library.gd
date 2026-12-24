extends SceneTree
## Headless filename checks use empty files in an isolated user-data directory.
const Library = preload("res://scripts/mp3_library.gd")
const Tracks = preload("res://scripts/tracklist.gd")

var failed := false


func check(ok: bool, message: String) -> void:
	if not ok:
		failed = true
		push_error(message)


func _initialize() -> void:
	var tracks = Tracks.load_default()
	var library := Library.new()
	var dir := OS.get_user_data_dir().path_join("mp3-test-%d" % Time.get_ticks_usec())
	library.scan(dir)
	check(not library.available and library.resolve(tracks, 0).is_empty(), "Absent drive")
	if DirAccess.make_dir_absolute(dir) != OK:
		quit(1)
		return
	var names := ["01 The Air That I Breathe.MP3", "cajun-moon.mp3", "Celophane.mp3",
		"._Cajun Moon.mp3", "Darling Nikki.wav", "Air That I Breathe.mp3"]
	for name in names:
		var file := FileAccess.open(dir.path_join(name), FileAccess.WRITE)
		if file == null:
			quit(1)
			return
		file.close()
	library.scan(dir)
	check(library.resolve(tracks, 0).is_empty() and library.status == "MULTIPLE MP3S", "Conflicting aliases")
	DirAccess.remove_absolute(dir.path_join(names.pop_back()))
	library.scan(dir)
	for i in 3:
		check(library.resolve(tracks, i) == dir.path_join(names[i]), "Match " + tracks.slug(i))
	check(library.resolve(tracks, 3).is_empty() and library.status == "MP3 NOT FOUND", "Ignore WAV")
	for name in names:
		DirAccess.remove_absolute(dir.path_join(name))
	DirAccess.remove_absolute(dir)
	if not failed:
		print("MP3 library checks passed")
	quit(1 if failed else 0)
