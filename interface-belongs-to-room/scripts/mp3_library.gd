extends RefCounted
## Index names only. Audio is read from the external drive on selection.
var folder := ""
var status := ""
var available := false
var _files := {}
var _prefix := RegEx.create_from_string("^\\s*\\d+[ ._-]+")
var _separator := RegEx.create_from_string("[^a-z0-9]+")


func _key(stem: String) -> String:
	return _separator.sub(_prefix.sub(stem.to_lower(), ""), "", true)


func scan(path: String) -> void:
	folder = path
	_files.clear()
	var dir := DirAccess.open(path) if not path.is_empty() else null
	available = dir != null
	if not available:
		return
	for file in dir.get_files():
		if file.begins_with(".") or file.get_extension().to_lower() != "mp3":
			continue
		var key := _key(file.get_basename())
		# Never choose between different takes based on directory ordering.
		_files[key] = "" if _files.has(key) else path.path_join(file)


func resolve(tracks, i: int) -> String:
	status = ""
	var match_path := ""
	for stem in [tracks.slug(i), tracks.field(i, "file").get_basename(), tracks.field(i, "title")]:
		var key := _key(stem)
		if key.is_empty() or not _files.has(key):
			continue
		var path: String = _files[key]
		if path.is_empty() or (not match_path.is_empty() and match_path != path):
			status = "MULTIPLE MP3S"
			return ""
		match_path = path
	if match_path.is_empty():
		status = "MP3 NOT FOUND" if available else "OPEN MP3 FOLDER"
	return match_path


func stream_for(tracks, i: int) -> AudioStream:
	var path := resolve(tracks, i)
	if path.is_empty():
		return null
	var stream := AudioStreamMP3.load_from_file(path) if FileAccess.file_exists(path) else null
	if stream == null or stream.get_length() <= 0:
		status = "CANNOT READ MP3"
		return null
	if absf(stream.get_length() - tracks.duration(i)) > 1.0:
		status = "CHECK MP3 LENGTH"
		push_warning("%s: MP3 %.2fs, baked room %.2fs" % [
			tracks.slug(i), stream.get_length(), tracks.duration(i)])
	return stream
