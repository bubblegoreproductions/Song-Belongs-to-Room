extends RefCounted
## The album: every song baked by analysis/bake_all.py, in the order of
## assets/text/tracks.txt.
##
## Per song: assets/tracks/<slug>.tres (room data) and <slug>.ogg (audio).
## assets/tracks/baked.txt lists the songs that exist now; a section in
## tracks.txt without a baked song is skipped, and a baked song without a
## section still plays, titled by its file name.

const RoomData = preload("res://scripts/room_data.gd")
const TEXT := "res://assets/text/tracks.txt"
const BAKED := "res://assets/tracks/baked.txt"
const DIR := "res://assets/tracks/"

var items: Array[Dictionary] = []
var _rooms := {}
var _lengths := {}


static func load_default():
	var t = load("res://scripts/tracklist.gd").new()
	t._load()
	return t


func _load() -> void:
	var baked := PackedStringArray()
	var fb := FileAccess.open(BAKED, FileAccess.READ)
	if fb:
		for raw in fb.get_as_text().split("\n"):
			var line := raw.strip_edges()
			if line.is_empty() or line.begins_with(";"):
				continue
			var eq := line.find("=")
			var name := line.substr(0, eq).strip_edges() if eq > 0 else line
			baked.append(name)
			if eq > 0:
				_lengths[name] = float(line.substr(eq + 1))
	var sections: Array[Dictionary] = []
	var ft := FileAccess.open(TEXT, FileAccess.READ)
	if ft:
		var cur := {}
		for raw in ft.get_as_text().split("\n"):
			var line := raw.strip_edges()
			if line.is_empty() or line.begins_with(";"):
				continue
			if line.begins_with("[") and line.ends_with("]"):
				cur = {"slug": line.substr(1, line.length() - 2).strip_edges()}
				sections.append(cur)
				continue
			var eq := line.find("=")
			if eq > 0 and not cur.is_empty():
				cur[line.substr(0, eq).strip_edges()] = line.substr(eq + 1).strip_edges()
	var seen := {}
	for s in sections:
		var slug: String = s["slug"]
		if slug in baked and ResourceLoader.exists(room_path_of(slug)) and not seen.has(slug):
			items.append(s)
			seen[slug] = true
	for slug in baked:
		if not seen.has(slug) and ResourceLoader.exists(room_path_of(slug)):
			items.append({"slug": slug, "title": slug.replace("-", " ")})
			seen[slug] = true


static func room_path_of(slug: String) -> String:
	return DIR + slug + ".tres"


func size() -> int:
	return items.size()


func slug(i: int) -> String:
	return items[i]["slug"] if i >= 0 and i < items.size() else ""


func field(i: int, key: String) -> String:
	if i < 0 or i >= items.size():
		return ""
	return str(items[i].get(key, "")).strip_edges()


func ogg_path(i: int) -> String:
	return DIR + slug(i) + ".ogg"


func room(i: int):
	if i < 0 or i >= items.size():
		return RoomData.new()
	var s := slug(i)
	if not _rooms.has(s):
		_rooms[s] = load(room_path_of(s))
	return _rooms[s]


func duration(i: int) -> float:
	var s := slug(i)
	if _lengths.has(s):
		return _lengths[s]
	return room(i).duration
