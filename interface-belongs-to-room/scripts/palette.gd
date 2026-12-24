extends RefCounted
## The 16-value palette, read from assets/palette.txt (16 lines of #RRGGBB,
## ';' starts a comment, a comment containing PLACEHOLDER marks a stand-in).
##
## `colors` keeps the file's order. `ramp` is the same 16 colours sorted from
## darkest to brightest; the deck and the visualizer address colours by ramp
## step, so any ordering of the supplied palette reads correctly.

const PATH := "res://assets/palette.txt"
## Reserved for missing-asset placeholders; never part of the palette.
const MAGENTA := Color(1, 0, 1, 1)

var colors: Array[Color] = []
var ramp: Array[Color] = []
var placeholder := false
var min_gap := 0.1
var error := ""


static func load_default():
	var p = load("res://scripts/palette.gd").new()
	p._load(PATH)
	return p


func _load(path: String) -> void:
	var f := FileAccess.open(path, FileAccess.READ)
	if f == null:
		error = "palette file missing: %s" % path
		_fallback()
		return
	for raw in f.get_as_text().split("\n"):
		var line := raw.strip_edges()
		if line.is_empty():
			continue
		if line.begins_with(";"):
			if line.to_upper().contains("PLACEHOLDER"):
				placeholder = true
			continue
		var hex := line.trim_prefix("#").split(" ")[0]
		if hex.length() != 6 or not hex.is_valid_hex_number():
			error = "bad palette line: %s" % line
			continue
		colors.append(Color.html("#" + hex))
	if colors.size() != 16:
		error = "palette needs 16 colours, found %d" % colors.size()
		_fallback()
		return
	_derive()


func _fallback() -> void:
	colors.clear()
	for i in 16:
		var v := i / 15.0
		colors.append(Color(v, v, v))
	placeholder = true
	_derive()


func _derive() -> void:
	ramp = colors.duplicate()
	ramp.sort_custom(func(a: Color, b: Color): return _luma(a) < _luma(b))
	min_gap = 10.0
	for i in 16:
		for j in range(i + 1, 16):
			var a := colors[i]
			var b := colors[j]
			var d := Vector3(a.r - b.r, a.g - b.g, a.b - b.b).length()
			if d > 0.0:
				min_gap = minf(min_gap, d)


static func _luma(c: Color) -> float:
	return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b


func as_vec3(list: Array[Color]) -> PackedVector3Array:
	var out := PackedVector3Array()
	for c in list:
		out.append(Vector3(c.r, c.g, c.b))
	return out


## Ordered-dither spread for the full-screen shader. Kept below the smallest
## gap between palette colours so exact palette colours never move.
func dither_spread() -> float:
	return 0.6 * min_gap


func has_color(c: Color) -> bool:
	for p in colors:
		if absf(p.r - c.r) < 0.003 and absf(p.g - c.g) < 0.003 and absf(p.b - c.b) < 0.003:
			return true
	return false
