extends RefCounted
## Every word the player shows comes from assets/text/. Missing fields stay
## empty and are drawn as labelled magenta placeholders.

const DIR := "res://assets/text/"

var fields := {}
var credits := ""
var liner := ""
var statement := ""
var license := ""
var fidelity := ""


static func load_default():
	var t = load("res://scripts/release_text.gd").new()
	t._load()
	return t


func _load() -> void:
	var f := FileAccess.open(DIR + "release.txt", FileAccess.READ)
	if f:
		for raw in f.get_as_text().split("\n"):
			var line := raw.strip_edges()
			if line.is_empty() or line.begins_with(";"):
				continue
			var eq := line.find("=")
			if eq < 0:
				continue
			fields[line.substr(0, eq).strip_edges()] = line.substr(eq + 1).strip_edges()
	credits = _read("credits.txt")
	liner = _read("liner.txt")
	statement = _read("statement.txt")
	license = _read("license.txt")
	fidelity = _read("fidelity.txt")


static func _read(name: String) -> String:
	var f := FileAccess.open(DIR + name, FileAccess.READ)
	if f == null:
		return ""
	return f.get_as_text().strip_edges()


func get_field(key: String, fallback := "") -> String:
	var v: String = fields.get(key, "")
	return v if not v.is_empty() else fallback


func has(key: String) -> bool:
	return not get_field(key).is_empty()


func list(key: String, fallback: Array) -> Array:
	var v := get_field(key)
	if v.is_empty():
		return fallback
	var out := []
	for part in v.split(","):
		out.append(part.strip_edges())
	while out.size() < fallback.size():
		out.append(fallback[out.size()])
	return out


func flag(key: String) -> bool:
	return get_field(key, "no").to_lower() in ["yes", "true", "1"]


## The marquee line. Missing parts appear as [FIELD?].
func marquee_text() -> String:
	var title := get_field("title", "[SONG TITLE?]")
	var artist := get_field("artist", "[ARTIST?]")
	var writer := get_field("songwriter", "[SONGWRITER?]")
	return "%s - %s (%s %s)" % [artist, title, get_field("label_written", "WRITTEN BY"), writer]


func marquee_complete() -> bool:
	return has("title") and has("artist") and has("songwriter")
